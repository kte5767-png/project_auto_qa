/** 화면 주소(# 뒤). 결과 페이지는 단계를 골라 열 수 있다: #/result/<실행>/<단계> */
export type Route =
	| { page: 'home' }
	| { page: 'new' }
	| { page: 'live' }
	| { page: 'result'; id: string | null; step: string | null }
	| { page: 'history' };

export function parseRoute(hash: string): Route {
	const [, page, id, step] = hash.replace(/^#/, '').split('/');
	if (page === 'new') return { page: 'new' };
	if (page === 'live') return { page: 'live' };
	if (page === 'result')
		return {
			page: 'result',
			id: id === undefined || id === '' ? null : decodeURIComponent(id),
			step: step === undefined || step === '' ? null : decodeURIComponent(step)
		};
	if (page === 'history') return { page: 'history' };
	return { page: 'home' };
}

/** 결과 페이지 주소. 단계를 주면 그 단계 상세로 연다 */
export function resultPath(runId: string, step: string | null = null): string {
	return `/result/${encodeURIComponent(runId)}${step === null ? '' : `/${encodeURIComponent(step)}`}`;
}
