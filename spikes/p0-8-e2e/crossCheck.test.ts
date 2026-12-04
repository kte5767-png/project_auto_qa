import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { OllamaClient } from '@auto-qa/llm';
import { startFakeOllama } from '@auto-qa/llm/testing';
import type { FakeChatRequest, FakeOllama } from '@auto-qa/llm/testing';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
	crossCheckSteps,
	crossReportText,
	crossRunText,
	DEFAULT_CROSS_RUN,
	orderItems,
	stepsUnder
} from './crossCheck';
import type { CrossStep } from './crossCheck';
import { pickItems } from './ai-review';

/** 합성 실행 결과 (회사 자료 아님) */
const STEPS: CrossStep[] = [
	{
		key: 'Search!2',
		title: '검색창',
		screen: '9.1',
		status: 'pass',
		explanation: '',
		screenshot: 'Search-2.png',
		results: [
			{ clause: '타이틀 제공', kind: 'presence', verdict: 'pass', explanation: '글자 있음' },
			{ clause: '[▲] 동작 없음', kind: 'key', verdict: 'pass', explanation: '그대로' }
		]
	},
	{
		key: 'Search!3',
		title: '결과 목록',
		screen: '9.2',
		status: 'fail',
		explanation: '기대 3개 / 실제 2개',
		screenshot: 'Search-3.png',
		results: [{ clause: '결과 3개 노출', kind: 'count', verdict: 'fail', explanation: '2개' }]
	},
	{
		key: 'Search!4',
		title: '팝업',
		screen: '9.3',
		status: 'needs-review',
		explanation: '조작 → 결과 자동 확인은 아직 없음',
		screenshot: 'Search-4.png',
		results: [{ clause: '선택 시 팝업 노출', kind: 'behavior', verdict: 'needs-review', explanation: '아직 없음' }]
	},
	{ key: 'Search!5', title: null, screen: '9.4', status: 'not-run', explanation: '', screenshot: null, results: [] }
];

/** 가짜 모델: 기대 결과 글자에 따라 답한다 */
function answer(req: FakeChatRequest): string {
	const user = req.messages.find((m) => m.role === 'user')?.content ?? '';
	if (user.includes('타이틀 제공')) return JSON.stringify({ verdict: 'pass', confidence: 0.9, reason: '제목 보임' });
	if (user.includes('결과 3개')) return JSON.stringify({ verdict: 'pass', confidence: 0.8, reason: '3개로 보임' });
	return JSON.stringify({ verdict: 'pass', confidence: 0.95, reason: '팝업 보임' });
}

describe('orderItems', () => {
	it('정하지 못한 조건(확인 필요, AI 의견)을 먼저, 코드가 판정한 조건(교차 확인)을 나중에', () => {
		const order = orderItems(pickItems(STEPS, true)).map((i) => [i.key, i.mode]);
		expect(order).toEqual([
			['Search!4', 'review'],
			['Search!2', 'shadow'],
			['Search!3', 'shadow']
		]);
	});
});

