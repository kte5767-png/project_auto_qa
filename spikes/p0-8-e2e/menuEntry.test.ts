import type { Rect } from '@auto-qa/core';
import type { DomNode, DomSnapshot } from '@auto-qa/focus';
import type { NavScreen } from '@auto-qa/planner';
import type { TcCase } from '@auto-qa/tc';
import { describe, expect, it } from 'vitest';
import { menuEntry, menuItemById, seedMenu, sheetMenuTargets, tabTarget, tcMenuTargets } from './menuEntry';
import type { AppProfile } from './profile';

/** 합성 시드 (회사 자료 아님): 사이드 메뉴 → "Search" 항목 → OK로 들어가는 앱 */
const SEED = {
	elements: {
		'Side Menu': { selector: '.menu-item', names: ['사이드 메뉴', 'SNB'] },
		'Menu Search': { selector: '#menu-search' }
	},
	screens: {
		'2.1': {
			detect: '#search',
			entry: [
				{ waitFocus: true },
				{ press: 'LEFT', until: 'Side Menu', max: 3 },
				{ press: 'DOWN', until: 'Menu Search', max: 6, else: 'UP' },
				{ press: 'OK' },
				{ waitFor: '#1' }
			],
			callouts: {}
		},
		'2.2': { detect: '#r', from: '2.1', entry: [], callouts: {} }
	}
} as unknown as AppProfile;

describe('tcMenuTargets', () => {
	const tc = (screen: string, action: string, row = 2): TcCase =>
		({
			sheet: 'Prefs',
			specRef: { screenId: screen },
			steps: [{ row, action, precondition: null }]
		}) as unknown as TcCase;
	it('조작 문장의 "메뉴 -> 항목 버튼 선택 시" (장 안 화면만, 화면마다 처음 것)', () => {
		const out = tcMenuTargets(
			[
				tc('9.1', 'SNB -> Preferences 버튼 선택 시'),
				tc('9.1', 'SNB → Other 선택', 3),
				tc('8.1', 'SNB -> X 선택')
			],
			(s) => s.startsWith('9')
		);
		expect(out).toEqual([
			{ screen: '9.1', menu: 'SNB', item: 'Preferences', basis: 'TC Prefs!2 "SNB -> Preferences 버튼 선택 시"' }
		]);
	});
	it('화살표가 없으면 아님', () => {
		expect(tcMenuTargets([tc('9.1', '(1) Title 영역')], () => true)).toEqual([]);
	});
});

describe('menuEntry', () => {
	it('시드 첫 화면 진입에서 메뉴 항목만 TC 글자 항목으로 바꾸고, 화면 고유 단계(waitFor #1)는 뺀다', () => {
		const r = menuEntry(SEED, 'snb', 'Preferences');
		expect(r?.element).toEqual(['Side Menu: Preferences', { selector: '.menu-item', textIncludes: 'Preferences' }]);
		expect(r?.entry).toEqual([
			{ waitFocus: true },
			{ press: 'LEFT', until: 'Side Menu', max: 3 },
			{ press: 'DOWN', until: 'Side Menu: Preferences', max: 6, else: 'UP' },
			{ press: 'OK' }
		]);
	});
	it('메뉴 이름이 시드 요소와 맞지 않으면 null', () => {
		expect(menuEntry(SEED, 'GNB', 'Preferences')).toBeNull();
	});
});

function snap(defs: (Partial<DomNode> & { parent: number; rect: Rect })[]): DomSnapshot {
	return {
		viewport: { width: 1920, height: 1080 },
		nodes: defs.map((d, i) => ({
			i,
			tag: 'div',
			id: null,
			classes: [],
			spotlightId: null,
			container: false,
			role: null,
			label: null,
			ownText: '',
			value: null,
			focusable: false,
			focused: false,
			probes: [],
			...d
		})),
		truncated: false,
		errors: []
	};
}

