/**
 * 저장소 열기 (부수 효과: DB 연결). 연결한 뒤 마이그레이션을 적용한다.
 * 드라이버는 정적으로 가져온다: 웹 서버(Vite 설정)가 설정을 읽은 뒤에는 동적 import를 쓸 수 없다.
 */
import { mkdir } from 'node:fs/promises';
import { dirname, isAbsolute, resolve } from 'node:path';
import { PGlite } from '@electric-sql/pglite';
import pg from 'pg';
import { describeDb, parseDatabaseUrl } from './config';
import type { DbConfig } from './config';
import { migrate } from './migrations';
import { pgClient, pgliteClient } from './sql';
import type { SqlClient } from './sql';
import { SqlStore } from './store';

export interface OpenOptions {
	/** pglite 데이터 폴더가 상대 경로일 때 기준 (저장소 루트) */
	root?: string;
	/** PostgreSQL 서버 연결 기다림 (ms) */
	connectTimeoutMs?: number;
}

export const DEFAULT_OPEN_OPTIONS = { connectTimeoutMs: 3000 };

/** 처음 쓰는 PC에는 데이터 폴더의 상위(.data)가 없다 — PGlite는 마지막 폴더만 만든다 */
export async function prepareDataDir(dir: string): Promise<void> {
	await mkdir(dirname(dir), { recursive: true });
}

async function client(config: DbConfig, options: OpenOptions): Promise<SqlClient> {
	if (config.kind === 'postgres') {
		const pool = new pg.Pool({
			connectionString: config.url,
			connectionTimeoutMillis: options.connectTimeoutMs ?? DEFAULT_OPEN_OPTIONS.connectTimeoutMs,
			max: 4
		});
		// 쉬는 연결이 끊겨도 프로세스가 죽지 않게 (다음 요청에서 다시 연결)
		pool.on('error', () => undefined);
		return pgClient(pool);
	}
	const dir =
		config.dir === null
			? undefined
			: isAbsolute(config.dir)
				? config.dir
				: resolve(options.root ?? '.', config.dir);
	if (dir !== undefined) await prepareDataDir(dir);
	const db = dir === undefined ? new PGlite() : new PGlite(dir);
	await db.waitReady;
	return pgliteClient(db);
}

export interface OpenedStore {
	store: SqlStore;
	config: DbConfig;
	/** 화면·로그용 위치 (비밀번호 없이) */
	where: string;
	/** 이번에 새로 적용한 마이그레이션 번호 */
	migrated: number[];
}

export async function openStore(config: DbConfig, options: OpenOptions = {}): Promise<OpenedStore> {
	const db = await client(config, options);
	try {
		const migrated = await migrate(db);
		return { store: new SqlStore(db, config.kind), config, where: describeDb(config), migrated };
	} catch (e) {
		await db.close().catch(() => undefined);
		throw e;
	}
}

/** 환경 변수 DATABASE_URL로 연다. 설정이 없으면 null (DB 끔) */
export async function openStoreFromEnv(
	env: Record<string, string | undefined> = process.env,
	options: OpenOptions = {}
): Promise<OpenedStore | null> {
	const config = parseDatabaseUrl(env['DATABASE_URL']);
	return config === null ? null : openStore(config, options);
}
