import type { ScreenGraph } from '@auto-qa/planner';
import type { AutoPlanItem } from './autoProfile';
import type { EntryStep } from './scenario';

/**
 * "~이 있을 경우" 상태 화면 진입 (씨앗 없는 자동 프로필).
 *
 * 화면설계서에는 이동 문장 없이 다른 화면의 참고 괄호로만 가리켜지는 화면이 있다 ("(#4.3 … 있을 경우 페이지 참고)").
 * 그 화면의 진입 조건이 "무엇이 있을 경우"면 바탕 화면과 같은 자리가 앱에 쌓인 기록(최근 기록 등)에 따라 달라진 상태다.
 * 기록은 바탕 화면에서 사람이 준 시험 데이터로 한 번 동작(글자 입력 후 확인)하면 생긴다. 그래서 바탕 화면에서 그
 * 데이터 입력 진입을 한 번 하고 BACK으로 바탕 화면에 돌아와 이 화면으로 본다. 화면이 바탕 화면과 달라졌는지는
 * tc.ts가 스냅숏으로 확인하고, 같으면 이 화면을 만들지 않는다 (추측으로 넣지 않음). 순수 함수
 */

export interface StateOptions {
	/** 상태 화면의 진입 조건 문형 (정규식 원문): 무엇이 "있을 경우" */
	existWords: string;
	/** 데이터 입력 진입 뒤 바탕 화면으로 돌아가는 키 */
	backKey: 'BACK';
}

export const DEFAULT_STATE_OPTIONS: StateOptions = {
	existWords: '있을\\s*(?:경우|때|시)|있는\\s*경우',
	backKey: 'BACK'
};

/**
 * 계획에 없는 화면 중 참고로만 가리켜지고 진입 조건이 "있을 경우"인 화면 → 상태 계획 항목 (앞 화면 = 참고한 화면).
 * 진입은 비워 둔다 (앞 화면의 데이터 입력 진입을 본 뒤 stateEntry로 만든다). 이동 선이 들어오는 화면은 이동 지도로 간다
 */
export function stateTargets(
	graph: ScreenGraph,
	/** 화면의 진입 조건 문장 전부 (화면설계서 화면 설명. 앞줄은 고친 이력 표시일 수 있어 줄마다 본다) */
	conditionsOf: (screen: string) => readonly string[],
	keep: (screen: string) => boolean,
	planned: ReadonlySet<string>,
	options: StateOptions = DEFAULT_STATE_OPTIONS
): AutoPlanItem[] {
	const exist = new RegExp(options.existWords);
	const out: AutoPlanItem[] = [];
	for (const r of graph.references) {
		if (!keep(r.to) || planned.has(r.to) || out.some((o) => o.screen === r.to)) continue;
		if (graph.edges.some((e) => e.to === r.to)) continue;
		if (!conditionsOf(r.to).some((c) => exist.test(c))) continue;
		out.push({
			screen: r.to,
			from: r.from,
			entry: [],
			source: 'state',
			edge: null,
			note: `${r.from}에서 참고하는 "있을 경우" 상태 → 시험 데이터로 한 번 입력하고 돌아옴`
		});
	}
	return out;
}

/** 진입이 사람이 준 시험 데이터(`@data:이름`)를 넣는가 */
export const usesData = (entry: readonly EntryStep[]): boolean =>
	entry.some((st) => 'type' in st && st.type.startsWith('@data:'));

/**
 * 상태 화면 진입: 바탕 화면에서 오는 진입 중 시험 데이터를 넣는 첫 것 + BACK. 없으면 null (기록을 만들 방법이 없음)
 */
export function stateEntry(
	fromBase: readonly (readonly EntryStep[])[],
	options: StateOptions = DEFAULT_STATE_OPTIONS
): EntryStep[] | null {
	const data = fromBase.find(usesData);
	return data === undefined ? null : [...data, { press: options.backKey }];
}
