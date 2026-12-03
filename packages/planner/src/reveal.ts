import type { RemoteKey, Rect } from '@auto-qa/core';
import type { DomSnapshot } from '@auto-qa/focus';
import { DEFAULT_APP_LINK_OPTIONS, chooseSelector, isItem, linkCalloutToApp } from './appLink';
import type { AppCalloutLink, AppLinkOptions, SelectorProposal } from './appLink';
import type { NavCallout } from './keymap';
import { matchSelector } from './screenDetect';

/**
 * 스크롤해야 보이는 콜아웃 (D-043 ③). 화면에 들어왔을 때의 스냅숏에서 못 찾았거나 하나로 정해지지 않는 선택자로 애매하게
 * 고른 콜아웃은, 목업 위치 쪽으로 방향키를 눌러 화면을 움직인 뒤 새로 나타난 요소에서 다시 찾는다
 * ("맨 위로" 버튼처럼 목록을 내려야 생기는 요소). 여기 함수는 순수 함수이고, 키 누르기·스냅숏은 실행 쪽이 한다
 */

/**
 * 같은 이름 콜아웃 빌려 쓰기: 이 화면에서 애매하게 골랐거나 못 고른 콜아웃이, 앞서 이은 다른 화면(같은 장)의 같은 이름 콜아웃
 * ("추천 키워드")과 이름이 같고 그 선택자가 이 화면에도 맞으면 그 요소로 잇는다. 화면설계서 판마다 목업 배치가 달라도
 * (판이 다른 화면설계서) 같은 이름의 요소는 앱에서 같은 요소다
 */
export function borrowSameName(
	callout: NavCallout,
	link: AppCalloutLink,
	known: readonly { screen: string; no: string; names: readonly string[]; selector: SelectorProposal }[],
	snapshot: DomSnapshot
): AppCalloutLink | null {
	if (link.best !== null && !link.ambiguous) return null;
	const key = (n: string): string => n.replace(/\s+/g, '').toLowerCase();
	const mine = new Set(callout.names.map(key).filter((n) => n.length >= 2));
	for (const k of known) {
		if (!k.selector.unique || !k.selector.stable || !k.names.some((n) => mine.has(key(n)))) continue;
		if (k.selector.selector === link.selector?.selector) return null;
		const hit = matchSelector(snapshot, k.selector.selector);
		if (hit === null || hit.length !== 1) continue;
		const node = snapshot.nodes[hit[0] as number];
		if (node === undefined) continue;
		return {
			...link,
			best: {
				node: node.i,
				nodes: [node.i],
				score: link.best?.score ?? 0,
				text: 0,
				overlap: 0,
				near: 0,
				focus: null,
				texts: [],
				rect: node.rect
			},
			sameBox: [],
			selector: { ...k.selector, node: node.i },
			ambiguous: false,
			reason: `${link.reason}, 같은 이름의 ${k.screen} ${k.no}번 콜아웃과 같은 요소로 이음`
		};
	}
	return null;
}

/** 다시 찾아볼 콜아웃인가: 목업 위치가 있고, 고르지 못했거나 애매하면서 선택자가 하나로·안정적으로 정해지지 않음 */
export function needsReveal(link: AppCalloutLink, callout: NavCallout): boolean {
	if (callout.rect === null) return false;
	if (link.best === null || link.selector === null) return true;
	return link.ambiguous && !(link.selector.unique && link.selector.stable);
}

/** 지금 포커스에서 목업 위치 쪽으로 누를 방향키 (가로·세로 중 더 먼 쪽) */
export function revealKey(from: Rect, to: Rect): RemoteKey {
	const dx = to.x + to.width / 2 - (from.x + from.width / 2);
	const dy = to.y + to.height / 2 - (from.y + from.height / 2);
	return Math.abs(dy) >= Math.abs(dx) ? (dy > 0 ? 'DOWN' : 'UP') : dx > 0 ? 'RIGHT' : 'LEFT';
}

