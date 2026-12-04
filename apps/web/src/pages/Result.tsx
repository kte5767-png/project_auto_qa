import { useEffect, useRef, useState } from 'react';
import { KEY_LABEL, STATUS_LABEL, api, counts, duration, finalStatus, labelOf, runMs, when } from '../api';
import type { Run, Step, StepHistoryEntry, StepStatus } from '../api';
import { go } from '../App';
import { aiText, aiWork, crossFor, isReviewOpinion, itemRelation, runCrossText, stepCrossChip } from '../cross';
import { reviewGuide } from '../review';
import type { ReviewGuide } from '../review';
import { Chip, Deco, DistBar, SectionTitle } from '../ui';

const ORACLE: Record<string, string> = { code: '코드', ai: 'AI', none: '확인 안 함' };

function verdictText(v: Step['results'][number]['verdict']): string {
	if (v === 'pass') return '통과';
	if (v === 'fail') return '실패';
	if (v === 'needs-review') return '확인 필요';
	return '-';
}

export function Result({ id, step: wanted = null }: { id: string | null; step?: string | null }) {
	const [run, setRun] = useState<Run | null>(null);
	const [error, setError] = useState<string | null>(null);
	const [sel, setSel] = useState<string | null>(null);
	/** 단계를 골라 열었으면(검수 중 화면에서 누른 단계) 단계 상세로 내려간다 */
	const detail = useRef<HTMLDivElement>(null);

	useEffect(() => {
		const load = async (): Promise<void> => {
			let target = id;
			if (target === null) {
				const runs = await api.runs();
				target = (runs.find((r) => r.finished) ?? runs[0])?.id ?? null;
			}
			if (target === null) {
				setError('아직 결과가 없습니다. 새 검수를 시작하세요.');
				return;
			}
			const r = await api.run(target);
			setRun(r);
			const first =
				r.steps.find((s) => s.key === wanted) ??
				r.steps.find((s) => s.status === 'fail') ??
				r.steps.find((s) => s.status === 'needs-review') ??
				r.steps[0];
			setSel(first?.key ?? null);
		};
		load().catch((e: unknown) => setError(String(e)));
	}, [id, wanted]);
	useEffect(() => {
		if (run !== null && wanted !== null) detail.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
	}, [run, wanted]);

	if (error !== null)
		return (
			<main className="page">
				<div className="card empty">{error}</div>
			</main>
		);
	if (run === null) return <main className="page">불러오는 중…</main>;

	const label = (s: Step): string => labelOf(run, s);
	const finals = run.steps.map((s) => ({ ...s, status: finalStatus(run, s) }));
	const c = counts(finals);
	const total = run.steps.length;
	const reviews = run.steps.filter((s) => s.status === 'needs-review');
	const fails = finals.filter((s) => s.status === 'fail');
	const idx = Math.max(
		0,
		run.steps.findIndex((s) => s.key === sel)
	);
	const step = run.steps[idx];
	const pct = (n: number): string => (total === 0 ? '0' : ((n / total) * 100).toFixed(1));

	const stat = (cls: StepStatus, label: string, icon: string, n: number, note: string) => (
		<div className={`stat white ${cls === 'needs-review' ? 'review' : cls === 'not-run' ? 'notrun' : cls}`}>
			<div className="label">
				{label}
				<span className={`icon c-${cls}`}>{icon}</span>
			</div>
			<div className="value">
				{n}
				<small>건</small>
			</div>
			<div className="note">{note}</div>
		</div>
	);

	return (
		<main className="page">
			<Deco />
			<div className="hero">
				<div>
					<div className="eyebrow">QA REPORT</div>
					<h1>검수 결과</h1>
					<p className="sub">
						<b style={{ color: 'var(--navy)' }}>{run.tc}</b> · {when(run.startedAt)} · 소요{' '}
						{duration(runMs(run))} · 브라우저 · {run.url}
					</p>
					{run.storedIn !== undefined && run.storedIn !== null && (
						<p className="small" style={{ margin: '6px 0 0' }}>
							<span className="chip pass">DB 저장</span>{' '}
							<span className="muted">
								{run.storedIn}에서 읽은 결과 ·{' '}
								<a href="#/history" style={{ color: 'var(--blue)' }}>
									이력에서 지난 실행과 비교
								</a>
							</span>
						</p>
					)}
					{run.cross !== undefined && run.cross !== null && (
						<p className="small" style={{ margin: '6px 0 0' }}>
							<span className={`chip ${run.cross.connected ? 'running' : 'waiting'}`}>
								로컬 AI 교차 확인
							</span>{' '}
							<span className="muted">{runCrossText(run.cross)}</span>
						</p>
					)}
				</div>
				<div className="actions">
					<a className="btn" href="#/new">
						↻ 다시 검수
					</a>
					<a className="btn" href={api.reportUrl(run.id)}>
						⬇ 결과 보고서 (캡처 포함)
					</a>
					<a className="btn primary" href={api.tcUrl(run.id)}>
						⬇ 결과 TC 엑셀 내려받기
					</a>
				</div>
			</div>

			<AiWorkCard run={run} onPick={setSel} />

			<div className="stats">
				{stat('pass', '통과', '✓', c.pass, `${pct(c.pass)}% · 전체 ${total}단계`)}
				{stat('fail', '실패', '✕', c.fail, `${pct(c.fail)}% · TC에 Failed + 이유 기록`)}
				{stat('needs-review', '확인 필요', '!', c['needs-review'], 'TC에 Passed + [확인 필요] 표시')}
				{stat('not-run', '미실행', '–', c['not-run'], '진입 경로·데이터 없음 등 (빈칸)')}
			</div>
			<div className="card row" style={{ marginTop: 14, padding: '12px 18px' }}>
				<b className="small" style={{ whiteSpace: 'nowrap', color: 'var(--navy)' }}>
					전체 판정 분포
				</b>
				<div style={{ flex: 1 }}>
					<DistBar c={c} total={total} />
				</div>
				<span className="small muted" style={{ whiteSpace: 'nowrap' }}>
					확인 필요 {reviews.length}건 · 캡처·이유·확인 방법은 결과 보고서에
				</span>
			</div>

			<div className="grid2">
				<div>
					<SectionTitle aside="자동 판정이 애매한 항목이에요">확인 필요 목록</SectionTitle>
					{reviews.length === 0 && <div className="card empty">확인할 항목이 없습니다.</div>}
					{reviews.map((s) => {
						// 사람이 예/아니요를 고르게 하지 않고, 캡처와 함께 이유·자동 QA가 확인한 방법을 건넨다
						const g = reviewGuide(s);
						const shot = g.captures[0];
						return (
							<div
								key={s.key}
								className={`card rcard ${s.key === sel ? 'sel' : ''}`}
								style={{ cursor: 'pointer' }}
								onClick={() => setSel(s.key)}
							>
								<div style={{ flex: 1 }}>
									<div className="row">
										<span className="tag">{s.key}</span>
										<b>{label(s)}</b>
										<Chip status="needs-review" />
									</div>
									<ul className="small reason" style={{ margin: '6px 0 0', paddingLeft: 18 }}>
										{g.reasons.map((r, i) => (
											<li key={i}>{r}</li>
										))}
									</ul>
									{(s.cross?.items ?? []).filter(isReviewOpinion).map((i, n) => (
										<div key={n} className="small" style={{ marginTop: 4 }}>
											<span className="chip running">로컬 AI 의견</span> {i.clause} —{' '}
											{aiText(i.ai)}
											{i.ai !== null && i.ai.reason !== '' && (
												<span className="muted"> · {i.ai.reason}</span>
											)}
										</div>
									))}
									<div className="small muted" style={{ marginTop: 6 }}>
										{g.method[0]} · 단계 상세에서 확인 방법 보기
									</div>
								</div>
								{shot !== undefined && (
									<img
										src={api.fileUrl(run.id, shot.name)}
										alt={shot.caption}
										style={{ width: 160, borderRadius: 6, alignSelf: 'center' }}
									/>
								)}
							</div>
						);
					})}
				</div>
				<div>
					<SectionTitle>전체 단계</SectionTitle>
					<div className="card">
						<div className="cells">
							{finals.map((s, i) => (
								<button
									key={s.key}
									className={`c-${s.status} ${s.key === sel ? 'sel' : ''}`}
									title={`${s.key} ${label(s)}`}
									onClick={() => setSel(s.key)}
								>
									{i + 1}
								</button>
							))}
						</div>
						<div className="legend">
							<span>
								<i className="c-pass" />
								통과
							</span>
							<span>
								<i className="c-fail" />
								실패
							</span>
							<span>
								<i className="c-needs-review" />
								확인 필요
							</span>
							<span>
								<i className="c-not-run" />
								미실행
							</span>
						</div>
					</div>
					<SectionTitle>실패 항목</SectionTitle>
					<div className="card" style={{ padding: 0 }}>
						{fails.length === 0 && <div className="empty small">실패한 단계가 없습니다.</div>}
						{fails.map((s) => (
							<div
								key={s.key}
								className={`failitem ${s.key === sel ? 'sel' : ''}`}
								onClick={() => setSel(s.key)}
							>
								<div className="row">
									<span className="tag">{s.key}</span>
									<b className="small">{label(s)}</b>
								</div>
								<div className="r">{s.explanation.split('\n')[0]}</div>
							</div>
						))}
					</div>
				</div>
			</div>

			<div ref={detail} />
			{step !== undefined && (
				<>
					<SectionTitle
						aside={
							<span className="row">
								<button
									className="btn small"
									disabled={idx === 0}
									onClick={() => setSel(run.steps[idx - 1]?.key ?? null)}
								>
									‹ 이전
								</button>
								<button
									className="btn small"
									disabled={idx >= run.steps.length - 1}
									onClick={() => setSel(run.steps[idx + 1]?.key ?? null)}
								>
									다음 ›
								</button>
							</span>
						}
					>
						단계 상세
					</SectionTitle>
					<div className="card">
						<div className="detail-head">
							<span className="tag">{step.key}</span>
							<h2>{label(step)}</h2>
							<Chip status={finalStatus(run, step)} />
							{step.cross !== undefined && (
								<span
									className={`chip ${stepCrossChip(step.cross).cls}`}
									title={`로컬 AI ${step.cross.model}`}
								>
									{stepCrossChip(step.cross).text}
								</span>
							)}
							<span className="small muted" style={{ marginLeft: 'auto' }}>
								{step.tcId ?? ''} · {duration(step.ms)}
							</span>
						</div>
						<div className="grid2" style={{ marginTop: 16 }}>
							<div>
								<div
									className="small"
									style={{ fontWeight: 700, color: 'var(--navy)', marginBottom: 8 }}
								>
									앱 캡처 (목표 위치에 도착한 순간)
								</div>
								<div className="screen">
									{step.screenshot !== null ? (
										<img src={api.fileUrl(run.id, step.screenshot)} alt="앱 캡처" />
									) : (
										<span>캡처 없음 (실행하지 않은 단계)</span>
									)}
								</div>
								<div
									className="small"
									style={{ fontWeight: 700, color: 'var(--navy)', margin: '18px 0 8px' }}
								>
									조건별 판정 (TC 기대 결과를 조건으로 나눔)
								</div>
								<table>
									<thead>
										<tr>
											<th>조건 (TC 기대 결과)</th>
											<th>방법</th>
											<th>판정</th>
											{step.cross !== undefined && <th>로컬 AI</th>}
											<th>근거</th>
										</tr>
									</thead>
									<tbody>
										{step.results.map((r, i) => (
											<tr key={i} className={r.verdict === 'fail' ? 'bad' : ''}>
												<td className="small">{r.clause}</td>
												<td className="small muted" style={{ whiteSpace: 'nowrap' }}>
													{ORACLE[r.oracle] ?? r.oracle}
												</td>
												<td
													className={`small verdict-${r.verdict ?? 'none'}`}
													style={{ whiteSpace: 'nowrap' }}
												>
													{verdictText(r.verdict)}
												</td>
												{step.cross !== undefined && <AiCell item={crossFor(step.cross, r)} />}
												<td className="small muted">{r.explanation}</td>
											</tr>
										))}
										{step.results.length === 0 && (
											<tr>
												<td colSpan={step.cross === undefined ? 4 : 5} className="small muted">
													판정한 조건이 없습니다
												</td>
											</tr>
										)}
									</tbody>
								</table>
							</div>
							<div>
								<div className="card" style={{ background: 'var(--light)', border: 0 }}>
									<b style={{ color: 'var(--navy)' }}>판정 설명 (TC Issue Detail에 기록)</b>
									<p className="small" style={{ whiteSpace: 'pre-wrap', lineHeight: 1.6 }}>
										{step.explanation === ''
											? '이슈 없음 — 통과한 단계는 Issue Detail을 비웁니다'
											: step.explanation}
									</p>
									<div className="small muted">판정 근거: {step.basis}</div>
								</div>
								{step.status === 'needs-review' && <Guide g={reviewGuide(step)} runId={run.id} />}
								{step.cross !== undefined && <CrossCard cross={step.cross} />}
								<PastVerdicts stepKey={step.key} runId={run.id} />
								<div className="card" style={{ marginTop: 14 }}>
									<b style={{ color: 'var(--navy)' }}>리모컨 입력 경로</b>
									<div className="keys" style={{ marginTop: 10 }}>
										{step.trail
											.filter((t) => t.key !== null || t.action !== undefined)
											.slice(0, 40)
											.map((t, i) => (
												<span key={i} className="key dim" title={t.focus}>
													{t.action ?? KEY_LABEL[t.key ?? ''] ?? t.key}
												</span>
											))}
									</div>
									<div className="small muted" style={{ marginTop: 10 }}>
										TC 원본의 {step.sheet} 시트 {step.row}행에 기록 · 키에 마우스를 올리면 그때
										포커스가 보입니다
									</div>
								</div>
								<button className="btn small" style={{ marginTop: 14 }} onClick={() => go('/live')}>
									실행 화면으로
								</button>
							</div>
						</div>
					</div>
				</>
			)}
		</main>
	);
}

