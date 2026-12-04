/**
 * 자동 프로필 (D-043 ③④ "손 매핑 없이"): 사람이 정한 시드(앱 주소·첫 화면까지 가는 길·공통 요소·되돌리기·테스트 데이터)만 두고,
 * 나머지 화면의 진입 경로는 화면 이동 지도에서, 콜아웃 선택자는 자동 연결에서, 화면 표시(detect)는 화면끼리 비교해서 만든다.
 * `tc.ts --auto`가 첫 화면부터 이동 지도를 따라 들어가며 채운다. 여기 함수는 순수 함수다.
 * 만든 프로필은 초안이다 (사람이 승인, D-024). 회사 앱 선택자가 들어가므로 out/ 아래 *.local.json으로만 둔다
 */
import { isAncestorNode } from '@auto-qa/focus';
import type { DomSnapshot } from '@auto-qa/focus';
import {
	DEFAULT_APP_LINK_OPTIONS,
	DEFAULT_LAYOUT_OPTIONS,
	chooseDetect,
	chooseSelector,
	layoutSimilarity,
	matchSelector,
	pickUnique
} from '@auto-qa/planner';
import type {
	AppCalloutLink,
	AppScreenLink,
	DetectChoice,
	GraphScreen,
	LayoutOptions,
	LayoutSignature,
	ScreenEdge,
	ScreenGraph
} from '@auto-qa/planner';
import { draftCallouts } from './linkReport';
import { PROFILE_FORMAT } from './profile';
import type { AppProfile, ScreenDef } from './profile';
import type { EntryStep } from './scenario';

export interface AutoOptions {
	/** "결과가 없을 경우"처럼 결과 없는 검색으로 가는 조건 (정규식 원문) */
	noResultWords: string;
	/** "글자 수 초과 시"처럼 입력 글자 수 상한을 넘기는 조건 (정규식 원문) */
	overLimitWords: string;
	/** "검색 완료"처럼 글자를 넣고 확인까지 보낸 상태 조건 (정규식 원문) */
	submittedWords: string;
	/** "검색어 입력"처럼 글자를 넣기만 한(확인 전) 상태 조건 (정규식 원문) */
	typingWords: string;
	/** 입력란 설명에서 글자 수 상한을 읽는 문형 (정규식 원문, 첫 캡처 = 숫자). "최대 입력 가능 글자 수: 255자" */
	charLimitPattern: string;
	/** 글자 입력 후 확인으로 가는 이동에 넣을 testData 이름 */
	queryKey: string;
	/** 화면 표시 후보로 볼 포커스 묶음의 최소 넓이 (화면 비율) */
	panelAreaRatio: number;
	/** 섹션 화면 찾기: 목업 ↔ 앱 섹션 배치 서명 유사도가 이 이상이어야 그 섹션으로 본다 */
	sectionMinScore: number;
	/** 섹션 화면 찾기: 1위가 다른 섹션(또는 같은 앱 섹션을 맞춘 다른 화면)보다 이만큼 높아야 고른다 */
	sectionMargin: number;
	/** 섹션으로 볼 묶음: 화면 폭에 대한 최소 너비 비율, 화면 높이에 대한 최대 높이 비율 (넘으면 목록 전체) */
	sectionMinWidthRatio: number;
	sectionMaxHeightRatio: number;
	/** 섹션 캡처·목업을 자를 때 위아래로 더 넣는 여백 (화면 px) */
	sectionPadPx: number;
}

export const DEFAULT_AUTO_OPTIONS: AutoOptions = {
	noResultWords: '없을|없는|없음|않을|않는',
	overLimitWords: '초과|넘을|넘는|넘어|넘칠',
	submittedWords: '완료|확인\\s*후|검색\\s*후',
	typingWords: '입력\\s*(?:중|시)?\\s*$|입력\\s*중',
	charLimitPattern: '최대[^\\d\\n]{0,20}?(\\d+)\\s*(?:자|글자|characters?|chars?)',
	queryKey: 'query',
	panelAreaRatio: 0.3,
	sectionMinScore: 0.6,
	sectionMargin: 0.2,
	sectionMinWidthRatio: 0.5,
	sectionMaxHeightRatio: 0.9,
	sectionPadPx: 20
};

