import { describe, expect, it } from 'vitest';
import { applyCross, compareItem, countCross, crossStatus, crossSummary, DEFAULT_CROSS_OPTIONS } from './cross';
import type { CrossItem } from './cross';

const ai = (verdict: 'pass' | 'fail' | 'uncertain' | null, confidence: number | null = 0.9, reason = '근거') => ({
	verdict,
	confidence,
	reason,
	error: verdict === null ? '연결 실패' : null,
	ms: 1000
});

const item = (
	mode: CrossItem['mode'],
	code: CrossItem['code'],
	opinion: ReturnType<typeof ai> | null,
	clause = '포커스가 이동한다'
): CrossItem => ({ clause, kind: 'focus', mode, code, ai: opinion });

describe('compareItem', () => {
	it('코드가 판정한 조건: 같으면 일치, 반대면 불일치', () => {
		expect(compareItem(item('shadow', 'pass', ai('pass')))).toBe('agree');
		expect(compareItem(item('shadow', 'fail', ai('fail')))).toBe('agree');
		expect(compareItem(item('shadow', 'pass', ai('fail')))).toBe('disagree');
		expect(compareItem(item('shadow', 'fail', ai('pass')))).toBe('disagree');
	});

	it('AI 판단 불가·오류·신뢰도 미달은 판단 불가, 묻지 못하면 skipped', () => {
		expect(compareItem(item('shadow', 'pass', ai('uncertain')))).toBe('uncertain');
		expect(compareItem(item('shadow', 'pass', ai(null)))).toBe('uncertain');
		expect(compareItem(item('shadow', 'pass', ai('fail', 0.3)))).toBe('uncertain');
		expect(compareItem(item('shadow', 'pass', null))).toBe('skipped');
	});

	it('코드가 정하지 못한 조건은 AI 의견만 (확정하지 않음)', () => {
		expect(compareItem(item('review', 'needs-review', ai('pass')))).toBe('opinions');
		expect(compareItem(item('review', 'needs-review', ai(null)))).toBe('uncertain');
	});
});

describe('crossStatus / countCross', () => {
	it('불일치가 하나라도 있으면 불일치, 아니면 일치가 있으면 일치', () => {
		const c = countCross([
			item('shadow', 'pass', ai('pass')),
			item('shadow', 'pass', ai('uncertain')),
			item('review', 'needs-review', ai('fail')),
			item('shadow', 'pass', null)
		]);
		expect(c).toEqual({ agree: 1, disagree: 0, uncertain: 1, skipped: 1, opinions: 1 });
		expect(crossStatus(c)).toBe('agree');
		expect(crossStatus({ ...c, disagree: 1 })).toBe('disagree');
		expect(crossStatus({ agree: 0, disagree: 0, uncertain: 0, skipped: 2, opinions: 0 })).toBe('not-checked');
		expect(crossStatus({ agree: 0, disagree: 0, uncertain: 0, skipped: 0, opinions: 1 })).toBe('uncertain');
		expect(crossSummary(c)).toBe('코드·AI 일치 1 · 불일치 0 · 판단 불가 1 · AI 의견 1 · 못 물음 1');
	});
});

describe('applyCross', () => {
	const pass = { status: 'pass' as const, explanation: '' };
	const fail = { status: 'fail' as const, explanation: '기대: 3개 / 실제: 2개' };

	it('표시만(mark): 불일치여도 판정·설명은 코드 그대로', () => {
		const r = applyCross(pass, 'gemma4:e4b', [item('shadow', 'pass', ai('fail'))]);
		expect(r.status).toBe('pass');
		expect(r.explanation).toBe('');
		expect(r.cross).toMatchObject({ status: 'disagree', model: 'gemma4:e4b', changed: false });
	});

	it('일치 시에만 확정(review): 코드 Pass + AI Fail → 확인 필요, 두 의견을 설명에', () => {
		const opts = { ...DEFAULT_CROSS_OPTIONS, onDisagree: 'review' as const };
		const r = applyCross(pass, 'm', [item('shadow', 'pass', ai('fail', 0.8, '버튼이 안 보임'))], opts);
		expect(r.status).toBe('needs-review');
		expect(r.explanation).toBe(
			'[교차 확인 불일치] "포커스가 이동한다" — 코드 통과, 로컬 AI 실패 (신뢰도 0.80) — 버튼이 안 보임'
		);
		expect(r.cross.changed).toBe(true);
	});

	it('일치 시에만 확정(review): 코드 Fail + AI Pass → 확인 필요, 코드 설명도 남김', () => {
		const opts = { ...DEFAULT_CROSS_OPTIONS, onDisagree: 'review' as const };
		const r = applyCross(fail, 'm', [item('shadow', 'fail', ai('pass'))], opts);
		expect(r.status).toBe('needs-review');
		expect(r.explanation.split('\n')).toEqual([
			'[교차 확인 불일치] "포커스가 이동한다" — 코드 실패, 로컬 AI 통과 (신뢰도 0.90) — 근거',
			'기대: 3개 / 실제: 2개'
		]);
	});

	it('일치·판단 불가면 어떤 설정이든 그대로', () => {
		const opts = { ...DEFAULT_CROSS_OPTIONS, onDisagree: 'review' as const };
		expect(applyCross(fail, 'm', [item('shadow', 'fail', ai('fail'))], opts)).toMatchObject({
			status: 'fail',
			cross: { status: 'agree', changed: false }
		});
		expect(applyCross(pass, 'm', [item('shadow', 'pass', ai('uncertain'))], opts).status).toBe('pass');
		expect(applyCross({ status: 'not-run', explanation: 'x' }, 'm', [], opts).cross.status).toBe('not-checked');
	});

	it('확인 필요 단계는 AI가 통과로 봐도 확인 필요 그대로 (AI 혼자 Pass 확정 안 함)', () => {
		const opts = { ...DEFAULT_CROSS_OPTIONS, onDisagree: 'review' as const };
		const r = applyCross(
			{ status: 'needs-review', explanation: 'TV에서만' },
			'm',
			[item('review', 'needs-review', ai('pass', 0.99))],
			opts
		);
		expect(r).toMatchObject({ status: 'needs-review', explanation: 'TV에서만', cross: { status: 'uncertain' } });
	});
});
