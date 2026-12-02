/**
 * 코드·AI 교차 판정 (D-045, 결정 초안 D-054). 코드가 판정한 조건을 로컬 AI에도 따로 물어 비교하고,
 * 코드가 정하지 못한 조건에는 AI 의견만 붙인다 (AI 혼자 Pass를 확정하지 않음, 2026-11-27 결정).
 *
 * - 일치: 코드 Pass/Fail과 AI가 같다 → "교차 확인됨"
 * - 불일치: 코드 Pass인데 AI Fail, 또는 코드 Fail인데 AI Pass
 *     · onDisagree 'mark'  : 판정은 코드대로 두고 불일치만 표시 (TC 결과 그대로)
 *     · onDisagree 'review': "일치 시에만 확정" — 단계를 확인 필요로 내리고 두 의견을 설명에 적는다
 * - AI 판단 불가·오류·시간 부족으로 묻지 못함: 판정은 코드대로, 표시만
 * 수치(신뢰도 기준 등)는 CrossOptions로 뺀다.
 */
import type { Verdict } from './verdict';

export type AiVerdictValue = 'pass' | 'fail' | 'uncertain';

export interface AiOpinion {
	verdict: AiVerdictValue | null;
	confidence: number | null;
	reason: string;
	/** 연결 실패·형식 오류 (있으면 verdict는 null) */
	error: string | null;
	ms: number;
}

/** 교차 확인한 조건 하나 */
export interface CrossItem {
	clause: string;
	kind: string;
	/** shadow: 코드가 판정한 조건 (비교) · review: 코드가 정하지 못한 조건 (AI 의견만) */
	mode: 'shadow' | 'review';
	code: Verdict | null;
	/** 묻지 못했으면 null (시간 부족 등) */
	ai: AiOpinion | null;
}

export type CrossStatus = 'agree' | 'disagree' | 'uncertain' | 'not-checked';

export interface CrossCounts {
	agree: number;
	disagree: number;
	/** AI 판단 불가·오류·신뢰도 미달 */
	uncertain: number;
	/** 묻지 못함 (시간 부족) */
	skipped: number;
	/** 코드가 정하지 못한 조건에 붙인 AI 의견 수 */
	opinions: number;
}

export interface StepCross {
	status: CrossStatus;
	model: string;
	counts: CrossCounts;
	items: CrossItem[];
	/** 이 교차 확인으로 단계 판정이 바뀌었는가 (onDisagree 'review'일 때만) */
	changed: boolean;
	/** 교차 확인 전 코드 판정 (두 방식을 같은 AI 답으로 다시 비교할 때 쓴다) */
	codeStatus: Verdict | 'not-run';
}

export interface CrossOptions {
	/** 불일치 처리: mark = 표시만, review = 확인 필요로 */
	onDisagree: 'mark' | 'review';
	/** 이 신뢰도 미만의 AI 답은 판단 불가로 본다 */
	minConfidence: number;
}

export const DEFAULT_CROSS_OPTIONS: CrossOptions = { onDisagree: 'mark', minConfidence: 0.5 };

const LABEL: Record<string, string> = {
	pass: '통과',
	fail: '실패',
	uncertain: '판단 불가',
	'needs-review': '확인 필요'
};

/** AI 답 하나를 코드 판정과 비교 (shadow만 의미 있음) */
export function compareItem(item: CrossItem, options: CrossOptions = DEFAULT_CROSS_OPTIONS): keyof CrossCounts {
	if (item.ai === null) return 'skipped';
	if (item.mode === 'review') return item.ai.verdict === null ? 'uncertain' : 'opinions';
	const ai = item.ai.verdict;
	if (ai === null || ai === 'uncertain') return 'uncertain';
	if (item.ai.confidence !== null && item.ai.confidence < options.minConfidence) return 'uncertain';
	if (item.code !== 'pass' && item.code !== 'fail') return 'uncertain';
	return ai === item.code ? 'agree' : 'disagree';
}

export function countCross(items: readonly CrossItem[], options: CrossOptions = DEFAULT_CROSS_OPTIONS): CrossCounts {
	const c: CrossCounts = { agree: 0, disagree: 0, uncertain: 0, skipped: 0, opinions: 0 };
	for (const i of items) c[compareItem(i, options)]++;
	return c;
}

export function crossStatus(c: CrossCounts): CrossStatus {
	if (c.disagree > 0) return 'disagree';
	if (c.agree > 0) return 'agree';
	if (c.uncertain > 0 || c.opinions > 0) return 'uncertain';
	return 'not-checked';
}

function aiLine(item: CrossItem): string {
	const ai = item.ai;
	if (ai === null) return '';
	const conf = ai.confidence === null ? '' : ` (신뢰도 ${ai.confidence.toFixed(2)})`;
	return `${LABEL[ai.verdict ?? ''] ?? '-'}${conf}${ai.reason === '' ? '' : ` — ${ai.reason}`}`;
}

/**
 * 단계 하나에 교차 확인 결과를 적용한다 (순수 함수).
 * 판정이 바뀌는 것은 onDisagree 'review'에서 불일치가 있을 때뿐이다 (Pass/Fail → 확인 필요)
 */
export function applyCross(
	step: { status: Verdict | 'not-run'; explanation: string },
	model: string,
	items: readonly CrossItem[],
	options: CrossOptions = DEFAULT_CROSS_OPTIONS
): { status: Verdict | 'not-run'; explanation: string; cross: StepCross } {
	const counts = countCross(items, options);
	const status = crossStatus(counts);
	const demote =
		options.onDisagree === 'review' && status === 'disagree' && (step.status === 'pass' || step.status === 'fail');
	const cross: StepCross = { status, model, counts, items: [...items], changed: demote, codeStatus: step.status };
	if (!demote) return { status: step.status, explanation: step.explanation, cross };
	const lines = items
		.filter((i) => compareItem(i, options) === 'disagree')
		.map((i) => `[교차 확인 불일치] "${i.clause}" — 코드 ${LABEL[i.code ?? ''] ?? '-'}, 로컬 AI ${aiLine(i)}`);
	const before = step.status === 'pass' ? '' : step.explanation;
	return {
		status: 'needs-review',
		explanation: [...lines, before].filter((x) => x !== '').join('\n'),
		cross
	};
}

/** 화면·보고서용 한 줄 (예: "코드·AI 일치 3 · 불일치 0 · 판단 불가 1") */
export function crossSummary(c: CrossCounts): string {
	const parts = [`일치 ${c.agree}`, `불일치 ${c.disagree}`, `판단 불가 ${c.uncertain}`];
	if (c.opinions > 0) parts.push(`AI 의견 ${c.opinions}`);
	if (c.skipped > 0) parts.push(`못 물음 ${c.skipped}`);
	return `코드·AI ${parts.join(' · ')}`;
}
