/** 화면 밝기 (밝게·어둡게). 고른 값은 이 브라우저에 남기고, 고른 적 없으면 OS 설정을 따른다 */
export type Theme = 'light' | 'dark';

export const THEME_KEY = 'focusproof-theme';

/** 저장된 값이 있으면 그것, 없거나 이상하면 OS 설정 */
export function resolveTheme(saved: string | null, prefersDark: boolean): Theme {
	if (saved === 'light' || saved === 'dark') return saved;
	return prefersDark ? 'dark' : 'light';
}

export function nextTheme(t: Theme): Theme {
	return t === 'dark' ? 'light' : 'dark';
}

/** 지금 페이지에 적용된 밝기를 읽고(index.html이 먼저 정함), 바꿀 때 저장한다 */
export function currentTheme(): Theme {
	return document.documentElement.dataset['theme'] === 'dark' ? 'dark' : 'light';
}

export function applyTheme(t: Theme): void {
	document.documentElement.dataset['theme'] = t;
	try {
		localStorage.setItem(THEME_KEY, t);
	} catch {
		// 저장이 막혀 있어도 이번 화면에는 적용된다
	}
}
