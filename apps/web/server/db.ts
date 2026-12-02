/**
 * 결과·이력 DB 연결 (PostgreSQL, @auto-qa/db). 웹 서버가 검수를 시작·끝낼 때 저장하고, 명령줄로 돌린 실행 폴더도 맞춰 넣는다.
 * DB가 꺼져 있거나 연결이 안 되면 검수·결과 화면은 파일만으로 그대로 돈다 (DB 오류가 검수를 막지 않는다).
 */
import { join } from 'node:path';
import { openStore, parseDatabaseUrl, readRunDir, syncRunDirs } from '@auto-qa/db';
import type { DbConfig, OpenedStore, ResultStore, RunRecord, RunSource, RunTarget } from '@auto-qa/db';

export interface DbStatus {
	/** DATABASE_URL이 있음 */
	enabled: boolean;
	connected: boolean;
	kind: 'postgres' | 'pglite' | null;
	/** 위치 (비밀번호 없이) */
	where: string | null;
	version: string | null;
	error: string | null;
	runs: number;
	steps: number;
	lastAt: string | null;
}

export interface DbLinkOptions {
	/** 연결에 실패한 뒤 다시 해 보기까지 (ms) */
	retryMs: number;
	/** 실행 폴더 맞추기 최소 간격 (ms) */
	syncMs: number;
}

export const DEFAULT_DB_LINK_OPTIONS: DbLinkOptions = { retryMs: 10_000, syncMs: 3000 };

export class DbLink {
	private opened: OpenedStore | null = null;
	private opening: Promise<OpenedStore | null> | null = null;
	private error: string | null = null;
	private failedAt = Number.NEGATIVE_INFINITY;
	private syncedAt = Number.NEGATIVE_INFINITY;
	private syncing: Promise<void> | null = null;
	private config: DbConfig | null = null;

	constructor(
		private readonly root: string,
		private readonly outDir: string,
		private readonly env: Record<string, string | undefined> = process.env,
		private readonly options: DbLinkOptions = DEFAULT_DB_LINK_OPTIONS,
		private readonly now: () => number = Date.now
	) {}

	get enabled(): boolean {
		return (this.env['DATABASE_URL'] ?? '').trim() !== '';
	}

	/** 연결된 DB 위치 (비밀번호 없이). 연결 전이면 null */
	get where(): string | null {
		return this.opened?.where ?? null;
	}

	/** 저장소 (꺼져 있거나 연결 실패면 null — 잠시 뒤 다시 해 본다) */
	async store(): Promise<ResultStore | null> {
		if (this.opened !== null) return this.opened.store;
		if (!this.enabled) return null;
		if (this.opening !== null) return (await this.opening)?.store ?? null;
		if (this.now() - this.failedAt < this.options.retryMs) return null;
		this.opening = (async () => {
			try {
				this.config = parseDatabaseUrl(this.env['DATABASE_URL']);
				if (this.config === null) return null;
				this.opened = await openStore(this.config, { root: this.root });
				this.error = null;
				if (this.opened.migrated.length > 0)
					console.log(`[db] ${this.opened.where}: 마이그레이션 ${this.opened.migrated.join(', ')} 적용`);
				return this.opened;
			} catch (e) {
				this.failedAt = this.now();
				this.error = e instanceof Error ? e.message : String(e);
				console.warn(`[db] 연결 안 됨 — 결과는 파일에만 둡니다: ${this.error}`);
				return null;
			} finally {
				this.opening = null;
			}
		})();
		return (await this.opening)?.store ?? null;
	}

	/** 저장 중 오류 (연결 끊김 등): 다음 요청에서 다시 연결 */
	private async fail(e: unknown): Promise<void> {
		this.error = e instanceof Error ? e.message : String(e);
		console.warn(`[db] 저장·읽기 오류: ${this.error}`);
		const old = this.opened;
		this.opened = null;
		this.failedAt = this.now();
		await old?.store.close().catch(() => undefined);
	}

	/** DB 작업 하나. DB가 없거나 실패하면 fallback */
	async use<T>(fn: (store: ResultStore) => Promise<T>, fallback: T): Promise<T> {
		const store = await this.store();
		if (store === null) return fallback;
		try {
			return await fn(store);
		} catch (e) {
			await this.fail(e);
			return fallback;
		}
	}

	/** 웹에서 시작한 검수: 시작하자마자 '실행 중'으로 남긴다 */
	async started(run: {
		id: string;
		tcFile: string;
		tcPath: string;
		url: string;
		target: RunTarget;
		startedAt: string;
	}): Promise<void> {
		const record: RunRecord = {
			...run,
			source: 'web',
			status: 'running',
			finishedAt: null,
			exitCode: null,
			planned: null,
			steps: [],
			score: null,
			cross: null
		};
		await this.use((s) => s.saveRun(record), undefined);
	}

	/** 실행 폴더 하나를 읽어 저장 (검수가 끝났을 때) */
	async saveRunDir(
		id: string,
		meta: { source: RunSource; exitCode: number | null; target: RunTarget }
	): Promise<void> {
		const finishedAt = new Date(this.now()).toISOString();
		const record = await readRunDir(join(this.outDir, id), id, meta);
		await this.use(async (s) => {
			// 진행 파일도 남기기 전에 끝났으면(TC 파일 오류 등) 시작할 때 남긴 줄을 중지로
			const base = record ?? (await s.getRun(id));
			if (base === null) return;
			// 프로세스가 끝났으면 진행 파일이 '실행 중'이어도 끝난 것 (강제 종료로 마지막 쓰기를 못 함)
			const fixed: RunRecord =
				base.status === 'running' ? { ...base, status: 'stopped', finishedAt, exitCode: meta.exitCode } : base;
			await s.saveRun(fixed);
		}, undefined);
	}

	/** 실행 폴더(명령줄 실행 포함)를 DB와 맞춘다. 최소 간격 안이면 건너뛴다 (force면 바로) */
	async sync(skip: string | null, force = false): Promise<void> {
		if (!this.enabled) return;
		if (this.syncing !== null) return this.syncing;
		if (!force && this.now() - this.syncedAt < this.options.syncMs) return;
		this.syncing = (async () => {
			this.syncedAt = this.now();
			const r = await this.use((s) => syncRunDirs(s, this.outDir, { skip, source: 'cli' }), null);
			if (r !== null && r.saved.length > 0)
				console.log(`[db] 실행 ${r.saved.length}개 저장: ${r.saved.join(', ')}`);
		})();
		try {
			await this.syncing;
		} finally {
			this.syncing = null;
		}
	}

	async status(): Promise<DbStatus> {
		const base: DbStatus = {
			enabled: this.enabled,
			connected: false,
			kind: null,
			where: null,
			version: null,
			error: null,
			runs: 0,
			steps: 0,
			lastAt: null
		};
		if (!this.enabled) return base;
		const store = await this.store();
		const out = await this.use(async (s) => {
			const [stats, version] = await Promise.all([s.stats(), s.version()]);
			return {
				...base,
				connected: true,
				kind: s.kind,
				where: this.opened?.where ?? null,
				version,
				runs: stats.runs,
				steps: stats.steps,
				lastAt: stats.lastAt
			};
		}, null);
		return out ?? { ...base, kind: store?.kind ?? this.config?.kind ?? null, error: this.error };
	}

	async close(): Promise<void> {
		await this.opened?.store.close().catch(() => undefined);
		this.opened = null;
	}
}
