import type { TcCase, TcStep } from '@auto-qa/tc';
import { describe, expect, it } from 'vitest';
import { parseSheetList, selectSteps } from './selectSteps';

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
		firstRow: steps[0]?.row ?? 0,
		lastRow: steps.at(-1)?.row ?? 0,
		specRef: screen === null ? null : { raw: screen, version: null, screenId: screen },
		steps
	};
}

const cases = [
	tcCase('Search', '4.1', [step(9), step(10, { automation: 'manual' }), step(11, { expected: '  ' })]),
	tcCase('Search', '4.10', [step(20)]),
	tcCase('Settings', '7.1', [step(5), step(6)]),
	tcCase('Home', '3.1', [step(3)]),
	tcCase('Home', null, [step(8)])
];
const keys = (r: ReturnType<typeof selectSteps>): string[] => r.selected.map(([c, s]) => `${c.sheet}!${s.row}`);

describe('parseSheetList', () => {
	it('쉼표로 나누고 공백·빈 값·중복을 뺀다', () => {
		expect(parseSheetList(' Search , Settings,,Search ')).toEqual(['Search', 'Settings']);
	});
	it('없거나 비면 null (화면 번호로 고르는 예전 방식)', () => {
		expect(parseSheetList(undefined)).toBeNull();
		expect(parseSheetList(' , ')).toBeNull();
	});
});

describe('selectSteps', () => {
	it('시트를 주지 않으면 화면 번호 앞부분으로 고른다 (4 = 4.x, 40.x는 아님)', () => {
		const r = selectSteps(cases, { sheets: null, screen: '4', only: null });
		expect(keys(r)).toEqual(['Search!9', 'Search!20']);
		expect(r.scope).toBe('화면 4.x');
	});

	it('시트를 고르면 화면 번호와 상관없이 그 시트의 자동 대상 단계 (화면 번호 없는 단계도)', () => {
		const r = selectSteps(cases, { sheets: ['Settings', 'Home'], screen: '4', only: null });
		expect(keys(r)).toEqual(['Settings!5', 'Settings!6', 'Home!3', 'Home!8']);
		expect(r.scope).toBe('시트 Settings, Home');
		expect(r.unknownSheets).toEqual([]);
	});

	it('수동 단계·기대 결과가 빈 단계는 고르지 않는다', () => {
		expect(keys(selectSteps(cases, { sheets: ['Search'], screen: '4', only: null }))).toEqual([
			'Search!9',
			'Search!20'
		]);
	});

	it('TC 파일에 없는 시트 이름은 따로 알려 준다', () => {
		const r = selectSteps(cases, { sheets: ['Search', 'Serach'], screen: '4', only: null });
		expect(r.unknownSheets).toEqual(['Serach']);
		expect(keys(r)).toEqual(['Search!9', 'Search!20']);
	});

	it('only가 있으면 고른 범위 안에서 그 단계만', () => {
		const only = new Set(['Settings!6', 'Search!9']);
		expect(keys(selectSteps(cases, { sheets: ['Settings'], screen: '4', only }))).toEqual(['Settings!6']);
	});
});
