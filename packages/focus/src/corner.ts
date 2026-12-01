import { pageExpression } from '@auto-qa/core';
import type { ScriptRunner } from '@auto-qa/core';

/**
 * 목록 항목의 모서리 요소 (TC "좌상단에 들어가는 X 미노출 (예외처리)" 확인용). 판정은 하지 않는다.
 * 고른 항목(글자로 고른 예외 항목)과 같은 목록의 다른 항목에서, 정한 모서리 영역에 있는 작은 요소의 모양(태그·클래스)을 모은다.
 * 다른 항목에는 늘 있는데 고른 항목에는 없으면 "그 자리 요소가 없다"로 본다 (compareCorner).
 */
export type Corner = 'top-left' | 'top-right' | 'bottom-left' | 'bottom-right';

export interface CornerOptions {
	/** 모서리 영역: 항목 너비·높이의 이 비율 안 */
	fraction: number;
	/** 비교할 다른 항목 수 (가까운 것부터) */
	maxSiblings: number;
	/** 다른 항목 중 이 비율 이상에 있는 모양만 "늘 있는 요소"로 */
	minShare: number;
}

export const DEFAULT_CORNER_OPTIONS: CornerOptions = { fraction: 0.25, maxSiblings: 8, minShare: 0.75 };

export interface CornerArg {
	/** 목록 항목 선택자 (목록 선택자 + 항목 선택자) */
	items: string;
	/** 고른 항목의 글자 */
	textIncludes: string;
	corner: Corner;
	fraction: number;
	maxSiblings: number;
}

export interface CornerView {
	/** 고른 항목의 모서리 요소 모양. 항목을 못 찾으면 null */
	target: string[] | null;
	/** 다른 항목마다 모서리 요소 모양 */
	siblings: string[][];
}

/**
 * 페이지 안에서 실행되는 함수. 소스가 그대로 직렬화되므로 바깥 변수·import를 쓰면 안 된다.
 * 실기기 구형 엔진(webOS 5.x, Chromium 68)에서도 돌도록 ES2017 문법만 쓴다 (`?.`·`??` 금지).
 */
function cornersInPage(arg: CornerArg): CornerView {
	const clean = (t: string | null): string => (t || '').replace(/\s+/g, ' ').trim();
	const visible = (el: Element): boolean => {
		const r = el.getBoundingClientRect();
		if (r.width <= 0 || r.height <= 0) return false;
		const cs = window.getComputedStyle(el);
		return cs.visibility !== 'hidden' && cs.display !== 'none' && Number(cs.opacity) > 0;
	};
	const shape = (el: Element): string => {
		const cls = (Array.prototype.slice.call(el.classList) as string[]).slice().sort();
		return el.tagName.toLowerCase() + (cls.length > 0 ? '.' + cls.join('.') : '');
	};
	const cornerShapes = (item: Element): string[] => {
		const box = item.getBoundingClientRect();
		const w = box.width * arg.fraction;
		const h = box.height * arg.fraction;
		const left = arg.corner === 'top-left' || arg.corner === 'bottom-left';
		const top = arg.corner === 'top-left' || arg.corner === 'top-right';
		const out: string[] = [];
		const all = Array.prototype.slice.call(item.querySelectorAll('*')) as Element[];
		for (let i = 0; i < all.length; i++) {
			const el = all[i] as Element;
			if (!visible(el)) continue;
			const r = el.getBoundingClientRect();
			if (r.width > w || r.height > h) continue;
			const inX = left ? r.left - box.left <= w : box.right - r.right <= w;
			const inY = top ? r.top - box.top <= h : box.bottom - r.bottom <= h;
			if (inX && inY) {
				const s = shape(el);
				if (out.indexOf(s) < 0) out.push(s);
			}
		}
		return out;
	};
	const items = (Array.prototype.slice.call(document.querySelectorAll(arg.items)) as Element[]).filter(visible);
	const want = clean(arg.textIncludes);
	let at = -1;
	for (let i = 0; i < items.length && at < 0; i++) {
		if (clean((items[i] as Element).textContent).indexOf(want) >= 0) at = i;
	}
	if (at < 0) return { target: null, siblings: [] };
	const siblings: string[][] = [];
	for (let d = 1; siblings.length < arg.maxSiblings && (at - d >= 0 || at + d < items.length); d++) {
		const near = [at - d, at + d];
		for (let k = 0; k < near.length && siblings.length < arg.maxSiblings; k++) {
			const j = near[k] as number;
			if (j >= 0 && j < items.length) siblings.push(cornerShapes(items[j] as Element));
		}
	}
	return { target: cornerShapes(items[at] as Element), siblings };
}

export function cornerScript(arg: CornerArg): string {
	return pageExpression(cornersInPage, arg);
}

export function readCorners(runner: ScriptRunner, arg: CornerArg): Promise<CornerView> {
	return runner.evaluate<CornerView>(cornerScript(arg));
}

/** "좌상단"·"우하단" 같은 낱말 → 모서리. 없으면 null */
export function cornerOf(text: string): Corner | null {
	if (/좌\s*상단|왼쪽\s*위|top[\s-]*left/i.test(text)) return 'top-left';
	if (/우\s*상단|오른쪽\s*위|top[\s-]*right/i.test(text)) return 'top-right';
	if (/좌\s*하단|왼쪽\s*아래|bottom[\s-]*left/i.test(text)) return 'bottom-left';
	if (/우\s*하단|오른쪽\s*아래|bottom[\s-]*right/i.test(text)) return 'bottom-right';
	return null;
}

export interface CornerCompare {
	/** 'absent': 다른 항목에 늘 있는 모서리 요소가 고른 항목엔 없음, 'present': 있음, null: 비교할 수 없음 */
	result: 'absent' | 'present' | null;
	/** 다른 항목에 늘 있는 모서리 요소 모양 */
	common: string[];
	reason: string;
}

/** 다른 항목에 늘 있는 모서리 요소가 고른 항목에도 있는가 */
export function compareCorner(view: CornerView, minShare = DEFAULT_CORNER_OPTIONS.minShare): CornerCompare {
	if (view.target === null) return { result: null, common: [], reason: '고른 항목을 화면에서 찾지 못함' };
	if (view.siblings.length === 0) return { result: null, common: [], reason: '비교할 다른 항목이 없음' };
	const count = new Map<string, number>();
	for (const s of view.siblings) for (const shape of s) count.set(shape, (count.get(shape) ?? 0) + 1);
	const need = Math.ceil(view.siblings.length * minShare);
	const common = [...count].filter(([, n]) => n >= need).map(([s]) => s);
	if (common.length === 0)
		return { result: null, common, reason: `다른 항목 ${view.siblings.length}개에 늘 있는 모서리 요소가 없음` };
	const kept = common.filter((s) => view.target?.includes(s) === true);
	return kept.length === 0
		? {
				result: 'absent',
				common,
				reason: `다른 항목 ${view.siblings.length}개에 있는 모서리 요소가 이 항목엔 없음`
			}
		: { result: 'present', common, reason: `다른 항목과 같은 모서리 요소가 이 항목에도 있음 (${kept.length}개)` };
}
