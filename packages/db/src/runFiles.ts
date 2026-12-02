/**
 * 실행 폴더(spikes/p0-8-e2e/out/tc-*)의 파일을 읽어 저장소에 넣는다 (부수 효과: 파일 읽기, DB 쓰기).
 * 어떤 폴더를 넣을지 고르는 것은 순수 함수(runsToImport).
 */
import { existsSync } from 'node:fs';
import { readFile, readdir, stat } from 'node:fs/promises';
import { join } from 'node:path';
import { isRunId, runRecordFromFiles } from './record';
import type { RunMeta } from './record';
import type { ResultStore, RunRecord, RunStatus } from './types';

export const RESULT_FILE = 'result.json';
export const PROGRESS_FILE = 'progress.json';

async function readJson(path: string): Promise<unknown> {
	try {
		return JSON.parse(await readFile(path, 'utf8')) as unknown;
	} catch {
		return null;
	}
}

/** 실행 폴더 하나 → 실행 기록 (읽을 것이 없으면 null) */
export async function readRunDir(dir: string, id: string, meta: RunMeta): Promise<RunRecord | null> {
	if (!isRunId(id) || !existsSync(dir)) return null;
	const [result, progress, info] = await Promise.all([
		readJson(join(dir, RESULT_FILE)),
		readJson(join(dir, PROGRESS_FILE)),
		stat(dir)
	]);
	return runRecordFromFiles(
		{ id, result, progress },
		{
			...meta,
			startedAt: meta.startedAt ?? info.birthtime.toISOString(),
			finishedAt: meta.finishedAt ?? info.mtime.toISOString()
		}
	);
}

/**
 * 저장소에 넣을 실행 폴더: 아직 없거나, 저장소에는 '실행 중'인데 지금 실행 중인 것이 아닌 폴더 (끝난 뒤 다시 넣음).
 * 지금 이 서버가 실행 중인 폴더(skip)는 끝날 때 따로 넣는다. 이름순(= 시간순)
 */
export function runsToImport(
	names: readonly string[],
	saved: ReadonlyMap<string, RunStatus>,
	skip: string | null = null
): string[] {
	return names
		.filter((n) => isRunId(n) && n !== skip)
		.filter((n) => {
			const s = saved.get(n);
			return s === undefined || s === 'running';
		})
		.sort();
}

export interface SyncResult {
	/** 새로 넣거나 고친 실행 */
	saved: string[];
	/** 아직 실행 중이라 넣지 않은 실행 (명령줄 실행 등) */
	running: string[];
}

/**
 * 실행 폴더들을 저장소와 맞춘다. 명령줄로 돌린 실행(source: cli)도 여기서 들어간다.
 * 아직 끝나지 않은 실행은 넣지 않는다 (끝난 뒤 다음 맞추기에서)
 */
export async function syncRunDirs(
	store: ResultStore,
	outDir: string,
	options: { skip?: string | null; source?: RunMeta['source'] } = {}
): Promise<SyncResult> {
	if (!existsSync(outDir)) return { saved: [], running: [] };
	const names = (await readdir(outDir)).filter(isRunId);
	const saved = await store.runStatuses();
	const todo = runsToImport(names, saved, options.skip ?? null);
	const out: SyncResult = { saved: [], running: [] };
	for (const id of todo) {
		// 이미 '실행 중'으로 저장된 실행은 처음 저장한 쪽(웹·명령줄)을 그대로 둔다
		const before = saved.has(id) ? await store.getRun(id) : null;
		const record = await readRunDir(join(outDir, id), id, {
			source: before?.source ?? options.source ?? 'cli',
			target: before?.target ?? null
		});
		if (record === null) continue;
		if (record.status === 'running') {
			out.running.push(id);
			continue;
		}
		await store.saveRun(record);
		out.saved.push(id);
	}
	return out;
}
