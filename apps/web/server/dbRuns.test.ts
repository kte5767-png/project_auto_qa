import { fakeRun, fakeStep } from '@auto-qa/db/testing';
import { describe, expect, it } from 'vitest';
import { runFromRecord } from './dbRuns';

describe('runFromRecord', () => {
	it('DB 실행 → 결과 화면 모양 (파일 result.json과 같은 칸)', () => {
		const record = fakeRun('tc-2026-12-02T01-00-00', '2026-12-02T01:00:00.000Z', [
			fakeStep('Search!23', 'pass'),
			fakeStep('Search!7', 'fail', { shots: { 'ok-before': 'a.png' } })
		]);
		const run = runFromRecord({ ...record, finishedAt: '2026-12-02T01:09:00.000Z' });
		expect(run).toMatchObject({
			id: 'tc-2026-12-02T01-00-00',
			tc: 'TC_test.xlsx',
			tcPath: 'C:/Users/me/Downloads/TC_test.xlsx',
			startedAt: '2026-12-02T01:00:00.000Z',
			updatedAt: '2026-12-02T01:09:00.000Z',
			finished: true,
			current: null,
			stage: 'done',
			stopped: false,
			exitCode: 0,
			source: 'web',
			target: 'browser'
		});
		expect(run.planned).toHaveLength(2);
		expect(run.steps[0]).toMatchObject({ key: 'Search!23', sheet: 'Search', row: 23, status: 'pass', ms: 1000 });
		expect(run.steps[0]?.results).toEqual(record.steps[0]?.clauses);
		expect(run.steps[0]).not.toHaveProperty('shots');
		expect(run.steps[1]?.shots).toEqual({ 'ok-before': 'a.png' });
		expect(run.steps[0]).not.toHaveProperty('cross');
		expect(run.cross).toBeNull();
	});

	it('교차 확인 결과도 넘긴다', () => {
		const cross = {
			status: 'agree' as const,
			model: 'm',
			counts: { agree: 1 },
			changed: false,
			codeStatus: 'pass' as const,
			items: []
		};
		const run = runFromRecord(
			fakeRun('tc-c', '2026-12-02T01:00:00.000Z', [fakeStep('Search!1', 'pass', { cross })])
		);
		expect(run.steps[0]?.cross).toEqual(cross);
	});

	it('중지된 실행 · 경로 없는 TC', () => {
		const run = runFromRecord(
			fakeRun('tc-x', '2026-12-02T01:00:00.000Z', [], {
				status: 'stopped',
				tcPath: null,
				exitCode: null,
				finishedAt: null
			})
		);
		expect(run).toMatchObject({ finished: true, stopped: true, updatedAt: '2026-12-02T01:00:00.000Z' });
		expect(run).not.toHaveProperty('tcPath');
		expect(run).not.toHaveProperty('exitCode');
	});
});
