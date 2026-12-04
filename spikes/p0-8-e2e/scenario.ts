import { isRemoteKey } from '@auto-qa/core';
import type { RemoteKey } from '@auto-qa/core';
import { textValueError } from '@auto-qa/planner';

/**
 * 간단 E2E 시나리오 (사람이 쓴 실행 계획의 축소판, 설계 7.11).
 * 콜아웃 ↔ 앱 요소 대응은 사람이 지정한다. 실제 앱용 파일은 `*.local.json`으로 두고 커밋하지 않는다.
 */
export const SCENARIO_FORMAT = 'auto-qa/e2e-scenario';

export interface ElementDef {
	/** CSS 선택자 (TV 엔진에서도 되는 문법: `:has()` 금지) */
	selector: string;
	/** 이 글자를 포함하는 것만 */
	textIncludes?: string;
	/** 목록 항목 선택자 (요소 안에서) */
	items?: string;
	/** 화면설계서 콜아웃 "화면번호#콜아웃번호" (예: "4.2#1") */
	callout?: string;
	/** 화면설계서 문장에서 부르는 이름 (콜아웃이 아닌 요소·화면 밖 대상, 예: "GNB") */
	names?: string[];
	/** 포커스가 이 요소에 있을 때 화면 안으로 돌아오는 키 (예: GNB → RIGHT). 없으면 그 화면이 안 보일 때 BACK */
	exit?: RemoteKey;
}

export type EntryStep =
	| { press: RemoteKey; until?: string; max?: number; else?: RemoteKey }
	| { waitFor: string; timeoutMs?: number }
	| { waitFocus: true; timeoutMs?: number }
	/**
	 * 요소(콜아웃)로 포커스를 옮긴다: 이동 지도의 길 → 없으면 목표 쪽 방향 탐색 (D-043 ④ 자동 진입 경로).
	 * TC 실행에서만 쓸 수 있다 (화면설계서 이동 지도가 필요)
	 */
	| { focus: string }
	/**
	 * 글자 입력 (D-043 ①): 포커스된 입력란에 넣는다. 값은 글자 그대로, `@no-result`, `@over-limit:N`, `@data:이름`
	 * (`@auto-qa/planner` resolveTextValue). replace 기본 true(기존 글자를 지움), submit 기본 false(확인 안 보냄).
	 * seed는 무작위 글자의 seed (프로필은 화면 번호를 넣는다)
	 */
	| { type: string; replace?: boolean; submit?: boolean; seed?: string };

export type CheckDef =
	/** 포커스: 요소 이름, 또는 "@spec"(화면설계서 이동 지도로 계산). item = 몇 번째 항목(0부터) */
	| { focus: string; item?: number; clause?: string }
	/** 바뀔 수 있는 글자: 그 자리에 글자가 있는지만 (D-036 ②) */
	| { present: string; clause?: string }
	/** 항목 개수 상한 */
	| { count: string; max: number; clause?: string }
	/** 정해진 문구: 글자 그대로 (UX 문장에 적힌 문구이거나 사람이 "정확히 비교"로 지정한 것) */
	| { text: string; equals: string; clause?: string }
	/** 화면으로 확인하지 않는 조건 (D-037: Pass를 막지 않고 설명에 적는다) */
	| { unchecked: string };

export interface StepDef {
	id: string;
	title: string;
	keys: RemoteKey[];
	/** TC 기대 결과 원문 (참고용) */
	expected?: string;
	checks: CheckDef[];
}

