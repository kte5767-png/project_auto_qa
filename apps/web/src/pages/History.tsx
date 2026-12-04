import { useEffect, useState } from 'react';
import { CROSS_CHIP } from '../cross';
import { api, circled, duration, when } from '../api';
import type { DbStatus, RunSummary, StepChange, StepHistoryEntry } from '../api';
import { go } from '../App';
import { agreeText, blockedLayers, changeKind, summarizeChanges, transitionText } from '../history';
import { Chip, Deco, DistBar, SectionTitle } from '../ui';

const TARGET: Record<string, string> = { browser: '브라우저', device: 'TV' };
const SOURCE: Record<string, string> = { web: '웹', cli: '명령줄' };
const RUN_STATUS: Record<string, string> = { running: '실행 중', done: '완료', stopped: '중지됨' };

function DbCard({ db }: { db: DbStatus | null }) {
	if (db === null) return <div className="card small muted">DB 상태 확인 중…</div>;
	if (!db.enabled)
		return (
			<div className="card">
				<b style={{ color: 'var(--navy)' }}>결과·이력 DB가 꺼져 있습니다</b>
				<p className="small muted" style={{ lineHeight: 1.7, marginBottom: 0 }}>
					저장소 루트 <code>.env</code>에 <code>DATABASE_URL</code>을 넣고 웹 화면을 다시 켜세요. PostgreSQL
					서버는 <code>pnpm db:up</code>(Docker)으로 띄우고{' '}
					<code>postgresql://autoqa:autoqa@localhost:5432/autoqa</code>, Docker가 없으면{' '}
					<code>pglite:./.data/pglite</code>(같은 PostgreSQL 엔진을 내장)를 씁니다. 지금은 결과가 실행 폴더
					파일에만 있습니다.
				</p>
			</div>
		);
	if (!db.connected)
		return (
			<div className="card">
				<span className="chip fail">DB 연결 안 됨</span>
				<span className="small muted" style={{ marginLeft: 10 }}>
					{db.error ?? '잠시 뒤 다시 연결합니다'} — 검수와 결과 파일은 그대로 됩니다
				</span>
			</div>
		);
	return (
		<div className="card row between" style={{ flexWrap: 'wrap' }}>
			<div className="row">
				<span className="chip pass">● {db.kind === 'pglite' ? '내장 PostgreSQL' : 'PostgreSQL'} 연결됨</span>
				<b style={{ color: 'var(--navy)' }}>{db.where}</b>
				<span className="small muted">{(db.version ?? '').split(' on ')[0]}</span>
			</div>
			<div className="small">
				저장된 실행 <b>{db.runs}</b>개 · 단계 판정 <b>{db.steps}</b>개
				{db.lastAt !== null && <span className="muted"> · 마지막 실행 {when(db.lastAt)}</span>}
			</div>
		</div>
	);
}

function StepHistory({ stepKey }: { stepKey: string }) {
	const [rows, setRows] = useState<StepHistoryEntry[] | null>(null);
	useEffect(() => {
		setRows(null);
		if (stepKey.trim() === '') return;
		api.stepHistory(stepKey.trim())
			.then(setRows)
			.catch(() => setRows([]));
	}, [stepKey]);
	if (stepKey.trim() === '') return <div className="empty">단계(예: Search!23)를 고르거나 입력하세요.</div>;
	if (rows === null) return <div className="empty">불러오는 중…</div>;
	if (rows.length === 0) return <div className="empty">이 단계의 저장된 판정이 없습니다.</div>;
	return (
		<table>
			<thead>
				<tr>
					<th>실행 일시</th>
					<th>TC 파일</th>
					<th>대상</th>
					<th>판정</th>
					<th>막힌 곳 · 설명</th>
				</tr>
			</thead>
			<tbody>
				{rows.map((r) => (
					<tr key={r.runId} className="click" onClick={() => go(`/result/${r.runId}`)}>
						<td className="small">{when(r.startedAt)}</td>
						<td className="small">{r.tcFile}</td>
						<td className="small muted">{TARGET[r.target] ?? r.target}</td>
						<td>
							<Chip status={r.status} />
							{r.cross !== undefined && r.cross !== null && (
								<span className={`chip ${CROSS_CHIP[r.cross].cls}`} style={{ marginLeft: 4 }}>
									{CROSS_CHIP[r.cross].text}
								</span>
							)}
						</td>
						<td className="small muted">
							{r.layer !== null && r.layer !== 'Pass' && r.layer !== 'Fail' && <b>{r.layer} · </b>}
							{r.explanation === '' ? '이슈 없음' : r.explanation}
						</td>
					</tr>
				))}
			</tbody>
		</table>
	);
}

