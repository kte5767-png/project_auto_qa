import { describe, expect, it } from 'vitest';
import type { NavCallout, NavScreen } from './keymap';
import { withAliasNames } from './keymap';
import { learnAliases, withLearnedAliases } from './learnAliases';

const c = (no: string, name: string, y: number, keys: NavCallout['keys'] = {}, x = 0): NavCallout => ({
	no,
	names: [name],
	texts: [],
	rect: { x, y, width: 600, height: 80 },
	keys
});

/** 영문 콜아웃 ②를 이웃 ①·③이 한글 이름으로 부르는 화면 (가짜 데이터) */
const SCREEN: NavScreen = {
	screenId: '9.2',
	title: '찾기',
	callouts: [
		c('1', 'Input field', 0, { down: '추천 단어로 이동' }),
		c('2', 'Suggested Words', 100),
		c('3', 'Popular Places', 200, { up: '추천단어 라스트 포커스로 이동' })
	]
};

describe('learnAliases', () => {
	it('두 문장 이상이 같은 콜아웃을 가리키면 그 이름을 다른 이름으로 배운다 (띄어쓰기 차이는 같은 이름)', () => {
		const learned = learnAliases([SCREEN]);
		expect(learned).toHaveLength(1);
		expect(learned[0]?.callout).toBe('Suggested Words');
		expect(learned[0]?.from).toEqual(['9.2 1▼', '9.2 3▲']);
	});
	it('근거가 한 문장뿐이면 배우지 않는다', () => {
		const one: NavScreen = {
			...SCREEN,
			callouts: SCREEN.callouts.map((x) => (x.no === '3' ? { ...x, keys: {} } : x))
		};
		expect(learnAliases([one])).toEqual([]);
	});
	it('같은 이름이 서로 다른 콜아웃을 가리키면(갈리면) 배우지 않는다', () => {
		const split: NavScreen = {
			...SCREEN,
			callouts: [
				...SCREEN.callouts,
				c('4', 'Other Area', 300, { up: '추천 단어로 이동' }),
				c('5', 'Far', 400, { up: '추천 단어로 이동' })
			]
		};
		// 2 → Suggested Words(①▼·③▲), 4▲ → Popular Places, 5▲ → Other Area: 2 > 2가 아니므로 배우지 않음
		expect(learnAliases([split])).toEqual([]);
	});
	it('이미 콜아웃 이름과 맞는 이름은 배우지 않는다', () => {
		const known: NavScreen = { ...SCREEN, callouts: [...SCREEN.callouts, c('9', '추천 단어', 900, {}, 2000)] };
		expect(learnAliases([known])).toEqual([]);
	});
	it('다른 화면에 비슷한 이름의 콜아웃이 있어도 근거 화면에 없으면 배운다', () => {
		const other: NavScreen = { screenId: '9.6', title: '결과', callouts: [c('3', '추천 단어 목록', 0)] };
		expect(learnAliases([SCREEN, other]).map((l) => l.callout)).toEqual(['Suggested Words']);
	});
	it('배운 이름을 aliases에 더한다 (있던 대응은 그대로)', () => {
		const learned = learnAliases([SCREEN]);
		expect(withLearnedAliases({ VKB: ['키보드'] }, learned)).toEqual({
			VKB: ['키보드'],
			'Suggested Words': [learned[0]?.alias]
		});
	});
});

describe('withAliasNames', () => {
	it('이름에 대응된 다른 이름을 붙인다 (대소문자·띄어쓰기 차이는 같은 이름, 겹치면 한 번)', () => {
		expect(withAliasNames(['Suggested  words'], { 'Suggested Words': ['추천 단어'] })).toEqual([
			'Suggested  words',
			'추천 단어'
		]);
		expect(withAliasNames(['Other'], { 'Suggested Words': ['추천 단어'] })).toEqual(['Other']);
	});
});
