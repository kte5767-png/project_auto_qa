import type { SheetChoice } from './api';

/**
 * 새 검수 "검수할 시트" (순수 함수).
 * 처음 고른 값: 지난번에 고른 시트 중 지금 TC 파일에 있는 것. 없으면 앱 프로필에 진입 경로가 있는 단계가 가장 많은 시트 하나
 * (특정 시트 이름에 맞춘 규칙 없이, 프로필이 준비된 시트부터)
 */
export function initialSheets(list: readonly SheetChoice[], saved: readonly string[] | undefined): string[] {
	const names = new Set(list.map((x) => x.sheet));
	const kept = (saved ?? []).filter((n) => names.has(n));
	if (kept.length > 0) return kept;
	let best: SheetChoice | null = null;
	for (const x of list) if (x.ready > 0 && (best === null || x.ready > best.ready)) best = x;
	return best === null ? [] : [best.sheet];
}

/** 체크 켜기·끄기. 순서는 TC 파일의 시트 순서를 따른다 */
export function toggleSheet(
	list: readonly SheetChoice[],
	selected: readonly string[],
	sheet: string,
	on: boolean
): string[] {
	const next = new Set(selected);
	if (on) next.add(sheet);
	else next.delete(sheet);
	return list.map((x) => x.sheet).filter((n) => next.has(n));
}

/** "자동 대상 23단계 · 화면 4.x · 진입 경로 있음 23" */
export function sheetDetail(x: SheetChoice): string {
	const chapters = x.chapters.length === 0 ? '화면 번호 없음' : `화면 ${x.chapters.map((c) => `${c}.x`).join(', ')}`;
	return `자동 대상 ${x.auto}단계 · ${chapters} · 앱 프로필에 진입 경로 있음 ${x.ready}`;
}

/** 고른 시트의 자동 대상 단계 합 */
export function selectedSteps(list: readonly SheetChoice[], selected: readonly string[]): number {
	const on = new Set(selected);
	return list.filter((x) => on.has(x.sheet)).reduce((n, x) => n + x.auto, 0);
}