export function History() {
	const [db, setDb] = useState<DbStatus | null>(null);
	const [runs, setRuns] = useState<RunSummary[] | null>(null);
	const [sel, setSel] = useState<string | null>(null);
	const [changes, setChanges] = useState<StepChange[] | null>(null);
	const [stepKey, setStepKey] = useState('');
	const [onlyChanged, setOnlyChanged] = useState(true);

	useEffect(() => {
		api.db()
			.then(setDb)
			.catch(() => setDb(null));
		api.historyRuns(100)
			.then((list) => {
				setRuns(list);
				setSel((cur) => cur ?? list.find((r) => r.status === 'done')?.id ?? list[0]?.id ?? null);
			})
			.catch(() => setRuns([]));
	}, []);

	useEffect(() => {
		setChanges(null);
		if (sel === null) return;
		api.changes(sel)
			.then((c) => {
				setChanges(c);
				const first = c.find((x) => changeKind(x) === 'changed') ?? c[0];
				if (first !== undefined) setStepKey((cur) => (cur === '' ? first.key : cur));
			})
			.catch(() => setChanges([]));
	}, [sel]);

	const run = runs?.find((r) => r.id === sel) ?? null;
	const summary = changes === null ? null : summarizeChanges(changes);
	const shown = (changes ?? []).filter((c) => !onlyChanged || changeKind(c) === 'changed');

	return (
		<main className="page">
			<Deco />
			<div className="hero">
				<div>
					<div className="eyebrow">RESULT HISTORY · POSTGRESQL</div>
					<h1>검수 이력</h1>
					<p className="sub">
						검수가 끝날 때마다 단계별 P/F·이유·리모컨 경로를 DB에 저장하고, 실행끼리 판정이 어떻게
						바뀌었는지 비교합니다.
					</p>
				</div>
			</div>

			<DbCard db={db} />

			<div className="grid2" style={{ gridTemplateColumns: '1fr 420px' }}>
				<div>
					<SectionTitle aside="최근부터 · DB에서 읽음">실행 기록</SectionTitle>
					<div className="card" style={{ padding: 0 }}>
						{runs === null && <div className="empty">불러오는 중…</div>}
						{runs !== null && runs.length === 0 && <div className="empty">저장된 실행이 없습니다.</div>}
						{runs !== null && runs.length > 0 && (
							<table>
								<thead>
									<tr>
										<th>실행 일시</th>
										<th>TC 파일 · 시트</th>
										<th style={{ width: 200 }}>통과 / 실패 / 확인 필요</th>
										<th>상태</th>
									</tr>
								</thead>
								<tbody>
									{runs.map((r) => (
										<tr
											key={r.id}
											className="click"
											onClick={() => setSel(r.id)}
											style={r.id === sel ? { background: 'var(--light)' } : undefined}
										>
											<td className="small">
												{when(r.startedAt)}
												<div className="muted">
													{TARGET[r.target] ?? r.target} · {SOURCE[r.source] ?? r.source}
												</div>
											</td>
											<td>
												<b className="small">{r.tcFile}</b>
												<div className="small muted">
													{r.sheets.join(', ') || '-'} · {r.planned}단계
												</div>
												{agreeText(r.score) !== null && (
													<div className="small" style={{ color: 'var(--blue)' }}>
														{agreeText(r.score)}
													</div>
												)}
												{r.cross !== undefined && r.cross !== null && r.cross.connected && (
													<div className="small muted">
														로컬 AI 교차 확인 일치 {r.cross.agree} · 불일치{' '}
														{r.cross.disagree}
														{r.cross.onDisagree === 'review' ? ' (일치 시에만 확정)' : ''}
													</div>
												)}
											</td>
											<td>
												<div className="small" style={{ marginBottom: 4 }}>
													<b style={{ color: 'var(--pass)' }}>{r.counts.pass}</b> /{' '}
													<b style={{ color: 'var(--fail)' }}>{r.counts.fail}</b> /{' '}
													<b style={{ color: 'var(--review)' }}>{r.counts['needs-review']}</b>
													<span className="muted"> · 미실행 {r.counts['not-run']}</span>
												</div>
												<DistBar c={r.counts} total={r.planned} />
											</td>
											<td>
												<span
													className={`chip ${r.status === 'done' ? 'pass' : r.status === 'running' ? 'running' : 'not-run'}`}
												>
													{RUN_STATUS[r.status] ?? r.status}
													{r.status === 'done' && ` · ${duration(r.durationMs)}`}
												</span>
											</td>
										</tr>
									))}
								</tbody>
							</table>
						)}
					</div>
				</div>

				<div>
					<SectionTitle aside={run === null ? undefined : when(run.startedAt)}>직전 실행 대비</SectionTitle>
					<div className="card">
						{run === null && <div className="empty">실행을 고르세요.</div>}
						{run !== null && summary === null && <div className="small muted">불러오는 중…</div>}
						{run !== null && summary !== null && (
							<>
								<div className="row" style={{ flexWrap: 'wrap', gap: 8 }}>
									<span className="chip running">바뀜 {summary.changed}</span>
									<span className="chip pass">같음 {summary.same}</span>
									<span className="chip not-run">처음 {summary.first}</span>
								</div>
								<p className="small muted" style={{ lineHeight: 1.6 }}>
									단계마다 같은 단계(시트!행)를 가진 바로 앞의 끝난 실행과 비교합니다.
									{summary.transitions.length > 0 &&
										` ${summary.transitions.map(transitionText).join(' · ')}`}
								</p>
								{blockedLayers(run.layers).length > 0 && (
									<div className="small" style={{ marginBottom: 10 }}>
										<b style={{ color: 'var(--navy)' }}>막힌 곳 (층별)</b>
										<div className="row" style={{ flexWrap: 'wrap', gap: 6, marginTop: 6 }}>
											{blockedLayers(run.layers).map(([l, n]) => (
												<span key={l} className="chip waiting">
													{l} {n}
												</span>
											))}
										</div>
									</div>
								)}
								<label className="small row" style={{ gap: 6, margin: '8px 0' }}>
									<input
										type="checkbox"
										checked={onlyChanged}
										onChange={(e) => setOnlyChanged(e.target.checked)}
									/>
									바뀐 단계만
								</label>
								<div style={{ maxHeight: 420, overflow: 'auto', margin: '0 -20px -20px' }}>
									{shown.length === 0 && <div className="empty">바뀐 단계가 없습니다.</div>}
									{shown.map((c) => (
										<div
											key={c.key}
											className={`failitem${c.key === stepKey ? ' sel' : ''}`}
											onClick={() => setStepKey(c.key)}
										>
											<div className="row between">
												<b className="small">
													{c.screen} {circled(c.callout)} {c.title ?? ''}
												</b>
												<span className="small muted">{c.key}</span>
											</div>
											<div className="row small" style={{ marginTop: 6 }}>
												{c.before === null ? (
													<span className="muted">처음</span>
												) : (
													<Chip status={c.before} />
												)}
												<span className="muted">→</span>
												<Chip status={c.after} />
												{c.previousAt !== null && (
													<span className="muted">
														앞 실행 {when(c.previousAt)} · {c.previousTcFile}
													</span>
												)}
											</div>
										</div>
									))}
								</div>
							</>
						)}
					</div>
					{run !== null && (
						<div className="row" style={{ marginTop: 12, justifyContent: 'flex-end' }}>
							<a className="btn small" href={`#/result/${run.id}`}>
								이 실행 결과 보기 →
							</a>
						</div>
					)}
				</div>
			</div>

			<SectionTitle
				aside={
					<input
						value={stepKey}
						placeholder="Search!23"
						onChange={(e) => setStepKey(e.target.value)}
						style={{ padding: '4px 8px', border: '1px solid var(--line)', borderRadius: 6, width: 140 }}
					/>
				}
			>
				단계 이력
			</SectionTitle>
			<div className="card" style={{ padding: 0 }}>
				<StepHistory stepKey={stepKey} />
			</div>
		</main>
	);
}
