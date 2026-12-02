/**
 * 결과·이력 저장소 (SQL). PostgreSQL 서버와 내장 PostgreSQL(PGlite)에서 같은 SQL로 돈다.
 */
import { firstLine, toIso } from './record';
import type { SqlClient } from './sql';
import { STEP_STATUSES } from './types';
import type {
	PlannedStep,
	ResultStore,
	RunRecord,
	RunSource,
	RunStatus,
	RunSummary,
	RunTarget,
	StatusCounts,
	StepChange,
	StepHistoryEntry,
	StepRecord,
	StepStatus,
	CrossStatus,
	RunCrossSummary,
	StepCrossRecord,
	StoreStats,
	TruthScore
} from './types';

interface RunRow {
	id: string;
	tc_file: string;
	tc_path: string | null;
	app_url: string;
	target: RunTarget;
	source: RunSource;
	status: RunStatus;
	started_at: Date | string;
	finished_at: Date | string | null;
	exit_code: number | null;
	planned: PlannedStep[] | null;
	score: TruthScore | null;
	cross_summary: RunCrossSummary | null;
}

interface StepRow {
	key: string;
	sheet: string;
	row_no: number;
	tc_id: string | null;
	title: string | null;
	screen: string;
	callout: string | null;
	status: StepStatus;
	explanation: string;
	basis: string;
	layer: string | null;
	duration_ms: number;
	screenshot: string | null;
	clauses: unknown[];
	trail: unknown[];
	shots: Record<string, string> | null;
	cross_check: StepCrossRecord | null;
}

/** 목록·비교에서 한 번에 읽는 최대 실행 수 */
const MAX_LIST = 500;

const json = (v: unknown): string | null => (v === null || v === undefined ? null : JSON.stringify(v));

/** jsonb는 드라이버가 객체로 주지만, 문자열로 오면 풀어 준다 */
function parsed<T>(v: unknown): T {
	return (typeof v === 'string' ? JSON.parse(v) : v) as T;
}

function clampLimit(n: number | undefined, fallback: number): number {
	if (n === undefined || !Number.isFinite(n)) return fallback;
	return Math.max(1, Math.min(MAX_LIST, Math.floor(n)));
}

export class SqlStore implements ResultStore {
	constructor(
		private readonly db: SqlClient,
		readonly kind: 'postgres' | 'pglite'
	) {}

	async saveRun(run: RunRecord): Promise<void> {
		await this.db.transaction(async (tx) => {
			await tx.query(
				`INSERT INTO runs (id, tc_file, tc_path, app_url, target, source, status, started_at, finished_at, exit_code, planned, score, cross_summary, saved_at)
				 VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11::jsonb, $12::jsonb, $13::jsonb, now())
				 ON CONFLICT (id) DO UPDATE SET
					tc_file = EXCLUDED.tc_file, tc_path = EXCLUDED.tc_path, app_url = EXCLUDED.app_url,
					target = EXCLUDED.target, source = EXCLUDED.source, status = EXCLUDED.status,
					started_at = EXCLUDED.started_at, finished_at = EXCLUDED.finished_at, exit_code = EXCLUDED.exit_code,
					planned = EXCLUDED.planned, score = EXCLUDED.score, cross_summary = EXCLUDED.cross_summary, saved_at = now()`,
				[
					run.id,
					run.tcFile,
					run.tcPath,
					run.url,
					run.target,
					run.source,
					run.status,
					run.startedAt,
					run.finishedAt,
					run.exitCode,
					json(run.planned),
					json(run.score),
					json(run.cross)
				]
			);
			await tx.query('DELETE FROM run_steps WHERE run_id = $1', [run.id]);
			for (const [ord, s] of run.steps.entries()) {
				await tx.query(
					`INSERT INTO run_steps (run_id, key, ord, sheet, row_no, tc_id, title, screen, callout, status, explanation, basis, layer, duration_ms, screenshot, clauses, trail, shots, cross_check, cross_status)
					 VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16::jsonb, $17::jsonb, $18::jsonb, $19::jsonb, $20)`,
					[
						run.id,
						s.key,
						ord,
						s.sheet,
						s.row,
						s.tcId,
						s.title,
						s.screen,
						s.callout,
						s.status,
						s.explanation,
						s.basis,
						s.layer,
						Math.max(0, Math.round(s.ms)),
						s.screenshot,
						json(s.clauses) ?? '[]',
						json(s.trail) ?? '[]',
						json(s.shots),
						json(s.cross),
						s.cross?.status ?? null
					]
				);
			}
		});
	}

