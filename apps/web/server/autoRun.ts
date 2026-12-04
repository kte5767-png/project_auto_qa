/**
 * 웹 "자동 프로필 만들기 → 확인 → 검수" (UI 1차, D-041): 앱 주소·TC·화면설계서만으로 tc.ts --auto를 띄울 인자를 만들고,
 * 그 실행이 남긴 auto-report.json·auto-profile.local.json을 사람이 확인할 표로 바꾼다 (순수 함수).
 * 파일·프로세스는 api.ts가 다룬다.
 */
import type { SheetChoice } from './sheets';

/** 웹에서 받은 자동 프로필 만들기 요청 */
export interface AutoRequest {
	tc: string;
	spec: string;
	/** 검수할 웹 TV 앱 주소 (http/https) */
	url: string;
	/** 검수할 시트 (TC 파일에서 읽은 이름). 이 시트들이 가리키는 화면설계서 장만 만든다 */
	sheets: string[];
	/** 씨앗 프로필 (선택, 고급). 비우면 씨앗 없이 — 앱 주소·테스트 데이터만 쓴다 */
	seed?: string;
	/** 테스트 데이터 "이름=값" 줄 (선택). 앱 데이터를 알아야 하는 시험 입력, 예: query=inche */
	testData?: string;
	headed?: boolean;
	/** 로컬 AI로 애매한 콜아웃 연결 보조 (tc.ts --ai-assist) */
	aiAssist?: boolean;
	aiModel?: string;
}

/** 자동 프로필 결과 폴더 이름 (시각, tc.ts --run으로 넘긴다) */
export function autoIdAt(date: Date): string {
	return `auto-${date.toISOString().replace(/[:.]/g, '-').slice(0, 19)}`;
}

export const isAutoId = (id: string): boolean => /^auto-[\w-]+$/.test(id);

/** 고른 시트들이 가리키는 화면설계서 장 (숫자 순, 겹치면 하나) */
export function chaptersOf(list: readonly SheetChoice[], chosen: readonly string[]): string[] {
	const out = new Set<string>();
	for (const s of list) if (chosen.includes(s.sheet)) for (const c of s.chapters) out.add(c);
	return [...out].sort((a, b) => (Number(a) || 0) - (Number(b) || 0) || a.localeCompare(b));
}

