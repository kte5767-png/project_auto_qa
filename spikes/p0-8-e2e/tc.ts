/**
 * P0-8 TC 실행 스파이크: TC 엑셀의 자동 대상 단계를 앱에서 리모컨 키로 실행하고,
 * 기대 결과를 조건으로 나눠(D-037) 코드로 판정한 뒤, 그 TC 파일에 양식 그대로 P/F와 이유를 쓴다(D-040, 쓰기 전 백업).
 * 사람이 P/F를 적은 다른 파일(QA 결과 보고서 등, --truth)과 비교해 일치율을 잰다.
 *
 *   pnpm spike:tc-run <TC.xlsx> --profile spikes/p0-8-e2e/profile.local.json --spec spikes/p0-8-e2e/spec [--truth <QA 결과.xlsx>]
 *   pnpm spike:tc-run --score out/<시각>/result.json --truth <QA 결과.xlsx>
 *   pnpm spike:tc-run --link --profile <앱 프로필.json> --spec <화면설계서 폴더>   (콜아웃 ↔ 앱 요소 자동 연결 채점, D-043 ③)
 *   pnpm spike:tc-run --graph --profile <앱 프로필.json> --spec <화면설계서 폴더>  (화면 이동 지도 채점, 앱을 열지 않음, D-043 ④)
 *   pnpm spike:tc-run [TC.xlsx] --auto --profile <시드 프로필.json> --spec <화면설계서 폴더>   (자동 프로필 만들기, D-043 ③④)
 *
 * 한 단계 = 화면설계서 콜아웃 하나의 사양(표시 내용·개수·키 동작·선택 시).
 *   1. 그 화면까지 간다 (앱 프로필의 진입 경로). 같은 화면의 단계들은 앱을 한 번만 연다 (D-038)
 *   2. 표시 조건(있는지만·개수·정해진 문구·말줄임)은 그 화면에서 콜아웃 요소를 읽어 판정한다
 *   3. 키 동작은 목표 콜아웃 첫 항목으로 간 뒤 키 하나를 누르고 화면설계서와 비교한다.
 *      목표로는 키로 돌아온다: 화면 밖이면 BACK·exit 키 → 이동 지도 길 → 길이 없으면 방향 탐색. 못 돌아오면 그때만 앱을 다시 연다
 *   4. 선택 시(화면 전환·나타나는 것·포커스·선택 불가)는 OK 한 번을 누르고 결과를 본다
 *   순서·키가 정해져 있어 같은 TC·앱이면 같은 결과가 나온다 (재현성, D-005).
 */
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { basename, join, resolve } from 'node:path';
import { parseArgs } from 'node:util';
import { launchBrowser } from '@auto-qa/browser';
import { TextInputError, textFieldScript } from '@auto-qa/core';
import type { Driver, RemoteKey, TextFieldState } from '@auto-qa/core';
import {
	DEFAULT_CORNER_OPTIONS,
	addedItems,
	compareCorner,
	compareMotion,
	cornerOf,
	readCorners,
	fieldOverflows,
	fieldShowsEnd,
	nextResetStep,
	readField,
	sameFingerprint,
	takeDomSnapshot,
	sampleMotion,
	takeFingerprint
} from '@auto-qa/focus';
import type {
	Corner,
	DomSnapshot,
	MotionSample,
	Observation,
	ObservedTarget,
	ScreenFingerprint,
	SnapshotProbe
} from '@auto-qa/focus';
import {
	VERDICT_LABEL,
	aggregateStep,
	checkExactText,
	checkGrid,
	checkMaxCount,
	checkPresence,
	checkToggle,
	focusSubject,
	parseToggleConsequence,
	sameToggle,
	splitClauses,
	toggleStates
} from '@auto-qa/judge';
import type {
	Check,
	CheckResult,
	Clause,
	StepCross,
	StepVerdict,
	ToggleConsequence,
	ToggleSample,
	ToggleState,
	Verdict
} from '@auto-qa/judge';
import {
	DEFAULT_KEYMAP_OPTIONS,
	DEFAULT_ROUTE_OPTIONS,
	buildKeyMap,
	borrowSameName,
	dropSharedLinks,
	buildScreenGraph,
	containedNameScore,
	layoutSignature,
	sameLayout,
	linkScreenToApp,
	defaultFocusTarget,
	matchByName,
	needsReveal,
	nameScore,
	overrideKeyTexts,
	parseOperation,
	planRoute,
	revealKey,
	revealedLink,
	splitTitle,
	learnAliases,
	withLearnedAliases,
	withCalloutNames
} from '@auto-qa/planner';
import type {
	AppCalloutLink,
	AppScreenLink,
	KeyAction,
	KeyMapOptions,
	LayoutSignature,
	NavCallout,
	NavScreen,
	OperationPlan,
	ScreenEdge
} from '@auto-qa/planner';
import type { SpecKey } from '@auto-qa/spec';
import {
	listValuesAt,
	normalize,
	readListValidations,
	readWorkbook,
	resultCellWrites,
	resultVocabulary,
	suggestProfile,
	writeResultInPlace
} from '@auto-qa/tc';
import type { ResultWrite, StepResult, TcCase, TcStep } from '@auto-qa/tc';
import {
	DEFAULT_LOADING_SELECTOR,
	KEY_LABEL,
	Session,
	absenceSubject,
	checkSpecMove,
	focusText,
	jsonFiles,
	loadGraphScreens,
	sectionMockups,
	loadNavScreens,
	note,
	onTrail,
	record,
	runEntry,
	stateChangeCount,
	target,
	viewOptions
} from './common';
import { consequenceVerdict } from './consequence';
import { marqueeVerdict, startedMoving } from './marquee';
import { isKeyboardReference, judgeKeyboard, keyboardPlan } from './keyboard';
import { reachWithRetry } from './reachRetry';
import { parseSheetList, selectSteps } from './selectSteps';
import type { TcKeyTexts, Trail } from './common';
import { BrowserHost, WebOsHost } from './host';
import { exceptionCallouts, matchTitle, sameData, stepTestData, titlePattern } from './stepData';
import { screenByTcWords, tcEntryFocus, tcScreenTexts } from './tcWords';
import type { TcEntryFocus } from './tcWords';
import type { AppHost } from './host';
import {
	LINK_REPORT_FORMAT,
	autoProbes,
	draftCallouts,
	gradeScreen,
	linkReportText,
	summarize,
	truthProbes
} from './linkReport';
import type { LinkRow } from './linkReport';
import { GRAPH_REPORT_FORMAT, gradeGraph, graphReportText, profileMoves, summarizeGraph } from './graphReport';
import { DEFAULT_LIVE_OPTIONS, LiveReporter, isRunId } from './live';
import { ASSIST_PROMPT_VERSION, askPicks, DEFAULT_PICK_OPTIONS, OllamaClient } from '@auto-qa/llm';
import { applyLinkPick, applyTargetPicks, entryRefs, linkJob, targetTasks } from './aiAssist';
import type { LinkJob } from './aiAssist';
import { crossCheckSteps, crossReportText, crossRunText, DEFAULT_CROSS_RUN, stepsUnder } from './crossCheck';
import type { CrossRunSummary } from './crossCheck';
import {
	PROFILE_FORMAT,
	buildRegistry,
	calloutMark,
	entryPath,
	isCancelText,
	resetConfig,
	validateProfile
} from './profile';
import type { AppProfile, CalloutDef, ElementRegistry, ScreenDef } from './profile';
import {
	DEFAULT_AUTO_OPTIONS,
	PENDING_DETECT,
	autoScreen,
	blankProfile,
	isAutoRunId,
	parseTestData,
	charLimitIn,
	charLimitOf,
	chooseDetects,
	edgeEntry,
	familyBase,
	previousPage,
	preferNew,
	extendPlan,
	inChapter,
	inputCallout,
	limitPlan,
	planAutoEntries,
	rerouteEntry,
	focusedSection,
	matchSections,
	sameView,
	noSeedOf,
	endsWithTyping,
	seedOf,
	screenNamesFrom,
	seedQuery,
	settleDetect
} from './autoProfile';
import type { AutoPlanItem, SectionStep } from './autoProfile';
import { decodePng } from './png';
import { menuEntry, menuItemById, seedMenu, sheetMenuTargets, tabTarget, tcMenuTargets } from './menuEntry';
import { discoverMenu, discoveredEntry, menuSpecName } from './menuDiscover';
import { staysOnScreen } from './stayOnScreen';
import { entryReportText, gradeEntry, truthDetectProbe } from './entryGrade';
import { deadEndLanding, landingScreen, linkedRatio, preferDataEntry, ratioText, reachCount } from './landing';
import { stateEntry, stateTargets } from './stateEntry';
import type { EntryRow } from './entryGrade';
import { DEFAULT_TIMING, parseCalloutRef } from './scenario';
import type { ElementDef, EntryStep, Timing } from './scenario';

const { values, positionals } = parseArgs({
	allowPositionals: true,
	options: {
		profile: { type: 'string' },
		spec: { type: 'string', multiple: true, default: [] },
		/**
		 * --auto: 목업 그림이 든 화면설계서 내보내기 (Figma 플러그인 "이미지 포함"). 메뉴 화면 아래 섹션 화면을 ▼로 내려가며
		 * 목업 배치와 맞춰 찾는다. 없으면 --spec 파일에 그림이 있을 때만
		 */
		'spec-images': { type: 'string', multiple: true, default: [] },
		/** 화면설계서 번호 앞부분 (기본 4 = 4.x). TC 실행에서 --sheet를 주면 쓰지 않는다 */
		screen: { type: 'string', default: '4' },
		/** 이 시트들의 자동 대상 단계만 (쉼표로 구분, 예: Search,Settings). 웹 "검수할 시트" */
		sheet: { type: 'string' },
		/** 이 단계만 (예: Search!9,Search!10) */
		only: { type: 'string' },
		url: { type: 'string' },
		/** 실제 webOS TV에서 실행 (.env의 WEBOS_* 설정, 페어링 키는 .data/devices). 없으면 브라우저 시뮬레이터 */
		device: { type: 'boolean', default: false },
		/** TV 앱 ID (없으면 .env의 WEBOS_APP_ID) */
		app: { type: 'string' },
		headed: { type: 'boolean', default: false },
		slow: { type: 'string' },
		scale: { type: 'string', default: 'auto' },
		out: { type: 'string', default: join(import.meta.dirname, 'out') },
		/** 실행 없이 지난 결과(result.json)를 사람 판정과 비교 */
		score: { type: 'string' },
		/** TC 실행 대신 콜아웃 ↔ 앱 요소 자동 연결을 프로필 대응(정답)과 비교 (D-043 ③) */
		link: { type: 'boolean', default: false },
		/** TC 실행 대신 화면설계서 화면 이동 지도를 프로필 진입 경로와 비교 (앱을 열지 않음, D-043 ④) */
		graph: { type: 'boolean', default: false },
		/** TC 실행 대신 자동 프로필 만들기: 시드만 쓰고 이동 지도를 따라 들어가며 콜아웃·진입·표시를 만든다 (D-043 ③④) */
		auto: { type: 'boolean', default: false },
		/**
		 * --auto: 시드 없이 (결정로그 초안 2026-12-03-시드없는자동프로필). --profile은 채점 정답으로만 쓰고, 그 프로필에서는
		 * 앱 주소·수치 설정·테스트 데이터만 가져온다. 메뉴는 첫 화면에서 TC 시트 이름 글자로 찾는다 (menuDiscover.ts)
		 */
		'no-seed': { type: 'boolean', default: false },
		/**
		 * --auto: 테스트 데이터 (이름=값, 여러 번). 앱 데이터를 알아야 하는 시험 입력(예: 결과가 나오는 검색어 query=inche).
		 * 주어진 프로필의 testData보다 이긴다. 웹 "자동으로 만들기"가 프로필 없이 넘긴다
		 */
		data: { type: 'string', multiple: true, default: [] },
		/** 사람이 P/F 열에 결과를 적은 엑셀 (QA 결과 보고서 등, 실행할 TC 파일과 다른 파일) */
		truth: { type: 'string' },
		/** 일부러 틀린 TC의 바꾼 목록 (mutate.ts가 만든 <TC>.mutations.json) — 바꾼 조건을 Fail로 잡았는지 잰다 */
		mutations: { type: 'string' },
		/** TC 파일에 이미 값이 있는 P/F·이유 칸도 덮어쓴다 (다시 검수할 때) */
		overwrite: { type: 'boolean', default: false },
		/** 실행 폴더 이름 (사용자 UI가 정해 넘긴다, tc-로 시작, --auto는 auto-로 시작). 없으면 시각으로 만든다 */
		run: { type: 'string' },
		/** 실시간 앱 화면(live.jpg)을 다시 쓰는 최소 간격 ms. 0이면 받지 않는다 (사용자 UI 미리보기용, 판정과 무관) */
		'live-frame-ms': { type: 'string', default: String(DEFAULT_LIVE_OPTIONS.frameMs) },
		/**
		 * 코드·AI 교차 판정 (D-045, 결정 초안 D-054): 모든 단계를 코드로 판정하고 브라우저를 닫은 뒤, 코드가 판정한 조건을
		 * 로컬 모델(Ollama)에도 따로 물어 비교하고, 코드가 정하지 못한 조건에는 AI 의견을 붙인다
		 */
		'ai-check': { type: 'boolean', default: false },
		'ai-model': { type: 'string', default: DEFAULT_CROSS_RUN.model },
		/** Ollama 주소 (이 PC만, 기본 .env의 OLLAMA_HOST 또는 127.0.0.1:11434) */
		'ai-host': { type: 'string' },
		/** 교차 확인에 쓸 최대 시간 (분). 넘기면 남은 조건은 묻지 않는다 */
		'ai-budget-min': { type: 'string', default: String(DEFAULT_CROSS_RUN.budgetMs / 60_000) },
		/** 코드와 AI가 다를 때: mark = 판정은 코드대로 표시만, review = 일치 시에만 확정(불일치면 확인 필요) */
		'ai-on-disagree': { type: 'string', default: DEFAULT_CROSS_RUN.onDisagree },
		/**
		 * 로컬 AI로 TC 해석·요소 연결 보조 (결정 초안 D-055): 코드가 정하지 못한 곳만 보기 중에서 고르게 한다.
		 * TC 실행: 키 동작 문장의 대상을 코드가 키 방향으로 추정한 곳(코드 추정과 같을 때만 확정, 브라우저 열기 전).
		 * --auto·--link: 점수가 비슷해 애매한 콜아웃 연결(코드 근접 후보 안에서, 브라우저를 닫은 뒤)
		 */
		'ai-assist': { type: 'boolean', default: false }
	}
});
const cwd = process.env['INIT_CWD'] ?? process.cwd();

