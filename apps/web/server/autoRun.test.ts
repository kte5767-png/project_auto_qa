import { describe, expect, it } from 'vitest';
import { autoArgs, autoIdAt, autoReview, chaptersOf, isAutoId, stepText, testDataArgs } from './autoRun';
import type { AutoReport, AutoRequest } from './autoRun';

const sheets = [
	{ sheet: 'Search', auto: 23, ready: 0, chapters: ['4'] },
	{ sheet: 'Settings', auto: 16, ready: 0, chapters: ['7'] },
	{ sheet: 'Home', auto: 147, ready: 0, chapters: ['10', '3'] }
];

const req: AutoRequest = { tc: 'TC.xlsx', spec: 'ux', url: 'http://localhost:8091/', sheets: ['Search'] };
const paths = { tc: '/abs/TC.xlsx', spec: '/abs/ux', seed: null };

describe('자동 프로필 만들기 인자 (autoArgs)', () => {
	it('씨앗 없이: --profile 없이 앱 주소·장·폴더 이름만', () => {
		expect(autoArgs(req, paths, ['4'], 'auto-1')).toEqual([
			'/abs/TC.xlsx',
			'--auto',
			'--screen',
			'4',
			'--spec',
			'/abs/ux',
			'--url',
			'http://localhost:8091/',
			'--run',
			'auto-1'
		]);
	});

	it('씨앗·테스트 데이터·화면 보기·AI 보조를 붙인다', () => {
		const cli = autoArgs(
			{ ...req, testData: 'query=inche\n\n# 메모\n', headed: true, aiAssist: true, aiModel: 'gemma4:e4b' },
			{ ...paths, seed: '/abs/seed.json' },
			['4', '7'],
			'auto-2'
		);
		expect(cli.slice(2, 4)).toEqual(['--screen', '4,7']);
		expect(cli.slice(10)).toEqual([
			'--profile',
			'/abs/seed.json',
			'--data',
			'query=inche',
			'--headed',
			'--ai-assist',
			'--ai-model',
			'gemma4:e4b'
		]);
	});

	it('주소·장·폴더 이름·모델 이름이 틀리면 시작하지 않는다', () => {
		expect(() => autoArgs({ ...req, url: 'localhost:8091' }, paths, ['4'], 'auto-1')).toThrow(/앱 주소/);
		expect(() => autoArgs(req, paths, [], 'auto-1')).toThrow(/화면설계서 번호/);
		expect(() => autoArgs(req, paths, ['4'], 'tc-1')).toThrow(/폴더 이름/);
		expect(() => autoArgs({ ...req, aiAssist: true, aiModel: 'a b' }, paths, ['4'], 'auto-1')).toThrow(/모델/);
	});
});

describe('테스트 데이터 칸 (testDataArgs)', () => {
	it('한 줄에 이름=값, 빈 줄·# 줄은 건너뛴다', () => {
		expect(testDataArgs(' query = inche \r\nquery@4.5#3-1=x\n#memo')).toEqual([
			'--data',
			'query=inche',
			'--data',
			'query@4.5#3-1=x'
		]);
		expect(testDataArgs(undefined)).toEqual([]);
	});

	it('이름이 없거나 셸 글자가 든 값은 받지 않는다', () => {
		expect(() => testDataArgs('inche')).toThrow(/이름=값/);
		expect(() => testDataArgs('q=a"b')).toThrow(/쓸 수 없는/);
		expect(() => testDataArgs('q=100%')).toThrow(/쓸 수 없는/);
	});
});

describe('장·폴더 이름', () => {
	it('고른 시트의 장을 숫자 순으로 모은다', () => {
		expect(chaptersOf(sheets, ['Home', 'Search', 'Settings'])).toEqual(['3', '4', '7', '10']);
		expect(chaptersOf(sheets, [])).toEqual([]);
	});

	it('폴더 이름은 auto-시각', () => {
		const id = autoIdAt(new Date('2026-12-04T06:50:01.123Z'));
		expect(id).toBe('auto-2026-12-04T06-50-01');
		expect(isAutoId(id)).toBe(true);
		expect(isAutoId('auto-../x')).toBe(false);
	});
});

describe('확인 표 (autoReview)', () => {
	it('진입 경로 단계를 글로', () => {
		expect(stepText({ press: 'DOWN', until: '#3' })).toBe('▼ (#3까지)');
		expect(stepText({ focus: '4.2#5' })).toBe('4.2#5로 이동');
		expect(stepText({ type: '@data:query', submit: true })).toBe('글자 입력 @data:query + 확인');
		expect(stepText({ waitFocus: true })).toBe('포커스 기다림');
	});

	const report: AutoReport = {
		url: 'http://localhost:8091/',
		noSeed: true,
		done: [
			{ item: { screen: '4', from: null, entry: [{ focus: 'GNB' }] }, source: 'menu', note: '찾은 메뉴 경로' },
			{ item: { screen: '4.2', from: '4', entry: [{ press: 'OK' }] }, source: 'auto', note: '이동 지도' }
		],
		errors: ['4.5: 화면 표시를 정하지 못함'],
		invalid: [],
		rows: [
			{ screen: '4', no: '1', name: '검색창', auto: { selector: '.a', verified: true } },
			{ screen: '4', no: '2', name: '추천', auto: { selector: '.b', verified: true }, ambiguous: true },
			{ screen: '4', no: '10', name: null, auto: null, reason: '후보 없음' }
		]
	};
	const profile = {
		url: 'http://localhost:8091/',
		testData: { query: 'inche' },
		aliases: { '4#2': ['추천 검색어'] },
		screens: {
			'4': {
				detect: '.search',
				entry: [{ focus: 'GNB' }, { press: 'OK' }],
				callouts: { '1': { selector: '.a' } }
			},
			'4.2': { detect: ':not(*)', from: '4', entry: [{ press: 'OK' }], callouts: {} }
		}
	};

	it('화면마다 진입·표시·연결, 프로필에서 빠진 연결은 못 고른 것으로', () => {
		const r = autoReview('auto-1', 'spikes/p0-8-e2e/out/auto-1/auto-profile.local.json', report, profile);
		expect(r.screens.map((s) => s.screen)).toEqual(['4', '4.2']);
		const s4 = r.screens[0];
		expect(s4?.source).toBe('메뉴');
		expect(s4?.path).toEqual(['GNB로 이동', 'OK']);
		expect(s4?.detect).toBe('.search');
		expect(s4?.callouts.map((c) => [c.no, c.selector, c.reason])).toEqual([
			['1', '.a', ''],
			['2', null, '고르지 못함'],
			['10', null, '후보 없음']
		]);
		expect(s4?.linked).toBe(1);
		expect(r.screens[1]?.detect).toBeNull();
		expect(r.screens[1]?.from).toBe('4');
		expect(r.totals).toEqual({ screens: 2, callouts: 3, linked: 1, problems: 1 });
		expect(r.aliases).toEqual([{ callout: '4#2', names: ['추천 검색어'] }]);
		expect(r.testData).toEqual({ query: 'inche' });
		expect(r.noSeed).toBe(true);
	});
});
