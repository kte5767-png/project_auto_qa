import type { TcCase } from '@auto-qa/tc';
import { describe, expect, it } from 'vitest';
import { appearSubject, screenByTcWords, tcScreenTexts } from './tcWords';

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
