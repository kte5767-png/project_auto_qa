import type { RemoteKey } from '@auto-qa/core';
import type { DomNode, DomSnapshot } from '@auto-qa/focus';
import { childrenOf, isAncestorNode, nodeTexts } from '@auto-qa/focus';
import { matchSelector, selectorFor } from '@auto-qa/planner';
import type { ElementDef, EntryStep } from './scenario';

/**
 * 씨앗 없이 메뉴 찾기 (씨앗 없는 자동 프로필, 결정로그 초안 2026-12-03-씨앗없는자동프로필).
 *
 * 씨앗 프로필은 사람이 "메뉴 요소 선택자 + 첫 화면까지 가는 키"를 적었다. 여기서는 앱을 연 첫 화면 스냅숏에서
 * 글자가 TC 시트 이름(장 이름)과 같은 포커스 가능 요소들이 한 줄로 늘어선 묶음을 메뉴로 보고,
 * 처음 포커스에서 그 묶음 쪽 방향키 → 메뉴 줄 방향키로 항목까지 → OK 진입을 만든다. 순수 함수
 */

export interface MenuDiscoverOptions {
	/** 이름이 맞는 항목이 이만큼 있어야 메뉴로 본다 */
	minHits: number;
	/** 한 줄로 볼 중심 좌표 차이 상한 (px) */
	alignPx: number;
	/** 메뉴 묶음의 포커스 가능 항목 수 상한 (넘으면 화면 전체 같은 큰 묶음) */
	maxItems: number;
	/** 처음 포커스에서 메뉴까지 누를 키 수 상한 */
	maxKeysToMenu: number;
	/** 만든 메뉴 요소 이름 (진입 경로의 until) */
	name: string;
	/** 화면설계서 장이 메뉴 항목 글자를 이만큼(서로 다른 항목) 언급해야 그 장 제목을 메뉴의 다른 이름으로 본다 */
	minSpecHits: number;
}

export const DEFAULT_MENU_DISCOVER_OPTIONS: MenuDiscoverOptions = {
	minHits: 2,
	alignPx: 8,
	maxItems: 16,
	maxKeysToMenu: 4,
	name: '메뉴 (자동)',
	minSpecHits: 3
};

export interface DiscoveredMenu {
	name: string;
	/** 메뉴 항목 전체를 가리키는 선택자 (항목은 textIncludes로 고른다), 나가기 키 = 메뉴로 온 키의 반대 */
	def: ElementDef;
	/** 메뉴 항목 글자 (보이는 글자 첫 줄) */
	items: string[];
	/** 처음 포커스에서 메뉴로 가는 키 (이미 메뉴에 있으면 null) */
	toMenu: RemoteKey | null;
	/** 메뉴 줄을 따라 항목을 찾는 키와 끝에서 되돌아오는 키 */
	along: RemoteKey;
	back: RemoteKey;
	/** 근거 (리포트용, 글자 대신 개수·방향만) */
	note: string;
}

const clean = (t: string): string => t.replace(/\s+/g, ' ').trim().toLowerCase();
const visible = (n: DomNode): boolean => n.rect.width > 0 && n.rect.height > 0;
const cx = (n: DomNode): number => n.rect.x + n.rect.width / 2;
const cy = (n: DomNode): number => n.rect.y + n.rect.height / 2;
const OPPOSITE: Record<string, RemoteKey> = { LEFT: 'RIGHT', RIGHT: 'LEFT', UP: 'DOWN', DOWN: 'UP' };

/** 같은 축(세로 줄 = 중심 x, 가로 줄 = 중심 y)에 늘어선 묶음들. 두 개 이상인 것만 */
function lines(nodes: readonly DomNode[], alignPx: number): { axis: 'vertical' | 'horizontal'; nodes: DomNode[] }[] {
	const out: { axis: 'vertical' | 'horizontal'; nodes: DomNode[] }[] = [];
	for (const axis of ['vertical', 'horizontal'] as const) {
		const at = axis === 'vertical' ? cx : cy;
		const used = new Set<number>();
		for (const n of nodes) {
			if (used.has(n.i)) continue;
			const group = nodes.filter((m) => !used.has(m.i) && Math.abs(at(m) - at(n)) <= alignPx);
			for (const m of group) used.add(m.i);
			if (group.length >= 2) out.push({ axis, nodes: group });
		}
	}
	return out;
}

