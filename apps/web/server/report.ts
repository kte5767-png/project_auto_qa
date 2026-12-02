import { STATUS_LABEL, counts, duration, labelOf, runMs, when } from '../src/api';
import type { Run, Step } from '../src/api';
import { CROSS_CHIP, aiText, itemRelation, runCrossText } from '../src/cross';
import { reviewGuide } from '../src/review';

/**
 * 내려받는 결과 보고서 (HTML 한 장 + captures/ 캡처). 결과 TC 엑셀과 함께 사용자가 마지막에 가져가는 것.
 * 확인 필요 단계는 캡처와 함께 이유·자동 QA가 확인한 방법·직접 확인 방법을 적는다. 판정은 바꾸지 않는다
 */
export const CAPTURE_DIR = 'captures';

const esc = (t: string): string =>
	t.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

const list = (title: string, items: readonly string[]): string =>
	items.length === 0 ? '' : `<h4>${esc(title)}</h4><ul>${items.map((i) => `<li>${esc(i)}</li>`).join('')}</ul>`;

function figures(captures: readonly { name: string; caption: string }[], has: (name: string) => boolean): string {
	const shown = captures.filter((c) => has(c.name));
	if (shown.length === 0) return '<p class="muted">캡처 없음</p>';
	return `<div class="caps">${shown
		.map(
			(c) =>
				`<figure><a href="${CAPTURE_DIR}/${encodeURIComponent(c.name)}"><img src="${CAPTURE_DIR}/${encodeURIComponent(c.name)}" alt="${esc(c.caption)}"></a><figcaption>${esc(c.caption)}</figcaption></figure>`
		)
		.join('')}</div>`;
}

const RELATION: Record<ReturnType<typeof itemRelation>, string> = {
	agree: '일치',
	disagree: '불일치',
	opinion: 'AI 의견만 (확정 안 함)',
	unknown: '판단 불가'
};

const CODE_LABEL: Record<string, string> = { pass: '통과', fail: '실패', 'needs-review': '확인 필요' };

/** 단계의 코드·AI 교차 확인 (조건마다 코드 판정 · 로컬 AI 답 · 근거) */
function crossBlock(s: Step): string {
	const c = s.cross;
	if (c === undefined) return '';
	const items = c.items.map((i) => {
		const reason = i.ai === null ? '' : i.ai.reason !== '' ? i.ai.reason : (i.ai.error ?? '');
		return `${i.clause} — 코드 ${CODE_LABEL[i.code ?? ''] ?? '-'}, 로컬 AI ${aiText(i.ai)} · ${RELATION[itemRelation(i)]}${reason === '' ? '' : ` (${reason})`}`;
	});
	return list(`코드·AI 교차 확인 (${c.model}) — ${CROSS_CHIP[c.status].text}`, items);
}

function crossCell(s: Step): string {
	return s.cross === undefined
		? ''
		: `<span class="x ${s.cross.status}">${esc(CROSS_CHIP[s.cross.status].text)}</span>`;
}

function detail(run: Run, s: Step, has: (name: string) => boolean): string {
	const g = reviewGuide(s);
	const head = `<h3 id="${esc(s.key)}"><span class="tag">${esc(s.key)}</span> ${esc(labelOf(run, s))} <span class="st ${s.status}">${STATUS_LABEL[s.status]}</span> ${crossCell(s)}</h3>`;
	const body =
		s.status === 'needs-review'
			? list('이유', g.reasons) + list('자동 QA가 확인한 방법', g.method) + list('직접 확인하려면', g.tryThis)
			: `<p class="pre">${esc(s.explanation)}</p>` + list('자동 QA가 확인한 방법', g.method);
	return `<section class="step">${head}${figures(g.captures, has)}${body}${crossBlock(s)}</section>`;
}

