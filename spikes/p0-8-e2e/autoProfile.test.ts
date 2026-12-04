import type { Rect } from '@auto-qa/core';
import type { DomNode, DomSnapshot } from '@auto-qa/focus';
import { buildScreenGraph } from '@auto-qa/planner';
import type {
	AppCalloutLink,
	AppLinkCandidate,
	AppScreenLink,
	GraphCallout,
	GraphScreen,
	ScreenEdge
} from '@auto-qa/planner';
import { describe, expect, it } from 'vitest';
import { PROFILE_FORMAT, validateProfile } from './profile';
import {
	charLimitOf,
	chooseDetects,
	edgeEntry,
	familyBase,
	preferNew,
	previousPage,
	inputCallout,
	inChapter,
	blankProfile,
	isAutoRunId,
	parseTestData,
	limitPlan,
	planAutoEntries,
	rerouteEntry,
	focusedSection,
	matchSections,
	sameView,
	endsWithTyping,
	screenNamesFrom,
	noSeedOf,
	seedOf,
	seedQuery,
	settleDetect
} from './autoProfile';
import type { AutoPlanItem, SectionStep } from './autoProfile';
import type { LayoutSignature } from '@auto-qa/planner';
import type { AppProfile } from './profile';

const r = (x: number, y: number, width: number, height: number): Rect => ({ x, y, width, height });

function snap(defs: (Partial<DomNode> & { parent: number })[]): DomSnapshot {
	return {
		viewport: { width: 1920, height: 1080 },
		nodes: defs.map((d, i) => ({
			i,
			tag: 'div',
			id: null,
			classes: [],
			spotlightId: null,
			container: false,
			role: null,
			label: null,
			ownText: '',
			value: null,
			rect: r(0, 0, 100, 100),
			focusable: false,
			focused: false,
			probes: [],
			...d
		})),
		truncated: false,
		errors: []
	};
}

const sel = (no: string, items: string[]): GraphCallout => ({
	no,
	names: [`콜아웃 ${no}`],
	sections: [{ title: '2)선택 시', items }]
});

/** 합성 화면설계서: 9.2 찾기(첫 화면) → 9.5 찾기 완료 / 9.6 결과 없음 */
const SCREENS: GraphScreen[] = [
	{
		screenId: '9.2',
		title: '찾기 - VKB 닫힘',
		entryConditions: [],
		callouts: [sel('1', ['VKB 호출']), sel('2', ['단어 선택 시 해당 단어가 입력된 찾기 결과 페이지로 이동'])]
	},
	{ screenId: '9.1', title: '찾기 - 최초 진입 시(키보드 활성화)', entryConditions: [], callouts: [] },
	{ screenId: '9.5', title: '찾기 완료', entryConditions: [], callouts: [] },
	{ screenId: '9.6', title: '찾기 완료 - 찾기 결과 없음', entryConditions: [], callouts: [] }
];

const PROFILE: AppProfile = {
	format: 'auto-qa/app-profile',
	version: 1,
	name: 't',
	url: 'http://x',
	aliases: { 찾기: ['검색'] },
	elements: { 'GNB 찾기': { selector: '.gnb-search' }, 뒤로: { selector: '.back', callout: '9.2#3' } },
	screens: {
		'9.2': { detect: '.search', entry: [{ press: 'LEFT', until: 'GNB 찾기' }, { press: 'OK' }], callouts: {} },
		'9.5': { detect: '.result', from: '9.2', entry: [{ type: 'b', submit: true }], callouts: {} },
		'9.8': { detect: '.popup', from: '9.5', entry: [{ press: 'OK' }], callouts: {} }
	}
};

describe('시드', () => {
	it('콜아웃에 손으로 이은 공통 요소·이름 대응·화면 정의는 뺀다', () => {
		const seed = seedOf(PROFILE);
		expect(Object.keys(seed.elements ?? {})).toEqual(['GNB 찾기']);
		expect(seed.aliases).toBeUndefined();
		expect(seed.screens).toEqual({});
	});

	it('검색어는 testData, 없으면 시드 진입에서 확인까지 보낸 글자', () => {
		expect(seedQuery(PROFILE)).toBe('b');
		expect(seedQuery({ ...PROFILE, testData: { query: 'x' } })).toBe('x');
	});
});