/** 확인 필요 단계: 사람이 예/아니요를 고르는 대신, 이유와 자동 QA가 확인한 방법을 캡처와 함께 보여 준다 */
function Guide({ g, runId }: { g: ReviewGuide; runId: string }) {
	const [missing, setMissing] = useState<string[]>([]);
	const list = (title: string, items: string[]) =>
		items.length === 0 ? null : (
			<>
				<div className="small" style={{ fontWeight: 700, color: 'var(--navy)', margin: '12px 0 4px' }}>
					{title}
				</div>
				<ul className="small" style={{ margin: 0, paddingLeft: 18, lineHeight: 1.6 }}>
					{items.map((t, i) => (
						<li key={i}>{t}</li>
					))}
				</ul>
			</>
		);
	// 단계 캡처는 위에 있으므로 OK 전후 캡처만 (없는 파일은 숨김)
	const extra = g.captures.slice(1).filter((c) => !missing.includes(c.name));
	return (
		<div className="card" style={{ marginTop: 14 }}>
			<b style={{ color: 'var(--navy)' }}>확인 안내</b>
			{list('이유', g.reasons)}
			{list('자동 QA가 확인한 방법', g.method)}
			{list('직접 확인하려면', g.tryThis)}
			{extra.length > 0 && (
				<div className="row" style={{ marginTop: 12, gap: 10, alignItems: 'flex-start' }}>
					{extra.map((c) => (
						<figure key={c.name} style={{ margin: 0, flex: 1 }}>
							<img
								src={api.fileUrl(runId, c.name)}
								alt={c.caption}
								style={{ width: '100%', borderRadius: 6 }}
								onError={() => setMissing((m) => [...m, c.name])}
							/>
							<figcaption className="small muted">{c.caption}</figcaption>
						</figure>
					))}
				</div>
			)}
		</div>
	);
}