describe('tabTarget', () => {
	const nav = (name: string): NavScreen => ({
		screenId: '9.3',
		title: null,
		callouts: [{ no: '1', names: [name], texts: [], rect: null, keys: {} }]
	});
	const s = snap([
		{ parent: -1, rect: { x: 0, y: 0, width: 400, height: 600 }, spotlightId: 'menu' },
		{
			parent: 0,
			rect: { x: 0, y: 0, width: 400, height: 60 },
			spotlightId: 'tab-0',
			classes: ['tab'],
			focusable: true,
			ownText: 'General'
		},
		{
			parent: 0,
			rect: { x: 0, y: 70, width: 400, height: 60 },
			spotlightId: 'tab-1',
			classes: ['tab'],
			focusable: true,
			ownText: 'Region  Settings'
		},
		{ parent: -1, rect: { x: 500, y: 0, width: 400, height: 60 }, ownText: 'Region Settings' }
	]);
	it('글자가 콜아웃 ① 이름과 같은 포커스 가능 요소 하나 → 번호 id는 불안정하므로 형제 탭 묶음 선택자 + 글자', () => {
		expect(tabTarget(nav('Region Settings'), s)).toEqual({
			no: '1',
			def: { selector: '.tab', textIncludes: 'Region Settings' }
		});
	});
	it('자기만 가리키는 안정적인 선택자가 있으면 그것', () => {
		const s2 = snap([
			{ parent: -1, rect: { x: 0, y: 0, width: 400, height: 600 } },
			{
				parent: 0,
				rect: { x: 0, y: 0, width: 400, height: 60 },
				spotlightId: 'general',
				focusable: true,
				ownText: 'General'
			}
		]);
		expect(tabTarget(nav('General'), s2)).toEqual({ no: '1', def: { selector: '[data-spotlight-id="general"]' } });
	});
	it('없으면 null', () => {
		expect(tabTarget(nav('About'), s)).toBeNull();
	});
	it('① 이름이 없으면 다음 번호 콜아웃으로, aria 이름으로도 맞춘다 (보이는 글자를 고름)', () => {
		const s3 = snap([
			{ parent: -1, rect: { x: 0, y: 0, width: 400, height: 600 } },
			{
				parent: 0,
				rect: { x: 0, y: 0, width: 400, height: 60 },
				spotlightId: 'tab-0',
				classes: ['tab'],
				focusable: true,
				label: 'General. Tab 1',
				ownText: 'General'
			},
			{
				parent: 0,
				rect: { x: 0, y: 70, width: 400, height: 60 },
				spotlightId: 'tab-1',
				classes: ['tab'],
				focusable: true,
				label: 'Licence. Tab 2',
				ownText: 'Licence'
			}
		]);
		const n: NavScreen = {
			screenId: '9.5',
			title: null,
			callouts: [
				{ no: '3', names: ['Licence'], texts: [], rect: null, keys: {} },
				{ no: '1', names: [], texts: [], rect: null, keys: {} }
			]
		};
		expect(tabTarget(n, s3)).toEqual({ no: '3', def: { selector: '.tab', textIncludes: 'Licence' } });
	});
});