	async getRun(id: string): Promise<RunRecord | null> {
		const [row] = await this.db.query<RunRow>('SELECT * FROM runs WHERE id = $1', [id]);
		if (row === undefined) return null;
		const steps = await this.db.query<StepRow>('SELECT * FROM run_steps WHERE run_id = $1 ORDER BY ord', [id]);
		return {
			id: row.id,
			tcFile: row.tc_file,
			tcPath: row.tc_path,
			url: row.app_url,
			target: row.target,
			source: row.source,
			status: row.status,
			startedAt: toIso(row.started_at) ?? '',
			finishedAt: toIso(row.finished_at),
			exitCode: row.exit_code,
			planned: parsed<PlannedStep[] | null>(row.planned),
			score: parsed<TruthScore | null>(row.score),
			cross: parsed<RunCrossSummary | null>(row.cross_summary) ?? null,
			steps: steps.map((s): StepRecord => ({
				key: s.key,
				sheet: s.sheet,
				row: Number(s.row_no),
				tcId: s.tc_id,
				title: s.title,
				screen: s.screen,
				callout: s.callout,
				status: s.status,
				explanation: s.explanation,
				basis: s.basis,
				layer: s.layer,
				ms: Number(s.duration_ms),
				screenshot: s.screenshot,
				clauses: parsed<unknown[]>(s.clauses),
				trail: parsed<unknown[]>(s.trail),
				shots: parsed<Record<string, string> | null>(s.shots),
				cross: parsed<StepCrossRecord | null>(s.cross_check) ?? null
			}))
		};
	}

	async listRuns(options: { limit?: number; offset?: number } = {}): Promise<RunSummary[]> {
		const limit = clampLimit(options.limit, 50);
		const offset = Math.max(0, Math.floor(options.offset ?? 0));
		const rows = await this.db.query<
			RunRow & {
				pass: number;
				fail: number;
				review: number;
				not_run: number;
				total: number;
				ms: number | string;
				sheets: string[] | null;
			}
		>(
			`SELECT r.*, c.*
			 FROM runs r
			 LEFT JOIN LATERAL (
				SELECT count(*) FILTER (WHERE s.status = 'pass')::int AS pass,
				       count(*) FILTER (WHERE s.status = 'fail')::int AS fail,
				       count(*) FILTER (WHERE s.status = 'needs-review')::int AS review,
				       count(*) FILTER (WHERE s.status = 'not-run')::int AS not_run,
				       count(*)::int AS total,
				       coalesce(sum(s.duration_ms), 0)::bigint AS ms,
				       array_agg(DISTINCT s.sheet ORDER BY s.sheet) FILTER (WHERE s.sheet IS NOT NULL) AS sheets
				FROM run_steps s WHERE s.run_id = r.id
			 ) c ON true
			 ORDER BY r.started_at DESC, r.id DESC
			 LIMIT $1 OFFSET $2`,
			[limit, offset]
		);
		const layers = new Map<string, Record<string, number>>();
		if (rows.length > 0) {
			const ids = rows.map((r) => r.id);
			const counted = await this.db.query<{ run_id: string; layer: string; n: number }>(
				`SELECT run_id, layer, count(*)::int AS n FROM run_steps
				 WHERE run_id = ANY($1::text[]) AND layer IS NOT NULL
				 GROUP BY run_id, layer ORDER BY run_id, layer`,
				[ids]
			);
			for (const c of counted) layers.set(c.run_id, { ...layers.get(c.run_id), [c.layer]: Number(c.n) });
		}
		return rows.map((r): RunSummary => {
			const counts: StatusCounts = {
				pass: Number(r.pass ?? 0),
				fail: Number(r.fail ?? 0),
				'needs-review': Number(r.review ?? 0),
				'not-run': Number(r.not_run ?? 0)
			};
			const planned = parsed<PlannedStep[] | null>(r.planned);
			return {
				id: r.id,
				tcFile: r.tc_file,
				url: r.app_url,
				target: r.target,
				source: r.source,
				status: r.status,
				startedAt: toIso(r.started_at) ?? '',
				finishedAt: toIso(r.finished_at),
				planned: Math.max(planned?.length ?? 0, Number(r.total ?? 0)),
				counts,
				durationMs: Number(r.ms ?? 0),
				sheets: r.sheets ?? [],
				layers: layers.get(r.id) ?? {},
				score: parsed<TruthScore | null>(r.score),
				cross: parsed<RunCrossSummary | null>(r.cross_summary) ?? null
			};
		});
	}

