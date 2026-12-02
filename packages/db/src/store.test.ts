import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { parseDatabaseUrl } from './config';
import { migrate } from './migrations';
import { openStore } from './open';
import type { OpenedStore } from './open';
import { pgClient } from './sql';
import { fakeRun, fakeStep, openMemoryStore } from './testing';

/**
 * 같은 테스트를 내장 PostgreSQL(PGlite, 늘)과 PostgreSQL 서버(TEST_DATABASE_URL이 있을 때, CI)에서 돌린다.
 * 서버 쪽은 테스트 전용 DB(이름에 test)만 쓰고, 시작할 때 표를 비운다.
 */
const serverUrl = process.env['TEST_DATABASE_URL'] ?? '';

async function openServer(): Promise<OpenedStore> {
	const config = parseDatabaseUrl(serverUrl);
	if (config?.kind !== 'postgres' || !config.database.includes('test'))
		throw new Error('TEST_DATABASE_URL은 이 PC의 테스트 전용 DB(이름에 test)여야 합니다');
	const { default: pg } = await import('pg');
	const reset = pgClient(new pg.Pool({ connectionString: config.url, max: 1 }));
	await reset.exec('DROP TABLE IF EXISTS run_steps, runs, schema_migrations');
	await reset.close();
	return openStore(config);
}

const targets: [string, () => Promise<OpenedStore>][] = [['내장 PostgreSQL (PGlite)', openMemoryStore]];
if (serverUrl !== '') targets.push(['PostgreSQL 서버', openServer]);

