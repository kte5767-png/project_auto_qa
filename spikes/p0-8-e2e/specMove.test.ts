import type { Observation, ObservedTarget } from '@auto-qa/focus';
import { DEFAULT_KEYMAP_OPTIONS, buildKeyMap } from '@auto-qa/planner';
import type { NavScreen } from '@auto-qa/planner';
import { describe, expect, it } from 'vitest';
import { checkSpecMove } from './common';
import type { ElementDef } from './scenario';

/**
 * 합성 화면 (회사 자료 아님): 9.2 화면의 ⑤ "Settings 메뉴" 버튼이 9.4 팝업을 연다. 팝업 ①은 콜아웃이 팝업 전체 하나라
 * 목업 글자에 제목 "Sort Settings"이 들어 있다. TC "[▲] “Settings” 버튼 포커스"는 팝업을 연 9.2 ⑤를 가리킨다.
 */
function target(name: string, patch: Partial<ObservedTarget> = {}): ObservedTarget {
	return {
		name,
		matched: 1,
		visible: 1,
		texts: [],
		itemCount: 1,
		itemTexts: [],
		hasFocus: false,
		focusItem: -1,
		textOverflow: { overflowing: 0, ellipsis: 0 },
		rect: [0, 0, 100, 40],
		itemRects: [],
		...patch
	};
}

function observe(focusOn: string, popupItems: string[] = ['Sort by date']): Observation {
	const popupFocused = focusOn === 'popup';
	return {
		focus: { text: popupFocused ? 'On' : 'Settings', rect: [0, 0, 10, 10] } as Observation['focus'],
		targets: [
			target('9.4 ① Sort Settings', {
				texts: ['Sort Settings', ...popupItems],
				itemCount: popupItems.length,
				itemTexts: popupItems,
				hasFocus: popupFocused,
				focusItem: popupFocused ? 0 : -1,
				rect: [600, 300, 700, 400]
			}),
			target('9.2 ⑤ Sort Settings 메뉴', {
				texts: ['Settings'],
				hasFocus: focusOn === 'menu',
				focusItem: focusOn === 'menu' ? 0 : -1,
				rect: [1700, 40, 120, 60]
			})
		],
		viewport: [1920, 1080],
		errors: []
	};
}

const popup: NavScreen = {
	screenId: '9.4',
	title: 'Sort Settings',
	callouts: [
		{
			no: '1',
			names: ['Sort Settings'],
			texts: ['Sort Settings', 'Sort by date'],
			rect: { x: 600, y: 300, w: 700, h: 400 } as unknown as NavScreen['callouts'][number]['rect'],
			keys: { up: '“Settings 버튼 포커스' }
		}
	]
};

const popupElements: Record<string, ElementDef> = {
	'9.4 ① Sort Settings': { selector: '.popup', callout: '9.4#1' }
};
const scope: Record<string, ElementDef> = {
	...popupElements,
	'9.2 ⑤ Sort Settings 메뉴': { selector: '.menu', callout: '9.2#5', names: ['Settings 메뉴'] }
};

function check(after: Observation, popupItems?: string[]): ReturnType<typeof checkSpecMove> {
	const navs = new Map([['9.4', popup]]);
	return checkSpecMove(
		popupElements,
		{ keyMaps: new Map([['9.4', buildKeyMap(popup)]]), options: DEFAULT_KEYMAP_OPTIONS, navs },
		observe('popup', popupItems),
		'UP',
		after,
		new Map(),
		scope,
		{ screen: '9.4', no: '1', texts: { up: '[▲] : “Settings” 버튼 포커스' } }
	);
}

describe('checkSpecMove — 이름을 목록이 아닌 자기 콜아웃의 항목으로 읽은 경우 (Search!34)', () => {
	it('팝업 안 목업 제목 속 낱말이어도, 팝업이 목록이 아니면 이름이 가리키는 다른 요소(팝업을 연 버튼)로 본다', () => {
		const r = check(observe('menu'));
		expect(r.verdict).toBe('pass');
		expect(r.explanation).toContain('9.2 ⑤ Sort Settings 메뉴');
	});

	it('그 버튼이 아닌 곳으로 가면 Fail (자기 자리에 남아도 Pass로 보지 않음)', () => {
		const r = check(observe('popup'));
		expect(r.verdict).toBe('fail');
		expect(r.explanation).toContain('기대 9.2 ⑤ Sort Settings 메뉴');
	});

	it('누르기 전 요소가 목록이면 예전처럼 같은 목록의 항목으로 본다', () => {
		const items = ['Settings', 'Sort by date'];
		const before = observe('popup', items);
		const popupTarget = before.targets[0] as ObservedTarget;
		popupTarget.focusItem = 1;
		const after = observe('popup', items);
		(after.targets[0] as ObservedTarget).focusItem = 0;
		const r = checkSpecMove(
			popupElements,
			{
				keyMaps: new Map([['9.4', buildKeyMap(popup)]]),
				options: DEFAULT_KEYMAP_OPTIONS,
				navs: new Map([['9.4', popup]])
			},
			before,
			'UP',
			after,
			new Map(),
			scope,
			{ screen: '9.4', no: '1', texts: { up: '[▲] : “Settings” 버튼 포커스' } }
		);
		expect(r.explanation).not.toContain('9.2 ⑤');
	});
});