	async runStatuses(): Promise<Map<string, RunStatus>> {
		const rows = await this.db.query<{ id: string; status: RunStatus }>('SELECT id, status FROM runs');
		return new Map(rows.map((r) => [r.id, r.status]));
	}

	async stepHistory(key: string, limit?: number): Promise<StepHistoryEntry[]> {
		const rows = await this.db.query<{
			run_id: string;
			started_at: Date | string;
			tc_file: string;
			target: RunTarget;
			status: StepStatus;
			layer: string | null;
			explanation: string;
			cross_status: CrossStatus | null;
		}>(
			`SELECT s.run_id, r.started_at, r.tc_file, r.target, s.status, s.layer, s.explanation, s.cross_status
			 FROM run_steps s JOIN runs r ON r.id = s.run_id
			 WHERE s.key = $1
			 ORDER BY r.started_at DESC, r.id DESC
			 LIMIT $2`,
			[key, clampLimit(limit, 30)]
		);
		return rows.map((r) => ({
			runId: r.run_id,
			startedAt: toIso(r.started_at) ?? '',
			tcFile: r.tc_file,
			target: r.target,
			status: r.status,
			layer: r.layer,
			explanation: firstLine(r.explanation),
			cross: r.cross_status ?? null
		}));
	}

	async compareWithPrevious(runId: string): Promise<StepChange[]> {
		const rows = await this.db.query<{
			key: string;
			screen: string;
			callout: string | null;
			title: string | null;
			after: StepStatus;
			before: StepStatus | null;
			prev_run: string | null;
			prev_at: Date | string | null;
			prev_tc: string | null;
		}>(
			`SELECT s.key, s.screen, s.callout, s.title, s.status AS after,
			        p.status AS before, p.run_id AS prev_run, p.started_at AS prev_at, p.tc_file AS prev_tc
			 FROM run_steps s
			 JOIN runs r ON r.id = s.run_id
			 LEFT JOIN LATERAL (
				SELECT ps.status, ps.run_id, pr.started_at, pr.tc_file
				FROM run_steps ps JOIN runs pr ON pr.id = ps.run_id
				WHERE ps.key = s.key AND pr.status = 'done'
				  AND (pr.started_at < r.started_at OR (pr.started_at = r.started_at AND pr.id < r.id))
				ORDER BY pr.started_at DESC, pr.id DESC
				LIMIT 1
			 ) p ON true
			 WHERE s.run_id = $1
			 ORDER BY s.ord`,
			[runId]
		);
		return rows.map((r) => ({
			key: r.key,
			screen: r.screen,
			callout: r.callout,
			title: r.title,
			after: r.after,
			before: r.before,
			previousRunId: r.prev_run,
			previousAt: toIso(r.prev_at),
			previousTcFile: r.prev_tc
		}));
	}

	async stats(): Promise<StoreStats> {
		const [r] = await this.db.query<{
			runs: number;
			steps: number;
			first_at: Date | string | null;
			last_at: Date | string | null;
		}>(
			`SELECT (SELECT count(*)::int FROM runs) AS runs,
			        (SELECT count(*)::int FROM run_steps) AS steps,
			        (SELECT min(started_at) FROM runs) AS first_at,
			        (SELECT max(started_at) FROM runs) AS last_at`
		);
		return {
			runs: Number(r?.runs ?? 0),
			steps: Number(r?.steps ?? 0),
			firstAt: toIso(r?.first_at ?? null),
			lastAt: toIso(r?.last_at ?? null)
		};
	}

	async version(): Promise<string> {
		const [r] = await this.db.query<{ v: string }>('SELECT version() AS v');
		return r?.v ?? '';
	}

	close(): Promise<void> {
		return this.db.close();
	}
}

/** 단계 판정 수 (순수 함수) */
export function countStatuses(steps: readonly { status: StepStatus }[]): StatusCounts {
	const c = Object.fromEntries(STEP_STATUSES.map((s) => [s, 0])) as StatusCounts;
	for (const s of steps) c[s.status]++;
	return c;
}
