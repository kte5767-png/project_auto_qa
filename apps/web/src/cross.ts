/**
 * 코드·AI 교차 확인 표시 (순수 함수). 판정은 코드가 하고, 로컬 AI 의견과 일치 여부만 보여 준다 (D-045, 결정 초안 D-054).
 * "교차 확인됨"은 코드 판정과 로컬 AI가 같게 본 단계에만 붙인다.
 */
import type { AiOpinion, Clause, CrossItem, CrossStatus, RunCross, Step, StepCross } from './api';

/** 단계 칩: 글자와 색(chip 클래스) */
export const CROSS_CHIP: Record<CrossStatus, { text: string; cls: string }> = {
	agree: { text: '교차 확인됨', cls: 'pass' },
	disagree: { text: '코드·AI 불일치', cls: 'fail' },
	uncertain: { text: 'AI 판단 불가', cls: 'waiting' },
	'not-checked': { text: 'AI 못 물음', cls: 'waiting' }
};

const AI_LABEL: Record<string, string> = { pass: '통과', fail: '실패', uncertain: '판단 불가' };

/** 로컬 AI 답 한 줄 (예: "실패 0.80") */
export function aiText(ai: AiOpinion | null): string {
	if (ai === null) return '못 물음';
	if (ai.verdict === null) return ai.error === null ? '답 없음' : '오류';
	const conf = ai.confidence === null ? '' : ` ${ai.confidence.toFixed(2)}`;
	return `${AI_LABEL[ai.verdict] ?? ai.verdict}${conf}`;
}

/** 조건 하나에서 코드와 AI가 어떤가: 일치·불일치·AI 의견만(코드가 정하지 못함)·판단 불가 */
export function itemRelation(item: CrossItem, minConfidence = 0.5): 'agree' | 'disagree' | 'opinion' | 'unknown' {
	const ai = item.ai;
	if (ai === null || ai.verdict === null || ai.verdict === 'uncertain') return 'unknown';
	if (item.mode === 'review') return 'opinion';
	if (ai.confidence !== null && ai.confidence < minConfidence) return 'unknown';
	if (item.code !== 'pass' && item.code !== 'fail') return 'unknown';
	return ai.verdict === item.code ? 'agree' : 'disagree';
}

/** 조건별 판정 표의 한 줄에 맞는 교차 확인 항목 (같은 조건 글자·종류) */
export function crossFor(cross: StepCross | undefined, clause: Pick<Clause, 'clause' | 'kind'>): CrossItem | null {
	if (cross === undefined) return null;
	return cross.items.find((i) => i.clause === clause.clause && i.kind === clause.kind) ?? null;
}

/** 실행 전체 한 줄 */
export function runCrossText(c: RunCross): string {
	if (!c.connected) return `로컬 AI 교차 확인을 하지 못했습니다 — ${c.error ?? '연결 안 됨'}`;
	const mode = c.onDisagree === 'review' ? '일치 시에만 확정' : '불일치는 표시만';
	const changed = c.changed.length > 0 ? ` · 확인 필요로 바뀐 단계 ${c.changed.length}` : '';
	return `${c.model} · 조건 ${c.asked}/${c.planned}개 물음 · 일치 ${c.agree} · 불일치 ${c.disagree} · 판단 불가 ${c.uncertain}${changed} (${mode})`;
}

/**
 * 단계 칩: 코드가 정하지 못한 조건에 AI 의견만 있는 단계는 "AI 판단 불가"가 아니라 "AI 의견 있음"으로 보인다
 * (판정 상태 값은 그대로 'uncertain' — DB·결과 파일 형식은 바꾸지 않음)
 */
export function stepCrossChip(cross: StepCross): { text: string; cls: string } {
	if (cross.status === 'uncertain' && (cross.counts.opinions ?? 0) > 0)
		return { text: 'AI 의견 있음', cls: 'running' };
	return CROSS_CHIP[cross.status];
}

/** 확인 필요 조건 하나에 붙은 로컬 AI 의견 (화면 요약용) */
export interface AiOpinionRow {
	key: string;
	clause: string;
	text: string;
	reason: string;
}

/** 실행 하나에서 로컬 AI가 한 일 (결과 화면 맨 위 요약, 순수 함수) */
export interface AiWork {
	/** 교차 확인을 켜고 실행했는가 (result.json의 cross가 있음) */
	enabled: boolean;
	connected: boolean;
	model: string | null;
	error: string | null;
	asked: number;
	planned: number;
	agree: number;
	disagree: number;
	uncertain: number;
	/** 코드가 정하지 못한 조건(확인 필요)에 붙은 AI 의견 (판단 불가 포함) */
	opinions: AiOpinionRow[];
	/** 확인 필요인데 AI에 묻지 않은 조건과 이유 */
	notAsked: { key: string; clause: string; reason: string }[];
	/** 불일치라 확인 필요로 바뀐 단계 */
	changed: string[];
}

export function aiWork(steps: readonly Step[], run: RunCross | null | undefined): AiWork {
	const w: AiWork = {
		enabled: run !== undefined && run !== null,
		connected: run?.connected === true,
		model: run?.model ?? null,
		error: run?.error ?? null,
		asked: run?.asked ?? 0,
		planned: run?.planned ?? 0,
		agree: 0,
		disagree: 0,
		uncertain: 0,
		opinions: [],
		notAsked: (run?.notAsked ?? []).map((n) => ({ key: n.key, clause: n.clause, reason: n.reason })),
		changed: []
	};
	for (const s of steps) {
		if (s.cross === undefined) continue;
		if (s.cross.changed) w.changed.push(s.key);
		for (const i of s.cross.items) {
			if (isReviewOpinion(i) && i.ai !== null) {
				w.opinions.push({ key: s.key, clause: i.clause, text: aiText(i.ai), reason: i.ai.reason });
				continue;
			}
			const rel = itemRelation(i);
			if (rel === 'agree') w.agree++;
			else if (rel === 'disagree') w.disagree++;
			else if (i.ai !== null) w.uncertain++;
		}
	}
	return w;
}

/** 코드가 정하지 못한 조건에 AI가 답한 것 (통과·실패·판단 불가 모두, 오류·못 물음은 빼고) */
export function isReviewOpinion(item: CrossItem): boolean {
	return item.mode === 'review' && item.ai !== null && item.ai.verdict !== null;
}
