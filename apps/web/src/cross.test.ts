import { describe, expect, it } from 'vitest';
import type { CrossItem, RunCross, Step, StepCross } from './api';
import { aiText, aiWork, crossFor, isReviewOpinion, itemRelation, runCrossText, stepCrossChip } from './cross';

const ai = (verdict: 'pass' | 'fail' | 'uncertain' | null, confidence: number | null = 0.9) => ({
	verdict,
	confidence,
	reason: '근거',
	error: verdict === null ? '연결 실패' : null,
	ms: 1000
});
const item = (mode: CrossItem['mode'], code: CrossItem['code'], opinion: CrossItem['ai']): CrossItem => ({
	clause: '포커스 이동',
	kind: 'focus',
	mode,
	code,
	ai: opinion
});

describe('교차 확인 표시', () => {
	it('AI 답 한 줄', () => {
		expect(aiText(ai('fail', 0.8))).toBe('실패 0.80');
		expect(aiText(ai('pass', null))).toBe('통과');
		expect(aiText(ai(null))).toBe('오류');
		expect(aiText(null)).toBe('못 물음');
	});

	it('조건마다 일치·불일치·AI 의견만·판단 불가', () => {
		expect(itemRelation(item('shadow', 'pass', ai('pass')))).toBe('agree');
		expect(itemRelation(item('shadow', 'pass', ai('fail')))).toBe('disagree');
		expect(itemRelation(item('shadow', 'pass', ai('fail', 0.3)))).toBe('unknown');
		expect(itemRelation(item('review', 'needs-review', ai('pass')))).toBe('opinion');
		expect(itemRelation(item('shadow', 'pass', null))).toBe('unknown');
	});

	it('조건 표 줄과 같은 조건 글자·종류로 찾는다', () => {
		const cross = {
			status: 'agree' as const,
			model: 'm',
			counts: {},
			changed: false,
			items: [item('shadow', 'pass', ai('pass'))]
		};
		expect(crossFor(cross, { clause: '포커스 이동', kind: 'focus' })).not.toBeNull();
		expect(crossFor(cross, { clause: '포커스 이동', kind: 'text' })).toBeNull();
		expect(crossFor(undefined, { clause: '포커스 이동', kind: 'focus' })).toBeNull();
	});

	it('실행 한 줄: 방식과 바뀐 단계 수, 못 했으면 이유', () => {
		const c: RunCross = {
			model: 'gemma4:e4b',
			connected: true,
			error: null,
			onDisagree: 'review',
			asked: 3,
			planned: 4,
			agree: 2,
			disagree: 1,
			uncertain: 0,
			changed: ['Search!3'],
			ms: 1000
		};
		expect(runCrossText(c)).toBe(
			'gemma4:e4b · 조건 3/4개 물음 · 일치 2 · 불일치 1 · 판단 불가 0 · 확인 필요로 바뀐 단계 1 (일치 시에만 확정)'
		);
		expect(runCrossText({ ...c, connected: false, error: '모델 없음' })).toContain('하지 못했습니다 — 모델 없음');
	});
});

const cross = (status: StepCross['status'], items: CrossItem[], opinions = 0, changed = false): StepCross => ({
	status,
	model: 'gemma4:e4b',
	counts: { agree: 0, disagree: 0, uncertain: 0, skipped: 0, opinions },
	changed,
	items
});
const step = (key: string, c?: StepCross): Step => ({ key, cross: c }) as unknown as Step;
const runCross: RunCross = {
	model: 'gemma4:e4b',
	connected: true,
	error: null,
	onDisagree: 'mark',
	asked: 4,
	planned: 4,
	agree: 1,
	disagree: 1,
	uncertain: 0,
	changed: [],
	ms: 1000
};

describe('로컬 AI가 한 일 요약', () => {
	it('AI 의견만 있는 단계 칩은 "AI 의견 있음"', () => {
		expect(stepCrossChip(cross('uncertain', [], 1)).text).toBe('AI 의견 있음');
		expect(stepCrossChip(cross('uncertain', [], 0)).text).toBe('AI 판단 불가');
		expect(stepCrossChip(cross('agree', [], 1)).text).toBe('교차 확인됨');
	});

	it('교차 확인을 끈 실행은 enabled false', () => {
		expect(aiWork([step('Search!2')], null)).toMatchObject({ enabled: false, opinions: [] });
		expect(aiWork([], undefined).enabled).toBe(false);
	});

	it('연결 못 한 실행은 connected false + 이유', () => {
		const w = aiWork([], { ...runCross, connected: false, error: 'Ollama 없음' });
		expect(w).toMatchObject({ enabled: true, connected: false, error: 'Ollama 없음' });
	});

	it('단계마다 일치·불일치·확인 필요 의견을 센다', () => {
		const w = aiWork(
			[
				step('Search!2', cross('agree', [item('shadow', 'pass', ai('pass'))])),
				step('Search!3', cross('disagree', [item('shadow', 'fail', ai('pass'))], 0, true)),
				step('Search!4', cross('uncertain', [item('review', 'needs-review', ai('fail', 0.7))], 1)),
				step('Search!5', cross('uncertain', [item('review', 'needs-review', ai('uncertain'))])),
				step('Search!6')
			],
			runCross
		);
		expect(w).toMatchObject({ enabled: true, connected: true, agree: 1, disagree: 1, uncertain: 0 });
		expect(w.changed).toEqual(['Search!3']);
		// 판단 불가도 확인 필요 조건의 AI 의견으로 보인다
		expect(w.opinions).toEqual([
			{ key: 'Search!4', clause: '포커스 이동', text: '실패 0.70', reason: '근거' },
			{ key: 'Search!5', clause: '포커스 이동', text: '판단 불가 0.90', reason: '근거' }
		]);
	});

	it('묻지 않은 확인 필요 조건과 이유를 넘긴다, 오류 답은 의견이 아님', () => {
		const w = aiWork([], {
			...runCross,
			notAsked: [{ key: 'Search!10', clause: '2초 후 흐름', kind: 'motion', reason: '움직임' }]
		});
		expect(w.notAsked).toEqual([{ key: 'Search!10', clause: '2초 후 흐름', reason: '움직임' }]);
		expect(isReviewOpinion(item('review', 'needs-review', ai(null)))).toBe(false);
		expect(isReviewOpinion(item('review', 'needs-review', null))).toBe(false);
		expect(isReviewOpinion(item('shadow', 'pass', ai('pass')))).toBe(false);
		expect(isReviewOpinion(item('review', 'needs-review', ai('uncertain')))).toBe(true);
	});
});
