import type { Rect } from '@auto-qa/core';

/**
 * 배치 서명 (장 안쪽 섹션 화면 찾기, HANDOFF 4번 1항). 그림에서 배경과 다른 꽉 찬 덩어리(카드·사진·배너)의 상자를 찾아
 * 같은 크기끼리 묶는다. 화면설계서 목업 그림(샘플 콘텐츠)과 앱 캡처(실제 콘텐츠)는 글자·사진이 달라도 카드 모양·개수는 같다.
 * 규칙 기반·결정적이다 (AI 아님). 수치는 options로 바꾼다.
 */

/** RGBA 8비트 그림 (한 줄씩 왼쪽 위부터) */
export interface RgbaImage {
	width: number;
	height: number;
	data: Uint8Array;
}

export interface LayoutBox {
	x: number;
	y: number;
	w: number;
	h: number;
	/** 상자 안에서 덩어리가 차지한 비율 */
	fill: number;
}

/** 같은 크기 상자 묶음 (w·h는 첫 상자) */
export interface LayoutGroup {
	w: number;
	h: number;
	n: number;
}

export interface LayoutSignature {
	/** 화면 px로 바꾼 크기 */
	width: number;
	height: number;
	boxes: LayoutBox[];
	/** 넓이 × 개수(최대 maxCount) 큰 순 */
	groups: LayoutGroup[];
}

export interface LayoutOptions {
	/** 이 배수로 줄여서 본다 (칸 평균) */
	downsample: number;
	/** 배경(테두리 밝기 가운데 값)과 이만큼 밝기가 다르면 덩어리 */
	threshold: number;
	/** 그림 넓이에 대한 최소 상자 넓이 비율 */
	minAreaRatio: number;
	/** 줄인 그림에서 상자 한 변의 최소 칸 수 */
	minSide: number;
	/** 꽉 찬 상자로 볼 최소 채움 비율 (테두리 선·글자는 빠짐) */
	minFill: number;
	/** 같은 크기로 묶는 허용 차 (비율) */
	groupTolerance: number;
	/** 비교에 쓰는 묶음의 최소 넓이 (화면 px²) */
	minGroupArea: number;
	/** 두 그림의 묶음을 같은 크기로 볼 허용 차 (비율) */
	matchTolerance: number;
	/** 비교에 쓰는 큰 묶음 수 */
	topGroups: number;
	/** 묶음 무게에서 개수를 이 이상 세지 않음 (화면 밖으로 이어지는 목록) */
	maxCount: number;
}

export const DEFAULT_LAYOUT_OPTIONS: LayoutOptions = {
	downsample: 4,
	threshold: 12,
	minAreaRatio: 0.004,
	minSide: 8,
	minFill: 0.6,
	groupTolerance: 0.1,
	minGroupArea: 6000,
	matchTolerance: 0.15,
	topGroups: 3,
	maxCount: 4
};

/**
 * 그림(또는 그 안 crop 영역)의 배치 서명. scale: 그림 px → 화면 px 배율 (목업 그림은 목업 배율, 앱 캡처는 1)
 */
export function layoutSignature(
	img: RgbaImage,
	crop: Rect | null = null,
	scale = 1,
	options: LayoutOptions = DEFAULT_LAYOUT_OPTIONS
): LayoutSignature {
	const x0 = Math.max(0, Math.floor(crop?.x ?? 0));
	const y0 = Math.max(0, Math.floor(crop?.y ?? 0));
	const cw = Math.min(img.width - x0, Math.floor(crop?.width ?? img.width));
	const ch = Math.min(img.height - y0, Math.floor(crop?.height ?? img.height));
	const f = Math.max(1, Math.floor(options.downsample));
	const w = Math.max(1, Math.floor(cw / f));
	const h = Math.max(1, Math.floor(ch / f));
	const lum = new Float32Array(w * h);
	for (let by = 0; by < h; by++) {
		for (let bx = 0; bx < w; bx++) {
			let sum = 0;
			let n = 0;
			for (let dy = 0; dy < f; dy++) {
				const y = y0 + by * f + dy;
				if (y >= img.height) break;
				for (let dx = 0; dx < f; dx++) {
					const x = x0 + bx * f + dx;
					if (x >= img.width) break;
					const p = (y * img.width + x) * 4;
					sum += 0.299 * (img.data[p] ?? 0) + 0.587 * (img.data[p + 1] ?? 0) + 0.114 * (img.data[p + 2] ?? 0);
					n++;
				}
			}
			lum[by * w + bx] = n === 0 ? 0 : sum / n;
		}
	}
	const border: number[] = [];
	for (let x = 0; x < w; x++) border.push(lum[x] ?? 0, lum[(h - 1) * w + x] ?? 0);
	for (let y = 0; y < h; y++) border.push(lum[y * w] ?? 0, lum[y * w + w - 1] ?? 0);
	border.sort((a, b) => a - b);
	const bg = border[Math.floor(border.length / 2)] ?? 0;
	const mask = new Uint8Array(w * h);
	for (let i = 0; i < w * h; i++) mask[i] = Math.abs((lum[i] ?? 0) - bg) > options.threshold ? 1 : 0;
	const seen = new Uint8Array(w * h);
	const boxes: LayoutBox[] = [];
	const k = f * scale;
	for (let s = 0; s < w * h; s++) {
		if (mask[s] !== 1 || seen[s] === 1) continue;
		let n = 0;
		let x1 = w;
		let y1 = h;
		let x2 = 0;
		let y2 = 0;
		const stack = [s];
		seen[s] = 1;
		while (stack.length > 0) {
			const p = stack.pop() as number;
			const x = p % w;
			const y = (p - x) / w;
			n++;
			if (x < x1) x1 = x;
			if (y < y1) y1 = y;
			if (x > x2) x2 = x;
			if (y > y2) y2 = y;
			const next = [x > 0 ? p - 1 : -1, x < w - 1 ? p + 1 : -1, y > 0 ? p - w : -1, y < h - 1 ? p + w : -1];
			for (const q of next) {
				if (q >= 0 && mask[q] === 1 && seen[q] !== 1) {
					seen[q] = 1;
					stack.push(q);
				}
			}
		}
		const bw = x2 - x1 + 1;
		const bh = y2 - y1 + 1;
		if (bw * bh < w * h * options.minAreaRatio || bw < options.minSide || bh < options.minSide) continue;
		const fill = n / (bw * bh);
		if (fill < options.minFill) continue;
		boxes.push({ x: x1 * k, y: y1 * k, w: bw * k, h: bh * k, fill });
	}
	return { width: cw * scale, height: ch * scale, boxes, groups: groupBoxes(boxes, options) };
}

