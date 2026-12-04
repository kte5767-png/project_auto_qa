import { describe, expect, it } from 'vitest';
import { staysOnScreen } from './stayOnScreen';

// 합성 화면 (회사 자료 아님): 결과 화면 R(목록·맨 위로 버튼), 같은 목록을 쓰는 다른 결과 화면 S, 입력 화면 F
const screens = {
	R: { callouts: ['결과 목록', '맨 위로'] },
	S: { callouts: ['결과 목록', '추천'] },
	F: { callouts: ['입력란'] }
};

const run = (focus: string | null, shownScreens: string[], screen = 'R'): boolean =>
	staysOnScreen(
		screen,
		screens,
		(e) => ({ hasFocus: e === focus }),
		(s) => shownScreens.includes(s)
	);

describe('staysOnScreen', () => {
	it('화면 표시가 보이고 포커스가 콜아웃에 있으면 같은 화면', () => {
		expect(run('맨 위로', ['R'])).toBe(true);
	});

	it('목록을 내려 화면 표시가 사라져도 포커스가 이 화면 콜아웃이면 같은 화면 (가상 목록)', () => {
		expect(run('맨 위로', [])).toBe(true);
		expect(run('결과 목록', [])).toBe(true);
	});

	it('포커스가 이 화면 콜아웃 밖(메뉴·팝업)이면 아님', () => {
		expect(run(null, ['R'])).toBe(false);
		expect(run('입력란', [])).toBe(false);
	});

	it('표시가 사라졌고 포커스한 요소를 같이 쓰는 다른 화면이 떠 있으면 아님', () => {
		expect(run('결과 목록', ['S'])).toBe(false);
	});

	it('표시가 사라졌어도 다른 화면이 포커스한 요소를 쓰지 않으면 같은 화면', () => {
		expect(run('맨 위로', ['S'])).toBe(true);
	});

	it('프로필에 없는 화면은 아님', () => {
		expect(run('맨 위로', ['R'], 'X')).toBe(false);
	});
});
