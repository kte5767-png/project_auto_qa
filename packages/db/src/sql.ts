/**
 * SQL 실행 창구: PostgreSQL 서버(node-postgres)와 내장 PostgreSQL(PGlite)을 같은 모양으로 감싼다.
 * 저장소(SqlStore)는 이 창구만 보므로 두 경우에 같은 SQL이 돈다.
 */
import type { PGlite } from '@electric-sql/pglite';
import type { Pool, PoolClient } from 'pg';

export interface SqlRunner {
	/** 인자 있는 문장 하나 */
	query<T = Record<string, unknown>>(sql: string, params?: readonly unknown[]): Promise<T[]>;
	/** 인자 없는 여러 문장 (마이그레이션) */
	exec(sql: string): Promise<void>;
}

export interface SqlClient extends SqlRunner {
	/** 묶음 실행: 하나라도 실패하면 모두 되돌린다 */
	transaction<T>(fn: (tx: SqlRunner) => Promise<T>): Promise<T>;
	close(): Promise<void>;
}

function pgRunner(client: Pool | PoolClient): SqlRunner {
	return {
		async query<T>(sql: string, params: readonly unknown[] = []): Promise<T[]> {
			const r = await client.query(sql, params as unknown[]);
			return r.rows as T[];
		},
		async exec(sql: string): Promise<void> {
			await client.query(sql);
		}
	};
}

/** PostgreSQL 서버 (node-postgres 연결 묶음) */
export function pgClient(pool: Pool): SqlClient {
	return {
		...pgRunner(pool),
		async transaction<T>(fn: (tx: SqlRunner) => Promise<T>): Promise<T> {
			const conn = await pool.connect();
			try {
				await conn.query('BEGIN');
				const out = await fn(pgRunner(conn));
				await conn.query('COMMIT');
				return out;
			} catch (e) {
				await conn.query('ROLLBACK').catch(() => undefined);
				throw e;
			} finally {
				conn.release();
			}
		},
		close: () => pool.end()
	};
}

interface PgliteLike {
	query<T>(sql: string, params?: unknown[]): Promise<{ rows: T[] }>;
	exec(sql: string): Promise<unknown>;
}

function pgliteRunner(db: PgliteLike): SqlRunner {
	return {
		async query<T>(sql: string, params: readonly unknown[] = []): Promise<T[]> {
			return (await db.query<T>(sql, [...params])).rows;
		},
		async exec(sql: string): Promise<void> {
			await db.exec(sql);
		}
	};
}

/** 내장 PostgreSQL (PGlite: PostgreSQL을 WebAssembly로 빌드한 것, 데이터는 폴더에) */
export function pgliteClient(db: PGlite): SqlClient {
	return {
		...pgliteRunner(db),
		transaction: <T>(fn: (tx: SqlRunner) => Promise<T>): Promise<T> => db.transaction((tx) => fn(pgliteRunner(tx))),
		close: () => db.close()
	};
}
