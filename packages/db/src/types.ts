/**
 * 결과·이력 저장의 모델 (D-007·D-016). 실행(run) 하나 = TC 파일 하나를 검수한 기록, 단계(step) = TC 한 행의 판정.
 * 캡처 그림은 파일(BlobStore, 실행 폴더)에 두고 여기에는 파일 이름만 둔다.
 */

export type StepStatus = 'pass' | 'fail' | 'needs-review' | 'not-run';
export const STEP_STATUSES: readonly StepStatus[] = ['pass', 'fail', 'needs-review', 'not-run'];

/** running: 실행 중 · done: 모든 단계와 결과 쓰기를 마침 · stopped: 중지·오류로 도중에 끝남 */
export type RunStatus = 'running' | 'done' | 'stopped';
export const RUN_STATUSES: readonly RunStatus[] = ['running', 'done', 'stopped'];

/** browser: 브라우저 시뮬레이터 · device: 실제 webOS TV */
export type RunTarget = 'browser' | 'device';

/** web: 웹 화면에서 시작 · cli: 명령줄 실행을 가져옴 */
export type RunSource = 'web' | 'cli';

export interface PlannedStep {
	key: string;
	screen: string;
	callout: string | null;
	label: string;
}

/** 코드·AI 교차 확인 상태 (@auto-qa/judge CrossStatus): 일치 · 불일치 · 판단 불가 · 못 물음 */
export type CrossStatus = 'agree' | 'disagree' | 'uncertain' | 'not-checked';
export const CROSS_STATUSES: readonly CrossStatus[] = ['agree', 'disagree', 'uncertain', 'not-checked'];

/** 단계 하나의 코드·AI 교차 확인 (@auto-qa/judge StepCross). 조건별 내용(items)은 엔진 결과 그대로 */
export interface StepCrossRecord {
	status: CrossStatus;
	model: string;
	counts: Record<string, number>;
	/** 교차 확인으로 단계 판정이 바뀌었는가 (일치 시에만 확정 방식에서 불일치) */
	changed: boolean;
	/** 교차 확인 전 코드 판정 */
	codeStatus: StepStatus | null;
	items: unknown[];
}

/** 실행 전체 교차 확인 요약 (spikes/p0-8-e2e/crossCheck.ts CrossRunSummary) */
export interface RunCrossSummary {
	model: string;
	connected: boolean;
	error: string | null;
	/** mark: 판정은 코드대로 표시만 · review: 불일치면 확인 필요 (예전 결과에는 없음) */
	onDisagree: 'mark' | 'review' | null;
	asked: number;
	planned: number;
	agree: number;
	disagree: number;
	uncertain: number;
	/** 판정이 바뀐 단계 */
	changed: string[];
	ms: number;
}

/** 단계 하나의 판정 (TC 한 행). key = `시트!행` */
export interface StepRecord {
	key: string;
	sheet: string;
	row: number;
	tcId: string | null;
	title: string | null;
	screen: string;
	callout: string | null;
	status: StepStatus;
	/** TC Issue Detail에 쓴 설명 */
	explanation: string;
	basis: string;
	/** 막힌 곳 층 (화면 진입·요소 연결·판정 등). 예전 결과에는 없다 */
	layer: string | null;
	ms: number;
	screenshot: string | null;
	/** 조건별 판정 (엔진 결과 그대로) */
	clauses: unknown[];
	/** 리모컨 입력 경로 (엔진 결과 그대로) */
	trail: unknown[];
	/** 조작 전후 화면 이름 → 파일 */
	shots: Record<string, string> | null;
	/** 코드·AI 교차 확인 (--ai-check로 실행했을 때만) */
	cross: StepCrossRecord | null;
}

/** 사람 판정(원본 QA 결과)과 비교한 정확도. 명령줄 --truth로 실행했을 때만 */
export interface TruthScore {
	/** 비교한 QA 결과 파일 이름 */
	file: string | null;
	/** 사람이 P/F를 적은 단계 수 */
	labelled: number;
	/** 자동으로 Pass/Fail을 낸 단계 수 */
	decided: number;
	/** 사람과 같은 판정 */
	agree: number;
	falsePass: string[];
	falseFail: string[];
}

export interface RunRecord {
	/** 실행 폴더 이름 (tc-시각) */
	id: string;
	tcFile: string;
	tcPath: string | null;
	url: string;
	target: RunTarget;
	source: RunSource;
	status: RunStatus;
	startedAt: string;
	finishedAt: string | null;
	exitCode: number | null;
	planned: PlannedStep[] | null;
	steps: StepRecord[];
	score: TruthScore | null;
	cross: RunCrossSummary | null;
}

export type StatusCounts = Record<StepStatus, number>;

/** 실행 목록 한 줄 (단계 내용 없이) */
export interface RunSummary {
	id: string;
	tcFile: string;
	url: string;
	target: RunTarget;
	source: RunSource;
	status: RunStatus;
	startedAt: string;
	finishedAt: string | null;
	/** 계획한 단계 수 (없으면 저장된 단계 수) */
	planned: number;
	counts: StatusCounts;
	/** 단계 실행 시간 합 */
	durationMs: number;
	/** 이 실행에 든 시트 이름 (가나다순) */
	sheets: string[];
	/** 막힌 곳 층별 단계 수 (층이 없는 단계는 빠짐) */
	layers: Record<string, number>;
	score: TruthScore | null;
	cross: RunCrossSummary | null;
}

/** 한 단계(시트!행)의 실행별 판정 */
export interface StepHistoryEntry {
	runId: string;
	startedAt: string;
	tcFile: string;
	target: RunTarget;
	status: StepStatus;
	layer: string | null;
	/** 설명 첫 줄 */
	explanation: string;
	cross: CrossStatus | null;
}

/** 이 실행의 단계 판정과, 같은 단계를 가진 바로 앞 실행(끝난 것)의 판정 */
export interface StepChange {
	key: string;
	screen: string;
	callout: string | null;
	title: string | null;
	after: StepStatus;
	/** 앞 실행에 이 단계가 없으면 null (처음) */
	before: StepStatus | null;
	previousRunId: string | null;
	previousAt: string | null;
	previousTcFile: string | null;
}

export interface StoreStats {
	runs: number;
	steps: number;
	firstAt: string | null;
	lastAt: string | null;
}

/** 저장소 (PostgreSQL 서버 또는 같은 PostgreSQL 엔진을 내장한 PGlite) */
export interface ResultStore {
	/** postgres: PostgreSQL 서버 · pglite: 내장 PostgreSQL (Docker 없는 PC) */
	readonly kind: 'postgres' | 'pglite';
	/** 실행 하나를 통째로 저장한다 (같은 id면 단계까지 바꿔 쓴다) */
	saveRun(run: RunRecord): Promise<void>;
	getRun(id: string): Promise<RunRecord | null>;
	/** 최근 실행부터 */
	listRuns(options?: { limit?: number; offset?: number }): Promise<RunSummary[]>;
	/** 저장된 실행 id → 상태 (파일과 맞추기용) */
	runStatuses(): Promise<Map<string, RunStatus>>;
	/** 한 단계의 실행별 판정 (최근부터) */
	stepHistory(key: string, limit?: number): Promise<StepHistoryEntry[]>;
	/** 이 실행의 단계마다 바로 앞 실행 판정과 비교 (단계 순서대로). 없는 실행이면 빈 배열 */
	compareWithPrevious(runId: string): Promise<StepChange[]>;
	stats(): Promise<StoreStats>;
	/** 서버 버전 문자열 (예: "PostgreSQL 17.2 …") */
	version(): Promise<string>;
	close(): Promise<void>;
}
