/**
 * 실행 흐름 안의 코드·AI 교차 판정 (D-045, 결정 초안 D-054). tc.ts가 모든 단계를 코드로 판정하고 브라우저를 닫은 뒤,
 * TC 파일에 쓰기 전에 부른다 (테스트 중에는 PC 메모리가 모자라므로 브라우저를 닫고 나서).
 *
 * - 코드가 판정한 조건(shadow)과 정하지 못한 조건(review)을 화면 캡처와 함께 로컬 모델(Ollama)에 하나씩 묻는다.
 *   코드 설명은 주지 않는다 (따라 말하지 않게, ai-review.ts pickItems).
 * - 결과 적용은 @auto-qa/judge applyCross (onDisagree: mark = 표시만, review = 불일치면 확인 필요).
 * - 시간 예산(budgetMs)을 넘기면 남은 조건은 묻지 않는다 (못 물음으로 표시). Ollama가 없으면 모두 못 물음.
 */
import { aiOpinionLines, applyCross, DEFAULT_CROSS_OPTIONS, stripCrossLines } from '@auto-qa/judge';
import type { CrossItem, CrossOptions, StepCross, Verdict } from '@auto-qa/judge';
import type { LlmClient } from '@auto-qa/llm';
import { DEFAULT_REVIEW_OPTIONS, pickItems, review, unaskedReviews } from './ai-review';
import type { ReviewItem, RunStepLite, UnaskedReview } from './ai-review';

export interface CrossRunOptions extends CrossOptions {
	model: string;
	/** 교차 확인 전체에 쓸 최대 시간 (ms). 넘기면 남은 조건은 묻지 않는다 */
	budgetMs: number;
}

export const DEFAULT_CROSS_RUN: CrossRunOptions = {
	...DEFAULT_CROSS_OPTIONS,
	model: 'gemma4:e4b',
	budgetMs: 15 * 60_000
};

/** 교차 확인에 필요한 단계 칸 (tc.ts StepRun과 같은 모양) */
export interface CrossStep extends RunStepLite {
	status: Verdict | 'not-run';
	explanation: string;
	cross?: StepCross;
}

export interface CrossRunSummary {
	model: string;
	/** 모델에 연결했는가 */
	connected: boolean;
	/** 불일치 처리: mark = 표시만, review = 일치 시에만 확정 */
	onDisagree: CrossOptions['onDisagree'];
	error: string | null;
	asked: number;
	planned: number;
	agree: number;
	disagree: number;
	uncertain: number;
	/** 판정이 바뀐 단계 (onDisagree 'review') */
	changed: string[];
	/** 확인 필요 조건인데 AI에 묻지 않은 것과 이유 (움직임 조건, 목표를 못 찾음 등) */
	notAsked: UnaskedReview[];
	ms: number;
}

/**
 * 물을 순서: 코드가 정하지 못한 조건(AI 의견, 확인 필요 단계)을 먼저, 그다음 코드가 판정한 조건(교차 확인).
 * 같은 묶음 안에서는 단계 순서. 사람이 직접 봐야 하는 확인 필요 단계에 AI 의견이 시간 예산 안에 꼭 붙게 하기 위해서다
 * (확인 필요 조건은 수가 적다 — Search 시트 기준 몇 개)
 */
export function orderItems(items: readonly ReviewItem[]): ReviewItem[] {
	return [...items.filter((i) => i.mode === 'review'), ...items.filter((i) => i.mode === 'shadow')];
}

/** 단계 판정 결과와 물은 결과를 합쳐 단계마다 교차 확인을 적용한다 (순수 함수) */
export function applyToSteps<T extends CrossStep>(
	steps: readonly T[],
	asked: ReadonlyMap<ReviewItem, CrossItem['ai']>,
	items: readonly ReviewItem[],
	options: CrossRunOptions
): T[] {
	return steps.map((s) => {
		const mine = items.filter((i) => i.key === s.key);
		if (mine.length === 0) return s;
		const cross: CrossItem[] = mine.map((i) => ({
			clause: i.clause,
			kind: i.kind,
			mode: i.mode,
			code: (i.code ?? null) as Verdict | null,
			ai: asked.get(i) ?? null
		}));
		const r = applyCross({ status: s.status, explanation: s.explanation }, options.model, cross, options);
		return { ...s, status: r.status, explanation: r.explanation, cross: r.cross };
	});
}

export async function crossCheckSteps<T extends CrossStep>(
	steps: readonly T[],
	dir: string,
	client: LlmClient,
	options: CrossRunOptions = DEFAULT_CROSS_RUN,
	onProgress: (done: number, total: number, key: string | null) => void = () => undefined,
	now: () => number = Date.now
): Promise<{ steps: T[]; summary: CrossRunSummary }> {
	const started = now();
	const items = orderItems(pickItems(steps, true, DEFAULT_REVIEW_OPTIONS));
	const summary: CrossRunSummary = {
		model: options.model,
		connected: false,
		onDisagree: options.onDisagree,
		error: null,
		asked: 0,
		planned: items.length,
		agree: 0,
		disagree: 0,
		uncertain: 0,
		changed: [],
		notAsked: unaskedReviews(steps, DEFAULT_REVIEW_OPTIONS),
		ms: 0
	};
	const asked = new Map<ReviewItem, CrossItem['ai']>();
	if (items.length > 0) {
		try {
			const models = await client.models();
			if (!models.some((m) => m.name === options.model || m.name === `${options.model}:latest`))
				throw new Error(`로컬 모델 ${options.model}이 없습니다 (ollama pull ${options.model})`);
			summary.connected = true;
		} catch (e) {
			summary.error = e instanceof Error ? e.message : String(e);
		}
	}
	if (summary.connected) {
		for (const [i, item] of items.entries()) {
			if (now() - started > options.budgetMs) break;
			onProgress(i, items.length, item.key);
			const r = await review(client, options.model, dir, item, false);
			asked.set(item, {
				verdict: r.ai,
				confidence: r.confidence,
				reason: r.reason,
				error: r.error,
				ms: r.ms
			});
			summary.asked++;
		}
		onProgress(summary.asked, items.length, null);
	}
	const out = applyToSteps(steps, asked, items, options);
	for (const s of out) {
		if (s.cross === undefined) continue;
		summary.agree += s.cross.counts.agree;
		summary.disagree += s.cross.counts.disagree;
		summary.uncertain += s.cross.counts.uncertain;
		if (s.cross.changed) summary.changed.push(s.key);
	}
	summary.ms = now() - started;
	return { steps: out, summary };
}

