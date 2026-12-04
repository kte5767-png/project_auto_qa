import type { MotionSample } from '@auto-qa/focus';

/**
 * Marquee 시작 시각 (TC "포커스 시 N초 뒤 Marquee 제공").
 *
 * 예전에는 포커스 뒤 한 시점(N초의 절반쯤)에서 두 번 재어 "이미 움직였는가"만 봤다. 앱이 그 시점 언저리에서 움직이기 시작하면
 * 실행마다 결과가 달랐다 (재현성). 이제는 포커스부터 짧은 간격으로 계속 재어 넘치는 글자가 실제로 움직이기 시작한 시각을 찾고,
 * 그 시각을 TC의 N초와 허용 오차(설정 timing.motionStartToleranceMs)로 비교한다. 순수 함수
 */

/**
 * a → b → c 세 번 잰 값에서 b 때 움직이기 시작했는가: 같은 요소들이 a→b에서 움직였고 b→c에서도 같은 방향으로 계속 움직임.
 * 포커스 효과로 한 번 자리가 바뀌는 것(곧 멈춤)은 Marquee 시작으로 보지 않는다
 */
export function startedMoving(a: MotionSample, b: MotionSample, c: MotionSample, minPx = 2): boolean {
	const n = a.positions.length;
	if (n === 0 || b.positions.length !== n || c.positions.length !== n) return false;
	for (let i = 0; i < n; i++) {
		const d1 = (b.positions[i] ?? 0) - (a.positions[i] ?? 0);
		const d2 = (c.positions[i] ?? 0) - (b.positions[i] ?? 0);
		if (Math.abs(d1) >= minPx && Math.abs(d2) >= minPx && Math.sign(d1) === Math.sign(d2)) return true;
	}
	return false;
}

export interface MarqueeStart {
	/** 포커스부터 움직이기 시작할 때까지 (ms). 기다리는 동안 시작을 못 찾았으면 null */
	startMs: number | null;
	/** 기다림 끝에 두 번 재어 움직였는가 (천천히 움직여 시작을 못 잡은 경우) */
	movedAtEnd: boolean;
	/** 포커스가 방금 들어왔는가 (아니면 언제 들어왔는지 모름) */
	fresh: boolean;
}

/**
 * want: TC가 말한 시작 시각(초). null이면 "Marquee 제공"만 (시각 없음).
 * - 움직이지 않음 → fail
 * - 시각이 있는데 포커스가 언제 들어왔는지 모르고 일찍 움직임 → 확인 필요
 * - 시작 시각이 N초보다 허용 오차를 넘게 이름 → 확인 필요 (시간에 민감해 Fail로 정하지 않음)
 * - 그 밖 → pass
 */
export function marqueeVerdict(
	m: MarqueeStart,
	want: number | null,
	toleranceMs: number,
	where: string
): { verdict: 'pass' | 'fail' | 'needs-review'; explanation: string } {
	const at = m.startMs === null ? null : `${(m.startMs / 1000).toFixed(1)}초`;
	if (m.startMs === null && !m.movedAtEnd)
		return {
			verdict: 'fail',
			explanation: `포커스 뒤 기다려도 넘치는 글자가 움직이지 않음 — Marquee 없음 (${where})`
		};
	if (want === null)
		return {
			verdict: 'pass',
			explanation: `넘치는 글자가 움직임${at === null ? '' : ` (포커스 약 ${at} 뒤 시작)`} (${where})`
		};
	const sec = `${want}초`;
	// 포커스가 언제 들어왔는지 모르면 잰 시각은 실제보다 짧다: 늦게 시작한 것은 그대로 믿고, 일찍 시작한 것만 정하지 못함
	if (m.startMs !== null && m.startMs < want * 1000 - toleranceMs && !m.fresh)
		return {
			verdict: 'needs-review',
			explanation: `포커스가 언제 들어왔는지 몰라(옆 항목으로 갔다 올 수 없음) ${sec} 뒤 시작인지 정하지 못함 (${where})`
		};
	if (m.startMs !== null && m.startMs < want * 1000 - toleranceMs)
		return {
			verdict: 'needs-review',
			explanation: `포커스 약 ${at} 뒤 움직이기 시작 — TC는 ${sec} 뒤 (허용 오차 ±${(toleranceMs / 1000).toFixed(1)}초 밖), 사람 확인 (${where})`
		};
	return {
		verdict: 'pass',
		explanation: `포커스 ${at === null ? `${sec} 넘어` : `약 ${at}`} 뒤 넘치는 글자가 움직이기 시작 — TC ${sec} (허용 오차 ±${(toleranceMs / 1000).toFixed(1)}초) (${where})`
	};
}
