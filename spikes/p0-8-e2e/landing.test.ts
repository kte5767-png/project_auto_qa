import type { AppCalloutLink, AppScreenLink } from '@auto-qa/planner';
import { describe, expect, it } from 'vitest';
import { deadEndLanding, landingScreen, linkedRatio, preferDataEntry, ratioText, reachCount } from './landing';

const callout = (no: string, linked: boolean, ambiguous = false): AppCalloutLink =>
	({
		no,
		name: null,
		best: linked ? { node: 1 } : null,
		sameBox: [],
		selector: linked ? { node: 1, count: 1, selector: `.c${no}`, unique: true, stable: true } : null,
		ambiguous,
		alternatives: [],
		reason: ''
	}) as unknown as AppCalloutLink;

describe('linkedRatio', () => {
	it('애매하지 않게 이어진 콜아웃 비율', () => {
		const link: AppScreenLink = {
			screenId: '9.2',
			callouts: [callout('1', true), callout('2', true, true), callout('3', false), callout('4', true)]
		};
		expect(linkedRatio(link)).toBe(0.5);
		expect(linkedRatio({ screenId: '9.1', callouts: [] })).toBe(0);
	});
});

describe('landingScreen', () => {
	it('다른 화면이 뚜렷이 더 잘 이어지면 그 화면 (키보드가 뜬 상태 화면 대신 기본 화면)', () => {
		expect(
			landingScreen(
				'9.1',
				new Map([
					['9.1', 0.2],
					['9.2', 0.8],
					['9.5', 0.3]
				])
			)
		).toBe('9.2');
	});
	it('차이가 작거나 비율이 낮으면 그대로', () => {
		expect(
			landingScreen(
				'9.1',
				new Map([
					['9.1', 0.6],
					['9.2', 0.7]
				])
			)
		).toBeNull();
		expect(
			landingScreen(
				'9.1',
				new Map([
					['9.1', 0],
					['9.2', 0.4]
				])
			)
		).toBeNull();
	});
	it('1위가 둘이면 애매해서 그대로', () => {
		expect(
			landingScreen(
				'9.1',
				new Map([
					['9.1', 0.1],
					['9.2', 0.8],
					['9.3', 0.8]
				])
			)
		).toBeNull();
	});
	it('리포트 줄은 번호와 비율만', () => {
		expect(
			ratioText(
				new Map([
					['9.1', 0.25],
					['9.2', 0.8]
				])
			)
		).toBe('9.2 80%, 9.1 25%');
	});
});

describe('막다른 메뉴 화면', () => {
	// 합성 이동 지도: 9.2 → 9.1(키보드 상태), 9.2 → 9.5 → 9.6, 9.4는 팝업(나가는 선 없음)
	const edges = [
		{ from: '9.2', to: '9.1' },
		{ from: '9.2', to: '9.5' },
		{ from: '9.5', to: '9.6' },
		{ from: '8.1', to: '9.4' }
	];
	const inCh = (id: string): boolean => id.startsWith('9.');
	const reach = new Map(['9.1', '9.2', '9.4', '9.5'].map((id) => [id, reachCount(edges, id, inCh)]));
	it('이동 지도로 닿는 장 화면 수', () => {
		expect(reach.get('9.2')).toBe(3);
		expect(reach.get('9.1')).toBe(0);
		expect(reachCount(edges, '8.1', inCh)).toBe(1);
	});
	it('지금 화면이 막다르면 비율 하한을 넘는 화면 중 가장 많이 닿는 화면', () => {
		const ratios = new Map([
			['9.1', 1],
			['9.4', 1],
			['9.2', 0.8],
			['9.5', 0.6]
		]);
		expect(deadEndLanding('9.1', ratios, reach)).toBe('9.2');
	});
	it('지금 화면에서 갈 곳이 있거나 비율이 낮으면 그대로', () => {
		expect(deadEndLanding('9.2', new Map([['9.5', 1]]), reach)).toBeNull();
		expect(deadEndLanding('9.1', new Map([['9.2', 0.3]]), reach)).toBeNull();
	});
});

describe('preferDataEntry', () => {
	const ok = [{ focus: '9.2#2' }, { press: 'OK' as const }];
	const typed = [{ focus: '9.2#1' }, { type: '@data:query', submit: true }];
	it('지금 진입이 시험 데이터를 넣지 않으면 넣는 다른 진입 하나를', () => {
		expect(preferDataEntry(ok, [typed])).toBe(typed);
		expect(preferDataEntry('못 만듦', [typed])).toBe(typed);
	});
	it('지금 진입이 이미 넣거나, 넣는 다른 진입이 없거나 여럿이면 그대로', () => {
		expect(preferDataEntry(typed, [ok])).toBe(typed);
		expect(preferDataEntry(ok, ['못 만듦'])).toBe(ok);
		expect(preferDataEntry(ok, [typed, [...typed]])).toBe(ok);
	});
});
