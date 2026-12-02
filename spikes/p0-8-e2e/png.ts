import { inflateSync } from 'node:zlib';
import type { RgbaImage } from '@auto-qa/planner';

/**
 * PNG → RGBA (배치 서명용, 외부 라이브러리 없이). 8비트, 비월(non-interlaced), 색 형식 0(회색)·2(RGB)·4(회색+알파)·6(RGBA)만.
 * 화면설계서 내보내기 그림(Figma PNG)과 드라이버 캡처(Chrome·webOS PNG)가 이 꼴이다. 못 읽으면 오류
 */
export function decodePng(buf: Uint8Array): RgbaImage {
	const sig = [137, 80, 78, 71, 13, 10, 26, 10];
	if (!sig.every((v, i) => buf[i] === v)) throw new Error('PNG가 아님');
	const view = new DataView(buf.buffer, buf.byteOffset, buf.byteLength);
	let width = 0;
	let height = 0;
	let depth = 0;
	let color = 0;
	let interlace = 0;
	const idat: Uint8Array[] = [];
	for (let p = 8; p + 8 <= buf.length;) {
		const len = view.getUint32(p);
		const type = String.fromCharCode(buf[p + 4] ?? 0, buf[p + 5] ?? 0, buf[p + 6] ?? 0, buf[p + 7] ?? 0);
		const body = buf.subarray(p + 8, p + 8 + len);
		if (type === 'IHDR') {
			width = view.getUint32(p + 8);
			height = view.getUint32(p + 12);
			depth = body[8] ?? 0;
			color = body[9] ?? 0;
			interlace = body[12] ?? 0;
		} else if (type === 'IDAT') idat.push(body);
		else if (type === 'IEND') break;
		p += 12 + len;
	}
	const channels = color === 6 ? 4 : color === 2 ? 3 : color === 4 ? 2 : color === 0 ? 1 : 0;
	if (depth !== 8 || channels === 0 || interlace !== 0)
		throw new Error(`지원하지 않는 PNG (비트 ${depth}, 색 형식 ${color}, 비월 ${interlace})`);
	const total = idat.reduce((s, c) => s + c.length, 0);
	const joined = new Uint8Array(total);
	let off = 0;
	for (const c of idat) {
		joined.set(c, off);
		off += c.length;
	}
	const raw = inflateSync(joined);
	const stride = width * channels;
	const out = new Uint8Array(width * height * 4);
	let prev = new Uint8Array(stride);
	for (let y = 0; y < height; y++) {
		const filter = raw[y * (stride + 1)] ?? 0;
		const line = raw.subarray(y * (stride + 1) + 1, (y + 1) * (stride + 1));
		const cur = new Uint8Array(stride);
		for (let i = 0; i < stride; i++) {
			const a = i >= channels ? (cur[i - channels] ?? 0) : 0;
			const b = prev[i] ?? 0;
			const c = i >= channels ? (prev[i - channels] ?? 0) : 0;
			const x = line[i] ?? 0;
			let v: number;
			if (filter === 1) v = x + a;
			else if (filter === 2) v = x + b;
			else if (filter === 3) v = x + ((a + b) >> 1);
			else if (filter === 4) {
				const pa = Math.abs(b - c);
				const pb = Math.abs(a - c);
				const pc = Math.abs(a + b - 2 * c);
				v = x + (pa <= pb && pa <= pc ? a : pb <= pc ? b : c);
			} else v = x;
			cur[i] = v & 255;
		}
		for (let x = 0; x < width; x++) {
			const o = (y * width + x) * 4;
			const s = x * channels;
			if (channels >= 3) {
				out[o] = cur[s] ?? 0;
				out[o + 1] = cur[s + 1] ?? 0;
				out[o + 2] = cur[s + 2] ?? 0;
				out[o + 3] = channels === 4 ? (cur[s + 3] ?? 255) : 255;
			} else {
				const g = cur[s] ?? 0;
				out[o] = g;
				out[o + 1] = g;
				out[o + 2] = g;
				out[o + 3] = channels === 2 ? (cur[s + 1] ?? 255) : 255;
			}
		}
		prev = cur;
	}
	return { width, height, data: out };
}
