/**
 * 실행 폴더의 파일(result.json·progress.json, spikes/p0-8-e2e/tc.ts가 씀) → 저장할 실행 기록 (순수 함수).
 * 파일이 예전 형식이거나 칸이 빠져 있어도 읽을 수 있는 만큼 읽는다. 단계 칸이 깨졌으면 그 단계만 뺀다.
 */
import { CROSS_STATUSES, STEP_STATUSES } from './types';
import type {
	CrossStatus,
	PlannedStep,
	RunCrossSummary,
	RunRecord,
	RunSource,
	RunStatus,
	RunTarget,
	StepCrossRecord,
	StepRecord,
	StepStatus,
	TruthScore
} from './types';

export const RESULT_FORMAT = 'auto-qa/tc-run-result';
export const PROGRESS_FORMAT = 'auto-qa/tc-run-progress';

/** 실행 폴더 이름 (tc-시각). 경로 밖으로 나가지 않게 이름만 허용 */
export function isRunId(id: string): boolean {
	return /^tc-[\w-]+$/.test(id);
}

export function toIso(v: unknown): string | null {
	if (v === null || v === undefined || v === '') return null;
	const d = v instanceof Date ? v : new Date(String(v));
	return Number.isNaN(d.getTime()) ? null : d.toISOString();
}

export function firstLine(text: string | null | undefined): string {
	return (text ?? '').split('\n')[0]?.trim() ?? '';
}

type Obj = Record<string, unknown>;

const isObj = (v: unknown): v is Obj => typeof v === 'object' && v !== null && !Array.isArray(v);
const str = (v: unknown): string | null => (typeof v === 'string' ? v : null);
const num = (v: unknown): number | null => (typeof v === 'number' && Number.isFinite(v) ? v : null);

