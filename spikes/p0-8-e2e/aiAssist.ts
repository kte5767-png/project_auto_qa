/**
 * 로컬 AI로 TC 해석·요소 연결 보조 (D-045, 결정 초안 D-055). 코드가 정하지 못한 곳만 묻고, 코드가 허락한 범위에서만 쓴다.
 *
 * ① 키 동작 문장 해석 (TC·화면설계서 "[▼] … 이동"): 이름으로 대상 콜아웃을 정하지 못해 코드가 키 방향으로 추정한 동작만 묻는다.
 *    AI가 고른 콜아웃이 코드 추정과 같을 때만 확정(추정 표시를 뗌). 다르면 그대로 두고 AI 의견만 남긴다 (일치 시에만 확정).
 * ② 콜아웃 ↔ 앱 요소 연결: 코드 점수 1·2위가 비슷해 "애매함"인 콜아웃만, 코드가 만든 근접 후보 중에서 고르게 한다.
 *    고른 후보가 하나·안정적인 선택자로 정해질 때만 쓰고, 진입 경로가 쓰는 콜아웃은 바꾸지 않는다(이미 코드가 들어가 확인함).
 * 묻는 것은 이 PC의 Ollama뿐이고, 브라우저를 닫은 뒤(①은 열기 전)에 묻는다 (PC 메모리).
 */
import type { AiPick, PickTask } from '@auto-qa/llm';
import { chooseSelector, DEFAULT_APP_LINK_OPTIONS } from '@auto-qa/planner';
import type { AppCalloutLink, AppLinkCandidate, KeyAction, NavCallout, NavScreen } from '@auto-qa/planner';
import type { DomSnapshot } from '@auto-qa/focus';
import { calloutMark } from './profile';

const KEY_LABEL: Record<string, string> = { up: '▲', down: '▼', left: '◀', right: '▶', ok: 'OK', back: 'Back' };

const calloutText = (c: NavCallout): string =>
	`${calloutMark(c.no)} ${c.names.join(' / ') || '(이름 없음)'}${c.texts.length > 0 ? ` — 목업 글자 "${c.texts.slice(0, 3).join(' / ')}"` : ''}`;

const aiNote = (p: AiPick): string =>
	`신뢰도 ${p.confidence === null ? '-' : p.confidence.toFixed(2)}${p.reason === '' ? '' : ` — ${p.reason}`}`;

// ── ① 키 동작 문장 해석 ──────────────────────────────

export const targetKey = (screen: string, a: Pick<KeyAction, 'from' | 'key'>): string => `${screen}#${a.from} ${a.key}`;

/** 코드가 이름으로 대상을 정하지 못하고 키 방향으로 추정한 동작마다 질문 하나 */
export function targetTasks(
	keyMaps: ReadonlyMap<string, readonly KeyAction[]>,
	navs: ReadonlyMap<string, NavScreen>
): PickTask[] {
	const tasks: PickTask[] = [];
	for (const [screen, actions] of keyMaps) {
		const nav = navs.get(screen);
		if (nav === undefined) continue;
		for (const a of actions) {
			if (a.estimate === null || (a.effect.kind !== 'element' && a.effect.kind !== 'unknown')) continue;
			const options = nav.callouts
				.filter((c) => c.no !== a.from)
				.map((c) => ({ id: c.no, text: calloutText(c) }));
			if (options.length === 0) continue;
			const from = nav.callouts.find((c) => c.no === a.from);
			tasks.push({
				key: targetKey(screen, a),
				question: `TV 앱 화면 "${nav.title ?? screen}"에서 ${from === undefined ? `${a.from}번` : calloutText(from)}에 포커스가 있을 때 [${KEY_LABEL[a.key] ?? a.key}] 키를 누르면 포커스가 가는 곳을 적은 문장입니다. 문장이 가리키는 콜아웃을 보기에서 고르세요.`,
				context: [`문장: ${a.text}`],
				options
			});
		}
	}
	return tasks;
}

export interface TargetApplied {
	keyMaps: Map<string, KeyAction[]>;
	/** 코드 추정과 AI가 같아 확정한 동작 */
	confirmed: string[];
	/** 다르거나 AI가 고르지 못해 추정 그대로 둔 동작 (AI 의견) */
	kept: string[];
}

/** AI 답을 이동 지도에 적용 (순수 함수): 코드 추정과 같을 때만 확정 */
export function applyTargetPicks(
	keyMaps: ReadonlyMap<string, readonly KeyAction[]>,
	picks: readonly AiPick[]
): TargetApplied {
	const byKey = new Map(picks.map((p) => [p.key, p]));
	const out = new Map<string, KeyAction[]>();
	const confirmed: string[] = [];
	const kept: string[] = [];
	for (const [screen, actions] of keyMaps) {
		out.set(
			screen,
			actions.map((a) => {
				const p = byKey.get(targetKey(screen, a));
				if (p === undefined || a.estimate === null) return a;
				const e = a.effect;
				if (p.choice !== a.estimate.to || (e.kind !== 'element' && e.kind !== 'unknown')) {
					kept.push(
						`${targetKey(screen, a)}: 코드 추정 ${a.estimate.to}번, 로컬 AI ${p.choice === null ? (p.error ?? '고르지 못함') : `${p.choice}번`} → 추정 그대로 (${aiNote(p)})`
					);
					return a;
				}
				confirmed.push(`${targetKey(screen, a)} → ${p.choice}번 (${aiNote(p)})`);
				return {
					...a,
					effect: {
						kind: 'move' as const,
						to: p.choice,
						position: 'first' as const,
						item: null,
						memory: e.kind === 'element' && e.memory
					},
					estimate: null,
					reason: `${a.reason} · 키 방향 추정 ${p.choice}번을 로컬 AI도 같게 봄 (${aiNote(p)})`
				};
			})
		);
	}
	return { keyMaps: out, confirmed, kept };
}