/**
 * 아직 정하지 않은 화면 표시: 아무 요소도 가리키지 않는 선택자. 탐색 중에는 이 화면을 "보이는 것"으로 치고
 * (진입 경로의 확인·OK가 자리 잡을 때까지 기다린다) 탐색이 끝나면 화면끼리 비교해 정한다
 */
export const PENDING_DETECT = ':not(*)';

/**
 * 화면이 그대로인가: 보이는 요소의 모양·글자·위치가 모두 같다 (포커스 위치는 보지 않는다).
 * ignoreValues: 입력란 값은 보지 않는다 — 글자를 넣어 들어간 화면이 바탕 화면과 이것만 다르면 앱이 아직 반응하지 않은 것
 */
export function sameView(a: DomSnapshot, b: DomSnapshot, ignoreValues = false): boolean {
	const view = (s: DomSnapshot): string =>
		s.nodes
			.filter((n) => n.rect.width > 0 && n.rect.height > 0)
			.map(
				(n) =>
					`${n.tag}.${n.classes.join('.')}|${n.ownText}|${ignoreValues ? '' : (n.value ?? '')}|${Object.values(n.rect).join(',')}`
			)
			.join('\n');
	return view(a) === view(b);
}

/** 진입 경로의 마지막 단계가 글자 입력인가 (그 화면은 앱이 글자에 반응해 그린 결과여야 한다) */
export const endsWithTyping = (entry: readonly EntryStep[]): boolean => {
	const last = entry[entry.length - 1];
	return last !== undefined && 'type' in last;
};

/**
 * 시드: 화면설계서 밖에서 정해야 하는 것만 남긴다. 콜아웃에 대응된 공통 요소(사람이 손으로 이은 것)와
 * 이름 대응(aliases), 화면 정의는 뺀다
 */
export function seedOf(profile: AppProfile): AppProfile {
	const elements = Object.fromEntries(
		Object.entries(profile.elements ?? {}).filter(([, e]) => e.callout === undefined)
	);
	const rest: AppProfile = { ...profile, elements, screens: {} };
	delete rest.aliases;
	return rest;
}

/**
 * 시드 없이 (결정로그 초안 2026-12-03-시드없는자동프로필): 사람이 고른 것은 하나도 쓰지 않는다 — 선택자·진입 경로·되돌리기 규칙·
 * 로딩 표시·포커스 선택자·이름 대응 모두 뺀다. 남기는 것은 앱 주소, 수치 설정(timing), 테스트 데이터(앱 데이터를 알아야 하는 입력값,
 * 예: 결과가 나오는 검색어 — TC처럼 사람이 주는 시험 입력이지 화면 연결이 아님)뿐이다
 */
export function noSeedOf(profile: AppProfile): AppProfile {
	return {
		format: profile.format,
		version: profile.version,
		name: profile.name,
		url: profile.url,
		...(profile.timing === undefined ? {} : { timing: profile.timing }),
		...(profile.testData === undefined ? {} : { testData: profile.testData }),
		elements: {},
		screens: {}
	};
}

/** 검색어: testData에 있으면 그것, 없으면 시드 진입 경로에서 확인까지 보낸 글자 (그대로 쓴 값만) */
export function seedQuery(profile: AppProfile, options: AutoOptions = DEFAULT_AUTO_OPTIONS): string | null {
	const given = profile.testData?.[options.queryKey];
	if (given !== undefined) return given;
	for (const def of Object.values(profile.screens)) {
		for (const step of def.entry) {
			if ('type' in step && step.submit === true && !step.type.startsWith('@')) return step.type;
		}
	}
	return null;
}

/**
 * 이동 하나 → 진입 단계. 문장이 글자 입력을 말하고(“검색어 입력된 결과 페이지”, “입력 후 확인”) 앞 화면에 입력란 콜아웃이
 * 있으면 입력란에 글자를 넣고 확인한다 (결과 없음 조건이면 `@no-result`, 글자 수 초과 조건이면 `@over-limit:<상한>`,
 * 아니면 testData 검색어). 아니면 그 콜아웃에서 OK. 못 만들면 이유
 */
