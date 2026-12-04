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

/** AI 의견 줄의 머리말 (TC 엑셀 Issue Detail·보고서에 그대로 들어간다) */
export const AI_OPINION_PREFIX = '[로컬 AI 의견]';
export const CROSS_DISAGREE_PREFIX = '[교차 확인 불일치]';

const OPINION_LABEL: Record<AiVerdictValue, string> = {
	pass: '통과로 보임',
	fail: '실패로 보임',
	uncertain: '판단 불가'
};

/**
 * 코드가 정하지 못한 조건(review)에 로컬 AI가 낸 의견을 사람이 읽을 줄로 만든다 (순수 함수).
 * 판정은 바꾸지 않는다: "통과로 보임"이어도 단계는 확인 필요 그대로다 (AI 혼자 Pass 확정 금지, D-036).
 * 판단 불가도 적는다 ("AI도 화면만으로는 못 가림"은 사람이 볼 때 쓸모 있음, 2026-12-04 PC 실측).
 * 답이 없는(오류) 조건은 적지 않는다. 판단 불가가 아닌데 신뢰도 기준 미만이면 "(신뢰도 낮음)"을 붙인다.
 */
export function aiOpinionLines(items: readonly CrossItem[], options: CrossOptions = DEFAULT_CROSS_OPTIONS): string[] {
	const out: string[] = [];
	for (const i of items) {
		if (i.mode !== 'review' || i.ai === null || i.ai.verdict === null) continue;
		const conf = i.ai.confidence;
		const low =
			conf !== null && conf < options.minConfidence && i.ai.verdict !== 'uncertain' ? ', 신뢰도 낮음' : '';
		const confText = conf === null ? '' : ` (신뢰도 ${conf.toFixed(2)}${low})`;
		const reason = i.ai.reason.trim() === '' ? '' : ` — ${i.ai.reason.trim()}`;
		out.push(`${AI_OPINION_PREFIX} "${i.clause}" ${OPINION_LABEL[i.ai.verdict]}${confText}${reason}`);
	}
	return out;
}

/** 설명에서 교차 확인이 붙인 줄(불일치·AI 의견)을 떼어 코드 설명만 남긴다 */
export function stripCrossLines(text: string): string {
	return text
		.split('\n')
		.filter((l) => !l.startsWith(CROSS_DISAGREE_PREFIX) && !l.startsWith(AI_OPINION_PREFIX))
		.join('\n');
}

/**
 * 단계 하나에 교차 확인 결과를 적용한다 (순수 함수).
 * 판정이 바뀌는 것은 onDisagree 'review'에서 불일치가 있을 때뿐이다 (Pass/Fail → 확인 필요).
 * 코드가 정하지 못한 조건에 AI 의견이 있으면 설명 끝에 [로컬 AI 의견] 줄을 붙인다 (판정은 그대로)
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
	const opinions = aiOpinionLines(items, options);
	if (!demote)
		return {
			status: step.status,
			explanation: [step.explanation, ...opinions].filter((x) => x !== '').join('\n'),
			cross
		};
	const lines = items
		.filter((i) => compareItem(i, options) === 'disagree')
		.map(
			(i) => `${CROSS_DISAGREE_PREFIX} "${i.clause}" — 코드 ${LABEL[i.code ?? ''] ?? '-'}, 로컬 AI ${aiLine(i)}`
		);
	const before = step.status === 'pass' ? '' : step.explanation;
	return {
		status: 'needs-review',
		explanation: [...lines, before, ...opinions].filter((x) => x !== '').join('\n'),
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
