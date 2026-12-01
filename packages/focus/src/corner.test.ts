import { PAGE_SCRIPT_ECMA_VERSION } from '@auto-qa/core';
import { parse } from 'acorn';
import { describe, expect, it } from 'vitest';
import { compareCorner, cornerOf, cornerScript } from './corner';

describe('cornerScript', () => {
	it('구형 TV 엔진(ES2017)에서 파싱되는 문법만 쓴다', () => {
		const s = cornerScript({
			items: '#l .c',
			textIncludes: 'x',
			corner: 'top-left',
			fraction: 0.25,
			maxSiblings: 8
		});
		expect(() => parse(s, { ecmaVersion: PAGE_SCRIPT_ECMA_VERSION })).not.toThrow();
	});
});

describe('cornerOf', () => {
	it('모서리 낱말', () => {
		expect(cornerOf('좌상단에 들어가는 CP 아이콘 미노출')).toBe('top-left');
		expect(cornerOf('우 하단 배지 없음')).toBe('bottom-right');
		expect(cornerOf('상단 아이콘 없음')).toBeNull();
	});
});

describe('compareCorner', () => {
	const icon = 'div.icon';
	it('다른 항목에 늘 있는 모서리 요소가 고른 항목엔 없으면 absent', () => {
		const r = compareCorner({ target: ['span.badge'], siblings: [[icon], [icon, 'span.badge'], [icon], [icon]] });
		expect(r.result).toBe('absent');
		expect(r.common).toEqual([icon]);
	});
	it('있으면 present', () => {
		expect(compareCorner({ target: [icon], siblings: [[icon], [icon]] }).result).toBe('present');
	});
	it('다른 항목마다 제각각이거나 비교할 항목이 없으면 정하지 않음', () => {
		expect(compareCorner({ target: [], siblings: [[icon], ['a'], ['b'], []] }).result).toBeNull();
		expect(compareCorner({ target: [], siblings: [] }).result).toBeNull();
		expect(compareCorner({ target: null, siblings: [[icon]] }).result).toBeNull();
	});
});
