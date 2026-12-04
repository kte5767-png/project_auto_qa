export type StepStatus = 'pass' | 'fail' | 'needs-review' | 'not-run';

export interface Clause {
	clause: string;
	kind: string;
	oracle: string;
	verdict: 'pass' | 'fail' | 'needs-review' | null;
	explanation: string;
}

export interface TrailItem {
	key: string | null;
	focus: string;
	stable: boolean;
	action?: string;
}

export interface Step {
	key: string;
	sheet: string;
	row: number;
	tcId: string | null;
	title: string | null;
	screen: string;
	callout: string | null;
	status: StepStatus;
	explanation: string;
	basis: string;
	results: Clause[];
	trail: TrailItem[];
	screenshot: string | null;
	ms: number;
	/** 조작 전후 화면 이름 → 파일 */
	shots?: Record<string, string>;
	/** 코드·AI 교차 확인 (로컬 AI 교차 확인을 켜고 실행했을 때만) */
	cross?: StepCross;
}

// ── 코드·AI 교차 확인 (@auto-qa/judge cross.ts와 같은 모양) ──

export type CrossStatus = 'agree' | 'disagree' | 'uncertain' | 'not-checked';

export interface AiOpinion {
	verdict: 'pass' | 'fail' | 'uncertain' | null;
	confidence: number | null;
	reason: string;
	error: string | null;
	ms: number;
}

export interface CrossItem {
	clause: string;
	kind: string;
	/** shadow: 코드가 판정한 조건 (비교) · review: 코드가 정하지 못한 조건 (AI 의견만) */
	mode: 'shadow' | 'review';
	code: 'pass' | 'fail' | 'needs-review' | null;
	ai: AiOpinion | null;
}

export interface StepCross {
	status: CrossStatus;
	model: string;
	counts: Record<string, number>;
	changed: boolean;
	codeStatus?: StepStatus | null;
	items: CrossItem[];
}

export interface RunCross {
	model: string;
	connected: boolean;
	error: string | null;
	onDisagree?: 'mark' | 'review' | null;
	asked: number;
	planned: number;
	agree: number;
	disagree: number;
	uncertain: number;
	changed: string[];
	/** 확인 필요 조건인데 AI에 묻지 않은 것과 이유 (이 기능 이전 실행에는 없음) */
	notAsked?: { key: string; clause: string; kind: string; reason: string }[];
	ms: number;
}

export interface Planned {
	key: string;
	screen: string;
	callout: string | null;
	label: string;
}

/** 실행 전체의 단계: 준비(TC·브라우저) → 실행 → TC 파일에 결과 쓰기 → 끝 */
export type RunStage = 'preparing' | 'running' | 'writing' | 'done';

export interface Run {
	id: string;
	tc: string;
	tcPath?: string;
	url: string;
	startedAt: string;
	updatedAt: string;
	finished: boolean;
	current: string | null;
	planned: Planned[] | null;
	steps: Step[];
	decisions?: Record<string, 'pass' | 'fail'>;
	/** 아래는 진행 파일 version 2부터 (단계 안의 실시간 상황) */
	stage?: RunStage;
	/** 단계 안에서 지금 하는 일 (앱 열기·진입·키 확인 등) */
	phase?: string | null;
	currentStartedAt?: string | null;
	/** 지금 단계에서 지금까지 누른 키·동작 */
	currentTrail?: TrailItem[];
	/** 중지·오류로 단계 도중에 끝남 */
	stopped?: boolean;
	exitCode?: number;
	/** 결과를 읽어 온 DB 위치 (DB에 저장된 끝난 실행일 때) */
	storedIn?: string | null;
	/** 실행 전체 코드·AI 교차 확인 요약 (result.json, 끝난 실행) */
	cross?: RunCross | null;
}

// ── 결과·이력 DB (PostgreSQL) ──────────────────────────

export interface DbStatus {
	enabled: boolean;
	connected: boolean;
	kind: 'postgres' | 'pglite' | null;
	where: string | null;
	version: string | null;
	error: string | null;
	runs: number;
	steps: number;
	lastAt: string | null;
}

export interface TruthScore {
	file: string | null;
	labelled: number;
	decided: number;
	agree: number;
	falsePass: string[];
	falseFail: string[];
}

export interface RunSummary {
	id: string;
	tcFile: string;
	url: string;
	target: 'browser' | 'device';
	source: 'web' | 'cli';
	status: 'running' | 'done' | 'stopped';
	startedAt: string;
	finishedAt: string | null;
	planned: number;
	counts: Record<StepStatus, number>;
	durationMs: number;
	sheets: string[];
	layers: Record<string, number>;
	score: TruthScore | null;
	cross?: RunCross | null;
}

