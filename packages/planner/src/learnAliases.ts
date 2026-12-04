import { buildKeyMap, nameScore, nameTokens } from './keymap';
import type { KeyMapOptions, NavScreen } from './keymap';
import { DEFAULT_KEYMAP_OPTIONS } from './keymap';

/**
 * 화면설계서에서 다른 이름 배우기 (D-036 aliases를 사람이 적지 않고). 콜아웃 키 동작 문장은 이웃 콜아웃을 다른 이름으로 부르기도 한다
 * (영문 콜아웃 "Recommended Keywords"를 이웃 ①·③의 "▼: 추천 검색어로 이동"이 한글로 부름). 이름으로 콜아웃을 못 찾은 문장은
 * 키 방향에서 가장 가까운 콜아웃을 따로 붙여 둔다(estimate). 같은 이름을 부른 문장 가운데 minEvidence개 이상이 같은 이름의
 * 콜아웃을 가리키고, 그 수가 다른 콜아웃을 가리킨 문장 수를 모두 합친 것보다 많으면 그 이름을 그 콜아웃의 다른 이름으로 본다.
 * 근거가 한 문장뿐이거나 가리키는 콜아웃이 갈리면 배우지 않는다.
 * 규칙 기반·결정적이다 (AI를 쓰지 않음)
 */

export interface LearnedAlias {
	/** 콜아웃 이름 (aliases의 키) */
	callout: string;
	/** 키 동작 문장이 부른 이름 */
	alias: string;
	/** 근거 문장 위치 (예: "4.2 ①▼") */
	from: string[];
}

const KEY_MARK: Record<string, string> = { up: '▲', down: '▼', left: '◀', right: '▶', ok: 'OK', back: 'Back' };

/** 비교용 이름 (띄어쓰기·조사 차이 없앰) */
const compact = (text: string, options: KeyMapOptions): string => nameTokens(text, options).join('');

export function learnAliases(
	screens: readonly NavScreen[],
	options: KeyMapOptions = DEFAULT_KEYMAP_OPTIONS,
	minEvidence = 2
): LearnedAlias[] {
	const seen = new Map<string, { alias: string; targets: Map<string, string[]> }>();
	for (const screen of screens) {
		const byNo = new Map(screen.callouts.map((c) => [c.no, c]));
		for (const a of buildKeyMap(screen, options)) {
			if (a.effect.kind !== 'element' || a.estimate === null) continue;
			const target = byNo.get(a.estimate.to);
			const targetName = target?.names[0];
			if (targetName === undefined) continue;
			const key = compact(a.effect.name, options);
			if (key === '') continue;
			const entry = seen.get(key) ?? { alias: a.effect.name, targets: new Map<string, string[]>() };
			const from = entry.targets.get(targetName) ?? [];
			from.push(`${screen.screenId ?? '?'} ${a.from}${KEY_MARK[a.key] ?? a.key}`);
			entry.targets.set(targetName, from);
			seen.set(key, entry);
		}
	}
	const namesOn = (ids: ReadonlySet<string>): string[] =>
		screens.filter((s) => ids.has(s.screenId ?? '?')).flatMap((s) => s.callouts.flatMap((c) => c.names));
	const out: LearnedAlias[] = [];
	for (const e of seen.values()) {
		const ranked = [...e.targets].sort((a, b) => b[1].length - a[1].length);
		const [top, ...rest] = ranked;
		if (top === undefined) continue;
		const [callout, from] = top;
		const against = rest.reduce((n, [, f]) => n + f.length, 0);
		if (from.length < minEvidence || from.length <= against) continue;
		// 근거 문장이 나온 화면에 이미 이 이름과 맞는 콜아웃이 있으면 배우지 않는다 (이름 대응이 애매해서 못 정한 경우는 건드리지 않음).
		// 이동 지도처럼 같은 화면 콜아웃만 본다 — 다른 화면의 비슷한 이름("추천 키워드")은 이 화면 문장이 부른 대상이 아니다
		const ids = new Set(from.map((f) => f.slice(0, f.lastIndexOf(' '))));
		if (namesOn(ids).some((n) => nameScore(e.alias, n, options) >= options.minNameScore)) continue;
		out.push({ callout, alias: e.alias, from });
	}
	return out;
}

/** 배운 이름을 aliases 모양으로 (이미 있는 대응에 더함) */
export function withLearnedAliases(
	aliases: Readonly<Record<string, string[]>>,
	learned: readonly LearnedAlias[]
): Record<string, string[]> {
	const out: Record<string, string[]> = Object.fromEntries(Object.entries(aliases).map(([k, v]) => [k, [...v]]));
	for (const l of learned) {
		const list = out[l.callout] ?? [];
		if (!list.includes(l.alias)) list.push(l.alias);
		out[l.callout] = list;
	}
	return out;
}