describe('planAutoEntries', () => {
	const plan = planAutoEntries(buildScreenGraph(SCREENS), PROFILE);

	it('첫 화면은 시드, 나머지는 이동 지도를 넓이 우선으로 따라가고, 못 가는 프로필 화면은 프로필 진입', () => {
		expect(plan.map((p) => [p.screen, p.from, p.source])).toEqual([
			['9.2', null, 'seed'],
			['9.1', '9.2', 'auto'],
			['9.5', '9.2', 'auto'],
			['9.6', '9.2', 'auto'],
			['9.8', '9.5', 'seed']
		]);
	});

	it('글자 입력을 말하는 이동은 앞 화면 입력란에 글자를 넣고 확인, 결과 없음 조건이면 @no-result', () => {
		const to = (id: string): ScreenEdge => plan.find((p) => p.screen === id)?.edge as ScreenEdge;
		const at = { inputCallout: '1', hasQuery: true };
		expect(edgeEntry(to('9.5'), at)).toEqual([{ focus: '9.2#1' }, { type: '@data:query', submit: true }]);
		expect(edgeEntry(to('9.6'), at)).toEqual([{ focus: '9.2#1' }, { type: '@no-result', submit: true }]);
		expect(edgeEntry(to('9.1'), at)).toEqual([{ focus: '9.2#1' }, { press: 'OK' }]);
		// 입력란을 못 찾으면 콜아웃에서 OK, 결과 없음은 만들 수 없음
		expect(edgeEntry(to('9.5'), { inputCallout: null, hasQuery: true })).toEqual([
			{ focus: '9.2#2' },
			{ press: 'OK' }
		]);
		expect(edgeEntry(to('9.6'), { inputCallout: null, hasQuery: true })).toContain('입력란');
	});

	it('가족 조건이 글자 수 초과면 상한을 넘는 글자, 모르는 조건이면 만들지 않는다 (평소 검색어로 다른 화면에 가지 않게)', () => {
		const screens: GraphScreen[] = [
			{
				...(SCREENS[0] as GraphScreen),
				callouts: [
					{
						no: '1',
						names: ['입력창'],
						sections: [
							{ title: '1)표시 내용', items: ['최대 입력 가능 글자 수: 120자(공백 포함)'] },
							{ title: '2)선택 시', items: ['VKB 호출'] }
						]
					},
					sel('2', ['단어 선택 시 해당 단어가 입력된 찾기 결과 페이지로 이동'])
				]
			},
			...SCREENS.slice(1),
			{ screenId: '9.7', title: '찾기 완료 - 글자 수 초과 시', entryConditions: [], callouts: [] },
			{ screenId: '9.9', title: '찾기 완료 - 이용 제한 시', entryConditions: [], callouts: [] }
		];
		const p = planAutoEntries(buildScreenGraph(screens), PROFILE);
		const to = (id: string): ScreenEdge => p.find((x) => x.screen === id)?.edge as ScreenEdge;
		const limit = charLimitOf(screens[0], '1');
		expect(limit).toBe(120);
		const at = { inputCallout: '1', hasQuery: true, charLimit: limit };
		expect(edgeEntry(to('9.7'), at)).toEqual([{ focus: '9.2#1' }, { type: '@over-limit:120', submit: true }]);
		expect(edgeEntry(to('9.7'), { ...at, charLimit: null })).toContain('글자 수 상한');
		expect(edgeEntry(to('9.9'), at)).toContain('만드는 방법을 모름');
		expect(charLimitOf(screens[0], '2')).toBeNull();
	});
});

