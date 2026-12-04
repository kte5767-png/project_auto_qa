import type { DomSnapshot, SnapshotProbe } from '@auto-qa/focus';

/**
 * ① 화면 진입 정확도 (D-044 "정확도는 ① 화면 진입 ② 요소 연결 ③ 판정을 따로 잰다").
 * 자동 프로필이 들어간 화면이 정말 그 화면인지, 정답 프로필(사람이 만든 것, 채점에만 씀)의 화면 표시(detect)가
 * 들어간 뒤 화면에 보이는지로 본다. 순수 함수
 */

export const TRUTH_DETECT_PROBE = '@truth-detect';

export type EntryGrade =
	/** 들어갔고 정답 화면 표시가 보임 */
	| 'right'
	/** 들어갔지만 정답 화면 표시가 안 보임 (다른 화면) */
	| 'other'
	/** 들어갔지만 정답 프로필에 이 화면이 없어 채점 못 함 */
	| 'no-truth'
	/** 못 들어감 */
	| 'not-entered';

export interface EntryRow {
	screen: string;
	grade: EntryGrade;
}

/** 정답 화면 표시 확인용 probe (정답이 없거나 탐색 중 표시면 없음) */
export function truthDetectProbe(detect: string | undefined): SnapshotProbe[] {
	return detect === undefined || detect === '' || detect === ':not(*)'
		? []
		: [{ name: TRUTH_DETECT_PROBE, selector: detect }];
}

export function gradeEntry(snap: DomSnapshot | undefined, truthDetect: string | undefined): EntryGrade {
	if (snap === undefined) return 'not-entered';
	if (truthDetectProbe(truthDetect).length === 0) return 'no-truth';
	const seen = snap.nodes.some((n) => n.probes.includes(TRUTH_DETECT_PROBE) && n.rect.width > 0 && n.rect.height > 0);
	return seen ? 'right' : 'other';
}

export interface EntrySummary {
	/** 장 안 화면설계서 화면 (콜아웃 있는 것) */
	total: number;
	entered: number;
	right: number;
	other: number;
	noTruth: number;
}

export function summarizeEntries(rows: readonly EntryRow[]): EntrySummary {
	const count = (g: EntryGrade): number => rows.filter((r) => r.grade === g).length;
	return {
		total: rows.length,
		entered: rows.length - count('not-entered'),
		right: count('right'),
		other: count('other'),
		noTruth: count('no-truth')
	};
}

const LABEL: Record<EntryGrade, string> = {
	right: '맞는 화면',
	other: '다른 화면 (정답 화면 표시가 안 보임)',
	'no-truth': '정답 없음',
	'not-entered': '못 들어감'
};

/** 리포트 줄. 첫 줄은 generality.sh가 grep하는 요약 */
export function entryReportText(rows: readonly EntryRow[]): string[] {
	const s = summarizeEntries(rows);
	return [
		`- ① 화면 진입 (정답 프로필 화면 표시로 채점): 장 화면 ${s.total}개 중 들어감 ${s.entered}, 맞는 화면 ${s.right}, 다른 화면 ${s.other}, 정답 없음 ${s.noTruth}`,
		...rows.map((r) => `  - ${r.screen}: ${LABEL[r.grade]}`)
	];
}
