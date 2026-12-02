import { describe, expect, it } from 'vitest';
import type { CrossItem, RunCross } from './api';
import { aiText, crossFor, itemRelation, runCrossText } from './cross';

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
