import { useEffect, useState } from 'react';
import { api } from '../api';
import type { AutoStatus, ReviewScreen, Settings } from '../api';
import { makeBlocker, pathLine, reviewState, reviewSummary } from '../autoProfile';
import type { StreamState } from '../live';

/** 자동 프로필 만들기 상태: 만드는 동안은 서버가 실시간으로 밀어 주는 live 상태가 바뀔 때마다 다시 읽는다 */
function useAutoStatus(id: string | null, stream: StreamState): AutoStatus | null {
	const [status, setStatus] = useState<AutoStatus | null>(null);
	const live = stream.live;
	const mine = live?.kind === 'auto' && live.runId === id;
	const running = mine && live.running;
	useEffect(() => {
		if (id === null || id === '') {
			setStatus(null);
			return;
		}
		let alive = true;
		api.autoStatus(id)
			.then((r) => alive && setStatus(r))
			.catch(() => alive && setStatus(null));
		return () => {
			alive = false;
		};
	}, [id, running]);
	return status === null ? null : { ...status, running: running || (status.running && mine) };
}

function ScreenRow({ s }: { s: ReviewScreen }) {
	const [open, setOpen] = useState(false);
	const missing = s.callouts.filter((c) => c.selector === null);
	return (
		<>
			<tr onClick={() => setOpen(!open)} style={{ cursor: 'pointer' }}>
				<td>
					<b>{s.screen}</b>
				</td>
				<td>
					<span className="chip">{s.source}</span>
				</td>
				<td className="small">{pathLine(s)}</td>
				<td className="small">
					{s.detect === null ? (
						<span style={{ color: 'var(--fail)' }}>정하지 못함</span>
					) : (
						<code>{s.detect}</code>
					)}
				</td>
				<td>
					<span style={{ color: missing.length === 0 ? 'var(--pass)' : 'var(--review)' }}>
						{s.linked}/{s.callouts.length}
					</span>
				</td>
			</tr>
			{open && (
				<tr>
					<td colSpan={5}>
						<div className="small muted" style={{ marginBottom: 4 }}>
							{s.note}
						</div>
						<table className="small">
							<tbody>
								{s.callouts.map((c) => (
									<tr key={c.no}>
										<td>#{c.no}</td>
										<td>{c.name ?? '-'}</td>
										<td>
											{c.selector === null ? (
												<span style={{ color: 'var(--review)' }}>못 이음 · {c.reason}</span>
											) : (
												<code>{c.selector}</code>
											)}
										</td>
										<td className="muted">
											{c.ambiguous ? '애매함 ' : ''}
											{c.verified === false ? '다시 읽으면 다름' : ''}
										</td>
									</tr>
								))}
							</tbody>
						</table>
					</td>
				</tr>
			)}
		</>
	);
}

/**
 * 새 검수 Step 4 "앱 프로필": 기본은 앱 주소·TC·화면설계서로 자동으로 만들고(씨앗 없이), 만든 화면·진입 경로·요소 연결을
 * 확인한 뒤 그 프로필로 검수한다. 가진 프로필 파일을 쓸 수도 있다.
 */