export interface StepHistoryEntry {
	runId: string;
	startedAt: string;
	tcFile: string;
	target: 'browser' | 'device';
	status: StepStatus;
	layer: string | null;
	explanation: string;
	cross?: CrossStatus | null;
}

export interface StepChange {
	key: string;
	screen: string;
	callout: string | null;
	title: string | null;
	after: StepStatus;
	before: StepStatus | null;
	previousRunId: string | null;
	previousAt: string | null;
	previousTcFile: string | null;
}

export interface Settings {
	tc: string;
	profile: string;
	spec: string;
	url: string;
	headed: boolean;
	overwrite: boolean;
	/** 실제 webOS TV에서 실행 (.env의 WEBOS_* 설정). 없으면 브라우저 시뮬레이터 */
	device?: boolean;
	/** 판정을 마친 뒤 이 PC의 로컬 AI(Ollama)에도 따로 물어 코드 판정과 비교 */
	aiCheck?: boolean;
	aiModel?: string;
	/** 코드와 AI가 다를 때: mark = 판정은 코드대로 표시만, review = 일치 시에만 확정 */
	aiOnDisagree?: 'mark' | 'review';
	/** 코드가 정하지 못한 키 동작 대상만 로컬 AI에 묻고, 코드 추정과 같을 때만 확정 */
	aiAssist?: boolean;
	/** 교차 확인에 쓸 최대 시간(분). 넘기면 남은 조건은 묻지 않는다 */
	aiBudgetMin?: number;
	/** 검수할 시트 (TC 파일에서 읽은 시트 이름, 하나 이상) */
	sheets?: string[];
	/** 앱 프로필: auto = 자동으로 만들고 확인한 뒤 검수 (기본), file = 가진 프로필 파일 */
	profileMode?: 'auto' | 'file';
	/** 자동으로 만들 때 쓸 씨앗 프로필 (선택, 비우면 씨앗 없이) */
	autoSeed?: string;
	/** 자동으로 만들 때 테스트 데이터 (한 줄에 이름=값, 예: query=inche) */
	testData?: string;
	/** 마지막으로 만든 자동 프로필 폴더 (auto-…) */
	autoId?: string;
}

// ── 자동 프로필 확인 표 (server/autoRun.ts와 같은 모양) ──

export interface ReviewCallout {
	no: string;
	name: string | null;
	selector: string | null;
	verified: boolean | null;
	ambiguous: boolean;
	reason: string;
}

export interface ReviewScreen {
	screen: string;
	from: string | null;
	source: string;
	note: string;
	path: string[];
	detect: string | null;
	callouts: ReviewCallout[];
	linked: number;
}

export interface AutoReview {
	id: string;
	url: string;
	noSeed: boolean;
	profile: string;
	screens: ReviewScreen[];
	problems: string[];
	invalid: string[];
	aliases: { callout: string; names: string[] }[];
	testData: Record<string, string>;
	totals: { screens: number; callouts: number; linked: number; problems: number };
}

export interface AutoStatus {
	id: string;
	/** 이 서버가 지금 만들고 있음 */
	running: boolean;
	exitCode: number | null;
	/** 결과 (만드는 중이거나 실패하면 null) */
	review: AutoReview | null;
}

/** TC 엑셀의 시트 하나 (새 검수 "검수할 시트") */
export interface SheetChoice {
	sheet: string;
	/** 자동 대상 단계 */
	auto: number;
	/** 그중 앱 프로필에 화면 진입 경로가 있는 단계 */
	ready: number;
	/** 화면설계서 장 번호 (예: ["4"]) */
	chapters: string[];
}

/** 이 화면(웹 서버)에서 띄운 검수 프로세스 */
export interface LiveState {
	running: boolean;
	exitCode: number | null;
	startedAt: string | null;
	runId: string | null;
	/** run = TC 검수, auto = 자동 프로필 만들기 */
	kind?: 'run' | 'auto' | null;
	/** 중지 버튼으로 멈춤 */
	stopped: boolean;
}

async function json<T>(res: Response): Promise<T> {
	const data = (await res.json()) as T & { error?: string };
	if (!res.ok) throw new Error(data.error ?? `${res.status}`);
	return data;
}

