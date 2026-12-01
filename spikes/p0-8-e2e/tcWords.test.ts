import type { TcCase } from '@auto-qa/tc';
import { describe, expect, it } from 'vitest';
import { appearSubject, screenByTcWords, tcEntryFocus, tcScreenTexts } from './tcWords';

const tcCase = (screen: string, ...steps: [string, string][]): TcCase =>
	({
		key: `S!${screen}`,
		sheet: 'S',
		id: null,
		title: null,
		category: null,
		firstRow: 1,
		lastRow: 1,
		specRef: { screenId: screen },
		steps: steps.map(([action, expected], i) => ({ row: i + 1, action, expected }))
	}) as unknown as TcCase;

const CASES = [
	tcCase('2.1', ['(3) 설정 메뉴', '선택 시\n- 화면 언어 변경 메뉴 제공(#2.2 언어 페이지 참고)']),
	tcCase('2.4', ['(1) Language', '표시 내용\n- 타이틀, 화면 언어 변경 목록']),
	tcCase('2.2', ['(1) 언어 목록', '목록 항목 선택 시 적용']),
	tcCase('2.5', ['(1) 소리', '- 소리 목록 제공']),
	tcCase('2.6', ['(1) 소리 상세', '- 소리 목록 표시'])
];

describe('appearSubject', () => {
	it('나타남 문장에서 대상 말만 (참고 괄호·글머리·끝의 메뉴/팝업 뺌)', () => {
		expect(appearSubject('- 화면 언어 변경 메뉴 제공(#2.2 언어 페이지 참고)')).toBe('화면 언어 변경');
		expect(appearSubject('저장 확인 팝업 노출됨')).toBe('저장 확인');
	});
	it('나타남 낱말로 끝나지 않거나 대상이 짧으면 null', () => {
		expect(appearSubject('화면 언어 변경 메뉴로 이동')).toBeNull();
		expect(appearSubject('- 목록 제공')).toBeNull();
	});
});

describe('screenByTcWords', () => {
	const texts = tcScreenTexts(CASES);
	it('대상 말을 자기 TC 글에 쓰는 화면이 하나뿐이면 그 화면 (참고 괄호가 가리키는 화면이 아니라)', () => {
		expect(screenByTcWords('- 화면 언어 변경 메뉴 제공(#2.2 언어 페이지 참고)', texts, '2.1')).toEqual({
			screen: '2.4',
			subject: '화면 언어 변경'
		});
	});
	it('지금 화면의 글은 치지 않는다 (같은 문장이 들어 있으므로)', () => {
		// "목록 항목 선택"은 2.2 글에만 있다 → 2.2에서 보면 다른 화면이 없음
		expect(screenByTcWords('- 목록 항목 선택 팝업 노출', texts, '2.2')).toBeNull();
		expect(screenByTcWords('- 목록 항목 선택 팝업 노출', texts, '2.1')?.screen).toBe('2.2');
	});
	it('여러 화면이 쓰면 고르지 않음', () => {
		expect(screenByTcWords('- 소리 목록 메뉴 제공', texts, '2.1')).toBeNull();
	});
	it('하나로 정한 화면이 앱 프로필에 없으면 null (다른 화면으로 바꿔 고르지 않음)', () => {
		expect(screenByTcWords('- 화면 언어 변경 메뉴 제공', texts, '2.1', (s) => s !== '2.4')).toBeNull();
	});
	it('아무 화면도 안 쓰면 null', () => {
		expect(screenByTcWords('- 도움말 안내 팝업 노출', texts, '2.1')).toBeNull();
	});
});

describe('tcEntryFocus', () => {
	const tc = (screen: string, no: string, expected: string, row = 1): TcCase =>
		({
			sheet: 'S',
			specRef: { screenId: screen },
			steps: [{ row, expected, targetRef: { callout: no, label: '' } }]
		}) as unknown as TcCase;
	// 시험용 나누기: 줄마다 "묶음|문장", 포커스라는 말이 든 줄만
	const split = (e: string): { text: string; section: string | null }[] =>
		e
			.split('\n')
			.filter((l) => l.includes('포커스'))
			.map((l) => {
				const [section, text] = l.includes('|') ? l.split('|') : [null, l];
				return { text: text ?? '', section: section ?? null };
			});

	it('선택 시가 아닌 포커스 조건을 가진 콜아웃이 화면에 하나면 그것 (첫 번째 항목인지도)', () => {
		const m = tcEntryFocus(
			[
				tc('2.1', '3', '포커스|좌측 첫 번째 항목에 포커스되어 제공', 7),
				tc('2.1', '4', '선택 시|맨 위 항목에 포커스 이동')
			],
			split
		);
		expect(m.get('2.1')).toEqual({
			no: '3',
			firstItem: true,
			basis: 'TC S!7 "좌측 첫 번째 항목에 포커스되어 제공"'
		});
	});
	it('여러 콜아웃이 말하면 정하지 않음', () => {
		const m = tcEntryFocus(
			[tc('2.1', '1', '입력란에 포커스되어 제공'), tc('2.1', '3', '첫 번째 항목에 포커스되어 제공')],
			split
		);
		expect(m.has('2.1')).toBe(false);
	});
});
