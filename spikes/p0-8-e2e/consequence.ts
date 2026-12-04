import type { Verdict } from '@auto-qa/judge';

/**
 * 켜고 끈 상태에 따른 결과 판정 (순수 함수, tc.ts checkToggleConsequences).
 * before: 상태를 바꾸기 전 대상, after: 바꾼 뒤 대상 (보이는 수·글자). where: 설명 앞머리 ("켜짐에서 4.3 ① …")
 *
 * "이전 저장된 기록이 있을 경우 보여줌"(ifBefore)은 바꾸기 전에 기록이 있었어도, 꺼 둔 동안 앱이 기록을 지웠다면
 * TC 조건("기록이 있을 경우")에 해당하지 않는다. 켜짐에서 영역이 아예 없으면 지워진 것인지 못 보여 준 것인지
 * 화면으로 가릴 수 없으므로 Fail이 아니라 확인 필요로 둔다 (애매하면 확인 필요, D-044). 영역이 있는데 이전 기록 일부가
 * 빠졌으면 기록이 남아 있는데 보여 주지 않은 것이므로 Fail
 */
export interface ConsequenceRule {
	/** 보여야 하는가 (false: 없어야 함) */
	shown: boolean;
	/** 바꾸기 전 대상이 있었을 때만 해당하는 조건 */
	ifBefore: boolean;
}

export interface SeenTarget {
	visible: number;
	texts: readonly string[];
}

export interface ConsequenceVerdict {
	verdict: Verdict | null;
	explanation: string;
}

export function consequenceVerdict(
	c: ConsequenceRule,
	before: SeenTarget,
	after: SeenTarget,
	where: string
): ConsequenceVerdict {
	if (!c.shown) {
		if (before.visible === 0)
			return {
				verdict: 'needs-review',
				explanation: `${where}: 바꾸기 전에도 보이지 않아 상태의 효과를 알 수 없음`
			};
		return after.visible === 0
			? { verdict: 'pass', explanation: `${where} 안 보임 (바꾸기 전 ${before.visible}개)` }
			: { verdict: 'fail', explanation: `${where}이(가) 보임 (${after.visible}개) — 없어야 함` };
	}
	if (c.ifBefore && before.visible === 0)
		return { verdict: null, explanation: `${where}: 바꾸기 전 기록이 없어 해당 없음` };
	if (after.visible === 0) {
		if (c.ifBefore)
			return {
				verdict: 'needs-review',
				explanation: `${where}이(가) 보이지 않음 — 꺼 둔 동안 기록이 지워졌는지(그러면 "기록이 있을 경우"에 해당 없음) 기록을 보여 주지 않은 것인지 화면으로 가릴 수 없음 (바꾸기 전 ${before.visible}개)`
			};
		return { verdict: 'fail', explanation: `${where}이(가) 보이지 않음` };
	}
	const missing = c.ifBefore ? before.texts.filter((x) => !after.texts.includes(x)) : [];
	return missing.length === 0
		? {
				verdict: 'pass',
				explanation: `${where} 보임 (${after.visible}개${c.ifBefore ? ', 이전 기록 그대로' : ''})`
			}
		: { verdict: 'fail', explanation: `${where}에 이전 기록이 없음: ${missing.slice(0, 3).join(', ')}` };
}
