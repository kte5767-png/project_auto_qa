import type { TcCase } from '@auto-qa/tc';
import type { AppProfile, CalloutDef } from './profile';

/**
 * 단계마다 다른 테스트 데이터와 목록의 예외 항목 (D-043 ①의 연장).
 *
 * - testData `이름@화면#콜아웃` (예: `query@4.5#3-1`)은 그 단계에서만 `이름`을 대신한다.
 *   앱 데이터를 알아야 정할 수 있는 값(항공권 결과가 나오는 검색어 등)이라 프로필에 둔다 — 판정 기준은 아님
 * - TC 단계 "(3-1) …"처럼 목록 콜아웃(3)의 하위 번호이고, 기대 결과에 "Title: {City} Flight Deals" 같은
 *   자리표시 문형이 있으면, 그 콜아웃은 "목록 3에서 그 문형의 제목을 가진 항목"이다 (TC와 이미 이은 콜아웃 3만으로 정함)
 */

/** 이 단계에 쓸 testData: `이름@화면#콜아웃` 값이 있으면 그 이름을 덮는다 */
export function stepTestData(
	testData: Readonly<Record<string, string>> | undefined,
	screen: string,
	callout: string | null
): Record<string, string> {
	const out: Record<string, string> = {};
	const at = callout === null ? null : `@${screen}#${callout}`;
	for (const [k, v] of Object.entries(testData ?? {})) if (!k.includes('@')) out[k] = v;
	if (at !== null)
		for (const [k, v] of Object.entries(testData ?? {})) if (k.endsWith(at)) out[k.slice(0, -at.length)] = v;
	return out;
}

/** 같은 데이터인가 (화면 세션을 이어 쓸지) */
export function sameData(a: Readonly<Record<string, string>>, b: Readonly<Record<string, string>>): boolean {
	const ka = Object.keys(a).sort();
	const kb = Object.keys(b).sort();
	return ka.length === kb.length && ka.every((k, i) => k === kb[i] && a[k] === b[k]);
}

export interface TitlePattern {
	/** TC에 적힌 문형 ("{City} Flight Deals") */
	text: string;
	/** 자리표시를 뺀 가장 긴 고정 글자 ("Flight Deals") — 항목을 고를 때 */
	literal: string;
	regex: RegExp;
}

const escape = (t: string): string => t.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/**
 * "Title: {City} Flight Deals" → 자리표시 문형. 제목(Title·타이틀) 줄에 {…}가 있을 때만.
 * 고정 글자가 짧으면(공백 뺀 minLiteral자 미만) 아무 항목에나 맞을 수 있어 쓰지 않는다
 */
export function titlePattern(text: string, minLiteral = 4): TitlePattern | null {
	const m = /(?:title|타이틀|제목)\s*[:：]\s*([^\n/(]*\{[^}\n]+\}[^\n/(]*)/i.exec(text);
	const raw = m?.[1]?.trim();
	if (raw === undefined || raw === '') return null;
	const parts = raw.split(/\{[^}]+\}/).map((p) => p.trim());
	const literal = [...parts].sort((a, b) => b.length - a.length)[0] ?? '';
	if (literal.replace(/\s+/g, '').length < minLiteral) return null;
	const body = raw
		.split(/(\{[^}]+\})/)
		.map((p) => (/^\{[^}]+\}$/.test(p) ? '\\S.*?' : escape(p).replace(/\s+/g, '\\s+')))
		.join('');
	return { text: raw, literal, regex: new RegExp(`^\\s*${body}\\s*$`, 'i') };
}

/** 화면 글자 중 문형에 맞는 것 */
export function matchTitle(pattern: TitlePattern, texts: readonly string[]): string | null {
	for (const t of texts) {
		const line = t.replace(/\s+/g, ' ').trim();
		if (pattern.regex.test(line)) return line;
	}
	return null;
}

/**
 * 목록의 예외 항목 콜아웃: TC 단계의 콜아웃 번호가 "N-M"이고 프로필에 없으며, 콜아웃 N이 목록(items)이고,
 * 기대 결과에 자리표시 제목 문형이 있으면 → { 화면: { "N-M": 목록 N의 항목 중 그 글자를 가진 것 } }
 */
export function exceptionCallouts(
	profile: AppProfile,
	cases: readonly TcCase[]
): Map<string, Record<string, CalloutDef>> {
	const out = new Map<string, Record<string, CalloutDef>>();
	for (const c of cases) {
		const screen = c.specRef?.screenId;
		if (screen == null) continue;
		const def = profile.screens[screen];
		if (def === undefined) continue;
		for (const s of c.steps) {
			const no = s.targetRef?.callout;
			const parent = /^(\d+)-\d+$/.exec(no ?? '')?.[1];
			if (no === undefined || parent === undefined || def.callouts[no] !== undefined) continue;
			const list = def.callouts[parent];
			if (list?.items === undefined || list.items === '') continue;
			const pattern = titlePattern(s.expected ?? '');
			if (pattern === null) continue;
			const table = out.get(screen) ?? {};
			table[no] = {
				selector: `${list.selector} ${list.items}`,
				textIncludes: pattern.literal,
				name: s.targetRef?.label ?? `${list.name ?? parent}의 "${pattern.text}" 항목`
			};
			out.set(screen, table);
		}
	}
	return out;
}