/** 이 PC의 Ollama (--ai-host, 없으면 .env OLLAMA_HOST, 기본 127.0.0.1:11434). OllamaClient는 로컬 주소만 받는다 */
function localAi(): OllamaClient {
	const host = values['ai-host'] ?? process.env['OLLAMA_HOST'] ?? '127.0.0.1:11434';
	return new OllamaClient({ host: /^https?:\/\//.test(host) ? host : `http://${host}` });
}

const pickOptions = (): typeof DEFAULT_PICK_OPTIONS => ({ ...DEFAULT_PICK_OPTIONS, model: values['ai-model'] });

/** 화면 하나의 채점 재료 (AI가 연결을 바꾸면 그 콜아웃만 다시 채점) */
interface Grading {
	nav: NavScreen;
	snap: DomSnapshot;
	again: DomSnapshot | null;
	probes: SnapshotProbe[];
}

/** 바뀐 콜아웃 한 줄만 다시 채점해 rows에서 바꾼다 (다시 읽은 화면은 예전 선택자로 찍은 것이라 검증 칸은 비움) */
function regrade(rows: LinkRow[], job: LinkJob, link: AppCalloutLink, g: Grading): void {
	const [row] = gradeScreen(job.screen, { screenId: job.screen, callouts: [link] }, g.snap, null, g.probes);
	const at = rows.findIndex((r) => r.screen === job.screen && r.no === job.no);
	if (row !== undefined && at >= 0) rows[at] = row;
}

/** 처음 채점 뒤 바뀐 콜아웃(같은 이름 빌림·화면을 움직여 찾음) 한 줄을 그 연결을 고른 화면으로 다시 채점한다 */
function regradeRow(
	rows: LinkRow[],
	screen: string,
	link: AppCalloutLink,
	snap: DomSnapshot,
	probes: SnapshotProbe[]
): void {
	const [row] = gradeScreen(screen, { screenId: screen, callouts: [link] }, snap, null, probes);
	const at = rows.findIndex((r) => r.screen === screen && r.no === link.no);
	if (row !== undefined && at >= 0) rows[at] = row;
}

/** 애매한 콜아웃 연결을 로컬 AI에게 코드 근접 후보 중에서 고르게 한다 (브라우저를 닫은 뒤). 바꾼 연결과 기록 줄을 돌려준다 */
async function assistLinks(
	jobs: readonly LinkJob[],
	current: (job: LinkJob) => AppCalloutLink | undefined,
	snapOf: (screen: string) => DomSnapshot | undefined
): Promise<{ changed: { job: LinkJob; link: AppCalloutLink }[]; notes: string[] }> {
	if (jobs.length === 0)
		return { changed: [], notes: ['- 물을 콜아웃 없음 (애매한 연결이 없거나 진입 경로가 쓰는 콜아웃)'] };
	console.log(`\n로컬 AI 연결 보조 (${values['ai-model']}): 애매한 콜아웃 ${jobs.length}개`);
	const picks = await askPicks(
		localAi(),
		jobs.map((j) => j.task),
		pickOptions()
	);
	const changed: { job: LinkJob; link: AppCalloutLink }[] = [];
	const notes: string[] = [];
	for (const [i, job] of jobs.entries()) {
		const link = current(job);
		const snap = snapOf(job.screen);
		const pick = picks[i];
		if (link === undefined || snap === undefined || pick === undefined) continue;
		const r = applyLinkPick(job, link, pick, snap);
		notes.push(`- ${r.note}`);
		console.log(`  ${r.note}`);
		if (r.changed) changed.push({ job, link: r.link });
	}
	return { changed, notes };
}
/** 저장소 루트 (.env·.data가 있는 곳) */
const ROOT = resolve(import.meta.dirname, '../..');

// ── 결과 모양 ───────────────────────────────────────────

type StepStatus = Verdict | 'not-run';
const STATUS_LABEL: Record<StepStatus, string> = { ...VERDICT_LABEL, 'not-run': '미실행' };

interface StepRun {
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
	results: {
		clause: string;
		kind: string;
		oracle: string;
		verdict: Verdict | null;
		explanation: string;
		/** 조건 값 (개수 상한·문구 등) */
		value?: string | number | null;
		/** 코드가 잰 값 (보인 개수 등) */
		observed?: number;
		/** 이 조건을 본 화면 (shots 이름). 없으면 진입 화면(screenshot) */
		shots?: string[];
	}[];
	trail: Trail[];
	screenshot: string | null;
	/** 조작 전후 화면 (AI 검토용, D-045): 이름 → 파일. 예: { "ok-before": "Search-34-ok-before.png", "ok-after": … } */
	shots?: Record<string, string>;
	ms: number;
	/** 코드·AI 교차 판정 (--ai-check) */
	cross?: StepCross;
}

const RESULT_FORMAT = 'auto-qa/tc-run-result';
const PROGRESS_FORMAT = 'auto-qa/tc-run-progress';

// ── 판정 조각 ───────────────────────────────────────────

function res(clause: Clause, check: Check, verdict: Verdict | null, explanation: string): CheckResult {
	const oracle = check.method === 'ai' ? 'ai' : verdict === null ? 'none' : 'code';
	return { clause, check, verdict, explanation, oracle, confidence: null };
}

const KEY_OF: Record<string, RemoteKey> = {
	up: 'UP',
	down: 'DOWN',
	left: 'LEFT',
	right: 'RIGHT',
	ok: 'OK',
	back: 'BACK'
};

// ── 화면 세션: 같은 화면 단계는 앱을 한 번만 연다 ──────────

interface Ctx {
	/** 앱을 여는 곳 (브라우저 시뮬레이터 또는 TV) */
	host: AppHost;
	profile: AppProfile;
	registry: ElementRegistry;
	timing: Timing;
	pauseMs: number;
	url: string;
	keyMaps: Map<string, KeyAction[]> | null;
	/** 화면설계서 문장만으로 만든 이동 지도 (TC와 다른 곳 설명용). null이면 화면설계서 없음 */
	specKeyMaps: Map<string, KeyAction[]> | null;
	/** 콜아웃 이름(화면설계서 + TC 단계 이름 + 프로필 이름)·위치. 키 동작을 TC 문장으로 해석할 때 쓴다 (D-046) */
	navs: Map<string, NavScreen>;
	options: KeyMapOptions;
	/** 실행 중 상황을 사용자 UI에 알림 (판정과 무관) */
	live: LiveReporter;
	/** 화면별 TC 글 (tcWords.ts). 나타남 문장이 화면 이름 대신 그 화면에 있는 것을 부를 때 도착 화면을 찾는다 */
	tcTexts?: ReadonlyMap<string, string>;
	/** 화면별 기본 포커스 (TC가 말한 것, tcWords.ts). "Default 포커스 항목" 판정에 화면설계서보다 먼저 쓴다 */
	tcEntryFocus?: ReadonlyMap<string, TcEntryFocus>;
}

interface ScreenSession {
	screen: string;
	session: Session;
	/** 그 화면에 막 들어왔을 때의 관찰 (진입 시 포커스 확인용) */
	entryObs: Observation;
	opened: number;
	/** 진입을 마쳤을 때의 키 수. 같으면 진입 직후(아직 아무 키도 안 누름) */
	freshAt: number;
	/** 진입에 쓴 테스트 데이터 (단계마다 다를 수 있음 — 다르면 다시 들어간다) */
	data: Record<string, string>;
}

/** 열려 있는 앱: 드라이버 하나를 계속 쓰고, 처음 화면 지문을 기억한다 (D-039) */
interface AppSession {
	driver: Driver;
	home: ScreenFingerprint;
	/** 실시간 화면 멈추기 */
	stopView: (() => Promise<void>) | null;
	/** 앱 닫기 (브라우저: 컨텍스트, TV: 연결은 둔다) */
	close: () => Promise<void>;
}

/** 목표에 못 간 이유. again = 처음 화면부터 다시 가 보면 될 수 있음 */
interface Miss {
	reason: string;
	again: boolean;
}

const OPPOSITE: Record<string, RemoteKey> = { up: 'DOWN', down: 'UP', left: 'RIGHT', right: 'LEFT' };

/** 목록 콜아웃 안에서 이전 항목으로 가는 키 (화면설계서의 "이전 항목", 없으면 "다음 항목" 키의 반대) */
function listPrevKey(actions: readonly KeyAction[], no: string): RemoteKey | null {
	const own = actions.filter((a) => a.from === no && a.effect.kind === 'step');
	const prev = own.find((a) => a.effect.kind === 'step' && a.effect.delta < 0);
	if (prev !== undefined) return KEY_OF[prev.key] ?? null;
	const next = own.find((a) => a.effect.kind === 'step' && a.effect.delta > 0);
	return next === undefined ? null : (OPPOSITE[next.key] ?? null);
}

/** 목록 콜아웃 안에서 다음 항목으로 가는 키 (화면설계서·TC의 "다음 항목", 없으면 "이전 항목" 키의 반대) */
function listNextKey(actions: readonly KeyAction[], no: string): RemoteKey | null {
	const own = actions.filter((a) => a.from === no && a.effect.kind === 'step');
	const next = own.find((a) => a.effect.kind === 'step' && a.effect.delta > 0);
	if (next !== undefined) return KEY_OF[next.key] ?? null;
	const prev = own.find((a) => a.effect.kind === 'step' && a.effect.delta < 0);
	return prev === undefined ? null : (OPPOSITE[prev.key] ?? null);
}

const sleep = (ms: number): Promise<void> => new Promise((r) => setTimeout(r, ms));

/**
 * 입력란 조건 (judge input: max·trim·ellipsis·tail·head). 목표 입력란에 글자를 넣고 입력란 모양을 본다.
 * 입력 중 조건(max·tail·ellipsis)을 먼저 보고, 확정(검색)이 필요한 조건(trim·head)은 하나씩 다시 가서 넣고 확정한다.
 * 넣는 글자는 입력란에 이미 있는 글자(진입 경로가 넣은 검색어)를 늘려 쓰고, 없으면 "a"
 */
async function checkInputs(
	runner: Runner,
	screen: string,
	no: string,
	items: readonly { clause: Clause; check: Check }[],
	trail: Trail[]
): Promise<CheckResult[]> {
	const { ctx } = runner;
	const out: CheckResult[] = [];
	const value = (c: Check): string => String(c.value);
	/**
	 * 넣을 글자의 바탕: 테스트 검색어(testData.query, 결과가 나오는 글자), 없으면 처음 가 봤을 때 입력란에 있던 글자
	 * (진입 경로가 넣은 검색어), 그것도 없으면 "a". 글자 수 초과 화면처럼 입력란에 상한을 채운 글자가 들어 있으면
	 * 그 글자를 늘려 쓰면 상한에 막혀 확인할 수 없으므로 테스트 검색어를 먼저 쓴다
	 */
	let origin: string | null = null;
	const query = ctx.profile.testData?.[DEFAULT_AUTO_OPTIONS.queryKey];
	const baseOf = (current: string): string => {
		if (origin === null) origin = query !== undefined && query.trim() !== '' ? query.trim() : current.trim() || 'a';
		return origin;
	};
	const typing = items.filter((i) => !['trim', 'head'].includes(value(i.check)));
	const submits = items.filter((i) => ['trim', 'head'].includes(value(i.check)));
	/** 목표 입력란에 가서 글자를 받을 수 있게 한다 (안 되면 OK 한 번: 편집 상태·TV 키보드). 이유 또는 지금 값 */
	const prepare = async (): Promise<{ error: string } | { value: string }> => {
		const miss = await runner.reach(screen, no, trail);
		if (miss !== null) return { error: miss.reason };
		const read = (): Promise<TextFieldState> =>
			runner.session.driver.evaluate<TextFieldState>(textFieldScript('read'));
		let st = await read();
		if (!st.editable) {
			const r = await runner.session.press('OK');
			record(trail, { key: 'OK', focus: focusText(r.obs), stable: r.stable }, '    입력 ');
			st = await read();
		}
		return st.editable
			? { value: st.value }
			: { error: `입력란에 글자를 넣을 수 없음 (포커스 ${focusText(await runner.session.observe())})` };
	};
	const type = async (text: string, submit: boolean): Promise<string | null> => {
		try {
			await runner.session.driver.typeText(text, { replace: true, submit });
			record(
				trail,
				{ key: null, focus: `글자 ${text.length}자 넣음${submit ? ' + 확인' : ''}`, stable: true },
				'    입력 '
			);
			if (submit) await runner.session.settle(ctx.timing.readyTimeoutMs);
			return null;
		} catch (e) {
			if (e instanceof TextInputError) return e.message;
			throw e;
		}
	};
	const longOf = (base: string, min: number): string => {
		const unit = `${base} `;
		return unit.repeat(Math.ceil(min / unit.length)).trim();
	};

	if (typing.length > 0) {
		ctx.live.phase('입력란 조건 확인 중');
		const p = await prepare();
		if ('error' in p) for (const { clause, check } of typing) out.push(res(clause, check, 'needs-review', p.error));
		else {
			const base = baseOf(p.value);
			for (const { clause, check } of typing.filter((i) => value(i.check).startsWith('max:'))) {
				const n = Number(value(check).slice(4));
				const error = await type('a'.repeat(n + 10), false);
				if (error !== null) {
					out.push(res(clause, check, 'needs-review', error));
					continue;
				}
				const v = await readField(runner.session.driver);
				const len = v.value.length;
				out.push(
					res(
						clause,
						check,
						len <= n ? 'pass' : 'fail',
						`${n + 10}자를 넣음 → 입력란 ${len}자${v.maxLength === null ? '' : ` (maxlength ${v.maxLength})`}`
					)
				);
			}
			const shape = typing.filter((i) => ['tail', 'ellipsis'].includes(value(i.check)));
			if (shape.length > 0) {
				const error = await type(longOf(base, 120), false);
				const v = await readField(runner.session.driver);
				for (const { clause, check } of shape) {
					if (error !== null) out.push(res(clause, check, 'needs-review', error));
					else if (!fieldOverflows(v))
						out.push(res(clause, check, null, '넣은 글자가 칸을 넘치지 않아 확인할 수 없음'));
					else if (value(check) === 'tail')
						out.push(
							res(
								clause,
								check,
								fieldShowsEnd(v) ? 'pass' : 'fail',
								fieldShowsEnd(v)
									? '입력 중 넘치는 글자의 끝(최근 글자)이 보임'
									: `입력 중 끝이 보이지 않음 (scrollLeft ${v.scrollLeft} / 넘친 폭 ${v.scrollWidth - v.clientWidth})`
							)
						);
					else
						out.push(
							res(
								clause,
								check,
								v.textOverflow === 'ellipsis' ? 'pass' : 'fail',
								v.textOverflow === 'ellipsis'
									? '넘치는 입력값에 말줄임(text-overflow: ellipsis)'
									: `넘치는 입력값에 말줄임이 아님 (text-overflow: ${v.textOverflow})`
							)
						);
				}
			}
		}
	}

	for (const { clause, check } of submits) {
		ctx.live.phase('입력 → 확정 결과 확인 중');
		const p = await prepare();
		if ('error' in p) {
			out.push(res(clause, check, 'needs-review', p.error));
			continue;
		}
		const base = baseOf(p.value);
		const text = value(check) === 'trim' ? `  ${base}  ` : longOf(base, 120);
		const error = await type(text, true);
		if (error !== null) {
			out.push(res(clause, check, 'needs-review', error));
			continue;
		}
		const v = await readField(runner.session.driver);
		if (!v.found) {
			out.push(res(clause, check, 'needs-review', '확정 뒤 화면에서 입력란을 찾지 못함'));
			continue;
		}
		if (value(check) === 'trim') {
			const ok = v.value === base;
			out.push(
				res(
					clause,
					check,
					ok ? 'pass' : v.value !== v.value.trim() ? 'fail' : 'needs-review',
					ok
						? `"  ${base}  " 확정 → 입력란 "${v.value}" (앞뒤 공백 제거)`
						: `"  ${base}  " 확정 → 입력란 "${v.value}"`
				)
			);
		} else if (!fieldOverflows(v)) {
			out.push(res(clause, check, null, '확정 뒤 입력값이 칸을 넘치지 않아 확인할 수 없음'));
		} else if (v.focused && v.scrollLeft > 1) {
			// 확정 뒤에도 입력란이 편집 중이면 "검색 후" 모습이 아니다 (TV는 키보드 확인으로 편집을 끝낸다) — Fail로 단정하지 않음
			out.push(
				res(
					clause,
					check,
					'needs-review',
					`확정 뒤에도 입력란이 편집 중이라 검색 후 모습을 볼 수 없음 (scrollLeft ${v.scrollLeft}) — TV 키보드로 확인`
				)
			);
		} else {
			out.push(
				res(
					clause,
					check,
					v.scrollLeft <= 1 ? 'pass' : 'fail',
					v.scrollLeft <= 1
						? '확정 뒤 입력값이 처음부터 보임'
						: `확정 뒤 입력값이 처음부터 보이지 않음 (scrollLeft ${v.scrollLeft}${v.focused ? ', 입력란이 아직 편집 중' : ''})`
				)
			);
		}
	}
	return out;
}

/**
 * 조작 → 결과 (planner parseOperation):
 * - closed: 목표에서 문장의 키를 차례로 누른 뒤 이 화면(팝업)이 닫혔는지
 * - uninterrupted: 목표에서 OK(선택) 바로 뒤, 끝나기 전에 이 콜아웃에서 "동작 없음"인 키를 끼워 넣고, 자리 잡은 뒤
 *   OK가 가는 곳(화면 최상단 Default 포커스 항목)이 화면 위쪽 안에 보이는지 (스크롤이 중간에 멈추지 않았는지)
 */
/** 토글 판정용 포커스 요소 표시: 위치·id는 상태와 무관하게 같은 요소를 가리키고, 상태는 aria·체크·클래스·글자 */
function toggleSample(o: Observation): ToggleSample {
	const f = o.focus;
	if (f === null) return { identity: null, state: '', text: '' };
	return { identity: `${f.spotlightId ?? f.tag}@${f.rect[0]},${f.rect[1]}`, state: f.state, text: f.text };
}

/** 토글 확인 결과와 OK 전후 상태 표시 (켜고 끈 상태에 따른 결과를 볼 때 두 상태를 알아보는 데 쓴다) */
interface ToggleOutcome {
	result: CheckResult;
	before: ToggleSample;
	first: ToggleSample;
}

/** "On/Off 가능": 목표에서 OK → 상태가 바뀌는지, 다시 OK → 처음으로 돌아오는지 (다음 단계가 같은 상태에서 시작하도록 되돌린다) */
async function checkToggleClause(
	runner: Runner,
	screen: string,
	no: string,
	element: string,
	clause: Clause,
	check: Check,
	trail: Trail[]
): Promise<ToggleOutcome | CheckResult> {
	const miss = await runner.reach(screen, no, trail);
	if (miss !== null) return res(clause, check, 'needs-review', miss.reason);
	runner.ctx.live.phase('켜고 끄기 확인 중');
	const before = toggleSample(await runner.session.observe());
	const a = await runner.session.press('OK');
	record(trail, { key: 'OK', focus: focusText(a.obs), stable: a.stable }, '    토글 ');
	const first = toggleSample(a.obs);
	let second: ToggleSample | null = null;
	// 같은 요소에 머물렀을 때만 다시 눌러 되돌린다 (다른 곳으로 갔으면 OK를 더 누르지 않음)
	if (before.identity !== null && first.identity === before.identity) {
		const b = await runner.session.press('OK');
		record(trail, { key: 'OK', focus: focusText(b.obs), stable: b.stable }, '    되돌림 ');
		second = toggleSample(b.obs);
	}
	const r = checkToggle(before, first, second, element);
	if (!r.restored) console.log(`      [주의] ${r.explanation} — 다음 단계 상태가 달라질 수 있음`);
	return { result: res(clause, check, r.verdict, r.explanation), before, first };
}

interface ConsequenceItem {
	clause: Clause;
	check: Check;
	c: ToggleConsequence;
}

/** 결과를 볼 대상: 요소, 그 요소의 화면, 볼 화면 (같은 패널에서 진입이 가장 가벼운 화면 — 글자 입력·선택이 적은 것) */
interface ConsequenceTarget {
	element: string;
	screen: string;
	view: string;
}

/**
 * 결과 문장의 대상("최근 검색어 영역") → 콜아웃 요소. 토글 자신(toggleRef, 예: "4.4#1")은 대상이 아니다.
 * 고르지 못하면 이유 (이름이 맞는 후보가 없음 / 비슷한 후보가 둘 이상 / 그 화면 프로필 없음)
 */
function consequenceTarget(runner: Runner, subject: string, toggleRef: string): ConsequenceTarget | string {
	const { ctx } = runner;
	const candidates = Object.entries(ctx.registry.elements).filter(
		([n, e]) => !n.startsWith('@') && e.callout !== undefined && e.callout !== toggleRef
	);
	const namesOf = ([n, e]: (typeof candidates)[number]): string[] => [n, ...(e.names ?? [])];
	const m = matchByName(subject, candidates, namesOf, ctx.options);
	if (m === null) {
		const near = candidates
			.map((c) => ({
				name: c[0],
				score: Math.max(0, ...namesOf(c).map((x) => containedNameScore(subject, x, ctx.options)))
			}))
			.filter((x) => x.score > 0)
			.sort((a, b) => b.score - a.score)
			.slice(0, 3);
		return near.length === 0
			? `"${subject}"과 이름이 맞는 콜아웃이 없음`
			: `"${subject}" 후보를 하나로 정할 수 없음 (${near.map((x) => `${x.name} ${x.score.toFixed(2)}`).join(', ')})`;
	}
	const [element, def] = m.match;
	const screen = (def.callout ?? '').split('#')[0] ?? '';
	if (ctx.profile.screens[screen] === undefined) return `${element}의 화면 ${screen}이 프로필에 없음`;
	// 그 화면 진입 경로가 대상이 나타나기를 기다리면(4.3 "최근 검색어가 있을 경우") 없어야 하는 상태에서는 못 들어간다.
	// 같은 패널로 표시되는 화면과 진입 경로가 거치는 앞 화면(4.3 ← 4.2: 앞 화면 위에 영역이 더해짐) 중
	// 대상을 기다리지 않고, 글자 입력·OK가 가장 적은 화면에서 본다
	const weight = (sc: string): number | null => {
		const path = entryPath(ctx.profile, ctx.registry, sc);
		if (path.some((p) => 'waitFor' in p && p.waitFor === element)) return null;
		return path.reduce((w, p) => w + ('type' in p ? 10 : 'press' in p && p.press === 'OK' ? 1 : 0), 0);
	};
	const upstream: string[] = [];
	for (let sc = ctx.profile.screens[screen]?.from; sc !== undefined && !upstream.includes(sc);) {
		upstream.push(sc);
		sc = ctx.profile.screens[sc]?.from;
	}
	const views = Object.keys(ctx.profile.screens)
		.filter((sc) => sc === screen || runner.sameDetect(sc, screen) || upstream.includes(sc))
		.map((sc) => ({ sc, w: weight(sc) }))
		.filter((v): v is { sc: string; w: number } => v.w !== null)
		.sort((a, b) => a.w - b.w);
	const view = views[0]?.sc;
	return view === undefined
		? `${element}를 볼 수 있는 화면이 없음 (진입 경로가 모두 그 요소를 기다림)`
		: { element, screen, view };
}

const STATE_LABEL: Record<ToggleState, string> = { on: '켜짐', off: '꺼짐' };

/**
 * 켜고 끈 상태에 따른 결과 ("Off한 경우 … 최근 검색어 영역 제공하지 않음", "Off -> On … 저장된 기록 보여줌"):
 * 1) 대상 화면에 들어가 기준을 본다 (그 화면 진입 경로가 기록을 만든다). 2) 토글 화면에서 OK로 상태를 바꾸고
 * 3) 볼 화면에 다시 들어가(앱을 다시 열지 않음) 대상이 보이는지 본다. 문장 순서대로 상태를 바꾸고, 끝나면 처음 상태로
 * 되돌린 뒤 되돌아왔는지 확인한다. 앱을 다시 열게 되면(상태가 처음으로 돌아갔을 수 있음) 판정하지 않는다
 */
async function checkToggleConsequences(
	runner: Runner,
	toggleScreen: string,
	no: string,
	items: readonly ConsequenceItem[],
	toggle: ToggleOutcome,
	trail: Trail[]
): Promise<CheckResult[]> {
	const out: CheckResult[] = [];
	const review = (list: readonly ConsequenceItem[], why: string): void => {
		for (const { clause, check } of list) out.push(res(clause, check, 'needs-review', why));
	};
	if (toggle.result.verdict !== 'pass') {
		review(items, `켜고 끄기가 확인되지 않아 상태에 따른 결과를 볼 수 없음 (${toggle.result.explanation})`);
		return out;
	}
	const states = toggleStates(toggle.before, toggle.first);
	if (states === null) {
		review(items, 'OK 전후 상태 표시로 켜짐·꺼짐을 정할 수 없어 상태에 따른 결과를 볼 수 없음');
		return out;
	}
	const sample = { [states.a]: toggle.before, [states.b]: toggle.first } as Record<ToggleState, ToggleSample>;

	// 대상: 이름으로 찾고, 못 찾으면 앞 조건의 대상 ("저장된 기록" = 앞 문장의 최근 검색어 영역)
	let last: ConsequenceTarget | null = null;
	const resolved: (ConsequenceItem & { t: ConsequenceTarget; note: string })[] = [];
	for (const it of items) {
		const t = consequenceTarget(runner, it.c.subject, `${toggleScreen}#${no}`);
		if (typeof t !== 'string') {
			last = t;
			resolved.push({ ...it, t, note: '' });
		} else if (last !== null) {
			resolved.push({ ...it, t: last, note: ` ("${it.c.subject}" = 앞 조건의 ${last.element})` });
		} else {
			review([it], `대상 요소를 정하지 못해 확인할 수 없음: ${t}`);
		}
	}
	if (resolved.length === 0) return out;
	const { ctx } = runner;
	ctx.live.phase('켜고 끈 상태에 따른 결과 확인 중');
	const look = async (t: ConsequenceTarget, keep: boolean): Promise<ObservedTarget | string> => {
		const e = await runner.open(t.view, trail, keep);
		if (e !== null) return `${t.view} 화면에 가지 못함: ${e}`;
		return target(await runner.observeAs(t.screen), t.element) ?? `${t.element}을(를) 관찰하지 않음`;
	};
	// 상태를 바꾼 뒤의 결과는 늦게 그려지거나(저장된 기록을 불러옴) 늦게 사라질 수 있다. 판정이 바뀔 수 있는 쪽으로
	// 정해진 시간까지 기다려 본다: 지금 안 보이면 나타나는지, 없어야 하는데 보이면 사라지는지 (바뀌면 바로 끝남, 고정 대기 아님).
	// 보여야 하고 이미 보이면 기다리지 않는다
	const settle = async (t: ConsequenceTarget, v: ObservedTarget, shown: boolean): Promise<ObservedTarget> => {
		const shownNow = v.visible > 0;
		if (shown && shownNow) return v;
		const o = await runner.untilAs(
			t.screen,
			(x) => (target(x, t.element)?.visible ?? 0) > 0 !== shownNow,
			ctx.timing.consequenceWaitMs
		);
		return o === null ? v : (target(o, t.element) ?? v);
	};
	// 처음 상태(되돌릴 상태)와 지금 상태
	const st: { original: ToggleState | null; current: ToggleState | null } = { original: null, current: null };
	const setState = async (want: ToggleState): Promise<string | null> => {
		st.current = null;
		const e = await runner.open(toggleScreen, trail, true);
		if (e !== null) return `${toggleScreen} 화면에 가지 못함: ${e}`;
		const miss = await runner.reach(toggleScreen, no, trail);
		if (miss !== null) return miss.reason;
		for (let i = 0; i < 3; i++) {
			const now = toggleSample(await runner.session.observe());
			if (now.identity !== toggle.before.identity) return '켜고 끄는 버튼에서 포커스가 벗어남';
			const at = sameToggle(now, sample.on) ? 'on' : sameToggle(now, sample.off) ? 'off' : null;
			st.original ??= at;
			if (at === want) {
				st.current = want;
				return null;
			}
			if (i === 2) break;
			const r = await runner.session.press('OK');
			record(trail, { key: 'OK', focus: focusText(r.obs), stable: r.stable }, `    ${STATE_LABEL[want]}으로 `);
		}
		return `${STATE_LABEL[want]}으로 바꾸지 못함`;
	};

	// 1) 기준: 대상 화면에 들어가(진입 경로가 기록을 만든다) 본 뒤, 볼 화면에서 다시 본다
	const base = new Map<string, ObservedTarget | string>();
	for (const t of new Map(resolved.map((r) => [r.t.element, r.t])).values()) {
		const e = await runner.open(t.screen, trail);
		base.set(t.element, e !== null ? `${t.screen} 화면에 가지 못함: ${e}` : await look(t, true));
	}
	const opens = runner.opens;
	const order: ToggleState[] = [];
	for (const r of resolved) if (!order.includes(r.c.state)) order.push(r.c.state);
	let restoreNote = '';
	try {
		for (const state of order) {
			const group = resolved.filter((r) => r.c.state === state);
			const err = await setState(state);
			if (err !== null) {
				review(group, `${STATE_LABEL[state]}으로 바꾸지 못해 확인할 수 없음 (${err})`);
				continue;
			}
			const seen = new Map<string, ObservedTarget | string>();
			for (const r of group) {
				const { clause, check, c, t, note } = r;
				const b = base.get(t.element);
				let v = seen.get(t.element);
				if (v === undefined) {
					v = await look(t, true);
					if (typeof v !== 'string') v = await settle(t, v, c.shown);
				}
				seen.set(t.element, v);
				const where = `${STATE_LABEL[state]}에서 ${t.element}${note}`;
				if (runner.opens !== opens) {
					out.push(
						res(clause, check, 'needs-review', `${where}: 앱을 다시 열어 상태가 처음으로 돌아갔을 수 있음`)
					);
				} else if (typeof v === 'string') {
					out.push(res(clause, check, 'needs-review', `${where}: ${v}`));
				} else if (typeof b === 'string' || b === undefined) {
					out.push(res(clause, check, 'needs-review', `${where}: 기준을 보지 못함 (${b ?? '없음'})`));
				} else {
					const r = consequenceVerdict(c, b, v, where);
					out.push(res(clause, check, r.verdict, r.explanation));
				}
			}
		}
	} finally {
		// 처음 상태로 되돌린다 (다른 단계·다른 사람이 같은 앱 설정을 쓴다). 되돌리지 못하면 크게 알린다
		const back = st.original ?? states.a;
		if (st.current !== back) {
			const err = await setState(back);
			if (err !== null) {
				restoreNote = ` — [주의] 설정을 처음(${STATE_LABEL[back]})으로 되돌리지 못함: ${err}`;
				console.log(`      [주의] ${toggleScreen} 설정을 ${STATE_LABEL[back]}으로 되돌리지 못함 (${err})`);
			}
		}
	}
	return restoreNote === '' ? out : out.map((r) => ({ ...r, explanation: `${r.explanation}${restoreNote}` }));
}

async function checkOperation(
	runner: Runner,
	screen: string,
	no: string,
	op: OperationPlan,
	noopKey: string | null,
	clause: Clause,
	check: Check,
	trail: Trail[]
): Promise<CheckResult> {
	const { ctx } = runner;
	const miss = await runner.reach(screen, no, trail);
	if (miss !== null) return res(clause, check, 'needs-review', miss.reason);
	if (op.result === 'closed') {
		ctx.live.phase('조작 → 닫힘 확인 중');
		if (!runner.shown(await runner.session.observe(), screen))
			return res(clause, check, 'needs-review', `누르기 전 ${screen} 화면이 보이지 않음`);
		const keys = op.keys.map((k) => KEY_OF[k]).filter((k): k is RemoteKey => k !== undefined);
		for (const key of keys) {
			const r = await runner.session.press(key);
			record(trail, { key, focus: focusText(r.obs), stable: r.stable }, '    조작 ');
		}
		const label = keys.map((k) => KEY_LABEL[k] ?? k).join(' → ');
		const closed = await runner.session.until((o) => !runner.shown(o, screen), ctx.timing.transitionWaitMs);
		const now = closed ?? (await runner.session.observe());
		return closed !== null
			? res(clause, check, 'pass', `${label} → ${screen} 화면 닫힘 (포커스 ${focusText(now)})`)
			: res(clause, check, 'fail', `${label} 뒤에도 ${screen} 화면이 닫히지 않음 (포커스 ${focusText(now)})`);
	}
	if (op.result === 'no-loop') {
		// 첫 항목에서 이전 키, 끝 항목에서 다음 키를 눌러 반대쪽 끝으로 가지 않는지 (끝까지 가는 키 수는 탐색 예산 안에서)
		ctx.live.phase('목록 루프 확인 중');
		const actions = ctx.keyMaps?.get(screen) ?? [];
		const prevKey = listPrevKey(actions, no) ?? 'LEFT';
		const nextKey = listNextKey(actions, no) ?? 'RIGHT';
		const element = ctx.registry.callout(screen, no) ?? '';
		const start = target(await runner.session.observe(), element);
		const count = start?.itemCount ?? 0;
		if (count <= 1) return res(clause, check, null, `${element} 항목이 ${count}개라 루프를 확인할 수 없음`);
		const press = async (key: RemoteKey): Promise<Observation> => {
			const r = await runner.session.press(key, false);
			record(trail, { key, focus: focusText(r.obs), stable: r.stable }, '    루프 ');
			return r.obs;
		};
		const atFirst = target(await press(prevKey), element);
		if (atFirst?.hasFocus === true && atFirst.focusItem === count - 1)
			return res(
				clause,
				check,
				'fail',
				`첫 항목에서 ${KEY_LABEL[prevKey] ?? prevKey} → 마지막 항목 [${count - 1}]로 돌아감`
			);
		if (count - 1 > ctx.timing.maxSearchKeys * 3)
			return res(
				clause,
				check,
				'pass',
				`첫 항목에서 ${KEY_LABEL[prevKey] ?? prevKey} → 마지막으로 가지 않음 (끝 쪽은 항목 ${count}개라 확인 안 함)`
			);
		const back = await runner.reach(screen, no, trail);
		if (back !== null) return res(clause, check, 'needs-review', back.reason);
		let o = await runner.session.observe();
		for (let i = 0; i < count - 1 && target(o, element)?.hasFocus === true; i++) o = await press(nextKey);
		const last = target(o, element);
		if (last?.hasFocus !== true || last.focusItem !== count - 1)
			return res(clause, check, 'needs-review', `끝 항목까지 가지 못함 (포커스 ${focusText(o)})`);
		const after = target(await press(nextKey), element);
		return after?.hasFocus === true && after.focusItem === 0
			? res(clause, check, 'fail', `끝 항목에서 ${KEY_LABEL[nextKey] ?? nextKey} → 첫 항목 [0]으로 돌아감`)
			: res(
					clause,
					check,
					'pass',
					`양 끝에서 ${KEY_LABEL[prevKey] ?? prevKey}·${KEY_LABEL[nextKey] ?? nextKey} → 반대쪽 끝으로 가지 않음 (항목 ${count}개)`
				);
	}
	// uninterrupted
	const interrupt = noopKey === null ? undefined : KEY_OF[noopKey];
	if (interrupt === undefined)
		return res(clause, check, null, '끼워 넣을 입력(이 콜아웃에서 "동작 없음"인 키)을 TC에서 찾지 못함');
	const dft = defaultFocusOf(ctx, screen, '화면 최상단 Default 포커스 항목');
	if (dft === null) return res(clause, check, null, '선택 뒤 가야 할 곳(화면 최상단 기본 포커스)을 정하지 못함');
	ctx.live.phase('이동 중 입력 확인 중');
	const driver = runner.session.driver;
	await driver.pressKey('OK');
	await sleep(ctx.timing.pollMs);
	await driver.pressKey(interrupt);
	const settled = await runner.session.settle(ctx.timing.readyTimeoutMs);
	const label = `OK, 곧바로 ${KEY_LABEL[interrupt] ?? interrupt}`;
	record(trail, { key: null, focus: `${label} → ${focusText(settled.obs)}`, stable: settled.settled }, '    ');
	const top = target(settled.obs, dft.element)?.rect ?? null;
	if (top === null) return res(clause, check, 'fail', `${label} 뒤 ${dft.element}이(가) 보이지 않음`);
	return top[1] >= -2
		? res(
				clause,
				check,
				'pass',
				`${label} → 맨 위 ${dft.element}까지 이동 (위치 y=${top[1]}, 포커스 ${focusText(settled.obs)})`
			)
		: res(
				clause,
				check,
				'fail',
				`${label} 뒤 맨 위까지 가지 않음: ${dft.element} 위치 y=${top[1]} (포커스 ${focusText(settled.obs)})`
			);
}

/**
 * Marquee (움직임·시간): 넘치는 글자가 있는 항목에 포커스를 두고 기다린 뒤, 넘치는 글자의 위치가 바뀌는지 본다.
 * - TC "N초 뒤"면 N초(없으면 timing.motionWaitMs) + 여유를 기다린 뒤 간격을 두고 두 번 잰다
 * - "N초 뒤"인데 포커스 직후부터 움직이면 시작 시각이 맞는지 사람 확인 (시간에 민감해 Fail로 정하지 않음)
 * - "Marquee 적용되지 않음"(value 'still')은 같은 시간 동안 움직이지 않아야 Pass
 * 넘치는 글자가 없으면 확인 불가(null). 첫 항목에 없으면 목록 안에서 옆 항목으로 가 보며 찾는다
 */
/** 반대 방향 키 (옆 항목에 갔다 돌아올 때) */
const OPPOSITE_KEY: Partial<Record<RemoteKey, RemoteKey>> = { RIGHT: 'LEFT', LEFT: 'RIGHT', DOWN: 'UP', UP: 'DOWN' };

async function checkMotion(
	runner: Runner,
	screen: string,
	no: string,
	element: string,
	seen: ObservedTarget | undefined,
	clause: Clause,
	check: Check,
	trail: Trail[]
): Promise<CheckResult> {
	const { ctx } = runner;
	const still = check.value === 'still';
	if ((seen?.textOverflow.overflowing ?? 0) === 0)
		return res(clause, check, null, '칸을 넘치는 글자가 없어 Marquee를 확인할 수 없음');
	const miss = await runner.reach(screen, no, trail);
	if (miss !== null) return res(clause, check, 'needs-review', miss.reason);
	ctx.live.phase('Marquee 움직임 확인 중');
	const sample = (): Promise<MotionSample> => sampleMotion(runner.session.driver, runner.session.focusSelector);
	// 목록의 다음 항목 키를 모르면 오른쪽 (TV 목록·그리드는 가로가 먼저). 목록을 벗어나면 멈춘다
	const next = listNextKey(ctx.keyMaps?.get(screen) ?? [], no) ?? 'RIGHT';
	let first = await sample();
	let started = Date.now();
	// 포커스가 방금 들어왔는가 (Marquee는 포커스가 들어온 때부터 시간을 잰다). 키로 옮겨 왔으면 방금이다
	let fresh = false;
	const budget = Math.min(ctx.timing.motionMaxItems, Math.max(0, (seen?.itemCount ?? 1) - 1));
	for (let i = 0; first.overflowing === 0 && i < budget; i++) {
		const r = await runner.session.press(next, false);
		record(trail, { key: next, focus: focusText(r.obs), stable: r.stable }, '    Marquee ');
		if (target(r.obs, element)?.hasFocus !== true) break;
		first = await sample();
		started = Date.now();
		fresh = true;
	}
	if (first.overflowing === 0)
		return res(clause, check, null, `포커스한 ${element} 항목에 넘치는 글자가 없어 Marquee를 확인할 수 없음`);
	if (!fresh && typeof check.value === 'number') {
		// 앞서부터 포커스가 있던 항목이면 언제 들어왔는지 모른다(이미 N초가 지났을 수 있음).
		// 옆으로 갔다가(목록 다음 방향, 안 움직이면 반대·위아래) 반대 키로 같은 항목에 돌아와 포커스를 새로 넣고 그때부터 잰다.
		// 목록 밖(GNB 등)으로 나가도 반대 키로 같은 항목에 돌아오면 된다
		// 같은 이름의 목록 항목끼리도 구별하도록 포커스 요소의 id·위치로 본다
		const spot = (o: Observation): string =>
			o.focus === null ? 'none' : JSON.stringify([o.focus.spotlightId, o.focus.tag, o.focus.rect]);
		const before = spot(await runner.session.observe());
		const tries = [next, OPPOSITE_KEY[next], 'DOWN', 'UP'].filter(
			(k, i, all): k is RemoteKey => k !== undefined && all.indexOf(k) === i
		);
		for (const key of tries) {
			const back = OPPOSITE_KEY[key];
			const away = await runner.session.press(key, false);
			record(trail, { key, focus: focusText(away.obs), stable: away.stable }, '    Marquee ');
			if (back === undefined || spot(away.obs) === before) continue;
			const r = await runner.session.press(back, false);
			record(trail, { key: back, focus: focusText(r.obs), stable: r.stable }, '    Marquee ');
			if (spot(r.obs) === before) {
				first = await sample();
				started = Date.now();
				fresh = true;
			}
			break;
		}
	}
	const { motionWaitMs, motionMarginMs, motionGapMs, motionPollMs, motionStartToleranceMs } = ctx.timing;
	const waitMs = typeof check.value === 'number' ? check.value * 1000 : motionWaitMs;
	const sec = `${(waitMs / 1000).toFixed(waitMs % 1000 === 0 ? 0 : 1)}초`;
	if (still) {
		await sleep(Math.max(0, started + waitMs + motionMarginMs - Date.now()));
		const a = await sample();
		await sleep(motionGapMs);
		const b = await sample();
		if (!b.focused) return res(clause, check, 'needs-review', '기다리는 동안 포커스가 사라짐');
		const moved = compareMotion(first, a) === 'moved' || compareMotion(a, b) === 'moved';
		const where = `${focusText(await runner.session.observe())}, 넘치는 글자 ${b.overflowing}개`;
		return moved
			? res(clause, check, 'fail', `Marquee가 없어야 하는데 넘치는 글자가 움직임 (${where})`)
			: res(clause, check, 'pass', `포커스 ${sec} 넘게 넘치는 글자가 움직이지 않음 (${where})`);
	}
	// 포커스부터 짧은 간격으로 계속 재어 실제로 움직이기 시작한 시각을 찾는다 (한 시점만 보면 실행마다 결과가 흔들림, marquee.ts).
	// 시작은 그 뒤에도 같은 방향으로 계속 움직일 때만 (포커스 효과로 한 번 자리가 바뀐 것은 빼고)
	const deadline = started + waitMs + motionMarginMs;
	const samples: { at: number; s: MotionSample }[] = [{ at: started, s: first }];
	let startMs: number | null = null;
	while (Date.now() < deadline && startMs === null) {
		await sleep(motionPollMs);
		samples.push({ at: Date.now(), s: await sample() });
		const [a, b, c] = samples.slice(-3);
		if (a !== undefined && b !== undefined && c !== undefined && startedMoving(a.s, b.s, c.s))
			startMs = b.at - started;
	}
	let movedAtEnd = startMs !== null;
	let last = samples[samples.length - 1]?.s ?? first;
	if (startMs === null) {
		await sleep(Math.max(0, deadline - Date.now()));
		const a = await sample();
		await sleep(motionGapMs);
		last = await sample();
		movedAtEnd = compareMotion(first, a) === 'moved' || compareMotion(a, last) === 'moved';
	}
	if (!last.focused) return res(clause, check, 'needs-review', '기다리는 동안 포커스가 사라짐');
	const where = `${focusText(await runner.session.observe())}, 넘치는 글자 ${last.overflowing}개`;
	const r = marqueeVerdict(
		{ startMs, movedAtEnd, fresh },
		typeof check.value === 'number' ? check.value : null,
		motionStartToleranceMs,
		where
	);
	return res(clause, check, r.verdict, r.explanation);
}

/**
 * 이름으로 가리킨 대상을 찾을 요소: 이 화면 요소 + 진입 경로 앞 화면의 콜아웃 중 누르기 전 화면에 보이던 것.
 * 4.3(최근 검색어가 있을 경우)의 "[▼] 추천 검색어 …"는 앞 화면 4.2의 추천 검색어를 가리킨다(Search!31).
 * 보이지 않는 앞 화면 요소(다른 페이지)는 넣지 않아 같은 이름의 다른 화면 요소로 기대를 잘못 정하지 않는다
 */
function nameScope(registry: ElementRegistry, screen: string, before: Observation): Record<string, ElementDef> {
	const shown = Object.entries(registry.upstream(screen)).filter(([n]) => (target(before, n)?.visible ?? 0) > 0);
	return { ...registry.scoped(screen), ...Object.fromEntries(shown) };
}

/**
 * "X 미노출": X를 이 화면(과 보이는 앞 화면) 요소 이름에서 찾아, 그 요소가 보이지 않으면 Pass.
 * "~경우·~때" 조건이 붙으면 그 상태를 만든 뒤 봐야 하므로 확인 필요. 이름에 맞는 요소가 없으면 확인 필요 (추측하지 않음)
 */
const CORNER_LABEL: Record<Corner, string> = {
	'top-left': '좌상단',
	'top-right': '우상단',
	'bottom-left': '좌하단',
	'bottom-right': '우하단'
};

/** 요소(첫 번째)가 보이긴 하는데 화면(뷰포트) 밖에 걸쳐 있는가 */
function outsideView(obs: Observation, element: string): boolean {
	const r = target(obs, element)?.rect;
	if (r == null) return false;
	const [x, y, w, h] = r;
	const [vw, vh] = obs.viewport;
	return x < 0 || y < 0 || x + w > vw || y + h > vh;
}

function checkAbsence(ctx: Ctx, screen: string, obs: Observation, clause: Clause, check: Check): CheckResult {
	if (/경우|(?:일|할|인|될)\s*때/.test(clause.text)) {
		return res(clause, check, 'needs-review', '조건에 따른 미노출 — 그 조건을 만든 뒤 봐야 함 (아직 없음)');
	}
	const subject = absenceSubject(clause.text);
	if (subject === '') return res(clause, check, 'needs-review', '없어야 하는 요소 이름이 문장에 없음');
	const scope = Object.entries(nameScope(ctx.registry, screen, obs));
	const m = matchByName(subject, scope, ([n, e]) => [n, ...(e.names ?? [])], ctx.options);
	if (m === null) {
		return res(clause, check, 'needs-review', `"${subject}"에 대응된 요소가 없어 없는지 확인할 수 없음`);
	}
	const [element] = m.match;
	const t = target(obs, element);
	if (t === undefined) return res(clause, check, 'needs-review', `${element}을(를) 관찰하지 않아 확인할 수 없음`);
	return t.visible === 0
		? res(clause, check, 'pass', `${element} 안 보임 ("${subject}")`)
		: res(clause, check, 'fail', `${element}이(가) 보임 (${t.visible}개) — "${subject}"는 없어야 함`);
}

/**
 * TC "X가 없을 경우 Y"의 X가 화면에 보이는가. X를 앱 요소 이름(모든 화면)에서 찾고, 그 요소가 관찰에 없으면
 * 그 요소가 속한 화면의 표시(@화면)로 본다. 이름에 맞는 요소가 없으면 null (조건을 고르지 않음, 추측하지 않음)
 */
function presentIn(
	registry: ElementRegistry,
	options: KeyMapOptions
): (name: string, obs: Observation) => boolean | null {
	const candidates = Object.entries(registry.elements).filter(([n]) => !n.startsWith('@'));
	return (name, obs) => {
		const m = matchByName(name, candidates, ([n, e]) => [n, ...(e.names ?? [])], options);
		if (m === null) return null;
		const [element, def] = m.match;
		const t = target(obs, element);
		if (t !== undefined) return t.visible > 0;
		const screen = (def.callout ?? '').split('#')[0] ?? '';
		const shown = screen === '' ? undefined : target(obs, `@${screen} 화면`);
		return shown === undefined ? null : shown.visible > 0;
	};
}

/**
 * 화면·콜아웃 번호별 이름: TC 단계 이름("(6) Back to Top" → "Back to Top")과 앱 프로필 이름.
 * TC 문장은 TC가 쓰는 이름으로 콜아웃을 부르므로(화면설계서 판에 설명이 없는 콜아웃 포함) 이것으로 대응시킨다
 */
function calloutNameTable(profile: AppProfile, cases: readonly TcCase[]): Map<string, Record<string, string[]>> {
	const out = new Map<string, Record<string, string[]>>();
	const add = (screen: string, no: string, names: readonly (string | undefined)[]): void => {
		const table = out.get(screen) ?? {};
		const list = table[no] ?? [];
		for (const n of names) if (n !== undefined && n.trim() !== '' && !list.includes(n.trim())) list.push(n.trim());
		table[no] = list;
		out.set(screen, table);
	};
	for (const c of cases) {
		const screen = c.specRef?.screenId;
		if (screen == null) continue;
		for (const st of c.steps) if (st.targetRef !== null) add(screen, st.targetRef.callout, [st.targetRef.label]);
	}
	for (const [screen, def] of Object.entries(profile.screens))
		for (const [no, co] of Object.entries(def.callouts)) add(screen, no, [co.name, ...(co.names ?? [])]);
	return out;
}

/**
 * 앱 요소 이름에 그 콜아웃의 이름(화면설계서·TC 단계 이름)을 더한다. TC 문장이 다른 화면의 콜아웃을 이름으로 부를 때
 * ("[▲] "Option" 버튼" → 4.2 ⑤ "Search Option 메뉴", "최근검색어가 없을 경우" → 4.3 ① "최근 검색어") 그 이름으로 찾는다
 */
function addCalloutNames(registry: ElementRegistry, navs: ReadonlyMap<string, NavScreen>): void {
	for (const def of Object.values(registry.elements)) {
		const [screen = '', no = ''] = (def.callout ?? '').split('#');
		const extra = navs.get(screen)?.callouts.find((c) => c.no === no)?.names ?? [];
		if (extra.length > 0) def.names = [...new Set([...(def.names ?? []), ...extra])];
	}
}

/** 화면·콜아웃 번호별 TC 키 동작 문장 ("[▼] …"). 같은 콜아웃이 여러 단계에 있으면 나중 단계 문장 */
function tcKeyTable(cases: readonly TcCase[]): Map<string, Record<string, Partial<Record<SpecKey, string>>>> {
	const out = new Map<string, Record<string, Partial<Record<SpecKey, string>>>>();
	for (const c of cases) {
		const screen = c.specRef?.screenId;
		if (screen == null) continue;
		for (const st of c.steps) {
			if (st.targetRef === null) continue;
			const table = out.get(screen) ?? {};
			const texts = table[st.targetRef.callout] ?? {};
			for (const clause of splitClauses(st.expected ?? ''))
				if (clause.key !== null) texts[clause.key] = clause.text;
			table[st.targetRef.callout] = texts;
			out.set(screen, table);
		}
	}
	return out;
}

class Runner {
	current: ScreenSession | null = null;
	app: AppSession | null = null;
	/** 앱을 연 횟수 (처음 + 되돌리기 실패로 다시 연 횟수) */
	opens = 0;
	/** 처음 화면으로 키로 되돌린 횟수 */
	resets = 0;
	/** 키 확인 결과 (화면|콜아웃|키) — 같은 확인은 한 번만 실행 */
	readonly moves = new Map<string, ReturnType<typeof checkSpecMove>>();
	/** 되돌리기 설정. 시드 없는 자동 프로필은 메뉴를 찾은 뒤 다시 정한다 (refreshReset) */
	reset: ReturnType<typeof resetConfig>;
	/**
	 * 화면 표시(detect)별 깨끗한 상태의 요소 (D-043 ②): 앱을 연 뒤 다른 선택(OK·검색) 없이 그 화면에 들어왔을 때의 지문 요소.
	 * 앞 단계가 남긴 상태(최근 검색어 등)로 요소가 새로 생겼는지 비교하는 기준
	 */
	readonly baselines = new Map<string, string[]>();
	/** 깨끗하게 다시 열어도 요소가 달라지는 화면 표시(detect) (콘텐츠가 바뀌는 화면) — 상태 비교를 하지 않는다 */
	readonly dynamic = new Set<string>();
	/** 상태가 남아 앱을 다시 연 횟수 */
	cleanRelaunches = 0;
	/** 지금 단계의 테스트 데이터 (stepData.ts: testData `이름@화면#콜아웃`이 이름을 덮음). 진입 경로의 `@data:이름`에 쓴다 */
	data: Record<string, string>;

	constructor(readonly ctx: Ctx) {
		this.reset = resetConfig(ctx.profile);
		this.data = stepTestData(ctx.profile.testData, '', null);
	}

	/** 앱을 처음 화면으로 (열려 있지 않으면 연다). 오류 문장 또는 null */
	async home(trail: Trail[]): Promise<string | null> {
		return this.resetHome(trail);
	}

	/** 프로필의 공통 요소가 바뀐 뒤 되돌리기 설정을 다시 정하고 앱을 닫는다 (다음 진입에서 새 설정으로 다시 연다) */
	async refreshReset(): Promise<void> {
		this.reset = resetConfig(this.ctx.profile);
		await this.close();
	}

	/** 이 단계의 테스트 데이터로 바꾼다 (진입·다시 열기에 쓰임) */
	useData(screen: string, callout: string | null): void {
		this.data = stepTestData(this.ctx.profile.testData, screen, callout);
	}

	async close(): Promise<void> {
		this.current = null;
		if (this.app !== null) {
			await this.app.stopView?.();
			await this.app.close();
		}
		this.app = null;
	}

	/** 앱을 처음 상태로 열고(브라우저: 새 컨텍스트, TV: 저장소를 지우고 다시 열기) 준비되면 처음 화면 지문을 기억한다 */
	private async launch(trail: Trail[]): Promise<string | null> {
		await this.close();
		const { ctx } = this;
		this.opens++;
		ctx.live.phase('앱 여는 중');
		const hosted = await ctx.host.launch();
		const { driver } = hosted;
		// 실시간 화면은 앱이 뜨는 동안부터 보낸다 (못 받아도 검수는 그대로)
		const stopView =
			ctx.live.framesOn && hosted.liveView !== null
				? await hosted.liveView((jpeg) => ctx.live.onFrame(jpeg)).catch(() => null)
				: null;
		const probe = this.probe(driver);
		// 스플래시·스켈레톤이 끝나고 포커스가 자리 잡은 뒤의 화면을 처음 화면으로 기억한다
		const ready = await probe.settle(ctx.timing.readyTimeoutMs);
		if (!ready.settled) {
			await stopView?.();
			await hosted.close();
			return '앱이 준비되지 않음 (포커스가 없거나 로딩 표시가 사라지지 않음)';
		}
		const home = await takeFingerprint(driver, this.reset.fingerprint);
		this.app = { driver, home, stopView, close: () => hosted.close() };
		const layers = home.layers.length > 0 ? `, 겹친 층 ${home.layers.length}` : '';
		record(
			trail,
			{ key: null, focus: `앱 열기 → 처음 화면 기억 (요소 ${home.items.length}개${layers})`, stable: true },
			'      '
		);
		return null;
	}

	/**
	 * 처음 화면으로 키로 되돌린다 (D-039): 지문과 같아질 때까지 BACK, 포커스가 든 팝업은 닫기 키, 포커스 없는 층(토스트)은
	 * BACK을 누르지 않음, 최상위에 닿은 뒤 GNB 같은 영역에 있으면 그 영역의 나가기 키. OK는 누르지 않는다.
	 * 안 되면 앱을 다시 연다. 오류 문장 또는 null
	 */
	private async resetHome(trail: Trail[]): Promise<string | null> {
		try {
			return await this.resetHomeOnce(trail);
		} catch (error) {
			// 앱이 꺼져 창이 닫혔으면(종료 버튼 등) 멈추지 않고 다시 연다
			const why = error instanceof Error ? error.message.split('\n')[0] : String(error);
			record(
				trail,
				{ key: null, focus: `다시 열기 (앱 창이 닫힘: ${why ?? ''})`, stable: true },
				'      홈으로 '
			);
			return this.launch(trail);
		}
	}

	/**
	 * BACK으로 닫히지 않는 팝업에서 취소 버튼을 고른다: 지금 포커스 글자가 취소면 OK, 아니면 방향키를 하나씩 눌러 보며
	 * 팝업 안에서 취소 글자 버튼을 찾는다. 나가기 글자 버튼에서는 OK를 누르지 않는다
	 */
	private async chooseCancel(driver: Driver, popup: ScreenFingerprint, trail: Trail[]): Promise<boolean> {
		const probe = this.probe(driver);
		const { cancelWords, exitWords } = this.reset;
		const keys: RemoteKey[] = ['DOWN', 'RIGHT', 'UP', 'LEFT', 'DOWN', 'RIGHT'];
		for (let i = 0; i <= keys.length; i++) {
			const obs = await probe.observe();
			const text = obs.focus?.text ?? '';
			if (isCancelText(text, cancelWords, exitWords)) {
				await driver.pressKey('OK');
				await driver.waitForStable();
				await probe.settle(this.ctx.timing.readyTimeoutMs);
				record(trail, { key: 'OK', focus: `팝업 "${text}" 버튼으로 닫기`, stable: true }, '      홈으로 ');
				const after = await takeFingerprint(driver, this.reset.fingerprint);
				return after.layers.length < popup.layers.length;
			}
			const key = keys[i];
			if (key === undefined) break;
			await driver.pressKey(key);
			await driver.waitForStable();
			record(
				trail,
				{ key, focus: `팝업 취소 버튼 찾기 ("${text.slice(0, 20)}")`, stable: true },
				'      홈으로 '
			);
		}
		return false;
	}

	private async resetHomeOnce(trail: Trail[]): Promise<string | null> {
		const app = this.app;
		if (app === null) return this.launch(trail);
		const { ctx } = this;
		ctx.live.phase('처음 화면으로 되돌리는 중');
		const state = { top: 0 };
		// 화면에는 한 줄로 요약한다 (키마다의 이유는 리포트 기록에만)
		const keys: string[] = [];
		const take = (): Promise<ScreenFingerprint> => takeFingerprint(app.driver, this.reset.fingerprint);
		for (let i = 0; i <= ctx.timing.maxResetKeys; i++) {
			let now = await take();
			let step = nextResetStep(app.home, now, state, this.reset.rules, this.reset.match);
			if (step.kind === 'wait') {
				// 토스트가 사라질 때까지 (고정 sleep 대신 조건 확인)
				const end = Date.now() + ctx.timing.toastWaitMs;
				while (step.kind === 'wait' && Date.now() < end) {
					await new Promise((r) => setTimeout(r, ctx.timing.pollMs));
					now = await take();
					step = nextResetStep(app.home, now, state, this.reset.rules, this.reset.match);
				}
				state.top++;
				if (step.kind === 'wait') step = { kind: 'relaunch', reason: '포커스 없는 층이 사라지지 않음' };
			}
			if (step.kind === 'done') {
				if (i > 0) {
					this.resets++;
					record(
						trail,
						{ key: null, focus: `${keys.join(' ')} → 홈 (${step.reason})`, stable: true },
						'      홈으로 '
					);
				}
				return null;
			}
			if (step.kind === 'relaunch' || i === ctx.timing.maxResetKeys) {
				const why =
					step.kind === 'relaunch' ? step.reason : `키 ${ctx.timing.maxResetKeys}번 안에 처음 화면에 못 옴`;
				record(trail, { key: null, focus: `다시 열기 (${why})`, stable: true }, '      홈으로 ');
				return this.launch(trail);
			}
			if (step.kind !== 'press') continue;
			await app.driver.pressKey(step.key);
			const st = await app.driver.waitForStable();
			await this.probe(app.driver).settle(ctx.timing.readyTimeoutMs);
			// 팝업(종료 팝업)을 닫았거나 BACK에 화면이 그대로면 최상위에 닿은 것
			let noEffect = step.key === this.reset.rules.backKey && sameFingerprint(now, await take());
			if (noEffect && step.closes === 'popup') {
				// BACK으로 안 닫히는 팝업: 취소 글자 버튼으로 가서 OK (나가기 버튼에서는 누르지 않음)
				const closed = await this.chooseCancel(app.driver, now, trail);
				noEffect = false;
				if (!closed) {
					record(
						trail,
						{ key: null, focus: '다시 열기 (팝업의 취소 버튼을 찾지 못함)', stable: true },
						'      홈으로 '
					);
					return this.launch(trail);
				}
			}
			if (step.closes === 'popup' || noEffect) state.top++;
			keys.push(KEY_LABEL[step.key] ?? step.key);
			note(trail, {
				key: step.key,
				focus: noEffect ? `${step.reason} (반응 없음 → 최상위)` : step.reason,
				stable: st.stable
			});
		}
		return this.launch(trail);
	}

	/**
	 * 그 화면까지 간다: 앱이 없으면 열고, 있으면 처음 화면으로 되돌린 뒤 진입 경로를 따라간다 (앱을 다시 열지 않음).
	 * keep: 앞 단계가 남긴 상태가 달라도 다시 열지 않는다 (상태를 일부러 바꾼 뒤 결과를 볼 때)
	 */
	async open(screen: string, trail: Trail[], keep = false): Promise<string | null> {
		const { ctx } = this;
		this.current = null;
		const ready = this.app === null ? await this.launch(trail) : await this.resetHome(trail);
		if (ready !== null || this.app === null) return ready ?? '앱을 열지 못함';
		let session = this.newSession(screen);
		// 진입 경로를 밟기 전까지 앱 상태를 바꾼 동작 수 (0이면 깨끗한 앱에서 들어감)
		const changesBefore = stateChangeCount(this.app.driver);
		const enter = async (): Promise<string | null> => {
			ctx.live.phase(`${screen} 화면으로 들어가는 중`);
			const e = await runEntry(session, entryPath(ctx.profile, ctx.registry, screen), trail, this.data, (name) =>
				this.reachElement(session, name, trail)
			);
			if (e !== null) return e;
			const shown = await session.until((o) => this.shown(o, screen), ctx.timing.readyTimeoutMs);
			return shown === null ? `${screen} 화면 표시(detect)가 보이지 않음` : null;
		};
		let error = await enter();
		if (error !== null) {
			// 한 번만 다시: 홈으로 돌아가 진입 경로를 처음부터 (그래도 안 되면 멈춘다 — 헛돌지 않음)
			record(trail, { key: null, focus: `진입 실패 → 홈부터 한 번 더 (${error})`, stable: true }, '      ');
			const again = await this.resetHome(trail);
			if (again !== null || this.app === null) return again ?? '앱을 열지 못함';
			session = this.newSession(screen);
			error = await enter();
		}
		if (error !== null) return error;
		const drift = keep ? null : await this.stateDrift(screen, changesBefore);
		if (drift !== null) {
			// 앞 단계가 남긴 상태가 화면설계서의 전제와 다르게 만든다 → 깨끗한 앱에서 다시 (재시작은 이때만)
			record(trail, { key: null, focus: `앱 상태가 다름 → 다시 열기 (${drift})`, stable: true }, '      ');
			this.cleanRelaunches++;
			const relaunched = await this.launch(trail);
			if (relaunched !== null || this.app === null) return relaunched ?? '앱을 열지 못함';
			session = this.newSession(screen);
			error = await enter();
			if (error !== null) return error;
			const again = await this.stateDrift(screen, 0, drift);
			if (again !== null) return again;
		}
		this.current = {
			screen,
			session,
			entryObs: await session.observe(),
			opened: this.opens,
			freshAt: session.presses,
			data: this.data
		};
		return null;
	}

	/**
	 * 앞 단계가 남긴 상태로 이 화면이 처음(깨끗한 상태)과 달라졌는가 (D-043 ②). 다르면 이유, 같거나 비교할 수 없으면 null.
	 * - 깨끗한 앱에서 들어왔으면(changesBefore 0) 지금 요소를 기준으로 기억한다
	 * - 기준이 없는데 앞 단계가 무언가 골랐으면 → 깨끗한 상태를 모르므로 다시 열어 기준을 만든다
	 * - 기준보다 요소가 새로 생겼으면(최근 검색어 등) → 다시 연다
	 * retried: 다시 연 뒤의 확인. 깨끗하게 열어도 달라지면 콘텐츠가 바뀌는 화면으로 보고 이후 비교하지 않는다
	 */
	private async stateDrift(
		screen: string,
		changesBefore: number,
		retried: string | null = null
	): Promise<string | null> {
		// 같은 패널로 표시되는 화면(예: 4.1·4.2 검색 패널)은 기준을 함께 쓴다
		const key = this.ctx.profile.screens[screen]?.detect ?? screen;
		if (this.app === null || this.dynamic.has(key)) return null;
		const now = (await takeFingerprint(this.app.driver, this.reset.fingerprint)).items;
		const base = this.baselines.get(key);
		if (changesBefore === 0) {
			if (retried !== null && base !== undefined && addedItems(base, now).length > 0) this.dynamic.add(key);
			this.baselines.set(key, now);
			return null;
		}
		if (base === undefined) return '이 화면의 깨끗한 상태를 아직 모름';
		const added = addedItems(base, now);
		if (added.length === 0) return null;
		const shown = added.slice(0, 3).join(', ');
		return `처음 없던 요소 ${added.length}개: ${shown}${added.length > 3 ? ' …' : ''}`;
	}

	/** 요소 없이 포커스·로딩만 보는 세션 (앱 준비·되돌리기 대기용) */
	private probe(driver: Driver): Session {
		const { ctx } = this;
		return new Session(
			driver,
			{},
			ctx.profile.focusSelector ?? null,
			ctx.timing,
			0,
			ctx.profile.loading ?? DEFAULT_LOADING_SELECTOR
		);
	}

	/** 다른 화면의 요소로 지금 화면을 한 번 본다 (그 화면 콜아웃에 포커스가 있는지 — 화면 전환 판정용) */
	async observeAs(screen: string): Promise<Observation> {
		return this.newSession(screen).observe();
	}

	/** 다른 화면의 요소로 조건이 맞을 때까지 본다 (최대 timeoutMs). 끝내 안 맞으면 null */
	async untilAs(screen: string, test: (o: Observation) => boolean, timeoutMs: number): Promise<Observation | null> {
		return this.newSession(screen).until(test, timeoutMs);
	}

	private newSession(screen: string): Session {
		const { ctx } = this;
		if (this.app === null) throw new Error('앱이 열려 있지 않음');
		return new Session(
			this.app.driver,
			ctx.registry.forScreen(screen),
			ctx.profile.focusSelector ?? null,
			ctx.timing,
			ctx.pauseMs,
			ctx.profile.loading ?? DEFAULT_LOADING_SELECTOR
		);
	}

	/**
	 * 이 화면을 쓰고 있으면 그대로. 같은 패널(detect가 같은 화면, 예: 4.1·4.2 검색 패널)이 이미 떠 있으면
	 * 처음 화면으로 돌아가지 않고 이어 쓴다(진입 시 관찰은 그 패널에 들어왔을 때의 것). 아니면 처음 화면부터 들어간다
	 */
	async ensure(screen: string, trail: Trail[]): Promise<string | null> {
		const cur = this.current;
		// 다른 테스트 데이터(검색어 등)로 들어가야 하면 같은 화면이어도 다시 들어간다
		const same = cur !== null && sameData(cur.data, this.data);
		if (same && cur.screen === screen) return null;
		if (same && this.sameDetect(cur.screen, screen)) {
			const session = this.newSession(screen);
			const obs = await session.observe();
			if (this.shown(obs, screen)) {
				this.current = {
					screen,
					session,
					entryObs: cur.entryObs,
					opened: cur.opened,
					freshAt: -1,
					data: cur.data
				};
				record(
					trail,
					{ key: null, focus: `${cur.screen}와 같은 화면이 떠 있어 이어서 씀`, stable: true },
					'      '
				);
				return null;
			}
		}
		return this.open(screen, trail);
	}

	get session(): Session {
		if (this.current === null) throw new Error('화면 세션이 없음');
		return this.current.session;
	}

	shown(o: Observation, screen: string): boolean {
		// 자동 프로필 탐색 중 아직 표시를 정하지 않은 화면: 진입 경로가 자리 잡은 것으로 들어왔다고 본다
		if (this.ctx.profile.screens[screen]?.detect === PENDING_DETECT) return true;
		return (target(o, this.ctx.registry.detect(screen))?.visible ?? 0) > 0;
	}

	/** 두 화면이 같은 요소로 표시되는가 (예: 4.1과 4.2는 같은 검색 패널) */
	sameDetect(a: string, b: string): boolean {
		const da = this.ctx.profile.screens[a]?.detect;
		return da !== undefined && da !== PENDING_DETECT && da === this.ctx.profile.screens[b]?.detect;
	}

	/** 포커스가 이 화면의 콜아웃 안에 있는가 */
	inScreen(o: Observation, screen: string): boolean {
		const callouts = Object.keys(this.ctx.profile.screens[screen]?.callouts ?? {});
		return (
			this.shown(o, screen) &&
			callouts.some((n) => target(o, this.ctx.registry.callout(screen, n) ?? '')?.hasFocus === true)
		);
	}

	/**
	 * 키를 누른 뒤에도 이 화면 안인가 (그 자리에서 목표로 갈지): 화면 표시가 목록 스크롤로 DOM에서 빠져도(가상 목록)
	 * 포커스가 이 화면 콜아웃에 있고 그 요소를 같이 쓰는 다른 화면이 떠 있지 않으면 같은 화면 (stayOnScreen.ts)
	 */
	staysIn(o: Observation, screen: string): boolean {
		const screens = Object.fromEntries(
			Object.entries(this.ctx.profile.screens).map(([sc, def]) => [
				sc,
				{
					callouts: Object.keys(def.callouts ?? {}).flatMap((n) => {
						const e = this.ctx.registry.callout(sc, n);
						return e === undefined ? [] : [e];
					})
				}
			])
		);
		return staysOnScreen(
			screen,
			screens,
			(e) => target(o, e),
			(sc) => this.shown(o, sc)
		);
	}

	/** 이 화면에 막 들어온 상태인가 (아직 아무 키도 안 누름) */
	fresh(screen: string): boolean {
		const cur = this.current;
		return cur !== null && cur.screen === screen && cur.session.presses === cur.freshAt;
	}

	/**
	 * 목표 콜아웃 첫 항목으로 (단순화, D-042): 진입 직후가 아니면 홈으로 돌아가(재시작 아님) 그 화면에 다시 들어간 뒤,
	 * 이동 지도의 길(없으면 목표 쪽 방향키)로 간다. 앞 확인에서 누른 키의 영향이 남지 않는다
	 */
	async reach(screen: string, no: string, trail: Trail[]): Promise<Miss | null> {
		if (!this.fresh(screen)) {
			// 앞 키를 누른 뒤에도 포커스가 이 화면 콜아웃 안이면 홈까지 가지 않고 그 자리에서 목표로 (확인당 키 수를 줄임).
			// 화면이 바뀌었거나(OK) 화면 밖(GNB)·팝업이면, 또는 그 자리에서 못 가면 홈 → 진입 경로
			// 앞에서 다시 열기가 실패했으면 화면 세션이 없다 (그때는 진입부터 다시)
			if (this.current !== null && this.staysIn(await this.session.observe(), screen)) {
				const miss = await this.tryReach(screen, no, trail);
				if (miss === null) return null;
				record(
					trail,
					{ key: null, focus: `그 자리에서 못 감 → 홈부터 (${miss.reason})`, stable: true },
					'      '
				);
			}
			const error = await this.open(screen, trail);
			if (error !== null) return { reason: `진입 실패: ${error}`, again: false };
		}
		return this.tryReach(screen, no, trail);
	}

	/** 진입 경로의 focus 단계: 콜아웃 요소로 포커스를 옮긴다 (진입 중인 화면 세션으로) */
	private async reachElement(session: Session, name: string, trail: Trail[]): Promise<string | null> {
		const ref = parseCalloutRef(this.ctx.registry.elements[name]?.callout ?? '');
		if (ref === null) return `"${name}"는 콜아웃에 대응된 요소가 아니라 포커스를 옮길 길을 모름`;
		const miss = await this.tryReach(ref.screen, ref.no, trail, session);
		return miss === null ? null : miss.reason;
	}

	private async tryReach(
		screen: string,
		no: string,
		trail: Trail[],
		s: Session = this.session
	): Promise<Miss | null> {
		const { ctx } = this;
		ctx.live.phase(`목표 ${calloutMark(no)} 찾아가는 중`);
		const name = ctx.registry.callout(screen, no) ?? '';
		const at = (o: Observation): boolean => {
			const t = target(o, name);
			return t?.hasFocus === true && (t.itemCount <= 1 || t.focusItem === 0);
		};
		const actions = ctx.keyMaps?.get(screen) ?? [];
		const prevKey = listPrevKey(actions, no) ?? 'LEFT';
		const seen = new Set<string>();
		let noRoute: string | null = null;
		for (let round = 0; round <= ctx.timing.maxSearchKeys; round++) {
			const obs = await s.observe();
			if (at(obs)) return null;
			const here = focusText(obs);
			if (seen.has(here)) break;
			seen.add(here);
			// 아직 그려지지 않은 목표(목록 끝까지 내려야 나타나는 "맨 위로" 버튼 등): 추정 길보다 먼저 화면설계서 위치 쪽으로
			// 눌러 나타나게 한다 (방향을 정할 수 없으면 아래 길 찾기로)
			if ((target(obs, name)?.visible ?? 0) === 0) {
				const revealed = await this.revealStep(name, obs, trail, s);
				if (revealed === true) continue;
				if (revealed === false) break;
			}
			const inList = target(obs, name);
			if (inList?.hasFocus === true && inList.focusItem > 0) {
				for (let i = inList.focusItem; i > 0; i--) await this.step(prevKey, trail, '      길 ', s);
				continue;
			}
			const from = Object.keys(ctx.profile.screens[screen]?.callouts ?? {}).find(
				(n) => target(obs, ctx.registry.callout(screen, n) ?? '')?.hasFocus === true
			);
			if (from !== undefined && from !== no) {
				const fromObs = target(obs, ctx.registry.callout(screen, from) ?? '');
				const route = planRoute(
					actions,
					{ callout: from, position: Math.max(1, (fromObs?.focusItem ?? 0) + 1) },
					{ callout: no, position: 1 },
					[],
					DEFAULT_ROUTE_OPTIONS
				);
				if (route.ok) {
					for (const key of route.keys)
						await this.step(key, trail, `      길${route.estimated ? '(추정)' : ''} `, s);
					continue;
				}
				noRoute = route.reason;
			}
			if (!(await this.searchStep(name, obs, trail, s))) break;
		}
		const obs = await s.observe();
		if (at(obs)) return null;
		const why = `${noRoute === null ? '' : `이동 지도에 길 없음(${noRoute}), `}방향 탐색으로도 ${calloutMark(no)}에 가지 못함 (실제 ${focusText(obs)})`;
		return { reason: why, again: false };
	}

	private async step(key: RemoteKey, trail: Trail[], label: string, s: Session = this.session): Promise<Observation> {
		const r = await s.press(key, false);
		record(trail, { key, focus: focusText(r.obs), stable: r.stable }, label);
		return r.obs;
	}

	/** 목표 쪽으로 방향키 한 번 (주 축 먼저, 포커스가 안 움직이면 다른 축). 움직였으면 true */
	private async searchStep(
		name: string,
		obs: Observation,
		trail: Trail[],
		s: Session = this.session
	): Promise<boolean> {
		const t = target(obs, name);
		if (obs.focus === null) return false;
		if (t?.rect == null) return (await this.revealStep(name, obs, trail, s)) === true;
		const [fx, fy, fw, fh] = obs.focus.rect;
		const [tx, ty, tw, th] = t.rect;
		const dx = tx + tw / 2 - (fx + fw / 2);
		const dy = ty + th / 2 - (fy + fh / 2);
		const vertical: RemoteKey = dy > 0 ? 'DOWN' : 'UP';
		const horizontal: RemoteKey = dx > 0 ? 'RIGHT' : 'LEFT';
		const keys = Math.abs(dy) >= Math.abs(dx) ? [vertical, horizontal] : [horizontal, vertical];
		const before = focusText(obs);
		for (const key of keys) {
			const after = await this.step(key, trail, '      탐색 ', s);
			if (focusText(after) !== before) return true;
		}
		return false;
	}

	/**
	 * 목표가 화면에 안 보일 때(스크롤해야 나타남): 화면설계서 콜아웃 위치로 지금 포커스 콜아웃에서 목표 쪽 방향을 정하고,
	 * 목표에 포커스가 가거나 포커스가 더 안 움직일 때까지 그 방향 키를 누른다 (최대 timing.maxRevealKeys).
	 * 보이게 됐으면 true, 안 보이면 false, 방향을 정할 수 없으면(위치를 모름) null.
	 * 나타난 순간이 아니라 포커스까지 간다 — 나타난 곳이 아직 화면 아래일 수 있다 (목록 끝의 버튼)
	 */
	private async revealStep(
		name: string,
		obs: Observation,
		trail: Trail[],
		s: Session = this.session
	): Promise<boolean | null> {
		const { ctx } = this;
		const def = ctx.registry.elements[name];
		const [screen = '', no = ''] = (def?.callout ?? '').split('#');
		const nav = ctx.navs.get(screen);
		const want = nav?.callouts.find((c) => c.no === no)?.rect ?? null;
		const fromNo = Object.keys(ctx.profile.screens[screen]?.callouts ?? {}).find(
			(n) => target(obs, ctx.registry.callout(screen, n) ?? '')?.hasFocus === true
		);
		const from = nav?.callouts.find((c) => c.no === fromNo)?.rect ?? null;
		if (want === null || from === null) return null;
		const dx = want.x + want.width / 2 - (from.x + from.width / 2);
		const dy = want.y + want.height / 2 - (from.y + from.height / 2);
		const key: RemoteKey = Math.abs(dy) >= Math.abs(dx) ? (dy > 0 ? 'DOWN' : 'UP') : dx > 0 ? 'RIGHT' : 'LEFT';
		// 포커스가 움직였는지는 실제 요소·위치로 본다 (같은 이름의 목록 항목끼리도 구별)
		const where = (o: Observation): string =>
			o.focus === null ? 'none' : JSON.stringify([focusText(o), o.focus.spotlightId, o.focus.rect]);
		let last = where(obs);
		let after = obs;
		let stalled = 0;
		for (let i = 0; i < ctx.timing.maxRevealKeys; i++) {
			after = await this.step(key, trail, '      찾기 ', s);
			if (target(after, name)?.hasFocus === true) return true;
			const now = where(after);
			stalled = now === last ? stalled + 1 : 0;
			if (stalled >= ctx.timing.revealStallKeys) break;
			last = now;
		}
		return (target(after, name)?.visible ?? 0) > 0;
	}
}

const squash = (t: string): string => t.replace(/\s+/g, '').toLowerCase();

/** 참고 문서를 가리키는 괄호 "(#4.3. … 페이지 참고)"는 목적지가 아니므로 뺀다 */
const withoutReference = (t: string): string => t.replace(/\([^()]*참고[^()]*\)/g, ' ');

/**
 * 화면 전환·선택 결과 문장이 가리키는 화면: "#4.2." 같은 화면 번호, 아니면 앱 프로필의 화면 이름이 문장에 들어 있는 것
 * (가장 긴 이름, 같은 길이로 둘 이상이면 정하지 않음)
 */
function namedScreen(profile: AppProfile, raw: string, current: string): string | null {
	const text = withoutReference(raw);
	const id = /#\s*(\d+(?:\.\d+)+)/.exec(text)?.[1];
	if (id !== undefined && id in profile.screens) return id;
	const t = squash(text);
	let best: { screen: string; len: number }[] = [];
	for (const [sc, d] of Object.entries(profile.screens)) {
		if (sc === current) continue;
		for (const n of d.names ?? []) {
			const len = squash(n).length;
			if (len === 0 || !t.includes(squash(n))) continue;
			if (best.length === 0 || len > (best[0]?.len ?? 0)) best = [{ screen: sc, len }];
			else if (len === best[0]?.len && !best.some((b) => b.screen === sc)) best.push({ screen: sc, len });
		}
	}
	return best.length === 1 ? (best[0]?.screen ?? null) : null;
}

/**
 * 콜아웃 표시가 없는 단계의 대상: 조작 문장에 이 화면 콜아웃 이름(화면설계서·TC 단계 이름)이 들어 있으면 그 콜아웃.
 * 가장 긴 이름 하나로 정해질 때만 (여럿이면 null — 추측하지 않음)
 */
function calloutFromAction(nav: NavScreen | undefined, action: string | null): string | null {
	const text = squash(action ?? '');
	if (nav === undefined || text === '') return null;
	let best: { no: string; len: number }[] = [];
	for (const c of nav.callouts) {
		for (const n of c.names) {
			const len = squash(n).length;
			if (len < 2 || !text.includes(squash(n))) continue;
			if (best.length === 0 || len > (best[0]?.len ?? 0)) best = [{ no: c.no, len }];
			else if (len === best[0]?.len && !best.some((b) => b.no === c.no)) best.push({ no: c.no, len });
		}
	}
	return best.length === 1 ? (best[0]?.no ?? null) : null;
}

/** "OTA 콘텐츠는 최대 5개"처럼 콜아웃 전체가 아닌 일부 종류의 개수인지 */
function subsetSubject(text: string, names: readonly string[], options: KeyMapOptions): string | null {
	const subject = /^(.+?)\s*(?:은|는)\s*최대\s*\d+\s*개/.exec(text.trim())?.[1]?.trim();
	if (subject === undefined || subject === '') return null;
	return names.some((n) => nameScore(subject, n, options) >= options.minNameScore) ? null : subject;
}

type OkCheck = {
	clause: Clause;
	check: Check;
	after: 'transition' | 'no-action' | 'presence' | 'focus' | 'keyboard';
	/** after = 'keyboard': OK 뒤 입력 상태여야 하는가 (keyboard.ts) */
	wantEditable?: boolean;
};

/**
 * "화면 최상단 Default 포커스 항목"의 기대 요소 (planner defaultFocusTarget). 화면설계서 Default Focus → 맨 위 목록의 첫 항목.
 * 목록 콜아웃 = 앱 요소 목록에서 항목 선택자(items)가 있는 콜아웃. 정하지 못하면 null (진입 시 포커스로 판정)
 */
function defaultFocusOf(
	ctx: Ctx,
	screen: string,
	clauseText: string
): { element: string; firstItem: boolean; basis: string } | null {
	const nav = ctx.navs.get(screen);
	if (nav === undefined) return null;
	const byNo = new Map<string, string>();
	const lists = new Set<string>();
	for (const [name, def] of Object.entries(ctx.registry.scoped(screen))) {
		const [sc, no] = (def.callout ?? '').split('#');
		if (sc !== screen || no === undefined || no === '') continue;
		byNo.set(no, name);
		if ((def.items ?? '') !== '') lists.add(no);
	}
	// 판정 기준은 TC (D-046): 이 화면의 기본 포커스를 TC가 말했으면 그것 (화면설계서 Default Focus보다 먼저)
	const tcFocus = ctx.tcEntryFocus?.get(screen);
	const tcElement = tcFocus === undefined ? undefined : byNo.get(tcFocus.no);
	if (tcFocus !== undefined && tcElement !== undefined)
		return { element: tcElement, firstItem: tcFocus.firstItem && lists.has(tcFocus.no), basis: tcFocus.basis };
	const dft = defaultFocusTarget(nav, clauseText, nav.defaultFocus ?? null, lists, ctx.options);
	const element = dft === null ? undefined : byNo.get(dft.no);
	return dft === null || element === undefined ? null : { element, firstItem: dft.firstItem, basis: dft.basis };
}
/**
 * 단계 하나 실행. 한 단계의 오류(다시 열기 실패 뒤 화면 세션 없음 등)로 전체 실행을 멈추지 않는다:
 * 그 단계는 미실행(실행 오류)으로 적고, 다음 단계는 진입부터 다시 한다
 */
async function runStep(runner: Runner, c: TcCase, s: TcStep, outDir: string, trail: Trail[]): Promise<StepRun> {
	const started = Date.now();
	try {
		return await runStepChecks(runner, c, s, outDir, trail);
	} catch (error) {
		const why = error instanceof Error ? (error.message.split('\n')[0] ?? '') : String(error);
		console.log(`      [오류] ${why} — 이 단계는 미실행으로 두고 다음 단계로`);
		runner.current = null;
		return {
			key: `${c.sheet}!${s.row}`,
			sheet: c.sheet,
			row: s.row,
			tcId: c.id,
			title: c.title,
			screen: c.specRef?.screenId ?? '',
			callout: s.targetRef?.callout ?? null,
			status: 'not-run',
			explanation: `실행 오류: ${why}`,
			basis: '',
			results: [],
			trail,
			screenshot: null,
			ms: Date.now() - started
		};
	}
}

async function runStepChecks(runner: Runner, c: TcCase, s: TcStep, outDir: string, trail: Trail[]): Promise<StepRun> {
	const { ctx } = runner;
	const started = Date.now();
	const screen = c.specRef?.screenId ?? '';
	// 콜아웃 표시가 없는 단계("Search field에서 검색어 입력 시")는 조작 문장 속 콜아웃 이름으로 정한다
	const no = s.targetRef?.callout ?? calloutFromAction(ctx.navs.get(screen), s.action);
	const base: Omit<StepRun, 'status' | 'explanation' | 'basis' | 'results' | 'trail' | 'screenshot' | 'ms'> = {
		key: `${c.sheet}!${s.row}`,
		sheet: c.sheet,
		row: s.row,
		tcId: c.id,
		title: c.title,
		screen,
		callout: no
	};
	const notRun = (why: string): StepRun => ({
		...base,
		status: 'not-run',
		explanation: why,
		basis: '',
		results: [],
		trail,
		screenshot: null,
		ms: Date.now() - started
	});
	if (no === null) return notRun('단계에 콜아웃 참조가 없음');
	if (ctx.profile.screens[screen] === undefined) return notRun(`앱 프로필에 ${screen} 화면 진입 경로가 없음`);
	const element = ctx.registry.callout(screen, no);
	if (element === undefined) return notRun(`앱 프로필에 ${screen} ${calloutMark(no)} 대응 요소가 없음`);

	runner.useData(screen, no);
	const entryError = await runner.ensure(screen, trail);
	if (entryError !== null) return notRun(`진입 실패: ${entryError}`);
	if (!runner.shown(await runner.session.observe(), screen)) {
		const error = await runner.open(screen, trail);
		if (error !== null) return notRun(`진입 실패: ${error}`);
	}
	ctx.live.phase('화면 표시 확인 중');
	const entryObs = runner.current?.entryObs ?? (await runner.session.observe());
	let obs = await runner.session.observe();
	// 처음에 못 가면 판정 전에 홈부터 다시 들어가 찾아간다 (늦게 그려지는 영역). 끝내 못 가면 그 이유를 뒤 키·선택 확인에도
	// 넘겨, 앞 조건은 "보이지 않음"인데 뒤 키 확인만 다시 들어가 닿는 어긋남이 없게 한다
	let unreached: string | null = null;
	const reachTarget = async (): Promise<void> => {
		const out = await reachWithRetry(
			() => runner.reach(screen, no, trail),
			ctx.timing.reachRetries,
			(miss, n) =>
				record(
					trail,
					{
						key: null,
						focus: `목표 ${calloutMark(no)}에 못 감 → 처음부터 다시 진입 (${n}/${ctx.timing.reachRetries}): ${miss.reason}`,
						stable: true
					},
					'    '
				)
		);
		if (out.miss === null) obs = await runner.session.observe();
		else unreached = out.miss.reason;
	};
	// 처음에 안 보이는 콜아웃(스크롤해야 나타나는 "맨 위로" 버튼 등)은 찾아가서 본다. 못 가면 안 보이는 그대로 판정
	if ((target(obs, element)?.visible ?? 0) === 0) await reachTarget();
	// 글자로 고른 목록 항목(예외 항목)이 화면 밖(스크롤 아래)에 있으면 키로 찾아가 화면에 보이게 한 뒤 본다 (캡처에도 보이게)
	const def = ctx.registry.elements[element];
	if (unreached === null && def?.textIncludes !== undefined && outsideView(obs, element)) await reachTarget();
	const t = target(obs, element);
	const title = ctx.registry.title(screen, no);
	const titleObs = title === undefined ? undefined : target(obs, title);
	const calloutNames = [element, s.targetRef?.label ?? '', ...(ctx.registry.elements[element]?.names ?? [])].filter(
		(n) => n !== ''
	);

	const clauses = splitClauses(s.expected ?? '');
	const results: CheckResult[] = [];
	// 지금(진입한 그대로) 입력란 상태 — 키보드(VKB) 조건에 한 번만 읽는다 (keyboard.ts)
	let fieldMemo: TextFieldState | null = null;
	const fieldNow = async (): Promise<TextFieldState> => {
		fieldMemo ??= await runner.session.driver.evaluate<TextFieldState>(textFieldScript('read'));
		return fieldMemo;
	};
	const keyChecks: { clause: Clause; check: Check }[] = [];
	const okChecks: OkCheck[] = [];
	const motionChecks: { clause: Clause; check: Check }[] = [];
	const opChecks: { clause: Clause; check: Check; op: OperationPlan }[] = [];
	const inputChecks: { clause: Clause; check: Check }[] = [];
	const toggleChecks: { clause: Clause; check: Check }[] = [];
	const consequenceChecks: ConsequenceItem[] = [];
	// 글자로 고른 목록 항목의 "좌상단 … 미노출": 같은 목록 다른 항목의 그 모서리와 비교 (focus corner.ts)
	const cornerChecks: { clause: Clause; check: Check; corner: Corner }[] = [];
	// 켜고 끄는 단계에서 "선택 시" 묶음의 다른 조건은 바뀐 상태에 따른 결과다 ("Off한 경우 … 제공하지 않음").
	// 상태를 바꾼 뒤 다른 화면에서 봐야 하므로 OK 한 번의 결과로 보지 않는다 (OK는 토글 판정만 누르고 되돌린다)
	const hasToggle = clauses.some((c) => c.checks.some((k) => k.kind === 'toggle'));

	for (const clause of clauses) {
		// "선택 시" 묶음의 있는지·포커스 조건은 OK를 누른 뒤의 결과다
		const onSelect = /선택/.test(clause.section ?? '');
		// "선택 시 … 이동"(화면 전환), "OK … VKB 호출"(키보드)처럼 결과를 따로 보는 조건이 있으면 조작 → 결과는 그쪽으로 본다
		const covered = clause.checks.some((k) => k.kind === 'transition' || k.kind === 'keyboard');
		for (const check of clause.checks) {
			// "기능/동작 방식은 VKB 정책을 따름": 정책 문서는 보지 않고, 입력란이 플랫폼 키보드(VKB)를 쓰는 입력 상태인지 본다
			if (check.kind === 'reference' && isKeyboardReference(clause.text)) {
				const now = await fieldNow();
				results.push(
					now.editable
						? res(
								clause,
								check,
								'pass',
								`${judgeKeyboard(now, true, '지금').explanation} — 앱이 자체 글자판이 아니라 플랫폼 VKB를 쓰는 입력란 (VKB 정책 문서 내용은 보지 않음)`
							)
						: res(
								clause,
								check,
								null,
								'입력란이 입력 상태가 아니어서 VKB를 확인하지 못함 (VKB 정책 문서 참조)'
							)
				);
				continue;
			}
			if (check.method === 'none') {
				results.push(res(clause, check, null, check.reason));
				continue;
			}
			// 조작 → 결과 문장 중 키 순서와 결과를 규칙으로 정할 수 있는 것 ("상단방향키 … 확인 버튼 선택 시 팝업 닫힘")
			const op = check.kind === 'behavior' || check.kind === 'descriptive' ? parseOperation(clause.text) : null;
			if (op !== null) {
				opChecks.push({ clause, check, op });
				continue;
			}
			if (check.method === 'ai') {
				results.push(res(clause, check, 'needs-review', 'AI 판정 대상 — 이번 실행에서는 AI를 쓰지 않음'));
				continue;
			}
			const shown = t !== undefined && t.visible > 0;
			if (
				hasToggle &&
				onSelect &&
				['presence', 'focus', 'absence', 'behavior', 'transition', 'no-action'].includes(check.kind)
			) {
				// "Off한 경우 X 제공하지 않음"처럼 상태·대상·결과를 읽을 수 있으면 상태를 바꿔 본다 (조건당 한 번)
				const c = parseToggleConsequence(clause.text);
				if (c !== null) {
					if (!consequenceChecks.some((x) => x.clause === clause))
						consequenceChecks.push({ clause, check, c });
					continue;
				}
				results.push(
					res(
						clause,
						check,
						'needs-review',
						'켜고 끈 상태에 따른 결과 — 상태를 바꾼 뒤 다른 화면에서 보는 확인은 아직 없음'
					)
				);
				continue;
			}
			if (onSelect && (check.kind === 'presence' || check.kind === 'focus')) {
				okChecks.push({ clause, check, after: check.kind });
				continue;
			}
			switch (check.kind) {
				case 'presence': {
					const wantsTitle = /타이틀|title/i.test(clause.text) && titleObs !== undefined;
					const obj = wantsTitle ? titleObs : t;
					const label = wantsTitle ? `${element} 타이틀` : element;
					// "Title: {City} Flight Deals": 바뀌는 자리를 뺀 문형이 화면 글자와 맞는지 (있는지만 보다 엄격)
					const pattern = titlePattern(clause.text);
					if (obj === undefined || obj.visible === 0) {
						results.push(res(clause, check, 'fail', `${label}이(가) 보이지 않음`));
					} else if (pattern !== null) {
						const hit = matchTitle(pattern, [...obj.texts, ...obj.itemTexts]);
						results.push(
							res(
								clause,
								check,
								hit === null ? 'fail' : 'pass',
								hit === null
									? `${label} 글자가 문형 "${pattern.text}"와 맞지 않음 (현재: "${obj.texts[0] ?? ''}")`
									: `${label} 글자 "${hit}" — 문형 "${pattern.text}"와 맞음`
							)
						);
					} else if (/아이콘|이미지|썸네일|icon/i.test(clause.text) && !wantsTitle) {
						results.push(res(clause, check, 'pass', `${label} 보임 (아이콘은 글자 없이 있는지만)`));
					} else {
						const r = checkPresence(obj.texts, label);
						results.push(res(clause, check, r.verdict, r.explanation));
					}
					break;
				}
				case 'count': {
					const subset = subsetSubject(clause.text, calloutNames, ctx.options);
					if (subset !== null) {
						results.push(
							res(clause, check, null, `"${subset}"(일부 종류)의 개수 — 화면에서 종류를 구분하지 않음`)
						);
					} else if (!shown) results.push(res(clause, check, 'fail', `${element}이(가) 보이지 않음`));
					else {
						const r = checkMaxCount(Number(check.value), t.itemCount, element);
						results.push({ ...res(clause, check, r.verdict, r.explanation), observed: t.itemCount });
					}
					break;
				}
				case 'exact-text': {
					const texts = [...(t?.texts ?? []), ...(t?.itemTexts ?? []), ...(titleObs?.texts ?? [])];
					const r = checkExactText(String(check.value), texts, element);
					results.push(res(clause, check, r.verdict, r.explanation));
					break;
				}
				case 'focus': {
					const firstItem = /첫\s*번째|default/i.test(clause.text);
					const et = target(entryObs, element);
					const ok = et?.hasFocus === true && (!firstItem || et.itemCount <= 1 || et.focusItem === 0);
					results.push(
						res(
							clause,
							check,
							ok ? 'pass' : 'fail',
							ok
								? `진입 시 포커스 ${focusText(entryObs)}`
								: `진입 시 포커스가 다름: 기대 ${element}${firstItem ? '[0]' : ''} / 실제 ${focusText(entryObs)}`
						)
					);
					break;
				}
				case 'ellipsis': {
					const o = t?.textOverflow ?? { overflowing: 0, ellipsis: 0 };
					if (o.overflowing === 0)
						results.push(res(clause, check, null, '칸을 넘치는 글자가 없어 말줄임을 확인할 수 없음'));
					else if (o.ellipsis === o.overflowing)
						results.push(res(clause, check, 'pass', `넘치는 글자 ${o.overflowing}개 모두 말줄임`));
					else
						results.push(
							res(
								clause,
								check,
								'fail',
								`넘치는 글자 ${o.overflowing}개 중 ${o.overflowing - o.ellipsis}개가 말줄임 없이 잘림`
							)
						);
					break;
				}
				case 'keyboard': {
					// VKB 호출 = 입력란이 글자 입력 상태 (webOS는 이때 VKB를 띄움, keyboard.ts)
					const plan = keyboardPlan(clause.text, onSelect);
					if (plan.when === 'unreachable') {
						results.push(res(clause, check, null, plan.reason));
						break;
					}
					const now = await fieldNow();
					if (plan.when === 'now') {
						const r = judgeKeyboard(now, plan.want, '지금(진입한 상태)');
						results.push(res(clause, check, r.verdict, r.explanation));
						break;
					}
					// OK 전 조건: "포커스 시 호출되지 않고"는 지금 판정, 이미 입력 상태라 "포커스 상태로 OK"를 만들 수 없으면 확인 불가
					if (plan.before !== null) {
						// 이미 입력 상태면 "포커스만 한 상태"를 만들지 못한 것 (진입이 키보드를 연 채로 끝남) — 앱 탓인지 진입 탓인지
						// 가릴 수 없어 Fail로 정하지 않는다
						if (now.editable !== plan.before) {
							results.push(
								res(
									clause,
									check,
									null,
									`OK 전 상태를 만들지 못함: ${judgeKeyboard(now, plan.before, '진입한 상태').explanation.split(' →')[0]} — 키보드가 닫힌 채 포커스만 한 상태가 아님`
								)
							);
							break;
						}
					} else if (plan.want && now.editable) {
						results.push(
							res(
								clause,
								check,
								null,
								'이미 입력 상태(VKB 호출됨)라 "포커스 상태에서 OK"를 이 단계에서 만들지 않음'
							)
						);
						break;
					}
					okChecks.push({ clause, check, after: 'keyboard', wantEditable: plan.want });
					break;
				}
				case 'remote':
					results.push(
						res(
							clause,
							check,
							null,
							`리모컨 전용 조작("${String(check.value)}")은 TV에서만 확인 (브라우저에는 없음)`
						)
					);
					break;
				case 'motion':
					motionChecks.push({ clause, check });
					break;
				case 'input':
					inputChecks.push({ clause, check });
					break;
				case 'toggle':
					toggleChecks.push({ clause, check });
					break;
				case 'absence': {
					const corner = def?.textIncludes === undefined ? null : cornerOf(clause.text);
					if (corner !== null) cornerChecks.push({ clause, check, corner });
					else results.push(checkAbsence(ctx, screen, obs, clause, check));
					break;
				}
				case 'layout': {
					if (!shown) results.push(res(clause, check, 'fail', `${element}이(가) 보이지 않음`));
					else {
						const r = checkGrid(t.itemRects, obs.viewport[0], element);
						results.push(res(clause, check, r.verdict, r.explanation));
					}
					break;
				}
				case 'key': {
					// 키 묶음이 둘 이상일 때 뒤 묶음이 "3-1)스크롤에 포커스 된 상태에서"처럼 다른 요소의 포커스 상태면
					// 이 콜아웃의 키가 아니다. 첫 키 묶음은 늘 이 콜아웃의 것 ("좌측 첫 번째 콘텐츠에 포커스 된 상태에서")
					const subject = focusSubject(clause.section);
					const firstKeySection = clauses.find((c) => c.key !== null)?.section ?? null;
					const mine =
						clause.section === firstKeySection ||
						subject === null ||
						calloutNames.some((n) => nameScore(subject, n, ctx.options) >= ctx.options.minNameScore);
					if (!mine) {
						results.push(
							res(
								clause,
								check,
								null,
								`"${subject ?? ''}"에 포커스 된 상태의 키 — 그 요소로 옮겨 확인하는 것은 아직 없음`
							)
						);
						break;
					}
					keyChecks.push({ clause, check });
					break;
				}
				case 'transition':
					okChecks.push({ clause, check, after: 'transition' });
					break;
				case 'no-action':
					okChecks.push({ clause, check, after: 'no-action' });
					break;
				case 'behavior':
					if (!covered) results.push(res(clause, check, 'needs-review', '조작 → 결과 자동 확인은 아직 없음'));
					break;
				default:
					results.push(res(clause, check, 'needs-review', `${check.kind} 자동 확인은 아직 없음`));
			}
		}
	}

	const screenshot = `${c.sheet}-${s.row}.png`;
	await writeFile(join(outDir, screenshot), await runner.session.driver.screenshot());
	const shots: Record<string, string> = {};
	const shoot = async (name: string): Promise<void> => {
		const file = `${c.sheet}-${s.row}-${name}.png`;
		await writeFile(join(outDir, file), await runner.session.driver.screenshot());
		shots[name] = file;
	};

	for (const { clause, check, corner } of cornerChecks) {
		const view = await readCorners(runner.session.driver, {
			items: def?.selector ?? '',
			textIncludes: def?.textIncludes ?? '',
			corner,
			fraction: DEFAULT_CORNER_OPTIONS.fraction,
			maxSiblings: DEFAULT_CORNER_OPTIONS.maxSiblings
		});
		const cmp = compareCorner(view);
		results.push(
			res(
				clause,
				check,
				cmp.result === 'absent' ? 'pass' : cmp.result === 'present' ? 'fail' : 'needs-review',
				`${element} ${CORNER_LABEL[corner]}: ${cmp.reason}`
			)
		);
	}

	for (const { clause, check } of motionChecks)
		results.push(await checkMotion(runner, screen, no, element, t, clause, check, trail));

	// 키 동작: 목표 첫 항목에서 키 하나씩. 누른 뒤에는 키로 목표에 돌아온다 (못 돌아오면 그때만 다시 연다).
	// 판정 전 다시 시도까지 해도 목표에 못 갔으면 같은 이유로 확인 필요 (앞 조건과 같은 화면 상태로 본다)
	let blocked: string | null = unreached;
	// 판정 기준은 TC (D-044·D-046): 이 단계의 키 동작 문장으로 기대 위치를 정한다. 화면설계서는 이름·위치·길 찾기에만
	const tcKeys: TcKeyTexts = {
		screen,
		no,
		texts: Object.fromEntries(
			keyChecks.flatMap(({ clause }) => (clause.key === null ? [] : [[clause.key, clause.text]]))
		) as TcKeyTexts['texts'],
		present: presentIn(ctx.registry, ctx.options)
	};
	for (const { clause, check } of keyChecks) {
		if (ctx.navs.get(screen) === undefined && ctx.keyMaps?.get(screen) === undefined) {
			results.push(res(clause, check, null, `${screen} 콜아웃 정보가 없어 키 동작을 비교할 수 없음`));
			continue;
		}
		if (blocked !== null) {
			results.push(res(clause, check, 'needs-review', blocked));
			continue;
		}
		const key = KEY_OF[String(check.value)];
		if (key === undefined) {
			results.push(res(clause, check, null, `모르는 키 ${String(check.value)}`));
			continue;
		}
		// 같은 화면·같은 출발(콜아웃 첫 항목)·같은 키는 결과가 같다고 보고 한 번만 실행 (이동 이력 조건은 실제 지나간 위치로 기대값을 계산)
		const cacheKey = `${screen}|${no}|${key}|${clause.text}`;
		const cached = runner.moves.get(cacheKey);
		if (cached !== undefined) {
			results.push({ ...cached, clause, check });
			record(
				trail,
				{
					key,
					focus: `앞 단계 결과 재사용 (${VERDICT_LABEL[cached.verdict ?? 'needs-review']})`,
					stable: true
				},
				'    '
			);
			continue;
		}
		const miss = await runner.reach(screen, no, trail);
		ctx.live.phase(`키 ${KEY_LABEL[key] ?? key} 동작 확인 중`);
		if (miss !== null) {
			blocked = miss.reason;
			results.push(res(clause, check, 'needs-review', miss.reason));
			continue;
		}
		const before = await runner.session.observe();
		const remembered = new Map(runner.session.remembered);
		const r = await runner.session.press(key);
		record(trail, { key, focus: focusText(r.obs), stable: r.stable }, '    ');
		const move = checkSpecMove(
			ctx.registry.scoped(screen),
			{ keyMaps: ctx.keyMaps, options: ctx.options, navs: ctx.navs, specOnly: ctx.specKeyMaps },
			before,
			key,
			r.obs,
			remembered,
			nameScope(ctx.registry, screen, before),
			tcKeys
		);
		results.push({ ...move, clause, check });
		runner.moves.set(cacheKey, move);
		if (move.verdict !== null && move.verdict !== 'pass') {
			console.log(`      [${VERDICT_LABEL[move.verdict]}] ${move.explanation}`);
		}
	}

	let toggled: ToggleOutcome | null = null;
	for (const { clause, check } of toggleChecks) {
		if (blocked !== null) {
			results.push(res(clause, check, 'needs-review', blocked));
			continue;
		}
		const r = await checkToggleClause(runner, screen, no, element, clause, check, trail);
		if ('result' in r) {
			results.push(r.result);
			toggled ??= r;
		} else results.push(r);
	}
	if (consequenceChecks.length > 0) {
		if (toggled === null) {
			const why = blocked ?? '켜고 끄기를 확인하지 못해 상태에 따른 결과를 볼 수 없음';
			for (const { clause, check } of consequenceChecks) results.push(res(clause, check, 'needs-review', why));
		} else {
			results.push(...(await checkToggleConsequences(runner, screen, no, consequenceChecks, toggled, trail)));
		}
	}

	// 선택 시: 목표에서 OK 한 번을 누르고 결과(화면 전환·나타난 것·포커스·변화 없음)를 함께 본다
	const okStart = results.length;
	if (okChecks.length > 0) {
		const miss = blocked !== null ? { reason: blocked, again: false } : await runner.reach(screen, no, trail);
		if (miss !== null) {
			for (const { clause, check } of okChecks) results.push(res(clause, check, 'needs-review', miss.reason));
		} else {
			ctx.live.phase('선택(OK) 결과 확인 중');
			const before = await runner.session.observe();
			await shoot('ok-before');
			const r = await runner.session.press('OK');
			record(trail, { key: 'OK', focus: focusText(r.obs), stable: r.stable }, '    ');
			// 화면 전환은 늦게 시작하거나 로딩이 끝나야 보인다: 다른 화면이 나타나거나, 포커스가 이 화면 콜아웃을 벗어나거나,
			// 포커스가 바뀔 때까지 기다린다 (바뀌면 바로 끝남, 최대 transitionWaitMs). 안 바뀌면 그대로 본다
			const otherShown = (o: Observation): boolean =>
				Object.keys(ctx.profile.screens).some(
					(sc) => sc !== screen && runner.shown(o, sc) && !runner.shown(before, sc)
				);
			const moved = (o: Observation): boolean =>
				otherShown(o) || !runner.inScreen(o, screen) || focusText(o) !== focusText(before);
			const after =
				moved(r.obs) && r.obs.focus !== null
					? r.obs
					: ((await runner.session.until(
							(o) => moved(o) && o.focus !== null && !runner.session.loading(o),
							ctx.timing.transitionWaitMs
						)) ?? (await runner.session.observe()));
			await shoot('ok-after');
			// 이 화면을 벗어났는가 (프로필에 없는 화면 — 재생·다른 시트의 상세 페이지 — 으로 간 경우)
			const left = !runner.inScreen(after, screen);
			// 같은 패널 안에서 바뀌는 화면(4.6 결과 없음 → 4.5 결과)은 패널이 그대로 보여 "새로 나타남"으로 알 수 없다.
			// 이 화면이 사라졌고, 보이는 다른 화면의 콜아웃에 포커스가 있으면 그 화면으로 간 것으로 본다
			// (그 화면 요소는 이 화면 관찰에 없으므로 그 화면 요소로 한 번 더 본다)
			const arrived = new Set<string>();
			if (runner.shown(before, screen) && !runner.shown(after, screen)) {
				for (const sc of Object.keys(ctx.profile.screens)) {
					if (sc === screen || (target(after, ctx.registry.detect(sc))?.visible ?? 0) === 0) continue;
					if (runner.inScreen(await runner.observeAs(sc), sc)) arrived.add(sc);
				}
			}
			const newlyShown = (sc: string): boolean => {
				const a = target(after, ctx.registry.detect(sc));
				const b = target(before, ctx.registry.detect(sc));
				if ((a?.visible ?? 0) === 0) return false;
				return (b?.visible ?? 0) === 0 || (a?.hasFocus === true && b?.hasFocus !== true) || arrived.has(sc);
			};
			const changedTo = Object.keys(ctx.profile.screens).filter((sc) => sc !== screen && newlyShown(sc));
			let fieldAfter: TextFieldState | null = null;
			for (const { clause, check, after: kind, wantEditable } of okChecks) {
				if (kind === 'keyboard') {
					fieldAfter ??= await runner.session.driver.evaluate<TextFieldState>(textFieldScript('read'));
					const r = judgeKeyboard(fieldAfter, wantEditable ?? true, 'OK 후');
					results.push(res(clause, check, r.verdict, r.explanation));
					continue;
				}
				if (kind === 'no-action') {
					const same = focusText(before) === focusText(after) && changedTo.length === 0;
					results.push(
						res(
							clause,
							check,
							same ? 'pass' : 'fail',
							same ? 'OK를 눌러도 화면·포커스 그대로' : `OK 후 바뀜: ${focusText(after)}`
						)
					);
					continue;
				}
				if (kind === 'focus') {
					// "최상단 Default 포커스 항목" = 이 화면에 들어왔을 때의 기본 포커스
					if (!/default|최상단|기본/i.test(clause.text)) {
						results.push(
							res(
								clause,
								check,
								'needs-review',
								`OK 후 포커스 ${focusText(after)} — 어느 요소여야 하는지 정하지 못함`
							)
						);
						continue;
					}
					const dft = defaultFocusOf(ctx, screen, clause.text);
					if (dft !== null) {
						const t = target(after, dft.element);
						const ok = t?.hasFocus === true && (!dft.firstItem || t.itemCount <= 1 || t.focusItem === 0);
						const want = `${dft.element}${dft.firstItem ? '[0]' : ''}`;
						results.push(
							res(
								clause,
								check,
								ok ? 'pass' : 'fail',
								ok
									? `OK → 기본 포커스 ${want} (${dft.basis})`
									: `OK 후 포커스가 기본 위치가 아님: 기대 ${want} (${dft.basis}) / 실제 ${focusText(after)}`
							)
						);
						continue;
					}
					const want = focusText(entryObs);
					results.push(
						res(
							clause,
							check,
							focusText(after) === want ? 'pass' : 'fail',
							focusText(after) === want
								? `OK → 기본 포커스(${want})`
								: `OK 후 포커스가 기본 위치가 아님: 기대 ${want} / 실제 ${focusText(after)}`
						)
					);
					continue;
				}
				// "이전 페이지로 이동": 이 화면에 들어온 앞 화면 (프로필 from). 같은 패널(표시가 같은 화면, 예: 글자를 넣어 만든
				// 가족 화면의 바탕 화면)은 같은 페이지이므로 건너뛰고 그 앞으로
				const previous = /이전\s*(?:페이지|화면)|previous\s*(?:page|screen)/i.test(clause.text)
					? previousPage(ctx.profile, screen)
					: null;
				const byName = namedScreen(ctx.profile, clause.text, screen) ?? previous;
				// 이름으로 못 정하면: 문장이 부른 것("… 메뉴 제공")을 자기 TC 글에 쓰는 화면이 하나뿐일 때 그 화면
				const byWords =
					byName === null && ctx.tcTexts !== undefined
						? screenByTcWords(clause.text, ctx.tcTexts, screen, (sc) => sc in ctx.profile.screens)
						: null;
				const wantScreen = byName ?? byWords?.screen ?? null;
				if (wantScreen === null && kind === 'transition' && changedTo.length === 0 && left) {
					// 문장이 가리키는 화면이 앱 프로필에 없다(다른 시트의 페이지·재생 화면). 이 화면을 벗어났는지만 코드로 확인한다
					results.push(
						res(
							clause,
							check,
							'pass',
							`OK → 이 화면을 벗어남 (포커스 ${focusText(after)}) — 도착 화면은 앱 프로필에 없어 이름은 확인하지 않음`
						)
					);
					continue;
				}
				if (wantScreen === null) {
					results.push(
						res(
							clause,
							check,
							'needs-review',
							changedTo.length > 0
								? `OK 후 ${changedTo.join(', ')} 화면으로 바뀜 — 문장이 가리키는 화면을 정하지 못해 사람 확인`
								: `OK 후 화면이 바뀌지 않음(${focusText(after)}) — 문장이 가리키는 화면을 정하지 못해 사람 확인`
						)
					);
					continue;
				}
				const basis = byWords === null ? '' : ` — "${byWords.subject}"를 ${wantScreen} 화면 TC가 씀`;
				// 도착 화면의 표시(detect)를 정하지 못했으면 그 화면인지 코드로 알 수 없다 → Fail이 아니라 사람 확인
				if (ctx.profile.screens[wantScreen]?.detect === PENDING_DETECT) {
					results.push(
						res(
							clause,
							check,
							'needs-review',
							`OK 후 ${wantScreen} 화면인지 알 수 없음 — 그 화면 표시를 자동 프로필이 정하지 못함 (포커스 ${focusText(after)})${basis}`
						)
					);
					continue;
				}
				const ok = newlyShown(wantScreen);
				const what =
					(kind === 'presence'
						? `${wantScreen} 화면(${ctx.profile.screens[wantScreen]?.names?.[0] ?? ''}) 나타남`
						: `${wantScreen} 화면`) + basis;
				results.push(
					res(
						clause,
						check,
						ok ? 'pass' : 'fail',
						ok ? `OK → ${what}` : `OK 후 ${wantScreen} 화면이 아님 (포커스 ${focusText(after)})${basis}`
					)
				);
			}
		}
	}

	const okEnd = results.length;

	for (const { clause, check, op } of opChecks) {
		const noop = keyChecks.find(({ clause: k }) => /동작\s*없음/.test(k.text))?.check.value;
		results.push(
			await checkOperation(runner, screen, no, op, noop === undefined ? null : String(noop), clause, check, trail)
		);
	}

	if (inputChecks.length > 0) results.push(...(await checkInputs(runner, screen, no, inputChecks, trail)));

	const v: StepVerdict = aggregateStep(results);
	return {
		...base,
		status: v.verdict,
		explanation: v.explanation,
		basis: v.basis,
		results: results.map((r, i) => ({
			...(i >= okStart && i < okEnd && shots['ok-after'] !== undefined
				? { shots: ['ok-before', 'ok-after'] }
				: {}),
			clause: r.clause.text,
			kind: r.check.kind,
			oracle: r.oracle,
			verdict: r.verdict,
			explanation: r.explanation,
			value: r.check.value,
			...(r.observed === undefined ? {} : { observed: r.observed })
		})),
		trail,
		screenshot,
		...(Object.keys(shots).length === 0 ? {} : { shots }),
		ms: Date.now() - started
	};
}

// ── 사람 판정과 비교 ────────────────────────────────────

type Human = 'pass' | 'fail';

function humanLabel(text: string | null): Human | null {
	const t = (text ?? '').trim().toLowerCase();
	if (/^(p|pass|passed|ok|o)$/.test(t)) return 'pass';
	if (/^(f|fail|failed|ng|x)$/.test(t)) return 'fail';
	return null;
}

async function readTruth(path: string): Promise<Map<string, Human>> {
	const grid = await readWorkbook(path);
	const truth = new Map<string, Human>();
	for (const c of normalize(grid, suggestProfile(grid)).cases) {
		for (const s of c.steps) {
			const h = humanLabel(s.existingResult);
			if (h !== null) truth.set(`${c.sheet}!${s.row}`, h);
		}
	}
	return truth;
}

interface Score {
	labelled: number;
	decided: number;
	agree: number;
	falsePass: string[];
	falseFail: string[];
	review: number;
	notRun: number;
	lines: string[];
}

function score(steps: readonly StepRun[], truth: ReadonlyMap<string, Human>): Score {
	const s: Score = {
		labelled: 0,
		decided: 0,
		agree: 0,
		falsePass: [],
		falseFail: [],
		review: 0,
		notRun: 0,
		lines: []
	};
	s.lines.push('| 단계 | 사람 | 자동 | 결과 |', '|---|---|---|---|');
	for (const step of steps) {
		const h = truth.get(step.key);
		if (h === undefined) continue;
		s.labelled++;
		let mark: string;
		if (step.status === 'not-run') {
			s.notRun++;
			mark = '미실행';
		} else if (step.status === 'needs-review') {
			s.review++;
			mark = '자동 판정 보류';
		} else {
			s.decided++;
			if (step.status === h) {
				s.agree++;
				mark = '일치';
			} else if (step.status === 'pass') {
				s.falsePass.push(step.key);
				mark = '**틀린 Pass**';
			} else {
				s.falseFail.push(step.key);
				mark = '틀린 Fail';
			}
		}
		s.lines.push(`| ${step.key} | ${h === 'pass' ? 'Pass' : 'Fail'} | ${STATUS_LABEL[step.status]} | ${mark} |`);
	}
	return s;
}

const pct = (n: number, d: number): string => (d === 0 ? '-' : `${n}/${d} (${Math.round((n / d) * 100)}%)`);

function scoreText(sc: Score): string[] {
	return [
		`원본 QA와 같은 판정 ${pct(sc.agree, sc.labelled)} (확인 필요·미실행은 다른 것으로 셈)`,
		`사람이 P/F를 적은 단계 ${sc.labelled}개 — 자동 판정(Pass/Fail) ${pct(sc.decided, sc.labelled)}, 확인 필요 ${sc.review}, 미실행 ${sc.notRun}`,
		`일치율(자동 판정한 단계 중) ${pct(sc.agree, sc.decided)} · 틀린 Pass ${sc.falsePass.length} · 틀린 Fail ${sc.falseFail.length}`
	];
}

// ── 틀린 TC 검출 (mutate.ts) ───────────────────────────

interface MutationEntryLite {
	key: string;
	/** 바꾼 조건 종류 (없으면 키 조건 — 이전 형식) */
	kind?: string;
	op: string;
	before: string;
	after: string;
}

interface Detection {
	total: number;
	caught: string[];
	missed: string[];
	undecided: string[];
	lines: string[];
}

/** 바꾼 조건마다: 엔진이 Fail로 잡았나(검출) / Pass로 넘겼나(놓침, 틀린 Pass) / 판정 못 했나 */
function detection(steps: readonly StepRun[], mutations: readonly MutationEntryLite[]): Detection {
	const d: Detection = { total: mutations.length, caught: [], missed: [], undecided: [], lines: [] };
	d.lines.push('| 단계 | 바꾼 조건 | 결과 | 설명 |', '|---|---|---|---|');
	// 조건 글자는 연속 공백을 하나로 본다 (TC 콜아웃 이름의 두 칸 공백이 바꾼 문장에 그대로 들어감, Search!58)
	const norm = (t: string): string => t.replace(/\s+/g, ' ').trim();
	for (const m of mutations) {
		const step = steps.find((x) => x.key === m.key);
		const r = step?.results.find((x) => x.kind === (m.kind ?? 'key') && norm(x.clause) === norm(m.after));
		let mark: string;
		// 교차 확인이 단계를 확인 필요로 내렸으면(일치 시에만 확정) TC 파일에는 Fail로 남지 않으므로 검출로 세지 않는다
		const demoted = step?.status === 'needs-review' && step.cross?.changed === true;
		if (r?.verdict === 'fail' && !demoted) {
			d.caught.push(m.key);
			mark = '검출';
		} else if (r?.verdict === 'pass') {
			d.missed.push(m.key);
			mark = '**놓침(틀린 Pass)**';
		} else {
			d.undecided.push(m.key);
			mark =
				step === undefined || step.status === 'not-run'
					? '미실행'
					: demoted
						? '교차 확인 불일치로 보류'
						: '판정 못 함';
		}
		const why = r?.explanation ?? step?.explanation ?? '실행 안 됨';
		d.lines.push(
			`| ${m.key} | ${cell(`${m.before} → ${m.after}`)} | ${mark} | ${cell(why.split('\n')[0] ?? '')} |`
		);
	}
	return d;
}

function detectionText(d: Detection): string[] {
	return [
		`틀린 TC 검출 ${pct(d.caught.length, d.total)} · 놓침(틀린 Pass) ${d.missed.length} · 판정 못 함 ${d.undecided.length}`
	];
}

/**
 * 코드·AI 교차 확인 두 방식 비교 (결정 초안 D-054): 같은 AI 답으로 "표시만(mark)"과 "일치 시에만 확정(review)"의
 * 일치율·틀린 Pass·틀린 TC 검출을 나란히 잰다. 불일치 단계마다 사람 판정과 맞은 쪽(코드/AI)도 센다
 */
function crossCompareText(
	steps: readonly StepRun[],
	truth: ReadonlyMap<string, Human> | null,
	mutations: readonly MutationEntryLite[] | null,
	minConfidence: number
): string[] {
	if (!steps.some((s) => s.cross !== undefined)) return [];
	const lines = ['## 교차 확인 방식 비교 (같은 AI 답)', ''];
	const modes = [
		['표시만 (mark)', stepsUnder(steps, { onDisagree: 'mark', minConfidence })],
		['일치 시에만 확정 (review)', stepsUnder(steps, { onDisagree: 'review', minConfidence })]
	] as const;
	lines.push(
		'| 방식 | 원본 QA와 같은 판정 | 자동 판정 | 틀린 Pass | 틀린 Fail | 확인 필요 | 틀린 TC 검출 |',
		'|---|---|---|---|---|---|---|'
	);
	for (const [name, st] of modes) {
		const sc = truth === null ? null : score(st, truth);
		const det = mutations === null ? null : detection(st, mutations);
		lines.push(
			`| ${name} | ${sc === null ? '-' : pct(sc.agree, sc.labelled)} | ${sc === null ? '-' : sc.decided} | ${sc?.falsePass.length ?? '-'} | ${sc?.falseFail.length ?? '-'} | ${st.filter((s) => s.status === 'needs-review').length} | ${det === null ? '-' : `${pct(det.caught.length, det.total)} (놓침 ${det.missed.length})`} |`
		);
	}
	const checked = steps.filter((s) => s.cross !== undefined);
	const n = (st: string): number => checked.filter((s) => s.cross?.status === st).length;
	lines.push(
		'',
		`- 단계 ${checked.length}개 교차 확인 — 일치(교차 확인됨) ${n('agree')} · 불일치 ${n('disagree')} · 판단 불가 ${n('uncertain')} · 못 물음 ${n('not-checked')}`
	);
	if (truth !== null) {
		let codeRight = 0;
		let aiRight = 0;
		let agreeWrong = 0;
		for (const s of checked) {
			const h = truth.get(s.key);
			const code = s.cross?.codeStatus;
			if (h === undefined || (code !== 'pass' && code !== 'fail')) continue;
			if (s.cross?.status === 'disagree') {
				if (code === h) codeRight++;
				else aiRight++;
			} else if (s.cross?.status === 'agree' && code !== h) agreeWrong++;
		}
		lines.push(
			`- 불일치 단계 중 사람 판정과 맞은 쪽: 코드 ${codeRight} · 로컬 AI ${aiRight}`,
			`- 일치(교차 확인됨)인데 사람 판정과 다른 단계: ${agreeWrong}`
		);
	}
	return [...lines, ''];
}

async function readMutations(path: string): Promise<MutationEntryLite[]> {
	const saved = JSON.parse(await readFile(path, 'utf8')) as { format?: string; mutations?: MutationEntryLite[] };
	if (saved.format !== 'auto-qa/tc-mutations') throw new Error('바꾼 목록 파일 형식이 아님 (auto-qa/tc-mutations)');
	return saved.mutations ?? [];
}

/**
 * Pass가 아닌 단계가 어디서 막혔는지 (일치율을 올릴 곳을 층별로 본다). 판정과 무관한 집계이며,
 * 설명 글자의 정해진 문구로 나눈다 (엔진이 직접 쓰는 문구라 앱·TC와 무관)
 */
const LAYERS: { layer: string; status: StepStatus; pattern: RegExp }[] = [
	{ layer: '콜아웃 표시 없는 단계', status: 'not-run', pattern: /콜아웃 참조가 없음/ },
	{ layer: '진입 경로 없음', status: 'not-run', pattern: /진입 경로가 없음/ },
	{ layer: '요소 대응 없음', status: 'not-run', pattern: /대응 요소가 없음/ },
	{ layer: '진입 실패 (환경·데이터)', status: 'not-run', pattern: /진입 실패/ },
	{ layer: 'TV에서만 확인', status: 'needs-review', pattern: /TV에서만|실기기에서/ },
	{ layer: '검사 종류 없음', status: 'needs-review', pattern: /자동 확인은 아직 없음|motion|확인 기능이 없음/ },
	{ layer: '문장 해석 애매', status: 'needs-review', pattern: /정하지 못|사람 확인/ }
];

function layerOf(step: StepRun): string {
	if (step.status === 'pass') return 'Pass';
	if (step.status === 'fail') return 'Fail';
	return (
		LAYERS.find((l) => l.status === step.status && l.pattern.test(step.explanation))?.layer ??
		`${STATUS_LABEL[step.status]} (기타)`
	);
}

function layerText(steps: readonly StepRun[]): string[] {
	const counts = new Map<string, string[]>();
	for (const s of steps) counts.set(layerOf(s), [...(counts.get(layerOf(s)) ?? []), s.key]);
	return [...counts.entries()].map(([layer, keys]) => `${layer} ${keys.length}: ${keys.join(', ')}`);
}

// ── 리포트 ──────────────────────────────────────────────

const cell = (t: string): string => t.replace(/\|/g, '\\|').replace(/\n/g, '<br>');

function report(
	profile: AppProfile,
	url: string,
	tcFile: string,
	steps: readonly StepRun[],
	sc: Score | null,
	det: Detection | null = null
): string {
	const count = (st: StepStatus): number => steps.filter((s) => s.status === st).length;
	const all = steps.flatMap((s) => s.results);
	const lines = [
		`# TC 실행 (P0-8): ${profile.name}`,
		'',
		`- TC: ${tcFile}`,
		`- 앱: ${url}`,
		`- 단계 ${steps.length}개 — Pass ${count('pass')} · Fail ${count('fail')} · 확인 필요 ${count('needs-review')} · 미실행 ${count('not-run')}`,
		`- 조건 ${all.length}개 — 코드 판정 ${all.filter((r) => r.oracle === 'code').length} · AI 대상 ${all.filter((r) => r.oracle === 'ai').length} · 확인 불가 ${all.filter((r) => r.oracle === 'none').length}`,
		''
	];
	lines.push('## 막힌 곳 (층별)', '', ...layerText(steps).map((t) => `- ${t}`), '');
	if (sc !== null) lines.push('## 사람 판정과 비교', '', ...scoreText(sc).map((t) => `- ${t}`), '', ...sc.lines, '');
	if (det !== null)
		lines.push('## 틀린 TC 검출', '', ...detectionText(det).map((t) => `- ${t}`), '', ...det.lines, '');
	const review = steps.filter((s) => s.status === 'needs-review');
	if (review.length > 0) {
		// TC 파일에는 Passed + [확인 필요]로 적히므로(D-040) 사람이 볼 목록을 따로 둔다
		lines.push('## 확인 필요 (TC에는 Passed + [확인 필요])', '');
		for (const s of review) lines.push(`- ${s.key} ${s.screen} — ${cell(s.explanation.split('\n')[0] ?? '')}`);
		lines.push('');
	}
	lines.push('## 단계', '', '| 단계 | 화면 | 콜아웃 | 자동 판정 | 판정 설명 |', '|---|---|---|---|---|');
	for (const s of steps) {
		lines.push(
			`| ${s.key} | ${s.screen} | ${s.callout === null ? '' : calloutMark(s.callout)} | ${STATUS_LABEL[s.status]} | ${cell(s.explanation)} |`
		);
	}
	lines.push('');
	for (const s of steps) {
		if (s.status === 'not-run') continue;
		lines.push(
			`### ${s.key} ${s.screen} ${s.callout === null ? '' : calloutMark(s.callout)} ${cell(s.title ?? '')} — ${STATUS_LABEL[s.status]}`,
			''
		);
		lines.push('| 조건 | 방법 | 결과 | 설명 |', '|---|---|---|---|');
		for (const r of s.results) {
			const how = r.oracle === 'code' ? '코드' : r.oracle === 'ai' ? 'AI' : '확인 불가';
			lines.push(
				`| ${cell(r.clause)} | ${how} | ${r.verdict === null ? '—' : VERDICT_LABEL[r.verdict]} | ${cell(r.explanation)} |`
			);
		}
		if (s.screenshot !== null) lines.push('', `![${s.key}](${s.screenshot})`);
		lines.push('');
	}
	return `${lines.join('\n')}\n`;
}

// ── TC 파일에 결과 쓰기 ─────────────────────────────────

/**
 * 판정 결과를 사용자가 준 TC 파일(원본)에 양식 그대로 쓴다 (D-040): P/F 열에 그 파일의 드롭다운 값,
 * 이유는 이슈 설명 열. 확인 필요는 Passed + [확인 필요] + 색. 확인한 조건이 없거나 실행하지 않은 단계는 쓰지 않는다.
 * 쓰기 전에 백업을 남긴다. 이미 값이 있는 칸은 --overwrite일 때만 덮어쓴다.
 */
async function writeResults(tcFile: string, steps: readonly StepRun[], overwrite: boolean): Promise<string> {
	const grid = await readWorkbook(tcFile);
	const profile = suggestProfile(grid);
	const cases = normalize(grid, profile).cases;
	const byKey = new Map(steps.map((s) => [s.key, s]));
	const validations = await readListValidations(tcFile);
	const lines: string[] = [];
	const writes: ResultWrite[] = [];
	let notWritten = 0;
	for (const sheetName of [...new Set(steps.map((s) => s.sheet))]) {
		const sp = profile.sheets.find((p) => p.sheet === sheetName);
		if (sp === undefined || sp.columns.result === undefined) {
			lines.push(`${sheetName}: P/F 열을 찾지 못해 쓰지 않음`);
			continue;
		}
		const results: StepResult[] = [];
		for (const c of cases.filter((x) => x.sheet === sheetName)) {
			for (const s of c.steps) {
				const run = byKey.get(`${c.sheet}!${s.row}`);
				if (run === undefined || run.status === 'not-run' || s.resultCell === null) continue;
				results.push({
					resultCell: s.resultCell,
					outcome: run.status,
					reason: run.explanation,
					checked: run.results.filter((r) => r.verdict !== null).length
				});
			}
		}
		const first = results[0]?.resultCell.address;
		const listValues = first === undefined ? null : listValuesAt(validations.get(sheetName) ?? [], first);
		const vocab = resultVocabulary(listValues);
		if (vocab === null) {
			lines.push(
				`${sheetName}: P/F 드롭다운(${(listValues ?? []).join(', ')})에 Pass·Fail에 해당하는 값이 없어 쓰지 않음`
			);
			continue;
		}
		const issue = sp.columns.issue ?? sp.columns.note ?? null;
		const plan = resultCellWrites(results, vocab, issue);
		notWritten += plan.skipped.length;
		writes.push(...plan.writes);
		lines.push(
			`${sheetName}: P/F ${sp.columns.result}열(${vocab.pass}/${vocab.fail}${vocab.source === 'list' ? ', 드롭다운' : ', 기본값'})` +
				`, 이유 ${issue === null ? '열 없음(리포트에만)' : `${issue}열`}, 단계 ${results.length - plan.skipped.length}개`
		);
	}
	const rep = await writeResultInPlace(tcFile, writes, { overwrite });
	lines.push(
		`쓴 칸 ${rep.written} · 값이 있어 건너뜀 ${rep.skipped.length}${overwrite ? '' : ' (다시 쓰려면 --overwrite)'} · 수식이라 건너뜀 ${rep.formula.length} · 확인한 조건이 없어 안 씀 ${notWritten}`
	);
	if (rep.skipped.length > 0)
		lines.push(
			`  건너뛴 칸: ${rep.skipped
				.slice(0, 10)
				.map((c) => `${c.sheet}!${c.address}`)
				.join(', ')}${rep.skipped.length > 10 ? ' …' : ''}`
		);
	lines.push(rep.backup === null ? '  바뀐 칸이 없어 파일을 그대로 둠' : `  백업: ${rep.backup}`);
	return lines.join('\n');
}

// ── main ────────────────────────────────────────────────

async function openHost(url: string, headed: boolean, windowScale: number | undefined): Promise<AppHost> {
	return values.device
		? await WebOsHost.connect({
				root: ROOT,
				...(values.app === undefined ? {} : { appId: values.app }),
				onPairingPrompt: () => console.log('  → TV 화면에 뜬 연결 요청에서 "허용"을 눌러 주세요')
			})
		: new BrowserHost(await launchBrowser({ headless: !headed, windowScale }), url);
}

/**
 * 화면 이동 지도 채점 (D-043 ④): 화면설계서 "선택 시" 문장에서 읽은 이동을 프로필 진입 경로(from·entry)와 비교한다.
 * 앱을 열지 않는다. 결과: out/graph-<시각>/graph-report.md·json (화면설계서 문장 포함). 콘솔에는 번호·판정만 낸다
 */
async function graphMain(profile: AppProfile, registry: ElementRegistry, specFiles: readonly string[]): Promise<void> {
	const stamp = new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19);
	const out = join(resolve(cwd, values.out), `graph-${stamp}`);
	await mkdir(out, { recursive: true });
	const graph = buildScreenGraph(await loadGraphScreens(specFiles));
	const rows = gradeGraph(graph, profileMoves(profile, registry));
	console.log(graphReportText(graph, rows, false).join('\n'));
	await writeFile(join(out, 'graph-report.md'), `${graphReportText(graph, rows).join('\n')}\n`);
	await writeFile(
		join(out, 'graph-report.json'),
		`${JSON.stringify({ format: GRAPH_REPORT_FORMAT, version: 1, summary: summarizeGraph(graph, rows), rows, graph }, null, '\t')}\n`
	);
	console.log(`→ ${join(out, 'graph-report.md')}`);
}

/**
 * 콜아웃 ↔ 앱 요소 자동 연결 채점 (D-043 ③): 프로필 화면마다 (진입 경로는 아직 프로필 것) 들어가 화면 요소를 읽고,
 * 화면설계서 콜아웃(목업 글자·위치·키 동작)만으로 앱 요소와 선택자를 고른 뒤 프로필 대응(정답)과 비교한다.
 * TC 파일은 쓰지 않는다. 결과: out/link-<시각>/link-report.md·json, 화면별 요소 목록(snapshots/), 프로필 초안
 */
async function linkMain(
	profile: AppProfile,
	registry: ElementRegistry,
	specNavs: ReadonlyMap<string, NavScreen>,
	options: KeyMapOptions
): Promise<void> {
	const stamp = new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19);
	const out = join(resolve(cwd, values.out), `link-${stamp}`);
	await mkdir(join(out, 'snapshots'), { recursive: true });
	const url = values.url ?? profile.url;
	const startedAt = new Date().toISOString();
	const live = new LiveReporter(
		out,
		() => ({
			format: PROGRESS_FORMAT,
			version: 2,
			tc: '(연결 채점)',
			tcPath: '',
			url,
			startedAt,
			planned: [],
			steps: []
		}),
		{ ...DEFAULT_LIVE_OPTIONS, frameMs: 0 }
	);
	const keyMaps = new Map<string, KeyAction[]>();
	for (const [screen, nav] of specNavs) keyMaps.set(screen, buildKeyMap(nav, options));
	const { windowScale, pauseMs } = await viewOptions(values.headed, values.scale, values.slow);
	const host = await openHost(url, values.headed, windowScale);
	const ctx: Ctx = {
		host,
		profile,
		registry,
		timing: { ...DEFAULT_TIMING, ...profile.timing },
		pauseMs,
		url,
		keyMaps,
		specKeyMaps: keyMaps,
		navs: new Map(specNavs),
		options,
		live
	};
	const runner = new Runner(ctx);
	const rows: LinkRow[] = [];
	const links: AppScreenLink[] = [];
	const errors: string[] = [];
	const grading = new Map<string, Grading>();
	const focusables = runner.reset.fingerprint.focusables;
	try {
		for (const screen of Object.keys(profile.screens)) {
			const nav = specNavs.get(screen);
			if (nav === undefined || nav.callouts.length === 0) {
				errors.push(`${screen}: 화면설계서에 이 화면(콜아웃)이 없음`);
				continue;
			}
			console.log(`  ${screen} ${nav.title ?? ''} (콜아웃 ${nav.callouts.length}개)`);
			const trail: Trail[] = [];
			const error = await runner.open(screen, trail, true);
			const driver = runner.app?.driver;
			if (error !== null || driver === undefined) {
				errors.push(`${screen}: ${error ?? '앱이 열려 있지 않음'}`);
				continue;
			}
			const probes = truthProbes(registry, screen);
			const snap = await takeDomSnapshot(driver, { probes, ...(focusables === undefined ? {} : { focusables }) });
			if (snap.errors.length > 0) console.log(`    [주의] ${snap.errors.join(' / ')}`);
			const link = linkScreenToApp(nav, snap);
			const again = await takeDomSnapshot(driver, { probes: autoProbes(link) });
			const graded = gradeScreen(screen, link, snap, again, probes);
			for (const r of graded) {
				console.log(
					`    ${calloutMark(r.no)} ${r.name ?? ''} → ${r.grade}${r.ambiguous ? ' (애매함)' : ''} ${r.auto?.selector ?? '-'} / 정답 ${r.truth ?? '-'}`
				);
			}
			rows.push(...graded);
			links.push(link);
			grading.set(screen, { nav, snap, again, probes });
			await writeFile(join(out, 'snapshots', `${screen}.json`), `${JSON.stringify(snap)}\n`);
			await writeFile(join(out, 'snapshots', `${screen}.png`), await driver.screenshot());
		}
	} finally {
		await runner.close();
		await host.close();
		await live.finish(true);
	}
	// 로컬 AI 연결 보조 (--ai-assist): 애매한 콜아웃만, 코드 근접 후보 중에서 (브라우저를 닫은 뒤)
	const assisted = values['ai-assist']
		? await assistLinks(
				links.flatMap((l) => {
					const g = grading.get(l.screenId ?? '');
					return g === undefined
						? []
						: l.callouts.flatMap((c) => linkJob(l.screenId ?? '', g.nav, c, g.snap) ?? []);
				}),
				(j) => links.find((l) => l.screenId === j.screen)?.callouts.find((c) => c.no === j.no),
				(screen) => grading.get(screen)?.snap
			)
		: null;
	for (const { job, link } of assisted?.changed ?? []) {
		const screenLink = links.find((l) => l.screenId === job.screen);
		const g = grading.get(job.screen);
		if (screenLink === undefined || g === undefined) continue;
		screenLink.callouts = screenLink.callouts.map((c) => (c.no === job.no ? link : c));
		regrade(rows, job, link, g);
	}
	const text = [
		...linkReportText(rows, errors),
		...(assisted === null
			? []
			: ['', `## 로컬 AI 연결 보조 (${values['ai-model']}, ${ASSIST_PROMPT_VERSION})`, '', ...assisted.notes])
	];
	console.log(`\n${text.slice(0, 5).join('\n')}`);
	await writeFile(join(out, 'link-report.md'), `${text.join('\n')}\n`);
	await writeFile(
		join(out, 'link-report.json'),
		`${JSON.stringify(
			{
				format: LINK_REPORT_FORMAT,
				version: 1,
				url,
				summary: summarize(rows),
				rows,
				errors,
				draft: draftCallouts(links),
				links
			},
			null,
			'\t'
		)}\n`
	);
	console.log(`→ ${join(out, 'link-report.md')}`);
}

