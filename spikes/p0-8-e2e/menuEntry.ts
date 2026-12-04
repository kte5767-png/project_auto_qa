import type { DomSnapshot } from '@auto-qa/focus';
import { nodeTexts } from '@auto-qa/focus';
import type { NavScreen } from '@auto-qa/planner';
import { matchSelector, selectorFor, splitTitle } from '@auto-qa/planner';
import type { TcCase } from '@auto-qa/tc';
import type { AppProfile } from './profile';
import type { ElementDef, EntryStep } from './scenario';

/**
 * 메뉴로 들어가는 장 (D-043 ③④의 연장, 손 연결 없음).
 *
 * 화면설계서 이동 지도에 들어오는 선이 없는 장(설정 등)은 TC가 진입을 적는다: "GNB -> Settings 버튼 선택 시".
 * - 메뉴 이름("GNB")은 시드 프로필의 공통 요소 이름과 맞추고, 시드 첫 화면의 진입 경로
 *   ("메뉴까지 → 메뉴 항목까지 → OK")에서 메뉴 항목만 TC가 말한 글자의 항목으로 바꾼다 (menuEntry)
 * - 그 장에서 들어오는 선이 없는 다른 화면(탭·섹션 화면)은 메뉴 화면에서 자기 콜아웃 ①로 포커스를 옮겨 들어간다.
 *   콜아웃 ①은 메뉴 화면 스냅숏에서 이름과 글자가 같은 포커스 가능 요소 하나로 정한다 (tabTarget)
 */

export interface TcMenuTarget {
	/** TC 케이스의 화면 */
	screen: string;
	/** 메뉴 이름 ("GNB") */
	menu: string;
	/** 메뉴 항목 글자 ("Settings") */
	item: string;
	/** 근거: TC 위치와 문장 */
	basis: string;
}

const MENU_STEP = /^\s*([^\s>→-][^>→]*?)\s*(?:->|→|>)\s*(.+?)\s*(?:버튼|메뉴|탭)?\s*(?:을|를)?\s*(?:선택|진입|클릭)/;

/**
 * TC 단계의 조작·사전 조건 줄에서 "메뉴 -> 항목 선택" (장 안의 화면만, 화면마다 만들 수 있는 첫 것).
 * usable(메뉴, 항목): 그 메뉴로 진입을 만들 수 있는가 ("로그인 상태에서 … 진입 -> 우측 상단 … 버튼"처럼 메뉴가 아닌 줄은 건너뜀)
 */
