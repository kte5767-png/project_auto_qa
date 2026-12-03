import type { AppCalloutLink, AppScreenLink } from '@auto-qa/planner';
import { describe, expect, it } from 'vitest';
import { landingScreen, linkedRatio, ratioText } from './landing';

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
