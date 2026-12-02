import { deflateSync } from 'node:zlib';
import { describe, expect, it } from 'vitest';
import { decodePng } from './png';

/** 합성 PNG (CRC는 읽지 않으므로 0). rows: 줄마다 [필터, ...바이트] */
function png(width: number, height: number, color: number, rows: number[][]): Uint8Array {
	const chunk = (type: string, body: Uint8Array): Uint8Array => {
		const out = new Uint8Array(12 + body.length);
		const v = new DataView(out.buffer);
		v.setUint32(0, body.length);
		for (let i = 0; i < 4; i++) out[4 + i] = type.charCodeAt(i);
		out.set(body, 8);
		return out;
	};
	const ihdr = new Uint8Array(13);
	const v = new DataView(ihdr.buffer);
	v.setUint32(0, width);
	v.setUint32(4, height);
	ihdr[8] = 8;
	ihdr[9] = color;
	const parts = [
		new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10]),
		chunk('IHDR', ihdr),
		chunk('IDAT', new Uint8Array(deflateSync(Uint8Array.from(rows.flat())))),
		chunk('IEND', new Uint8Array())
	];
	const all = new Uint8Array(parts.reduce((s, p) => s + p.length, 0));
	let o = 0;
	for (const p of parts) {
		all.set(p, o);
		o += p.length;
	}
	return all;
}

describe('decodePng', () => {
	it('RGBA와 RGB, 필터(없음·Sub·Up·Average·Paeth)를 푼다', () => {
		const rgba = decodePng(
			png(2, 2, 6, [
				[0, 10, 20, 30, 255, 40, 50, 60, 255],
				[2, 1, 1, 1, 0, 1, 1, 1, 0]
			])
		);
		expect([...rgba.data]).toEqual([10, 20, 30, 255, 40, 50, 60, 255, 11, 21, 31, 255, 41, 51, 61, 255]);
		const rgb = decodePng(
			png(2, 3, 2, [
				[1, 10, 10, 10, 5, 5, 5],
				[3, 4, 4, 4, 0, 0, 0],
				[4, 1, 1, 1, 1, 1, 1]
			])
		);
		// 1행 Sub: (10,10,10),(15,15,15) / 2행 Average: (4+5, …)=(9),(0+((9+15)>>1))=12 / 3행 Paeth
		expect([...rgb.data.subarray(0, 8)]).toEqual([10, 10, 10, 255, 15, 15, 15, 255]);
		expect([...rgb.data.subarray(8, 16)]).toEqual([9, 9, 9, 255, 12, 12, 12, 255]);
		expect(rgb.data[16]).toBe(10);
	});
	it('PNG가 아니거나 지원하지 않는 꼴이면 오류', () => {
		expect(() => decodePng(new Uint8Array([1, 2, 3]))).toThrow('PNG가 아님');
		expect(() => decodePng(png(1, 1, 3, [[0, 0]]))).toThrow('지원하지 않는');
	});
});