export interface Timing {
	/** 앱 준비·요소 기다리기 최대 시간 (ms) */
	readyTimeoutMs: number;
	/** 조건 확인 간격 (ms) */
	pollMs: number;
	/** 화면 밖으로 나간 포커스를 되돌릴 때 누를 키 수 상한 (BACK·exit 키) */
	maxReturnKeys: number;
	/** 이동 지도에 길이 없을 때 방향으로 찾아갈 키 수 상한 (목표 지향 탐색) */
	maxSearchKeys: number;
	/** 목표가 안 보일 때(스크롤해야 나타남) 화면설계서 위치 방향으로 누를 키 수 상한 */
	maxRevealKeys: number;
	/**
	 * 그 방향으로 눌러도 포커스가 이만큼 연달아 안 움직이면 멈춘다. 목록이 스크롤되는 동안 누른 키는 포커스가 바로 안 움직이기도 해서
	 * (가상 목록이 다시 그리는 중) 한 번으로 멈추면 목록 끝까지 못 간다
	 */
	revealStallKeys: number;
	/** 메뉴 화면 아래 섹션 화면을 찾을 때 ▼를 누를 상한 (목록 끝에서 포커스가 revealStallKeys번 안 움직이면 먼저 멈춤) */
	maxSectionKeys: number;
	/** 섹션 캡처: 배치 서명이 두 번 연달아 같을 때까지 찍을 상한 (사진이 늦게 뜨는 동안은 다르다) */
	maxSectionShots: number;
	/**
	 * 확인 없이 글자만 넣은 뒤 앱이 반응(실시간 추천 목록 등)하기를 기다리는 최대 시간 (ms). 포커스 요소가 바뀌면 바로 끝난다
	 * (고정 대기 아님). 반응이 없는 입력란이면 이만큼 기다린 뒤 넘어간다
	 */
	typingResponseMs: number;
	/** 확인(Enter)을 보내기 전, 넣은 글자에 앱이 반응하기를 기다리는 최대 시간 (ms). 반응하면 바로 보낸다 */
	submitAfterTypingMs: number;
	/** 처음 화면으로 되돌릴 때 누를 키 수 상한 (넘으면 앱을 다시 연다, D-039) */
	maxResetKeys: number;
	/**
	 * 처음 보이지 않는 목표 콜아웃에 못 가면 판정 전에 홈부터 다시 들어가 찾아갈 횟수. 늦게 그려지는 영역 때문에
	 * "보이지 않음" Fail이 남고 뒤 키 확인만 닿는 어긋남을 막는다 (0 = 다시 시도 안 함)
	 */
	reachRetries: number;
	/**
	 * 켜고 끈 상태에 따른 결과(최근 검색어 영역 등)를 볼 때, 대상이 늦게 그려지거나 늦게 사라지는 것을 기다리는 최대 시간 (ms).
	 * 보여야 하면 나타나는 즉시, 없어야 하면 이 시간 동안 나타나지 않는지 본다 (고정 대기 아님)
	 */
	consequenceWaitMs: number;
	/** 포커스 없는 층(종료 토스트 등)이 사라지기를 기다리는 최대 시간 (ms) */
	toastWaitMs: number;
	/** 선택(OK) 뒤 화면·포커스가 바뀌기를 기다리는 최대 시간 (ms). 바뀌면 바로 끝난다 (고정 대기 아님) */
	transitionWaitMs: number;
	/** Marquee: TC에 "N초 뒤"가 없을 때 포커스 뒤 기다리는 시간 (ms) */
	motionWaitMs: number;
	/** Marquee: 기다릴 시간에 더하는 여유 (ms, 시작이 조금 늦어도 놓치지 않게) */
	motionMarginMs: number;
	/** Marquee: 위치를 두 번 재는 간격 (ms) */
	motionGapMs: number;
	/** Marquee: 넘치는 글자가 있는 항목을 찾아 목록 안에서 옆으로 가 볼 항목 수 상한 */
	/** Marquee 시작 시각을 찾을 때 재는 간격 (ms) */
	motionPollMs: number;
	/**
	 * Marquee 시작 시각 허용 오차 (ms): TC "N초 뒤"보다 이만큼 넘게 일찍 움직이면 확인 필요. 프로젝트마다 정하는 판정 기준이다
	 * (사람 눈으로 본 QA와 맞출지는 사용자가 정함)
	 */
	motionStartToleranceMs: number;
	motionMaxItems: number;
}