/** 이 단계(시트!행)의 지난 판정 (결과·이력 DB). DB가 없거나 지난 실행이 없으면 보이지 않는다 */
const RELATION: Record<ReturnType<typeof itemRelation>, string> = {
	agree: '일치',
	disagree: '불일치',
	opinion: 'AI 의견 (코드가 정하지 못한 조건 · 확정 안 함)',
	unknown: '판단 불가'
};

/**
 * 로컬 AI가 이 실행에서 한 일 (결과 맨 위). 판정은 코드가 했고, AI는 같은 화면을 따로 보고 일치 여부와
 * 확인 필요 조건에 대한 의견을 냈다 (AI 혼자 Pass 확정 없음)
 */
function AiWorkCard({ run, onPick }: { run: Run; onPick: (key: string) => void }) {
	const w = aiWork(run.steps, run.cross);
	if (!w.enabled)
		return (
			<div className="card small" style={{ margin: '14px 0', padding: '12px 18px' }}>
				<b style={{ color: 'var(--navy)' }}>로컬 AI</b>{' '}
				<span className="muted">
					이 실행은 로컬 AI 교차 확인을 끈 채 돌았습니다 · 새 검수에서 &quot;로컬 AI 교차 확인&quot;을 켜면
					확인 필요 단계에 AI 의견이 붙습니다
				</span>
			</div>
		);
	return (
		<div className="card" style={{ margin: '14px 0', padding: '14px 18px' }}>
			<div className="row" style={{ flexWrap: 'wrap', gap: 8 }}>
				<b style={{ color: 'var(--navy)' }}>로컬 AI가 한 일</b>
				<span className={`chip ${w.connected ? 'running' : 'waiting'}`}>
					{w.connected ? `${w.model ?? ''} · 이 PC 안에서만` : '연결 안 됨 · 건너뜀'}
				</span>
			</div>
			{!w.connected ? (
				<div className="small muted" style={{ marginTop: 6 }}>
					{w.error ?? '로컬 AI(Ollama)에 연결하지 못해 묻지 않았습니다'} · 판정은 코드대로입니다
				</div>
			) : (
				<>
					<div className="small" style={{ marginTop: 8 }}>
						조건 {w.asked}/{w.planned}개를 화면 캡처와 함께 따로 물었습니다 — 코드와 일치 <b>{w.agree}</b> ·
						불일치 <b className={w.disagree > 0 ? 'verdict-fail' : ''}>{w.disagree}</b> · 확인 필요 조건
						의견 <b>{w.opinions.length}</b> · 판단 불가 {w.uncertain}
						{w.changed.length > 0 && <> · 불일치라 확인 필요로 바꾼 단계 {w.changed.join(', ')}</>}
					</div>
					{w.opinions.length > 0 && (
						<ul className="small" style={{ margin: '8px 0 0', paddingLeft: 18, lineHeight: 1.6 }}>
							{w.opinions.map((o, n) => (
								<li key={n}>
									<a
										href="#"
										style={{ color: 'var(--blue)' }}
										onClick={(e) => {
											e.preventDefault();
											onPick(o.key);
										}}
									>
										{o.key}
									</a>{' '}
									<b>{o.clause}</b> — AI {o.text}
									{o.reason !== '' && <span className="muted"> · {o.reason}</span>}
								</li>
							))}
						</ul>
					)}
					{w.notAsked.length > 0 && (
						<div className="small muted" style={{ marginTop: 8 }}>
							확인 필요지만 AI에 묻지 않은 조건 {w.notAsked.length}개:
							<ul style={{ margin: '4px 0 0', paddingLeft: 18, lineHeight: 1.6 }}>
								{w.notAsked.map((n, k) => (
									<li key={k}>
										{n.key} <b>{n.clause}</b> — {n.reason}
									</li>
								))}
							</ul>
						</div>
					)}
					<div className="small muted" style={{ marginTop: 6 }}>
						AI 의견은 참고용입니다. 확인 필요 단계는 AI가 통과로 봐도 확인 필요로 남깁니다 · 의견은 결과 TC
						엑셀 이유 칸에도 [로컬 AI 의견]으로 적었습니다
					</div>
				</>
			)}
		</div>
	);
}

