import type { Rect } from '@auto-qa/core';
import type { DomNode, DomSnapshot } from '@auto-qa/focus';
import type { NavScreen } from '@auto-qa/planner';
import type { TcCase } from '@auto-qa/tc';
import { describe, expect, it } from 'vitest';
import { menuEntry, tabTarget, tcMenuTargets } from './menuEntry';
import type { AppProfile } from './profile';

/** 합성 씨앗 (회사 자료 아님): 사이드 메뉴 → "Search" 항목 → OK로 들어가는 앱 */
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
	it('씨앗 첫 화면 진입에서 메뉴 항목만 TC 글자 항목으로 바꾸고, 화면 고유 단계(waitFor #1)는 뺀다', () => {
		const r = menuEntry(SEED, 'snb', 'Preferences');
		expect(r?.element).toEqual(['Side Menu: Preferences', { selector: '.menu-item', textIncludes: 'Preferences' }]);
		expect(r?.entry).toEqual([
			{ waitFocus: true },
			{ press: 'LEFT', until: 'Side Menu', max: 3 },
			{ press: 'DOWN', until: 'Side Menu: Preferences', max: 6, else: 'UP' },
			{ press: 'OK' }
		]);
	});
	it('메뉴 이름이 씨앗 요소와 맞지 않으면 null', () => {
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
