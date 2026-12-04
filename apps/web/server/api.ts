import { spawn } from 'node:child_process';
import type { ChildProcess } from 'node:child_process';
import { existsSync } from 'node:fs';
import { mkdir, readFile, readdir, stat, writeFile } from 'node:fs/promises';
import type { IncomingMessage, ServerResponse } from 'node:http';
import { basename, extname, join, relative, resolve, sep } from 'node:path';
import { normalize, readWorkbook, suggestProfile } from '@auto-qa/tc';
import JSZip from 'jszip';
import type { Plugin } from 'vite';
import type { Run } from '../src/api';
import { DbLink } from './db';
import { aiArgs } from './runArgs';
import { autoArgs, autoIdAt, autoReview, chaptersOf, isAutoId } from './autoRun';
import type { AutoProfileFile, AutoReport, AutoRequest } from './autoRun';
import { runFromRecord } from './dbRuns';
import { profileScreenIds, sheetArgs, sheetChoices } from './sheets';
import type { SheetChoice } from './sheets';
import { CAPTURE_DIR, reportCaptures, reportHtml } from './report';
import { LogBuffer, markStopped, pickRunId, runIdAt, sseFrame } from './stream';

/**
 * 로컬 API (Vite 개발 서버 안): TC 실행 스크립트(spikes/p0-8-e2e/tc.ts)를 띄우고, 그 실행이 남긴 파일
 * (progress.json·result.json·단계 캡처·실시간 화면)을 화면에 건넨다. 외부 서비스로 아무것도 보내지 않는다.
 * 검수 중 화면은 /api/stream(SSE)으로 진행·로그·실시간 화면이 바뀌는 즉시 받는다.
 * 결과·이력은 PostgreSQL(@auto-qa/db, .env의 DATABASE_URL)에 저장한다: 검수를 시작하면 '실행 중', 끝나면 단계별 판정 전체.
 * 명령줄로 돌린 실행 폴더도 목록·이력을 볼 때 맞춰 넣는다. 끝난 실행의 결과 화면은 DB에서 읽는다 (캡처 그림은 실행 폴더 파일).
 */
const ROOT = resolve(import.meta.dirname, '../../..');
const SPIKE = join(ROOT, 'spikes/p0-8-e2e');
const OUT = join(SPIKE, 'out');
const SETTINGS = join(OUT, 'web-settings.json');
const PROGRESS = 'progress.json';
const AUTO_PROFILE = 'auto-profile.local.json';
const LIVE_FRAME = 'live.jpg';

/** 실시간 전달 설정 (판정과 무관) */
const STREAM = {
	/** 실행 로그를 기억하는 줄 수 */
	logLines: 400,
	/** 진행 파일·실시간 화면이 바뀌었는지 보는 간격 (화면을 보는 사람이 있을 때만) */
	watchMs: 150,
	/** 실행 폴더 목록을 다시 읽는 간격 (명령줄로 시작한 실행 찾기) */
	listMs: 1000,
	/** 연결이 끊기지 않게 보내는 빈 신호 간격 */
	heartbeatMs: 15_000
};

interface Live {
	child: ChildProcess;
	/** run = TC 검수 (tc-…), auto = 자동 프로필 만들기 (auto-…). 한 번에 하나만 */
	kind: 'run' | 'auto';
	runId: string;
	startedAt: string;
	log: LogBuffer;
	exitCode: number | null;
	stopped: boolean;
}

