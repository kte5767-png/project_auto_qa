import type { ScreenGraph } from '@auto-qa/planner';
import { describe, expect, it } from 'vitest';
import { stateEntry, stateTargets, usesData } from './stateEntry';
import type { EntryStep } from './scenario';

const CONDITIONS: Record<string, string[]> = {
	// 앞줄은 고친 이력 표시, 진짜 진입 조건은 뒤에
	'9.3': ['[v1.0.4]', '닫힐 때 영역 유지로 변경', '최근 기록이 있을 경우 찾기 페이지 진입 시 화면'],
	'9.7': ['찾기 페이지 다른 상태']
};
const cond = (id: string): string[] => CONDITIONS[id] ?? [];

const graph = (over: Partial<ScreenGraph> = {}): ScreenGraph => ({
	screens: [],
	edges: [],
	unresolved: [],
	references: [
		{ from: '9.2', callout: '5', to: '9.3', condition: '[v1.0.4]', text: '' },
		{ from: '9.2', callout: '4', to: '9.7', condition: '찾기 페이지 다른 상태', text: '' }
	],
	...over
});

describe('stateTargets', () => {
	it('참고로만 가리켜지고 진입 조건이 "있을 경우"인 장 화면 → 앞 화면 = 참고한 화면', () => {
		const t = stateTargets(graph(), cond, (id) => id.startsWith('9.'), new Set(['9.2']));
		expect(t).toEqual([
			expect.objectContaining({ screen: '9.3', from: '9.2', source: 'state', edge: null, entry: [] })
		]);
	});

	it('이미 계획에 있거나·다른 장이거나·이동 선이 들어오는 화면은 뺀다', () => {
		expect(stateTargets(graph(), cond, () => true, new Set(['9.3']))).toEqual([]);
		expect(stateTargets(graph(), cond, (id) => id.startsWith('8.'), new Set())).toEqual([]);
		const withEdge = graph({
			edges: [
				{
					from: '9.1',
					callout: '1',
					action: 'select',
					to: '9.3',
					condition: null,
					how: 'number',
					typed: false,
					derived: false,
					name: null,
					text: ''
				}
			]
		});
		expect(stateTargets(withEdge, cond, () => true, new Set())).toEqual([]);
	});

	it('진입 조건 줄 어디에도 "있을 경우"가 없으면 만들지 않는다', () => {
		expect(
			stateTargets(
				graph(),
				() => [],
				() => true,
				new Set()
			)
		).toEqual([]);
		expect(stateTargets(graph(), cond, (id) => id === '9.7', new Set())).toEqual([]);
	});
});

describe('stateEntry', () => {
	const typed: EntryStep[] = [{ focus: '9.2#1' }, { type: '@data:query', submit: true }];
	it('앞 화면에서 시험 데이터를 넣는 진입 + BACK', () => {
		expect(stateEntry([[{ focus: '9.2#1' }, { press: 'OK' }], typed])).toEqual([...typed, { press: 'BACK' }]);
	});
	it('시험 데이터를 넣는 진입이 없으면 null (기록을 만들 방법이 없음)', () => {
		expect(stateEntry([[{ focus: '9.2#1' }, { type: '@no-result', submit: true }]])).toBeNull();
		expect(stateEntry([])).toBeNull();
	});
	it('usesData', () => {
		expect(usesData(typed)).toBe(true);
		expect(usesData([{ type: 'abc' }])).toBe(false);
	});
});