/**
 * 메뉴 화면을 ▼로 내려가며 단계마다 포커스가 든 섹션(focusedSection)을 캡처해 배치 서명을 만든다. 포커스가 revealStallKeys번
 * 안 움직이면(목록 끝) 멈춘다. 캡처는 드라이버 화면(브라우저·TV)이라 그림 px ↔ 화면 px 배율을 맞춘다.
 * 메뉴 항목에서 OK해도 포커스가 메뉴(GNB 등 시드 공통 요소)에 남는 앱이 있어, 그러면 먼저 메뉴에서 화면 가운데 쪽 방향키로 나온다 (그 키는 섹션 화면 진입 앞에도 넣는다)
 */
async function scanSections(
	runner: Runner,
	driver: Driver,
	screen: string,
	timing: Timing,
	menu: string | null
): Promise<{ steps: SectionStep[]; leave: RemoteKey[] }> {
	const leave: RemoteKey[] = [];
	const opened = await runner.open(screen, [], true);
	if (opened !== null) return { steps: [], leave };
	const o = DEFAULT_AUTO_OPTIONS;
	if (menu !== null) {
		const first = await takeDomSnapshot(driver, {});
		for (let k = 0; k < timing.maxReturnKeys; k++) {
			const m = target(await runner.session.observe(), menu);
			if (m === undefined || !m.hasFocus || m.rect === null) break;
			const [mx, my, mw, mh] = m.rect;
			const cx = (mx + mw / 2) / first.viewport.width;
			const cy = (my + mh / 2) / first.viewport.height;
			const away: RemoteKey = cx < 0.3 ? 'RIGHT' : cx > 0.7 ? 'LEFT' : cy < 0.3 ? 'DOWN' : 'UP';
			await runner.session.press(away, false);
			leave.push(away);
		}
	}
	const steps: SectionStep[] = [];
	let last = '';
	let stall = 0;
	for (let i = 1; i <= timing.maxSectionKeys; i++) {
		const { obs } = await runner.session.press('DOWN', false);
		const f = obs.focus;
		const now = f === null ? 'none' : JSON.stringify([f.spotlightId, f.tag, f.rect]);
		if (now === last) {
			stall++;
			if (stall >= timing.revealStallKeys) break;
			continue;
		}
		stall = 0;
		last = now;
		// 화면이 스크롤되는 중이거나 사진이 늦게 뜨면 섹션 위치·배치가 달라진다: 섹션 위치와 배치 서명이 연달아 두 번 같을 때까지
		// 다시 읽고 찍는다 (안정화 대기, 상한 maxSectionShots)
		let got: { key: string; rect: string; sig: LayoutSignature } | null = null;
		let settled = false;
		for (let shot = 0; shot < timing.maxSectionShots && !settled; shot++) {
			if (shot > 0) await sleep(timing.pollMs);
			const snap = await takeDomSnapshot(driver, {});
			const sec = focusedSection(snap, o);
			if (sec === null) break;
			const x = Math.max(0, sec.rect.x);
			const y = Math.max(0, sec.rect.y - o.sectionPadPx);
			const right = Math.min(snap.viewport.width, sec.rect.x + sec.rect.width);
			const bottom = Math.min(snap.viewport.height, sec.rect.y + sec.rect.height + o.sectionPadPx);
			if (right - x < 20 || bottom - y < 20) break;
			const png = decodePng(await driver.screenshot());
			const k = png.width / snap.viewport.width;
			const sig = layoutSignature(
				png,
				{ x: x * k, y: y * k, width: (right - x) * k, height: (bottom - y) * k },
				1 / k
			);
			const rect = [x, y, right, bottom].map(Math.round).join(',');
			settled = got !== null && got.key === sec.spotlightId && got.rect === rect && sameLayout(got.sig, sig);
			got = { key: sec.spotlightId, rect, sig };
		}
		if (got === null) continue;
		steps.push({ step: i, key: got.key, sig: got.sig });
		const top = got.sig.groups.slice(0, 2).map((g) => `${Math.round(g.w)}x${Math.round(g.h)}×${g.n}`);
		console.log(`      ▼${i} ${got.key} [${got.rect}] ${top.join(' ')}${settled ? '' : ' (자리 안 잡힘)'}`);
	}
	return { steps, leave };
}