export function AutoProfileStep({
	s,
	set,
	stream,
	checks,
	fileBox
}: {
	s: Settings;
	set: (patch: Partial<Settings>) => void;
	stream: StreamState;
	checks: { tc: boolean | null; spec: boolean | null; seed: boolean | null };
	fileBox: React.ReactNode;
}) {
	const mode = s.profileMode ?? 'auto';
	const [error, setError] = useState<string | null>(null);
	const status = useAutoStatus(mode === 'auto' ? (s.autoId ?? null) : null, stream);
	const busy = stream.live?.running === true;
	const state = reviewState(status, s.profile);
	const blocker = makeBlocker(s, { ...checks, busy });
	const review = status?.review ?? null;

	const make = async (): Promise<void> => {
		setError(null);
		try {
			const r = await api.makeProfile(s);
			// 새로 만드는 동안은 이전에 확인한 프로필로 검수하지 않게 비운다
			set({ autoId: r.id, profile: '' });
		} catch (e) {
			setError(e instanceof Error ? e.message : String(e));
		}
	};

	return (
		<div className="card">
			<div className="row" style={{ gap: 16, flexWrap: 'wrap' }}>
				<label className="row">
					<input
						type="radio"
						name="profileMode"
						checked={mode === 'auto'}
						onChange={() => set({ profileMode: 'auto' })}
					/>
					<b style={{ color: 'var(--navy)' }}>자동으로 만들기</b>
					<span className="small muted">(프로필이 없어도 됨)</span>
				</label>
				<label className="row">
					<input
						type="radio"
						name="profileMode"
						checked={mode === 'file'}
						onChange={() => set({ profileMode: 'file' })}
					/>
					가진 프로필 파일 쓰기
				</label>
			</div>

			{mode === 'file' ? (
				<div className="files" style={{ marginTop: 10 }}>
					{fileBox}
				</div>
			) : (
				<>
					<p className="small muted" style={{ marginTop: 8 }}>
						앱 프로필은 이 앱의 "지도"입니다: 화면마다 들어가는 길, 화면을 알아보는 표시, 화면설계서
						콜아웃이 앱의 어느 요소인지. 앱 주소·TC·화면설계서로 앱을 직접 돌아다니며 만들고, 만든 결과를
						확인한 뒤 검수합니다.
					</p>
					<div className="small" style={{ fontWeight: 700, color: 'var(--navy)', marginTop: 8 }}>
						테스트 데이터 (선택) — 한 줄에 이름=값
					</div>
					<textarea
						rows={2}
						style={{ width: '100%', fontFamily: 'monospace' }}
						placeholder="query=inche   (결과가 나오는 검색어처럼 앱 데이터를 알아야 하는 입력)"
						value={s.testData ?? ''}
						onChange={(e) => set({ testData: e.target.value })}
					/>
					<details style={{ marginTop: 6 }}>
						<summary className="small muted">고급: 씨앗 프로필 (비우면 씨앗 없이)</summary>
						<input
							type="text"
							value={s.autoSeed ?? ''}
							placeholder="비워 두세요 — 있으면 그 프로필의 메뉴·첫 화면 진입을 바탕으로 만듭니다"
							onChange={(e) => set({ autoSeed: e.target.value })}
						/>
					</details>
					<div className="row" style={{ marginTop: 10, gap: 8 }}>
						<button className="btn" disabled={blocker !== null} onClick={() => void make()}>
							{state === 'none' ? '자동 프로필 만들기' : '다시 만들기'}
						</button>
						<span className="small muted">
							{blocker ?? '앱을 열어 화면마다 들어가 봅니다 (Search 한 장에 수 분)'}
						</span>
					</div>
					{error !== null && (
						<div className="small" style={{ color: 'var(--fail)', marginTop: 8 }}>
							{error}
						</div>
					)}

					{state === 'making' && (
						<div className="log" style={{ marginTop: 12, maxHeight: 180 }}>
							{stream.log.slice(-12).map((line, i) => (
								<div key={i}>{line}</div>
							))}
							{stream.log.length === 0 && <span className="muted">만드는 중…</span>}
						</div>
					)}
					{state === 'failed' && (
						<div className="small" style={{ color: 'var(--fail)', marginTop: 12 }}>
							프로필을 만들지 못했습니다
							{status?.exitCode !== null ? ` (종료 코드 ${status?.exitCode})` : ''}. 앱 주소가 열리는지
							확인하고 다시 만들어 주세요.
							{stream.live?.kind === 'auto' && stream.log.length > 0 && (
								<div className="log" style={{ marginTop: 8, maxHeight: 140 }}>
									{stream.log.slice(-6).map((line, i) => (
										<div key={i}>{line}</div>
									))}
								</div>
							)}
						</div>
					)}
					{review !== null && state !== 'making' && (
						<div style={{ marginTop: 12 }}>
							<div className="between">
								<b style={{ color: 'var(--navy)' }}>만든 프로필 확인</b>
								<span className="small muted">{review.id}</span>
							</div>
							<div className="small" style={{ marginTop: 4 }}>
								{reviewSummary(review)}
							</div>
							<table className="small" style={{ marginTop: 8, width: '100%' }}>
								<thead>
									<tr>
										<th>화면</th>
										<th>진입 방법</th>
										<th>진입 경로</th>
										<th>화면 표시</th>
										<th>연결</th>
									</tr>
								</thead>
								<tbody>
									{review.screens.map((x) => (
										<ScreenRow key={x.screen} s={x} />
									))}
								</tbody>
							</table>
							<div className="small muted" style={{ marginTop: 4 }}>
								화면 줄을 누르면 콜아웃마다 이은 앱 요소를 봅니다.
							</div>
							{review.problems.length > 0 && (
								<div className="small" style={{ marginTop: 8 }}>
									<b style={{ color: 'var(--review)' }}>확인할 문제</b>
									<ul style={{ margin: '4px 0 0 16px' }}>
										{review.problems.map((p) => (
											<li key={p}>{p}</li>
										))}
									</ul>
									<div className="muted">
										여기 화면의 단계는 검수에서 미실행(빈칸)으로 남습니다. 검색어처럼 앱 데이터가
										필요한 화면은 테스트 데이터를 넣고 다시 만들어 보세요.
									</div>
								</div>
							)}
							{review.aliases.length > 0 && (
								<div className="small muted" style={{ marginTop: 8 }}>
									화면설계서에서 배운 다른 이름:{' '}
									{review.aliases.map((a) => `${a.callout} = ${a.names.join('/')}`).join(', ')}
								</div>
							)}
							{state === 'invalid' ? (
								<div className="small" style={{ color: 'var(--fail)', marginTop: 8 }}>
									만든 프로필 형식이 틀려 검수에 쓸 수 없습니다: {review.invalid.join(', ')}
								</div>
							) : (
								<div className="row" style={{ marginTop: 10, gap: 8 }}>
									<button
										className={`btn ${state === 'accepted' ? 'ok' : 'primary'}`}
										onClick={() => set({ profile: review.profile })}
										disabled={state === 'accepted'}
									>
										{state === 'accepted'
											? '✓ 확인함 — 이 프로필로 검수'
											: '확인 — 이 프로필로 검수'}
									</button>
									<span className="small muted">{review.profile}</span>
								</div>
							)}
						</div>
					)}
				</>
			)}
		</div>
	);
}
