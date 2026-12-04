import { describe, expect, it } from 'vitest';
import { marqueeVerdict, startedMoving } from './marquee';

const s = (...positions: number[]) => ({ focused: true, overflowing: positions.length, positions });

describe('startedMoving', () => {
	it('같은 방향으로 계속 움직이면 시작', () => {
		expect(startedMoving(s(0), s(-5), s(-11))).toBe(true);
	});
	it('한 번 자리만 바뀌고 멈추면(포커스 효과) 시작 아님, 요소 수가 바뀌어도 아님', () => {
		expect(startedMoving(s(0), s(-5), s(-5))).toBe(false);
		expect(startedMoving(s(0), s(-5, 0), s(-11, 0))).toBe(false);
		expect(startedMoving(s(0), s(-5), s(0))).toBe(false);
	});
});

describe('marqueeVerdict', () => {
	const where = '목록[0]';
	it('TC 시각보다 허용 오차 넘게 일찍 시작하면 확인 필요, 안이면 pass', () => {
		expect(marqueeVerdict({ startMs: 1100, movedAtEnd: true, fresh: true }, 2, 500, where).verdict).toBe(
			'needs-review'
		);
		expect(marqueeVerdict({ startMs: 1100, movedAtEnd: true, fresh: true }, 2, 1000, where).verdict).toBe('pass');
		expect(marqueeVerdict({ startMs: 2050, movedAtEnd: true, fresh: true }, 2, 500, where).verdict).toBe('pass');
	});
	it('움직이지 않으면 fail, 포커스가 언제 들어왔는지 모르면 확인 필요, 시각 없는 조건은 움직이면 pass', () => {
		expect(marqueeVerdict({ startMs: null, movedAtEnd: false, fresh: true }, 2, 500, where).verdict).toBe('fail');
		expect(marqueeVerdict({ startMs: 900, movedAtEnd: true, fresh: false }, 2, 500, where).verdict).toBe(
			'needs-review'
		);
		expect(marqueeVerdict({ startMs: 2100, movedAtEnd: true, fresh: false }, 2, 500, where).verdict).toBe('pass');
		expect(marqueeVerdict({ startMs: 900, movedAtEnd: true, fresh: true }, null, 500, where).verdict).toBe('pass');
	});
});