/** 공통 조상 (모두를 감싸는 가장 가까운 요소). 없으면 -1 */
function commonAncestor(snapshot: DomSnapshot, nodes: readonly DomNode[]): number {
	const [first] = nodes;
	if (first === undefined) return -1;
	for (let a = first.parent; a >= 0; a = snapshot.nodes[a]?.parent ?? -1) {
		if (nodes.every((n) => isAncestorNode(snapshot, a, n.i))) return a;
	}
	return -1;
}

/**
 * 첫 화면 스냅숏에서 메뉴를 찾는다. wanted = TC 시트 이름 등 메뉴 항목일 법한 이름. 못 찾거나 애매하면(같은 수로 맞는 줄이 둘) null
 */
export function discoverMenu(
	snapshot: DomSnapshot,
	wanted: readonly string[],
	options: MenuDiscoverOptions = DEFAULT_MENU_DISCOVER_OPTIONS
): DiscoveredMenu | null {
	const names = new Set(wanted.map(clean).filter((w) => w !== ''));
	const kids = childrenOf(snapshot);
	const firstText = (n: DomNode): string => nodeTexts(snapshot, n.i, 5, kids)[0] ?? '';
	const focusables = snapshot.nodes.filter((n) => n.focusable && visible(n));
	// 포커스 가능 요소 안에 포커스 가능 요소가 있으면 바깥 것은 항목이 아니다 (묶음)
	const leaves = focusables.filter((n) => !focusables.some((m) => m.i !== n.i && isAncestorNode(snapshot, n.i, m.i)));
	const hits = leaves.filter((n) => nodeTexts(snapshot, n.i, 5, kids).some((t) => names.has(clean(t))));
	const ranked = lines(hits, options.alignPx)
		.filter((l) => l.nodes.length >= options.minHits)
		.sort((a, b) => b.nodes.length - a.nodes.length);
	const best = ranked[0];
	if (best === undefined || ranked[1]?.nodes.length === best.nodes.length) return null;
	// 메뉴의 다른 항목(시트 이름이 아닌 것)까지: 공통 조상 안에서 같은 줄에 선 포커스 가능 항목
	const root = commonAncestor(snapshot, best.nodes);
	if (root < 0) return null;
	const at = best.axis === 'vertical' ? cx : cy;
	const line = at(best.nodes[0] as DomNode);
	const members = leaves.filter(
		(n) => isAncestorNode(snapshot, root, n.i) && Math.abs(at(n) - line) <= options.alignPx
	);
	if (members.length > options.maxItems) return null;
	const sel =
		selectorFor(
			snapshot,
			members.map((n) => n.i)
		) ??
		selectorFor(
			snapshot,
			best.nodes.map((n) => n.i)
		);
	if (sel === null || !sel.unique || !sel.stable) return null;
	const matched = new Set(matchSelector(snapshot, sel.selector) ?? []);
	const items = members.filter((n) => matched.has(n.i));
	if (!best.nodes.every((n) => matched.has(n.i))) return null;
	// 처음 포커스에서 메뉴 쪽 방향
	const focused = snapshot.nodes.find((n) => n.focused);
	const inMenu =
		focused !== undefined && items.some((m) => m.i === focused.i || isAncestorNode(snapshot, m.i, focused.i));
	let toMenu: RemoteKey | null = null;
	if (!inMenu) {
		if (focused === undefined) return null;
		const box = {
			left: Math.min(...items.map((m) => m.rect.x)),
			top: Math.min(...items.map((m) => m.rect.y)),
			right: Math.max(...items.map((m) => m.rect.x + m.rect.width)),
			bottom: Math.max(...items.map((m) => m.rect.y + m.rect.height))
		};
		const f = focused.rect;
		if (box.right <= f.x) toMenu = 'LEFT';
		else if (box.left >= f.x + f.width) toMenu = 'RIGHT';
		else if (box.bottom <= f.y) toMenu = 'UP';
		else if (box.top >= f.y + f.height) toMenu = 'DOWN';
		else return null;
	}
	const along: RemoteKey = best.axis === 'vertical' ? 'DOWN' : 'RIGHT';
	return {
		name: options.name,
		def: {
			selector: sel.selector,
			names: [],
			...(toMenu === null ? {} : { exit: OPPOSITE[toMenu] as RemoteKey })
		},
		items: items.map(firstText).filter((t) => t !== ''),
		toMenu,
		along,
		back: OPPOSITE[along] as RemoteKey,
		note: `${best.axis === 'vertical' ? '세로' : '가로'} 메뉴 항목 ${items.length}개 중 시트 이름과 같은 글자 ${best.nodes.length}개${toMenu === null ? ', 처음 포커스가 메뉴 안' : `, 처음 포커스에서 ${toMenu}`}`
	};
}