/** 테스트 데이터 칸(한 줄에 이름=값) → ['--data', '이름=값', …]. 이름 글자를 검사한다 (명령줄에 그대로 넘기므로) */
export function testDataArgs(text: string | undefined): string[] {
	const out: string[] = [];
	for (const raw of (text ?? '').split(/\r?\n/)) {
		const line = raw.trim();
		if (line === '' || line.startsWith('#')) continue;
		const at = line.indexOf('=');
		const name = at < 0 ? '' : line.slice(0, at).trim();
		const value = line.slice(at + 1).trim();
		if (!/^[\w@.#-]+$/.test(name)) throw new Error(`테스트 데이터는 한 줄에 이름=값입니다: ${line}`);
		// Windows 셸(cmd)이 따로 읽는 글자는 아직 받지 않는다
		if (/["%!^]/.test(value)) throw new Error(`테스트 데이터 값에 쓸 수 없는 글자가 있습니다: ${line}`);
		out.push('--data', `${name}=${value}`);
	}
	return out;
}

/**
 * tc.ts --auto 인자 (tc 파일·화면설계서·씨앗은 이미 절대 경로). 씨앗이 없으면 --profile 없이 --url로 (씨앗 없이)
 */
export function autoArgs(
	req: AutoRequest,
	paths: { tc: string; spec: string; seed: string | null },
	chapters: readonly string[],
	runId: string
): string[] {
	const url = req.url.trim();
	if (!/^https?:\/\/\S+$/.test(url)) throw new Error('앱 주소(http:// 또는 https://)를 넣어 주세요');
	if (chapters.length === 0) throw new Error('고른 시트에 화면설계서 번호가 있는 단계가 없습니다');
	if (!isAutoId(runId)) throw new Error(`결과 폴더 이름이 올바르지 않습니다: ${runId}`);
	const cli = [
		paths.tc,
		'--auto',
		'--screen',
		chapters.join(','),
		'--spec',
		paths.spec,
		'--url',
		url,
		'--run',
		runId
	];
	if (paths.seed !== null) cli.push('--profile', paths.seed);
	cli.push(...testDataArgs(req.testData));
	if (req.headed === true) cli.push('--headed');
	if (req.aiAssist === true) {
		cli.push('--ai-assist');
		const model = (req.aiModel ?? '').trim();
		if (model !== '') {
			if (!/^[\w.:/-]+$/.test(model)) throw new Error(`로컬 모델 이름이 올바르지 않습니다: ${model}`);
			cli.push('--ai-model', model);
		}
	}
	return cli;
}

// ── 확인 표 ─────────────────────────────────────────────

/** 진입 경로 한 단계 (tc.ts EntryStep과 같은 모양, 웹은 spikes를 가져오지 않는다) */
type Step = Record<string, unknown>;

interface ReportDone {
	item: { screen: string; from: string | null; entry: Step[]; source?: string };
	source: string;
	note: string;
}

interface ReportRow {
	screen: string;
	no: string;
	name: string | null;
	auto: { selector: string | null; unique?: boolean; stable?: boolean; verified?: boolean | null } | null;
	ambiguous?: boolean;
	reason?: string;
}

export interface AutoReport {
	format?: string;
	url?: string;
	noSeed?: boolean;
	counts?: { auto: number; seed: number };
	done?: ReportDone[];
	errors?: string[];
	invalid?: string[];
	rows?: ReportRow[];
}

interface ProfileScreen {
	detect?: string;
	from?: string;
	entry?: Step[];
	callouts?: Record<string, { selector?: string; name?: string }>;
}

export interface AutoProfileFile {
	url?: string;
	testData?: Record<string, string>;
	aliases?: Record<string, string[]>;
	screens?: Record<string, ProfileScreen>;
}

export interface ReviewCallout {
	no: string;
	name: string | null;
	/** 고른 앱 요소 선택자 (못 고르면 null) */
	selector: string | null;
	/** 다시 읽은 화면에서도 같은 요소였는가 (null = 확인 안 함) */
	verified: boolean | null;
	ambiguous: boolean;
	reason: string;
}

export interface ReviewScreen {
	screen: string;
	/** 앞 화면 (없으면 앱 첫 화면에서) */
	from: string | null;
	/** 진입 방법: 이동 지도 / 메뉴 / 탭 / 섹션 / 씨앗 */
	source: string;
	note: string;
	/** 진입 경로를 사람이 읽을 글로 (예: "▼ (#3까지)", "#2로 이동", "글자 입력 @data:query + 확인") */
	path: string[];
	/** 이 화면을 알아보는 선택자 (못 정하면 null) */
	detect: string | null;
	callouts: ReviewCallout[];
	linked: number;
}

export interface AutoReview {
	id: string;
	url: string;
	noSeed: boolean;
	/** 만든 프로필 경로 (저장소 루트 기준, 검수 시작에 쓴다) */
	profile: string;
	screens: ReviewScreen[];
	/** 못 들어간 화면·정하지 못한 표시 (이유) */
	problems: string[];
	/** 프로필 형식 오류 (있으면 검수를 시작하지 않는다) */
	invalid: string[];
	/** 화면설계서 문장에서 배운 다른 이름 */
	aliases: { callout: string; names: string[] }[];
	testData: Record<string, string>;
	totals: { screens: number; callouts: number; linked: number; problems: number };
}

const KEY: Record<string, string> = {
	UP: '▲',
	DOWN: '▼',
	LEFT: '◀',
	RIGHT: '▶',
	OK: 'OK',
	BACK: 'BACK',
	HOME: 'HOME'
};

/** 진입 경로 한 단계 → 글 */
export function stepText(step: Step): string {
	if (typeof step['press'] === 'string') {
		const key = KEY[step['press']] ?? step['press'];
		const until = typeof step['until'] === 'string' ? ` (${step['until']}까지)` : '';
		return `${key}${until}`;
	}
	if (typeof step['focus'] === 'string') return `${step['focus']}로 이동`;
	if (typeof step['type'] === 'string') return `글자 입력 ${step['type']}${step['submit'] === true ? ' + 확인' : ''}`;
	if (typeof step['waitFor'] === 'string') return `${step['waitFor']} 기다림`;
	if (step['waitFocus'] === true) return '포커스 기다림';
	return JSON.stringify(step);
}

const SOURCE: Record<string, string> = {
	auto: '이동 지도',
	menu: '메뉴',
	tab: '탭',
	section: '섹션',
	seed: '씨앗'
};

/** 화면 표시를 정하지 못한 자리 (tc.ts autoProfile PENDING_DETECT) */
const PENDING = ':not(*)';

/** auto-report.json + auto-profile.local.json → 사람이 확인할 표 */
export function autoReview(id: string, profilePath: string, report: AutoReport, profile: AutoProfileFile): AutoReview {
	const screens = profile.screens ?? {};
	const rowsBy = new Map<string, ReportRow[]>();
	for (const r of report.rows ?? []) rowsBy.set(r.screen, [...(rowsBy.get(r.screen) ?? []), r]);
	const order = (report.done ?? []).map((d) => d.item.screen).filter((s, i, a) => a.indexOf(s) === i);
	for (const s of Object.keys(screens)) if (!order.includes(s)) order.push(s);
	const doneBy = new Map((report.done ?? []).map((d) => [d.item.screen, d]));
	const list: ReviewScreen[] = order.map((screen) => {
		const def = screens[screen];
		const done = doneBy.get(screen);
		const rows = rowsBy.get(screen) ?? [];
		const saved = def?.callouts ?? {};
		const nos = [...new Set([...rows.map((r) => r.no), ...Object.keys(saved)])].sort((a, b) =>
			a.localeCompare(b, undefined, { numeric: true })
		);
		const callouts: ReviewCallout[] = nos.map((no) => {
			const r = rows.find((x) => x.no === no);
			const kept = saved[no]?.selector ?? null;
			return {
				no,
				name: r?.name ?? saved[no]?.name ?? null,
				// 프로필에 남은 것이 기준 (같은 요소를 가리킨 다른 콜아웃은 빠져 있다)
				selector: kept,
				verified: kept === null ? null : (r?.auto?.verified ?? null),
				ambiguous: r?.ambiguous === true,
				reason: kept === null ? (r?.reason ?? '고르지 못함') : ''
			};
		});
		const detect = def?.detect ?? null;
		return {
			screen,
			from: def?.from ?? done?.item.from ?? null,
			source: SOURCE[done?.source ?? ''] ?? done?.source ?? '-',
			note: done?.note ?? '',
			path: (def?.entry ?? done?.item.entry ?? []).map(stepText),
			detect: detect === null || detect === '' || detect === PENDING ? null : detect,
			callouts,
			linked: callouts.filter((c) => c.selector !== null).length
		};
	});
	const problems = [...(report.errors ?? [])];
	const aliases = Object.entries(profile.aliases ?? {}).map(([callout, names]) => ({ callout, names }));
	return {
		id,
		url: profile.url ?? report.url ?? '',
		noSeed: report.noSeed === true,
		profile: profilePath,
		screens: list,
		problems,
		invalid: report.invalid ?? [],
		aliases,
		testData: profile.testData ?? {},
		totals: {
			screens: list.length,
			callouts: list.reduce((n, s) => n + s.callouts.length, 0),
			linked: list.reduce((n, s) => n + s.linked, 0),
			problems: problems.length
		}
	};
}
