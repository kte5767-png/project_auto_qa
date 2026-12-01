import { KEY_LABEL } from './api';
import type { Clause, Step } from './api';

/**
 * 확인 필요 단계의 안내: 캡처 + 이유 + 자동 QA가 확인한 방법 (사람이 예/아니요를 고르게 하지 않는다).
 * 모두 실행 결과(result.json)만으로 만든다 — 판정을 바꾸지 않고, AI도 쓰지 않는다
 */
export interface ReviewGuide {
	/** 정하지 못한 이유 (조건별) */
	reasons: string[];
	/** 자동 QA가 확인한 방법: 리모컨 경로와 조건별로 무엇을 어떻게 봤는지 */
	method: string[];
	/** 사람이 같은 화면에서 직접 확인하는 방법 */
	tryThis: string[];
	/** 함께 볼 캡처 (파일 이름 + 설명). 없는 파일은 보여 주는 쪽에서 뺀다 */
	captures: { name: string; caption: string }[];
}

const ORACLE: Record<string, string> = { code: '코드', ai: 'AI(로컬)', none: '확인 수단 없음' };

function verdictWord(v: Clause['verdict']): string {
	if (v === 'pass') return '통과';
	if (v === 'fail') return '실패';
	if (v === 'needs-review') return '정하지 못함';
	return '확인하지 않음';
}

const unresolved = (r: Clause): boolean => r.verdict === 'needs-review' || r.verdict === null;

/** 리모컨 입력 경로 ("◀ ▼ OK"). 키가 아닌 동작(글자 입력 등)은 그 이름으로 */
export function keyPath(step: Pick<Step, 'trail'>): string[] {
	return step.trail
		.filter((t) => t.key !== null || t.action !== undefined)
		.map((t) => t.action ?? KEY_LABEL[t.key ?? ''] ?? t.key ?? '');
}

/** 단계 캡처와 OK 전후 캡처 이름 (실행 스크립트가 남기는 이름: Search-23.png, Search-23-ok-before.png) */
export function captureNames(step: Pick<Step, 'screenshot'>): { name: string; caption: string }[] {
	if (step.screenshot === null) return [];
	const base = step.screenshot.replace(/\.png$/i, '');
	return [
		{ name: step.screenshot, caption: '목표 위치에 도착한 순간' },
		{ name: `${base}-ok-before.png`, caption: 'OK 누르기 전' },
		{ name: `${base}-ok-after.png`, caption: 'OK 누른 뒤' }
	];
}

export function reviewGuide(step: Step): ReviewGuide {
	const open = step.results.filter(unresolved);
	const reasons =
		open.length > 0
			? open.map((r) => `"${r.clause}" — ${r.explanation}`)
			: step.explanation.split('\n').filter((l) => l.trim() !== '');

	const path = keyPath(step);
	const method: string[] = [];
	method.push(
		path.length > 0
			? `리모컨으로 ${path.join(' ')} (${path.length}번) 눌러 이 단계의 위치에 도착`
			: '키를 누르지 않음 (이 단계 위치로 가는 길이 없거나 화면으로 볼 조건이 없음)'
	);
	for (const r of step.results) {
		method.push(`[${ORACLE[r.oracle] ?? r.oracle}] "${r.clause}" → ${verdictWord(r.verdict)}: ${r.explanation}`);
	}

	const tryThis: string[] = [];
	if (path.length > 0) tryThis.push(`같은 경로(${path.join(' ')})로 가면 캡처와 같은 화면이 나옵니다`);
	for (const r of open) {
		tryThis.push(
			r.kind === 'reference'
				? `다른 문서를 따르라는 조건 — 그 문서의 기준과 화면을 비교하세요: "${r.clause}"`
				: `그 화면에서 직접 보세요: "${r.clause}"`
		);
	}

	return { reasons, method, tryThis, captures: captureNames(step) };
}