export function tcMenuTargets(
	cases: readonly TcCase[],
	inChapter: (screen: string) => boolean,
	usable: (menu: string, item: string) => boolean = () => true
): TcMenuTarget[] {
	const out: TcMenuTarget[] = [];
	for (const c of cases) {
		const screen = c.specRef?.screenId;
		if (screen == null || !inChapter(screen) || out.some((t) => t.screen === screen)) continue;
		const lines = c.steps.flatMap((s) =>
			[s.precondition ?? '', s.action ?? '']
				.flatMap((t) => t.split(/\r?\n/))
				.map((line) => ({ row: s.row, line }))
		);
		for (const { row, line } of lines) {
			const m = MENU_STEP.exec(line);
			if (m === null || m[1] === undefined || m[2] === undefined) continue;
			const menu = m[1].trim();
			const item = m[2].trim().replace(/^[“"']|[”"']$/g, '');
			if (!usable(menu, item)) continue;
			out.push({ screen, menu, item, basis: `TC ${c.sheet}!${row} "${line.trim()}"` });
			break;
		}
	}
	return out;
}

/** 시드 첫 화면 진입이 쓰는 메뉴 요소 이름 ("… 메뉴까지 → 메뉴 항목까지 → OK"의 메뉴). 그 꼴이 아니면 null */
export function seedMenu(seed: AppProfile): string | null {
	const first = Object.values(seed.screens).find((d) => d.from === undefined);
	const steps = first?.entry ?? [];
	for (let i = 0; i + 2 < steps.length; i++) {
		const a = steps[i];
		const b = steps[i + 1];
		const ok = steps[i + 2];
		if (a === undefined || b === undefined || ok === undefined) continue;
		if (!('press' in a) || a.until === undefined || !('press' in b) || b.until === undefined) continue;
		if ('press' in ok && ok.press === 'OK' && seed.elements?.[a.until] !== undefined) return a.until;
	}
	return null;
}

/**
 * TC에 메뉴 문장이 없는 장: 시트 이름이 메뉴 항목 이름인 앱이 많다 ("My Luggage" 시트 = GNB "My Luggage").
 * 시트마다 그 장에서 가장 앞 번호 화면을 "시드 메뉴 -> 시트 이름"으로 들어가 본다 (앱에 그 항목이 없으면 진입이 실패할 뿐).
 * specScreens가 주어지면 화면설계서에 있는 화면 중에서 고른다 (메뉴는 장의 첫 화면 — TC가 그 화면을 직접 다루지 않아도).
 * titles가 주어지고 장의 첫 화면 제목이 "바탕 - 상태"(로그아웃 시·없을 경우 같은 조건이 붙은 상태)인데 같은 바탕만 있는 제목의
 * 화면이 장 안에 있으면 그 화면으로 간다 — 메뉴로 들어가면 조건 없는 기본 상태가 뜬다 (이동 지도의 가족 규칙과 같은 생각)
 */
export function sheetMenuTargets(
	cases: readonly TcCase[],
	inChapter: (screen: string) => boolean,
	menu: string,
	specScreens: readonly string[] | null = null,
	titles: ReadonlyMap<string, string | null> = new Map()
): TcMenuTarget[] {
	const first = new Map<string, string>();
	const order = (a: string, b: string): number => a.localeCompare(b, undefined, { numeric: true });
	const inSpec = specScreens === null ? null : specScreens.filter(inChapter).sort(order);
	const head = inSpec === null ? null : (inSpec[0] ?? null);
	const squash = (t: string): string => t.replace(/\s+/g, '').toLowerCase();
	const headTitle = head === null ? null : (titles.get(head) ?? null);
	const headParts = headTitle === null ? null : splitTitle(headTitle);
	const bare =
		headParts === null || headParts.state === null || inSpec === null
			? null
			: (inSpec.find((id) => {
					const t = titles.get(id) ?? null;
					if (t === null) return false;
					const p = splitTitle(t);
					return p.state === null && squash(p.base) === squash(headParts.base);
				}) ?? null);
	for (const c of cases) {
		const screen = c.specRef?.screenId;
		if (screen == null || !inChapter(screen)) continue;
		const pick = inSpec === null ? screen : (bare ?? head);
		if (pick === null) continue;
		const cur = first.get(c.sheet);
		if (cur === undefined || order(pick, cur) < 0) first.set(c.sheet, pick);
	}
	return [...first].map(([sheet, screen]) => ({
		screen,
		menu,
		item: sheet,
		basis: `TC 시트 이름 "${sheet}"을 ${menu} 항목으로`
	}));
}

const same = (a: string, b: string): boolean => a.trim().toLowerCase() === b.trim().toLowerCase();

/**
 * 시드 첫 화면의 진입에서 메뉴 항목만 바꾼 진입. 시드 진입이 "… 메뉴까지 누르기 → 메뉴 항목까지 누르기 → OK" 꼴이고
 * 메뉴 이름이 시드 공통 요소(이름·names)와 맞을 때만. 새 요소 "메뉴: 항목"(메뉴 선택자 + 항목 글자)을 함께 돌려준다
 */
export function menuEntry(
	seed: AppProfile,
	menu: string,
	item: string
): { entry: EntryStep[]; element: [string, ElementDef] } | null {
	const menuName = Object.entries(seed.elements ?? {}).find(
		([name, e]) => same(name, menu) || (e.names ?? []).some((n) => same(n, menu))
	)?.[0];
	const menuDef = menuName === undefined ? undefined : seed.elements?.[menuName];
	if (menuName === undefined || menuDef === undefined) return null;
	const first = Object.values(seed.screens).find((d) => d.from === undefined);
	if (first === undefined) return null;
	const steps = first.entry;
	const toMenu = steps.findIndex((st) => 'press' in st && st.until === menuName);
	const toItem = toMenu < 0 ? -1 : toMenu + 1;
	const pick = steps[toItem];
	const ok = steps[toItem + 1];
	if (pick === undefined || !('press' in pick) || pick.until === undefined) return null;
	if (ok === undefined || !('press' in ok) || ok.press !== 'OK') return null;
	const name = `${menuName}: ${item}`;
	return {
		entry: [...steps.slice(0, toItem), { ...pick, until: name }, ok],
		element: [name, { selector: menuDef.selector, textIncludes: item }]
	};
}

/**
 * 탭·섹션 화면으로 들어갈 콜아웃: 그 화면 콜아웃을 번호 순으로 보며, 메뉴 화면 스냅숏에서 글자(보이는 글자 또는 aria 이름 중 하나)가
 * 그 이름과 같은 포커스 가능 요소가 하나뿐인 첫 콜아웃. 그 요소만 가리키는 안정적인 선택자가 있으면 그것,
 * 없으면(번호 붙은 id 등) 같은 묶음 형제 탭 전체의 안정적인 선택자 + 글자. 못 정하면 null (고르지 않음)
 */
export function tabTarget(nav: NavScreen, snapshot: DomSnapshot): { no: string; def: ElementDef } | null {
	const clean = (t: string): string => t.replace(/\s+/g, ' ').trim().toLowerCase();
	const order = [...nav.callouts].sort((a, b) => a.no.localeCompare(b.no, undefined, { numeric: true }));
	for (const c of order) {
		const names = c.names.map(clean).filter((n) => n !== '');
		if (names.length === 0) continue;
		const matchOf = (i: number): string | undefined => {
			const texts = nodeTexts(snapshot, i, 5).filter((t) => names.includes(clean(t)));
			const label = snapshot.nodes[i]?.label ?? null;
			// 보이는 글자(textContent에 있는 것)를 aria 이름보다 먼저
			return texts.find((t) => t !== label) ?? texts[0];
		};
		const hits = snapshot.nodes.filter((n) => n.focusable && matchOf(n.i) !== undefined);
		const [only] = hits;
		if (hits.length !== 1 || only === undefined) continue;
		const own = selectorFor(snapshot, [only.i]);
		if (own !== null && own.unique && own.stable) return { no: c.no, def: { selector: own.selector } };
		const siblings = snapshot.nodes.filter((n) => n.focusable && n.parent === only.parent).map((n) => n.i);
		const group = siblings.length < 2 ? null : selectorFor(snapshot, siblings);
		if (group === null || !group.unique || !group.stable) continue;
		return {
			no: c.no,
			def: { selector: group.selector, textIncludes: (matchOf(only.i) ?? '').replace(/\s+/g, ' ').trim() }
		};
	}
	return null;
}

/**
 * 메뉴 항목 글자가 화면에 없을 때(로그인하면 계정 항목이 사용자 이름으로 바뀌는 등): 메뉴 선택자에 맞는 요소 중 글자에 항목 이름이
 * 든 것이 있으면 null (글자로 찾으면 됨). 없으면 spotlight id(없으면 id)의 낱말에 항목 이름 낱말(minWord자 이상)이 든 요소가
 * 하나뿐일 때 그 요소만 가리키는 선택자. 못 정하면 null
 */
export function menuItemById(
	snapshot: DomSnapshot,
	menuSelector: string,
	item: string,
	minWord = 3
): ElementDef | null {
	const hits = matchSelector(snapshot, menuSelector);
	if (hits === null || hits.length === 0) return null;
	const want = item.replace(/\s+/g, ' ').trim().toLowerCase();
	const byText = hits.some((i) => nodeTexts(snapshot, i, 3).some((t) => t.toLowerCase().includes(want)));
	if (byText) return null;
	const words = want.split(/[^a-z0-9가-힣]+/).filter((w) => w.length >= minWord);
	if (words.length === 0) return null;
	const found = hits.filter((i) => {
		const n = snapshot.nodes[i];
		const id = (n?.spotlightId ?? n?.id ?? '').toLowerCase();
		const tokens = id.split(/[^a-z0-9가-힣]+/).filter((t) => t !== '');
		return words.some((w) => tokens.includes(w));
	});
	const [only] = found;
	if (found.length !== 1 || only === undefined) return null;
	const n = snapshot.nodes[only];
	if (n?.spotlightId != null) {
		const id = n.spotlightId.replace(/\\/g, '\\\\').replace(/"/g, '\\"');
		return { selector: `[data-spotlight-id="${id}"]` };
	}
	return n?.id == null ? null : { selector: `#${n.id}` };
}
