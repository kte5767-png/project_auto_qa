/**
 * 스키마 마이그레이션. 번호 순서대로 한 번씩만 적용한다 (schema_migrations에 기록).
 * 이미 적용한 마이그레이션은 고치지 말고 새 번호를 더한다.
 */
import type { SqlClient } from './sql';

export interface Migration {
	version: number;
	name: string;
	sql: string;
}

export const MIGRATIONS: readonly Migration[] = [
	{
		version: 1,
		name: '실행·단계 판정',
		sql: `
CREATE TABLE runs (
	id text PRIMARY KEY,
	tc_file text NOT NULL,
	tc_path text,
	app_url text NOT NULL DEFAULT '',
	target text NOT NULL DEFAULT 'browser' CHECK (target IN ('browser', 'device')),
	source text NOT NULL DEFAULT 'web' CHECK (source IN ('web', 'cli')),
	status text NOT NULL CHECK (status IN ('running', 'done', 'stopped')),
	started_at timestamptz NOT NULL,
	finished_at timestamptz,
	exit_code integer,
	planned jsonb,
	score jsonb,
	saved_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX runs_started_idx ON runs (started_at DESC, id DESC);

CREATE TABLE run_steps (
	run_id text NOT NULL REFERENCES runs (id) ON DELETE CASCADE,
	key text NOT NULL,
	ord integer NOT NULL,
	sheet text NOT NULL,
	row_no integer NOT NULL,
	tc_id text,
	title text,
	screen text NOT NULL,
	callout text,
	status text NOT NULL CHECK (status IN ('pass', 'fail', 'needs-review', 'not-run')),
	explanation text NOT NULL DEFAULT '',
	basis text NOT NULL DEFAULT '',
	layer text,
	duration_ms integer NOT NULL DEFAULT 0,
	screenshot text,
	clauses jsonb NOT NULL DEFAULT '[]'::jsonb,
	trail jsonb NOT NULL DEFAULT '[]'::jsonb,
	shots jsonb,
	PRIMARY KEY (run_id, key)
);
CREATE INDEX run_steps_key_idx ON run_steps (key);
`
	},
	{
		version: 2,
		name: '코드·AI 교차 확인',
		sql: `
ALTER TABLE runs ADD COLUMN cross_summary jsonb;
ALTER TABLE run_steps ADD COLUMN cross_check jsonb;
ALTER TABLE run_steps ADD COLUMN cross_status text CHECK (cross_status IN ('agree', 'disagree', 'uncertain', 'not-checked'));
`
	}
];

/** 여러 프로세스가 동시에 마이그레이션하지 않게 잡는 자물쇠 번호 (아무 고정 값) */
const LOCK_ID = 7_411_002;

/** 적용하지 않은 마이그레이션을 순서대로 적용하고, 새로 적용한 번호를 돌려준다 */
export async function migrate(db: SqlClient, migrations: readonly Migration[] = MIGRATIONS): Promise<number[]> {
	await db.exec(
		`CREATE TABLE IF NOT EXISTS schema_migrations (
			version integer PRIMARY KEY,
			name text NOT NULL,
			applied_at timestamptz NOT NULL DEFAULT now()
		)`
	);
	return db.transaction(async (tx) => {
		await tx.query('SELECT pg_advisory_xact_lock($1)', [LOCK_ID]);
		const done = new Set(
			(await tx.query<{ version: number }>('SELECT version FROM schema_migrations')).map((r) => Number(r.version))
		);
		const applied: number[] = [];
		for (const m of [...migrations].sort((a, b) => a.version - b.version)) {
			if (done.has(m.version)) continue;
			await tx.exec(m.sql);
			await tx.query('INSERT INTO schema_migrations (version, name) VALUES ($1, $2)', [m.version, m.name]);
			applied.push(m.version);
		}
		return applied;
	});
}
