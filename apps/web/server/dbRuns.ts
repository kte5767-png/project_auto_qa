/**
 * DB에 저장된 실행 → 결과 화면이 쓰는 모양 (순수 함수). 실행 폴더 파일(result.json)과 같은 모양으로 맞춘다.
 */
import type { RunRecord } from '@auto-qa/db';
import type { Run, Step } from '../src/api';

export function runFromRecord(r: RunRecord): Run & { source: string; target: string; status: string } {
	return {
		id: r.id,
		tc: r.tcFile,
		...(r.tcPath === null ? {} : { tcPath: r.tcPath }),
		url: r.url,
		startedAt: r.startedAt,
		updatedAt: r.finishedAt ?? r.startedAt,
		finished: r.status !== 'running',
		current: null,
		planned: r.planned,
		steps: r.steps.map((s): Step => ({
			key: s.key,
			sheet: s.sheet,
			row: s.row,
			tcId: s.tcId,
			title: s.title,
			screen: s.screen,
			callout: s.callout,
			status: s.status,
			explanation: s.explanation,
			basis: s.basis,
			results: s.clauses as Step['results'],
			trail: s.trail as Step['trail'],
			screenshot: s.screenshot,
			ms: s.ms,
			...(s.shots === null ? {} : { shots: s.shots }),
			...(s.cross === null ? {} : { cross: s.cross as Step['cross'] })
		})),
		stage: 'done',
		stopped: r.status === 'stopped',
		...(r.exitCode === null ? {} : { exitCode: r.exitCode }),
		cross: r.cross,
		source: r.source,
		target: r.target,
		status: r.status
	};
}