/**
 * 화면을 움직인 뒤 스냅숏에서 다시 찾은 연결을 받아들일지: 애매하지 않고, 선택자가 그 요소 하나만·안정적으로 가리키며,
 * 처음 스냅숏 화면에 보이지 않던 요소여야 한다 (처음부터 보이던 요소를 다시 고른 것이면 새로 나타난 것이 아니다). 아니면 null
 */
export function revealedLink(
	callout: NavCallout,
	before: DomSnapshot,
	after: DomSnapshot,
	options: AppLinkOptions = DEFAULT_APP_LINK_OPTIONS
): AppCalloutLink | null {
	const link = linkCalloutToApp(callout, after, options);
	const s = link.selector;
	// 새로 나타남 = 처음 화면에 보이지 않던 요소: DOM에 없었거나, 있어도 화면 밖(긴 페이지 아래)·크기 0이었던 것.
	// "맨 위로" 버튼은 처음부터 DOM에 있고 페이지 아래 화면 밖에 있다가 내려가면 보인다
	const vp = before.viewport;
	const inView = (i: number): boolean => {
		const r = before.nodes[i]?.rect;
		return (
			r !== undefined &&
			r.width > 0 &&
			r.height > 0 &&
			r.x < vp.width &&
			r.y < vp.height &&
			r.x + r.width > 0 &&
			r.y + r.height > 0
		);
	};
	const isNew = (css: string): boolean => {
		const hits = matchSelector(before, css);
		return hits !== null && !hits.some(inView);
	};
	if (link.best !== null && s !== null && !link.ambiguous && s.unique && s.stable && isNew(s.selector)) {
		return { ...link, reason: `${link.reason}, 화면을 움직여 새로 나타난 요소` };
	}
	return newItemAligned(callout, before, after, options, isNew);
}

/**
 * 목업 위치가 화면 밖(긴 페이지 아래)이면 움직인 뒤의 실제 위치와 겹치지 않는다. 그때는 새로 나타난 포커스 항목 중
 * 선택자가 하나로·안정적으로 정해지는 것을 가로 위치(목업 가운데와의 거리)로 고른다. 가까운 것이 하나로 정해질 때만
 */
function newItemAligned(
	callout: NavCallout,
	before: DomSnapshot,
	after: DomSnapshot,
	options: AppLinkOptions,
	isNew: (css: string) => boolean
): AppCalloutLink | null {
	const rect = callout.rect;
	const vp = after.viewport;
	if (rect === null || (rect.y < vp.height && rect.x < vp.width && rect.y + rect.height > 0)) return null;
	const reach = vp.width * options.reachRatio;
	const cx = rect.x + rect.width / 2;
	const fresh = after.nodes
		.filter((n) => isItem(n))
		.map((n) => ({ n, sel: chooseSelector(after, [{ nodes: [n.i] }], options) }))
		.filter((x) => x.sel !== null && x.sel.unique && x.sel.stable && isNew(x.sel.selector))
		.map((x) => ({ ...x, dx: Math.abs(x.n.rect.x + x.n.rect.width / 2 - cx) }))
		.filter((x) => x.dx <= reach)
		.sort((a, b) => a.dx - b.dx);
	const [best, second] = fresh;
	if (best === undefined || best.sel === null) return null;
	const near = Math.round((1 - best.dx / reach) * 1000) / 1000;
	if (second !== undefined && (second.dx - best.dx) / reach < options.ambiguityMargin) return null;
	return {
		no: callout.no,
		name: callout.names[0] ?? null,
		best: {
			node: best.n.i,
			nodes: [best.n.i],
			score: near,
			text: 0,
			overlap: 0,
			near,
			focus: 1,
			texts: [],
			rect: best.n.rect
		},
		sameBox: [],
		selector: best.sel,
		ambiguous: false,
		alternatives: [],
		reason: `목업 위치가 화면 밖이라 화면을 움직여 새로 나타난 포커스 항목을 가로 위치로 고름 (근접 ${near})`
	};
}
