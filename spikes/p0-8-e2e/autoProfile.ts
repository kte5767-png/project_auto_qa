/**
 * 자동 프로필 (D-043 ③④ "손 매핑 없이"): 사람이 정한 씨앗(앱 주소·첫 화면까지 가는 길·공통 요소·되돌리기·테스트 데이터)만 두고,
 * 나머지 화면의 진입 경로는 화면 이동 지도에서, 콜아웃 선택자는 자동 연결에서, 화면 표시(detect)는 화면끼리 비교해서 만든다.
 * `tc.ts --auto`가 첫 화면부터 이동 지도를 따라 들어가며 채운다. 여기 함수는 순수 함수다.
 * 만든 프로필은 초안이다 (사람이 승인, D-024). 회사 앱 선택자가 들어가므로 out/ 아래 *.local.json으로만 둔다
 */
import { isAncestorNode } from '@auto-qa/focus';
import type { DomSnapshot } from '@auto-qa/focus';
import { chooseDetect } from '@auto-qa/planner';
import type { AppScreenLink, DetectChoice, GraphScreen, ScreenEdge, ScreenGraph } from '@auto-qa/planner';
import { draftCallouts } from './linkReport';
import type { AppProfile, ScreenDef } from './profile';
import type { EntryStep } from './scenario';

export interface AutoOptions {
	/** "결과가 없을 경우"처럼 결과 없는 검색으로 가는 조건 (정규식 원문) */
	noResultWords: string;
	/** "글자 수 초과 시"처럼 입력 글자 수 상한을 넘기는 조건 (정규식 원문) */
	overLimitWords: string;
	/** 입력란 설명에서 글자 수 상한을 읽는 문형 (정규식 원문, 첫 캡처 = 숫자). "최대 입력 가능 글자 수: 255자" */
	charLimitPattern: string;
	/** 글자 입력 후 확인으로 가는 이동에 넣을 testData 이름 */
	queryKey: string;
	/** 화면 표시 후보로 볼 포커스 묶음의 최소 넓이 (화면 비율) */
	panelAreaRatio: number;
}

export const DEFAULT_AUTO_OPTIONS: AutoOptions = {
	noResultWords: '없을|없는|없음|않을|않는',
	overLimitWords: '초과|넘을|넘는|넘어|넘칠',
	charLimitPattern: '최대[^\\d\\n]{0,20}?(\\d+)\\s*(?:자|글자|characters?|chars?)',
	queryKey: 'query',
	panelAreaRatio: 0.3
};

/**
 * 아직 정하지 않은 화면 표시: 아무 요소도 가리키지 않는 선택자. 탐색 중에는 이 화면을 "보이는 것"으로 치고
 * (진입 경로의 확인·OK가 자리 잡을 때까지 기다린다) 탐색이 끝나면 화면끼리 비교해 정한다
 */
export const PENDING_DETECT = ':not(*)';

/** 화면이 그대로인가: 보이는 요소의 모양·글자·위치가 모두 같다 (포커스 위치는 보지 않는다) */
export function sameView(a: DomSnapshot, b: DomSnapshot): boolean {
	const view = (s: DomSnapshot): string =>
		s.nodes
			.filter((n) => n.rect.width > 0 && n.rect.height > 0)
			.map(
				(n) =>
					`${n.tag}.${n.classes.join('.')}|${n.ownText}|${n.value ?? ''}|${Object.values(n.rect).join(',')}`
			)
			.join('\n');
	return view(a) === view(b);
}