/** 0 body, 1 검색창(포커스 항목) > 2 input, 3 칩 줄 */
const SEARCH = snap([
	{ parent: -1, tag: 'body' },
	{ parent: 0, classes: ['Search_field'], focusable: true },
	{ parent: 1, tag: 'input' },
	{ parent: 0, classes: ['Chips_row'] }
]);
const RESULT = snap([
	{ parent: -1, tag: 'body' },
	{ parent: 0, classes: ['Search_field'], focusable: true },
	{ parent: 0, classes: ['Grid_grid'] }
]);
const linkOf = (screenId: string, selectors: [string, string, number[]][]): AppScreenLink => ({
	screenId,
	callouts: selectors.map(([no, selector, nodes]) => ({
		no,
		name: null,
		best: {
			node: nodes[0] ?? -1,
			nodes,
			score: 1,
			text: 0,
			overlap: 1,
			near: 1,
			focus: 1,
			texts: [],
			rect: r(0, 0, 1, 1)
		},
		sameBox: [],
		selector: { node: nodes[0] ?? -1, count: 1, selector, unique: true, stable: true },
		ambiguous: false,
		alternatives: [],
		reason: ''
	}))
});

describe('화면 이름', () => {
	it('이동 문장이 부른 이름을 도착 화면 이름에 더한다 (요소 부르기·가족 조건 이동은 빼고)', () => {
		const names = screenNamesFrom(buildScreenGraph(SCREENS));
		expect(names.get('9.5')).toEqual(['찾기 완료', '찾기 결과']);
		expect(names.get('9.6')).toEqual(['찾기 완료 - 찾기 결과 없음']);
		expect(names.get('9.1')).toEqual(['찾기 - 최초 진입 시(키보드 활성화)']);
	});
});

describe('화면 표시·입력란', () => {
	const links = new Map([
		[
			'9.2',
			linkOf('9.2', [
				['1', '.Search_field', [1]],
				['2', '.Chips_row', [3]]
			])
		],
		[
			'9.5',
			linkOf('9.5', [
				['1', '.Search_field', [1]],
				['2', '.Grid_grid', [2]]
			])
		]
	]);

	it('화면마다 다른 화면에 없는 콜아웃 선택자를 표시로 고른다', () => {
		const d = chooseDetects(
			new Map([
				['9.2', SEARCH],
				['9.5', RESULT]
			]),
			links
		);
		expect(d.get('9.2')?.selector).toBe('.Chips_row');
		expect(d.get('9.5')?.selector).toBe('.Grid_grid');
	});

	it('입력 요소를 담은 콜아웃이 입력란', () => {
		expect(inputCallout(links.get('9.2') as AppScreenLink, SEARCH)).toBe('1');
		expect(inputCallout(links.get('9.5') as AppScreenLink, RESULT)).toBeNull();
	});

	it('보이는 요소가 모두 같으면 화면이 그대로 (포커스만 옮긴 것은 같은 화면)', () => {
		const moved = { ...SEARCH, nodes: SEARCH.nodes.map((n) => ({ ...n, focused: n.i === 1 })) };
		expect(sameView(SEARCH, moved)).toBe(true);
		expect(sameView(SEARCH, RESULT)).toBe(false);
	});

	it('입력란 값만 다르면 값을 빼고 볼 때 같은 화면 (글자를 넣었는데 앱이 아직 반응하지 않음)', () => {
		const typed = { ...SEARCH, nodes: SEARCH.nodes.map((n, i) => (i === 1 ? { ...n, value: 'b' } : n)) };
		expect(sameView(SEARCH, typed)).toBe(false);
		expect(sameView(SEARCH, typed, true)).toBe(true);
		expect(sameView(SEARCH, RESULT, true)).toBe(false);
	});

	it('진입 경로가 글자 입력으로 끝나는가', () => {
		expect(endsWithTyping([{ focus: '7.3.1#2' }, { type: 'b', submit: true }])).toBe(true);
		expect(endsWithTyping([{ focus: '7.3.1#2' }, { press: 'OK' }])).toBe(false);
		expect(endsWithTyping([])).toBe(false);
	});

	it('앞 화면과 구별되지 않는 표시는 앞 화면 표시를 함께 쓰고, 첫 화면은 시드, 못 고르면 주어진 프로필', () => {
		const shared = { selector: '.cities', sharedWith: ['9.2', '9.3'], reason: '' };
		const at = { current: ':not(*)', from: '9.2', fromDetect: '.panel', given: '.given' };
		expect(settleDetect(shared, at).detect).toBe('.panel');
		expect(settleDetect({ ...shared, sharedWith: ['9.3'] }, at).detect).toBe('.cities');
		expect(settleDetect(null, at).detect).toBe('.given');
		expect(settleDetect(null, { ...at, given: null }).detect).toBe(':not(*)');
		expect(settleDetect(shared, { ...at, current: '.seed', from: null }).detect).toBe('.seed');
		// 시드 없이: 첫 화면이 탐색 중 표시(:not(*))뿐이면 고른 표시, 시드 표시가 있으면 그대로
		expect(settleDetect(shared, { ...at, current: ':not(*)', from: null, noSeed: true }).detect).toBe('.cities');
		expect(settleDetect(null, { ...at, current: ':not(*)', from: null, noSeed: true }).detect).toBe(':not(*)');
		expect(settleDetect(shared, { ...at, current: ':not(*)', from: null }).detect).toBe(':not(*)');
	});
});

