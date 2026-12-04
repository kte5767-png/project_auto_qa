import type { AutoReview, Settings } from './api';

/**
 * 새 검수 "앱 프로필" 단계 (순수 함수): 자동으로 만들기 → 확인 → 검수. 사람이 확인(승인)한 자동 프로필만 검수에 쓴다.
 */

/** 자동 프로필을 만들 수 있는가. 안 되면 이유 (버튼 아래에 보인다) */
export function makeBlocker(
	s: Pick<Settings, 'url' | 'sheets'>,
	checks: { tc: boolean | null; spec: boolean | null; seed: boolean | null; busy: boolean }
): string | null {
	if (checks.busy) return '이미 실행 중인 검수나 프로필 만들기가 있습니다';
	if (checks.tc !== true) return 'Step 1에서 TC 엑셀을 넣어 주세요';
	if (checks.spec !== true) return 'Step 1에서 UX 시나리오(화면설계서)를 넣어 주세요';
	if ((s.sheets ?? []).length === 0) return 'Step 2에서 검수할 시트를 하나 이상 고르세요';
	if (!/^https?:\/\/\S+$/.test(s.url.trim())) return 'Step 3에서 앱 주소(http://…)를 넣어 주세요';
	if (checks.seed === false) return '시드 프로필 경로가 없습니다 (비우면 시드 없이 만듭니다)';
	return null;
}

export type ReviewState =
	/** 아직 만들지 않음 */
	| 'none'
	| 'making'
	/** 만들기가 끝났는데 결과 파일이 없음 (오류·중지) */
	| 'failed'
	/** 만든 프로필 형식이 틀림 (검수에 쓸 수 없음) */
	| 'invalid'
	/** 사람 확인 기다림 */
	| 'review'
	/** 확인함: 이 프로필로 검수 */
	| 'accepted';

export function reviewState(
	status: { running: boolean; review: AutoReview | null } | null,
	accepted: string | null
): ReviewState {
	if (status === null) return 'none';
	if (status.running) return 'making';
	const r = status.review;
	if (r === null) return 'failed';
	if (r.invalid.length > 0) return 'invalid';
	return accepted === r.profile ? 'accepted' : 'review';
}

/** 확인 표 위 한 줄 요약 */
export function reviewSummary(r: AutoReview): string {
	const t = r.totals;
	const parts = [
		`화면 ${t.screens}개`,
		`콜아웃 연결 ${t.linked}/${t.callouts}`,
		t.problems === 0 ? '못 들어간 화면 없음' : `확인할 문제 ${t.problems}개`,
		r.noSeed ? '시드 없이' : '시드 프로필 사용'
	];
	return parts.join(' · ');
}

/** 진입 경로 한 줄: "4 → ▼ (#3까지) → OK" (앞 화면이 없으면 "앱 첫 화면") */
export function pathLine(screen: { from: string | null; path: string[] }): string {
	return [screen.from ?? '앱 첫 화면', ...screen.path].join(' → ');
}

/** 앱 프로필 칸이 마지막으로 만든 자동 프로필(확인함)인가 — 다시 만들었으면 이전에 확인한 것은 쓰지 않는다 */
export function acceptedAuto(profile: string, autoId: string | undefined): boolean {
	if (autoId === undefined || autoId === '') return false;
	return profile.replace(/\\/g, '/').endsWith(`/${autoId}/auto-profile.local.json`);
}
