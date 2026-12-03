import type { Rect } from '@auto-qa/core';
import type { DomNode, DomSnapshot } from '@auto-qa/focus';
import type { AiPick } from '@auto-qa/llm';
import type { AppCalloutLink, AppLinkCandidate, KeyAction, NavScreen } from '@auto-qa/planner';
import { describe, expect, it } from 'vitest';
import { applyLinkPick, applyTargetPicks, entryRefs, linkJob, nearCandidates, targetTasks } from './aiAssist';

/** 합성 화면 (회사 자료 아님) */
const r = (x: number, y: number, width: number, height: number): Rect => ({ x, y, width, height });

const NAV: NavScreen = {
	screenId: '9.1',
	title: '찾기',
	callouts: [
		{ no: '1', names: ['입력창'], texts: [], rect: r(100, 100, 600, 80), keys: { down: '결과 영역으로 이동' } },
		{ no: '2', names: ['결과 목록'], texts: ['Lyon'], rect: r(100, 300, 600, 400), keys: {} },
		{ no: '3', names: ['닫기'], texts: [], rect: r(1700, 50, 100, 100), keys: {} }
	]
};

const action = (over: Partial<KeyAction>): KeyAction => ({
	from: '1',
	key: 'down',
	text: '결과 영역으로 이동',
	effect: { kind: 'unknown' },
	endNoop: false,
	estimate: { to: '2', reason: '아래쪽 가장 가까운 콜아웃' },
	reason: '이름 없음',
	...over
});

const pick = (key: string, choice: string | null, confidence = 0.9): AiPick => ({
	key,
	choice,
	confidence,
	reason: '결과 낱말',
	error: null,
	ms: 10
});

describe('① 키 동작 문장 해석', () => {
	it('코드가 키 방향으로 추정한 동작만 묻는다 (보기 = 그 화면의 다른 콜아웃)', () => {
		const maps = new Map([['9.1', [action({}), action({ key: 'up', estimate: null, effect: { kind: 'none' } })]]]);
		const tasks = targetTasks(maps, new Map([['9.1', NAV]]));
		expect(tasks.map((t) => t.key)).toEqual(['9.1#1 down']);
		expect(tasks[0]?.options.map((o) => o.id)).toEqual(['2', '3']);
		expect(tasks[0]?.context).toEqual(['문장: 결과 영역으로 이동']);
	});

	it('AI가 코드 추정과 같을 때만 확정, 다르면 추정 그대로', () => {
		const maps = new Map([['9.1', [action({})]]]);
		const same = applyTargetPicks(maps, [pick('9.1#1 down', '2')]);
		expect(same.keyMaps.get('9.1')?.[0]).toMatchObject({
			effect: { kind: 'move', to: '2', position: 'first', memory: false },
			estimate: null
		});
		expect(same.confirmed).toHaveLength(1);
		const other = applyTargetPicks(maps, [pick('9.1#1 down', '3')]);
		expect(other.keyMaps.get('9.1')?.[0]).toEqual(action({}));
		expect(other.kept[0]).toContain('코드 추정 2번, 로컬 AI 3번');
		const none = applyTargetPicks(maps, [pick('9.1#1 down', null)]);
		expect(none.keyMaps.get('9.1')?.[0]?.estimate).not.toBeNull();
	});
});

function snap(defs: (Partial<DomNode> & { parent: number })[]): DomSnapshot {
	return {
		viewport: { width: 1920, height: 1080 },
		nodes: defs.map((d, i) => ({
			i,
			tag: 'div',
			id: null,
			classes: [],
			spotlightId: null,
			container: false,
			role: null,
			label: null,
			ownText: '',
			value: null,
			rect: r(0, 0, 100, 100),
			focusable: false,
			focused: false,
			probes: [],
			...d
		})),
		truncated: false,
		errors: []
	};
}

describe('② 콜아웃 ↔ 앱 요소 연결', () => {
	const S = snap([
		{ parent: -1, rect: r(0, 0, 1920, 1080) },
		{ parent: 0, id: 'results', rect: r(100, 300, 600, 400) },
		{ parent: 0, id: 'recent', rect: r(100, 320, 600, 300) },
		{ parent: 0, classes: ['item'], rect: r(800, 300, 50, 50) },
		{ parent: 0, classes: ['item'], rect: r(900, 300, 50, 50) }
	]);
	const cand = (node: number, score: number, texts: string[] = []): AppLinkCandidate =>
		({
			node,
			nodes: [node],
			score,
			text: 0,
			overlap: 0,
			near: 0,
			focus: null,
			texts,
			rect: S.nodes[node]?.rect ?? r(0, 0, 1, 1)
		}) as AppLinkCandidate;
	const link = (best: AppLinkCandidate, alternatives: AppLinkCandidate[], ambiguous = true): AppCalloutLink => ({
		no: '2',
		name: '결과 목록',
		best,
		sameBox: [best],
		selector: { node: best.node, count: 1, selector: '#recent', unique: true, stable: true },
		ambiguous,
		alternatives,
		reason: '점수'
	});

	it('진입 경로가 쓰는 콜아웃 (같은 화면 #N, 다른 화면 화면#N)', () => {
		const refs = entryRefs({ '9.2': { entry: ['#1', 'OK', { focus: '9.1#3' }] }, '9.1': {} });
		expect([...refs].sort()).toEqual(['9.1#3', '9.2#1']);
	});

	it('애매한 콜아웃만, 점수 차가 기준 안인 후보로 질문을 만든다', () => {
		const L = link(cand(2, 0.5, ['최근 검색']), [cand(1, 0.49, ['Lyon']), cand(3, 0.1)]);
		expect(nearCandidates(L).map((c) => c.node)).toEqual([2, 1]);
		const job = linkJob('9.1', NAV, L, S);
		expect(job?.task.options.map((o) => o.id)).toEqual(['c1', 'c2']);
		expect(job?.task.options[1]?.text).toContain('글자 "Lyon"');
		expect(job?.task.context[0]).toContain('콜아웃 위치 (100, 300)');
		expect(linkJob('9.1', NAV, link(cand(2, 0.5), [cand(1, 0.49)], false), S)).toBeNull();
	});

	it('AI가 다른 근접 후보를 고르면 그 요소의 선택자로, 같으면 그대로, 못 고르면 코드 1위', () => {
		const L = link(cand(2, 0.5), [cand(1, 0.49)]);
		const job = linkJob('9.1', NAV, L, S);
		if (job === null) throw new Error('질문 없음');
		const changed = applyLinkPick(job, L, pick('9.1#2', 'c2'), S);
		expect(changed.changed).toBe(true);
		expect(changed.link.selector?.selector).toBe('#results');
		expect(changed.link.alternatives.map((a) => a.node)).toEqual([2]);
		expect(changed.link.reason).toContain('로컬 AI가 고름');
		const same = applyLinkPick(job, L, pick('9.1#2', 'c1'), S);
		expect(same).toMatchObject({ changed: false, link: { selector: { selector: '#recent' } } });
		expect(applyLinkPick(job, L, pick('9.1#2', null), S).note).toContain('코드 1위 그대로');
	});

	it('고른 후보가 하나로 정해지는 선택자가 없으면 쓰지 않는다', () => {
		const L = link(cand(2, 0.5), [cand(3, 0.49)]);
		const job = linkJob('9.1', NAV, L, S);
		if (job === null) throw new Error('질문 없음');
		const r2 = applyLinkPick(job, L, pick('9.1#2', 'c2'), S);
		expect(r2.changed).toBe(false);
		expect(r2.note).toContain('선택자로 정해지지 않아');
	});
});