/** 같은 크기(허용 차 안) 상자끼리 묶는다. 넓이 × 개수(최대 maxCount) 큰 순 */
export function groupBoxes(
	boxes: readonly LayoutBox[],
	options: LayoutOptions = DEFAULT_LAYOUT_OPTIONS
): LayoutGroup[] {
	const t = options.groupTolerance;
	const groups: LayoutGroup[] = [];
	for (const b of boxes) {
		const g = groups.find((x) => Math.abs(x.w - b.w) <= x.w * t && Math.abs(x.h - b.h) <= x.h * t);
		if (g === undefined) groups.push({ w: b.w, h: b.h, n: 1 });
		else g.n++;
	}
	const weight = (g: LayoutGroup): number => g.w * g.h * Math.min(g.n, options.maxCount);
	return groups.sort((a, b) => weight(b) - weight(a));
}

/**
 * 두 서명이 같은 배치인가 (0~1): 양쪽 큰 묶음 중 상대에게 같은 크기(허용 차 안)·같은 되풀이 여부(1개 / 여럿)의 묶음이 있는
 * 무게 비율의 작은 쪽. 한쪽에 비교할 묶음이 없으면 0
 */
export function layoutSimilarity(
	a: LayoutSignature,
	b: LayoutSignature,
	options: LayoutOptions = DEFAULT_LAYOUT_OPTIONS
): number {
	const top = (s: LayoutSignature): LayoutGroup[] =>
		s.groups.filter((g) => g.w * g.h >= options.minGroupArea).slice(0, options.topGroups);
	const ga = top(a);
	const gb = top(b);
	if (ga.length === 0 || gb.length === 0) return 0;
	const t = options.matchTolerance;
	const near = (x: number, y: number): boolean => Math.abs(x - y) <= Math.max(x, y) * t;
	const same = (g: LayoutGroup, h: LayoutGroup): boolean => near(g.w, h.w) && near(g.h, h.h) && g.n >= 2 === h.n >= 2;
	const weight = (g: LayoutGroup): number => g.w * g.h * Math.min(g.n, options.maxCount);
	const covered = (xs: LayoutGroup[], ys: LayoutGroup[]): number => {
		const total = xs.reduce((s, g) => s + weight(g), 0);
		const hit = xs.filter((g) => ys.some((h) => same(g, h))).reduce((s, g) => s + weight(g), 0);
		return total === 0 ? 0 : hit / total;
	};
	return Math.min(covered(ga, gb), covered(gb, ga));
}

/**
 * 후보들 중 하나로 가려지는가: 점수가 minScore 이상이고, 다른 후보(같은 key는 같은 것으로 봄)의 가장 높은 점수보다
 * margin 이상 높을 때만 그 후보. 아니면 null (애매하면 고르지 않음)
 */
export function pickUnique<T>(
	scored: readonly { item: T; key: string; score: number }[],
	minScore: number,
	margin: number
): { item: T; score: number; second: number } | null {
	const best = [...scored].sort((a, b) => b.score - a.score)[0];
	if (best === undefined || best.score < minScore) return null;
	const second = Math.max(0, ...scored.filter((s) => s.key !== best.key).map((s) => s.score));
	if (best.score - second < margin) return null;
	return { item: best.item, score: best.score, second };
}

/** 두 서명의 묶음이 같은가 (개수·되풀이 수가 같고 크기가 groupTolerance 안). 캡처가 자리 잡았는지 볼 때 쓴다 */
export function sameLayout(
	a: LayoutSignature,
	b: LayoutSignature,
	options: LayoutOptions = DEFAULT_LAYOUT_OPTIONS
): boolean {
	if (a.groups.length !== b.groups.length) return false;
	const t = options.groupTolerance;
	return a.groups.every((g, i) => {
		const h = b.groups[i];
		return (
			h !== undefined &&
			g.n === h.n &&
			Math.abs(g.w - h.w) <= Math.max(g.w, h.w) * t &&
			Math.abs(g.h - h.h) <= Math.max(g.h, h.h) * t
		);
	});
}
