import { describe, expect, it } from 'vitest';
import { firstLine, isRunId, PROGRESS_FORMAT, RESULT_FORMAT, runRecordFromFiles, toIso } from './record';

const step = (key: string, status: string, extra: Record<string, unknown> = {}): Record<string, unknown> => ({
	key,
	sheet: key.split('!')[0],
	row: Number(key.split('!')[1]),
	tcId: 'TC-01',
	title: '제목',
	screen: '4.1',
	callout: '2',
	status,
	explanation: '설명',
	basis: '코드',
	results: [{ clause: '조건', kind: 'focus', oracle: 'code', verdict: status }],
	trail: [{ key: 'DOWN', focus: 'a', stable: true }],
	screenshot: 'x.png',
	ms: 1200,
	...extra
});

const progress = (extra: Record<string, unknown> = {}): Record<string, unknown> => ({
	format: PROGRESS_FORMAT,
	version: 2,
	tc: 'TC_test16.xlsx',
	tcPath: 'C:/Downloads/TC_test16.xlsx',
	url: 'http://localhost:8091',
	startedAt: '2026-12-02T01:00:00.000Z',
	updatedAt: '2026-12-02T01:09:00.000Z',
	planned: [
		{ key: 'Search!23', screen: '4.1', callout: '2', label: '검색창' },
		{ key: 'Search!24', screen: '4.1', callout: null, label: '' }
	],
	steps: [step('Search!23', 'pass')],
	stage: 'running',
	finished: false,
	stopped: false,
	...extra
});