export interface RunRequest {
	tc: string;
	profile: string;
	spec: string;
	url: string;
	headed: boolean;
	overwrite: boolean;
	/** 실제 webOS TV에서 실행 (tc.ts --device, .env의 WEBOS_* 설정) */
	device?: boolean;
	/** 코드·AI 교차 확인 (tc.ts --ai-check): 판정을 마친 뒤 이 PC의 로컬 모델(Ollama)에도 따로 묻는다 */
	aiCheck?: boolean;
	/** 로컬 모델 이름 (Ollama, 예: gemma4:e4b) */
	aiModel?: string;
	/** 코드와 AI가 다를 때: mark = 판정은 코드대로 표시만, review = 일치 시에만 확정(불일치면 확인 필요) */
	aiOnDisagree?: 'mark' | 'review';
	/** 로컬 AI로 TC 해석 보조 (tc.ts --ai-assist) */
	aiAssist?: boolean;
	/** 교차 확인에 쓸 최대 시간(분, tc.ts --ai-budget-min) */
	aiBudgetMin?: number;
	/** 검수할 시트 (tc.ts --sheet). TC 파일에서 읽은 시트 이름만, 하나 이상 */
	sheets?: string[];
	/** 앱 프로필: auto = 앱 주소·TC·화면설계서로 자동으로 만들고 확인한 뒤 검수 (기본), file = 가진 프로필 파일 */
	profileMode?: 'auto' | 'file';
	/** 자동으로 만들 때 쓸 시드 프로필 (선택, 비우면 시드 없이) */
	autoSeed?: string;
	/** 자동으로 만들 때 테스트 데이터 (한 줄에 이름=값) */
	testData?: string;
	/** 마지막으로 만든 자동 프로필 폴더 (auto-…) */
	autoId?: string;
}

let live: Live | null = null;

/** TC 엑셀은 크고 읽는 데 시간이 걸린다: 같은 파일(수정 시각까지 같음)이면 한 번 읽은 시트 목록을 쓴다 */
const sheetCache = new Map<string, { mtimeMs: number; cases: Awaited<ReturnType<typeof readCases>> }>();

async function readCases(path: string): Promise<ReturnType<typeof normalize>['cases']> {
	const grid = await readWorkbook(path);
	return normalize(grid, suggestProfile(grid)).cases;
}

/** 시트마다 자동 대상 단계 수. 앱 프로필은 진입 경로가 있는 화면 수를 세는 데만 (읽지 못하면 0으로) */
async function readSheets(tc: string, profile: string): Promise<SheetChoice[]> {
	const path = resolve(ROOT, tc);
	const mtimeMs = (await stat(path)).mtimeMs;
	let cached = sheetCache.get(path);
	if (cached?.mtimeMs !== mtimeMs) {
		cached = { mtimeMs, cases: await readCases(path) };
		sheetCache.set(path, cached);
	}
	let screens = new Set<string>();
	if (profile.trim() !== '') {
		try {
			screens = profileScreenIds(JSON.parse(await readFile(resolve(ROOT, profile), 'utf8')) as unknown);
		} catch {
			screens = new Set();
		}
	}
	return sheetChoices(cached.cases, screens);
}

/** 저장소 루트의 .env (DATABASE_URL 등). 이미 있는 환경 변수가 이긴다 */
const ENV_FILE = join(ROOT, '.env');
if (existsSync(ENV_FILE)) process.loadEnvFile(ENV_FILE);
const db = new DbLink(ROOT, OUT);

/** 지금 이 서버가 실행 중인 검수 (DB 맞추기에서 빼고, 끝날 때 따로 저장) */
const runningId = (): string | null =>
	live !== null && live.kind === 'run' && live.exitCode === null ? live.runId : null;

function send(res: ServerResponse, status: number, body: unknown): void {
	res.statusCode = status;
	res.setHeader('content-type', 'application/json; charset=utf-8');
	res.end(JSON.stringify(body));
}

async function readJson<T>(path: string): Promise<T | null> {
	try {
		return JSON.parse(await readFile(path, 'utf8')) as T;
	} catch {
		return null;
	}
}

async function body<T>(req: IncomingMessage): Promise<T> {
	const chunks: Buffer[] = [];
	for await (const chunk of req) chunks.push(chunk as Buffer);
	return JSON.parse(Buffer.concat(chunks).toString('utf8')) as T;
}

/** 실행 폴더 이름만 허용 (경로 밖으로 나가지 않게) */
function runDir(id: string): string | null {
	return /^tc-[\w-]+$/.test(id) ? join(OUT, id) : null;
}

