/**
 * 키를 누른 뒤에도 같은 화면 안인가 (목표로 다시 갈 때 홈부터 다시 들어갈지 정한다).
 *
 * 화면 표시(detect) 요소가 보이고 포커스가 이 화면 콜아웃에 있으면 같은 화면이다. 그런데 목록을 내리면 앱이
 * 화면 위쪽 영역(표시 요소)을 DOM에서 빼는 경우가 있다 (가상 목록 — 검색 결과 4.5의 카테고리 영역). 그때도
 * 포커스가 이 화면 콜아웃에 있고, 그 콜아웃 요소를 같이 쓰는 다른 화면이 떠 있지 않으면 같은 화면으로 본다.
 * 그 자리에서 목표로 못 가면 부르는 쪽이 홈부터 다시 들어간다 (판정은 바뀌지 않고 키 수만 준다). 순수 함수
 */

export interface ScreenElements {
	/** 이 화면 콜아웃에 대응된 요소 이름 */
	callouts: readonly string[];
}

export interface ElementSeen {
	hasFocus: boolean;
}

export function staysOnScreen(
	screen: string,
	screens: Readonly<Record<string, ScreenElements>>,
	seen: (element: string) => ElementSeen | undefined,
	shown: (screen: string) => boolean
): boolean {
	const me = screens[screen];
	if (me === undefined) return false;
	const focused = me.callouts.filter((e) => seen(e)?.hasFocus === true);
	if (focused.length === 0) return false;
	if (shown(screen)) return true;
	// 표시 요소가 사라졌다. 포커스한 콜아웃 요소를 같이 쓰는 다른 화면이 떠 있으면 그 화면일 수 있다
	return !Object.entries(screens).some(
		([other, def]) => other !== screen && shown(other) && def.callouts.some((e) => focused.includes(e))
	);
}