/** 단계의 코드·AI 교차 확인: 조건마다 코드 판정, 로컬 AI 답과 근거 */
function CrossCard({ cross }: { cross: NonNullable<Step['cross']> }) {
	return (
		<div className="card" style={{ marginTop: 14 }}>
			<b style={{ color: 'var(--navy)' }}>코드·AI 교차 확인</b>{' '}
			<span className={`chip ${stepCrossChip(cross).cls}`}>{stepCrossChip(cross).text}</span>
			<div className="small muted" style={{ marginTop: 6 }}>
				이 PC의 로컬 모델 {cross.model}에 화면 캡처와 조건만 따로 물었습니다 (코드 설명은 주지 않음)
				{cross.changed ? ' · 불일치라 확인 필요로 바꿨습니다' : ' · TC 판정은 코드대로입니다'}
			</div>
			<ul className="small" style={{ margin: '8px 0 0', paddingLeft: 18, lineHeight: 1.6 }}>
				{cross.items.map((i, n) => (
					<li key={n}>
						<b>{i.clause}</b> — 코드 {verdictText(i.code)}, 로컬 AI {aiText(i.ai)} ·{' '}
						{RELATION[itemRelation(i)]}
						{i.ai !== null && (i.ai.reason !== '' || i.ai.error !== null) && (
							<div className="muted">{i.ai.reason !== '' ? i.ai.reason : i.ai.error}</div>
						)}
					</li>
				))}
			</ul>
		</div>
	);
}