/** 진행 파일을 쓰는 순간에 읽어 깨져 보이면 직전에 읽은 것을 쓴다 (목록에서 실행이 잠깐 사라지지 않게) */
const lastProgress = new Map<string, Record<string, unknown>>();

async function readProgress(id: string): Promise<Record<string, unknown> | null> {
	const path = join(OUT, id, PROGRESS);
	if (!existsSync(path)) return null;
	const p = await readJson<Record<string, unknown>>(path);
	if (p !== null) lastProgress.set(id, p);
	return p ?? lastProgress.get(id) ?? null;
}

async function runInfo(id: string): Promise<unknown> {
	const dir = join(OUT, id);
	const progress = await readProgress(id);
	if (progress !== null) {
		if (progress['finished'] !== true) return { id, ...progress };
		// 끝난 실행: 실행 전체 교차 확인 요약은 result.json에만 있다
		const done = await readJson<Record<string, unknown>>(join(dir, 'result.json'));
		return { id, ...progress, cross: done?.['cross'] ?? null };
	}
	const result = await readJson<Record<string, unknown>>(join(dir, 'result.json'));
	if (result === null) return null;
	const created = (await stat(dir)).mtime.toISOString();
	return { id, ...result, startedAt: created, updatedAt: created, finished: true, current: null, planned: null };
}

async function runNames(): Promise<string[]> {
	if (!existsSync(OUT)) return [];
	return (await readdir(OUT)).filter((n) => n.startsWith('tc-'));
}

async function listRuns(): Promise<unknown[]> {
	const names = (await runNames()).sort().reverse();
	const runs = await Promise.all(names.map((n) => runInfo(n)));
	return runs.filter((r) => r !== null);
}

function liveState(): unknown {
	return {
		running: live !== null && live.exitCode === null,
		exitCode: live?.exitCode ?? null,
		startedAt: live?.startedAt ?? null,
		runId: live?.runId ?? null,
		kind: live?.kind ?? null,
		stopped: live?.stopped ?? false
	};
}

// ── 실시간 전달 (SSE) ──────────────────────────────────

const clients = new Set<ServerResponse>();

function broadcast(event: string, data: unknown): void {
	const frame = sseFrame(event, data);
	for (const res of clients) res.write(frame);
}

/** 지금 보는 실행과 그 파일들의 마지막 상태 (바뀐 것만 보낸다) */
const watched: { id: string | null; progress: string | null; frame: string | null } = {
	id: null,
	progress: null,
	frame: null
};
let names: { at: number; list: string[] } = { at: 0, list: [] };
let watchTimer: ReturnType<typeof setInterval> | null = null;
let heartbeat: ReturnType<typeof setInterval> | null = null;
let ticking = false;

async function currentRunId(): Promise<string | null> {
	// 자동 프로필 만들기는 TC 실행 폴더가 아니다 (검수 중 화면에는 로그만)
	const own = live === null || live.kind !== 'run' ? null : { runId: live.runId, running: live.exitCode === null };
	if (own?.running === true) return own.runId;
	if (Date.now() - names.at > STREAM.listMs) names = { at: Date.now(), list: await runNames() };
	return pickRunId(own, names.list);
}

/** 파일이 바뀌었는지 보는 표 (시각·크기). 없으면 null */
async function fileMark(path: string): Promise<string | null> {
	try {
		const s = await stat(path);
		return `${s.mtimeMs}-${s.size}`;
	} catch {
		return null;
	}
}

async function sendRun(res: ServerResponse | null, id: string): Promise<void> {
	const out = (event: string, data: unknown): void => {
		if (res === null) broadcast(event, data);
		else res.write(sseFrame(event, data));
	};
	const progress = await readProgress(id);
	if (progress !== null) out('progress', { id, ...progress });
	const frame = await fileMark(join(OUT, id, LIVE_FRAME));
	if (frame !== null) out('frame', { id, v: frame });
}