describe('limitPlan', () => {
	it('TC가 보는 장의 화면과 거기로 가는 앞 화면만 남긴다 (다른 장으로 이어진 화면은 들어가지 않음)', () => {
		const item = (screen: string, from: string | null): AutoPlanItem => ({
			screen,
			from,
			entry: [],
			source: from === null ? 'seed' : 'auto',
			edge: null,
			note: ''
		});
		const plan = [
			item('1.1', null),
			item('4.2', '1.1'),
			item('4.5', '4.2'),
			item('3.7.2', '4.2'),
			item('3.7.6', '4.5')
		];
		expect(limitPlan(plan, (id) => inChapter(id, '4')).map((p) => p.screen)).toEqual(['1.1', '4.2', '4.5']);
		expect(inChapter('4', '4')).toBe(true);
		expect(inChapter('40.1', '4')).toBe(false);
	});

	it('쉼표로 여러 장을 받는다 (웹에서 시트 여럿)', () => {
		expect(inChapter('7.3.4', '4,7')).toBe(true);
		expect(inChapter('4.2', '4, 7')).toBe(true);
		expect(inChapter('5.1', '4,7')).toBe(false);
		expect(inChapter('4', ',')).toBe(false);
	});
});

describe('프로필 없이 자동 프로필 (blankProfile·parseTestData·isAutoRunId)', () => {
	it('앱 주소와 테스트 데이터만 든 빈 프로필은 형식 검사를 통과한다', () => {
		const p = blankProfile(' http://localhost:8091/ ', { query: 'inche' });
		expect(p).toEqual({
			format: PROFILE_FORMAT,
			version: 1,
			name: '자동 프로필',
			url: 'http://localhost:8091/',
			testData: { query: 'inche' },
			elements: {},
			screens: {}
		});
		expect(validateProfile(p)).toEqual([]);
		expect(blankProfile('http://a/').testData).toBeUndefined();
	});

	it('주소가 http(s)가 아니면 만들지 않는다', () => {
		expect(() => blankProfile('')).toThrow(/앱 주소/);
		expect(() => blankProfile('localhost:8091')).toThrow(/앱 주소/);
	});

	it('이름=값을 읽고, 값에는 = 이 들어가도 된다', () => {
		expect(parseTestData(['query=inche', 'query@4.5#3-1=a=b', 'empty='])).toEqual({
			query: 'inche',
			'query@4.5#3-1': 'a=b',
			empty: ''
		});
		expect(() => parseTestData(['noequal'])).toThrow(/이름=값/);
		expect(() => parseTestData(['bad name=x'])).toThrow(/이름=값/);
	});

	it('결과 폴더 이름은 auto-로 시작하고 경로 글자가 없어야 한다', () => {
		expect(isAutoRunId('auto-2026-12-04T06-50-00')).toBe(true);
		expect(isAutoRunId('tc-2026')).toBe(false);
		expect(isAutoRunId('auto-../x')).toBe(false);
	});
});

