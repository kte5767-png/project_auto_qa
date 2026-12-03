import type { AppScreenLink } from '@auto-qa/planner';
import type { EntryStep } from './scenario';

/**
 * 메뉴로 들어간 화면 알아보기 (씨앗 없는 자동 프로필, 결정 초안 D-056).
 *
 * 씨앗이 있을 때는 사람이 "메뉴로 들어가면 이 화면"을 정했다. 씨앗 없이 장의 가장 앞 번호 화면으로 두면, 그 화면이
 * "기본 화면에서 무엇을 눌러 들어가는 상태"(예: 입력란을 눌러 키보드가 뜬 상태)일 때 실제로 뜬 기본 화면과 어긋나고,
 * 그 화면에서 나가는 이동 지도 선이 없어 장 전체를 못 들어간다. 그래서 들어간 뒤 스냅숏에 장 화면마다 콜아웃을 이어 보고
 * 확실히 이어지는 비율이 지금 화면보다 뚜렷이 높은 화면이 있으면 그 화면으로 본다. 순수 함수
 */

export interface LandingOptions {
	/** 바꾸려면 다른 화면의 연결 비율이 지금 화면보다 이만큼 높아야 한다 */
	margin: number;
	/** 바꿀 화면의 연결 비율 하한 */
	minRatio: number;
}

export const DEFAULT_LANDING_OPTIONS: LandingOptions = { margin: 0.25, minRatio: 0.5 };

/** 콜아웃 중 확실히(애매하지 않게) 앱 요소에 이어진 비율 */
export function linkedRatio(link: AppScreenLink): number {
	if (link.callouts.length === 0) return 0;
	return (
		link.callouts.filter((c) => c.best !== null && c.selector !== null && !c.ambiguous).length /
		link.callouts.length
	);
}

/**
 * 지금 화면(current) 대신 볼 화면. ratios = 화면 → 연결 비율 (current 포함). 1위가 둘이면 애매해서 바꾸지 않음. 없으면 null
 */
export function landingScreen(
	current: string,
	ratios: ReadonlyMap<string, number>,
	options: LandingOptions = DEFAULT_LANDING_OPTIONS
): string | null {
	const mine = ratios.get(current) ?? 0;
	const others = [...ratios].filter(([id]) => id !== current).sort((a, b) => b[1] - a[1]);
	const [first, second] = others;
	if (first === undefined) return null;
	if (second !== undefined && second[1] === first[1]) return null;
	return first[1] >= options.minRatio && first[1] - mine >= options.margin ? first[0] : null;
}

/** 리포트 한 줄: 화면 번호와 비율만 (화면설계서 글자 없음) */
export function ratioText(ratios: ReadonlyMap<string, number>): string {
	return [...ratios]
		.sort((a, b) => b[1] - a[1])
		.map(([id, r]) => `${id} ${Math.round(r * 100)}%`)
		.join(', ');
}

/** 이동 지도로 from에서 갈 수 있는 화면 수 (keep에 드는 화면만, from 빼고) */
export function reachCount(
	edges: readonly { from: string; to: string }[],
	from: string,
	keep: (id: string) => boolean
): number {
	const seen = new Set([from]);
	const queue = [from];
	for (let h = 0; h < queue.length; h++) {
		const cur = queue[h] as string;
		for (const e of edges) {
			if (e.from !== cur || seen.has(e.to) || !keep(e.to)) continue;
			seen.add(e.to);
			queue.push(e.to);
		}
	}
	return seen.size - 1;
}

/**
 * 막다른 메뉴 화면 대신 볼 화면: 지금 화면에서 이동 지도로 갈 곳이 없고 탭 진입도 없으면(장의 다른 화면에 하나도 못 감),
 * 콜아웃 연결 비율이 하한 이상인 화면 중 이동 지도로 가장 많은 장 화면에 닿는 화면 (메뉴로 들어가면 뜨는 기본 화면은
 * 장 안 다른 화면으로 가는 출발점이다). 닿는 수가 같으면 비율이 높은 쪽, 그래도 같으면 애매해서 null
 */
export function deadEndLanding(
	current: string,
	ratios: ReadonlyMap<string, number>,
	reach: ReadonlyMap<string, number>,
	options: LandingOptions = DEFAULT_LANDING_OPTIONS
): string | null {
	if ((reach.get(current) ?? 0) > 0) return null;
	const ranked = [...ratios]
		.filter(([id, r]) => id !== current && r >= options.minRatio && (reach.get(id) ?? 0) > 0)
		.map(([id, r]) => ({ id, r, n: reach.get(id) ?? 0 }))
		.sort((a, b) => b.n - a.n || b.r - a.r);
	const [first, second] = ranked;
	if (first === undefined) return null;
	if (second !== undefined && second.n === first.n && second.r === first.r) return null;
	return first.id;
}

/** 진입이 사람이 준 시험 데이터(`@data:이름`)를 넣는가 */
const usesData = (entry: readonly EntryStep[]): boolean =>
	entry.some((st) => 'type' in st && st.type.startsWith('@data:'));

/**
 * 같은 앞 화면에서 같은 화면으로 오는 진입이 여럿일 때: 지금 진입이 시험 데이터를 넣지 않고 다른 진입 중 넣는 것이 하나뿐이면 그것.
 * 결과 화면의 내용(목록 개수·필터)은 사람이 고른 시험 데이터를 전제로 TC가 쓰였다. 아니면 지금 진입 그대로 (문장 = 못 만든 이유)
 */
export function preferDataEntry(
	current: EntryStep[] | string,
	others: readonly (EntryStep[] | string)[]
): EntryStep[] | string {
	if (typeof current !== 'string' && usesData(current)) return current;
	const withData = others.filter((o): o is EntryStep[] => typeof o !== 'string' && usesData(o));
	const [only] = withData;
	return withData.length === 1 && only !== undefined ? only : current;
}
