import { STATUS_LABEL } from './api';
import type { RunSummary, StepChange, StepStatus, TruthScore } from './api';

/**
 * 이력 화면의 순수 조각: 직전 실행 대비 바뀐 단계 묶기, 막힌 곳 층 정리, 정확도 글.
 * 판정 값을 좋다·나쁘다로 매기지 않는다 (엔진이 바뀐 것인지 앱이 바뀐 것인지는 사람이 본다).
 */

export type ChangeKind = 'first' | 'same' | 'changed';

export function changeKind(c: StepChange): ChangeKind {
	if (c.before === null) return 'first';
	return c.before === c.after ? 'same' : 'changed';
}

export interface Transition {
	from: StepStatus;
	to: StepStatus;
	count: number;
}

export interface ChangeSummary {
	first: number;
	same: number;
	changed: number;
	/** 바뀐 판정의 짝 (많은 것부터, 같으면 판정 순서) */
	transitions: Transition[];
}

const ORDER: StepStatus[] = ['pass', 'fail', 'needs-review', 'not-run'];

export function summarizeChanges(changes: readonly StepChange[]): ChangeSummary {
	const out: ChangeSummary = { first: 0, same: 0, changed: 0, transitions: [] };
	const pairs = new Map<string, Transition>();
	for (const c of changes) {
		const kind = changeKind(c);
		out[kind]++;
		if (kind !== 'changed' || c.before === null) continue;
		const id = `${c.before}>${c.after}`;
		const t = pairs.get(id) ?? { from: c.before, to: c.after, count: 0 };
		t.count++;
		pairs.set(id, t);
	}
	out.transitions = [...pairs.values()].sort(
		(a, b) =>
			b.count - a.count ||
			ORDER.indexOf(a.from) - ORDER.indexOf(b.from) ||
			ORDER.indexOf(a.to) - ORDER.indexOf(b.to)
	);
	return out;
}

export function transitionText(t: Transition): string {
	return `${STATUS_LABEL[t.from]} → ${STATUS_LABEL[t.to]} ${t.count}`;
}

/** 막힌 곳 층 (Pass·Fail 말고, 많은 것부터) */
export function blockedLayers(layers: Readonly<Record<string, number>>): [string, number][] {
	return Object.entries(layers)
		.filter(([l]) => l !== 'Pass' && l !== 'Fail')
		.sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]));
}

/** 원본 QA와 같은 판정 글 (사람이 P/F를 적은 단계 기준) */
export function agreeText(score: TruthScore | null): string | null {
	if (score === null || score.labelled === 0) return null;
	const pct = Math.round((score.agree / score.labelled) * 100);
	return `원본 QA와 같은 판정 ${score.agree}/${score.labelled} (${pct}%) · 틀린 Pass ${score.falsePass.length}`;
}

/** 통과율 (계획한 단계 기준). 단계가 없으면 null */
export function passRate(r: RunSummary): number | null {
	return r.planned === 0 ? null : r.counts.pass / r.planned;
}

/** 실행 목록에서 같은 시트 묶음끼리 통과율 추이 (오래된 것부터, 끝난 실행만) */
export function passTrend(runs: readonly RunSummary[], sheets: string): { id: string; rate: number }[] {
	return runs
		.filter((r) => r.status === 'done' && r.sheets.join(', ') === sheets)
		.map((r) => ({ id: r.id, rate: passRate(r) }))
		.filter((x): x is { id: string; rate: number } => x.rate !== null)
		.reverse();
}