/**
 * 스크롤해야 보이는 콜아웃 찾기: 지금 포커스에서 목업 위치 쪽 방향키를 누르며(최대 maxKeys번, 포커스가 더 안 움직이면 멈춤)
 * 화면마다 그 콜아웃을 다시 이어 본다. 처음 화면에 없던 요소가 하나로·안정적으로 맞으면 그 연결 (@auto-qa/planner revealedLink)
 */
async function revealCallout(
	runner: Runner,
	driver: Driver,
	call: NavCallout,
	before: DomSnapshot,
	maxKeys: number,
	probes: SnapshotProbe[] = []
): Promise<{ link: AppCalloutLink; snap: DomSnapshot } | null> {
	const focused = before.nodes.find((n) => n.focused);
	if (focused === undefined || call.rect === null) return null;
	const key = revealKey(focused.rect, call.rect);
	let last: string | null = null;
	for (let i = 0; i < maxKeys; i++) {
		const { obs } = await runner.session.press(key, false);
		const after = await takeDomSnapshot(driver, { probes });
		const found = revealedLink(call, before, after);
		if (found !== null) return { link: found, snap: after };
		// 포커스가 더 안 움직이면 멈춘다. 이름(focusText)이 아니라 실제 요소·위치로 본다 — 아직 잇지 않은 목록에서는
		// 항목마다 이름이 같아(예: "검색 결과 목록") 움직였는데도 멈춘 것으로 보였다
		const f = obs.focus;
		const now = f === null ? 'none' : JSON.stringify([f.spotlightId, f.tag, f.rect]);
		if (now === last) return null;
		last = now;
	}
	return null;
}

