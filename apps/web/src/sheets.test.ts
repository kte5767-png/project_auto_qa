import { describe, expect, it } from 'vitest';
import type { SheetChoice } from './api';
import { initialSheets, selectedSteps, sheetDetail, toggleSheet } from './sheets';

const list: SheetChoice[] = [
	{ sheet: 'Home', auto: 147, ready: 20, chapters: ['3'] },
	{ sheet: 'Search', auto: 23, ready: 23, chapters: ['4'] },
	{ sheet: 'Settings', auto: 16, ready: 16, chapters: ['7'] },
	{ sheet: 'General', auto: 18, ready: 0, chapters: [] }
];

describe('initialSheets', () => {
	it('지난번에 고른 시트 중 지금 파일에 있는 것을 그대로', () => {
		expect(initialSheets(list, ['Settings', 'Gone'])).toEqual(['Settings']);
	});
	it('없으면 진입 경로 있는 단계가 가장 많은 시트 하나 (이름 규칙 없음)', () => {
		expect(initialSheets(list, undefined)).toEqual(['Search']);
		expect(initialSheets(list, ['Gone'])).toEqual(['Search']);
	});
	it('진입 경로가 있는 시트가 없으면 아무것도 고르지 않는다', () => {
		expect(initialSheets([{ sheet: 'A', auto: 3, ready: 0, chapters: [] }], undefined)).toEqual([]);
	});
});

describe('toggleSheet', () => {
	it('켜고 끄며, 순서는 TC 시트 순서', () => {
		const on = toggleSheet(list, ['Settings'], 'Home', true);
		expect(on).toEqual(['Home', 'Settings']);
		expect(toggleSheet(list, on, 'Home', false)).toEqual(['Settings']);
	});
});

describe('sheetDetail · selectedSteps', () => {
	it('단계 수·장 번호·진입 경로 있는 단계', () => {
		expect(sheetDetail(list[1] as SheetChoice)).toBe('자동 대상 23단계 · 화면 4.x · 앱 프로필에 진입 경로 있음 23');
		expect(sheetDetail(list[3] as SheetChoice)).toContain('화면 번호 없음');
	});
	it('고른 시트의 자동 대상 단계 합', () => {
		expect(selectedSteps(list, ['Search', 'Settings'])).toBe(39);
		expect(selectedSteps(list, [])).toBe(0);
	});
});
