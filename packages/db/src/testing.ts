/**
 * 테스트용: 메모리의 내장 PostgreSQL(PGlite)로 저장소를 연다 (외부 서버 없이 같은 SQL로 돈다).
 * PostgreSQL 서버로도 같은 테스트를 돌리려면 TEST_DATABASE_URL을 준다 (CI).
 */
import { openStore } from './open';
import type { OpenedStore } from './open';
import type { RunRecord, StepRecord, StepStatus } from './types';

export function openMemoryStore(): Promise<OpenedStore> {
	return openStore({ kind: 'pglite', dir: null });
}

/** 테스트 단계 하나 */
export function fakeStep(key: string, status: StepStatus, extra: Partial<StepRecord> = {}): StepRecord {
	const [sheet = 'Search', row = '1'] = key.split('!');
	return {
		key,
		sheet,
		row: Number(row),
		tcId: null,
		title: `${key} 제목`,
		screen: '4.1',
		callout: '1',
		status,
		explanation: status === 'pass' ? '' : `${key} 설명\n둘째 줄`,
		basis: '코드',
		layer: status === 'pass' ? 'Pass' : status === 'fail' ? 'Fail' : null,
		ms: 1000,
		screenshot: `${sheet}-${row}.png`,
		clauses: [{ clause: '조건', kind: 'focus', oracle: 'code', verdict: status === 'not-run' ? null : status }],
		trail: [{ key: 'DOWN', focus: '항목', stable: true }],
		shots: null,
		cross: null,
		...extra
	};
}

/** 테스트 실행 하나 */
export function fakeRun(id: string, startedAt: string, steps: StepRecord[], extra: Partial<RunRecord> = {}): RunRecord {
	return {
		id,
		tcFile: 'TC_test.xlsx',
		tcPath: 'C:/Users/me/Downloads/TC_test.xlsx',
		url: 'http://localhost:8091',
		target: 'browser',
		source: 'web',
		status: 'done',
		startedAt,
		finishedAt: startedAt,
		exitCode: 0,
		planned: steps.map((s) => ({ key: s.key, screen: s.screen, callout: s.callout, label: s.title ?? '' })),
		steps,
		score: null,
		cross: null,
		...extra
	};
}