describe('runRecordFromFiles', () => {
	it('result.json이 있으면 끝난 실행: 단계·계획·정확도·대상을 읽는다', () => {
		const r = runRecordFromFiles(
			{
				id: 'tc-2026-12-02T01-00-00',
				result: {
					format: RESULT_FORMAT,
					version: 1,
					tc: 'TC_test16.xlsx',
					url: 'http://localhost:8091',
					target: 'device',
					finishedAt: '2026-12-02T01:10:00.000Z',
					steps: [step('Search!23', 'pass', { layer: 'Pass' }), step('Search!24', 'needs-review')],
					score: {
						file: 'QA.xlsx',
						labelled: 2,
						decided: 1,
						agree: 1,
						falsePass: [],
						falseFail: ['Search!9', 3]
					}
				},
				progress: progress({ stage: 'done', finished: true })
			},
			{ source: 'web' }
		);
		expect(r).toMatchObject({
			id: 'tc-2026-12-02T01-00-00',
			tcFile: 'TC_test16.xlsx',
			tcPath: 'C:/Downloads/TC_test16.xlsx',
			target: 'device',
			source: 'web',
			status: 'done',
			startedAt: '2026-12-02T01:00:00.000Z',
			finishedAt: '2026-12-02T01:10:00.000Z',
			exitCode: 0,
			score: { file: 'QA.xlsx', labelled: 2, decided: 1, agree: 1, falsePass: [], falseFail: ['Search!9'] }
		});
		expect(r?.planned).toHaveLength(2);
		expect(r?.steps.map((s) => [s.key, s.status, s.layer])).toEqual([
			['Search!23', 'pass', 'Pass'],
			['Search!24', 'needs-review', null]
		]);
		expect(r?.steps[0]).toMatchObject({ sheet: 'Search', row: 23, ms: 1200, screenshot: 'x.png', shots: null });
		expect(r?.steps[0]?.clauses).toHaveLength(1);
	});

	it('교차 확인(--ai-check) 결과를 읽고, 깨진 값은 없는 것으로 본다', () => {
		const cross = {
			status: 'agree',
			model: 'gemma4:e4b',
			counts: { agree: 1, disagree: 0, bad: 'x' },
			changed: false,
			codeStatus: 'pass',
			items: [{ clause: '조건' }]
		};
		const r = runRecordFromFiles(
			{
				id: 'tc-x',
				result: {
					format: RESULT_FORMAT,
					tc: 'a.xlsx',
					steps: [
						step('Search!1', 'pass', { cross }),
						step('Search!2', 'pass', { cross: { status: '이상' } })
					],
					cross: { model: 'gemma4:e4b', connected: true, onDisagree: 'mark', asked: 1, planned: 1, agree: 1 }
				},
				progress: null
			},
			{ source: 'cli' }
		);
		expect(r?.steps[0]?.cross).toEqual({ ...cross, counts: { agree: 1, disagree: 0 } });
		expect(r?.steps[1]?.cross).toBeNull();
		expect(r?.cross).toMatchObject({
			onDisagree: 'mark',
			asked: 1,
			agree: 1,
			disagree: 0,
			changed: [],
			error: null
		});
	});

	it('result.json 없이 진행 파일이 끝났다고 하면 중지된 실행 (끝난 단계까지)', () => {
		const r = runRecordFromFiles(
			{
				id: 'tc-a',
				result: null,
				progress: progress({ stage: 'done', finished: true, stopped: true, exitCode: 1 })
			},
			{ source: 'cli' }
		);
		expect(r).toMatchObject({
			status: 'stopped',
			exitCode: 1,
			finishedAt: '2026-12-02T01:09:00.000Z',
			target: 'browser'
		});
		expect(r?.steps).toHaveLength(1);
	});

	it('진행 중이면 running, 끝난 시각 없음', () => {
		const r = runRecordFromFiles(
			{ id: 'tc-a', result: null, progress: progress() },
			{ source: 'web', exitCode: null }
		);
		expect(r).toMatchObject({ status: 'running', finishedAt: null, exitCode: null });
	});

	it('예전 형식(시작 시각 없음)은 폴더 시각을, 깨진 단계는 빼고 읽는다', () => {
		const r = runRecordFromFiles(
			{
				id: 'tc-old',
				result: {
					format: RESULT_FORMAT,
					version: 1,
					tc: 'old.xlsx',
					url: '',
					steps: [step('Search!1', 'pass'), { key: 'Search!2', status: '이상함' }, 7, { status: 'pass' }]
				},
				progress: null
			},
			{ source: 'cli', startedAt: '2026-11-27T01:00:00Z', finishedAt: '2026-11-27T01:05:00Z' }
		);
		expect(r).toMatchObject({
			startedAt: '2026-11-27T01:00:00.000Z',
			finishedAt: '2026-11-27T01:05:00.000Z',
			planned: null,
			score: null
		});
		expect(r?.steps.map((s) => s.key)).toEqual(['Search!1']);
	});

	it('실행 폴더가 아니거나 형식이 다르면 null', () => {
		expect(
			runRecordFromFiles({ id: 'auto-2026', result: null, progress: progress() }, { source: 'cli' })
		).toBeNull();
		expect(runRecordFromFiles({ id: '../x', result: null, progress: progress() }, { source: 'cli' })).toBeNull();
		expect(
			runRecordFromFiles({ id: 'tc-a', result: { format: 'other' }, progress: { steps: [] } }, { source: 'cli' })
		).toBeNull();
	});

	it('단계 키에서 시트·행을 채운다 (칸이 없을 때)', () => {
		const r = runRecordFromFiles(
			{
				id: 'tc-a',
				result: { format: RESULT_FORMAT, tc: 'a.xlsx', steps: [{ key: 'Settings!31', status: 'fail' }] },
				progress: null
			},
			{ source: 'cli' }
		);
		expect(r?.steps[0]).toMatchObject({ sheet: 'Settings', row: 31, explanation: '', clauses: [], trail: [] });
	});
});

describe('조각', () => {
	it('isRunId', () => {
		expect(isRunId('tc-2026-12-02T01-00-00')).toBe(true);
		expect(isRunId('tc-../x')).toBe(false);
		expect(isRunId('auto-1')).toBe(false);
	});

	it('toIso: 날짜·문자열 → ISO, 이상하면 null', () => {
		expect(toIso(new Date('2026-12-02T00:00:00Z'))).toBe('2026-12-02T00:00:00.000Z');
		expect(toIso('2026-12-02 09:00:00+09')).toBe('2026-12-02T00:00:00.000Z');
		expect(toIso('아님')).toBeNull();
		expect(toIso(null)).toBeNull();
	});

	it('firstLine', () => {
		expect(firstLine('첫 줄\n둘째')).toBe('첫 줄');
		expect(firstLine(null)).toBe('');
	});
});
