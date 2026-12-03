import type { DomSnapshot } from '@auto-qa/focus';
import { describe, expect, it } from 'vitest';
import { TRUTH_DETECT_PROBE, entryReportText, gradeEntry, summarizeEntries, truthDetectProbe } from './entryGrade';

const snap = (probes: string[], width = 100): DomSnapshot => ({
	viewport: { width: 1920, height: 1080 },
	nodes: [
		{
			i: 0,
			parent: -1,
			tag: 'div',
			id: null,
			classes: [],
			spotlightId: null,
			container: false,
			role: null,
			label: null,
			ownText: '',
			value: null,
			rect: { x: 0, y: 0, width, height: 100 },
			focusable: false,
			focused: false,
			probes
		}
	],
	truncated: false,
	errors: []
});

describe('gradeEntry', () => {
	it('정답 화면 표시가 보이면 맞는 화면', () => {
		expect(gradeEntry(snap([TRUTH_DETECT_PROBE]), '.panel')).toBe('right');
	});
	it('들어갔지만 정답 표시가 없거나 안 보이면 다른 화면', () => {
		expect(gradeEntry(snap([]), '.panel')).toBe('other');
		expect(gradeEntry(snap([TRUTH_DETECT_PROBE], 0), '.panel')).toBe('other');
	});
	it('정답 프로필에 화면이 없으면 채점하지 않음, 스냅숏이 없으면 못 들어감', () => {
		expect(gradeEntry(snap([]), undefined)).toBe('no-truth');
		expect(gradeEntry(snap([]), ':not(*)')).toBe('no-truth');
		expect(gradeEntry(undefined, '.panel')).toBe('not-entered');
	});
});

describe('truthDetectProbe·요약', () => {
	it('정답 표시가 있을 때만 probe', () => {
		expect(truthDetectProbe('.a')).toEqual([{ name: TRUTH_DETECT_PROBE, selector: '.a' }]);
		expect(truthDetectProbe(undefined)).toEqual([]);
	});
	it('요약 줄', () => {
		const rows = [
			{ screen: '9.1', grade: 'right' as const },
			{ screen: '9.2', grade: 'other' as const },
			{ screen: '9.3', grade: 'not-entered' as const },
			{ screen: '9.4', grade: 'no-truth' as const }
		];
		expect(summarizeEntries(rows)).toEqual({ total: 4, entered: 3, right: 1, other: 1, noTruth: 1 });
		expect(entryReportText(rows)[0]).toBe(
			'- ① 화면 진입 (정답 프로필 화면 표시로 채점): 장 화면 4개 중 들어감 3, 맞는 화면 1, 다른 화면 1, 정답 없음 1'
		);
	});
});
