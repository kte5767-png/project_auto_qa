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

	it('확인 필요는 캡처와 이유·확인한 방법·직접 확인 방법', () => {
		const review = html.slice(html.indexOf('<h2>확인 필요</h2>'), html.indexOf('<h2>실패</h2>'));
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

	it('보고서에 넣을 캡처는 있는 파일만', () => {
		expect(reportCaptures(RUN, (n) => files.has(n)).sort()).toEqual(['S-2.png', 'S-3-ok-after.png', 'S-3.png']);
	});
});
