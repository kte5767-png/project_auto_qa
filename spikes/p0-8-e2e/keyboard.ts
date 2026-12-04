import type { TextFieldState } from '@auto-qa/core';

/**
 * 가상 키보드(VKB) 호출 확인.
 *
 * webOS는 앱의 글자 입력란(input·textarea·contenteditable)이 DOM 포커스를 받아 글자를 받을 수 있는 상태가 되면
 * 플랫폼 키보드(VKB)를 띄운다 (D-013: VKB가 열려도 앱의 포커스는 입력란에 남는다). 그래서 VKB가 "호출됐는가"는
 * 그 입력 상태(textFieldScript의 editable)로 본다 — 브라우저에서도 TV에서도 같은 DOM 사실이다.
 * VKB 화면 자체(글자판 모양·자동 완성 목록)는 플랫폼이 그리므로 이것으로는 보지 않는다. 순수 함수
 */

export type KeyboardPlan =
	/** 지금(진입한 그대로) 입력 상태여야(want) 한다 */
	| { when: 'now'; want: boolean }
	/** 목표에서 OK를 누른 뒤 입력 상태여야 한다. before가 있으면 누르기 전에는 그 상태여야 한다 */
	| { when: 'after-ok'; want: boolean; before: boolean | null }
	/** 이 실행에서 만들 수 없는 조건 ("콘텐츠 재생 후 Back으로 돌아올 경우") */
	| { when: 'unreachable'; reason: string };

const NEGATED = /호출\s*(?:하지|되지)\s*않|미호출/;
const OK_ACTION = /OK|확인\s*버튼|누르|누를|눌러|선택\s*(?:시|하면|할)/i;
/** 조건을 만들려면 다른 기능(재생·다른 앱)을 거쳐야 하는 경우 */
const OTHER_PATH = /(?:재생|시청|다른\s*앱|앱\s*전환)[^,.]*(?:후|뒤)/;

/**
 * 조건 문장 → 확인 계획. onSelect = "선택 시" 묶음 안의 조건 (그 묶음은 OK를 누른 결과)
 * - "진입 시 VKB 호출" → 지금 입력 상태
 * - "OK 버튼 누를 경우 VKB 호출", 선택 시 묶음의 "VKB 호출" → OK 뒤 입력 상태
 * - "포커스 시 VKB 호출되지 않고 OK 버튼 눌러야 호출됨" → 누르기 전 입력 상태 아님, OK 뒤 입력 상태
 * - "콘텐츠 재생 후 Back으로 돌아올 경우 VKB 호출하지 않음" → 만들 수 없음
 */
export function keyboardPlan(text: string, onSelect: boolean): KeyboardPlan {
	const negated = NEGATED.test(text);
	if (OTHER_PATH.test(text))
		return {
			when: 'unreachable',
			reason: '다른 기능을 거쳐 돌아온 경우의 키보드 — 이 실행에서 그 순서를 만들지 않음'
		};
	const ok = onSelect || OK_ACTION.test(text);
	if (!ok) return { when: 'now', want: !negated };
	if (!negated) return { when: 'after-ok', want: true, before: null };
	// 부정과 OK가 함께: "포커스 시 호출되지 않고 OK 눌러야 호출됨" (부정 뒤에 긍정 호출이 다시 나옴)
	const m = NEGATED.exec(text);
	const tail = m === null ? '' : text.slice(m.index + m[0].length);
	if (/호출/.test(tail)) return { when: 'after-ok', want: true, before: false };
	return { when: 'after-ok', want: false, before: null };
}

/** "VKB 정책을 따름"처럼 키보드를 다른 문서로 넘긴 조건인가 */
export function isKeyboardReference(text: string): boolean {
	return /VKB|가상\s*키보드|virtual\s*keyboard/i.test(text);
}

const stateText = (s: TextFieldState): string =>
	s.editable
		? `입력란(${s.tag})이 글자 입력 상태`
		: s.tag === ''
			? '입력 상태인 요소 없음'
			: `포커스 요소(${s.tag})가 입력 상태 아님`;

/** 입력 상태 하나를 판정 (when = '지금'·'OK 후'·'OK 전' 등 설명용) */
export function judgeKeyboard(
	state: TextFieldState,
	want: boolean,
	when: string
): { verdict: 'pass' | 'fail'; explanation: string } {
	const ok = state.editable === want;
	return {
		verdict: ok ? 'pass' : 'fail',
		explanation: `${when} ${stateText(state)} → VKB ${want ? '호출' : '호출 안 됨'}${ok ? '' : ' 이어야 함'} (webOS는 입력란이 입력 상태일 때 VKB를 띄움)`
	};
}