/** 조건 표의 로컬 AI 칸: 답과 신뢰도, 근거는 마우스를 올리면 */
function AiCell({ item }: { item: ReturnType<typeof crossFor> }) {
	if (item === null)
		return (
			<td className="small muted" style={{ whiteSpace: 'nowrap' }}>
				-
			</td>
		);
	const rel = itemRelation(item);
	const mark = rel === 'agree' ? ' ✓' : rel === 'disagree' ? ' ≠' : rel === 'opinion' ? ' (의견)' : '';
	return (
		<td
			className={`small ${rel === 'disagree' ? 'verdict-fail' : 'muted'}`}
			style={{ whiteSpace: 'nowrap' }}
			title={item.ai?.reason ?? item.ai?.error ?? ''}
		>
			{aiText(item.ai)}
			{mark}
		</td>
	);
}

function PastVerdicts({ stepKey, runId }: { stepKey: string; runId: string }) {
	const [rows, setRows] = useState<StepHistoryEntry[]>([]);
	useEffect(() => {
		setRows([]);
		api.stepHistory(stepKey, 12)
			.then(setRows)
			.catch(() => setRows([]));
	}, [stepKey]);
	const past = rows.filter((r) => r.runId !== runId);
	if (past.length === 0) return null;
	return (
		<div className="card" style={{ marginTop: 14 }}>
			<b style={{ color: 'var(--navy)' }}>이 단계의 지난 판정</b>
			<span className="small muted"> · 결과·이력 DB, 최근부터</span>
			<div className="row" style={{ flexWrap: 'wrap', gap: 6, marginTop: 10 }}>
				{past.map((r) => (
					<a
						key={r.runId}
						href={`#/result/${r.runId}`}
						title={`${when(r.startedAt)} · ${r.tcFile}${r.explanation === '' ? '' : ` · ${r.explanation}`}`}
						style={{ textDecoration: 'none' }}
					>
						<span className={`chip ${r.status}`}>
							{when(r.startedAt).slice(5)} {STATUS_LABEL[r.status]}
						</span>
					</a>
				))}
			</div>
		</div>
	);
}