describe('가족 조건을 바탕 화면 입력란에서 (familyBase)', () => {
	const base: ScreenEdge = {
		from: '5.3',
		callout: '2',
		text: '설정 버튼 선택 시 도시 찾기 페이지로 이동',
		action: 'select',
		typed: false,
		derived: false,
		to: '5.3.1',
		condition: null,
		how: 'name',
		name: '도시 찾기'
	};
	const fam = (to: string, condition: string): ScreenEdge => ({ ...base, to, derived: true, condition });
	const edges = [base, fam('5.3.2', '검색어 입력'), fam('5.3.3', '검색 완료'), fam('5.3.4', '검색 결과 없음')];

	it('같은 앞 화면·콜아웃의 가족 조건 없는 이동이 바탕 화면', () => {
		expect(familyBase(edges[1] as ScreenEdge, edges)).toBe('5.3.1');
		expect(familyBase(base, edges)).toBeNull();
	});
	it('완료는 확인까지, 결과 없음은 @no-result — 바탕 화면 입력란에서. 확인 전 입력 상태는 브라우저에서 유지되지 않아 만들지 않음', () => {
		const at = { inputCallout: '2', hasQuery: true, inputScreen: '5.3.1' };
		expect(edgeEntry(edges[1] as ScreenEdge, at)).toContain('TV에서 확인');
		expect(edgeEntry(edges[2] as ScreenEdge, at)).toEqual([
			{ focus: '5.3.1#2' },
			{ type: '@data:query', submit: true }
		]);
		expect(edgeEntry(edges[3] as ScreenEdge, at)).toEqual([
			{ focus: '5.3.1#2' },
			{ type: '@no-result', submit: true }
		]);
	});
	it('모르는 가족 조건은 여전히 만들지 않음', () => {
		expect(edgeEntry(fam('5.3.5', '이용 제한 시'), { inputCallout: '2', hasQuery: true })).toContain('모름');
	});
});

describe('previousPage', () => {
	const p = {
		screens: {
			'5.3': { detect: '#settings', entry: [], callouts: {} },
			'5.3.1': { detect: '#back', from: '5.3', entry: [], callouts: {} },
			'5.3.2': { detect: '#back', from: '5.3.1', entry: [], callouts: {} },
			'5.4': { detect: ':not(*)', from: '5.3', entry: [], callouts: {} }
		}
	} as unknown as AppProfile;
	it('같은 표시(같은 패널)의 앞 화면은 건너뛰고 그 앞 페이지', () => {
		expect(previousPage(p, '5.3.2')).toBe('5.3');
		expect(previousPage(p, '5.3.1')).toBe('5.3');
		expect(previousPage(p, '5.4')).toBe('5.3');
		expect(previousPage(p, '5.3')).toBeNull();
	});
});

