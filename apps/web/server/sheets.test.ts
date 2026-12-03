import type { TcCase, TcStep } from '@auto-qa/tc';
import { describe, expect, it } from 'vitest';
import { profileScreenIds, sheetArgs, sheetChoices } from './sheets';

function step(row: number, patch: Partial<TcStep> = {}): TcStep {
	return {
		row,
		rowSpan: 1,
		stepNo: null,
		caseNo: null,
		precondition: null,
		action: null,
		actions: [],
		expected: '보임',
		expectedItems: [],
		note: null,
		resultCell: null,
		existingResult: null,
		references: [],
		targetRef: null,
		automation: 'auto',
		automationRule: '',
		automationReason: '',
		...patch
	};
}

function tcCase(sheet: string, screen: string | null, steps: TcStep[]): TcCase {
	return {
		key: `${sheet}!${steps[0]?.row ?? 0}`,
		sheet,
		id: null,
		title: null,
		category: null,
		firstRow: 0,
		lastRow: 0,
		specRef: screen === null ? null : { raw: screen, version: null, screenId: screen },
		steps
	};
}

describe('sheetChoices', () => {
	const cases = [
		tcCase('Search', '4.1', [step(9), step(10, { automation: 'manual' })]),
		tcCase('Search', '4.10', [step(20)]),
		tcCase('Home', '3.1', [step(3)]),
		tcCase('Home', '10.2', [step(4)]),
		tcCase('Home', null, [step(8)]),
		tcCase('표지', null, [step(1, { expected: null })])
	];

	it('시트 순서대로 자동 대상 단계 수·진입 경로 있는 단계 수·장 번호', () => {
		expect(sheetChoices(cases, new Set(['4.1', '3.1']))).toEqual([
			{ sheet: 'Search', auto: 2, ready: 1, chapters: ['4'] },
			{ sheet: 'Home', auto: 3, ready: 1, chapters: ['3', '10'] }
		]);
	});

	it('자동 대상 단계가 없는 시트는 빼고, 프로필이 없으면 ready 0', () => {
		const r = sheetChoices(cases, new Set());
		expect(r.map((x) => x.sheet)).toEqual(['Search', 'Home']);
		expect(r.every((x) => x.ready === 0)).toBe(true);
	});
});

describe('profileScreenIds', () => {
	it('screens 키를 읽고, 형식이 다르면 빈 집합', () => {
		expect([...profileScreenIds({ screens: { '4.1': {}, '7.1': {} } })]).toEqual(['4.1', '7.1']);
		expect(profileScreenIds(null).size).toBe(0);
		expect(profileScreenIds({ screens: 3 }).size).toBe(0);
	});
});

describe('sheetArgs', () => {
	const known = new Set(['Search', 'Settings', 'My Luggage', 'a,b']);

	it('고른 시트가 없으면 인자 없음 (예전처럼 화면 4.x)', () => {
		expect(sheetArgs(undefined, known)).toEqual([]);
		expect(sheetArgs([], known)).toEqual([]);
	});

	it('TC 파일에 있는 시트만 쉼표로 묶어 넘긴다 (공백 있는 이름도, 중복은 한 번)', () => {
		expect(sheetArgs(['Search', 'My Luggage', 'Search'], known)).toEqual(['--sheet', 'Search,My Luggage']);
	});

	it('TC 파일에 없는 이름·셸이 따로 읽는 글자는 거절', () => {
		expect(() => sheetArgs(['Search & calc'], known)).toThrow('TC 파일에 없는 시트');
		expect(() => sheetArgs(['a,b'], known)).toThrow('고를 수 없습니다');
	});
});