/**
 * 저장된 교차 확인 결과(코드 판정·AI 답)로 다른 불일치 처리 방식의 판정을 다시 계산한다 (AI를 다시 묻지 않음).
 * 같은 AI 답으로 "표시만"과 "일치 시에만 확정"을 나란히 재기 위해서다 (결정 초안 D-054)
 */
export function stepsUnder<T extends CrossStep>(steps: readonly T[], options: CrossOptions): T[] {
	return steps.map((s) => {
		if (s.cross === undefined) return s;
		const before = s.cross.codeStatus;
		const explanation = stripCrossLines(s.explanation);
		const r = applyCross({ status: before, explanation }, s.cross.model, s.cross.items, options);
		return { ...s, status: r.status, explanation: r.explanation, cross: r.cross };
	});
}

export function crossRunText(s: CrossRunSummary): string {
	if (s.planned === 0) return '코드·AI 교차 확인: 물을 조건 없음';
	if (!s.connected) return `코드·AI 교차 확인: 하지 못함 — ${s.error ?? '로컬 AI 연결 안 됨'}`;
	return (
		`코드·AI 교차 확인 (${s.model}, ${s.onDisagree === 'review' ? '일치 시에만 확정' : '표시만'}): 조건 ${s.asked}/${s.planned}개 물음 — 일치 ${s.agree} · 불일치 ${s.disagree} · 판단 불가 ${s.uncertain}` +
		(s.changed.length > 0 ? ` · 확인 필요로 바뀐 단계 ${s.changed.join(', ')}` : '') +
		((s.notAsked ?? []).length > 0 ? ` · 묻지 않은 확인 필요 조건 ${(s.notAsked ?? []).length}` : '') +
		` (${Math.round(s.ms / 1000)}초)`
	);
}

/**
 * report.md에 붙일 "로컬 AI 교차 확인" 절 (순수 함수): 실행 전체 한 줄 + 확인 필요 조건에 붙은 AI 의견 목록 +
 * 코드와 AI가 다르게 본 조건 목록. 판정은 코드가 했고 AI 의견은 참고용임을 함께 적는다
 */
export function crossReportText(summary: CrossRunSummary, steps: readonly CrossStep[]): string {
	const lines = ['', '## 로컬 AI 교차 확인', '', `- ${crossRunText(summary)}`];
	const notAsked = (summary.notAsked ?? []).map((n) => `- ${n.key} "${n.clause}" — ${n.reason}`);
	const notAskedPart = [
		'',
		`### 확인 필요지만 AI에 묻지 않은 조건 (${notAsked.length})`,
		'',
		...(notAsked.length > 0 ? notAsked : ['- 없음']),
		''
	];
	if (!summary.connected) {
		lines.push('- 로컬 AI에 묻지 못해 판정은 코드대로입니다', ...notAskedPart);
		return lines.join('\n');
	}
	const opinions: string[] = [];
	const disagree: string[] = [];
	for (const s of steps) {
		if (s.cross === undefined) continue;
		for (const l of aiOpinionLines(s.cross.items)) opinions.push(`- ${s.key} ${l}`);
		for (const i of s.cross.items) {
			if (i.mode !== 'shadow' || i.ai === null || i.ai.verdict === null || i.ai.verdict === 'uncertain') continue;
			if (i.code !== 'pass' && i.code !== 'fail') continue;
			if (i.ai.confidence !== null && i.ai.confidence < DEFAULT_CROSS_OPTIONS.minConfidence) continue;
			if (i.ai.verdict !== i.code)
				disagree.push(
					`- ${s.key} "${i.clause}" — 코드 ${i.code === 'pass' ? '통과' : '실패'}, 로컬 AI ${i.ai.verdict === 'pass' ? '통과' : '실패'}${i.ai.reason === '' ? '' : ` (${i.ai.reason})`}`
				);
		}
	}
	lines.push(
		'- 판정은 코드가 했습니다. AI 의견은 참고용이며, 확인 필요 단계는 AI가 통과로 봐도 확인 필요로 남깁니다',
		'',
		`### 확인 필요 조건에 대한 AI 의견 (${opinions.length})`,
		'',
		...(opinions.length > 0 ? opinions : ['- 없음']),
		'',
		`### 코드와 AI가 다르게 본 조건 (${disagree.length})`,
		'',
		...(disagree.length > 0 ? disagree : ['- 없음']),
		...notAskedPart
	);
	return lines.join('\n');
}