describe('preferNew', () => {
	// 바탕 화면: 머리(뒤로·입력란), 빈 목록 그릇. 가족 화면: 같은 것 + 목록 그릇 안에 새 항목 둘
	const head = { parent: -1, spotlightId: 'header', rect: r(0, 0, 1920, 120) };
	const back = { parent: 0, spotlightId: 'back', classes: ['spottable'], focusable: true, rect: r(80, 60, 40, 40) };
	const input = {
		parent: 0,
		spotlightId: 'input',
		classes: ['spottable'],
		focusable: true,
		rect: r(600, 50, 700, 60)
	};
	const list = { parent: -1, spotlightId: 'matches', rect: r(600, 200, 700, 800) };
	const base = snap([head, back, input, list]);
	const fam = snap([
		head,
		back,
		input,
		list,
		{ parent: 3, classes: ['match'], focusable: true, ownText: 'Lyon (LYS)', rect: r(620, 200, 300, 50) },
		{ parent: 3, classes: ['match'], focusable: true, ownText: 'Lille (LIL)', rect: r(620, 270, 300, 50) }
	]);
	const cand = (node: number, nodes: number[], score: number): AppLinkCandidate =>
		({
			node,
			nodes,
			score,
			text: 0,
			overlap: 0,
			near: 0,
			focus: null,
			texts: [],
			rect: r(0, 0, 1, 1)
		}) as AppLinkCandidate;
	const link = (best: AppLinkCandidate, alternatives: AppLinkCandidate[], ambiguous = true): AppCalloutLink => ({
		no: '1',
		name: '결과 목록',
		best,
		sameBox: [best],
		selector: null,
		ambiguous,
		alternatives,
		reason: '점수'
	});

	it('애매한 1위가 바탕 화면에도 있던 요소면 거의 같은 점수의 새 목록(새 항목을 담은 그릇)으로', () => {
		const out = preferNew(link(cand(0, [0], 0.455), [cand(3, [3], 0.454)]), fam, base);
		expect(out?.selector?.selector).toBe('[data-spotlight-id="matches"]');
		expect(out?.reason).toContain('바탕 화면에 없던');
	});
	it('애매하지 않거나, 새 후보가 점수 차이 밖이면 그대로 (null)', () => {
		expect(preferNew(link(cand(0, [0], 0.455), [cand(3, [3], 0.454)], false), fam, base)).toBeNull();
		expect(preferNew(link(cand(0, [0], 0.6), [cand(3, [3], 0.3)]), fam, base)).toBeNull();
	});
});

describe('rerouteEntry (앞 화면에 못 들어가면 다른 길)', () => {
	const edge = (from: string, to: string, derived = false): ScreenEdge => ({
		from,
		callout: '3',
		text: '',
		action: 'select',
		typed: false,
		derived,
		to,
		condition: derived ? '상태' : null,
		how: 'number',
		name: null
	});
	const graph = {
		screens: [],
		edges: [edge('3.7.6', '5.3.1'), edge('5.8', '5.3.1', true), edge('5.1.1', '5.3.1'), edge('5.2', '5.3.1')],
		unresolved: [],
		references: []
	};
	const at = {
		planned: new Set(['3.7.6', '5.1.1', '5.2', '5.8']),
		entered: new Set(['5.2']),
		failed: new Set(['3.7.6']),
		tried: new Set(['3.7.6'])
	};

	it('계획에 있고 실패하지 않은 앞 화면 중 이미 들어간 것, 가족 조건이 아닌 선을 먼저', () => {
		expect(rerouteEntry('5.3.1', graph, at)).toMatchObject({ screen: '5.3.1', from: '5.2', source: 'auto' });
		const notYet = rerouteEntry('5.3.1', graph, { ...at, entered: new Set<string>() });
		expect(notYet?.from).toBe('5.1.1');
	});
	it('써 본 앞 화면·실패한 앞 화면·계획에 없는 앞 화면은 쓰지 않고, 남은 길이 없으면 null', () => {
		const used = { ...at, tried: new Set(['3.7.6', '5.2', '5.1.1']), failed: new Set(['3.7.6', '5.8']) };
		expect(rerouteEntry('5.3.1', graph, used)).toBeNull();
		expect(rerouteEntry('5.3.1', graph, { ...at, planned: new Set(['3.7.6']) })).toBeNull();
	});
});

