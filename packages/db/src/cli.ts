/**
 * 결과·이력 DB 명령 (저장소 루트의 .env에서 DATABASE_URL을 읽는다).
 *
 *   pnpm db:migrate                 # 표 만들기·고치기 (웹 화면도 열 때 알아서 함)
 *   pnpm db:status                  # 연결 확인, 저장된 실행·단계 수
 *   pnpm db:import [실행 폴더들의 위치]  # 명령줄로 돌린 실행(out/tc-*)을 DB에 넣기 (기본 spikes/p0-8-e2e/out)
 */
import { existsSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { openStoreFromEnv } from './open';
import { syncRunDirs } from './runFiles';

const ROOT = resolve(import.meta.dirname, '../../..');
const DEFAULT_OUT = join(ROOT, 'spikes/p0-8-e2e/out');

async function main(): Promise<void> {
	const envFile = join(ROOT, '.env');
	if (existsSync(envFile)) process.loadEnvFile(envFile);
	const [command = 'status', arg] = process.argv.slice(2);
	const opened = await openStoreFromEnv(process.env, { root: ROOT });
	if (opened === null) {
		console.error(
			'DATABASE_URL이 없습니다. 저장소 루트 .env에 넣어 주세요 (.env.example 참고):\n' +
				'  PostgreSQL 서버: DATABASE_URL=postgresql://autoqa:autoqa@localhost:5432/autoqa  (pnpm db:up)\n' +
				'  Docker 없이:     DATABASE_URL=pglite:./.data/pglite'
		);
		process.exitCode = 1;
		return;
	}
	const { store, where, migrated } = opened;
	try {
		console.log(`DB: ${where}`);
		console.log(`버전: ${await store.version()}`);
		if (migrated.length > 0) console.log(`마이그레이션 적용: ${migrated.join(', ')}`);
		if (command === 'import') {
			const out = resolve(arg ?? DEFAULT_OUT);
			const r = await syncRunDirs(store, out);
			console.log(`가져온 실행 ${r.saved.length}개${r.saved.length > 0 ? `: ${r.saved.join(', ')}` : ''}`);
			if (r.running.length > 0) console.log(`아직 실행 중이라 넣지 않음: ${r.running.join(', ')}`);
		} else if (command !== 'migrate' && command !== 'status') {
			throw new Error(`모르는 명령: ${command} (migrate | status | import)`);
		}
		const s = await store.stats();
		console.log(
			`저장된 실행 ${s.runs}개 · 단계 ${s.steps}개${s.firstAt === null ? '' : ` · ${s.firstAt} ~ ${s.lastAt ?? ''}`}`
		);
	} finally {
		await store.close();
	}
}

main().catch((e: unknown) => {
	console.error(e instanceof Error ? e.message : e);
	process.exitCode = 1;
});
