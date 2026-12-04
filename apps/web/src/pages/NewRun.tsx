import { useEffect, useState } from 'react';
import { api } from '../api';
import type { Settings, SheetChoice } from '../api';
import { go } from '../App';
import { initialSheets, selectedSteps, sheetDetail, toggleSheet } from '../sheets';
import type { StreamState } from '../live';
import { Deco, SectionTitle } from '../ui';
import { acceptedAuto } from '../autoProfile';
import { AutoProfileStep } from './AutoProfile';

type Check = boolean | null;

function useExists(path: string): Check {
	const [ok, setOk] = useState<Check>(null);
	useEffect(() => {
		if (path.trim() === '') {
			setOk(null);
			return;
		}
		const t = setTimeout(() => {
			api.check(path)
				.then((r) => setOk(r.exists))
				.catch(() => setOk(false));
		}, 300);
		return () => clearTimeout(t);
	}, [path]);
	return ok;
}

function FileBox({
	title,
	hint,
	value,
	ok,
	onChange
}: {
	title: string;
	hint: string;
	value: string;
	ok: Check;
	onChange: (v: string) => void;
}) {
	return (
		<div className={`file ${ok === true ? 'ok' : ''}`}>
			<label>
				{title}
				<span style={{ color: ok === true ? 'var(--pass)' : ok === false ? 'var(--fail)' : 'var(--review)' }}>
					{ok === true ? '● 확인됨' : ok === false ? '● 없음' : '필요'}
				</span>
			</label>
			<input type="text" value={value} placeholder={hint} onChange={(e) => onChange(e.target.value)} />
		</div>
	);
}

/** TC 엑셀의 시트 목록 (자동 대상 단계 수). TC 파일이 확인된 뒤에만 읽는다 */
function useSheets(tc: string, profile: string, tcOk: Check): { list: SheetChoice[] | null; error: string | null } {
	const [state, setState] = useState<{ list: SheetChoice[] | null; error: string | null }>({
		list: null,
		error: null
	});
	useEffect(() => {
		if (tcOk !== true) {
			setState({ list: null, error: null });
			return;
		}
		let alive = true;
		setState({ list: null, error: null });
		api.sheets(tc, profile)
			.then((r) => alive && setState({ list: r.sheets, error: null }))
			.catch(
				(e: unknown) => alive && setState({ list: null, error: e instanceof Error ? e.message : String(e) })
			);
		return () => {
			alive = false;
		};
	}, [tc, profile, tcOk]);
	return state;
}