const strings = (v: unknown): string[] => (Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string') : []);

const numbers = (v: unknown): Record<string, number> =>
	isObj(v) ? Object.fromEntries(Object.entries(v).filter((e): e is [string, number] => num(e[1]) !== null)) : {};

function stepCrossOf(v: unknown): StepCrossRecord | null {
	if (!isObj(v)) return null;
	const status = str(v['status']);
	if (status === null || !(CROSS_STATUSES as readonly string[]).includes(status)) return null;
	const code = str(v['codeStatus']);
	return {
		status: status as CrossStatus,
		model: str(v['model']) ?? '',
		counts: numbers(v['counts']),
		changed: v['changed'] === true,
		codeStatus: code !== null && (STEP_STATUSES as readonly string[]).includes(code) ? (code as StepStatus) : null,
		items: Array.isArray(v['items']) ? v['items'] : []
	};
}

export function runCrossOf(v: unknown): RunCrossSummary | null {
	if (!isObj(v) || str(v['model']) === null) return null;
	const mode = v['onDisagree'];
	return {
		model: str(v['model']) ?? '',
		connected: v['connected'] === true,
		error: str(v['error']),
		onDisagree: mode === 'mark' || mode === 'review' ? mode : null,
		asked: num(v['asked']) ?? 0,
		planned: num(v['planned']) ?? 0,
		agree: num(v['agree']) ?? 0,
		disagree: num(v['disagree']) ?? 0,
		uncertain: num(v['uncertain']) ?? 0,
		changed: strings(v['changed']),
		ms: num(v['ms']) ?? 0
	};
}

function stepOf(v: unknown): StepRecord | null {
	if (!isObj(v)) return null;
	const key = str(v['key']);
	const status = str(v['status']);
	if (key === null || status === null || !(STEP_STATUSES as readonly string[]).includes(status)) return null;
	const [sheetFromKey, rowFromKey] = key.split('!');
	const shots = isObj(v['shots'])
		? Object.fromEntries(Object.entries(v['shots']).filter((e): e is [string, string] => typeof e[1] === 'string'))
		: null;
	return {
		key,
		sheet: str(v['sheet']) ?? sheetFromKey ?? '',
		row: num(v['row']) ?? (Number(rowFromKey) || 0),
		tcId: str(v['tcId']),
		title: str(v['title']),
		screen: str(v['screen']) ?? '',
		callout: str(v['callout']),
		status: status as StepRecord['status'],
		explanation: str(v['explanation']) ?? '',
		basis: str(v['basis']) ?? '',
		layer: str(v['layer']),
		ms: Math.max(0, num(v['ms']) ?? 0),
		screenshot: str(v['screenshot']),
		clauses: Array.isArray(v['results']) ? v['results'] : [],
		trail: Array.isArray(v['trail']) ? v['trail'] : [],
		shots,
		cross: stepCrossOf(v['cross'])
	};
}

function plannedOf(v: unknown): PlannedStep[] | null {
	if (!Array.isArray(v)) return null;
	const out: PlannedStep[] = [];
	for (const p of v) {
		if (!isObj(p) || str(p['key']) === null) continue;
		out.push({
			key: str(p['key']) ?? '',
			screen: str(p['screen']) ?? '',
			callout: str(p['callout']),
			label: str(p['label']) ?? ''
		});
	}
	return out;
}

function scoreOf(v: unknown): TruthScore | null {
	if (!isObj(v)) return null;
	const labelled = num(v['labelled']);
	const agree = num(v['agree']);
	if (labelled === null || agree === null) return null;
	return {
		file: str(v['file']),
		labelled,
		decided: num(v['decided']) ?? 0,
		agree,
		falsePass: strings(v['falsePass']),
		falseFail: strings(v['falseFail'])
	};
}

function targetOf(...vs: unknown[]): RunTarget | null {
	for (const v of vs) if (v === 'browser' || v === 'device') return v;
	return null;
}

export interface RunFiles {
	/** 실행 폴더 이름 */
	id: string;
	/** result.json 내용 (없으면 null) — 모든 단계와 결과 쓰기를 마쳤을 때만 있다 */
	result: unknown;
	/** progress.json 내용 (없으면 null) */
	progress: unknown;
}

export interface RunMeta {
	source: RunSource;
	/** 이 서버가 띄운 프로세스의 종료 코드 (모르면 null) */
	exitCode?: number | null;
	/** 파일에 시작 시각이 없을 때 (폴더 시각) */
	startedAt?: string | null;
	/** 파일에 끝난 시각이 없을 때 */
	finishedAt?: string | null;
	target?: RunTarget | null;
}

/**
 * 실행 폴더 파일 → 실행 기록. 실행 폴더가 아니거나 읽을 것이 없으면 null.
 * 상태: result.json이 있으면 done, 진행 파일이 끝났다고 하면 stopped(중지·오류), 아니면 running
 */
export function runRecordFromFiles(files: RunFiles, meta: RunMeta): RunRecord | null {
	if (!isRunId(files.id)) return null;
	const result = isObj(files.result) && files.result['format'] === RESULT_FORMAT ? files.result : null;
	const progress = isObj(files.progress) && files.progress['format'] === PROGRESS_FORMAT ? files.progress : null;
	if (result === null && progress === null) return null;
	const finishedByProgress =
		progress !== null &&
		(progress['stage'] === 'done' || progress['finished'] === true || progress['stopped'] === true);
	const status: RunStatus = result !== null ? 'done' : finishedByProgress ? 'stopped' : 'running';
	const rawSteps = (result?.['steps'] ?? progress?.['steps']) as unknown;
	const steps = (Array.isArray(rawSteps) ? rawSteps : []).map(stepOf).filter((s): s is StepRecord => s !== null);
	const startedAt =
		toIso(result?.['startedAt']) ??
		toIso(progress?.['startedAt']) ??
		toIso(meta.startedAt) ??
		new Date(0).toISOString();
	const finishedAt =
		status === 'running'
			? null
			: (toIso(result?.['finishedAt']) ?? toIso(progress?.['updatedAt']) ?? toIso(meta.finishedAt) ?? startedAt);
	const progressExit = num(progress?.['exitCode']);
	return {
		id: files.id,
		tcFile: str(result?.['tc']) ?? str(progress?.['tc']) ?? '',
		tcPath: str(result?.['tcPath']) ?? str(progress?.['tcPath']),
		url: str(result?.['url']) ?? str(progress?.['url']) ?? '',
		target: targetOf(result?.['target'], progress?.['target'], meta.target) ?? 'browser',
		source: meta.source,
		status,
		startedAt,
		finishedAt,
		exitCode: meta.exitCode ?? progressExit ?? (status === 'done' ? 0 : null),
		planned: plannedOf(progress?.['planned']),
		steps,
		score: scoreOf(result?.['score']),
		cross: runCrossOf(result?.['cross'])
	};
}
