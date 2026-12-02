import { describe, expect, it } from 'vitest';
import { DEFAULT_LAYOUT_OPTIONS, layoutSignature, layoutSimilarity, pickUnique, sameLayout } from './layoutSig';
import type { RgbaImage } from './layoutSig';

/** 합성 그림: 어두운 배경에 밝은 상자들 (outline이면 테두리만) */
function canvas(
	width: number,
	height: number,
	rects: { x: number; y: number; w: number; h: number; outline?: boolean }[]
): RgbaImage {
	const data = new Uint8Array(width * height * 4);
	for (let i = 0; i < width * height; i++) {
		data[i * 4] = 16;
		data[i * 4 + 1] = 16;
		data[i * 4 + 2] = 16;
		data[i * 4 + 3] = 255;
	}
	for (const r of rects) {
		for (let y = r.y; y < r.y + r.h; y++) {
			for (let x = r.x; x < r.x + r.w; x++) {
				const edge = x - r.x < 4 || r.x + r.w - x <= 4 || y - r.y < 4 || r.y + r.h - y <= 4;
				if (r.outline === true && !edge) continue;
				const p = (y * width + x) * 4;
				data[p] = 120;
				data[p + 1] = 110;
				data[p + 2] = 100;
			}
		}
	}
	return { width, height, data };
}

const row = (n: number, w: number, h: number, gap: number, top = 40) =>
	Array.from({ length: n }, (_, i) => ({ x: 40 + i * (w + gap), y: top, w, h }));

describe('layoutSignature', () => {
	it('배경과 다른 꽉 찬 덩어리를 상자로 찾고 같은 크기끼리 묶는다 (테두리만 있는 상자는 뺌)', () => {
		const img = canvas(1200, 300, [...row(4, 240, 140, 40), { x: 40, y: 200, w: 600, h: 80, outline: true }]);
		const sig = layoutSignature(img);
		expect(sig.groups[0]).toMatchObject({ n: 4 });
		expect(sig.groups[0]?.w).toBeGreaterThan(220);
		expect(sig.groups[0]?.w).toBeLessThan(260);
		expect(sig.boxes.every((b) => b.fill >= DEFAULT_LAYOUT_OPTIONS.minFill)).toBe(true);
	});

	it('crop과 배율: 잘라 낸 영역만 보고, 상자 크기는 화면 px로 바꾼다', () => {
		const img = canvas(1200, 600, [...row(4, 240, 140, 40), ...row(2, 400, 160, 40, 400)]);
		const sig = layoutSignature(img, { x: 0, y: 360, width: 1200, height: 240 }, 2);
		expect(sig.groups).toHaveLength(1);
		expect(sig.groups[0]?.n).toBe(2);
		expect(sig.groups[0]?.w).toBeGreaterThan(780);
	});
});

describe('layoutSimilarity', () => {
	const cards = layoutSignature(canvas(1600, 300, row(5, 240, 140, 40)));
	it('같은 모양·되풀이 카드 줄이면 1, 크기가 조금 달라도(허용 차 안) 같다', () => {
		expect(layoutSimilarity(cards, layoutSignature(canvas(1600, 300, row(4, 256, 148, 30))))).toBe(1);
	});
	it('세로 카드·한 장짜리 배너와는 0', () => {
		expect(layoutSimilarity(cards, layoutSignature(canvas(1600, 500, row(4, 200, 300, 40))))).toBe(0);
		expect(layoutSimilarity(cards, layoutSignature(canvas(1600, 300, [{ x: 40, y: 40, w: 1500, h: 220 }])))).toBe(
			0
		);
	});
	it('비교할 묶음이 없으면 0', () => {
		expect(layoutSimilarity(cards, layoutSignature(canvas(400, 200, [])))).toBe(0);
	});
});

describe('pickUnique', () => {
	it('점수가 기준 이상이고 다른 후보보다 margin 이상 높을 때만 고른다 (같은 key는 같은 후보)', () => {
		const s = (key: string, score: number) => ({ item: key, key, score });
		expect(pickUnique([s('a', 0.9), s('b', 0.5)], 0.6, 0.2)?.item).toBe('a');
		expect(pickUnique([s('a', 0.9), s('b', 0.8)], 0.6, 0.2)).toBeNull();
		expect(pickUnique([s('a', 0.9), s('a', 0.85), s('b', 0.4)], 0.6, 0.2)?.item).toBe('a');
		expect(pickUnique([s('a', 0.5)], 0.6, 0.2)).toBeNull();
	});
});

describe('sameLayout', () => {
	it('묶음 개수·되풀이 수가 같고 크기가 허용 차 안이면 같은 배치 (사진이 뜨기 전·후는 다르다)', () => {
		const a = layoutSignature(canvas(1600, 300, row(4, 240, 140, 40)));
		expect(sameLayout(a, layoutSignature(canvas(1600, 300, row(4, 244, 142, 40))))).toBe(true);
		expect(sameLayout(a, layoutSignature(canvas(1600, 300, row(3, 240, 140, 40))))).toBe(false);
		expect(sameLayout(a, layoutSignature(canvas(1600, 300, [])))).toBe(false);
	});
});