/** 보고서 HTML. has(name): 그 캡처 파일이 실행 폴더에 있는지 (보고서에 넣을 캡처만) */
export function reportHtml(run: Run, has: (name: string) => boolean): string {
	const c = counts(run.steps);
	const rows = run.steps
		.map(
			(s) =>
				`<tr><td><a href="#${esc(s.key)}">${esc(s.key)}</a></td><td>${esc(labelOf(run, s))}</td><td class="st ${s.status}">${STATUS_LABEL[s.status]} ${crossCell(s)}</td><td class="pre">${esc(s.explanation)}</td></tr>`
		)
		.join('');
	const pick = (st: Step['status']): string =>
		run.steps
			.filter((s) => s.status === st)
			.map((s) => detail(run, s, has))
			.join('');
	const passes = run.steps.filter((s) => s.status === 'pass');
	return `<!doctype html>
<html lang="ko"><head><meta charset="utf-8"><title>검수 결과 보고서 — ${esc(run.tc)}</title>
<style>
body{font-family:system-ui,'Malgun Gothic',sans-serif;margin:32px;color:#1d2433;line-height:1.55}
h1{margin:0 0 4px}h3{margin:0 0 10px}h4{margin:14px 0 4px;font-size:14px}
.muted{color:#6b7280}.pre{white-space:pre-wrap}
.sum{display:flex;gap:12px;margin:16px 0}.sum div{border:1px solid #e5e7eb;border-radius:10px;padding:10px 16px}
table{border-collapse:collapse;width:100%;font-size:13px}td,th{border-bottom:1px solid #e5e7eb;padding:6px 8px;text-align:left;vertical-align:top}
.st.pass{color:#15803d}.st.fail{color:#b91c1c}.st.needs-review{color:#b45309}.st.not-run{color:#6b7280}
.x{font-size:11px;border-radius:6px;padding:1px 6px;background:#f3f4f6;color:#6b7280;white-space:nowrap}.x.agree{background:#dcfce7;color:#15803d}.x.disagree{background:#fee2e2;color:#b91c1c}
.tag{background:#eef2ff;border-radius:6px;padding:1px 6px;font-size:12px}
.step{border:1px solid #e5e7eb;border-radius:12px;padding:16px;margin:14px 0}
.caps{display:flex;gap:10px;flex-wrap:wrap}figure{margin:0;width:32%;min-width:240px}figure img{width:100%;border:1px solid #e5e7eb;border-radius:6px}
figcaption{font-size:12px;color:#6b7280}ul{margin:4px 0;padding-left:20px;font-size:14px}
</style></head><body>
<h1>검수 결과 보고서</h1>
<p class="muted">${esc(run.tc)} · ${esc(when(run.startedAt))} · 소요 ${esc(duration(runMs(run)))} · ${esc(run.url)}</p>
<p class="muted">결과는 함께 내려받은 TC 엑셀(원본 양식)에 기록되어 있습니다. 확인 필요는 TC에 Passed + [확인 필요]로 적혀 있으며, 아래에 캡처와 함께 이유와 확인한 방법을 적었습니다.</p>
${run.cross === undefined || run.cross === null ? '' : `<p class="muted">로컬 AI 교차 확인: ${esc(runCrossText(run.cross))}. 판정은 코드가 하고, 로컬 AI(이 PC 안)에 따로 물어 같게 본 단계만 "교차 확인됨"으로 표시했습니다.</p>`}
<div class="sum"><div>통과 <b>${c.pass}</b></div><div>실패 <b>${c.fail}</b></div><div>확인 필요 <b>${c['needs-review']}</b></div><div>미실행 <b>${c['not-run']}</b></div><div>전체 <b>${run.steps.length}</b></div></div>
<h2>전체 단계</h2>
<table><thead><tr><th>단계</th><th>이름</th><th>판정</th><th>설명 (TC Issue Detail)</th></tr></thead><tbody>${rows}</tbody></table>
<h2>확인 필요</h2>${pick('needs-review') || '<p class="muted">없음</p>'}
<h2>실패</h2>${pick('fail') || '<p class="muted">없음</p>'}
<h2>미실행</h2>${pick('not-run') || '<p class="muted">없음</p>'}
<h2>통과</h2>${passes.map((s) => detail(run, s, has)).join('') || '<p class="muted">없음</p>'}
</body></html>
`;
}

/** 보고서에 넣을 캡처 파일 이름 (모든 단계, 있는 것만) */
export function reportCaptures(run: Run, has: (name: string) => boolean): string[] {
	const names = new Set<string>();
	for (const s of run.steps) for (const c of reviewGuide(s).captures) if (has(c.name)) names.add(c.name);
	return [...names];
}
