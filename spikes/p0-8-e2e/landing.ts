import type { AppScreenLink } from '@auto-qa/planner';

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
