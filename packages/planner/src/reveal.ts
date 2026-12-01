import type { RemoteKey, Rect } from '@auto-qa/core';
import type { DomSnapshot } from '@auto-qa/focus';
import { DEFAULT_APP_LINK_OPTIONS, linkCalloutToApp } from './appLink';
import type { AppCalloutLink, AppLinkOptions } from './appLink';
import type { NavCallout } from './keymap';
import { matchSelector } from './screenDetect';

/**
 * 스크롤해야 보이는 콜아웃 (D-043 ③). 화면에 들어왔을 때의 스냅숏에서 못 찾았거나 하나로 정해지지 않는 선택자로 애매하게
 * 고른 콜아웃은, 목업 위치 쪽으로 방향키를 눌러 화면을 움직인 뒤 새로 나타난 요소에서 다시 찾는다
 * ("맨 위로" 버튼처럼 목록을 내려야 생기는 요소). 여기 함수는 순수 함수이고, 키 누르기·스냅숏은 실행 쪽이 한다
 */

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
 * 처음 스냅숏에는 없던 요소여야 한다 (처음부터 있던 요소를 다시 고른 것이면 새로 나타난 것이 아니다). 아니면 null
 */
export function revealedLink(
	callout: NavCallout,
	before: DomSnapshot,
	after: DomSnapshot,
	options: AppLinkOptions = DEFAULT_APP_LINK_OPTIONS
): AppCalloutLink | null {
	const link = linkCalloutToApp(callout, after, options);
	const s = link.selector;
	if (link.best === null || s === null || link.ambiguous || !s.unique || !s.stable) return null;
	const was = matchSelector(before, s.selector);
	if (was === null || was.length > 0) return null;
	return { ...link, reason: `${link.reason}, 화면을 움직여 새로 나타난 요소` };
}