/**
 * 씨앗: 화면설계서 밖에서 정해야 하는 것만 남긴다. 콜아웃에 대응된 공통 요소(사람이 손으로 이은 것)와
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

/** 검색어: testData에 있으면 그것, 없으면 씨앗 진입 경로에서 확인까지 보낸 글자 (그대로 쓴 값만) */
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
	at: { inputCallout: string | null; hasQuery: boolean; charLimit?: number | null },
	options: AutoOptions = DEFAULT_AUTO_OPTIONS
): EntryStep[] | string {
	const noResult = edge.condition !== null && new RegExp(options.noResultWords).test(edge.condition);
	const overLimit = !noResult && edge.condition !== null && new RegExp(options.overLimitWords).test(edge.condition);
	const typing = edge.typed || edge.action === 'submit';
	// 가족 조건으로 낸 이동(제목의 상태)은 그 조건을 만들 수 있을 때만 (모르는 조건에 평소 검색어를 넣으면 다른 화면으로 간다)
	if (edge.derived && !noResult && !overLimit) return `가족 조건 "${edge.condition ?? ''}"을 만드는 방법을 모름`;
	const limit = at.charLimit ?? null;
	if (overLimit && limit === null) {
		return '글자 수 초과 화면으로 가려면 글자 수 상한이 필요한데 화면설계서 입력란 설명에서 찾지 못함';
	}
	if (typing && at.inputCallout !== null && (noResult || overLimit || at.hasQuery)) {
		const value = noResult ? '@no-result' : overLimit ? `@over-limit:${limit ?? 0}` : `@data:${options.queryKey}`;
		return [{ focus: `${edge.from}#${at.inputCallout}` }, { type: value, submit: true }];
	}
	if (noResult) return '결과 없음 화면으로 가려면 글자를 넣을 입력란이 필요한데 앞 화면에서 찾지 못함';
	if (overLimit) return '글자 수 초과 화면으로 가려면 글자를 넣을 입력란이 필요한데 앞 화면에서 찾지 못함';
	if (edge.action === 'select') return [{ focus: `${edge.from}#${edge.callout}` }, { press: 'OK' }];
	return at.hasQuery
		? '글자 입력 후 확인으로 가는 이동인데 앞 화면에서 입력란을 찾지 못함'
		: `글자 입력 후 확인으로 가는 이동인데 넣을 검색어(testData.${options.queryKey})가 없음`;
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
	/** 씨앗 진입 (auto면 앞 화면을 읽은 뒤 edgeEntry로 만든다) */
	entry: EntryStep[];
	/**
	 * auto: 이동 지도로 만든 진입, seed: 사람이 준 진입 (첫 화면, 또는 이동 지도로 못 가는 화면),
	 * menu: TC "메뉴 -> 항목 선택"과 씨앗 메뉴 경로로 만든 진입, tab: 메뉴 화면에서 자기 콜아웃 ①로 (menuEntry.ts)
	 */
	source: 'auto' | 'seed' | 'menu' | 'tab';
	edge: ScreenEdge | null;
	note: string;
}

/**
 * 진입 계획: 씨앗 프로필의 첫 화면(from 없음)에서 이동 지도를 따라 넓이 우선으로. 이동 지도로 못 가는 프로필 화면은
 * 앞 화면이 계획에 있으면 프로필의 진입을 쓴다 (몇 개가 씨앗인지 리포트에 센다)
 */
export function planAutoEntries(graph: ScreenGraph, profile: AppProfile): AutoPlanItem[] {
	const plan: AutoPlanItem[] = [];
	const planned = new Set<string>();
	for (const [id, def] of Object.entries(profile.screens)) {
		if (def.from !== undefined) continue;
		plan.push({ screen: id, from: null, entry: def.entry, source: 'seed', edge: null, note: '첫 화면 (씨앗)' });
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

/** 계획의 head번째부터 이동 지도를 넓이 우선으로 따라 계획을 늘린다 (계획에 이미 있는 화면은 건너뜀) */
export function extendPlan(graph: ScreenGraph, plan: AutoPlanItem[], planned: Set<string>, head: number): void {
	for (let h = head; h < plan.length; h++) {
		const cur = plan[h]?.screen ?? '';
		for (const e of graph.edges) {
			if (e.from !== cur || planned.has(e.to)) continue;
			plan.push({
				screen: e.to,
				from: cur,
				entry: [],
				source: 'auto',
				edge: e,
				note: `${e.from}#${e.callout} ${e.action === 'submit' ? '글자 확인' : 'OK'} (${e.how}${e.derived ? ', 가족 조건' : ''})`
			});
			planned.add(e.to);
		}
	}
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

/** 화면 번호가 장(접두 번호) 안에 드는가: "4" → 4, 4.2, 4.2.1 */
export const inChapter = (screen: string, prefix: string): boolean =>
	screen === prefix || screen.startsWith(`${prefix}.`);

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
 * 고른 표시를 화면 정의에 넣을 값으로. 첫 화면은 씨앗 표시를 그대로 둔다(처음 화면을 알아보는 값).
 * 앞 화면과 구별되는 요소가 없으면 같은 패널의 상태 변형으로 보고 앞 화면 표시를 함께 쓴다
 * (예: 키보드가 열린 화면과 닫힌 화면 — 같은 표시여야 이미 떠 있는 패널을 이어 쓴다). 못 고르면 주어진 프로필 표시
 */
export function settleDetect(
	choice: DetectChoice | null,
	at: { current: string; from: string | null; fromDetect: string | null; given: string | null }
): { detect: string; note: string } {
	if (at.from === null) return { detect: at.current, note: '첫 화면은 씨앗 표시를 씀' };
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
