import { describe, expect, it } from 'vitest';
import type { RunSummary, StepChange } from './api';
import { agreeText, blockedLayers, changeKind, passRate, passTrend, summarizeChanges, transitionText } from './history';

const change = (key: string, before: StepChange['before'], after: StepChange['after']): StepChange => ({
	key,
	screen: '4.1',
	callout: '1',
	title: null,
	after,
	before,
	previousRunId: before === null ? null : 'tc-1',
	previousAt: null,
	previousTcFile: null
});

const summary = (id: string, sheets: string[], pass: number, planned: number, status: RunSummary['status'] = 'done') =>
	({
		id,
		tcFile: 'TC.xlsx',
		url: '',
		target: 'browser',
		source: 'web',
		status,
		startedAt: '',
		finishedAt: null,
		planned,
		counts: { pass, fail: 0, 'needs-review': 0, 'not-run': planned - pass },
		durationMs: 0,
		sheets,
		layers: {},
		score: null
	}) satisfies RunSummary;

describe('직전 실행 대비', () => {
	it('처음 · 같음 · 바뀜', () => {
		expect(changeKind(change('a', null, 'pass'))).toBe('first');
		expect(changeKind(change('a', 'fail', 'fail'))).toBe('same');
		expect(changeKind(change('a', 'fail', 'pass'))).toBe('changed');
	});

	it('바뀐 판정 짝을 많은 것부터 센다', () => {
		const s = summarizeChanges([
			change('a', null, 'pass'),
			change('b', 'pass', 'pass'),
			change('c', 'needs-review', 'pass'),
			change('d', 'fail', 'pass'),
			change('e', 'fail', 'pass'),
			change('f', 'pass', 'fail')
		]);
		expect(s).toMatchObject({ first: 1, same: 1, changed: 4 });
		expect(s.transitions.map(transitionText)).toEqual(['실패 → 통과 2', '통과 → 실패 1', '확인 필요 → 통과 1']);
	});
});

describe('층·정확도·통과율', () => {
	it('막힌 곳 층은 Pass·Fail을 빼고 많은 것부터', () => {
		expect(
			blockedLayers({ Pass: 10, Fail: 1, '진입 경로 없음': 3, 'TV에서만 확인': 3, '요소 대응 없음': 5 })
		).toEqual([
			['요소 대응 없음', 5],
			['TV에서만 확인', 3],
			['진입 경로 없음', 3]
		]);
	});

	it('원본 QA와 같은 판정 글', () => {
		expect(
			agreeText({ file: null, labelled: 23, decided: 19, agree: 18, falsePass: [], falseFail: ['Search!24'] })
		).toBe('원본 QA와 같은 판정 18/23 (78%) · 틀린 Pass 0');
		expect(agreeText(null)).toBeNull();
		expect(agreeText({ file: null, labelled: 0, decided: 0, agree: 0, falsePass: [], falseFail: [] })).toBeNull();
	});

	it('통과율 추이: 같은 시트 묶음의 끝난 실행만, 오래된 것부터', () => {
		const runs = [
			summary('tc-4', ['Search'], 9, 23),
			summary('tc-3', ['Search'], 1, 23, 'stopped'),
			summary('tc-2', ['Settings'], 6, 16),
			summary('tc-1', ['Search'], 8, 23),
			summary('tc-0', ['Search'], 0, 0)
		];
		expect(passTrend(runs, 'Search').map((x) => x.id)).toEqual(['tc-1', 'tc-4']);
		expect(passRate(runs[0] as RunSummary)).toBeCloseTo(9 / 23);
		expect(passRate(runs[4] as RunSummary)).toBeNull();
	});
});
