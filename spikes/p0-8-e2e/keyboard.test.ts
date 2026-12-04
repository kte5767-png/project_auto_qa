import { describe, expect, it } from 'vitest';
import { isKeyboardReference, judgeKeyboard, keyboardPlan } from './keyboard';

describe('keyboardPlan', () => {
	it('진입 시 호출 → 지금 입력 상태', () => {
		expect(keyboardPlan('Find 페이지 진입 시 VKB 호출하며, 입력란에 커서가 제공됨', false)).toEqual({
			when: 'now',
			want: true
		});
	});
	it('OK를 누를 경우 호출, 선택 시 묶음의 호출 → OK 뒤 입력 상태', () => {
		expect(keyboardPlan('페이지 탐색 후 포커스 상태로 OK 버튼 누를 경우 VKB 호출', false)).toEqual({
			when: 'after-ok',
			want: true,
			before: null
		});
		expect(keyboardPlan('VKB 호출', true)).toEqual({ when: 'after-ok', want: true, before: null });
	});
	it('포커스만으로는 호출되지 않고 OK를 눌러야 호출 → 누르기 전 아님, 누른 뒤 입력 상태', () => {
		expect(
			keyboardPlan('입력란에 포커스한 상태(포커스 시 VKB 호출되지 않고 OK 버튼 눌러야 호출됨)', false)
		).toEqual({ when: 'after-ok', want: true, before: false });
	});
	it('다른 기능을 거쳐 돌아온 경우는 만들 수 없음, 그냥 부정은 지금 입력 상태 아님', () => {
		expect(keyboardPlan('단, 콘텐츠 재생 후 Back 으로 돌아올 경우 VKB 호출하지 않음', false).when).toBe(
			'unreachable'
		);
		expect(keyboardPlan('포커스 시 VKB 호출되지 않음', false)).toEqual({ when: 'now', want: false });
	});
});

describe('judgeKeyboard·isKeyboardReference', () => {
	it('입력 상태가 기대와 같으면 pass, 다르면 fail', () => {
		expect(judgeKeyboard({ editable: true, tag: 'input', value: '' }, true, '진입 시').verdict).toBe('pass');
		expect(judgeKeyboard({ editable: false, tag: 'div', value: '' }, true, 'OK 후').verdict).toBe('fail');
		expect(judgeKeyboard({ editable: false, tag: '', value: '' }, false, 'OK 전').verdict).toBe('pass');
	});
	it('키보드를 다른 문서로 넘긴 조건', () => {
		expect(isKeyboardReference('기능/동작 방식은 VKB 정책을 따름')).toBe(true);
		expect(isKeyboardReference('동작 방식은 Player 정책을 따름')).toBe(false);
	});
});
