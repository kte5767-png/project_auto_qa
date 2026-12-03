/**
 * 새 검수 "검수할 시트": TC 엑셀의 시트마다 자동 대상 단계 수와, 앱 프로필에 진입 경로가 있는 단계 수 (순수 함수).
 * 파일 읽기는 api.ts가 한다 (경로 확인 뒤).
 */
import type { TcCase } from '@auto-qa/tc';

export interface SheetChoice {
	sheet: string;
	/** 자동 대상 단계 (자동화 라벨 auto + 기대 결과 있음) — tc.ts --sheet가 고르는 단계와 같다 */
	auto: number;
	/** 그중 앱 프로필에 화면 진입 경로가 있는 단계 (없으면 실행해도 '진입 경로 없음'으로 미실행) */
	ready: number;
	/** 단계가 가리키는 화면설계서 장 번호 (예: ["4"]) */
	chapters: string[];
}

function chapterOf(screen: string): string {
	return screen.split('.')[0] ?? screen;
}

function byNumber(a: string, b: string): number {
	const na = Number(a);
	const nb = Number(b);
	return Number.isFinite(na) && Number.isFinite(nb) ? na - nb : a.localeCompare(b);
}

/** TC 시트 순서대로. 자동 대상 단계가 없는 시트(표지·요약 등)는 뺀다 */
export function sheetChoices(cases: readonly TcCase[], profileScreens: ReadonlySet<string>): SheetChoice[] {
	const out = new Map<string, { auto: number; ready: number; chapters: Set<string> }>();
	for (const c of cases) {
		const screen = c.specRef?.screenId ?? '';
		for (const s of c.steps) {
			if (s.automation !== 'auto' || (s.expected ?? '').trim() === '') continue;
			const row = out.get(c.sheet) ?? { auto: 0, ready: 0, chapters: new Set<string>() };
			row.auto++;
			if (screen !== '' && profileScreens.has(screen)) row.ready++;
			if (screen !== '') row.chapters.add(chapterOf(screen));
			out.set(c.sheet, row);
		}
	}
	return [...out].map(([sheet, r]) => ({
		sheet,
		auto: r.auto,
		ready: r.ready,
		chapters: [...r.chapters].sort(byNumber)
	}));
}

/** 앱 프로필 JSON에서 진입 경로가 있는 화면 번호 (형식이 다르면 빈 집합) */
export function profileScreenIds(raw: unknown): Set<string> {
	if (typeof raw !== 'object' || raw === null) return new Set();
	const screens = (raw as { screens?: unknown }).screens;
	if (typeof screens !== 'object' || screens === null) return new Set();
	return new Set(Object.keys(screens));
}

/**
 * 웹에서 받은 시트 이름 → tc.ts 인자. 이름은 TC 파일에 있는 것만 받는다 (명령줄에 그대로 넘기므로).
 * 비었거나 없으면 [] (예전처럼 화면 4.x)
 */
export function sheetArgs(sheets: readonly string[] | undefined, known: ReadonlySet<string>): string[] {
	if (sheets === undefined || sheets.length === 0) return [];
	for (const name of sheets) {
		if (!known.has(name)) throw new Error(`TC 파일에 없는 시트입니다: ${name}`);
		// 쉼표는 시트 구분자, 따옴표·%·!·^는 Windows 셸(cmd)이 따로 읽는 글자
		if (/[,"%!^\r\n]/.test(name)) throw new Error(`이 시트 이름은 아직 고를 수 없습니다: ${name}`);
	}
	return ['--sheet', [...new Set(sheets)].join(',')];
}
