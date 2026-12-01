import type { TcCase } from '@auto-qa/tc';

/**
 * TC 글로 도착 화면 찾기.
 * "선택 시 - 최근 검색어 저장 메뉴 제공"처럼 나타남 문장이 화면 이름 대신 그 화면에 있는 것을 부를 때,
 * 그 말을 자기 단계(조작·기대 결과)에 쓰는 TC 케이스의 화면이 하나뿐이면 그 화면으로 본다.
 * 화면설계서 이름이 영문뿐이고 TC는 한글로 부르는 경우(팝업 안의 메뉴 등)를 잇는다. 판정은 그 화면이 실제로 나타났는지로 한다
 */

export interface TcWordOptions {
	/** 대상 말의 최소 글자 수 (공백 뺀). 짧은 말("목록")은 여러 화면에 흔해 쓰지 않는다 */
	minSubjectChars: number;
}

export const DEFAULT_TC_WORD_OPTIONS: TcWordOptions = { minSubjectChars: 4 };

const squash = (t: string): string => t.replace(/\s+/g, '').toLowerCase();
/** "(#4.3. … 페이지 참고)" 같은 참고 괄호. 다른 화면을 가리키므로 그 화면의 글로 치지 않는다 */
const withoutReference = (t: string): string => t.replace(/\([^()]*(?:참고|참조)[^()]*\)/g, ' ');

/** 화면별 TC 글: 그 화면 케이스 단계들의 조작·기대 결과 (참고 괄호는 뺌, 공백 없이) */
export function tcScreenTexts(cases: readonly TcCase[]): Map<string, string> {
	const out = new Map<string, string>();
	for (const c of cases) {
		const screen = c.specRef?.screenId;
		if (screen == null || screen === '') continue;
		const text = c.steps.map((s) => squash(withoutReference(`${s.action ?? ''} ${s.expected ?? ''}`))).join('\n');
		out.set(screen, `${out.get(screen) ?? ''}\n${text}`);
	}
	return out;
}

const APPEAR = /(?:제공|노출|표시|호출|나타남|열림)(?:됨|함|된다|한다|되어야\s*함)?\s*[.。]?\s*$/u;
const GENERIC = /(?:메뉴|팝업|버튼|화면|페이지|창|레이어|영역)\s*$/u;

/**
 * 나타남 문장의 대상 말: "- 최근 검색어 저장 메뉴 제공(…참고)" → "최근 검색어 저장".
 * 나타남 낱말로 끝나지 않거나 대상이 짧으면 null
 */
export function appearSubject(text: string, options: TcWordOptions = DEFAULT_TC_WORD_OPTIONS): string | null {
	const body = withoutReference(text)
		.replace(/^[\s\-•·*]+/u, '')
		.trim();
	if (!APPEAR.test(body)) return null;
	const subject = body.replace(APPEAR, '').trim().replace(GENERIC, '').trim();
	return squash(subject).length >= options.minSubjectChars ? subject : null;
}

/**
 * 대상 말을 자기 TC 글에 쓰는 화면이 (지금 화면을 빼고) 하나뿐이면 그 화면. 여럿이거나 없으면 null — 추측하지 않음.
 * 하나로 정한 화면이 known 밖이면(앱 프로필에 없어 나타났는지 볼 수 없음) null. 모르는 화면을 빼고 고르지는 않는다
 */
export function screenByTcWords(
	text: string,
	texts: ReadonlyMap<string, string>,
	current: string,
	known: (screen: string) => boolean = () => true,
	options: TcWordOptions = DEFAULT_TC_WORD_OPTIONS
): { screen: string; subject: string } | null {
	const subject = appearSubject(text, options);
	if (subject === null) return null;
	const want = squash(subject);
	const hits = [...texts].filter(([sc, t]) => sc !== current && t.includes(want)).map(([sc]) => sc);
	const [only] = hits;
	return hits.length === 1 && only !== undefined && known(only) ? { screen: only, subject } : null;
}

/** 화면에 들어왔을 때의 포커스를 TC가 말한 것 (기본 포커스) */
export interface TcEntryFocus {
	/** 콜아웃 번호 */
	no: string;
	/** 첫 번째 항목 */
	firstItem: boolean;
	/** 근거: TC 위치와 문장 */
	basis: string;
}

/**
 * 화면별 기본 포커스 (TC 기준, D-046): 화면의 TC 단계 중 "선택 시"가 아닌 포커스 조건
 * ("좌측 첫 번째 항목에 포커스되어 제공")을 가진 콜아웃이 하나뿐이면 그것. 여럿이면 정하지 않는다.
 * focusClauses: 단계마다 (조건 문장, 묶음 이름) 중 포커스 조건만 — 문장 나누기는 판정 패키지가 한다
 */
export function tcEntryFocus(
	cases: readonly TcCase[],
	focusClauses: (expected: string) => { text: string; section: string | null }[]
): Map<string, TcEntryFocus> {
	const found = new Map<string, TcEntryFocus[]>();
	for (const c of cases) {
		const screen = c.specRef?.screenId;
		if (screen == null || screen === '') continue;
		for (const s of c.steps) {
			const no = s.targetRef?.callout;
			if (no === undefined) continue;
			for (const cl of focusClauses(s.expected ?? '')) {
				if (/선택/.test(cl.section ?? '')) continue;
				const list = found.get(screen) ?? [];
				if (!list.some((f) => f.no === no))
					list.push({
						no,
						firstItem: /첫\s*번째|first/i.test(cl.text),
						basis: `TC ${c.sheet}!${s.row} "${cl.text}"`
					});
				found.set(screen, list);
			}
		}
	}
	const out = new Map<string, TcEntryFocus>();
	for (const [screen, list] of found) {
		const [only] = list;
		if (list.length === 1 && only !== undefined) out.set(screen, only);
	}
	return out;
}