export function edgeEntry(
	edge: ScreenEdge,
	at: { inputCallout: string | null; hasQuery: boolean; charLimit?: number | null; inputScreen?: string },
	options: AutoOptions = DEFAULT_AUTO_OPTIONS
): EntryStep[] | string {
	const cond = edge.condition ?? '';
	const noResult = edge.condition !== null && new RegExp(options.noResultWords).test(cond);
	const overLimit = !noResult && edge.condition !== null && new RegExp(options.overLimitWords).test(cond);
	const submitted = edge.derived && !noResult && !overLimit && new RegExp(options.submittedWords).test(cond);
	const typedOnly =
		edge.derived && !noResult && !overLimit && !submitted && new RegExp(options.typingWords).test(cond);
	// 입력란이 있는 화면 (가족 조건을 바탕 화면에서 만들 때는 그 화면)
	const inputScreen = at.inputScreen ?? edge.from;
	// 결과 없음·글자 수 초과 가족 조건은 글자를 넣어야만 만들 수 있다
	const typing =
		edge.typed || edge.action === 'submit' || submitted || typedOnly || (edge.derived && (noResult || overLimit));
	// 가족 조건으로 낸 이동(제목의 상태)은 그 조건을 만들 수 있을 때만 (모르는 조건에 평소 검색어를 넣으면 다른 화면으로 간다)
	if (edge.derived && !noResult && !overLimit && !submitted && !typedOnly)
		return `가족 조건 "${cond}"을 만드는 방법을 모름`;
	// 확인 전 입력 상태("검색어 입력")는 만들 수는 있지만, 브라우저에서는 포커스가 입력란을 떠나면(목록으로 ▼) 넣은 글자와
	// 실시간 목록이 사라져 그 화면의 조건을 볼 수 없다 (틀린 Fail이 됨). TV(VKB)에서 확인할 것으로 둔다
	if (typedOnly) return `확인 전 입력 상태 "${cond}"는 브라우저에서 유지되지 않아 만들지 않음 (TV에서 확인)`;
	const limit = at.charLimit ?? null;
	if (overLimit && limit === null) {
		return '글자 수 초과 화면으로 가려면 글자 수 상한이 필요한데 화면설계서 입력란 설명에서 찾지 못함';
	}
	if (typing && at.inputCallout !== null && (noResult || overLimit || at.hasQuery)) {
		const value = noResult ? '@no-result' : overLimit ? `@over-limit:${limit ?? 0}` : `@data:${options.queryKey}`;
		return [{ focus: `${inputScreen}#${at.inputCallout}` }, { type: value, submit: true }];
	}
	if (noResult) return '결과 없음 화면으로 가려면 글자를 넣을 입력란이 필요한데 앞 화면에서 찾지 못함';
	if (overLimit) return '글자 수 초과 화면으로 가려면 글자를 넣을 입력란이 필요한데 앞 화면에서 찾지 못함';
	if (edge.action === 'select') return [{ focus: `${edge.from}#${edge.callout}` }, { press: 'OK' }];
	return at.hasQuery
		? '글자 입력 후 확인으로 가는 이동인데 앞 화면에서 입력란을 찾지 못함'
		: `글자 입력 후 확인으로 가는 이동인데 넣을 검색어(testData.${options.queryKey})가 없음`;
}

/**
 * 가족 조건 이동의 바탕 화면: 같은 앞 화면·콜아웃에서 가족 조건 없이 가는 화면 ("출발지 설정 버튼 → Select Departure"의
 * "검색어 입력·검색 완료·검색 결과 없음"은 Select Departure에서 글자를 넣어 만든다). 없으면 null
 */
export function familyBase(edge: ScreenEdge, edges: readonly ScreenEdge[]): string | null {
	if (!edge.derived) return null;
	return edges.find((e) => !e.derived && e.from === edge.from && e.callout === edge.callout)?.to ?? null;
}

/** 입력란 콜아웃의 글자 수 상한: 화면설계서 그 콜아웃 설명에서 "최대 … N자" 문형의 숫자. 없으면 null */
export function charLimitOf(
	screen: GraphScreen | undefined,
	callout: string | null,
	options: AutoOptions = DEFAULT_AUTO_OPTIONS
): number | null {
	const c = screen?.callouts.find((x) => x.no === callout);
	if (c === undefined) return null;
	return charLimitIn(
		c.sections.flatMap((sec) => [sec.title, ...sec.items]),
		options
	);
}

