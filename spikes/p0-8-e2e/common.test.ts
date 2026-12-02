import type { Observation, ObservedTarget } from '@auto-qa/focus';
import { describe, expect, it } from 'vitest';
import { absenceSubject, focusedCallout, isNoOkText, itemByText, labelControl } from './common';

/** 합성 관찰 (회사 자료 아님): 카테고리 목록과 결과 목록 */
function list(name: string, items: string[], focusItem = -1): ObservedTarget {
	return {
		name,
		matched: 1,
		visible: 1,
		texts: [items.join(' ')],
		itemCount: items.length,
		itemTexts: items,
		hasFocus: focusItem >= 0,
		focusItem,
		textOverflow: { overflowing: 0, ellipsis: 0 },
		rect: [0, 0, 100, 100],
		itemRects: []
	};
}

const obs: Observation = {
	focus: null,
	targets: [list('카테고리', ['All 12', 'Place 3', 'Driving 1'], 0), list('결과', ['Driving Tour', 'Bali'])],
	viewport: [1920, 1080],
	errors: []
};
const scope = [
	['카테고리', { selector: '.c' }],
	['결과', { selector: '.r' }]
] as const;

describe('itemByText', () => {
	it('보이는 목록 항목 글자 하나에만 낱말이 모두 들어 있으면 그 항목', () => {
		expect(
			itemByText(
				'Place',
				obs,
				scope.map(([n, d]) => [n, { ...d }])
			)?.slice(1)
		).toEqual([1, 'Place 3']);
		expect(
			itemByText(
				'bali',
				obs,
				scope.map(([n, d]) => [n, { ...d }])
			)?.[0][0]
		).toBe('결과');
	});

	it('여러 항목에 맞거나 없으면 정하지 않는다', () => {
		expect(
			itemByText(
				'Driving',
				obs,
				scope.map(([n, d]) => [n, { ...d }])
			)
		).toBeNull();
		expect(
			itemByText(
				'Seoul',
				obs,
				scope.map(([n, d]) => [n, { ...d }])
			)
		).toBeNull();
	});
});

describe('absenceSubject', () => {
	it('없어야 하는 말과 괄호 보충을 빼고 요소 이름만 남긴다', () => {
		expect(absenceSubject('좌상단에 들어가는 CP 아이콘 미노출 (예외처리)')).toBe('좌상단에 들어가는 CP 아이콘');
		expect(absenceSubject('‘All’ 버튼 미제공')).toBe('‘All’ 버튼');
		expect(absenceSubject('최근 검색어 영역 제공하지 않음')).toBe('최근 검색어 영역');
		expect(absenceSubject('미노출')).toBe('');
	});
});

describe('focusedCallout', () => {
	const at = (name: string, rect: [number, number, number, number], focus: boolean): ObservedTarget => ({
		...list(name, ['x'], focus ? 0 : -1),
		rect
	});
	const o = (targets: ObservedTarget[]): Observation => ({
		focus: null,
		targets,
		viewport: [1920, 1080],
		errors: []
	});
	const entries: [string, { selector: string; callout: string }][] = [
		['목록', { selector: '.list', callout: '2.1#3' }],
		['버튼', { selector: '.top', callout: '2.1#4' }],
		['머리', { selector: '.head', callout: '2.1#1' }]
	];

	it('포커스를 감싼 콜아웃이 여럿이면 가장 안쪽 (목록 영역 안의 버튼)', () => {
		const obs2 = o([
			at('목록', [0, 0, 1000, 800], true),
			at('버튼', [400, 700, 200, 60], true),
			at('머리', [0, 0, 10, 10], false)
		]);
		expect(focusedCallout(entries, obs2, null)?.[0]).toBe('버튼');
	});
	it('확인하는 단계의 콜아웃이 그중에 있으면 그것', () => {
		const obs2 = o([at('목록', [0, 0, 1000, 800], true), at('버튼', [400, 700, 200, 60], true)]);
		expect(focusedCallout(entries, obs2, '2.1#3')?.[0]).toBe('목록');
	});
	it('하나면 그것, 없으면 없음', () => {
		expect(focusedCallout(entries, o([at('머리', [0, 0, 10, 10], true)]), null)?.[0]).toBe('머리');
		expect(focusedCallout(entries, o([at('머리', [0, 0, 10, 10], false)]), null)).toBeUndefined();
	});
});

describe('labelControl', () => {
	it('라벨 줄 오른쪽에서 시작하고 세로 가운데가 라벨 높이 안이면 그 줄의 조작 요소', () => {
		expect(labelControl([700, 220, 270, 120], [1500, 260, 80, 40], 1920)).toBe(true);
	});
	it('다른 줄이거나, 라벨 왼쪽이거나, 너무 멀면 아님', () => {
		expect(labelControl([700, 220, 270, 120], [1500, 400, 80, 40], 1920)).toBe(false);
		expect(labelControl([700, 220, 270, 120], [100, 260, 80, 40], 1920)).toBe(false);
		expect(labelControl([0, 220, 100, 120], [1500, 260, 80, 40], 1920)).toBe(false);
	});
});

describe('isNoOkText (안전 규칙)', () => {
	it('로그아웃·회원 탈퇴 같은 버튼 글자에서는 OK를 누르지 않는다', () => {
		expect(isNoOkText('Logout')).toBe(true);
		expect(isNoOkText('Sign Out')).toBe(true);
		expect(isNoOkText('로그아웃 하시겠습니까?')).toBe(true);
		expect(isNoOkText('Watch Now')).toBe(false);
		expect(isNoOkText('Login')).toBe(false);
	});
});
