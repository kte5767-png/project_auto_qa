/**
 * 코드가 정하지 못한 곳만 로컬 모델에 "보기 중 하나 고르기"로 묻는다 (D-045, 결정 초안 D-055).
 * 보기는 코드가 만든 후보뿐이고 모델은 그 id나 "none"만 답할 수 있다 (없는 요소를 지어내지 못하게, 스키마 enum).
 * 답을 쓸지는 부르는 쪽 코드가 정한다 (코드 추정과 같을 때만 확정, 코드가 확인한 후보 안에서만 등).
 * 결정적: 온도 0·고정 seed. 회사 자료는 이 PC의 Ollama에만 간다 (OllamaClient가 로컬 주소만 허용).
 */
import type { JsonSchema } from './schema';
import type { LlmClient, LlmMessage } from './types';

/** 프롬프트를 바꾸면 올린다 (결과에 함께 남긴다) */
export const ASSIST_PROMPT_VERSION = 'assist-v1';

export const NONE_CHOICE = 'none';

export interface PickOption {
	/** 답으로 받을 id (코드가 붙임) */
	id: string;
	/** 모델에 보여 줄 설명 한 줄 */
	text: string;
}

export interface PickTask {
	/** 결과를 이어 붙일 열쇠 (예: "4.1#2 down") */
	key: string;
	/** 무엇을 고르는지 (한 문장) */
	question: string;
	/** 판단 재료 (문장·화면 이름 등) */
	context: string[];
	options: PickOption[];
}

export interface AiPick {
	key: string;
	/** 고른 보기 id. 모델이 "none"이라 했거나 오류·신뢰도 미달이면 null */
	choice: string | null;
	confidence: number | null;
	reason: string;
	/** 연결 실패·형식 오류 (있으면 choice는 null) */
	error: string | null;
	ms: number;
}

export interface PickOptions {
	model: string;
	/** 이 신뢰도 미만이면 고르지 않은 것으로 본다 */
	minConfidence: number;
	seed: number;
	/** 마지막 질문 뒤 모델을 내릴지 (브라우저와 메모리를 나눠 쓰지 않게) */
	unloadAfter: boolean;
}

export const DEFAULT_PICK_OPTIONS: PickOptions = {
	model: 'gemma4:e4b',
	minConfidence: 0.6,
	seed: 7,
	unloadAfter: true
};

export function pickSchema(task: PickTask): JsonSchema {
	return {
		type: 'object',
		properties: {
			choice: { type: 'string', enum: [...task.options.map((o) => o.id), NONE_CHOICE] },
			confidence: { type: 'number', minimum: 0, maximum: 1 },
			reason: { type: 'string', maxLength: 300 }
		},
		required: ['choice', 'confidence', 'reason'],
		additionalProperties: false
	};
}

const SYSTEM = [
	'너는 TV 앱 QA를 돕는 보조다. 사람이 쓴 화면설계서·TC 문장을 읽고, 코드가 준 보기 중에서 문장이 가리키는 것 하나를 고른다.',
	'보기에 맞는 것이 없거나 확실하지 않으면 choice를 "none"으로 한다. 지어내지 않는다.',
	'confidence는 0~1 (확실할수록 높게), reason은 한국어 한 줄 근거.',
	'JSON 하나만 답한다: {"choice": 보기 id 또는 "none", "confidence": 숫자, "reason": 문장}'
].join('\n');

export function pickMessages(task: PickTask): LlmMessage[] {
	const user = [
		task.question,
		'',
		...task.context,
		'',
		'보기:',
		...task.options.map((o) => `- ${o.id}: ${o.text}`),
		`- ${NONE_CHOICE}: 맞는 것이 없음 / 확실하지 않음`
	].join('\n');
	return [
		{ role: 'system', content: SYSTEM },
		{ role: 'user', content: user }
	];
}

/** 모델 답 → 고른 보기 (순수 함수). 형식이 틀리거나 보기에 없는 id면 오류 */
export function parsePick(
	task: PickTask,
	json: unknown,
	errors: readonly string[],
	minConfidence: number,
	ms = 0
): AiPick {
	const base = { key: task.key, ms };
	if (errors.length > 0 || typeof json !== 'object' || json === null)
		return {
			...base,
			choice: null,
			confidence: null,
			reason: '',
			error: `형식 오류: ${errors.join('; ') || '답 없음'}`
		};
	const v = json as Record<string, unknown>;
	const choice = typeof v['choice'] === 'string' ? v['choice'] : '';
	const confidence = typeof v['confidence'] === 'number' ? v['confidence'] : null;
	const reason = typeof v['reason'] === 'string' ? v['reason'].trim() : '';
	if (choice !== NONE_CHOICE && !task.options.some((o) => o.id === choice))
		return { ...base, choice: null, confidence, reason, error: `보기에 없는 답: ${choice}` };
	const picked = choice === NONE_CHOICE || confidence === null || confidence < minConfidence ? null : choice;
	return { ...base, choice: picked, confidence, reason, error: null };
}

/** 보기 고르기 질문들을 차례로 묻는다. 연결이 안 되면 모두 오류로 돌려준다 (부르는 쪽은 코드 판단 그대로) */
export async function askPicks(
	client: LlmClient,
	tasks: readonly PickTask[],
	options: PickOptions = DEFAULT_PICK_OPTIONS
): Promise<AiPick[]> {
	const out: AiPick[] = [];
	for (const task of tasks) {
		const started = Date.now();
		try {
			const r = await client.chat({
				model: options.model,
				messages: pickMessages(task),
				schema: pickSchema(task),
				options: { temperature: 0, seed: options.seed },
				think: false
			});
			out.push(parsePick(task, r.json, r.errors, options.minConfidence, r.metrics.wallMs));
		} catch (e) {
			out.push({
				key: task.key,
				choice: null,
				confidence: null,
				reason: '',
				error: e instanceof Error ? e.message : String(e),
				ms: Date.now() - started
			});
		}
	}
	if (options.unloadAfter && tasks.length > 0) await client.unload(options.model).catch(() => undefined);
	return out;
}