/**
 * 자동 프로필 만들기 (D-043 ③④ "손 매핑 없이"): 주어진 프로필에서 시드(앱 주소·첫 화면까지 가는 길·공통 요소·되돌리기·
 * 테스트 데이터)만 쓰고, 첫 화면부터 화면설계서 이동 지도를 따라 들어가며 화면마다 콜아웃 선택자(자동 연결), 진입 경로(이동 지도),
 * 화면 표시(화면끼리 비교)를 만든다. 주어진 프로필의 콜아웃 대응은 채점 정답으로만 쓴다.
 * 결과: out/auto-<시각>/auto-profile.local.json(초안, 사람이 승인), auto-report.md·json, snapshots/
 */
async function autoMain(
	profile: AppProfile,
	registry: ElementRegistry,
	specNavs: ReadonlyMap<string, NavScreen>,
	specFiles: readonly string[],
	given: KeyMapOptions,
	tcLimits: ReadonlyMap<string, number> = new Map(),
	cases: readonly TcCase[] = []
): Promise<void> {
	// 시드의 손 별칭(aliases)은 쓰지 않는다. 화면설계서 키 동작 문장이 콜아웃을 부른 다른 이름(영문 콜아웃의 한글 이름 등)을
	// 배워 이동 지도·연결에 쓰고 자동 프로필에도 넣는다 — TC 문장이 같은 이름으로 부른다
	const learned = learnAliases([...specNavs.values()], { ...given, aliases: {} });
	const options: KeyMapOptions = { ...given, aliases: withLearnedAliases({}, learned) };
	const stamp = new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19);
	const outName = values.run ?? `auto-${stamp}`;
	if (!isAutoRunId(outName)) throw new Error(`--auto의 --run은 auto-로 시작하는 폴더 이름이어야 합니다: ${outName}`);
	const out = join(resolve(cwd, values.out), outName);
	await mkdir(join(out, 'snapshots'), { recursive: true });
	const url = values.url ?? profile.url;
	const startedAt = new Date().toISOString();
	const live = new LiveReporter(
		out,
		() => ({
			format: PROGRESS_FORMAT,
			version: 2,
			tc: '(자동 프로필)',
			tcPath: '',
			url,
			startedAt,
			planned: [],
			steps: []
		}),
		{ ...DEFAULT_LIVE_OPTIONS, frameMs: 0 }
	);
	const graphScreens = await loadGraphScreens(specFiles);
	const graph = buildScreenGraph(graphScreens);
	const names = screenNamesFrom(graph);
	// 섹션 화면 찾기용 목업 배치 서명 (이 장 화면만, 그림이 든 내보내기가 있을 때만)
	const imageFiles = values['spec-images'].length > 0 ? await jsonFiles(values['spec-images'], cwd) : specFiles;
	const sectionSigs = await sectionMockups(
		imageFiles,
		(id) => inChapter(id, values.screen),
		DEFAULT_AUTO_OPTIONS.sectionPadPx
	);
	if (sectionSigs.size > 0) console.log(`목업 그림으로 배치 서명을 만든 화면 ${sectionSigs.size}개`);
	// TC가 보는 장(--screen)의 화면과 거기로 가는 앞 화면만 (전체 내보내기의 다른 장 화면은 들어가지 않음)
	// 시드 없이(--no-seed): 주어진 프로필은 채점 정답으로만. 진입·선택자·되돌리기 규칙은 하나도 가져오지 않는다
	// 프로필 없이(웹 "자동으로 만들기")는 빈 프로필이라 언제나 시드 없이
	const noSeed = values['no-seed'] || values.profile === undefined;
	const auto = noSeed ? noSeedOf(profile) : seedOf(profile);
	const seed = noSeed ? auto : profile;
	const truthDetect = (screen: string): string | undefined => profile.screens[screen]?.detect;
	const plan = limitPlan(planAutoEntries(graph, seed), (id) => inChapter(id, values.screen));
	const query = seedQuery(seed);
	const planned = new Set(plan.map((p) => p.screen));
	// 메뉴: 시드 첫 화면 진입에서 (시드 없으면 앱 첫 화면에서 찾은 메뉴, 브라우저를 연 뒤 정함)
	let menuName: string | null = noSeed ? null : seedMenu(profile);
	let entryFor = (m: string, i: string): ReturnType<typeof menuEntry> => menuEntry(profile, m, i);
	// 이동 지도로 이 장에 들어가는 화면이 없으면: TC "메뉴 -> 항목 선택"과 메뉴 경로로 진입을 만든다 (menuEntry.ts)
	const addMenuTargets = (): void => {
		// 이 장 화면 중 이동 지도로 못 가는 것: TC "메뉴 -> 항목 선택"(만들 수 있는 줄), 없으면 시트 이름을 시드 메뉴 항목으로
		const head = plan.length;
		const inThis = (id: string): boolean => inChapter(id, values.screen);
		const fromTc = tcMenuTargets(cases, inThis, (m, i) => entryFor(m, i) !== null);
		const menu = menuName;
		const fromSheet =
			menu === null
				? []
				: sheetMenuTargets(
						cases,
						inThis,
						menu,
						[...specNavs.keys()].filter((id) => (specNavs.get(id)?.callouts.length ?? 0) > 0),
						new Map([...specNavs].map(([id, n]) => [id, n.title]))
					).filter((t) => !fromTc.some((x) => x.screen === t.screen));
		for (const t of [...fromTc, ...fromSheet]) {
			if (planned.has(t.screen)) continue;
			const made = entryFor(t.menu, t.item);
			if (made === null) {
				console.log(`  ${t.screen}: ${t.basis} — "${t.menu}" 메뉴 경로가 없어 진입을 만들지 못함`);
				continue;
			}
			auto.elements = { ...auto.elements, [made.element[0]]: made.element[1] };
			plan.push({
				screen: t.screen,
				from: null,
				entry: made.entry,
				source: 'menu',
				edge: null,
				note: `${t.basis} → ${noSeed ? '찾은' : '시드'} 메뉴 경로`
			});
			planned.add(t.screen);
		}
		extendPlan(graph, plan, planned, head);
	};
	if (!noSeed) addMenuTargets();
	// 탭·섹션 화면(이 장에서 들어오는 선이 없는 화면)으로 들어갈 콜아웃 (메뉴 화면 스냅숏에서 정함). 진입 전에 이것만 넣어 둔다
	const tabSeeds = new Map<string, { no: string; def: CalloutDef }>();
	if (query !== null) auto.testData = { ...auto.testData, [DEFAULT_AUTO_OPTIONS.queryKey]: query };
	const keyMaps = new Map<string, KeyAction[]>();
	for (const [screen, nav] of specNavs) keyMaps.set(screen, buildKeyMap(nav, options));
	const { windowScale, pauseMs } = await viewOptions(values.headed, values.scale, values.slow);
	const host = await openHost(url, values.headed, windowScale);
	const ctx: Ctx = {
		host,
		profile: auto,
		registry: buildRegistry(auto),
		timing: { ...DEFAULT_TIMING, ...profile.timing },
		pauseMs,
		url,
		keyMaps,
		specKeyMaps: keyMaps,
		navs: new Map(specNavs),
		options,
		live
	};
	const runner = new Runner(ctx);
	if (noSeed) {
		// 앱 첫 화면에서 메뉴를 찾는다: 글자가 TC 시트 이름(과 화면 제목)과 같은 항목이 한 줄로 선 묶음
		const wanted = [
			...new Set([
				...cases.map((c) => c.sheet),
				...[...specNavs.values()].flatMap((n) => (n.title == null ? [] : [splitTitle(n.title).base]))
			])
		];
		const opened = await runner.home([]);
		const first = opened === null && runner.app !== null ? await takeDomSnapshot(runner.app.driver, {}) : null;
		const found = first === null ? null : discoverMenu(first, wanted);
		console.log(
			found === null
				? `메뉴를 찾지 못함${opened === null ? '' : ` (${opened})`} — 메뉴로 들어가는 장은 진입을 만들지 않음`
				: `메뉴 찾음: ${found.note}`
		);
		if (found !== null) {
			menuName = found.name;
			// 메뉴를 다루는 화면설계서 장(공통 영역, 예: "GNB")의 제목을 메뉴의 다른 이름으로 — TC가 "[◀] GNB 확장"처럼 부른다
			const spec = menuSpecName(
				found.items,
				[...specNavs.values()].map((n) => ({
					screen: n.screenId ?? '',
					title: n.title == null ? '' : splitTitle(n.title).base,
					texts: n.callouts.flatMap((c) => [...c.names, ...c.texts, ...Object.values(c.keys)])
				}))
			);
			if (spec !== null) {
				found.def = { ...found.def, names: [...(found.def.names ?? []), spec.name] };
				console.log(
					`메뉴 이름 배움: "${spec.name}" (화면설계서 ${spec.screen}이 메뉴 항목 ${spec.items.length}개를 언급)`
				);
			}
			auto.elements = { ...auto.elements, [found.name]: found.def };
			entryFor = (_m, i) => discoveredEntry(found, i);
		}
		addMenuTargets();
		ctx.registry = buildRegistry(auto);
		await runner.refreshReset();
	}
	// 참고로만 가리켜지는 "있을 경우" 상태 화면: 앞 화면에서 시험 데이터를 한 번 넣고 돌아와 만든다 (stateEntry.ts)
	const conditionsOf = (id: string): string[] =>
		graphScreens.filter((g) => g.screenId === id).flatMap((g) => g.entryConditions);
	for (const t of stateTargets(graph, conditionsOf, (id) => inChapter(id, values.screen), planned)) {
		plan.push(t);
		planned.add(t.screen);
	}
	const deferred = new Set<string>();
	const rows: LinkRow[] = [];
	const links = new Map<string, AppScreenLink>();
	const snaps = new Map<string, DomSnapshot>();
	const grading = new Map<string, Grading>();
	const done: { item: AutoPlanItem; source: string; note: string }[] = [];
	const errors: string[] = [];
	const revealed: string[] = [];
	// 진입을 해 본 화면 (links에 없으면 못 들어간 것)과 화면마다 써 본 앞 화면 (다른 길 찾기)
	const shared: string[] = [];
	const processed = new Set<string>();
	const triedFrom = new Map<string, Set<string>>();
	const focusables = runner.reset.fingerprint.focusables;
	const use = (screen: string, def: ScreenDef): void => {
		auto.screens[screen] = def;
		ctx.registry = buildRegistry(auto);
	};
	// 시드 진입의 "#1이 보일 때까지" 같은 기다림은 그 콜아웃을 아직 잇기 전이면 뺀다 (안정화 대기·화면 표시로 기다린다)
	const known = (screen: string, steps: readonly EntryStep[]): EntryStep[] =>
		steps.filter((st) => !('waitFor' in st) || ctx.registry.resolve(screen, st.waitFor) in ctx.registry.elements);
	try {
		for (const item of plan) {
			const { screen } = item;
			// 앞 화면에 들어가지 못했으면 이 화면으로 오는 다른 선으로 다시 (계획 끝에 붙임, rerouteEntry)
			if (item.source === 'auto' && item.from !== null && processed.has(item.from) && !links.has(item.from)) {
				const tried = triedFrom.get(screen) ?? new Set<string>();
				tried.add(item.from);
				triedFrom.set(screen, tried);
				const alt = rerouteEntry(screen, graph, {
					planned,
					entered: new Set(links.keys()),
					failed: new Set([...processed].filter((id) => !links.has(id))),
					tried
				});
				if (alt !== null) {
					plan.push({ ...alt, note: `${alt.note} (앞 화면 ${item.from}에 못 들어가 다른 길)` });
					console.log(`  ${screen}: 앞 화면 ${item.from}에 못 들어가 ${alt.from ?? ''}에서 다시`);
					continue;
				}
			}
			if (item.source === 'state') {
				const base = item.from;
				const fromBase = done
					.filter((d) => d.item.from === base && d.item.source !== 'state')
					.map((d) => auto.screens[d.item.screen]?.entry ?? []);
				const made = base !== null && links.has(base) ? stateEntry(fromBase) : null;
				if (made === null) {
					// 앞 화면·그 데이터 입력 화면이 계획 뒤쪽에 있을 수 있다: 한 번만 계획 끝으로 미룬다
					if (!deferred.has(screen)) {
						deferred.add(screen);
						plan.push(item);
						continue;
					}
					processed.add(screen);
					errors.push(
						`${screen}: 진입 경로를 만들지 못함 (앞 화면 ${base ?? ''}에서 시험 데이터를 넣는 진입이 없음)`
					);
					continue;
				}
				item.entry = made;
			}
			processed.add(screen);
			const nav = specNavs.get(screen);
			const given = noSeed ? undefined : profile.screens[screen];
			if (nav === undefined || nav.callouts.length === 0) {
				// 화면설계서에 없는 화면(팝업 등)은 만들 근거가 없어 주어진 프로필 그대로 (리포트에 센다)
				if (given !== undefined) {
					use(screen, given);
					done.push({ item, source: 'seed', note: '화면설계서에 없어 주어진 프로필 그대로' });
				} else errors.push(`${screen}: 화면설계서에 콜아웃이 없음`);
				continue;
			}
			let source: string = item.source;
			let note = item.note;
			let entry = item.entry;
			// 가족 조건 화면을 바탕 화면(입력란이 있는 화면)에서 만들면 그 화면이 앞 화면이 된다
			let itemFrom = item.from;
			if (item.source === 'auto' && item.edge !== null && item.from !== null) {
				const inputOf = (id: string): string | null => {
					const l = links.get(id);
					const sn = snaps.get(id);
					return l === undefined || sn === undefined ? null : inputCallout(l, sn);
				};
				const fromLink = links.get(item.from);
				const fromSnap = snaps.get(item.from);
				let input = inputOf(item.from);
				const base = input === null ? familyBase(item.edge, graph.edges) : null;
				if (base !== null && inputOf(base) !== null) {
					input = inputOf(base);
					itemFrom = base;
				}
				const fromGraph = graphScreens.find((g) => g.screenId === itemFrom);
				const fromId = item.from;
				const entryOf = (edge: ScreenEdge): EntryStep[] | string =>
					fromLink === undefined || fromSnap === undefined
						? '앞 화면을 읽지 못함'
						: edgeEntry(edge, {
								inputCallout: input,
								hasQuery: query !== null,
								...(itemFrom === item.from || itemFrom === null ? {} : { inputScreen: itemFrom }),
								charLimit:
									charLimitOf(fromGraph, input) ??
									tcLimits.get(screen) ??
									tcLimits.get(itemFrom ?? fromId) ??
									null
							});
				let made = entryOf(item.edge);
				// 시드 없이: 같은 앞 화면에서 이 화면으로 오는 선이 여럿이면 사람이 준 시험 데이터(testData)를 넣는 길을 먼저 쓴다
				// (추천 항목 OK 같은 다른 길은 결과 내용이 TC가 전제한 것과 달라질 수 있음, alternateEntry)
				if (noSeed) {
					const alt = preferDataEntry(
						made,
						graph.edges
							.filter((e) => e !== item.edge && e.from === item.from && e.to === screen)
							.map(entryOf)
					);
					if (alt !== made) {
						made = alt;
						note = `${note} → 같은 화면으로 오는 다른 선 중 시험 데이터를 넣는 길`;
					}
				}
				if (itemFrom !== item.from && typeof made !== 'string')
					note = `${note} → 가족 조건을 바탕 화면 ${itemFrom}의 입력란에서 만듦`;
				// 같은 앞 화면에서 똑같은 진입을 이미 다른 화면이 쓰면 (조건이 다른 같은 가족 화면을 같은 글자로) 이 화면은 만들 수 없다
				const twin =
					typeof made === 'string'
						? undefined
						: done.find(
								(d) =>
									d.item.from === itemFrom &&
									JSON.stringify(auto.screens[d.item.screen]?.entry ?? []) === JSON.stringify(made)
							);
				if (twin !== undefined) made = `진입이 ${twin.item.screen}과 같음 (이 화면의 조건을 만들 수 없음)`;
				// focus 단계가 가리키는 앞 화면 콜아웃을 자동 연결이 잇지 못했으면 그 길은 못 쓴다
				const unlinked =
					typeof made === 'string'
						? undefined
						: made
								.map((s) => ('focus' in s ? s.focus : null))
								.find(
									(f): f is string => f !== null && ctx.registry.callout(...splitRef(f)) === undefined
								);
				if (typeof made === 'string' || unlinked !== undefined) {
					const why =
						typeof made === 'string' ? made : `앞 화면 콜아웃 ${unlinked ?? ''}을 앱 요소에 잇지 못함`;
					if (given === undefined) {
						errors.push(`${screen}: 진입 경로를 만들지 못함 (${why})`);
						continue;
					}
					entry = given.entry;
					source = 'seed';
					note = `${why} → 주어진 프로필 진입`;
				} else entry = made;
			}
			const from = source === 'seed' && item.source === 'auto' ? given?.from : (itemFrom ?? undefined);
			const detect = item.from === null ? (given?.detect ?? PENDING_DETECT) : PENDING_DETECT;
			const seeded = tabSeeds.get(screen);
			use(screen, {
				...((names.get(screen) ?? []).length === 0 ? {} : { names: names.get(screen) }),
				detect,
				...(from === undefined ? {} : { from }),
				entry: [],
				callouts: seeded === undefined ? {} : { [seeded.no]: seeded.def }
			});
			(auto.screens[screen] as ScreenDef).entry = known(screen, entry);
			console.log(`  ${screen} ${nav.title ?? ''} ← ${from ?? '(첫 화면)'} [${source}] ${note}`);
			const trail: Trail[] = [];
			let error = await runner.open(screen, trail, true);
			// 메뉴 항목 글자로 못 갔으면(로그인하면 계정 항목이 사용자 이름이 되는 등): 메뉴 요소 중 id 낱말에 항목 이름이 든 것 하나로
			if (error !== null && item.source === 'menu' && runner.app !== null) {
				const now = await takeDomSnapshot(runner.app.driver, {});
				for (const st of entry) {
					if (!('press' in st) || st.until === undefined) continue;
					const def = auto.elements?.[st.until];
					if (def?.textIncludes === undefined) continue;
					const byId = menuItemById(now, def.selector, def.textIncludes);
					if (byId === null) continue;
					auto.elements = { ...auto.elements, [st.until]: byId };
					ctx.registry = buildRegistry(auto);
					note += ` (메뉴 항목 글자가 화면에 없어 id 낱말로 고름: ${byId.selector})`;
					console.log(`    메뉴 항목 글자로 못 감 → id 낱말로 다시: ${byId.selector}`);
					error = await runner.open(screen, trail, true);
				}
			}
			const driver = runner.app?.driver;
			if (error !== null || driver === undefined) {
				errors.push(`${screen}: ${error ?? '앱이 열려 있지 않음'}`);
				auto.screens = Object.fromEntries(Object.entries(auto.screens).filter(([id]) => id !== screen));
				ctx.registry = buildRegistry(auto);
				continue;
			}
			const probes = truthProbes(registry, screen);
			const shoot = (): Promise<DomSnapshot> =>
				takeDomSnapshot(driver, {
					probes: [...probes, ...truthDetectProbe(truthDetect(screen))],
					...(focusables === undefined ? {} : { focusables })
				});
			let snap = await shoot();
			// 글자를 넣어 들어간 화면이 바탕 화면과 입력란 값만 다르면 앱이 아직 반응하지 않은 것(서버 응답이 늦거나 실패):
			// 그대로 찍으면 결과·"결과 없음" 안내가 없는 화면을 이 화면으로 알고 화면 표시·연결을 정한다.
			// 바뀔 때까지 기다리고(timing.readyTimeoutMs), 안 바뀌면 처음부터 다시 들어간다(timing.reachRetries)
			const typedFrom = itemFrom ?? from ?? null;
			const typedBase = typedFrom === null ? undefined : snaps.get(typedFrom);
			if (typedBase !== undefined && endsWithTyping((auto.screens[screen] as ScreenDef).entry)) {
				const unchanged = (): boolean => sameView(typedBase, snap, true);
				for (let n = 0; unchanged() && n <= ctx.timing.reachRetries; n++) {
					if (n > 0) {
						console.log(
							`    [주의] 글자를 넣어도 ${typedFrom} 화면 그대로 → 처음부터 다시 들어감 (${n}/${ctx.timing.reachRetries})`
						);
						if ((await runner.open(screen, [], true)) !== null) break;
						snap = await shoot();
					}
					const end = Date.now() + ctx.timing.readyTimeoutMs;
					while (unchanged() && Date.now() < end) {
						await sleep(ctx.timing.pollMs);
						snap = await shoot();
					}
				}
				// 끝내 같으면 그대로 둔다 (글자 수 상한 화면처럼 입력란 값만 바뀌는 화면도 있음)
				if (unchanged()) note += ` (주의: 글자를 넣어도 바탕 화면 ${typedFrom}과 입력란 값만 다름)`;
			}
			if (snap.errors.length > 0) console.log(`    [주의] ${snap.errors.join(' / ')}`);
			const fromSnap = from === undefined ? undefined : snaps.get(from);
			if (item.source === 'state' && fromSnap !== undefined && sameView(fromSnap, snap)) {
				// 데이터를 넣고 돌아와도 앞 화면과 같으면 상태를 만들지 못한 것: 앞 화면을 이 화면으로 잘못 알지 않게 뺀다
				errors.push(`${screen}: 시험 데이터를 넣고 돌아와도 앞 화면 ${from}과 같음 (이 상태를 만들지 못함)`);
				auto.screens = Object.fromEntries(Object.entries(auto.screens).filter(([id]) => id !== screen));
				ctx.registry = buildRegistry(auto);
				continue;
			}
			if (fromSnap !== undefined && sameView(fromSnap, snap)) {
				note += ` (주의: 앞 화면 ${from}과 보이는 요소가 같음 — 진입이 화면을 바꾸지 못했거나 이 실행 환경에서 같은 모습)`;
				console.log(`    [주의] 앞 화면 ${from}과 보이는 요소가 같음`);
			}
			// 시드 없이 메뉴로 들어간 화면: 장 화면마다 콜아웃을 이어 보고 뚜렷이 더 잘 맞는 화면이 있으면 그 화면으로 본다 (landing.ts).
			// 이 화면은 계획에서 빼 두어 그 화면에서 이동 지도로 다시 들어가게 한다
			if (noSeed && item.source === 'menu') {
				const ratios = new Map<string, number>();
				for (const [id, n] of specNavs) {
					if (!inChapter(id, values.screen) || n.callouts.length === 0 || links.has(id)) continue;
					ratios.set(id, linkedRatio(linkScreenToApp(n, snap)));
				}
				console.log(`    메뉴로 들어간 화면 알아보기 (콜아웃 연결 비율): ${ratioText(ratios)}`);
				// 이 화면에서 갈 곳: 이동 지도 선, 또는 탭 진입(장에서 들어오는 선이 없는 화면의 콜아웃 글자가 이 화면에 하나로 있음)
				const inThis = (id: string): boolean => inChapter(id, values.screen);
				const reach = new Map(
					[...ratios.keys(), screen].map((id) => [id, reachCount(graph.edges, id, inThis)])
				);
				const hasTabs = [...specNavs].some(
					([id, n]) =>
						id !== screen &&
						inThis(id) &&
						n.callouts.length > 0 &&
						!graph.edges.some((e) => e.to === id) &&
						tabTarget(n, snap) !== null
				);
				if (hasTabs) reach.set(screen, Math.max(reach.get(screen) ?? 0, 1));
				const better = landingScreen(screen, ratios) ?? deadEndLanding(screen, ratios, reach);
				if (better === null && (reach.get(screen) ?? 0) === 0)
					console.log(
						`    막다른 화면이지만 대신 볼 화면을 하나로 정하지 못함 (닿는 화면 수: ${[...reach].map(([id, n]) => `${id} ${n}`).join(', ')})`
					);
				if (better !== null && !processed.has(better)) {
					const at = plan.indexOf(item);
					plan.splice(at + 1, 0, {
						...item,
						screen: better,
						note: `${item.note} → 들어간 화면이 ${better}로 보임`
					});
					// 그 화면이 계획 뒤쪽에 이미 있으면(다른 길) 빼고 메뉴로 들어간 이 길을 쓴다
					for (let k = plan.length - 1; k > at + 1; k--) if (plan[k]?.screen === better) plan.splice(k, 1);
					planned.add(better);
					planned.delete(screen);
					processed.delete(screen);
					extendPlan(graph, plan, planned, at + 1);
					auto.screens = Object.fromEntries(Object.entries(auto.screens).filter(([id]) => id !== screen));
					ctx.registry = buildRegistry(auto);
					console.log(`    → ${better} 화면으로 봄 (${screen}은 그 화면에서 다시)`);
					continue;
				}
			}
			const link = linkScreenToApp(nav, snap);
			// 가족 조건을 바탕 화면에서 만든 화면: 바탕 화면에 없는 이름의 애매한 콜아웃은 글자를 넣어 새로 나타난 후보로 (preferNew)
			const baseSnap = itemFrom !== item.from && itemFrom !== null ? snaps.get(itemFrom) : undefined;
			if (baseSnap !== undefined && itemFrom !== null) {
				const baseNames = (specNavs.get(itemFrom)?.callouts ?? []).flatMap((c) => c.names);
				for (const [k, c] of link.callouts.entries()) {
					const call = nav.callouts.find((x) => x.no === c.no);
					const onBase = (call?.names ?? []).some((n) =>
						baseNames.some((b) => nameScore(n, b, options) >= options.minNameScore)
					);
					const better = call === undefined || onBase ? null : preferNew(c, snap, baseSnap);
					if (better === null) continue;
					link.callouts[k] = better;
					revealed.push(
						`- ${screen} ${calloutMark(c.no)}: ${better.selector?.selector ?? ''} (${better.reason})`
					);
					console.log(
						`    ${calloutMark(c.no)} 바탕 화면에 없던 후보로 → ${better.selector?.selector ?? '-'}`
					);
				}
			}
			const again = await takeDomSnapshot(driver, { probes: autoProbes(link) });
			const graded = gradeScreen(screen, link, snap, again, probes);
			grading.set(screen, { nav, snap, again, probes });
			for (const r of graded) {
				console.log(`    ${calloutMark(r.no)} ${r.name ?? ''} → ${r.grade} ${r.auto?.selector ?? '-'}`);
			}
			rows.push(...graded);
			await writeFile(join(out, 'snapshots', `${screen}.json`), `${JSON.stringify(snap)}\n`);
			await writeFile(join(out, 'snapshots', `${screen}.png`), await driver.screenshot());
			// 애매하게 고른 콜아웃: 앞서 이은 다른 화면의 같은 이름 콜아웃과 같은 요소면 그것 (판이 다른 화면설계서의 목업 배치 차이)
			const knownNames = [...links].flatMap(([sc, l]) =>
				l.callouts.flatMap((x) =>
					x.selector === null
						? []
						: [
								{
									screen: sc,
									no: x.no,
									names: specNavs.get(sc)?.callouts.find((y) => y.no === x.no)?.names ?? [],
									selector: x.selector
								}
							]
				)
			);
			for (const [k, c] of link.callouts.entries()) {
				const call = nav.callouts.find((x) => x.no === c.no);
				const borrowed = call === undefined ? null : borrowSameName(call, c, knownNames, snap);
				if (borrowed === null) continue;
				link.callouts[k] = borrowed;
				regradeRow(rows, screen, borrowed, snap, probes);
				revealed.push(
					`- ${screen} ${calloutMark(c.no)}: \`${borrowed.selector?.selector ?? ''}\` (${borrowed.reason})`
				);
				console.log(
					`    ${calloutMark(c.no)} 같은 이름 콜아웃의 요소로 → ${borrowed.selector?.selector ?? '-'}`
				);
			}
			// 스크롤해야 보이는 콜아웃("맨 위로" 버튼 등): 목업 위치 쪽으로 키를 눌러 새로 나타난 요소에서 다시 찾는다
			for (const [k, c] of link.callouts.entries()) {
				const call = nav.callouts.find((x) => x.no === c.no);
				if (call === undefined || !needsReveal(c, call)) continue;
				// 그 콜아웃만의 테스트 데이터(testData `query@화면#번호`, 예: 목록 끝까지 갈 수 있는 짧은 결과의 검색어)가 있으면
				// 그 데이터로 다시 들어가 찾는다. 비교 기준(처음 화면)도 그 데이터로 다시 찍는다
				runner.useData(screen, c.no);
				let base = snap;
				if (!sameData(runner.data, stepTestData(auto.testData, screen, null))) {
					const re = await runner.open(screen, [], true);
					if (re !== null) {
						runner.useData(screen, null);
						continue;
					}
					base = await takeDomSnapshot(driver, focusables === undefined ? {} : { focusables });
					console.log(`    ${calloutMark(c.no)} 이 콜아웃의 테스트 데이터로 다시 들어가 찾음`);
				}
				const shown = await revealCallout(runner, driver, call, base, ctx.timing.maxRevealKeys, probes);
				runner.useData(screen, null);
				const mark = `${screen} ${calloutMark(c.no)}`;
				const found = shown?.link ?? null;
				if (shown !== null && found !== null) {
					link.callouts[k] = found;
					// 연결 채점도 움직인 뒤 화면(고른 요소가 보이는 화면)으로 다시 한다
					regradeRow(rows, screen, found, shown.snap, probes);
					revealed.push(`- ${mark}: \`${found.selector?.selector ?? ''}\` (${found.reason})`);
					console.log(`    ${calloutMark(c.no)} 화면을 움직여 찾음 → ${found.selector?.selector ?? '-'}`);
				} else {
					// 처음 고른 것은 애매하고 다시 그리면 바뀌는 선택자라 쓰지 않는다 (틀린 요소로 판정하지 않게, 대응 없음으로 둔다)
					link.callouts[k] = {
						...c,
						best: null,
						sameBox: [],
						selector: null,
						reason: `${c.reason}, 화면을 움직여도 찾지 못해 고르지 않음`
					};
					revealed.push(`- ${mark}: 화면을 움직여도 새로 나타난 요소에서 찾지 못함 (고르지 않음)`);
				}
				// 화면을 움직였으므로 다음 콜아웃은 다시 들어가서 본다
				const again2 = await runner.open(screen, [], true);
				if (again2 !== null) break;
			}
			// 서로 다른 콜아웃이 같은 요소에 이어졌으면 가려지는 하나만 남긴다 (@auto-qa/planner dropSharedLinks)
			const sharedDrop = dropSharedLinks(link);
			if (sharedDrop.dropped.length > 0) {
				link.callouts = sharedDrop.link.callouts;
				for (const c of link.callouts)
					if (sharedDrop.dropped.includes(c.no)) regradeRow(rows, screen, c, snap, probes);
				const marks = sharedDrop.dropped.map(calloutMark).join(' ');
				shared.push(`- ${screen} ${marks}: 같은 요소에 이어져 고르지 않음`);
				console.log(`    ${marks}: 다른 콜아웃과 같은 요소에 이어져 고르지 않음`);
			}
			links.set(screen, link);
			snaps.set(screen, snap);
			if (item.source === 'menu') {
				// 같은 장에서 들어오는 선이 없는 화면 = 이 메뉴 화면의 탭·섹션: 자기 콜아웃 ①(같은 글자 요소)로 포커스를 옮겨 들어간다
				const head = plan.length;
				for (const [id, tabNav] of specNavs) {
					if (planned.has(id) || !inChapter(id, values.screen) || tabNav.callouts.length === 0) continue;
					if (graph.edges.some((e) => e.to === id)) continue;
					const target = tabTarget(tabNav, snap);
					if (target === null) {
						console.log(
							`    ${id}: 메뉴 화면에서 콜아웃 이름과 같은 글자의 요소를 하나로 찾지 못해 탭 진입을 만들지 않음`
						);
						continue;
					}
					tabSeeds.set(id, {
						no: target.no,
						def: { ...target.def, name: tabNav.callouts.find((x) => x.no === target.no)?.names[0] ?? '' }
					});
					plan.push({
						screen: id,
						from: screen,
						entry: [{ focus: `#${target.no}` }],
						source: 'tab',
						edge: null,
						note: `${screen}에서 콜아웃 ${target.no}로 (탭)`
					});
					planned.add(id);
				}
				// 탭으로도 못 찾은 섹션 화면: 메뉴 화면을 ▼로 내려가며 섹션마다 캡처해 목업 배치와 맞춘다 (목업 그림이 있을 때만).
				// 하나로 가려지는 섹션만 "그 섹션까지 ▼" 진입으로 (matchSections), 애매하면 들어가지 않음
				const leftover = [...specNavs.keys()].filter(
					(id) =>
						id !== screen &&
						!planned.has(id) &&
						inChapter(id, values.screen) &&
						sectionSigs.has(id) &&
						!graph.edges.some((e) => e.to === id)
				);
				if (leftover.length > 0 && driver !== undefined) {
					const { steps, leave } = await scanSections(runner, driver, screen, ctx.timing, menuName);
					const matched = matchSections(
						new Map(leftover.map((id) => [id, sectionSigs.get(id) as LayoutSignature])),
						steps
					);
					console.log(
						`    ▼ ${steps.length}단계에서 섹션 ${new Set(steps.map((s) => s.key)).size}개를 목업과 맞춤`
					);
					for (const id of leftover) {
						const m = matched.get(id);
						if (m === undefined) {
							console.log(`    ${id}: 목업과 배치가 하나로 맞는 섹션이 없어 들어가지 않음`);
							continue;
						}
						const name = `${screen}: 섹션 ${m.key}`;
						auto.elements = {
							...auto.elements,
							[name]: {
								selector: `[data-spotlight-id="${m.key.replace(/\\/g, '\\\\').replace(/"/g, '\\"')}"]`
							}
						};
						plan.push({
							screen: id,
							from: screen,
							entry: [
								...leave.map((k): EntryStep => ({ press: k })),
								{ press: 'DOWN', until: name, max: m.step + 2 }
							],
							source: 'section',
							edge: null,
							note: `${screen}에서 ▼ ${m.step}번째에 닿는 섹션 (목업 배치 ${m.score.toFixed(2)}, 다른 섹션 ${m.second.toFixed(2)})`
						});
						planned.add(id);
						console.log(
							`    ${id}: ▼ ${m.step}번째 섹션 ${m.key} (배치 ${m.score.toFixed(2)} / ${m.second.toFixed(2)})`
						);
					}
					ctx.registry = buildRegistry(auto);
				}
				extendPlan(graph, plan, planned, head);
			}
			use(screen, autoScreen({ ...item, entry, from: from ?? null }, detect, link, names.get(screen) ?? []));
			(auto.screens[screen] as ScreenDef).entry = known(screen, entry);
			// 탭으로 들어간 콜아웃은 글자·포커스로 고른 요소를 그대로 둔다 (다시 이은 결과가 그 안의 글자 요소라 포커스가 안 맞을 수 있음)
			const tabSeed = tabSeeds.get(screen);
			if (tabSeed !== undefined) {
				(auto.screens[screen] as ScreenDef).callouts[tabSeed.no] = tabSeed.def;
				ctx.registry = buildRegistry(auto);
			}
			done.push({ item: { ...item, entry, from: from ?? null }, source, note });
		}
	} finally {
		await runner.close();
		await host.close();
		await live.finish(true);
	}
	// 로컬 AI 연결 보조 (--ai-assist): 애매한 콜아웃만, 코드 근접 후보 중에서 (브라우저를 닫은 뒤).
	// 진입 경로가 쓰는 콜아웃은 코드가 들어가 확인했으므로 바꾸지 않는다
	const refs = entryRefs(auto.screens);
	const assisted = values['ai-assist']
		? await assistLinks(
				[...links].flatMap(([screen, l]) => {
					const g = grading.get(screen);
					if (g === undefined) return [];
					return l.callouts.flatMap((c) =>
						refs.has(`${screen}#${c.no}`) ? [] : (linkJob(screen, g.nav, c, g.snap) ?? [])
					);
				}),
				(j) => links.get(j.screen)?.callouts.find((c) => c.no === j.no),
				(screen) => grading.get(screen)?.snap
			)
		: null;
	for (const { job, link } of assisted?.changed ?? []) {
		const screenLink = links.get(job.screen);
		const g = grading.get(job.screen);
		const def = auto.screens[job.screen];
		if (screenLink === undefined || g === undefined || def === undefined) continue;
		screenLink.callouts = screenLink.callouts.map((c) => (c.no === job.no ? link : c));
		regrade(rows, job, link, g);
		const draft = draftCallouts([{ screenId: job.screen, callouts: [link] }])[job.screen]?.[job.no];
		if (draft !== undefined) def.callouts = { ...def.callouts, [job.no]: draft };
	}
	// 화면 표시: 화면끼리 비교. 첫 화면은 시드 표시를 그대로 두고(처음 화면을 알아보는 값) 고른 것은 리포트에만
	const detects = chooseDetects(snaps, links);
	const detectRows: string[] = [];
	for (const [screen, choice] of detects) {
		const def = auto.screens[screen];
		if (def === undefined) continue;
		const from = def.from ?? null;
		const settled = settleDetect(choice, {
			current: def.detect,
			from,
			fromDetect: from === null ? null : (auto.screens[from]?.detect ?? null),
			given: noSeed ? null : (profile.screens[screen]?.detect ?? null),
			noSeed
		});
		def.detect = settled.detect;
		if (def.detect === PENDING_DETECT)
			errors.push(`${screen}: 화면 표시를 정하지 못함 (TC 실행에서 이 화면을 알아볼 수 없음)`);
		detectRows.push(
			`- ${screen}: ${choice === null ? '고르지 못함' : `\`${choice.selector}\` (${choice.reason})`}${settled.note === '' ? '' : ` → ${settled.note}`}${settled.detect === choice?.selector ? '' : ` (\`${settled.detect}\`)`}`
		);
	}
	if (learned.length > 0) auto.aliases = withLearnedAliases(auto.aliases ?? {}, learned);
	const aliasRows = learned.map((l) => `- ${l.callout} = "${l.alias}" (근거: ${l.from.join(', ')})`);
	const invalid = validateProfile(auto);
	const summary = summarize(rows);
	// ① 화면 진입: 이 장 화면설계서 화면(콜아웃 있는 것)마다 들어갔는가, 정답 화면 표시가 보였는가
	const entryRows: EntryRow[] = [...specNavs]
		.filter(([id, n]) => inChapter(id, values.screen) && n.callouts.length > 0)
		.map(([id]) => ({ screen: id, grade: gradeEntry(snaps.get(id), truthDetect(id)) }))
		.sort((a, b) => a.screen.localeCompare(b.screen, undefined, { numeric: true }));
	const entryLines = entryReportText(entryRows);
	const counts = {
		auto: done.filter((d) => d.source === 'auto').length,
		seed: done.filter((d) => d.source === 'seed').length
	};
	const lines = [
		'# 자동 프로필 (D-043 ③④)',
		'',
		`- 화면 ${done.length}개: 진입 경로를 이동 지도로 만든 화면 ${counts.auto}개, 시드·주어진 프로필을 쓴 화면 ${counts.seed}개, 못 들어간 화면 ${errors.length}개${noSeed ? ' (시드 없이)' : ''}`,
		`- 콜아웃 연결 (주어진 프로필 대응과 비교): 일치 ${summary.match}/${summary.graded}, 감쌈·포함 ${summary.related}, 다름 ${summary.wrong}, 못 고름 ${summary.none}`,
		entryLines[0] ?? '',
		`- 프로필 형식 검사: ${invalid.length === 0 ? '통과' : `오류 ${invalid.length}개`}`,
		'',
		'## ① 화면 진입 채점',
		'',
		...entryLines.slice(1),
		'',
		'## 화면별 진입',
		'',
		...done.map(
			(d) =>
				`- ${d.item.screen} ← ${d.item.from ?? '(첫 화면)'} [${d.source}] ${d.note}: ${JSON.stringify(d.item.entry)}`
		),
		'',
		'## 화면 표시',
		'',
		...detectRows,
		...(invalid.length === 0 ? [] : ['', '## 프로필 형식 오류', '', ...invalid.map((e) => `- ${e}`)]),
		...(errors.length === 0 ? [] : ['', '## 못 들어간 화면', '', ...errors.map((e) => `- ${e}`)]),
		...(revealed.length === 0 ? [] : ['', '## 화면을 움직여 다시 찾은 콜아웃', '', ...revealed]),
		...(shared.length === 0 ? [] : ['', '## 다른 콜아웃과 같은 요소라 고르지 않은 콜아웃', '', ...shared]),
		...(aliasRows.length === 0 ? [] : ['', '## 화면설계서 키 동작 문장에서 배운 다른 이름', '', ...aliasRows]),
		...(assisted === null
			? []
			: ['', `## 로컬 AI 연결 보조 (${values['ai-model']}, ${ASSIST_PROMPT_VERSION})`, '', ...assisted.notes]),
		'',
		...linkReportText(rows, [])
	];
	console.log(`\n${lines.slice(0, 7).join('\n')}`);
	await writeFile(join(out, 'auto-profile.local.json'), `${JSON.stringify(auto, null, '\t')}\n`);
	await writeFile(join(out, 'auto-report.md'), `${lines.join('\n')}\n`);
	await writeFile(
		join(out, 'auto-report.json'),
		`${JSON.stringify({ format: 'auto-qa/auto-report', version: 1, url, noSeed, counts, summary, entries: entryRows, done, errors, invalid, detects: [...detects], rows }, null, '\t')}\n`
	);
	console.log(`→ ${join(out, 'auto-report.md')}`);
	console.log(`→ ${join(out, 'auto-profile.local.json')} (TC 실행: --profile 에 이 파일)`);
}

