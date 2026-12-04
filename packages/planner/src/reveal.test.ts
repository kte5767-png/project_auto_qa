import type { Rect } from '@auto-qa/core';
import type { DomNode, DomSnapshot } from '@auto-qa/focus';
import { describe, expect, it } from 'vitest';
import type { AppCalloutLink } from './appLink';
import type { NavCallout } from './keymap';
import { borrowSameName, needsReveal, revealKey, revealedLink } from './reveal';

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

	it('처음 화면에도 보이던 요소를 다시 고른 것이면 받아들이지 않는다', () => {
		expect(revealedLink(TOP, AFTER, AFTER)).toBeNull();
	});

	it('처음부터 DOM에 있었어도 화면 밖(페이지 아래)에 있다가 보이게 된 요소는 새로 나타난 것', () => {
		const offscreen = snap([
			...BEFORE.nodes,
			{
				parent: 0,
				tag: 'button',
				classes: ['GoTop_btn', 'spottable'],
				spotlightId: 'go-top-button',
				focusable: true,
				rect: r(1780, 1146, 90, 90)
			}
		]);
		expect(revealedLink(TOP, offscreen, AFTER)?.selector?.selector).toBe('[data-spotlight-id="go-top-button"]');
	});

	it('새 요소가 번호 이름 카드뿐이면 (선택자가 안정적이지 않음) 받아들이지 않는다', () => {
		const noButton: DomSnapshot = { ...AFTER, nodes: AFTER.nodes.slice(0, 6) };
		expect(revealedLink(TOP, BEFORE, noButton)).toBeNull();
	});
});

describe('revealedLink: 목업 위치가 화면 밖일 때', () => {
	it('새로 나타난 포커스 항목 중 하나로·안정적으로 정해지는 것을 가로 위치로 고른다', () => {
		const below: NavCallout = { ...TOP, rect: r(916, 1272, 222, 74) };
		const end = snap([
			{ parent: -1, tag: 'body', rect: r(0, 0, 1920, 1080) },
			{ parent: 0, spotlightId: 'result-grid', container: true, focusable: true, rect: r(0, 200, 1920, 880) },
			...cards(280, 96),
			{
				parent: 0,
				classes: ['GoTop_btn', 'spottable'],
				spotlightId: 'go-top-button',
				focusable: true,
				rect: r(830, 922, 260, 72)
			}
		]);
		expect(revealedLink(below, BEFORE, end)?.selector?.selector).toBe('[data-spotlight-id="go-top-button"]');
		// 화면 안 목업이면 가로 위치만으로 고르지 않는다
		expect(revealedLink({ ...below, rect: r(100, 100, 50, 50) }, BEFORE, end)).toBeNull();
	});
});

describe('borrowSameName', () => {
	const PAGE = snap([
		{ parent: -1, tag: 'body', rect: r(0, 0, 1920, 1080) },
		{ parent: 0, classes: ['NoResult_desc'], rect: r(680, 650, 560, 42) },
		{ parent: 0, spotlightId: 'suggestions', container: true, focusable: true, rect: r(440, 740, 1000, 60) }
	]);
	const desc = { node: 1, count: 1, selector: '.NoResult_desc', unique: true, stable: true };
	const best = {
		node: 1,
		nodes: [1],
		score: 0.33,
		text: 0.3,
		overlap: 0.1,
		near: 1,
		focus: null,
		texts: [],
		rect: r(680, 650, 560, 42)
	};
	const keywords: NavCallout = {
		no: '2',
		names: ['추천 키워드'],
		texts: ['예시'],
		rect: r(548, 438, 833, 278),
		keys: {}
	};
	const known = [
		{
			screen: '4.6',
			no: '3',
			names: ['추천  키워드'],
			selector: {
				node: 9,
				count: 1,
				selector: '[data-spotlight-id="suggestions"]',
				unique: true,
				stable: true,
				items: '.Chip'
			}
		}
	];

	it('애매하게 고른 콜아웃은 다른 화면의 같은 이름 콜아웃 선택자가 이 화면에도 맞으면 그 요소로', () => {
		const out = borrowSameName(keywords, link({ best, selector: desc, ambiguous: true }), known, PAGE);
		expect(out?.selector).toMatchObject({ selector: '[data-spotlight-id="suggestions"]', node: 2, items: '.Chip' });
		expect(out?.reason).toContain('4.6 3번');
	});

	it('확실하게 고른 콜아웃, 이름이 다른 콜아웃, 이 화면에 없는 선택자는 그대로', () => {
		expect(borrowSameName(keywords, link({ best, selector: desc, ambiguous: false }), known, PAGE)).toBeNull();
		expect(
			borrowSameName(
				{ ...keywords, names: ['안내 문구'] },
				link({ best, selector: desc, ambiguous: true }),
				known,
				PAGE
			)
		).toBeNull();
		const first = known[0] as (typeof known)[number];
		const other = [{ ...first, selector: { ...first.selector, selector: '#none' } }];
		expect(borrowSameName(keywords, link({ best, selector: desc, ambiguous: true }), other, PAGE)).toBeNull();
	});
});
