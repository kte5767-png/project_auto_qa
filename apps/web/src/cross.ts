/**
 * 코드·AI 교차 확인 표시 (순수 함수). 판정은 코드가 하고, 로컬 AI 의견과 일치 여부만 보여 준다 (D-045, 결정 초안 D-054).
 * "교차 확인됨"은 코드 판정과 로컬 AI가 같게 본 단계에만 붙인다.
 */
import type { AiOpinion, Clause, CrossItem, CrossStatus, RunCross, StepCross } from './api';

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