async function tick(): Promise<void> {
	if (ticking) return;
	ticking = true;
	try {
		const id = await currentRunId();
		if (id !== watched.id) {
			watched.id = id;
			watched.progress = null;
			watched.frame = null;
			broadcast('run', { id });
		}
		if (id === null) return;
		const dir = join(OUT, id);
		const p = await fileMark(join(dir, PROGRESS));
		if (p !== null && p !== watched.progress) {
			const progress = await readJson<Record<string, unknown>>(join(dir, PROGRESS));
			if (progress !== null) {
				lastProgress.set(id, progress);
				watched.progress = p;
				broadcast('progress', { id, ...progress });
			}
		}
		const f = await fileMark(join(dir, LIVE_FRAME));
		if (f !== null && f !== watched.frame) {
			watched.frame = f;
			broadcast('frame', { id, v: f });
		}
	} catch {
		// 다음 확인에서 다시
	} finally {
		ticking = false;
	}
}

function watch(): void {
	if (watchTimer !== null) return;
	watchTimer = setInterval(() => void tick(), STREAM.watchMs);
	heartbeat = setInterval(() => {
		for (const res of clients) res.write(': ping\n\n');
	}, STREAM.heartbeatMs);
}

function unwatch(): void {
	if (clients.size > 0) return;
	if (watchTimer !== null) clearInterval(watchTimer);
	if (heartbeat !== null) clearInterval(heartbeat);
	watchTimer = null;
	heartbeat = null;
}

async function openStream(req: IncomingMessage, res: ServerResponse): Promise<void> {
	res.statusCode = 200;
	res.setHeader('content-type', 'text/event-stream; charset=utf-8');
	res.setHeader('cache-control', 'no-store');
	res.setHeader('connection', 'keep-alive');
	res.setHeader('x-accel-buffering', 'no');
	res.flushHeaders();
	res.write('retry: 1000\n\n');
	res.write(sseFrame('live', liveState()));
	res.write(sseFrame('log', { reset: true, lines: live?.log.lines ?? [], seq: live?.log.seq ?? 0 }));
	const id = await currentRunId();
	res.write(sseFrame('run', { id }));
	if (id !== null) await sendRun(res, id);
	clients.add(res);
	watch();
	req.on('close', () => {
		clients.delete(res);
		unwatch();
	});
}

// ── 실행 ──────────────────────────────────────────────

/** 검수 프로세스와 그 아래(브라우저 포함)를 함께 끝낸다. Windows는 셸(cmd) 아래 node가 남으므로 taskkill로 묶어서 */
function killTree(child: ChildProcess): void {
	if (child.pid === undefined || child.exitCode !== null) return;
	if (process.platform === 'win32') {
		spawn('taskkill', ['/pid', String(child.pid), '/T', '/F'], { stdio: 'ignore' });
		return;
	}
	try {
		process.kill(-child.pid, 'SIGTERM');
	} catch {
		child.kill('SIGTERM');
	}
}

