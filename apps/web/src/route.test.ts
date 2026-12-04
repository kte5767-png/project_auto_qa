import { describe, expect, it } from 'vitest';
import { parseRoute, resultPath } from './route';

describe('route', () => {
	it('결과 주소에 단계를 붙이고 다시 읽는다 (단계 이름의 ! 등 그대로)', () => {
		const path = resultPath('tc-2026-12-04T03-00-00', 'Search!24');
		expect(parseRoute(`#${path}`)).toEqual({ page: 'result', id: 'tc-2026-12-04T03-00-00', step: 'Search!24' });
	});
	it('단계 없는 결과·다른 페이지', () => {
		expect(parseRoute('#/result/tc-1')).toEqual({ page: 'result', id: 'tc-1', step: null });
		expect(parseRoute('#/result')).toEqual({ page: 'result', id: null, step: null });
		expect(parseRoute('#/live')).toEqual({ page: 'live' });
		expect(parseRoute('')).toEqual({ page: 'home' });
	});
});