describe('메뉴 문장 고르기·시트 이름', () => {
	const tc = (sheet: string, screen: string, action: string, row = 2): TcCase =>
		({ sheet, specRef: { screenId: screen }, steps: [{ row, action, precondition: null }] }) as unknown as TcCase;

	it('메뉴로 만들 수 없는 화살표 줄은 건너뛰고 다음 줄을 본다', () => {
		const c = {
			sheet: 'Bag',
			specRef: { screenId: '9.5' },
			steps: [
				{ row: 3, action: '로그인 상태에서 “Bag” 진입 -> 우측 상단 Alarm 버튼 선택 시', precondition: null },
				{ row: 4, action: 'SNB -> “Bag” 버튼 선택 시', precondition: null }
			]
		} as unknown as TcCase;
		const out = tcMenuTargets(
			[c],
			() => true,
			(m, i) => menuEntry(SEED, m, i) !== null
		);
		expect(out.map((t) => [t.menu, t.item, t.basis])).toEqual([
			['SNB', 'Bag', 'TC Bag!4 "SNB -> “Bag” 버튼 선택 시"']
		]);
	});
	it('시드 첫 화면 진입이 쓰는 메뉴', () => {
		expect(seedMenu(SEED)).toBe('Side Menu');
	});
	it('시트마다 장에서 가장 앞 번호 화면을 시트 이름 항목으로', () => {
		const out = sheetMenuTargets(
			[tc('Bag', '9.10', 'x'), tc('Bag', '9.2', 'y'), tc('Other', '8.1', 'z')],
			(s) => s.startsWith('9'),
			'Side Menu'
		);
		expect(out).toEqual([
			{ screen: '9.2', menu: 'Side Menu', item: 'Bag', basis: 'TC 시트 이름 "Bag"을 Side Menu 항목으로' }
		]);
	});
	it('화면설계서 화면 목록을 주면 그 장의 가장 앞 화면(장의 첫 화면)으로', () => {
		const out = sheetMenuTargets([tc('Bag', '9.7', 'x')], (s) => s === '9' || s.startsWith('9.'), 'Side Menu', [
			'8.1',
			'9',
			'9.3'
		]);
		expect(out.map((x) => x.screen)).toEqual(['9']);
	});
	it('장의 첫 화면이 조건이 붙은 상태("바탕 - 상태")면 같은 바탕만 있는 제목의 화면으로 (메뉴로 들어가면 기본 상태)', () => {
		const titles = new Map<string, string | null>([
			['9.1', 'My Bag - 로그인 안 했을 때'],
			['9.2', 'My Bag - 담은 것이 없을 경우'],
			['9.3', 'My Bag'],
			['9.4', 'Bag Detail']
		]);
		const ids = ['9.1', '9.2', '9.3', '9.4'];
		const inNine = (s: string): boolean => s.startsWith('9.');
		expect(
			sheetMenuTargets([tc('Bag', '9.4', 'x')], inNine, 'Side Menu', ids, titles).map((x) => x.screen)
		).toEqual(['9.3']);
		// 바탕만 있는 제목이 없으면 그대로 첫 화면, 첫 화면에 상태가 없어도 그대로
		const noBare = new Map(titles);
		noBare.set('9.3', 'My Bag - 담은 것이 있을 경우');
		expect(sheetMenuTargets([tc('Bag', '9.4', 'x')], inNine, 'Side Menu', ids, noBare)[0]?.screen).toBe('9.1');
		expect(sheetMenuTargets([tc('Bag', '9.4', 'x')], inNine, 'Side Menu', ['9.3', '9.4'], titles)[0]?.screen).toBe(
			'9.3'
		);
	});
});

describe('menuItemById', () => {
	const gnb = (id: string, text: string, i: number) => ({
		i,
		parent: 0,
		tag: 'div',
		id: null,
		classes: [],
		spotlightId: id,
		container: false,
		role: null,
		label: null,
		ownText: text,
		value: null,
		rect: { x: 0, y: i * 80, width: 300, height: 70 },
		focusable: true,
		focused: false,
		probes: []
	});
	const snap: DomSnapshot = {
		viewport: { width: 1920, height: 1080 },
		nodes: [
			{ ...gnb('root', '', 0), parent: -1, spotlightId: null },
			gnb('nav_account_menu', 'Kim Tae', 1),
			gnb('nav_home_menu', 'Home', 2),
			gnb('nav_bag_menu', 'My Bag', 3)
		],
		truncated: false,
		errors: []
	};
	it('메뉴 항목 글자가 없으면 id 낱말로 하나를 고른다 (사용자 이름으로 바뀐 계정 항목)', () => {
		expect(menuItemById(snap, '[data-spotlight-id$="_menu"]', 'My Account')).toEqual({
			selector: '[data-spotlight-id="nav_account_menu"]'
		});
	});
	it('글자로 찾을 수 있거나, id 낱말로도 하나로 못 고르면 null', () => {
		expect(menuItemById(snap, '[data-spotlight-id$="_menu"]', 'Home')).toBeNull();
		expect(menuItemById(snap, '[data-spotlight-id$="_menu"]', 'Settings')).toBeNull();
		expect(menuItemById(snap, '[data-spotlight-id$="_menu"]', 'Go')).toBeNull();
	});
});