// ── ② 콜아웃 ↔ 앱 요소 연결 ──────────────────────────

/** 진입 경로가 쓰는 콜아웃 ("#2"는 그 화면, "4.2#5"는 다른 화면) → "화면#번호" */
export function entryRefs(screens: Readonly<Record<string, { entry?: readonly unknown[] }>>): Set<string> {
	const refs = new Set<string>();
	for (const [screen, def] of Object.entries(screens)) {
		const text = JSON.stringify(def.entry ?? []);
		for (const m of text.matchAll(/"([\d.]*)#([\w-]+)"/g)) refs.add(`${m[1] === '' ? screen : m[1]}#${m[2]}`);
	}
	return refs;
}

/** 코드 1위와 점수 차가 애매함 기준 안인 후보들 (1위 포함) */
export function nearCandidates(
	link: AppCalloutLink,
	margin = DEFAULT_APP_LINK_OPTIONS.ambiguityMargin
): AppLinkCandidate[] {
	const best = link.best;
	if (best === null) return [];
	return [best, ...link.alternatives.filter((a) => best.score - a.score < margin)];
}

const r0 = (n: number): number => Math.round(n);

function candidateText(snap: DomSnapshot, c: AppLinkCandidate): string {
	const node = snap.nodes[c.node];
	const label = node?.label === null || node?.label === undefined ? '' : ` · 설명 "${node.label}"`;
	const texts = c.texts.length === 0 ? '글자 없음' : `글자 "${c.texts.slice(0, 4).join(' / ')}"`;
	const many = c.nodes.length > 1 ? ` · 나란히 ${c.nodes.length}개` : '';
	return `${texts}${label}${many} · 위치 (${r0(c.rect.x)}, ${r0(c.rect.y)}) 크기 ${r0(c.rect.width)}×${r0(c.rect.height)}${c.refined === undefined ? '' : ` · ${c.refined}`}`;
}

export interface LinkJob {
	screen: string;
	no: string;
	task: PickTask;
	candidates: AppLinkCandidate[];
}

/** 애매한 콜아웃 하나 → 질문 (후보 2개 이상일 때만) */
export function linkJob(screen: string, nav: NavScreen, link: AppCalloutLink, snap: DomSnapshot): LinkJob | null {
	if (!link.ambiguous) return null;
	const candidates = nearCandidates(link);
	if (candidates.length < 2) return null;
	const callout = nav.callouts.find((c) => c.no === link.no);
	const rect = callout?.rect ?? null;
	const keys = Object.entries(callout?.keys ?? {}).map(([k, t]) => `[${KEY_LABEL[k] ?? k}] ${t}`);
	return {
		screen,
		no: link.no,
		candidates,
		task: {
			key: `${screen}#${link.no}`,
			question: `TV 앱 화면 "${nav.title ?? screen}"의 화면설계서 콜아웃 ${callout === undefined ? link.no : calloutText(callout)}가 가리키는 앱 요소를 보기에서 고르세요. 위치·크기는 1920×1080 화면 기준 픽셀입니다.`,
			context: [
				...(rect === null
					? []
					: [
							`화면설계서에서 콜아웃 위치 (${r0(rect.x)}, ${r0(rect.y)}) 크기 ${r0(rect.width)}×${r0(rect.height)}`
						]),
				...(keys.length === 0 ? [] : [`키 동작: ${keys.join(' · ')}`])
			],
			options: candidates.map((c, i) => ({ id: `c${i + 1}`, text: candidateText(snap, c) }))
		}
	};
}

export interface LinkApplied {
	link: AppCalloutLink;
	/** 코드가 고른 것과 다른 후보로 바꿨는가 */
	changed: boolean;
	note: string;
}

/** AI 답을 연결에 적용 (순수 함수). 코드 근접 후보 안에서, 하나·안정적인 선택자가 나올 때만 바꾼다 */
export function applyLinkPick(job: LinkJob, link: AppCalloutLink, pick: AiPick, snap: DomSnapshot): LinkApplied {
	const mark = `${job.screen} ${calloutMark(job.no)}`;
	if (pick.choice === null)
		return {
			link,
			changed: false,
			note: `${mark}: 로컬 AI가 고르지 못함 (${pick.error ?? aiNote(pick)}) → 코드 1위 그대로`
		};
	const chosen = job.candidates[Number(pick.choice.slice(1)) - 1];
	if (chosen === undefined) return { link, changed: false, note: `${mark}: 보기에 없는 답 → 코드 1위 그대로` };
	if (chosen === link.best)
		return {
			link: { ...link, reason: `${link.reason}, 로컬 AI도 같은 후보 (${aiNote(pick)})` },
			changed: false,
			note: `${mark}: 로컬 AI도 코드 1위와 같은 후보 (${aiNote(pick)})`
		};
	const selector = chooseSelector(snap, [chosen]);
	if (selector === null || !selector.unique || !selector.stable)
		return {
			link,
			changed: false,
			note: `${mark}: 로컬 AI가 고른 후보(${pick.choice})는 하나·안정적인 선택자로 정해지지 않아 코드 1위 그대로`
		};
	return {
		link: {
			...link,
			best: chosen,
			sameBox: [chosen],
			selector,
			alternatives: [
				...(link.best === null ? [] : [link.best]),
				...link.alternatives.filter((a) => a !== chosen)
			],
			reason: `${link.reason}, 코드 근접 후보 중 로컬 AI가 고름 (${aiNote(pick)})`
		},
		changed: true,
		note: `${mark}: 로컬 AI가 근접 후보 ${pick.choice}로 → ${selector.selector} (${aiNote(pick)})`
	};
}