describe('crossCheckSteps (가짜 Ollama)', () => {
	let dir: string;
	let fake: FakeOllama;

	beforeAll(async () => {
		dir = await mkdtemp(join(tmpdir(), 'auto-qa-cross-'));
		for (const f of ['Search-2.png', 'Search-3.png', 'Search-4.png']) await writeFile(join(dir, f), 'png');
		fake = await startFakeOllama([{ name: 'gemma4:e4b', capabilities: ['completion', 'vision'], reply: answer }]);
	});

	afterAll(async () => {
		await fake?.close();
		await rm(dir, { recursive: true, force: true });
	});

	it('표시만(기본): 판정은 코드대로, 단계마다 일치·불일치를 붙인다', async () => {
		const client = new OllamaClient({ host: fake.url });
		const seen: string[] = [];
		const { steps, summary } = await crossCheckSteps(STEPS, dir, client, DEFAULT_CROSS_RUN, (_d, _t, k) => {
			if (k !== null) seen.push(k);
		});
		expect(seen).toEqual(['Search!4', 'Search!2', 'Search!3']);
		expect(steps.map((s) => [s.key, s.status, s.cross?.status ?? null])).toEqual([
			['Search!2', 'pass', 'agree'],
			['Search!3', 'fail', 'disagree'],
			['Search!4', 'needs-review', 'uncertain'],
			['Search!5', 'not-run', null]
		]);
		expect(steps[2]?.cross?.items[0]?.ai?.reason).toBe('팝업 보임');
		// 확인 필요 단계: 판정은 그대로, AI 의견은 설명(TC 엑셀 이유 칸)에 한 줄로
		expect(steps[2]?.explanation.split('\n')).toEqual([
			'조작 → 결과 자동 확인은 아직 없음',
			'[로컬 AI 의견] "선택 시 팝업 노출" 통과로 보임 (신뢰도 0.95) — 팝업 보임'
		]);
		// 코드가 판정한 단계 설명은 그대로 (표시만)
		expect(steps[0]?.explanation).toBe('');
		expect(steps[1]?.explanation).toBe('기대 3개 / 실제 2개');
		expect(summary).toMatchObject({ connected: true, asked: 3, planned: 3, agree: 1, disagree: 1, changed: [] });
		expect(crossRunText(summary)).toMatch(
			/^코드·AI 교차 확인 \(gemma4:e4b, 표시만\): 조건 3\/3개 물음 — 일치 1 · 불일치 1/
		);
		// 코드가 판정한 조건에는 코드 설명을 주지 않는다
		const prompts = fake.requests.filter((r) => r.path === '/api/chat').map((r) => JSON.stringify(r.body));
		expect(prompts.some((p) => p.includes('글자 있음'))).toBe(false);
	});

	it('일치 시에만 확정(review): 불일치 단계는 확인 필요로, AI 의견만 있는 단계는 그대로', async () => {
		const client = new OllamaClient({ host: fake.url });
		const { steps, summary } = await crossCheckSteps(STEPS, dir, client, {
			...DEFAULT_CROSS_RUN,
			onDisagree: 'review'
		});
		expect(steps.map((s) => s.status)).toEqual(['pass', 'needs-review', 'needs-review', 'not-run']);
		expect(steps[1]?.explanation.split('\n')[0]).toContain('[교차 확인 불일치]');
		expect(summary.changed).toEqual(['Search!3']);
	});

	it('같은 AI 답으로 두 방식을 다시 계산한다 (AI를 다시 묻지 않음)', async () => {
		const client = new OllamaClient({ host: fake.url });
		const before = fake.requests.length;
		const { steps: marked } = await crossCheckSteps(STEPS, dir, client, DEFAULT_CROSS_RUN);
		const asked = fake.requests.length - before;
		const review = stepsUnder(marked, { ...DEFAULT_CROSS_RUN, onDisagree: 'review' });
		expect(review.map((s) => s.status)).toEqual(['pass', 'needs-review', 'needs-review', 'not-run']);
		expect(review[1]?.cross?.changed).toBe(true);
		// review로 내린 결과에서 다시 표시만으로: 코드 판정·설명(+ AI 의견 한 줄)으로 돌아간다, 의견이 겹쳐 붙지 않음
		const back = stepsUnder(review, { ...DEFAULT_CROSS_RUN, onDisagree: 'mark' });
		expect(back.map((s) => [s.status, s.explanation])).toEqual(marked.map((s) => [s.status, s.explanation]));
		expect(back.map((s) => s.status)).toEqual(STEPS.map((s) => s.status));
		expect(fake.requests.length - before).toBe(asked);
	});

	it('리포트 절: 실행 요약 + 확인 필요 조건 AI 의견 + 코드와 다르게 본 조건', async () => {
		const client = new OllamaClient({ host: fake.url });
		const { steps, summary } = await crossCheckSteps(STEPS, dir, client, DEFAULT_CROSS_RUN);
		const text = crossReportText(summary, steps);
		expect(text).toContain('## 로컬 AI 교차 확인');
		expect(text).toContain(crossRunText(summary));
		expect(text).toContain('### 확인 필요 조건에 대한 AI 의견 (1)');
		expect(text).toContain('- Search!4 [로컬 AI 의견] "선택 시 팝업 노출" 통과로 보임 (신뢰도 0.95) — 팝업 보임');
		expect(text).toContain('### 코드와 AI가 다르게 본 조건 (1)');
		expect(text).toContain('- Search!3 "결과 3개 노출" — 코드 실패, 로컬 AI 통과 (3개로 보임)');
		expect(text).toContain('확인 필요로 남깁니다');
	});

	it('확인 필요인데 묻지 않은 조건(움직임 등)은 이유와 함께 요약·리포트에 남는다', async () => {
		const motion: CrossStep = {
			key: 'Search!10',
			title: '흐르는 글자',
			screen: '9.4',
			status: 'needs-review',
			explanation: '글자 흐름 시작 약 1초 (TC 2초)',
			screenshot: 'Search-4.png',
			results: [{ clause: '2초 후 흐름', kind: 'motion', verdict: 'needs-review', explanation: '약 1초' }]
		};
		const client = new OllamaClient({ host: fake.url });
		const { steps, summary } = await crossCheckSteps([...STEPS, motion], dir, client, DEFAULT_CROSS_RUN);
		expect(summary.notAsked).toEqual([
			{
				key: 'Search!10',
				clause: '2초 후 흐름',
				kind: 'motion',
				reason: '움직임·시간 조건이라 정지 화면 캡처로는 판단할 수 없음'
			}
		]);
		expect(summary.planned).toBe(3);
		expect(steps[4]?.status).toBe('needs-review');
		const text = crossReportText(summary, steps);
		expect(text).toContain('### 확인 필요지만 AI에 묻지 않은 조건 (1)');
		expect(text).toContain('- Search!10 "2초 후 흐름" — 움직임·시간 조건이라 정지 화면 캡처로는 판단할 수 없음');
	});

	it('리포트 절: Ollama에 연결하지 못하면 건너뛰었다고만 적는다', async () => {
		const off = new OllamaClient({ host: 'http://127.0.0.1:1', timeoutMs: 2000 });
		const { steps, summary } = await crossCheckSteps(STEPS, dir, off);
		const text = crossReportText(summary, steps);
		expect(text).toContain('하지 못함');
		expect(text).toContain('판정은 코드대로');
		expect(text).not.toContain('### 확인 필요 조건');
		expect(steps.map((s) => s.explanation)).toEqual(STEPS.map((s) => s.explanation));
	});

	it('시간 예산을 넘기면 남은 조건은 묻지 않는다', async () => {
		const client = new OllamaClient({ host: fake.url });
		let t = 0;
		const { steps, summary } = await crossCheckSteps(
			STEPS,
			dir,
			client,
			{ ...DEFAULT_CROSS_RUN, budgetMs: 1000 },
			undefined,
			() => (t += 600)
		);
		expect(summary.asked).toBe(1);
		// 시간이 모자라도 확인 필요 조건의 AI 의견은 먼저 받는다
		expect(steps[2]?.cross?.items[0]?.ai?.verdict).toBe('pass');
		expect(steps[1]?.cross?.status).toBe('not-checked');
		expect(steps[1]?.cross?.counts.skipped).toBe(1);
	});

	it('모델이 없거나 Ollama가 없으면 묻지 않고 판정은 그대로 (못 물음)', async () => {
		const client = new OllamaClient({ host: fake.url });
		const r = await crossCheckSteps(STEPS, dir, client, { ...DEFAULT_CROSS_RUN, model: '없는모델' });
		expect(r.summary).toMatchObject({ connected: false, asked: 0 });
		expect(crossRunText(r.summary)).toContain('ollama pull 없는모델');
		expect(r.steps.map((s) => s.status)).toEqual(STEPS.map((s) => s.status));
		const off = new OllamaClient({ host: 'http://127.0.0.1:1', timeoutMs: 2000 });
		const r2 = await crossCheckSteps(STEPS, dir, off);
		expect(r2.summary.connected).toBe(false);
		expect(r2.steps[0]?.cross?.status).toBe('not-checked');
	});
});