/** 글들에서 "최대 … N자" 문형의 첫 숫자 (TC 기대 결과 "최대 입력 가능 글자 수: 255자(공백 포함)" 등). 없으면 null */
export function charLimitIn(texts: readonly string[], options: AutoOptions = DEFAULT_AUTO_OPTIONS): number | null {
	const re = new RegExp(options.charLimitPattern, 'i');
	for (const t of texts) {
		const n = Number(re.exec(t)?.[1] ?? Number.NaN);
		if (Number.isInteger(n) && n > 0) return n;
	}
	return null;
}

/** 입력란 콜아웃: 고른 요소 안에 글자 입력 요소(input·textarea)가 있는 첫 콜아웃 */
export function inputCallout(link: AppScreenLink, snapshot: DomSnapshot): string | null {
	const inputs = snapshot.nodes.filter((n) => n.tag === 'input' || n.tag === 'textarea' || n.role === 'textbox');
	for (const c of link.callouts) {
		const best = c.best;
		if (best === null || c.selector === null || !c.selector.unique) continue;
		if (inputs.some((n) => best.nodes.some((b) => b === n.i || isAncestorNode(snapshot, b, n.i)))) return c.no;
	}
	return null;
}

export interface AutoPlanItem {
	screen: string;
	from: string | null;
	/** 시드 진입 (auto면 앞 화면을 읽은 뒤 edgeEntry로 만든다) */
	entry: EntryStep[];
	/**
	 * auto: 이동 지도로 만든 진입, seed: 사람이 준 진입 (첫 화면, 또는 이동 지도로 못 가는 화면),
	 * menu: TC "메뉴 -> 항목 선택"과 시드 메뉴 경로로 만든 진입, tab: 메뉴 화면에서 자기 콜아웃 ①로 (menuEntry.ts),
	 * section: 메뉴 화면에서 ▼로 내려가 목업 배치가 맞는 섹션까지 (matchSections),
	 * state: 참고로만 가리켜지는 "있을 경우" 상태 화면, 앞 화면에서 시험 데이터를 한 번 넣고 돌아옴 (stateEntry.ts)
	 */
	source: 'auto' | 'seed' | 'menu' | 'tab' | 'section' | 'state';
	edge: ScreenEdge | null;
	note: string;
}

/**
 * 진입 계획: 시드 프로필의 첫 화면(from 없음)에서 이동 지도를 따라 넓이 우선으로. 이동 지도로 못 가는 프로필 화면은
 * 앞 화면이 계획에 있으면 프로필의 진입을 쓴다 (몇 개가 시드인지 리포트에 센다)
 */
export function planAutoEntries(graph: ScreenGraph, profile: AppProfile): AutoPlanItem[] {
	const plan: AutoPlanItem[] = [];
	const planned = new Set<string>();
	for (const [id, def] of Object.entries(profile.screens)) {
		if (def.from !== undefined) continue;
		plan.push({ screen: id, from: null, entry: def.entry, source: 'seed', edge: null, note: '첫 화면 (시드)' });
		planned.add(id);
	}
	extendPlan(graph, plan, planned, 0);
	for (let changed = true; changed;) {
		changed = false;
		for (const [id, def] of Object.entries(profile.screens)) {
			if (planned.has(id) || def.from === undefined || !planned.has(def.from)) continue;
			plan.push({
				screen: id,
				from: def.from,
				entry: def.entry,
				source: 'seed',
				edge: null,
				note: '이동 지도로 못 가 프로필 진입을 씀'
			});
			planned.add(id);
			changed = true;
		}
	}
	return plan;
}

const edgeNote = (e: ScreenEdge): string =>
	`${e.from}#${e.callout} ${e.action === 'submit' ? '글자 확인' : 'OK'} (${e.how}${e.derived ? ', 가족 조건' : ''})`;

/** 계획의 head번째부터 이동 지도를 넓이 우선으로 따라 계획을 늘린다 (계획에 이미 있는 화면은 건너뜀) */
export function extendPlan(graph: ScreenGraph, plan: AutoPlanItem[], planned: Set<string>, head: number): void {
	for (let h = head; h < plan.length; h++) {
		const cur = plan[h]?.screen ?? '';
		for (const e of graph.edges) {
			if (e.from !== cur || planned.has(e.to)) continue;
			plan.push({ screen: e.to, from: cur, entry: [], source: 'auto', edge: e, note: edgeNote(e) });
			planned.add(e.to);
		}
	}
}

