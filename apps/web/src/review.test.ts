import { describe, expect, it } from 'vitest';
import type { Step } from './api';
import { captureNames, keyPath, reviewGuide } from './review';

const step = (over: Partial<Step>): Step => ({
	key: 'S!5',
	sheet: 'S',
	row: 5,
	tcId: null,
	title: '설정',
	screen: '2.1',
	callout: '3',
	status: 'needs-review',
	explanation: 'OK 후 화면을 정하지 못함',
	basis: '코드 1 · 확인 필요 1',
	results: [],
	trail: [],
	screenshot: 'S-5.png',
	ms: 100,
	...over
});

describe('reviewGuide', () => {
	it('정하지 못한 조건마다 이유, 확인한 방법(경로 + 조건별 수단·결과), 직접 확인 방법, 캡처 3장', () => {
		const g = reviewGuide(
			step({
				trail: [
					{ key: null, focus: '홈', stable: true },
					{ key: 'LEFT', focus: 'GNB', stable: true },
					{ key: null, focus: '입력란', stable: true, action: '글자 입력' },
					{ key: 'OK', focus: '팝업', stable: true }
				],
				results: [
					{ clause: '아이콘 표시', kind: 'presence', oracle: 'code', verdict: 'pass', explanation: '보임' },
					{
						clause: '언어 메뉴 제공',
						kind: 'transition',
						oracle: 'code',
						verdict: 'needs-review',
						explanation: '도착 화면을 정하지 못함'
					}
				]
			})
		);
		expect(g.reasons).toEqual(['"언어 메뉴 제공" — 도착 화면을 정하지 못함']);
		expect(g.method[0]).toBe('리모컨으로 ◀ 글자 입력 OK (3번) 눌러 이 단계의 위치에 도착');
		expect(g.method).toContain('[코드] "아이콘 표시" → 통과: 보임');
		expect(g.method).toContain('[코드] "언어 메뉴 제공" → 정하지 못함: 도착 화면을 정하지 못함');
		expect(g.tryThis).toEqual([
			'같은 경로(◀ 글자 입력 OK)로 가면 캡처와 같은 화면이 나옵니다',
			'그 화면에서 직접 보세요: "언어 메뉴 제공"'
		]);
		expect(g.captures.map((c) => c.name)).toEqual(['S-5.png', 'S-5-ok-before.png', 'S-5-ok-after.png']);
	});

	it('확인 수단이 없는 참조 조건은 그 문서와 비교하라고, 키를 안 눌렀으면 그렇다고', () => {
		const g = reviewGuide(
			step({
				results: [
					{
						clause: '정책을 따름',
						kind: 'reference',
						oracle: 'none',
						verdict: null,
						explanation: '다른 문서 참조'
					}
				]
			})
		);
		expect(g.method[0]).toMatch(/^키를 누르지 않음/);
		expect(g.method[1]).toBe('[확인 수단 없음] "정책을 따름" → 확인하지 않음: 다른 문서 참조');
		expect(g.tryThis).toEqual(['다른 문서를 따르라는 조건 — 그 문서의 기준과 화면을 비교하세요: "정책을 따름"']);
	});

	it('조건별 결과가 없으면 단계 설명 줄을 이유로', () => {
		expect(reviewGuide(step({ explanation: '첫 줄\n둘째 줄' })).reasons).toEqual(['첫 줄', '둘째 줄']);
	});
});

describe('keyPath · captureNames', () => {
	it('키가 없는 기록(대기)은 빼고, 캡처가 없으면 빈 목록', () => {
		expect(keyPath({ trail: [{ key: null, focus: 'x', stable: true }] })).toEqual([]);
		expect(captureNames({ screenshot: null })).toEqual([]);
	});
});
