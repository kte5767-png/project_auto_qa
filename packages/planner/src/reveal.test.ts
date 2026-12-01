import type { Rect } from '@auto-qa/core';
import type { DomNode, DomSnapshot } from '@auto-qa/focus';
import { describe, expect, it } from 'vitest';
import type { AppCalloutLink } from './appLink';
import type { NavCallout } from './keymap';
import { needsReveal, revealKey, revealedLink } from './reveal';

const r = (x: number, y: number, width: number, height: number): Rect => ({ x, y, width, height });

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

/** 결과 격자 (카드 4장) — 내리면 오른쪽 아래에 "맨 위로" 버튼이 생긴다 */
const cards = (top: number, first: number): (Partial<DomNode> & { parent: number; rect: Rect })[] =>
	[0, 1, 2, 3].map((k) => ({
		parent: 1,
		classes: ['Card_card', 'spottable'],
		spotlightId: `grid-item-${first + k}`,
		focusable: true,
		focused: first === 0 && k === 0,
		rect: r(100 + k * 440, top, 420, 360)
	}));
const BEFORE = snap([
	{ parent: -1, tag: 'body', rect: r(0, 0, 1920, 1080) },
	{ parent: 0, spotlightId: 'result-grid', container: true, focusable: true, rect: r(0, 200, 1920, 880) },
	...cards(280, 0)
]);
const AFTER = snap([
	{ parent: -1, tag: 'body', rect: r(0, 0, 1920, 1080) },
	{ parent: 0, spotlightId: 'result-grid', container: true, focusable: true, rect: r(0, 200, 1920, 880) },
	...cards(280, 8),
	{
		parent: 0,
		tag: 'button',
		classes: ['GoTop_btn', 'spottable'],
		spotlightId: 'go-top-button',
		focusable: true,
		rect: r(1780, 940, 90, 90)
	}
]);
const TOP: NavCallout = {
	no: '4',
	names: ['Back to Top 버튼'],
	texts: [],
	rect: r(1770, 930, 100, 100),
	keys: { up: '위 쉘프 영역 마지막 포커스로 이동' }
};

const link = (over: Partial<AppCalloutLink>): AppCalloutLink => ({
	no: '4',
	name: null,
	best: null,
	sameBox: [],
	selector: null,
	ambiguous: false,
	alternatives: [],
	reason: '',
	...over
});

describe('needsReveal', () => {
	it('못 골랐거나, 애매하면서 선택자가 하나로·안정적으로 정해지지 않으면 다시 찾아본다 (목업 위치가 있을 때만)', () => {
		expect(needsReveal(link({}), TOP)).toBe(true);
		const sel = { node: 3, count: 1, selector: '[data-spotlight-id="grid-item-3"]', unique: true, stable: false };
		const best = {
			node: 3,
			nodes: [3],
			score: 0.4,
			text: 0,
			overlap: 0,
			near: 0.9,
			focus: 1,
			texts: [],
			rect: r(0, 0, 1, 1)
		};
		expect(needsReveal(link({ best, selector: sel, ambiguous: true }), TOP)).toBe(true);
		expect(needsReveal(link({ best, selector: { ...sel, stable: true }, ambiguous: true }), TOP)).toBe(false);
		expect(needsReveal(link({ best, selector: sel, ambiguous: false }), TOP)).toBe(false);
		expect(needsReveal(link({}), { ...TOP, rect: null })).toBe(false);
	});
});

describe('revealKey', () => {
	it('지금 포커스에서 목업 위치 쪽, 더 먼 축의 방향키', () => {
		expect(revealKey(r(100, 280, 420, 360), TOP.rect as Rect)).toBe('RIGHT');
		expect(revealKey(r(1700, 100, 100, 100), TOP.rect as Rect)).toBe('DOWN');
		expect(revealKey(r(1700, 1000, 100, 100), r(1700, 100, 100, 100))).toBe('UP');
		expect(revealKey(r(1700, 500, 100, 100), r(100, 500, 100, 100))).toBe('LEFT');
	});
});

describe('revealedLink', () => {
	it('화면을 움직인 뒤 새로 나타난 요소가 하나로·안정적으로 맞으면 그 연결', () => {
		const found = revealedLink(TOP, BEFORE, AFTER);
		expect(found?.selector).toMatchObject({
			selector: '[data-spotlight-id="go-top-button"]',
			unique: true,
			stable: true
		});
		expect(found?.reason).toContain('새로 나타난 요소');
	});

	it('처음 화면에도 있던 요소를 다시 고른 것이면 받아들이지 않는다', () => {
		expect(revealedLink(TOP, AFTER, AFTER)).toBeNull();
	});

	it('새 요소가 번호 이름 카드뿐이면 (선택자가 안정적이지 않음) 받아들이지 않는다', () => {
		const noButton: DomSnapshot = { ...AFTER, nodes: AFTER.nodes.slice(0, 6) };
		expect(revealedLink(TOP, BEFORE, noButton)).toBeNull();
	});
});
