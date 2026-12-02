import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { PROGRESS_FORMAT, RESULT_FORMAT } from './record';
import { runsToImport, syncRunDirs } from './runFiles';
import { openMemoryStore } from './testing';
import type { OpenedStore } from './open';

describe('runsToImport', () => {
	it('저장소에 없거나 실행 중으로 남은 폴더만, 지금 실행 중인 폴더는 빼고 시간순', () => {
		const saved = new Map([
			['tc-2', 'done' as const],
			['tc-3', 'running' as const],
			['tc-4', 'stopped' as const]
		]);
		expect(runsToImport(['tc-5', 'tc-1', 'tc-2', 'tc-3', 'tc-4', 'auto-1', 'tc-6'], saved, 'tc-6')).toEqual([
			'tc-1',
			'tc-3',
			'tc-5'
		]);
	});
});

describe('syncRunDirs', () => {
	let dir: string;
	let opened: OpenedStore;

	const write = async (id: string, files: Record<string, unknown>): Promise<void> => {
		await mkdir(join(dir, id), { recursive: true });
		for (const [name, body] of Object.entries(files)) await writeFile(join(dir, id, name), JSON.stringify(body));
	};
	const step = { key: 'Search!23', sheet: 'Search', row: 23, screen: '4.1', status: 'pass', explanation: '' };
	const progress = (stage: string) => ({
		format: PROGRESS_FORMAT,
		tc: 'TC.xlsx',
		tcPath: 'C:/TC.xlsx',
		url: 'http://localhost:8091',
		startedAt: '2026-12-02T01:00:00Z',
		updatedAt: '2026-12-02T01:01:00Z',
		planned: [],
		steps: [step],
		stage,
		finished: stage === 'done'
	});

	beforeAll(async () => {
		dir = await mkdtemp(join(tmpdir(), 'auto-qa-db-'));
		opened = await openMemoryStore();
		await write('tc-2026-12-02T01-00-00', {
			'result.json': { format: RESULT_FORMAT, tc: 'TC.xlsx', url: '', steps: [step] },
			'progress.json': progress('done')
		});
		await write('tc-2026-12-02T02-00-00', { 'progress.json': progress('running') });
		await write('tc-2026-12-02T03-00-00', { 'progress.json': progress('done') });
		await write('auto-2026-12-02T00-00-00', { 'progress.json': progress('done') });
	}, 60_000);

	afterAll(async () => {
		await opened?.store.close();
		await rm(dir, { recursive: true, force: true });
	});

	it('끝난 실행 폴더를 넣고, 실행 중인 것은 남긴다. 다시 맞추면 새로 넣을 것이 없다', async () => {
		const first = await syncRunDirs(opened.store, dir);
		expect(first).toEqual({
			saved: ['tc-2026-12-02T01-00-00', 'tc-2026-12-02T03-00-00'],
			running: ['tc-2026-12-02T02-00-00']
		});
		const runs = await opened.store.listRuns();
		expect(runs.map((r) => [r.id, r.status, r.source])).toEqual([
			['tc-2026-12-02T03-00-00', 'stopped', 'cli'],
			['tc-2026-12-02T01-00-00', 'done', 'cli']
		]);
		expect(await syncRunDirs(opened.store, dir)).toEqual({ saved: [], running: ['tc-2026-12-02T02-00-00'] });
	});

	it('웹에서 실행 중으로 저장해 둔 실행이 끝나면 다시 넣되 처음 저장한 쪽(web)을 둔다', async () => {
		const id = 'tc-2026-12-02T02-00-00';
		const before = await opened.store.getRun('tc-2026-12-02T01-00-00');
		if (before === null) throw new Error('앞 테스트');
		await opened.store.saveRun({ ...before, id, status: 'running', source: 'web', target: 'device', steps: [] });
		await write(id, {
			'result.json': { format: RESULT_FORMAT, tc: 'TC.xlsx', url: '', steps: [step] },
			'progress.json': progress('done')
		});
		expect((await syncRunDirs(opened.store, dir)).saved).toEqual([id]);
		expect(await opened.store.getRun(id)).toMatchObject({ status: 'done', source: 'web', target: 'device' });
	});

	it('폴더가 없으면 아무것도 하지 않는다', async () => {
		expect(await syncRunDirs(opened.store, join(dir, '없음'))).toEqual({ saved: [], running: [] });
	});
});