const splitRef = (ref: string): [string, string] => {
	const r = parseCalloutRef(ref);
	return [r?.screen ?? '', r?.no ?? ''];
};

async function main(): Promise<void> {
	if (values.score !== undefined) {
		if (values.truth === undefined && values.mutations === undefined) {
			throw new Error('--score에는 --truth(사람이 P/F 적은 엑셀)나 --mutations(틀린 TC 바꾼 목록)가 필요합니다');
		}
		const saved = JSON.parse(await readFile(resolve(cwd, values.score), 'utf8')) as {
			format: string;
			steps: StepRun[];
		};
		if (saved.format !== RESULT_FORMAT) throw new Error(`결과 파일 형식이 아님 (${RESULT_FORMAT})`);
		console.log(layerText(saved.steps).join('\n'));
		const truth = values.truth === undefined ? null : await readTruth(resolve(cwd, values.truth));
		if (truth !== null) {
			const sc = score(saved.steps, truth);
			console.log(scoreText(sc).join('\n'));
			console.log(sc.lines.join('\n'));
		}
		const muts = values.mutations === undefined ? null : await readMutations(resolve(cwd, values.mutations));
		if (muts !== null) {
			const det = detection(saved.steps, muts);
			console.log(detectionText(det).join('\n'));
			console.log(det.lines.join('\n'));
		}
		const cmp = crossCompareText(saved.steps, truth, muts, DEFAULT_CROSS_RUN.minConfidence);
		if (cmp.length > 0) console.log(cmp.join('\n'));
		return;
	}

	const tcFile = positionals[0];
	// --auto는 프로필 없이 앱 주소(--url)만으로도 만든다 (시드 없이, 웹 "자동으로 만들기")
	const blank = values.auto && values.profile === undefined;
	if (
		(tcFile === undefined && !values.link && !values.graph && !values.auto) ||
		(values.profile === undefined && !blank)
	) {
		throw new Error('사용법: pnpm spike:tc-run <TC.xlsx> --profile <앱 프로필.json> --spec <화면설계서 폴더>');
	}
	if (blank && values.url === undefined) throw new Error('프로필 없이 --auto를 쓰려면 --url(앱 주소)이 필요합니다');
	const raw = blank
		? blankProfile(values.url ?? '')
		: (JSON.parse(await readFile(resolve(cwd, values.profile ?? ''), 'utf8')) as unknown);
	const errors = validateProfile(raw);
	if (errors.length > 0) throw new Error(`앱 프로필 형식 오류 (${PROFILE_FORMAT}):\n- ${errors.join('\n- ')}`);
	const profile = raw as AppProfile;
	const given = parseTestData(values.data);
	if (Object.keys(given).length > 0) {
		if (!values.auto) throw new Error('--data는 --auto(자동 프로필 만들기)에서만 씁니다');
		profile.testData = { ...profile.testData, ...given };
	}
	let registry = buildRegistry(profile);
	const options: KeyMapOptions = { ...DEFAULT_KEYMAP_OPTIONS, aliases: profile.aliases ?? {} };
	const specFiles = await jsonFiles(values.spec, cwd);
	const specNavs = specFiles.length === 0 ? null : await loadNavScreens(specFiles);
	if (specNavs !== null) console.log(`화면설계서 화면 ${specNavs.size}개: ${[...specNavs.keys()].join(', ')}`);
	if (values.graph) {
		if (specFiles.length === 0) throw new Error('--graph에는 --spec(화면설계서 폴더)이 필요합니다');
		await graphMain(profile, registry, specFiles);
		return;
	}
	if (values.auto) {
		if (specNavs === null) throw new Error('--auto에는 --spec(화면설계서 폴더)이 필요합니다');
		// TC 파일을 함께 주면 TC 단계의 콜아웃 이름("(3) 검색 결과 리스트")도 연결 근거로 쓴다 (프로필 이름은 쓰지 않음)
		const named = new Map(specNavs);
		// 화면별 입력 글자 수 상한 (TC 기대 결과 "최대 입력 가능 글자 수: N자"): 글자 수 초과 화면으로 가는 진입에 쓴다
		const tcLimits = new Map<string, number>();
		let tcCases: TcCase[] = [];
		if (tcFile !== undefined) {
			const grid = await readWorkbook(resolve(cwd, tcFile));
			const cases = normalize(grid, suggestProfile(grid)).cases;
			tcCases = cases;
			const noProfile: AppProfile = { ...profile, screens: {} };
			for (const [screen, names] of calloutNameTable(noProfile, cases)) {
				const nav = specNavs.get(screen);
				if (nav !== undefined) named.set(screen, withCalloutNames(nav, screen, names));
			}
			for (const c of cases) {
				const screen = c.specRef?.screenId;
				const limit = charLimitIn(c.steps.map((s) => s.expected ?? ''));
				if (screen != null && limit !== null && !tcLimits.has(screen)) tcLimits.set(screen, limit);
			}
		}
		await autoMain(profile, registry, named, specFiles, options, tcLimits, tcCases);
		return;
	}
	if (values.link) {
		if (specNavs === null) throw new Error('--link에는 --spec(화면설계서 폴더)이 필요합니다');
		await linkMain(profile, registry, specNavs, options);
		return;
	}
	if (tcFile === undefined) throw new Error('TC 파일이 필요합니다');

	const tcPath = resolve(cwd, tcFile);
	if (values.truth !== undefined && resolve(cwd, values.truth) === tcPath) {
		throw new Error(
			'--truth는 실행할 TC 파일과 다른 파일이어야 합니다 (결과를 TC 파일에 쓰므로, D-040). QA 결과 보고서를 주세요.'
		);
	}
	const grid = await readWorkbook(tcPath);
	const cases = normalize(grid, suggestProfile(grid)).cases;
	// 목록의 예외 항목 콜아웃 ("(3-1) … 카드 예외" + "Title: {City} Flight Deals"): 목록 3의 그 제목 항목 (stepData.ts)
	for (const [screen, extra] of exceptionCallouts(profile, cases)) {
		const def = profile.screens[screen];
		if (def === undefined) continue;
		def.callouts = { ...def.callouts, ...extra };
		console.log(
			`목록 예외 항목 콜아웃 ${screen} ${Object.keys(extra).join(', ')}: TC 제목 문형으로 목록 항목을 고름`
		);
	}
	registry = buildRegistry(profile);
	// 콜아웃 이름: 화면설계서 이름 + TC 단계 이름("(6) Back to Top") + 프로필 이름. TC 문장 속 이름을 콜아웃에 대응시킨다
	const navs = new Map<string, NavScreen>();
	for (const [screen, names] of calloutNameTable(profile, cases))
		navs.set(screen, withCalloutNames(specNavs?.get(screen) ?? null, screen, names));
	for (const [screen, nav] of specNavs ?? []) if (!navs.has(screen)) navs.set(screen, nav);
	// 이동 지도(길 찾기): 화면설계서 키 동작에 TC 단계의 키 동작 문장을 덮어 쓴다 (판정 기준은 TC, D-046).
	// 화면설계서에 이동 지도가 없는 화면(팝업 등)도 TC 문장으로 길을 찾는다
	const tcKeys = tcKeyTable(cases);
	const keyMaps = new Map<string, KeyAction[]>();
	const specKeyMaps = specNavs === null ? null : new Map<string, KeyAction[]>();
	for (const [screen, nav] of navs) {
		let actions = buildKeyMap(nav, options);
		if (specNavs?.has(screen) === true) specKeyMaps?.set(screen, actions);
		for (const [no, texts] of Object.entries(tcKeys.get(screen) ?? {}))
			actions = overrideKeyTexts(actions, nav, no, texts, options).actions;
		keyMaps.set(screen, actions);
	}
	addCalloutNames(registry, navs);
	// 로컬 AI 해석 보조 (--ai-assist): 키 동작 문장의 대상을 코드가 키 방향으로 추정한 곳만 묻고, 같을 때만 확정 (브라우저 열기 전)
	let assist: { model: string; prompt: string; asked: number; confirmed: string[]; kept: string[] } | null = null;
	if (values['ai-assist']) {
		const tasks = targetTasks(keyMaps, navs);
		console.log(`로컬 AI 해석 보조 (${values['ai-model']}): 키 방향으로 추정한 동작 ${tasks.length}개`);
		const picks = await askPicks(localAi(), tasks, pickOptions());
		const applied = applyTargetPicks(keyMaps, picks);
		for (const [screen, actions] of applied.keyMaps) keyMaps.set(screen, actions);
		for (const line of [...applied.confirmed.map((t) => `확정 ${t}`), ...applied.kept]) console.log(`  ${line}`);
		assist = {
			model: values['ai-model'],
			prompt: ASSIST_PROMPT_VERSION,
			asked: tasks.length,
			confirmed: applied.confirmed,
			kept: applied.kept
		};
	}
	const only = values.only === undefined ? null : new Set(values.only.split(',').map((x) => x.trim()));
	const pick = selectSteps(cases, { sheets: parseSheetList(values.sheet), screen: values.screen, only });
	if (pick.unknownSheets.length > 0) console.log(`TC 파일에 없는 시트: ${pick.unknownSheets.join(', ')}`);
	const selected = pick.selected;
	console.log(`TC ${basename(tcPath)}: ${pick.scope} 자동 대상 단계 ${selected.length}개`);

	const stamp = new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19);
	const runId = values.run ?? `tc-${stamp}`;
	if (!isRunId(runId)) throw new Error(`--run은 tc-로 시작하는 폴더 이름이어야 합니다: ${runId}`);
	const out = join(resolve(cwd, values.out), runId);
	await mkdir(out, { recursive: true });
	const frameMs = Number(values['live-frame-ms']);
	if (!Number.isFinite(frameMs) || frameMs < 0) throw new Error('--live-frame-ms는 0 이상의 숫자(ms)입니다');

	// 사용자 UI(apps/web)가 실행 중 상황을 읽는 파일: 키 하나·하는 일이 바뀔 때마다 다시 쓴다 (live.ts)
	const steps: StepRun[] = [];
	const startedAt = new Date().toISOString();
	const planned = selected.map(([c, s]) => ({
		key: `${c.sheet}!${s.row}`,
		screen: c.specRef?.screenId ?? '',
		callout: s.targetRef?.callout ?? null,
		label: s.targetRef?.label ?? c.title ?? ''
	}));
	const url = values.url ?? profile.url;
	const live = new LiveReporter(
		out,
		() => ({
			format: PROGRESS_FORMAT,
			version: 2,
			tc: basename(tcPath),
			tcPath,
			url,
			target: values.device ? 'device' : 'browser',
			startedAt,
			planned,
			steps
		}),
		{ ...DEFAULT_LIVE_OPTIONS, frameMs }
	);
	live.stage('preparing', values.device ? 'TV 연결 중' : '브라우저 여는 중');
	await live.flush();
	onTrail(() => live.touch());

	let completed = false;
	try {
		const { windowScale, pauseMs } = await viewOptions(values.headed, values.scale, values.slow);
		const host = await openHost(url, values.headed, windowScale);
		if (values.device) console.log(`실행 환경: ${host.label}`);
		const ctx: Ctx = {
			host,
			profile,
			registry,
			timing: { ...DEFAULT_TIMING, ...profile.timing },
			pauseMs,
			url,
			keyMaps,
			specKeyMaps,
			navs,
			options,
			live,
			tcTexts: tcScreenTexts(cases),
			tcEntryFocus: tcEntryFocus(cases, (e) =>
				splitClauses(e)
					.filter((cl) => cl.checks.some((k) => k.kind === 'focus'))
					.map((cl) => ({ text: cl.text, section: cl.section ?? null }))
			)
		};
		const runner = new Runner(ctx);
		try {
			for (const [c, s] of selected) {
				const key = `${c.sheet}!${s.row}`;
				const label = `${key} ${c.specRef?.screenId ?? ''} ${s.targetRef === null ? `(${s.action ?? ''})` : `${calloutMark(s.targetRef.callout)} ${s.targetRef.label}`}`;
				console.log(`  ${label}`);
				const trail: Trail[] = [];
				live.begin(key, trail);
				const run = await runStep(runner, c, s, out, trail);
				steps.push(run);
				live.end();
				console.log(
					`    = ${STATUS_LABEL[run.status]} — ${run.explanation.split('\n')[0] ?? ''} (${(run.ms / 1000).toFixed(1)}초)`
				);
			}
		} finally {
			live.stage('writing', '앱 닫는 중');
			await runner.close();
			await host.close();
		}
		console.log(
			`앱을 연 횟수: ${runner.opens} (남은 상태 때문에 ${runner.cleanRelaunches}) · 처음 화면으로 키로 되돌린 횟수: ${runner.resets}` +
				(runner.dynamic.size > 0
					? ` · 콘텐츠가 바뀌어 상태 비교를 뺀 화면: ${[...runner.dynamic].join(', ')}`
					: '')
		);

		// 코드·AI 교차 판정 (브라우저를 닫은 뒤 — 로컬 모델과 메모리를 나눠 쓰지 않게)
		let cross: CrossRunSummary | null = null;
		if (values['ai-check']) {
			const onDisagree = values['ai-on-disagree'];
			if (onDisagree !== 'mark' && onDisagree !== 'review')
				throw new Error('--ai-on-disagree는 mark(표시만) 또는 review(불일치면 확인 필요)입니다');
			const budgetMin = Number(values['ai-budget-min']);
			if (!Number.isFinite(budgetMin) || budgetMin <= 0) throw new Error('--ai-budget-min은 0보다 큰 분입니다');
			const client = localAi();
			live.phase('로컬 AI 교차 확인 준비 중');
			const r = await crossCheckSteps(
				steps,
				out,
				client,
				{ ...DEFAULT_CROSS_RUN, model: values['ai-model'], budgetMs: budgetMin * 60_000, onDisagree },
				(done, total) => live.phase(`로컬 AI 교차 확인 중 (${done}/${total})`)
			);
			steps.splice(0, steps.length, ...r.steps);
			cross = r.summary;
			console.log(crossRunText(cross));
		}

		live.phase('TC 파일에 결과 쓰는 중');
		console.log(
			`\nTC 파일에 결과 쓰기 (${basename(tcPath)}):\n${await writeResults(tcPath, steps, values.overwrite)}`
		);
		const truth = values.truth === undefined ? null : await readTruth(resolve(cwd, values.truth));
		const sc = truth === null ? null : score(steps, truth);
		if (sc !== null) console.log(scoreText(sc).join('\n'));
		const muts = values.mutations === undefined ? null : await readMutations(resolve(cwd, values.mutations));
		const det = muts === null ? null : detection(steps, muts);
		if (det !== null) console.log(detectionText(det).join('\n'));
		console.log(layerText(steps).join('\n'));
		const cmp = crossCompareText(steps, truth, muts, DEFAULT_CROSS_RUN.minConfidence);
		if (cmp.length > 0) console.log(cmp.join('\n'));
		live.phase('리포트 쓰는 중');
		await writeFile(
			join(out, 'report.md'),
			report(profile, url, basename(tcPath), steps, sc, det) +
				(cmp.length > 0 ? `\n${cmp.join('\n')}` : '') +
				(cross === null ? '' : crossReportText(cross, steps)) +
				(assist === null
					? ''
					: [
							'',
							`## 로컬 AI 해석 보조 (${assist.model}, ${assist.prompt})`,
							'',
							`- 키 방향으로 추정한 동작 ${assist.asked}개 물음 — 같게 봐 확정 ${assist.confirmed.length}, 추정 그대로 ${assist.kept.length}`,
							...assist.confirmed.map((t) => `- 확정 ${t}`),
							...assist.kept.map((t) => `- ${t}`),
							''
						].join('\n'))
		);
		// 결과·이력 DB(@auto-qa/db)가 이 파일을 읽어 저장한다: 대상·시각·단계별 막힌 곳 층·사람 판정 비교도 함께
		const saved = {
			format: RESULT_FORMAT,
			version: 1,
			tc: basename(tcPath),
			tcPath,
			url,
			target: values.device ? 'device' : 'browser',
			startedAt,
			finishedAt: new Date().toISOString(),
			steps: steps.map((s) => ({ ...s, layer: layerOf(s) })),
			cross,
			assist,
			score:
				sc === null || values.truth === undefined
					? null
					: {
							file: basename(values.truth),
							labelled: sc.labelled,
							decided: sc.decided,
							agree: sc.agree,
							falsePass: sc.falsePass,
							falseFail: sc.falseFail
						}
		};
		await writeFile(join(out, 'result.json'), `${JSON.stringify(saved, null, '\t')}\n`);
		const count = (st: StepStatus): number => steps.filter((x) => x.status === st).length;
		console.log(
			`단계 ${steps.length}개 — Pass ${count('pass')} · Fail ${count('fail')} · 확인 필요 ${count('needs-review')} · 미실행 ${count('not-run')}`
		);
		console.log(`→ ${join(out, 'report.md')}\n→ ${tcPath}`);
		completed = true;
	} finally {
		onTrail(null);
		await live.finish(completed);
	}
}

main().catch((e: unknown) => {
	console.error(e instanceof Error ? e.message : e);
	process.exitCode = 1;
});