/**
 * 앞 화면에 들어가지 못해 만들 수 없는 진입의 다른 길: 같은 화면으로 오는 이동 지도의 다른 선 중 앞 화면이 계획에 있고
 * 실패하지 않았으며 아직 써 보지 않은 것 (이미 들어간 앞 화면, 가족 조건이 아닌 선을 먼저). 넓이 우선 계획은 먼저 닿은 길
 * 하나만 두므로, 다른 장을 거쳐 가는 길(다른 장 목록 → 상세)이 막히면 이 장 안의 길(이 장 목록 → 상세)로 다시 간다.
 * 새 계획 항목은 계획 끝에 붙여 그 앞 화면 뒤에 실행한다. 없으면 null
 */
export function rerouteEntry(
	screen: string,
	graph: ScreenGraph,
	at: {
		planned: ReadonlySet<string>;
		entered: ReadonlySet<string>;
		failed: ReadonlySet<string>;
		/** 이 화면에 이미 써 본 앞 화면 */
		tried: ReadonlySet<string>;
	}
): AutoPlanItem | null {
	const ok = graph.edges.filter(
		(e) =>
			e.to === screen &&
			e.from !== screen &&
			at.planned.has(e.from) &&
			!at.failed.has(e.from) &&
			!at.tried.has(e.from)
	);
	const rank = (e: ScreenEdge): number => (at.entered.has(e.from) ? 0 : 2) + (e.derived ? 1 : 0);
	const [best] = [...ok].sort((a, b) => rank(a) - rank(b));
	if (best === undefined) return null;
	return { screen, from: best.from, entry: [], source: 'auto', edge: best, note: edgeNote(best) };
}

/**
 * 진입 계획을 실행할 화면(TC가 보는 장, `--screen`)과 그 화면으로 가는 앞 화면들로 줄인다.
 * 전체 UX 내보내기에서는 이동 지도가 다른 장(콘텐츠 상세 등)으로도 이어지는데, 그 화면은 이 실행에 필요 없다
 */
export function limitPlan(plan: readonly AutoPlanItem[], keep: (screen: string) => boolean): AutoPlanItem[] {
	const need = new Set<string>();
	const fromOf = new Map(plan.map((p) => [p.screen, p.from]));
	for (const p of plan) {
		if (!keep(p.screen)) continue;
		for (let cur: string | null | undefined = p.screen; cur != null && !need.has(cur); cur = fromOf.get(cur)) {
			need.add(cur);
		}
	}
	return plan.filter((p) => need.has(p.screen));
}

/** 화면 번호가 장(접두 번호) 안에 드는가: "4" → 4, 4.2, 4.2.1. 쉼표로 여러 장 ("4,7" → 4.x와 7.x, 웹에서 시트 여럿을 고를 때) */
export const inChapter = (screen: string, prefix: string): boolean =>
	prefix
		.split(',')
		.map((p) => p.trim())
		.some((p) => p !== '' && (screen === p || screen.startsWith(`${p}.`)));

/**
 * 프로필 없이 자동 프로필 만들기 (웹 "자동으로 만들기"): 앱 주소와 사람이 준 테스트 데이터만 든 빈 프로필.
 * 시드 없이(noSeedOf)와 같은 모양이라 그대로 --no-seed로 만든다. 대기 시간은 기본값(DEFAULT_TIMING)
 */
export function blankProfile(url: string, testData: Readonly<Record<string, string>> = {}): AppProfile {
	const u = url.trim();
	if (!/^https?:\/\/\S+$/.test(u)) throw new Error(`앱 주소는 http:// 또는 https://로 시작해야 합니다: ${url}`);
	return {
		format: PROFILE_FORMAT,
		version: 1,
		name: '자동 프로필',
		url: u,
		...(Object.keys(testData).length === 0 ? {} : { testData: { ...testData } }),
		elements: {},
		screens: {}
	};
}

