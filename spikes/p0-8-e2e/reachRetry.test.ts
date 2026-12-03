import { describe, expect, it } from 'vitest';
import { reachWithRetry } from './reachRetry';

/** 정해진 순서대로 결과를 돌려주는 가짜 reach */
function scripted(results: (string | null)[]): {
	reach: () => Promise<{ reason: string } | null>;
	calls: () => number;
} {
	let i = 0;
	return {
		reach: () => {
			const r = results[Math.min(i, results.length - 1)] ?? null;
			i++;
			return Promise.resolve(r === null ? null : { reason: r });
		},
		calls: () => i
	};
}

describe('reachWithRetry', () => {
	it('처음에 닿으면 다시 시도하지 않는다', async () => {
		const s = scripted([null]);
		const retried: number[] = [];
		const out = await reachWithRetry(s.reach, 2, (_, n) => retried.push(n));
		expect(out).toEqual({ miss: null, attempts: 1 });
		expect(s.calls()).toBe(1);
		expect(retried).toEqual([]);
	});

	it('처음에 못 가도 다시 들어가 닿으면 성공으로 본다 (늦게 그려지는 영역)', async () => {
		const s = scripted(['③에 가지 못함', null]);
		const retried: string[] = [];
		const out = await reachWithRetry(s.reach, 1, (m, n) => retried.push(`${n}:${m.reason}`));
		expect(out).toEqual({ miss: null, attempts: 2 });
		expect(retried).toEqual(['1:③에 가지 못함']);
	});

	it('정해진 횟수를 다 써도 못 가면 마지막 실패를 돌려준다', async () => {
		const s = scripted(['첫 실패', '둘째 실패', '셋째 실패', null]);
		const out = await reachWithRetry(s.reach, 2);
		expect(out.miss?.reason).toBe('셋째 실패');
		expect(out.attempts).toBe(3);
		expect(s.calls()).toBe(3);
	});

	it('다시 시도 0번이면 한 번만 찾아간다 (예전 동작)', async () => {
		const s = scripted(['실패', null]);
		const out = await reachWithRetry(s.reach, 0);
		expect(out.miss?.reason).toBe('실패');
		expect(s.calls()).toBe(1);
	});

	it('음수·소수 횟수는 0 이상 정수로 다룬다', async () => {
		const a = scripted(['실패', null]);
		expect((await reachWithRetry(a.reach, -3)).attempts).toBe(1);
		const b = scripted(['실패', '실패', null]);
		expect((await reachWithRetry(b.reach, 1.9)).attempts).toBe(2);
	});
});
