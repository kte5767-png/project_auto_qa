import type { TcCase, TcStep } from '@auto-qa/tc';

/**
 * 이번 실행에서 돌릴 TC 단계 고르기 (순수 함수).
 * - sheets가 있으면 그 시트의 자동 대상 단계 (웹 "검수할 시트", tc.ts --sheet). 이때 화면 번호(screen)는 보지 않는다
 * - 없으면 화면설계서 번호 앞부분(screen, 예: 4 = 4.x)으로 고른다 (예전 방식, generality.sh)
 * - only가 있으면 그 단계(시트!행)만
 * 자동 대상 = 자동화 라벨 auto이고 기대 결과가 비어 있지 않은 단계
 */
export interface StepFilter {
	sheets: readonly string[] | null;
	screen: string;
	only: ReadonlySet<string> | null;
}

export interface StepSelection {
	selected: [TcCase, TcStep][];
	/** TC 파일에 없는 시트 이름 (오타 등) */
	unknownSheets: string[];
	/** 사람이 읽는 범위 설명 (로그용) */
	scope: string;
}

/** "Search, Settings" → ["Search", "Settings"] (빈 값·중복 제거, 순서 유지) */
export function parseSheetList(raw: string | undefined): string[] | null {
	if (raw === undefined) return null;
	const names = [...new Set(raw.split(',').map((x) => x.trim()))].filter((x) => x !== '');
	return names.length === 0 ? null : names;
}

function inScreen(screen: string, prefix: string): boolean {
	return screen === prefix || screen.startsWith(`${prefix}.`);
}

export function selectSteps(cases: readonly TcCase[], filter: StepFilter): StepSelection {
	const known = new Set(cases.map((c) => c.sheet));
	const sheets = filter.sheets === null ? null : new Set(filter.sheets);
	const selected: [TcCase, TcStep][] = [];
	for (const c of cases) {
		if (sheets !== null ? !sheets.has(c.sheet) : !inScreen(c.specRef?.screenId ?? '', filter.screen)) continue;
		for (const s of c.steps) {
			if (s.automation !== 'auto' || (s.expected ?? '').trim() === '') continue;
			if (filter.only !== null && !filter.only.has(`${c.sheet}!${s.row}`)) continue;
			selected.push([c, s]);
		}
	}
	return {
		selected,
		unknownSheets: filter.sheets === null ? [] : filter.sheets.filter((n) => !known.has(n)),
		scope: filter.sheets === null ? `화면 ${filter.screen}.x` : `시트 ${filter.sheets.join(', ')}`
	};
}
