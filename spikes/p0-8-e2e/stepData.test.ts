import type { TcCase } from '@auto-qa/tc';
import { describe, expect, it } from 'vitest';
import type { AppProfile } from './profile';
import { exceptionCallouts, matchTitle, sameData, stepTestData, titlePattern } from './stepData';

describe('stepTestData', () => {
	const data = { query: 'b', 'query@3.2#2-1': 'lyon', 'city@3.2#2-1': 'x', 'query@3.9#1': 'zz' };
	it('그 단계의 이름@화면#콜아웃 값이 이름을 덮고, 다른 단계 값은 들어가지 않음', () => {
		expect(stepTestData(data, '3.2', '2-1')).toEqual({ query: 'lyon', city: 'x' });
		expect(stepTestData(data, '3.2', '2')).toEqual({ query: 'b' });
		expect(stepTestData(data, '3.2', null)).toEqual({ query: 'b' });
		expect(stepTestData(undefined, '3.2', '2')).toEqual({});
	});
	it('sameData', () => {
		expect(sameData({ a: '1', b: '2' }, { b: '2', a: '1' })).toBe(true);
		expect(sameData({ a: '1' }, { a: '2' })).toBe(false);
		expect(sameData({ a: '1' }, {})).toBe(false);
	});
});

describe('titlePattern', () => {
	it('제목 줄의 자리표시 문형 → 고정 글자와 맞추기', () => {
		const p = titlePattern('- 썸네일: 로고\n- Title: {Country} Hotel Picks\n  (배너 타이틀)');
		if (p === null) throw new Error('문형을 못 읽음');
		expect(p.text).toBe('{Country} Hotel Picks');
		expect(p.literal).toBe('Hotel Picks');
		expect(matchTitle(p, ['Weekly', 'Lyon  Hotel Picks'])).toBe('Lyon Hotel Picks');
		expect(matchTitle(p, ['Hotel Picks'])).toBeNull();
		expect(matchTitle(p, ['Lyon Hotel Picks now'])).toBeNull();
	});
	it('자리표시가 없거나 고정 글자가 짧으면 null', () => {
		expect(titlePattern('Title: Hotel Picks')).toBeNull();
		expect(titlePattern('Title: {Name} Go')).toBeNull();
		expect(titlePattern('설명: {City} Hotel Picks')).toBeNull();
	});
});

describe('exceptionCallouts', () => {
	const profile = {
		screens: {
			'3.2': {
				detect: '#p',
				entry: [],
				callouts: {
					'2': { selector: '#list', items: '.card', name: '결과 목록' },
					'5': { selector: '#btn' }
				}
			}
		}
	} as unknown as AppProfile;
	const tc = (no: string, expected: string): TcCase =>
		({
			specRef: { screenId: '3.2' },
			steps: [{ row: 1, expected, targetRef: { callout: no, label: '예외 카드' } }]
		}) as unknown as TcCase;

	it('목록 콜아웃의 하위 번호 + 자리표시 제목 → 목록 항목 중 고정 글자를 가진 것', () => {
		const out = exceptionCallouts(profile, [tc('2-1', '- Title: {Country} Hotel Picks')]);
		expect(out.get('3.2')).toEqual({
			'2-1': { selector: '#list .card', textIncludes: 'Hotel Picks', name: '예외 카드' }
		});
	});
	it('목록이 아니거나, 자리표시가 없거나, 하위 번호가 아니면 만들지 않음', () => {
		expect(exceptionCallouts(profile, [tc('5-1', 'Title: {X} Hotel Picks')]).size).toBe(0);
		expect(exceptionCallouts(profile, [tc('2-1', 'Title: Hotel Picks')]).size).toBe(0);
		expect(exceptionCallouts(profile, [tc('2', 'Title: {X} Hotel Picks')]).size).toBe(0);
	});
});
