import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { PROGRESS_FORMAT, RESULT_FORMAT } from '@auto-qa/db';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { DbLink } from './db';

const step = { key: 'Search!23', sheet: 'Search', row: 23, screen: '4.1', status: 'fail', explanation: '설명' };

describe('DbLink (웹 서버 ↔ 결과·이력 DB)', () => {
	let out: string;
	let link: DbLink;

	beforeAll(async () => {
		out = await mkdtemp(join(tmpdir(), 'auto-qa-web-db-'));
		link = new DbLink(out, out, { DATABASE_URL: 'pglite:memory' });
	});

	afterAll(async () => {
		await link?.close();
		await rm(out, { recursive: true, force: true });
	});

	it('웹에서 시작한 검수는 실행 중으로 남고, 끝나면 단계까지 저장된다', async () => {
		const id = 'tc-2026-12-02T05-00-00';
		await link.started({
			id,
			tcFile: 'TC.xlsx',
			tcPath: 'C:/TC.xlsx',
			url: 'http://localhost:8091',
			target: 'browser',
			startedAt: '2026-12-02T05:00:00.000Z'
		});
		const store = await link.store();
		expect((await store?.runStatuses())?.get(id)).toBe('running');

		await mkdir(join(out, id));
		await writeFile(
			join(out, id, 'result.json'),
			JSON.stringify({ format: RESULT_FORMAT, tc: 'TC.xlsx', url: '', steps: [step] })
		);
		await link.saveRunDir(id, { source: 'web', exitCode: 0, target: 'browser' });
		expect(await store?.getRun(id)).toMatchObject({ status: 'done', source: 'web', steps: [{ key: 'Search!23' }] });
	});

	it('프로세스가 끝났는데 진행 파일이 실행 중이면 중지로 저장한다 (강제 종료)', async () => {
		const id = 'tc-2026-12-02T06-00-00';
		await mkdir(join(out, id));
		await writeFile(
			join(out, id, 'progress.json'),
			JSON.stringify({ format: PROGRESS_FORMAT, tc: 'TC.xlsx', startedAt: '2026-12-02T06:00:00Z', steps: [step] })
		);
		await link.saveRunDir(id, { source: 'web', exitCode: 1, target: 'device' });
		const store = await link.store();
		expect(await store?.getRun(id)).toMatchObject({ status: 'stopped', exitCode: 1, target: 'device' });
	});

	it('진행 파일도 남기기 전에 끝난 검수(TC 파일 오류 등)는 실행 중으로 남지 않고 중지로 바뀐다', async () => {
		const id = 'tc-2026-12-02T06-30-00';
		await link.started({
			id,
			tcFile: '깨진.xlsx',
			tcPath: 'C:/깨진.xlsx',
			url: '',
			target: 'browser',
			startedAt: '2026-12-02T06:30:00.000Z'
		});
		await link.saveRunDir(id, { source: 'web', exitCode: 1, target: 'browser' });
		const store = await link.store();
		expect(await store?.getRun(id)).toMatchObject({ status: 'stopped', exitCode: 1, steps: [] });
	});

	it('명령줄로 돌린 실행 폴더도 맞춰 넣는다', async () => {
		const id = 'tc-2026-12-02T07-00-00';
		await mkdir(join(out, id));
		await writeFile(
			join(out, id, 'result.json'),
			JSON.stringify({ format: RESULT_FORMAT, tc: 'TC2.xlsx', url: '', steps: [{ ...step, status: 'pass' }] })
		);
		await link.sync(null, true);
		const store = await link.store();
		expect(await store?.getRun(id)).toMatchObject({ source: 'cli', status: 'done' });
		const changes = await store?.compareWithPrevious(id);
		expect(changes?.map((c) => [c.before, c.after])).toEqual([['fail', 'pass']]);
	});

	it('상태: 연결·위치·저장된 수', async () => {
		expect(await link.status()).toMatchObject({
			enabled: true,
			connected: true,
			kind: 'pglite',
			where: '내장 PostgreSQL (메모리)',
			runs: 4,
			steps: 3,
			error: null
		});
		expect(link.where).toBe('내장 PostgreSQL (메모리)');
	});

	it('DATABASE_URL이 없으면 끔, 다른 PC 주소면 연결하지 않고 오류를 알려 준다 (검수는 막지 않음)', async () => {
		const off = new DbLink(out, out, {});
		expect(await off.store()).toBeNull();
		expect(await off.status()).toMatchObject({ enabled: false, connected: false });
		await off.sync(null, true);

		const remote = new DbLink(out, out, { DATABASE_URL: 'postgresql://u:p@db.example.com/x' });
		expect(await remote.use(async () => 'DB', '파일')).toBe('파일');
		expect(await remote.status()).toMatchObject({
			enabled: true,
			connected: false,
			error: expect.stringMatching(/이 PC 안/)
		});
	});
});
