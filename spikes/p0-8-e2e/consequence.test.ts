import { describe, expect, it } from 'vitest';
import { consequenceVerdict } from './consequence';

const seen = (visible: number, texts: string[] = []): { visible: number; texts: string[] } => ({ visible, texts });
const W = '켜짐에서 영역';

describe('consequenceVerdict — 없어야 함', () => {
	const hide = { shown: false, ifBefore: false };
	it('바꾸기 전 있었고 바꾼 뒤 없으면 Pass, 남아 있으면 Fail', () => {
		expect(consequenceVerdict(hide, seen(1), seen(0), W).verdict).toBe('pass');
		expect(consequenceVerdict(hide, seen(1), seen(2), W).verdict).toBe('fail');
	});
	it('바꾸기 전에도 없었으면 효과를 알 수 없어 확인 필요', () => {
		expect(consequenceVerdict(hide, seen(0), seen(0), W).verdict).toBe('needs-review');
	});
});

describe('consequenceVerdict — 보여야 함', () => {
	it('조건 없는 "보여줌"은 안 보이면 Fail, 보이면 Pass', () => {
		const show = { shown: true, ifBefore: false };
		expect(consequenceVerdict(show, seen(1), seen(0), W).verdict).toBe('fail');
		expect(consequenceVerdict(show, seen(0), seen(1), W).verdict).toBe('pass');
	});

	const restore = { shown: true, ifBefore: true };
	it('"이전 기록이 있을 경우": 바꾸기 전 기록이 없으면 해당 없음', () => {
		expect(consequenceVerdict(restore, seen(0), seen(0), W).verdict).toBeNull();
	});
	it('기록이 있었는데 켜짐에서 영역이 아예 없으면 지워진 것인지 가릴 수 없어 확인 필요 (Fail 아님)', () => {
		const r = consequenceVerdict(restore, seen(1, ['bali']), seen(0), W);
		expect(r.verdict).toBe('needs-review');
		expect(r.explanation).toContain('가릴 수 없음');
	});
	it('영역은 있는데 이전 기록 일부가 빠지면 Fail, 그대로면 Pass', () => {
		expect(consequenceVerdict(restore, seen(1, ['bali', 'rome']), seen(1, ['rome']), W).verdict).toBe('fail');
		expect(consequenceVerdict(restore, seen(1, ['bali']), seen(1, ['bali', 'rome']), W).verdict).toBe('pass');
	});
});