/** --data 이름=값 (여러 번) → 테스트 데이터. 이름은 글자·숫자·_@.#- 만 (단계별 데이터 "query@4.5#3-1" 포함) */
export function parseTestData(pairs: readonly string[]): Record<string, string> {
	const out: Record<string, string> = {};
	for (const pair of pairs) {
		const at = pair.indexOf('=');
		const name = at < 0 ? '' : pair.slice(0, at).trim();
		if (!/^[\w@.#-]+$/.test(name)) throw new Error(`테스트 데이터는 이름=값 꼴이어야 합니다: ${pair}`);
		out[name] = pair.slice(at + 1);
	}
	return out;
}

/** 자동 프로필 결과 폴더 이름 (웹이 정해 넘긴다): auto-로 시작하고 경로 글자가 없는 것만 */
export const isAutoRunId = (id: string): boolean => /^auto-[\w-]+$/.test(id);

/** 화면 표시 후보: 그 화면 콜아웃의 자동 선택자(하나로 좁혀지고 안정적인 것), 다음으로 화면 대부분을 덮는 포커스 묶음 */
export function detectCandidates(
	link: AppScreenLink,
	snapshot: DomSnapshot,
	options: AutoOptions = DEFAULT_AUTO_OPTIONS
): string[] {
	const out: string[] = [];
	for (const c of link.callouts) {
		const s = c.selector;
		if (s !== null && s.unique && s.stable && !out.includes(s.selector)) out.push(s.selector);
	}
	const screenArea = snapshot.viewport.width * snapshot.viewport.height;
	for (const n of snapshot.nodes) {
		if (n.spotlightId === null || /(^|[-_])\d+$/.test(n.spotlightId)) continue;
		if (n.rect.width * n.rect.height < screenArea * options.panelAreaRatio) continue;
		const css = `[data-spotlight-id="${n.spotlightId.replace(/\\/g, '\\\\').replace(/"/g, '\\"')}"]`;
		if (!out.includes(css)) out.push(css);
	}
	return out;
}

/** 화면마다 표시 선택자 (다른 화면 스냅숏과 비교) */
export function chooseDetects(
	snapshots: ReadonlyMap<string, DomSnapshot>,
	links: ReadonlyMap<string, AppScreenLink>,
	options: AutoOptions = DEFAULT_AUTO_OPTIONS
): Map<string, DetectChoice | null> {
	const out = new Map<string, DetectChoice | null>();
	for (const [id, snap] of snapshots) {
		const link = links.get(id);
		const others = new Map([...snapshots].filter(([o]) => o !== id));
		out.set(id, link === undefined ? null : chooseDetect(snap, others, detectCandidates(link, snap, options)));
	}
	return out;
}

/**
 * 고른 표시를 화면 정의에 넣을 값으로. 첫 화면은 시드 표시를 그대로 둔다(처음 화면을 알아보는 값).
 * 앞 화면과 구별되는 요소가 없으면 같은 패널의 상태 변형으로 보고 앞 화면 표시를 함께 쓴다
 * (예: 키보드가 열린 화면과 닫힌 화면 — 같은 표시여야 이미 떠 있는 패널을 이어 쓴다). 못 고르면 주어진 프로필 표시
 */
export function settleDetect(
	choice: DetectChoice | null,
	at: {
		current: string;
		from: string | null;
		fromDetect: string | null;
		given: string | null;
		/** 시드 없이: 첫 화면도 시드 표시가 없으므로(탐색 중 표시뿐) 화면끼리 비교해 고른 표시를 쓴다 */
		noSeed?: boolean;
	}
): { detect: string; note: string } {
	if (at.from === null) {
		if (at.noSeed !== true || at.current !== PENDING_DETECT)
			return { detect: at.current, note: '첫 화면은 시드 표시를 씀' };
		return choice === null
			? { detect: at.current, note: '고르지 못함' }
			: { detect: choice.selector, note: '첫 화면 (시드 없음): 화면끼리 비교해 고른 표시' };
	}
	if (choice !== null && at.fromDetect !== null && choice.sharedWith.includes(at.from))
		return { detect: at.fromDetect, note: `앞 화면 ${at.from}과 구별되지 않아 앞 화면 표시를 함께 씀` };
	if (choice !== null) return { detect: choice.selector, note: '' };
	return at.given === null
		? { detect: at.current, note: '고르지 못함' }
		: { detect: at.given, note: '주어진 프로필 표시' };
}

/**
 * 화면 이름: 화면설계서 제목, 그리고 다른 화면의 "~로 이동" 문장이 이 화면을 부른 이름 ("검색 결과 페이지").
 * TC 문장도 같은 이름으로 부르므로 판정에서 도착 화면을 찾는 데 쓴다. 번호로 찾은 이동, 가족 조건으로 끌어낸 이동,
 * 요소 부르기("VKB 호출" — 화면 이름이 아님)는 빼고, 두 화면 이상을 부른 이름도 뺀다
 */
export function screenNamesFrom(graph: ScreenGraph): Map<string, string[]> {
	const targets = new Map<string, Set<string>>();
	for (const e of graph.edges) {
		if (e.derived || e.name === null || (e.how !== 'name' && e.how !== 'family')) continue;
		const set = targets.get(e.name) ?? new Set<string>();
		set.add(e.to);
		targets.set(e.name, set);
	}
	const out = new Map<string, string[]>();
	for (const s of graph.screens) {
		const names = s.title === null ? [] : [s.title];
		for (const [name, to] of targets) {
			if (to.size === 1 && to.has(s.id) && !names.includes(name)) names.push(name);
		}
		out.set(s.id, names);
	}
	return out;
}

/** 자동 프로필 화면 하나 */
export function autoScreen(
	item: AutoPlanItem,
	detect: string,
	link: AppScreenLink | undefined,
	names: readonly string[]
): ScreenDef {
	return {
		...(names.length === 0 ? {} : { names: [...names] }),
		detect,
		...(item.from === null ? {} : { from: item.from }),
		entry: item.entry,
		callouts: link === undefined ? {} : (draftCallouts([link])[item.screen] ?? {})
	};
}

/**
 * 가족 조건 화면(바탕 화면에서 글자를 넣어 만든 화면)의 애매한 연결: 1위와 거의 같은 점수 후보 중 바탕 화면에 없던
 * 요소(또는 그 안 항목이 새로 생긴 목록) 가운데 점수가 가장 높은 것으로. 글자를 넣어 나타난 것("검색어 리스트")이 그 화면의 콜아웃이다
 * (같은 목록을 감싼 요소와 항목 묶음이 함께 후보일 수 있음). 애매하지 않거나, 1위가 이미 새 요소거나, 새 후보가 없으면 null (그대로 둠)
 */
export function preferNew(
	link: AppCalloutLink,
	snap: DomSnapshot,
	base: DomSnapshot,
	margin = DEFAULT_APP_LINK_OPTIONS.ambiguityMargin
): AppCalloutLink | null {
	if (!link.ambiguous || link.best === null) return null;
	const isNew = (c: NonNullable<AppCalloutLink['best']>): boolean => {
		const sel = chooseSelector(snap, [c]);
		if (sel === null) return false;
		if ((matchSelector(base, sel.selector) ?? [null]).length === 0) return true;
		return sel.items !== undefined && (matchSelector(base, `${sel.selector} ${sel.items}`) ?? [null]).length === 0;
	};
	if (isNew(link.best)) return null;
	const near = link.alternatives.filter((a) => link.best !== null && link.best.score - a.score < margin);
	const [only] = near.filter(isNew);
	if (only === undefined) return null;
	const selector = chooseSelector(snap, [only]);
	return {
		...link,
		best: only,
		sameBox: [only],
		selector,
		alternatives: [link.best, ...link.alternatives.filter((a) => a !== only)],
		reason: `${link.reason}, 바탕 화면에 없던(글자를 넣어 나타난) 후보로`
	};
}

/**
 * "이전 페이지": 이 화면의 앞 화면(from)을 따라 올라가며, 이 화면과 표시(detect)가 같은 화면(같은 패널 — 글자를 넣어 만든
 * 가족 화면의 바탕 화면 등)은 건너뛴 첫 화면. 앞 화면이 없으면 null
 */
export function previousPage(profile: AppProfile, screen: string): string | null {
	const detect = profile.screens[screen]?.detect;
	const seen = new Set<string>([screen]);
	let cur = profile.screens[screen]?.from ?? null;
	while (cur !== null && !seen.has(cur)) {
		seen.add(cur);
		const def = profile.screens[cur];
		if (def === undefined) return null;
		if (detect === undefined || detect === PENDING_DETECT || def.detect !== detect) return cur;
		cur = def.from ?? null;
	}
	return null;
}

/**
 * 지금 포커스가 든 섹션 (홈처럼 세로로 섹션이 쌓인 메뉴 화면을 ▼로 내려갈 때): 포커스 요소에서 위로 가며
 * - rect: 화면 폭의 sectionMinWidthRatio 이상이고 높이가 화면의 sectionMaxHeightRatio 미만인 가장 가까운 조상 (캡처를 자를 곳)
 * - spotlightId: 높이가 그 미만인 spotlight 묶음 중 가장 바깥 것 (진입의 "여기까지 누르기" 목표. 목록 전체는 빼므로
 *   그 섹션에 들어가야만 포커스가 그 안에 든다)
 * 포커스가 없거나 둘 중 하나라도 못 찾으면 null
 */
export function focusedSection(
	snap: DomSnapshot,
	options: AutoOptions = DEFAULT_AUTO_OPTIONS
): { spotlightId: string; rect: { x: number; y: number; width: number; height: number } } | null {
	const focused = snap.nodes.find((n) => n.focused);
	if (focused === undefined) return null;
	const maxH = snap.viewport.height * options.sectionMaxHeightRatio;
	const minW = snap.viewport.width * options.sectionMinWidthRatio;
	let rect: { x: number; y: number; width: number; height: number } | null = null;
	let spotlightId: string | null = null;
	for (let p = focused.i; p >= 0; p = snap.nodes[p]?.parent ?? -1) {
		const n = snap.nodes[p];
		if (n === undefined || n.rect.height >= maxH) break;
		if (rect === null && p !== focused.i && n.rect.width >= minW) rect = n.rect;
		if (n.spotlightId !== null) spotlightId = n.spotlightId;
	}
	return rect === null || spotlightId === null ? null : { spotlightId, rect };
}

/** 메뉴 화면에서 ▼를 누른 단계 하나: 포커스가 든 섹션 묶음(key = spotlight id)과 그 캡처의 배치 서명 */
export interface SectionStep {
	step: number;
	key: string;
	sig: LayoutSignature;
}

/**
 * 섹션 화면(그 장에서 들어오는 선이 없는 화면) ↔ ▼ 단계: 화면마다 목업 서명과 가장 닮은 앱 섹션을 고르되, 점수가 sectionMinScore 이상이고
 * 다른 앱 섹션보다 sectionMargin 이상 높을 때만 (같은 앱 섹션이 여러 단계에 걸치면 가장 높은 것). 같은 앱 섹션을 여러 화면이 고르면
 * 그 섹션의 최고 점수보다 sectionMargin 넘게 낮은 화면은 뺀다 (같은 모양 화면이 둘이면 둘 다 남는다 — 같은 종류 섹션).
 * 고른 화면 → 그 섹션에 처음 들어간 단계·key·점수
 */
export function matchSections(
	mockups: ReadonlyMap<string, LayoutSignature>,
	steps: readonly SectionStep[],
	options: AutoOptions = DEFAULT_AUTO_OPTIONS,
	layout: LayoutOptions = DEFAULT_LAYOUT_OPTIONS
): Map<string, { step: number; key: string; score: number; second: number }> {
	const picked = new Map<string, { step: number; key: string; score: number; second: number }>();
	for (const [screen, sig] of mockups) {
		const scored = steps.map((s) => ({ item: s, key: s.key, score: layoutSimilarity(sig, s.sig, layout) }));
		const p = pickUnique(scored, options.sectionMinScore, options.sectionMargin);
		if (p === null) continue;
		const first = steps.find((s) => s.key === p.item.key)?.step ?? p.item.step;
		picked.set(screen, { step: first, key: p.item.key, score: p.score, second: p.second });
	}
	const bestOf = new Map<string, number>();
	for (const v of picked.values()) bestOf.set(v.key, Math.max(bestOf.get(v.key) ?? 0, v.score));
	for (const [screen, v] of [...picked]) {
		if ((bestOf.get(v.key) ?? 0) - v.score > options.sectionMargin) picked.delete(screen);
	}
	return picked;
}
