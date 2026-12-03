import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { askPicks, NONE_CHOICE, parsePick, pickMessages, pickSchema } from './assist';
import type { PickTask } from './assist';
import { OllamaClient } from './ollama';
import { startFakeOllama } from './testing';
import type { FakeOllama } from './testing';

/** 합성 예 (회사 자료 아님) */
const TASK: PickTask = {
	key: '1.1#2 down',
	question: '[▼] 동작 문장이 가리키는 콜아웃을 고르세요',
	context: ['문장: 결과 영역으로 이동'],
	options: [
		{ id: '3', text: '③ 결과 목록' },
		{ id: '4', text: '④ 닫기 버튼' }
	]
};

describe('보기 고르기 (순수 함수)', () => {
	it('스키마는 보기 id와 none만 허용한다', () => {
		expect(pickSchema(TASK).properties?.['choice']?.enum).toEqual(['3', '4', NONE_CHOICE]);
		const user = pickMessages(TASK)[1]?.content ?? '';
		expect(user).toContain('- 3: ③ 결과 목록');
		expect(user).toContain('- none:');
	});

	it('보기 안의 답만, 신뢰도 미달·none은 고르지 않음', () => {
		expect(parsePick(TASK, { choice: '3', confidence: 0.9, reason: '이름' }, [], 0.6).choice).toBe('3');
		expect(parsePick(TASK, { choice: '3', confidence: 0.4, reason: '' }, [], 0.6).choice).toBeNull();
		expect(parsePick(TASK, { choice: 'none', confidence: 0.9, reason: '' }, [], 0.6)).toMatchObject({
			choice: null,
			error: null
		});
		expect(parsePick(TASK, { choice: '9', confidence: 0.9, reason: '' }, [], 0.6).error).toMatch(/보기에 없는/);
		expect(parsePick(TASK, undefined, ['$: 형식'], 0.6).error).toMatch(/형식 오류/);
	});
});

describe('askPicks (가짜 Ollama)', () => {
	let fake: FakeOllama;
	beforeAll(async () => {
		fake = await startFakeOllama([
			{
				name: 'm',
				reply: (r) =>
					(r.messages[1]?.content ?? '').includes('결과 영역')
						? JSON.stringify({ choice: '3', confidence: 0.8, reason: '결과 낱말' })
						: '깨진 답'
			}
		]);
	});
	afterAll(async () => {
		await fake?.close();
	});

	it('차례로 묻고 결정적 옵션(온도 0·seed)을 주며, 끝나면 모델을 내린다', async () => {
		const client = new OllamaClient({ host: fake.url });
		const r = await askPicks(client, [TASK, { ...TASK, key: 'x', context: ['문장: 다른 것'] }], {
			model: 'm',
			minConfidence: 0.6,
			seed: 7,
			unloadAfter: true
		});
		expect(r.map((p) => [p.key, p.choice, p.error === null])).toEqual([
			['1.1#2 down', '3', true],
			['x', null, false]
		]);
		const chat = fake.requests.find((q) => q.path === '/api/chat')?.body as Record<string, unknown>;
		expect(chat['options']).toMatchObject({ temperature: 0, seed: 7 });
		expect(fake.requests.some((q) => q.path === '/api/generate')).toBe(true);
	});

	it('연결이 안 되면 모두 오류 (코드 판단 그대로 두게)', async () => {
		const off = new OllamaClient({ host: 'http://127.0.0.1:1', timeoutMs: 1000 });
		const r = await askPicks(off, [TASK], { model: 'm', minConfidence: 0.6, seed: 7, unloadAfter: false });
		expect(r[0]?.choice).toBeNull();
		expect(r[0]?.error).not.toBeNull();
	});
});