/** tc.ts를 띄우고 출력을 실시간 로그로 (TC 검수·자동 프로필 만들기 공통) */
function spawnTc(kind: Live['kind'], runId: string, cli: readonly string[]): Live {
	// Windows에서 pnpm·npx는 .cmd라 셸로 띄운다. 인자는 따옴표로 감싼다.
	// Windows 밖에서는 프로세스 묶음을 따로 만들어 중지할 때 아래 프로세스까지 끝낸다
	const quoted = ['tsx', 'tc.ts', ...cli].map((a) => (/[\s"]/.test(a) ? `"${a.replace(/"/g, '\\"')}"` : a));
	const child = spawn('npx', quoted, {
		cwd: SPIKE,
		shell: true,
		env: process.env,
		detached: process.platform !== 'win32'
	});
	const state: Live = {
		child,
		kind,
		runId,
		startedAt: new Date().toISOString(),
		log: new LogBuffer(STREAM.logLines),
		exitCode: null,
		stopped: false
	};
	const push = (chunk: Buffer): void => {
		const lines = state.log.push(chunk.toString('utf8'));
		if (lines.length > 0) broadcast('log', { lines, seq: state.log.seq });
	};
	child.stdout?.on('data', push);
	child.stderr?.on('data', push);
	return state;
}

/** 자동 프로필 만들기 (tc.ts --auto). 끝나면 결과 폴더의 auto-report.json을 확인 화면이 읽는다 */
function startAuto(runId: string, cli: readonly string[]): Live {
	const state = spawnTc('auto', runId, cli);
	state.child.on('close', (code) => {
		const rest = state.log.end();
		if (rest.length > 0) broadcast('log', { lines: rest, seq: state.log.seq });
		state.exitCode = code ?? -1;
		broadcast('live', liveState());
	});
	return state;
}

/** 자동 프로필 결과 → 확인 표. 아직 없으면(만드는 중·실패) null */
async function readAutoReview(id: string): Promise<unknown> {
	const dir = join(OUT, id);
	const report = await readJson<AutoReport>(join(dir, 'auto-report.json'));
	const profile = await readJson<AutoProfileFile>(join(dir, AUTO_PROFILE));
	if (report === null || profile === null) return null;
	const rel = relative(ROOT, join(dir, AUTO_PROFILE)).split(sep).join('/');
	return autoReview(id, rel, report, profile);
}

function startRun(args: RunRequest, sheetCli: readonly string[]): Live {
	const runId = runIdAt(new Date());
	const cli = [args.tc, '--profile', resolve(ROOT, args.profile), '--spec', resolve(ROOT, args.spec), '--run', runId];
	if (args.url.trim() !== '') cli.push('--url', args.url.trim());
	if (args.device === true) cli.push('--device');
	else if (args.headed) cli.push('--headed');
	if (args.overwrite) cli.push('--overwrite');
	cli.push(...aiArgs(args));
	cli.push(...sheetCli);
	const state = spawnTc('run', runId, cli);
	const child = state.child;
	void db.started({
		id: runId,
		tcFile: basename(args.tc),
		tcPath: args.tc,
		url: args.url.trim(),
		target: args.device === true ? 'device' : 'browser',
		startedAt: state.startedAt
	});
	child.on('close', (code) => {
		const rest = state.log.end();
		if (rest.length > 0) broadcast('log', { lines: rest, seq: state.log.seq });
		state.exitCode = code ?? -1;
		void (async () => {
			// 중지·오류로 단계 도중에 끝났으면 진행 파일을 끝난 상태로 (계속 '진행 중'으로 보이지 않게)
			const path = join(OUT, runId, PROGRESS);
			const progress = await readJson<Record<string, unknown>>(path);
			const fixed = progress === null ? null : markStopped(progress, state.exitCode ?? -1);
			if (fixed !== null) await writeFile(path, `${JSON.stringify(fixed)}\n`).catch(() => undefined);
			await db.saveRunDir(runId, {
				source: 'web',
				exitCode: state.exitCode,
				target: args.device === true ? 'device' : 'browser'
			});
			broadcast('live', liveState());
			await tick();
		})();
	});
	return state;
}

export function autoQaApi(): Plugin {
	return {
		name: 'auto-qa-api',
		configureServer(server) {
			// 개발 서버를 끄면 검수 프로세스도 함께 (Windows 밖에서는 따로 묶어 띄웠으므로)
			process.once('exit', () => {
				if (live !== null && live.exitCode === null) killTree(live.child);
			});
			// 켤 때 DB 연결·표 만들기, 그동안 쌓인 실행 폴더를 맞춰 넣는다 (DB가 없으면 아무것도 하지 않음)
			void db.sync(null, true);
			server.middlewares.use(async (req, res, next) => {
				const url = new URL(req.url ?? '/', 'http://localhost');
				if (!url.pathname.startsWith('/api/')) {
					next();
					return;
				}
				try {
					const parts = url.pathname.split('/').filter(Boolean).slice(1);
					if (req.method === 'GET' && parts[0] === 'stream') {
						await openStream(req, res);
						return;
					}
					if (req.method === 'GET' && parts[0] === 'settings') {
						const saved = await readJson<Partial<RunRequest>>(SETTINGS);
						send(res, 200, {
							tc: '',
							profile: 'spikes/p0-8-e2e/profile.local.json',
							spec: 'spikes/p0-8-e2e/spec',
							url: '',
							headed: true,
							overwrite: false,
							device: false,
							// 시연 기본: 로컬 AI 교차 확인을 켠다 (Ollama가 없으면 실행 끝에 "연결 안 됨 · 건너뜀"만 표시)
							aiCheck: true,
							aiModel: 'gemma4:e4b',
							aiBudgetMin: 5,
							aiOnDisagree: 'mark',
							aiAssist: false,
							profileMode: 'auto',
							autoSeed: '',
							testData: '',
							...saved
						});
						return;
					}
					if (req.method === 'GET' && parts[0] === 'check') {
						// 경로가 이 PC에 있는지 (파일 내용은 읽지 않음)
						const path = url.searchParams.get('path') ?? '';
						send(res, 200, { exists: path !== '' && existsSync(resolve(ROOT, path)) });
						return;
					}
					if (req.method === 'GET' && parts[0] === 'sheets') {
						// TC 엑셀의 시트 목록과 자동 대상 단계 수 (이 PC 안에서만 읽고 이름·숫자만 화면에)
						const tc = url.searchParams.get('tc') ?? '';
						if (tc === '' || !existsSync(resolve(ROOT, tc))) {
							send(res, 400, { error: 'TC 파일이 없습니다' });
							return;
						}
						try {
							send(res, 200, { sheets: await readSheets(tc, url.searchParams.get('profile') ?? '') });
						} catch (e) {
							send(res, 400, {
								error: `TC 시트를 읽지 못했습니다: ${e instanceof Error ? e.message : String(e)}`
							});
						}
						return;
					}
					if (req.method === 'GET' && parts[0] === 'ping') {
						const target = url.searchParams.get('url') ?? '';
						const started = Date.now();
						try {
							const r = await fetch(target, { signal: AbortSignal.timeout(4000) });
							send(res, 200, { ok: r.ok, status: r.status, ms: Date.now() - started });
						} catch (e) {
							send(res, 200, { ok: false, status: 0, ms: Date.now() - started, error: String(e) });
						}
						return;
					}
					if (req.method === 'GET' && parts[0] === 'db') {
						send(res, 200, await db.status());
						return;
					}
					if (req.method === 'GET' && parts[0] === 'history') {
						// 이력 (DB에서 읽음). DB가 없으면 빈 목록
						await db.sync(runningId());
						const limit = Number(url.searchParams.get('limit') ?? '50');
						if (parts[1] === 'runs') {
							send(res, 200, await db.use((s) => s.listRuns({ limit }), []));
							return;
						}
						if (parts[1] === 'step') {
							const key = url.searchParams.get('key') ?? '';
							send(res, 200, await db.use((s) => s.stepHistory(key, limit), []));
							return;
						}
						if (parts[1] === 'changes') {
							const id = url.searchParams.get('run') ?? '';
							send(res, 200, await db.use((s) => s.compareWithPrevious(id), []));
							return;
						}
					}
					if (req.method === 'GET' && parts[0] === 'live') {
						send(res, 200, { ...(liveState() as object), log: live?.log.lines ?? [] });
						return;
					}
					if (req.method === 'POST' && parts[0] === 'auto') {
						// 자동 프로필 만들기: 앱 주소·TC·화면설계서(+선택 시드)로 tc.ts --auto
						if (live !== null && live.exitCode === null) {
							send(res, 409, { error: '이미 실행 중인 검수나 프로필 만들기가 있습니다' });
							return;
						}
						const args = await body<AutoRequest>(req);
						const tcPath = resolve(ROOT, args.tc);
						const specPath = resolve(ROOT, args.spec);
						const seed = (args.seed ?? '').trim();
						const seedPath = seed === '' ? null : resolve(ROOT, seed);
						const missing = [
							[tcPath, 'TC 파일'],
							[specPath, '화면설계서'],
							...(seedPath === null ? [] : [[seedPath, '시드 프로필']])
						].find(([p]) => !existsSync(p ?? ''));
						if (missing !== undefined) {
							send(res, 400, { error: `${missing[1]}이(가) 없습니다: ${missing[0]}` });
							return;
						}
						let cli: string[];
						const id = autoIdAt(new Date());
						try {
							if ((args.sheets ?? []).length === 0) throw new Error('검수할 시트를 하나 이상 고르세요');
							const list = await readSheets(args.tc, '');
							const known = new Set(list.map((x) => x.sheet));
							const unknown = args.sheets.find((x) => !known.has(x));
							if (unknown !== undefined) throw new Error(`TC 파일에 없는 시트입니다: ${unknown}`);
							cli = autoArgs(
								args,
								{ tc: tcPath, spec: specPath, seed: seedPath },
								chaptersOf(list, args.sheets),
								id
							);
						} catch (e) {
							send(res, 400, { error: e instanceof Error ? e.message : String(e) });
							return;
						}
						await mkdir(OUT, { recursive: true });
						// 새로 고쳐도 마지막으로 만든 프로필 확인 표를 다시 열 수 있게 설정에 남긴다
						const saved = (await readJson<Partial<RunRequest>>(SETTINGS)) ?? {};
						await writeFile(
							SETTINGS,
							JSON.stringify(
								{
									...saved,
									tc: args.tc,
									spec: args.spec,
									url: args.url,
									sheets: args.sheets,
									profileMode: 'auto',
									autoSeed: seed,
									testData: args.testData ?? '',
									autoId: id
								},
								null,
								'\t'
							)
						);
						live = startAuto(id, cli);
						broadcast('live', liveState());
						broadcast('log', { reset: true, lines: [], seq: 0 });
						send(res, 200, { startedAt: live.startedAt, id });
						return;
					}
					if (req.method === 'GET' && parts[0] === 'autos' && parts[1] !== undefined) {
						// 자동 프로필 확인 표 (이 PC 안에서만 읽어 화면에)
						const id = parts[1];
						if (!isAutoId(id)) {
							send(res, 400, { error: '자동 프로필 폴더 이름이 아닙니다' });
							return;
						}
						const making = live !== null && live.kind === 'auto' && live.runId === id;
						const review = await readAutoReview(id);
						send(res, 200, {
							id,
							running: making && live?.exitCode === null,
							exitCode: making ? (live?.exitCode ?? null) : null,
							review
						});
						return;
					}
					if (req.method === 'POST' && parts[0] === 'run') {
						if (live !== null && live.exitCode === null) {
							send(res, 409, { error: '이미 실행 중인 검수가 있습니다' });
							return;
						}
						const args = await body<RunRequest>(req);
						if (!existsSync(args.tc)) {
							send(res, 400, { error: `TC 파일이 없습니다: ${args.tc}` });
							return;
						}
						let sheetCli: string[];
						try {
							aiArgs(args);
							// 웹에서는 TC 파일에서 읽은 시트 중 하나 이상을 골라야 한다 (시트 이름은 파일마다 다름)
							if ((args.sheets ?? []).length === 0) throw new Error('검수할 시트를 하나 이상 고르세요');
							const known = new Set((await readSheets(args.tc, args.profile)).map((x) => x.sheet));
							sheetCli = sheetArgs(args.sheets, known);
						} catch (e) {
							send(res, 400, { error: e instanceof Error ? e.message : String(e) });
							return;
						}
						// 처음 실행하는 PC에는 out 폴더가 아직 없다
						await mkdir(OUT, { recursive: true });
						await writeFile(SETTINGS, JSON.stringify(args, null, '\t'));
						live = startRun(args, sheetCli);
						broadcast('live', liveState());
						broadcast('log', { reset: true, lines: [], seq: 0 });
						void tick();
						send(res, 200, { startedAt: live.startedAt, runId: live.runId });
						return;
					}
					if (req.method === 'POST' && parts[0] === 'stop') {
						const running = live !== null && live.exitCode === null;
						if (live !== null && running) {
							live.stopped = true;
							killTree(live.child);
							broadcast('live', liveState());
						}
						send(res, 200, { stopped: running });
						return;
					}
					if (req.method === 'GET' && parts[0] === 'runs' && parts.length === 1) {
						send(res, 200, await listRuns());
						return;
					}
					const dir = runDir(parts[1] ?? '');
					if (parts[0] === 'runs' && dir !== null) {
						if (req.method === 'GET' && parts.length === 2) {
							const id = basename(dir);
							const file = (await runInfo(id)) as Run | null;
							// 끝난 실행은 DB에 저장된 결과를 보여 준다 (실행 중이거나 DB에 없으면 파일)
							const stored =
								file !== null && !file.finished
									? null
									: await db.use(async (s) => {
											if (file !== null) await db.sync(runningId());
											return s.getRun(id);
										}, null);
							const info =
								stored !== null && stored.status !== 'running'
									? { ...runFromRecord(stored), storedIn: db.where }
									: file;
							if (info === null) send(res, 404, { error: '없는 실행' });
							else
								send(res, 200, {
									...(info as object),
									decisions: (await readJson(join(dir, 'decisions.json'))) ?? {}
								});
							return;
						}
						if (req.method === 'GET' && parts[2] === 'file' && parts[3] !== undefined) {
							const file = join(dir, basename(decodeURIComponent(parts[3])));
							const type = { '.png': 'image/png', '.jpg': 'image/jpeg' }[extname(file).toLowerCase()];
							if (type === undefined || !existsSync(file)) {
								send(res, 404, { error: '없는 파일' });
								return;
							}
							res.setHeader('content-type', type);
							res.setHeader('cache-control', 'no-store');
							res.end(await readFile(file));
							return;
						}
						if (req.method === 'GET' && parts[2] === 'tc') {
							const info = await readJson<{ tcPath?: string }>(join(dir, PROGRESS));
							const tcPath = info?.tcPath;
							if (tcPath === undefined || !existsSync(tcPath)) {
								send(res, 404, { error: 'TC 파일 위치를 알 수 없습니다' });
								return;
							}
							res.setHeader(
								'content-type',
								'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
							);
							res.setHeader(
								'content-disposition',
								`attachment; filename*=UTF-8''${encodeURIComponent(basename(tcPath))}`
							);
							res.end(await readFile(tcPath));
							return;
						}
						if (req.method === 'GET' && parts[2] === 'report') {
							// 결과 보고서 (HTML + 캡처, zip). 결과 TC 엑셀과 함께 마지막에 내려받는다
							const info = (await runInfo(basename(dir))) as Run | null;
							if (info === null) {
								send(res, 404, { error: '없는 실행' });
								return;
							}
							const files = new Set(await readdir(dir));
							const has = (n: string): boolean => files.has(n);
							const zip = new JSZip();
							zip.file('결과보고서.html', reportHtml(info, has));
							for (const n of reportCaptures(info, has))
								zip.file(`${CAPTURE_DIR}/${n}`, await readFile(join(dir, n)), { compression: 'STORE' });
							const name = `${basename(info.tc, extname(info.tc))}-결과보고서-${basename(dir)}.zip`;
							res.setHeader('content-type', 'application/zip');
							res.setHeader(
								'content-disposition',
								`attachment; filename*=UTF-8''${encodeURIComponent(name)}`
							);
							res.end(await zip.generateAsync({ type: 'nodebuffer' }));
							return;
						}
						if (req.method === 'POST' && parts[2] === 'decisions') {
							// 확인 필요 항목에 사람이 내린 확정 (리포트용, TC 파일은 바꾸지 않음)
							await writeFile(join(dir, 'decisions.json'), JSON.stringify(await body(req), null, '\t'));
							send(res, 200, { saved: true });
							return;
						}
					}
					send(res, 404, { error: '없는 API' });
				} catch (e) {
					if (!res.headersSent) send(res, 500, { error: String(e) });
					else res.end();
				}
			});
		}
	};
}