export const api = {
	runs: () => fetch('/api/runs').then((r) => json<Run[]>(r)),
	run: (id: string) => fetch(`/api/runs/${id}`).then((r) => json<Run>(r)),
	streamUrl: '/api/stream',
	settings: () => fetch('/api/settings').then((r) => json<Settings>(r)),
	check: (path: string) =>
		fetch(`/api/check?path=${encodeURIComponent(path)}`).then((r) => json<{ exists: boolean }>(r)),
	sheets: (tc: string, profile: string) =>
		fetch(`/api/sheets?tc=${encodeURIComponent(tc)}&profile=${encodeURIComponent(profile)}`).then((r) =>
			json<{ sheets: SheetChoice[] }>(r)
		),
	ping: (url: string) =>
		fetch(`/api/ping?url=${encodeURIComponent(url)}`).then((r) =>
			json<{ ok: boolean; status: number; ms: number }>(r)
		),
	start: (s: Settings) =>
		fetch('/api/run', { method: 'POST', body: JSON.stringify(s) }).then((r) =>
			json<{ startedAt: string; runId: string }>(r)
		),
	makeProfile: (s: Settings) =>
		fetch('/api/auto', {
			method: 'POST',
			body: JSON.stringify({
				tc: s.tc,
				spec: s.spec,
				url: s.url,
				sheets: s.sheets ?? [],
				seed: s.autoSeed ?? '',
				testData: s.testData ?? '',
				headed: s.headed,
				aiAssist: s.aiAssist === true,
				aiModel: s.aiModel ?? ''
			})
		}).then((r) => json<{ startedAt: string; id: string }>(r)),
	autoStatus: (id: string) => fetch(`/api/autos/${encodeURIComponent(id)}`).then((r) => json<AutoStatus>(r)),
	stop: () => fetch('/api/stop', { method: 'POST' }).then((r) => json<{ stopped: boolean }>(r)),
	decide: (id: string, decisions: Record<string, 'pass' | 'fail'>) =>
		fetch(`/api/runs/${id}/decisions`, { method: 'POST', body: JSON.stringify(decisions) }).then((r) =>
			json<{ saved: boolean }>(r)
		),
	fileUrl: (id: string, name: string) => `/api/runs/${id}/file/${encodeURIComponent(name)}`,
	tcUrl: (id: string) => `/api/runs/${id}/tc`,
	reportUrl: (id: string) => `/api/runs/${id}/report`,
	db: () => fetch('/api/db').then((r) => json<DbStatus>(r)),
	historyRuns: (limit = 50) => fetch(`/api/history/runs?limit=${limit}`).then((r) => json<RunSummary[]>(r)),
	stepHistory: (key: string, limit = 30) =>
		fetch(`/api/history/step?key=${encodeURIComponent(key)}&limit=${limit}`).then((r) =>
			json<StepHistoryEntry[]>(r)
		),
	changes: (runId: string) =>
		fetch(`/api/history/changes?run=${encodeURIComponent(runId)}`).then((r) => json<StepChange[]>(r))
};

export const STATUS_LABEL: Record<StepStatus | 'waiting' | 'running', string> = {
	pass: '통과',
	fail: '실패',
	'needs-review': '확인 필요',
	'not-run': '미실행',
	waiting: '대기',
	running: '진행 중'
};

export const KEY_LABEL: Record<string, string> = {
	UP: '▲',
	DOWN: '▼',
	LEFT: '◀',
	RIGHT: '▶',
	OK: 'OK',
	BACK: 'Back',
	HOME: 'Home'
};

export function counts(steps: Step[]): Record<StepStatus, number> {
	const c: Record<StepStatus, number> = { pass: 0, fail: 0, 'needs-review': 0, 'not-run': 0 };
	for (const s of steps) c[s.status]++;
	return c;
}

export function circled(callout: string | null): string {
	if (callout === null) return '';
	const n = Number(callout);
	return Number.isInteger(n) && n >= 1 && n <= 20 ? String.fromCharCode(0x2460 + n - 1) : `(${callout})`;
}

export function stepName(s: { screen: string; callout: string | null; title?: string | null; label?: string }): string {
	return `${s.screen} ${circled(s.callout)} ${s.label ?? s.title ?? ''}`.replace(/\s+/g, ' ').trim();
}

export function duration(ms: number): string {
	const sec = Math.round(ms / 1000);
	return sec < 60 ? `${sec}초` : `${Math.floor(sec / 60)}분 ${sec % 60}초`;
}

export function when(iso: string): string {
	const d = new Date(iso);
	const p = (n: number): string => String(n).padStart(2, '0');
	return `${d.getFullYear()}.${p(d.getMonth() + 1)}.${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}`;
}

export function runMs(run: Run): number {
	return run.steps.reduce((a, s) => a + s.ms, 0);
}

/** 사람이 확정한 결과를 반영한 상태 (확인 필요 → 통과/실패) */
export function finalStatus(run: Run, s: Step): StepStatus {
	const d = run.decisions?.[s.key];
	return s.status === 'needs-review' && d !== undefined ? d : s.status;
}

/** 단계 이름: 실행 계획의 콜아웃 이름(TC 참조)이 있으면 그것, 없으면 TC 제목 */
export function labelOf(run: Run, s: Step): string {
	const p = run.planned?.find((x) => x.key === s.key);
	return stepName(p ?? s);
}
