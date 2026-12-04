import { describe, expect, it } from 'vitest';
import type { Run, Step } from '../src/api';
import { reportCaptures, reportHtml } from './report';

const step = (key: string, status: Step['status'], over: Partial<Step> = {}): Step => ({
	key,
	sheet: 'S',
	row: Number(key.split('!')[1]),
	tcId: null,
	title: `단계 ${key}`,
	screen: '2.1',
	callout: '1',
	status,
	explanation: status === 'pass' ? '' : `${key} 설명 <b>`,
	basis: '',
	results: [],
	trail: [],
	screenshot: `S-${key.split('!')[1]}.png`,
	ms: 1000,
	...over
});

const RUN: Run = {
	id: 'tc-1',
	tc: 'TC.xlsx',
	url: 'http://localhost:1',
	startedAt: '2026-12-01T00:00:00.000Z',
	updatedAt: '2026-12-01T00:00:00.000Z',
	finished: true,
	current: null,
	planned: null,
	steps: [
		step('S!2', 'pass'),
		step('S!3', 'needs-review', {
			results: [
				{
					clause: '메뉴 제공',
					kind: 'transition',
					oracle: 'code',
					verdict: 'needs-review',
					explanation: '화면 모름'
				}
			]
		}),
		step('S!4', 'fail', { screenshot: null })
	]
};

describe('reportHtml', () => {
	const files = new Set(['S-2.png', 'S-3.png', 'S-3-ok-after.png']);
	const html = reportHtml(RUN, (n) => files.has(n));

	it('요약 카드·분포 막대·목차가 있고 판정 색이 단계 카드에 붙는다', () => {
		expect(html).toContain('<div class="sum">');
		expect(html).toContain('<div class="dist">');
		expect(html).toContain('<nav class="toc">');
		expect(html).toMatch(/<section class="step (pass|fail|needs-review|not-run)">/);
		expect(html).toContain('.step.fail{border-left-color:var(--fail)}');
	});

	it('확인 필요는 캡처와 이유·확인한 방법·직접 확인 방법', () => {
		const review = html.slice(html.indexOf('<h2 id="sec-review">'), html.indexOf('<h2 id="sec-fail">'));
		expect(review).toContain('<section class="step needs-review">');
		expect(review).toContain('captures/S-3.png');
		expect(review).toContain('captures/S-3-ok-after.png');
		expect(review).not.toContain('S-3-ok-before.png');
		expect(review).toContain('<h4>이유</h4>');
		expect(review).toContain('&quot;메뉴 제공&quot; — 화면 모름');
		expect(review).toContain('<h4>자동 QA가 확인한 방법</h4>');
		expect(review).toContain('<h4>직접 확인하려면</h4>');
	});

	it('글자는 HTML로 해석되지 않게, 캡처 없는 단계는 캡처 없음', () => {
		expect(html).toContain('S!4 설명 &lt;b&gt;');
		expect(html).not.toContain('설명 <b>');
		expect(html).toContain('캡처 없음');
	});

	it('교차 확인: 단계 표시·조건별 AI 답과 근거·실행 한 줄 (없으면 아무것도 안 붙임)', () => {
		expect(html).not.toContain('교차 확인');
		const run: Run = {
			...RUN,
			cross: {
				model: 'gemma4:e4b',
				connected: true,
				error: null,
				onDisagree: 'mark',
				asked: 1,
				planned: 1,
				agree: 0,
				disagree: 1,
				uncertain: 0,
				changed: [],
				ms: 1000
			},
			steps: [
				step('S!2', 'pass', {
					cross: {
						status: 'disagree',
						model: 'gemma4:e4b',
						counts: { disagree: 1 },
						changed: false,
						items: [
							{
								clause: '타이틀 제공',
								kind: 'presence',
								mode: 'shadow',
								code: 'pass',
								ai: { verdict: 'fail', confidence: 0.8, reason: '제목 <없음>', error: null, ms: 1 }
							}
						]
					}
				})
			]
		};
		const h = reportHtml(run, () => false);
		expect(h).toContain('<span class="x disagree">코드·AI 불일치</span>');
		expect(h).toContain('타이틀 제공 — 코드 통과, 로컬 AI 실패 0.80 · 불일치 (제목 &lt;없음&gt;)');
		expect(h).toContain('로컬 AI 교차 확인: gemma4:e4b · 조건 1/1개 물음');
	});

	it('보고서에 넣을 캡처는 있는 파일만', () => {
		expect(reportCaptures(RUN, (n) => files.has(n)).sort()).toEqual(['S-2.png', 'S-3-ok-after.png', 'S-3.png']);
	});
});