describe.each(targets)('결과·이력 저장소 — %s', (_name, open) => {
	let opened: OpenedStore;

	beforeAll(async () => {
		opened = await open();
	}, 60_000);

	afterAll(async () => {
		await opened?.store.close();
	});

	it('처음 열 때 마이그레이션을 적용하고, 다시 해도 아무것도 하지 않는다', async () => {
		expect(opened.migrated).toEqual([1, 2]);
		const db = (opened.store as unknown as { db: Parameters<typeof migrate>[0] }).db;
		expect(await migrate(db)).toEqual([]);
		expect(await opened.store.version()).toMatch(/PostgreSQL/);
	});

	it('실행을 저장하고 그대로 다시 읽는다 (단계 순서·조건·경로·캡처 이름 포함)', async () => {
		const run = fakeRun('tc-2026-12-01T10-00-00', '2026-12-01T10:00:00.000Z', [
			fakeStep('Search!23', 'pass'),
			fakeStep('Search!7', 'fail', { shots: { 'ok-before': 'a.png', 'ok-after': 'b.png' } }),
			fakeStep('Search!3', 'needs-review', { layer: 'TV에서만 확인' }),
			fakeStep('Search!40', 'not-run', { screenshot: null, layer: '진입 경로 없음' })
		]);
		run.score = { file: 'QA.xlsx', labelled: 4, decided: 2, agree: 2, falsePass: [], falseFail: [] };
		await opened.store.saveRun(run);
		const back = await opened.store.getRun(run.id);
		expect(back).toEqual(run);
		expect(await opened.store.getRun('tc-없음')).toBeNull();
	});

	it('같은 실행을 다시 저장하면 단계까지 바꿔 쓴다 (실행 중 → 끝남)', async () => {
		const id = 'tc-2026-12-01T11-00-00';
		await opened.store.saveRun(
			fakeRun(id, '2026-12-01T11:00:00.000Z', [], { status: 'running', finishedAt: null, exitCode: null })
		);
		expect((await opened.store.runStatuses()).get(id)).toBe('running');
		await opened.store.saveRun(
			fakeRun(id, '2026-12-01T11:00:00.000Z', [fakeStep('Search!23', 'fail'), fakeStep('Search!7', 'fail')])
		);
		const back = await opened.store.getRun(id);
		expect(back?.status).toBe('done');
		expect(back?.steps.map((s) => s.key)).toEqual(['Search!23', 'Search!7']);
	});

	it('실행 목록: 최근부터, 판정 수·시간 합·시트·층별 수', async () => {
		await opened.store.saveRun(
			fakeRun(
				'tc-2026-12-02T09-00-00',
				'2026-12-02T09:00:00.000Z',
				[fakeStep('Search!23', 'pass'), fakeStep('Settings!5', 'not-run', { layer: '진입 경로 없음' })],
				{ target: 'device', source: 'cli' }
			)
		);
		const list = await opened.store.listRuns();
		expect(list.map((r) => r.id)).toEqual([
			'tc-2026-12-02T09-00-00',
			'tc-2026-12-01T11-00-00',
			'tc-2026-12-01T10-00-00'
		]);
		const [latest] = list;
		expect(latest).toMatchObject({
			target: 'device',
			source: 'cli',
			status: 'done',
			planned: 2,
			counts: { pass: 1, fail: 0, 'needs-review': 0, 'not-run': 1 },
			durationMs: 2000,
			sheets: ['Search', 'Settings'],
			layers: { Pass: 1, '진입 경로 없음': 1 }
		});
		const oldest = list[2];
		expect(oldest?.score?.agree).toBe(2);
		expect((await opened.store.listRuns({ limit: 1, offset: 1 })).map((r) => r.id)).toEqual([
			'tc-2026-12-01T11-00-00'
		]);
	});

	it('단계 이력: 같은 시트!행의 실행별 판정 (최근부터, 설명은 첫 줄)', async () => {
		const h = await opened.store.stepHistory('Search!23');
		expect(h.map((e) => [e.runId, e.status])).toEqual([
			['tc-2026-12-02T09-00-00', 'pass'],
			['tc-2026-12-01T11-00-00', 'fail'],
			['tc-2026-12-01T10-00-00', 'pass']
		]);
		expect(h[1]?.explanation).toBe('Search!23 설명');
		expect(await opened.store.stepHistory('Search!23', 1)).toHaveLength(1);
		expect(await opened.store.stepHistory('없음!1')).toEqual([]);
	});

	it('직전 실행 대비: 같은 단계를 가진 바로 앞의 끝난 실행과 비교, 없으면 처음', async () => {
		// 중지된 실행은 비교 대상이 아니다
		await opened.store.saveRun(
			fakeRun('tc-2026-12-02T08-00-00', '2026-12-02T08:00:00.000Z', [fakeStep('Search!23', 'fail')], {
				status: 'stopped'
			})
		);
		const changes = await opened.store.compareWithPrevious('tc-2026-12-02T09-00-00');
		expect(changes).toEqual([
			{
				key: 'Search!23',
				screen: '4.1',
				callout: '1',
				title: 'Search!23 제목',
				after: 'pass',
				before: 'fail',
				previousRunId: 'tc-2026-12-01T11-00-00',
				previousAt: '2026-12-01T11:00:00.000Z',
				previousTcFile: 'TC_test.xlsx'
			},
			{
				key: 'Settings!5',
				screen: '4.1',
				callout: '1',
				title: 'Settings!5 제목',
				after: 'not-run',
				before: null,
				previousRunId: null,
				previousAt: null,
				previousTcFile: null
			}
		]);
		expect(await opened.store.compareWithPrevious('tc-없음')).toEqual([]);
	});

	it('통계: 실행·단계 수, 처음·마지막 시각', async () => {
		const s = await opened.store.stats();
		expect(s.runs).toBe(4);
		expect(s.steps).toBe(9);
		expect(s.firstAt).toBe('2026-12-01T10:00:00.000Z');
		expect(s.lastAt).toBe('2026-12-02T09:00:00.000Z');
	});

	it('잘못된 판정 값은 DB가 막는다 (CHECK)', async () => {
		const bad = fakeRun('tc-2026-12-03T00-00-00', '2026-12-03T00:00:00.000Z', [
			fakeStep('Search!1', 'pass', { status: 'maybe' as never })
		]);
		await expect(opened.store.saveRun(bad)).rejects.toThrow();
		// 묶음 실행이라 실행 줄도 남지 않는다
		expect(await opened.store.getRun(bad.id)).toBeNull();
	});
	it('코드·AI 교차 확인을 저장하고 다시 읽는다 (단계 이력에 일치 여부)', async () => {
		const cross = {
			status: 'disagree' as const,
			model: 'gemma4:e4b',
			counts: { agree: 0, disagree: 1, uncertain: 0, skipped: 0, opinions: 0 },
			changed: false,
			codeStatus: 'pass' as const,
			items: [{ clause: '조건', mode: 'shadow', code: 'pass', ai: { verdict: 'fail', confidence: 0.8 } }]
		};
		const run = fakeRun('tc-2026-11-30T10-00-00', '2026-11-30T10:00:00.000Z', [
			fakeStep('Cross!1', 'pass', { cross }),
			fakeStep('Cross!2', 'pass')
		]);
		run.cross = {
			model: 'gemma4:e4b',
			connected: true,
			error: null,
			onDisagree: 'mark',
			asked: 1,
			planned: 1,
			agree: 0,
			disagree: 1,
			uncertain: 0,
			changed: [],
			ms: 2000
		};
		await opened.store.saveRun(run);
		expect(await opened.store.getRun(run.id)).toEqual(run);
		expect((await opened.store.stepHistory('Cross!1'))[0]?.cross).toBe('disagree');
		expect((await opened.store.stepHistory('Cross!2'))[0]?.cross).toBeNull();
		const listed = (await opened.store.listRuns({ limit: 500 })).find((r) => r.id === run.id);
		expect(listed?.cross?.disagree).toBe(1);
	});
});