/** 화면설계서 한 장: 제목과 콜아웃 글자(이름·목업 글자·키 동작 설명) */
export interface SpecChapterText {
	screen: string;
	title: string;
	texts: readonly string[];
}

export interface MenuSpecName {
	/** 메뉴의 다른 이름 (그 장 제목) */
	name: string;
	screen: string;
	/** 그 장이 언급한 메뉴 항목 글자 */
	items: string[];
}

const escape = (t: string): string => t.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/**
 * 찾은 메뉴가 화면설계서의 어느 장인가 (TC가 "[◀] GNB 확장"처럼 메뉴를 장 제목으로 부른다).
 * 메뉴 항목 글자(Home·Search…)를 서로 다른 것으로 가장 많이 언급하는 장이 하나뿐이고 minSpecHits개 이상이면
 * 그 장 제목. 항목 글자는 영문·숫자 낱말 경계로만 맞춘다 ("My Luggage"가 "Luggage"에 맞지 않게). 못 정하면 null. 순수 함수
 */
export function menuSpecName(
	items: readonly string[],
	chapters: readonly SpecChapterText[],
	options: MenuDiscoverOptions = DEFAULT_MENU_DISCOVER_OPTIONS
): MenuSpecName | null {
	// 한 글자 항목(계정 머리글자 등)은 아무 글에나 맞으므로 뺀다
	const words = [...new Set(items.map(clean).filter((w) => w.length >= 2))].map((w) => ({
		w,
		re: new RegExp(`(?<![a-z0-9])${escape(w)}(?![a-z0-9])`)
	}));
	const scored = chapters
		.filter((c) => c.title.trim() !== '')
		.map((c) => {
			const text = c.texts.map(clean).join('\n');
			return { c, hit: words.filter(({ re }) => re.test(text)).map(({ w }) => w) };
		})
		.sort((a, b) => b.hit.length - a.hit.length);
	const best = scored[0];
	if (best === undefined || best.hit.length < options.minSpecHits) return null;
	if ((scored[1]?.hit.length ?? 0) === best.hit.length) return null;
	return { name: best.c.title.trim(), screen: best.c.screen, items: best.hit };
}

/**
 * 찾은 메뉴로 항목 진입:메뉴 쪽 키 → 메뉴 줄을 따라 그 글자 항목까지 → OK. 메뉴 이름(TC "GNB")은 보지 않고
 * 항목 글자가 찾은 메뉴에 있을 때만 만든다. 새 요소 "메뉴: 항목"을 함께 돌려준다
 */
export function discoveredEntry(
	menu: DiscoveredMenu,
	item: string,
	options: MenuDiscoverOptions = DEFAULT_MENU_DISCOVER_OPTIONS
): { entry: EntryStep[]; element: [string, ElementDef] } | null {
	const want = clean(item);
	const found = menu.items.find((t) => clean(t) === want);
	if (found === undefined) return null;
	const name = `${menu.name}: ${found}`;
	return {
		entry: [
			{ waitFocus: true },
			...(menu.toMenu === null
				? []
				: [{ press: menu.toMenu, until: menu.name, max: options.maxKeysToMenu } as EntryStep]),
			{ press: menu.along, until: name, max: menu.items.length + 1, else: menu.back },
			{ press: 'OK' }
		],
		element: [name, { selector: menu.def.selector, textIncludes: found }]
	};
}
