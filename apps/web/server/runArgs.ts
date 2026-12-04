/**
 * 웹에서 받은 검수 옵션 → tc.ts 명령줄 인자 (순수 함수). 사용자가 적은 값은 명령줄에 그대로 넘기므로 글자를 검사한다.
 */
export interface AiRunOptions {
	/** 코드·AI 교차 확인 (tc.ts --ai-check) */
	aiCheck?: boolean;
	/** 로컬 모델 이름 (Ollama, 예: gemma4:e4b) */
	aiModel?: string;
	/** 코드와 AI가 다를 때: mark = 판정은 코드대로 표시만, review = 일치 시에만 확정(불일치면 확인 필요) */
	aiOnDisagree?: 'mark' | 'review';
	/** 로컬 AI로 TC 해석 보조 (tc.ts --ai-assist): 코드가 키 방향으로 추정한 대상만 묻고 같을 때만 확정 */
	aiAssist?: boolean;
	/** 교차 확인에 쓸 최대 시간(분, tc.ts --ai-budget-min). 넘기면 남은 조건은 묻지 않는다 */
	aiBudgetMin?: number;
}

/** 모델 이름은 Ollama 이름 글자만 (명령줄에 그대로 넘기므로) */
export function aiArgs(args: AiRunOptions): string[] {
	if (args.aiCheck !== true && args.aiAssist !== true) return [];
	const out = [...(args.aiCheck === true ? ['--ai-check'] : []), ...(args.aiAssist === true ? ['--ai-assist'] : [])];
	const model = (args.aiModel ?? '').trim();
	if (model !== '') {
		if (!/^[\w.:/-]+$/.test(model)) throw new Error(`로컬 모델 이름이 올바르지 않습니다: ${model}`);
		out.push('--ai-model', model);
	}
	if (args.aiCheck === true && args.aiOnDisagree !== undefined) {
		if (args.aiOnDisagree !== 'mark' && args.aiOnDisagree !== 'review')
			throw new Error('불일치 처리는 mark(표시만) 또는 review(일치 시에만 확정)입니다');
		out.push('--ai-on-disagree', args.aiOnDisagree);
	}
	if (args.aiCheck === true && args.aiBudgetMin !== undefined) {
		const m = Number(args.aiBudgetMin);
		if (!Number.isFinite(m) || m <= 0 || m > 120)
			throw new Error(`교차 확인 시간은 0보다 크고 120분 이하입니다: ${String(args.aiBudgetMin)}`);
		out.push('--ai-budget-min', String(m));
	}
	return out;
}