describe('섹션 화면 찾기 (focusedSection·matchSections)', () => {
	// 목록 전체(화면 높이) > 섹션 묶음(spotlight) > 항목(spotlight, 포커스)
	const page = snap([
		{ parent: -1, spotlightId: 'page', rect: r(0, 0, 1920, 1080) },
		{ parent: 0, spotlightId: 'shelf-7', rect: r(0, 120, 1920, 400) },
		{ parent: 1, rect: r(80, 140, 1800, 360) },
		{ parent: 2, spotlightId: 'shelf-7_item_0', focusable: true, focused: true, rect: r(80, 160, 400, 230) }
	]);
	it('포커스에서 위로: 캡처는 화면 폭 절반 이상·화면 높이 미만의 가장 가까운 조상, 목표는 그 높이 안의 가장 바깥 spotlight 묶음', () => {
		expect(focusedSection(page)).toEqual({ spotlightId: 'shelf-7', rect: r(80, 140, 1800, 360) });
		// 섹션 묶음이 따로 없으면(큰 배너 버튼) 포커스 요소 자신이 목표
		const banner = snap([
			{ parent: -1, spotlightId: 'page', rect: r(0, 0, 1920, 1080) },
			{ parent: 0, rect: r(100, 100, 1700, 460) },
			{ parent: 1, spotlightId: 'banner-3', focusable: true, focused: true, rect: r(140, 480, 330, 72) }
		]);
		expect(focusedSection(banner)).toEqual({ spotlightId: 'banner-3', rect: r(100, 100, 1700, 460) });
		expect(focusedSection(snap([{ parent: -1, rect: r(0, 0, 1920, 1080) }]))).toBeNull();
	});

	const sig = (w: number, h: number, n: number): LayoutSignature => ({
		width: 1920,
		height: 400,
		boxes: [],
		groups: [{ w, h, n }]
	});
	const steps: SectionStep[] = [
		{ step: 1, key: 'wide', sig: sig(1700, 280, 1) },
		{ step: 2, key: 'land', sig: sig(400, 230, 4) },
		{ step: 3, key: 'land', sig: sig(400, 230, 4) },
		{ step: 4, key: 'tall', sig: sig(400, 600, 4) },
		{ step: 5, key: 'land2', sig: sig(400, 230, 4) }
	];
	it('목업과 닮은 앱 섹션이 하나로 가려질 때만, 그 섹션에 처음 들어간 단계로', () => {
		const m = matchSections(
			new Map([
				['9.1', sig(1680, 276, 1)],
				['9.2', sig(410, 610, 3)],
				// 같은 모양 섹션이 둘(land·land2) → 고르지 않음
				['9.3', sig(410, 235, 3)],
				['9.4', sig(100, 100, 2)]
			]),
			steps
		);
		expect([...m.keys()].sort()).toEqual(['9.1', '9.2']);
		expect(m.get('9.2')).toMatchObject({ step: 4, key: 'tall', score: 1 });
	});
	it('같은 앱 섹션을 고른 화면 중 그 섹션 최고 점수보다 많이 낮은 화면은 뺀다', () => {
		const two: LayoutSignature = {
			width: 1920,
			height: 400,
			boxes: [],
			groups: [
				{ w: 1700, h: 280, n: 1 },
				{ w: 300, h: 170, n: 4 }
			]
		};
		const m = matchSections(
			new Map([
				['9.1', sig(1680, 276, 1)],
				['9.5', two]
			]),
			[
				{ step: 1, key: 'wide', sig: two },
				{ step: 2, key: 'tall', sig: sig(400, 600, 4) }
			]
		);
		// 9.5는 1.0, 9.1은 배너만 맞아 0.7 → 같은 섹션의 최고 점수보다 margin 넘게 낮아 뺌
		expect([...m.keys()]).toEqual(['9.5']);
	});
});

describe('시드 없이', () => {
	it('앱 주소·수치 설정·테스트 데이터만 남기고 사람이 고른 선택자·진입·되돌리기 규칙은 모두 뺀다', () => {
		const given: AppProfile = {
			...PROFILE,
			focusSelector: '.focused',
			loading: '.spinner',
			timing: { pollMs: 50 },
			testData: { query: 'b' },
			reset: { backKey: 'BACK' }
		};
		expect(noSeedOf(given)).toEqual({
			format: 'auto-qa/app-profile',
			version: 1,
			name: 't',
			url: 'http://x',
			timing: { pollMs: 50 },
			testData: { query: 'b' },
			elements: {},
			screens: {}
		});
		expect(planAutoEntries({ screens: [], edges: [], unresolved: [] } as never, noSeedOf(given))).toEqual([]);
	});
});