export function NewRun({ running, stream }: { running: boolean; stream: StreamState }) {
	const [s, setS] = useState<Settings | null>(null);
	const [ping, setPing] = useState<string | null>(null);
	const [error, setError] = useState<string | null>(null);
	const [busy, setBusy] = useState(false);

	useEffect(() => {
		api.settings()
			.then(setS)
			.catch((e: unknown) => setError(String(e)));
	}, []);

	const tcOk = useExists(s?.tc ?? '');
	const specOk = useExists(s?.spec ?? '');
	const profileOk = useExists(s?.profile ?? '');
	const seedOk = useExists(s?.autoSeed ?? '');
	const sheets = useSheets(s?.tc ?? '', profileOk === true ? (s?.profile ?? '') : '', tcOk);

	// 시트 목록을 처음 읽으면 지난번 고른 시트(없으면 진입 경로가 가장 많은 시트)로 채운다
	useEffect(() => {
		if (sheets.list === null) return;
		const list = sheets.list;
		setS((cur) => (cur === null ? cur : { ...cur, sheets: initialSheets(list, cur.sheets) }));
	}, [sheets.list]);

	if (s === null) return <main className="page">{error ?? '불러오는 중…'}</main>;
	const set = (patch: Partial<Settings>): void => setS({ ...s, ...patch });
	const chosen = s.sheets ?? [];
	// 시트는 TC 파일에서 읽은 목록에서만 고른다 (파일마다 다름). 읽지 못했거나 하나도 고르지 않으면 시작하지 않는다
	const sheetsOk = sheets.list !== null && chosen.length > 0;
	const tcName = tcOk === true ? (s.tc.split(/[\\/]/).pop() ?? '') : '';
	const auto = (s.profileMode ?? 'auto') === 'auto';
	// 자동으로 만들 때는 만든 프로필을 사람이 확인(그 경로를 앱 프로필로 고름)해야 시작한다
	const profileReady = profileOk === true && (!auto || acceptedAuto(s.profile, s.autoId));
	const ready = tcOk === true && specOk === true && profileReady && sheetsOk && !running;

	const start = async (): Promise<void> => {
		setBusy(true);
		setError(null);
		try {
			await api.start(s);
			go('/live');
		} catch (e) {
			setError(e instanceof Error ? e.message : String(e));
		} finally {
			setBusy(false);
		}
	};

	const checkUrl = async (): Promise<void> => {
		setPing('확인 중…');
		const r = await api.ping(s.url);
		setPing(
			r.ok
				? `연결됨 · 응답 ${r.status} · ${(r.ms / 1000).toFixed(1)}초`
				: '연결 안 됨 — 대상 앱(enact serve)이 켜져 있는지 확인하세요'
		);
	};

	return (
		<main className="page">
			<Deco />
			<div className="hero slim">
				<div>
					<div className="eyebrow">NEW QA RUN</div>
					<h1>새 검수</h1>
					<p className="sub">
						TC 엑셀, UX 시나리오, 앱 주소만 있으면 앱 프로필을 자동으로 만들고, 리모컨 조작부터 판정, TC
						기록까지 진행합니다.
					</p>
				</div>
			</div>

			<div className="grid2" style={{ marginTop: 12 }}>
				<div>
					<SectionTitle aside={`${[tcOk, specOk].filter((x) => x === true).length} / 2`}>
						<span className="stepbadge">Step 1</span> 파일
					</SectionTitle>
					<div className="files">
						<FileBox
							title="TC 엑셀 (결과를 기록할 원본)"
							hint="C:/Users/.../TC.xlsx"
							value={s.tc}
							ok={tcOk}
							onChange={(tc) => set({ tc })}
						/>
						<FileBox
							title="UX 시나리오 (화면설계서)"
							hint="spikes/p0-8-e2e/spec"
							value={s.spec}
							ok={specOk}
							onChange={(spec) => set({ spec })}
						/>
					</div>
					<p className="small muted" style={{ marginTop: 8 }}>
						GUI는 TC 판정에 쓰지 않고, 별도 디자인 비교 기능으로 제공합니다 (기획 고정 D-044). 기록 전 TC
						원본은 자동으로 백업됩니다.
					</p>

					<SectionTitle
						aside={sheets.list === null ? undefined : `${chosen.length} / ${sheets.list.length} 시트`}
					>
						<span className="stepbadge">Step 2</span> 검수할 시트
						{tcName === '' ? '' : ` — ${tcName}에서 읽음`}
					</SectionTitle>
					<div className="card sheets">
						{tcOk !== true ? (
							<div className="small muted">
								Step 1에서 TC 엑셀을 넣으면 그 파일을 읽어 시트 목록을 보여 줍니다 (시트 이름은 파일마다
								다름).
							</div>
						) : sheets.error !== null ? (
							<div className="small" style={{ color: 'var(--fail)' }}>
								{sheets.error} — 시트를 읽지 못하면 검수를 시작할 수 없습니다. 파일을 확인해 주세요.
							</div>
						) : sheets.list === null ? (
							<div className="small muted">TC 시트를 읽는 중…</div>
						) : (
							<>
								{sheets.list.map((x) => {
									const on = chosen.includes(x.sheet);
									return (
										<label key={x.sheet} className={`sheet ${on ? 'on' : ''}`}>
											<input
												type="checkbox"
												checked={on}
												onChange={(e) =>
													set({
														sheets: toggleSheet(
															sheets.list ?? [],
															chosen,
															x.sheet,
															e.target.checked
														)
													})
												}
											/>
											<div>
												<b>{x.sheet}</b>{' '}
												{x.ready === 0 && <span className="chip waiting">진입 경로 없음</span>}
												<div className="small muted">{sheetDetail(x)}</div>
											</div>
										</label>
									);
								})}
								<div className="small muted" style={{ marginTop: 8 }}>
									음성 안내·가상 키보드 단계는 TV 연결 후 확인합니다. 진입 경로가 없는 단계는
									미실행(빈칸)으로 남습니다.
								</div>
							</>
						)}
					</div>

					<SectionTitle>
						<span className="stepbadge">Step 3</span> 앱 주소
					</SectionTitle>
					<div className="card">
						<div className="small" style={{ fontWeight: 700, color: 'var(--navy)' }}>
							검수할 웹 TV 앱 URL {auto ? '(자동 프로필 만들기에 필요)' : '(비우면 앱 프로필의 주소)'}
						</div>
						<div className="row" style={{ marginTop: 4 }}>
							<input
								type="text"
								value={s.url}
								placeholder="http://localhost:8091/"
								onChange={(e) => set({ url: e.target.value })}
							/>
							<button
								className="btn"
								style={{ marginTop: 8 }}
								disabled={s.url.trim() === ''}
								onClick={() => void checkUrl()}
							>
								연결 확인
							</button>
						</div>
						{ping !== null && (
							<div
								className="small"
								style={{
									marginTop: 8,
									color: ping.startsWith('연결됨') ? 'var(--pass)' : 'var(--gray)'
								}}
							>
								{ping}
							</div>
						)}
					</div>

					<SectionTitle aside={profileReady ? '확인됨' : undefined}>
						<span className="stepbadge">Step 4</span> 앱 프로필
					</SectionTitle>
					<AutoProfileStep
						s={s}
						set={set}
						stream={stream}
						checks={{ tc: tcOk, spec: specOk, seed: (s.autoSeed ?? '').trim() === '' ? null : seedOk }}
						fileBox={
							<FileBox
								title="앱 프로필"
								hint="spikes/p0-8-e2e/profile.local.json"
								value={s.profile}
								ok={profileOk}
								onChange={(profile) => set({ profile })}
							/>
						}
					/>

					<SectionTitle>
						<span className="stepbadge">Step 5</span> 실행 환경
					</SectionTitle>
					<div className="envs">
						<button
							className={`env ${s.device === true ? 'off' : 'on'}`}
							type="button"
							onClick={() => set({ device: false })}
						>
							<b style={{ color: 'var(--navy)' }}>브라우저 (시뮬레이터)</b>
							<div className="small muted">Chromium에서 앱을 열고 리모컨 키를 보냅니다 · 1920×1080</div>
							<label className="small row" style={{ marginTop: 10 }} onClick={(e) => e.stopPropagation()}>
								<input
									type="checkbox"
									checked={s.headed}
									onChange={(e) => set({ headed: e.target.checked })}
								/>
								실행 화면 띄워서 보기
							</label>
							<label className="small row" style={{ marginTop: 4 }} onClick={(e) => e.stopPropagation()}>
								<input
									type="checkbox"
									checked={s.overwrite}
									onChange={(e) => set({ overwrite: e.target.checked })}
								/>
								이미 값이 있는 P/F 칸도 다시 쓰기
							</label>
						</button>
						<button
							className={`env ${s.device === true ? 'on' : 'off'}`}
							type="button"
							onClick={() => set({ device: true })}
						>
							<b style={s.device === true ? { color: 'var(--navy)' } : {}}>TV 실기기 (webOS)</b>{' '}
							<span className="chip waiting">시험</span>
							<div className="small">
								개발자 모드 TV에 직접 연결해 검수합니다 · 프로젝트 .env의 WEBOS_HOST·WEBOS_APP_ID, 처음
								한 번은 TV에서 연결 허용
							</div>
						</button>
					</div>

					<div className="card" style={{ marginTop: 12 }}>
						<label className="row">
							<input
								type="checkbox"
								checked={s.aiCheck === true}
								onChange={(e) => set({ aiCheck: e.target.checked })}
							/>
							<b style={{ color: 'var(--navy)', whiteSpace: 'nowrap' }}>로컬 AI 교차 확인</b>
							<span className="small muted">
								— 판정을 마친 뒤 이 PC의 로컬 모델(Ollama)에도 화면을 따로 물어 코드 판정과 비교합니다 ·
								외부로 보내지 않음
							</span>
						</label>
						<label className="row" style={{ marginTop: 8 }}>
							<input
								type="checkbox"
								checked={s.aiAssist === true}
								onChange={(e) => set({ aiAssist: e.target.checked })}
							/>
							<b style={{ color: 'var(--navy)', whiteSpace: 'nowrap' }}>로컬 AI 해석 보조</b>
							<span className="small muted">
								— 키 동작 문장의 대상을 코드가 이름으로 정하지 못한 곳만 물어, 코드 추정과 같을 때만
								확정합니다
							</span>
						</label>
						{(s.aiCheck === true || s.aiAssist === true) && (
							<div className="row small" style={{ marginTop: 10, gap: 16, flexWrap: 'wrap' }}>
								<label className="row">
									모델
									<input
										style={{ width: 160 }}
										value={s.aiModel ?? 'gemma4:e4b'}
										onChange={(e) => set({ aiModel: e.target.value })}
									/>
								</label>
								{s.aiCheck === true && (
									<>
										<label className="row">
											<input
												type="radio"
												name="aiOnDisagree"
												checked={(s.aiOnDisagree ?? 'mark') === 'mark'}
												onChange={() => set({ aiOnDisagree: 'mark' })}
											/>
											불일치는 표시만 (판정은 코드대로)
										</label>
										<label className="row">
											<input
												type="radio"
												name="aiOnDisagree"
												checked={s.aiOnDisagree === 'review'}
												onChange={() => set({ aiOnDisagree: 'review' })}
											/>
											일치 시에만 확정 (불일치면 확인 필요)
										</label>
									</>
								)}
							</div>
						)}
					</div>
				</div>

				<aside>
					<div className="card summary">
						<div className="head">
							<div className="small" style={{ letterSpacing: '0.12em', opacity: 0.8 }}>
								SUMMARY
							</div>
							<h3>검수 준비 확인</h3>
						</div>
						<ul>
							<li>
								<span className={`okdot ${tcOk === true ? '' : 'no'}`}>
									{tcOk === true ? '✓' : '!'}
								</span>
								<div>
									<b>TC 엑셀</b>
									<div className="small muted">{s.tc === '' ? '경로를 입력하세요' : s.tc}</div>
								</div>
							</li>
							<li>
								<span className={`okdot ${specOk === true && profileReady ? '' : 'no'}`}>
									{specOk === true && profileReady ? '✓' : '!'}
								</span>
								<div>
									<b>UX 시나리오 · 앱 프로필</b>
									<div className="small muted">
										{profileReady
											? auto
												? '자동으로 만들고 확인한 프로필'
												: '화면 진입·요소 위치 확인용'
											: auto
												? 'Step 4에서 자동 프로필을 만들고 확인하세요'
												: '앱 프로필 경로를 넣으세요'}
									</div>
								</div>
							</li>
							<li>
								<span className={`okdot ${sheetsOk ? '' : 'no'}`}>{sheetsOk ? '✓' : '!'}</span>
								<div>
									<b>검수할 시트</b>
									<div className="small muted">
										{sheets.list === null
											? sheets.error === null
												? 'TC 엑셀을 읽은 뒤 고름'
												: '시트 목록을 읽지 못함'
											: chosen.length === 0
												? '하나 이상 고르세요'
												: `${chosen.join(', ')} · 자동 대상 ${selectedSteps(sheets.list, chosen)}단계`}
									</div>
								</div>
							</li>
							<li>
								<span className="okdot">✓</span>
								<div>
									<b>실행 환경</b>
									<div className="small muted">
										{s.device === true
											? 'TV 실기기 (webOS)'
											: `브라우저 · ${s.headed ? '화면 보기' : '화면 없이'}`}
										{s.aiCheck === true &&
											` · 로컬 AI 교차 확인 (${s.aiOnDisagree === 'review' ? '일치 시에만 확정' : '표시만'})`}
										{s.aiAssist === true && ' · 로컬 AI 해석 보조'}
									</div>
								</div>
							</li>
						</ul>
						<div style={{ padding: '0 20px 20px' }}>
							<button
								className="btn primary"
								style={{ width: '100%', justifyContent: 'center' }}
								disabled={!ready || busy}
								onClick={() => void start()}
							>
								▶ 시작
							</button>
							<div className="small muted" style={{ textAlign: 'center', marginTop: 8 }}>
								{running
									? '이미 실행 중인 검수가 있습니다'
									: ready
										? '시작하면 검수 중 화면으로 이동합니다'
										: auto && !profileReady
											? '자동 프로필을 만들고 확인하면 시작할 수 있어요'
											: '파일과 앱 프로필을 확인하면 시작할 수 있어요'}
							</div>
							{error !== null && (
								<div className="small" style={{ color: 'var(--fail)', marginTop: 8 }}>
									{error}
								</div>
							)}
						</div>
					</div>
					<div className="card small muted" style={{ marginTop: 12 }}>
						검수 중 실패·확인 필요 항목은 <b style={{ color: 'var(--navy)' }}>바로 확인</b> 패널에
						실시간으로 쌓입니다.
					</div>
				</aside>
			</div>
		</main>
	);
}