export const DEFAULT_TIMING: Timing = {
	readyTimeoutMs: 20000,
	pollMs: 200,
	maxReturnKeys: 3,
	maxSearchKeys: 10,
	maxRevealKeys: 30,
	revealStallKeys: 2,
	maxSectionKeys: 30,
	maxSectionShots: 6,
	typingResponseMs: 5000,
	submitAfterTypingMs: 2000,
	maxResetKeys: 12,
	reachRetries: 1,
	consequenceWaitMs: 5000,
	toastWaitMs: 4000,
	transitionWaitMs: 8000,
	motionWaitMs: 2000,
	motionMarginMs: 800,
	motionGapMs: 700,
	motionPollMs: 100,
	motionStartToleranceMs: 500,
	motionMaxItems: 8
};

export interface Scenario {
	format: typeof SCENARIO_FORMAT;
	version: 1;
	name: string;
	url: string;
	/** CSS 클래스 방식 가상 포커스면 그 선택자. 없으면 document.activeElement */
	focusSelector?: string | null;
	/** 화면설계서 이름 ↔ 문장 속 이름 (예: { "Recommended Keywords": ["추천 검색어"] }) */
	aliases?: Record<string, string[]>;
	elements: Record<string, ElementDef>;
	entry: EntryStep[];
	steps: StepDef[];
	/** 글자 입력 `@data:이름`의 값 (앱 데이터를 알아야 하는 값) */
	testData?: Record<string, string>;
	timing?: Partial<Timing>;
}

const CALLOUT_REF = /^([^#\s]+)#(\S+)$/;

export function parseCalloutRef(ref: string): { screen: string; no: string } | null {
	const m = CALLOUT_REF.exec(ref);
	return m === null ? null : { screen: m[1] ?? '', no: m[2] ?? '' };
}

/** 형식 오류 목록. 빈 배열이면 정상 */
export function validateScenario(data: unknown): string[] {
	const errors: string[] = [];
	if (typeof data !== 'object' || data === null) return ['최상위 값이 객체가 아님'];
	const s = data as Partial<Scenario>;
	if (s.format !== SCENARIO_FORMAT) errors.push(`format은 "${SCENARIO_FORMAT}"이어야 함`);
	if (typeof s.url !== 'string' || s.url === '') errors.push('url 없음');
	const elements = s.elements ?? {};
	const known = (name: string, where: string): void => {
		if (!(name in elements)) errors.push(`${where}: 요소 "${name}"가 elements에 없음`);
	};
	for (const [name, e] of Object.entries(elements)) {
		if (typeof e.selector !== 'string' || e.selector === '') errors.push(`elements.${name}: selector 없음`);
		if (e.selector.includes(':has(')) errors.push(`elements.${name}: :has()는 TV 엔진에서 안 됨`);
		if (e.callout !== undefined && parseCalloutRef(e.callout) === null)
			errors.push(`elements.${name}: callout은 "4.2#1" 형식`);
	}
	(s.entry ?? []).forEach((step, i) => {
		const where = `entry[${i}]`;
		if ('press' in step) {
			if (!isRemoteKey(step.press)) errors.push(`${where}: 모르는 키 ${String(step.press)}`);
			if (step.else !== undefined && !isRemoteKey(step.else))
				errors.push(`${where}: 모르는 키 ${String(step.else)}`);
			if (step.until !== undefined) known(step.until, where);
		} else if ('waitFor' in step) known(step.waitFor, where);
		else if ('focus' in step) known(step.focus, where);
		else if ('type' in step) {
			const error = typeof step.type === 'string' ? textValueError(step.type) : '글자가 아님';
			if (error !== null) errors.push(`${where}: ${error}`);
		}
	});
	(s.steps ?? []).forEach((step, i) => {
		const where = `steps[${i}] (${step.id})`;
		for (const k of step.keys) if (!isRemoteKey(k)) errors.push(`${where}: 모르는 키 ${k}`);
		for (const c of step.checks) {
			if ('focus' in c && c.focus !== '@spec') known(c.focus, where);
			if ('present' in c) known(c.present, where);
			if ('count' in c) known(c.count, where);
			if ('text' in c) known(c.text, where);
		}
	});
	return errors;
}
