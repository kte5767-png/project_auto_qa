import type { Rect } from '@auto-qa/core';
import type { DomNode, DomSnapshot } from '@auto-qa/focus';
import { describe, expect, it } from 'vitest';
import { discoverMenu, discoveredEntry } from './menuDiscover';

/** 합성 화면 (회사 자료 아님): 왼쪽 세로 메뉴 5칸 + 오른쪽 콘텐츠 카드 */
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

const MENU = ['Start', 'Find', 'Library', 'Options', 'Profile'];

function app(focusIn: 'content' | 'menu'): DomSnapshot {
	return snap([
		{ parent: -1, rect: { x: 0, y: 0, width: 1920, height: 1080 }, id: 'root' },
		{ parent: 0, rect: { x: 0, y: 0, width: 200, height: 1080 }, classes: ['side-nav'] },
		...MENU.map((t, k) => ({
			parent: 1,
			rect: { x: 10, y: 100 + k * 80, width: 180, height: 60 },
			classes: ['nav-item'],
			spotlightId: `nav-${k}`,
			focusable: true,
			focused: focusIn === 'menu' && k === 0,
			ownText: t
		})),
		{ parent: 0, rect: { x: 300, y: 0, width: 1600, height: 1080 }, classes: ['content'] },
		// 콘텐츠 카드 (가로 줄, 글자가 시트 이름과 같은 것이 하나 있어도 메뉴로 보지 않음)
		...[0, 1, 2].map((k) => ({
			parent: 7,
			rect: { x: 300 + k * 400, y: 200, width: 360, height: 200 },
			classes: ['card'],
			focusable: true,
			focused: focusIn === 'content' && k === 0,
			ownText: k === 0 ? 'Library' : `Card ${k}`
		}))
	]);
}

describe('discoverMenu', () => {
	it('시트 이름과 같은 글자 항목이 한 줄로 선 묶음을 메뉴로, 처음 포커스에서 그 쪽 방향키', () => {
		const m = discoverMenu(app('content'), ['Find', 'Options', 'Library', 'Nothing']);
		expect(m).not.toBeNull();
		expect(m?.items).toEqual(MENU);
		expect(m?.toMenu).toBe('LEFT');
		expect(m?.along).toBe('DOWN');
		expect(m?.back).toBe('UP');
		expect(m?.def.exit).toBe('RIGHT');
		expect(m?.def.selector).toBe('.nav-item');
	});
	it('처음 포커스가 메뉴 안이면 메뉴로 가는 키 없음 (나가기 키도 없음)', () => {
		const m = discoverMenu(app('menu'), ['Find', 'Options']);
		expect(m?.toMenu).toBeNull();
		expect(m?.def.exit).toBeUndefined();
	});
	it('이름이 맞는 항목이 하나뿐이면 메뉴로 보지 않음', () => {
		expect(discoverMenu(app('content'), ['Find'])).toBeNull();
	});
	it('같은 수로 맞는 줄이 둘이면 애매해서 null', () => {
		const s = snap([
			{ parent: -1, rect: { x: 0, y: 0, width: 1920, height: 1080 } },
			...['A', 'B'].map((t, k) => ({
				parent: 0,
				rect: { x: 10, y: 100 + k * 80, width: 180, height: 60 },
				classes: ['l'],
				focusable: true,
				ownText: t
			})),
			...['C', 'D'].map((t, k) => ({
				parent: 0,
				rect: { x: 500 + k * 300, y: 900, width: 200, height: 60 },
				classes: ['r'],
				focusable: true,
				ownText: t
			}))
		]);
		expect(discoverMenu(s, ['A', 'B', 'C', 'D'])).toBeNull();
	});
});

describe('discoveredEntry', () => {
	const m = discoverMenu(app('content'), ['Find', 'Options']);
	it('메뉴 쪽 키 → 줄을 따라 그 글자 항목까지 → OK (TC 메뉴 이름은 보지 않음)', () => {
		if (m === null) throw new Error('menu');
		const r = discoveredEntry(m, 'options');
		expect(r?.element).toEqual(['메뉴 (자동): Options', { selector: '.nav-item', textIncludes: 'Options' }]);
		expect(r?.entry).toEqual([
			{ waitFocus: true },
			{ press: 'LEFT', until: '메뉴 (자동)', max: 4 },
			{ press: 'DOWN', until: '메뉴 (자동): Options', max: 6, else: 'UP' },
			{ press: 'OK' }
		]);
	});
	it('메뉴에 없는 항목이면 null', () => {
		if (m === null) throw new Error('menu');
		expect(discoveredEntry(m, 'Settings')).toBeNull();
	});
});
