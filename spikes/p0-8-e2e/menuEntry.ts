import type { DomSnapshot } from '@auto-qa/focus';
import { nodeTexts } from '@auto-qa/focus';
import type { NavScreen } from '@auto-qa/planner';
import { selectorFor } from '@auto-qa/planner';
import type { TcCase } from '@auto-qa/tc';
import type { AppProfile } from './profile';
import type { ElementDef, EntryStep } from './scenario';

/**
 * 메뉴로 들어가는 장 (D-043 ③④의 연장, 손 연결 없음).
 *
 * 화면설계서 이동 지도에 들어오는 선이 없는 장(설정 등)은 TC가 진입을 적는다: "GNB -> Settings 버튼 선택 시".
 * - 메뉴 이름("GNB")은 씨앗 프로필의 공통 요소 이름과 맞추고, 씨앗 첫 화면의 진입 경로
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

/** TC 단계의 조작·사전 조건에서 "메뉴 -> 항목 선택" (장 안의 화면만, 화면마다 처음 것) */
export function tcMenuTargets(cases: readonly TcCase[], inChapter: (screen: string) => boolean): TcMenuTarget[] {
	const out: TcMenuTarget[] = [];
	for (const c of cases) {
		const screen = c.specRef?.screenId;
		if (screen == null || !inChapter(screen) || out.some((t) => t.screen === screen)) continue;
		for (const s of c.steps) {
			const text = [s.precondition ?? '', s.action ?? ''].find((t) => MENU_STEP.test(t));
			const m = text === undefined ? null : MENU_STEP.exec(text);
			if (m === null || m[1] === undefined || m[2] === undefined) continue;
			out.push({
				screen,
				menu: m[1].trim(),
				item: m[2].trim(),
				basis: `TC ${c.sheet}!${s.row} "${(text ?? '').trim()}"`
			});
			break;
		}
	}
	return out;
}

const same = (a: string, b: string): boolean => a.trim().toLowerCase() === b.trim().toLowerCase();

/**
 * 씨앗 첫 화면의 진입에서 메뉴 항목만 바꾼 진입. 씨앗 진입이 "… 메뉴까지 누르기 → 메뉴 항목까지 누르기 → OK" 꼴이고
 * 메뉴 이름이 씨앗 공통 요소(이름·names)와 맞을 때만. 새 요소 "메뉴: 항목"(메뉴 선택자 + 항목 글자)을 함께 돌려준다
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
