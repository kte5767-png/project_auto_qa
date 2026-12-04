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
	return `<section class="step ${s.status}">${head}${figures(g.captures, has)}${body}${crossBlock(s)}</section>`;
}

const STYLE = `
:root{--navy:#0b2559;--blue:#1e4c8f;--light:#dce6f3;--line:#e3e9f3;--bg:#f4f6fb;--gray:#5a6275;--ink:#1a2233;
--pass:#2e9e6b;--fail:#d64545;--review:#c98f00;--notrun:#8e98ab}
*{box-sizing:border-box}
body{margin:0;background:var(--bg);color:var(--ink);font:14px/1.6 'Pretendard',-apple-system,'Malgun Gothic',sans-serif}
a{color:var(--blue)}
.hero{background:var(--navy);color:#fff;padding:36px 0 84px}
.wrap{max-width:1120px;margin:0 auto;padding:0 32px}
.eyebrow{font-size:12px;letter-spacing:.12em;color:#9fb3d6;font-weight:700}
.hero h1{margin:6px 0 10px;font-size:30px;line-height:1.25}
.meta{display:flex;flex-wrap:wrap;gap:6px 18px;color:#c9d4e8;font-size:13px}
.meta span{white-space:nowrap}
main.wrap{margin-top:-56px;padding-bottom:64px}
.panel{background:#fff;border:1px solid var(--line);border-radius:14px;padding:22px 24px;margin-bottom:20px;box-shadow:0 2px 10px rgba(11,37,89,.06)}
.sum{display:grid;grid-template-columns:repeat(5,1fr);gap:12px}
.sum div{border:1px solid var(--line);border-top:4px solid var(--notrun);border-radius:10px;padding:12px 16px;color:var(--gray);font-size:13px}
.sum b{display:block;font-size:28px;line-height:1.2;color:var(--ink)}
.sum .k-pass{border-top-color:var(--pass)}.sum .k-pass b{color:var(--pass)}
.sum .k-fail{border-top-color:var(--fail)}.sum .k-fail b{color:var(--fail)}
.sum .k-needs-review{border-top-color:var(--review)}.sum .k-needs-review b{color:var(--review)}
.sum .k-total{border-top-color:var(--navy)}.sum .k-total b{color:var(--navy)}
.dist{display:flex;height:10px;border-radius:5px;overflow:hidden;background:var(--line);margin:16px 0 0}
.dist i{display:block}.dist .pass{background:var(--pass)}.dist .fail{background:var(--fail)}.dist .needs-review{background:var(--review)}.dist .not-run{background:var(--notrun)}
.notes{margin:16px 0 0;padding:12px 16px;background:#f7f9fd;border-left:3px solid var(--blue);border-radius:6px;color:var(--gray);font-size:13px}
.notes p{margin:2px 0}
.toc{display:flex;flex-wrap:wrap;gap:8px;margin:0 0 20px}
.toc a{text-decoration:none;background:#fff;border:1px solid var(--line);border-radius:999px;padding:6px 14px;color:var(--navy);font-weight:600;font-size:13px}
.toc a b{margin-left:4px}
h2{display:flex;align-items:center;gap:12px;margin:34px 0 14px;font-size:20px;color:var(--navy)}
h2::after{content:'';flex:1;height:1px;background:var(--line)}
h2 .n{font-size:13px;font-weight:700;color:var(--gray)}
h3{display:flex;flex-wrap:wrap;align-items:center;gap:8px;margin:0 0 12px;font-size:16px}
h4{margin:16px 0 6px;font-size:13px;color:var(--navy)}
.muted{color:var(--gray)}.pre{white-space:pre-wrap;word-break:break-word}
.tablebox{padding:0;overflow:hidden}
table{border-collapse:collapse;width:100%;font-size:13px}
th{background:#f7f9fd;color:var(--gray);font-weight:700;font-size:12px;text-align:left;padding:10px 12px;border-bottom:1px solid var(--line)}
td{border-bottom:1px solid var(--line);padding:10px 12px;text-align:left;vertical-align:top}
tbody tr:last-child td{border-bottom:0}
tbody tr:hover{background:#fafbfe}
td:first-child{white-space:nowrap;font-weight:600}
td:first-child a{text-decoration:none}
td.pre{color:var(--gray);font-size:12.5px}
.st{display:inline-block;font-weight:700;font-size:12px;border-radius:999px;padding:2px 10px;white-space:nowrap;background:#eef1f6;color:var(--gray)}
td.st{display:table-cell;background:none;padding:10px 12px}
.st.pass{color:var(--pass)}.st.fail{color:var(--fail)}.st.needs-review{color:var(--review)}.st.not-run{color:var(--gray)}
h3 .st.pass{background:#e3f4ec}h3 .st.fail{background:#fbe6e6}h3 .st.needs-review{background:#fdf3d8}
.x{font-size:11px;font-weight:600;border-radius:6px;padding:1px 6px;background:#f3f4f6;color:var(--gray);white-space:nowrap}
.x.agree{background:#dcfce7;color:#15803d}.x.disagree{background:#fee2e2;color:#b91c1c}
.tag{background:var(--light);color:var(--navy);border-radius:6px;padding:2px 8px;font-size:12px;font-weight:700}
.step{background:#fff;border:1px solid var(--line);border-left:4px solid var(--notrun);border-radius:12px;padding:18px 20px;margin:12px 0}
.step.pass{border-left-color:var(--pass)}.step.fail{border-left-color:var(--fail)}.step.needs-review{border-left-color:var(--review)}
.step p{margin:6px 0}
.caps{display:grid;grid-template-columns:repeat(auto-fill,minmax(240px,1fr));gap:12px;margin:4px 0 6px}
figure{margin:0}
figure img{display:block;width:100%;border:1px solid var(--line);border-radius:8px;background:#0d1626}
figcaption{font-size:12px;color:var(--gray);margin-top:4px}
ul{margin:4px 0;padding-left:20px}li{margin:2px 0}
.none{background:#fff;border:1px dashed var(--line);border-radius:10px;padding:14px;text-align:center}
footer{color:var(--gray);font-size:12px;text-align:center;padding:24px 0 40px}
@media (max-width:760px){.wrap{padding:0 16px}.sum{grid-template-columns:repeat(2,1fr)}.hero h1{font-size:24px}}
@media print{body{background:#fff}.hero{background:#fff;color:var(--ink);padding:0 0 16px}.eyebrow,.meta{color:var(--gray)}
main.wrap{margin-top:0}.panel,.step{box-shadow:none;break-inside:avoid}.toc{display:none}}
`;

const NONE = '<p class="muted none">없음</p>';

/** 보고서 HTML. has(name): 그 캡처 파일이 실행 폴더에 있는지 (보고서에 넣을 캡처만) */
export function reportHtml(run: Run, has: (name: string) => boolean): string {
	const c = counts(run.steps);
	const total = run.steps.length;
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
	const order: Step['status'][] = ['pass', 'fail', 'needs-review', 'not-run'];
	const dist = order
		.filter((k) => c[k] > 0)
		.map((k) => `<i class="${k}" style="width:${((c[k] / Math.max(1, total)) * 100).toFixed(2)}%"></i>`)
		.join('');
	const section = (id: string, title: string, st: Step['status']): string =>
		`<h2 id="sec-${id}">${title} <span class="n">${c[st]}</span></h2>${pick(st) || NONE}`;
	return `<!doctype html>
<html lang="ko"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>검수 결과 보고서 — ${esc(run.tc)}</title>
<link rel="stylesheet" href="https://cdn.jsdelivr.net/gh/orioncactus/pretendard@v1.3.9/dist/web/static/pretendard.min.css">
<style>${STYLE}</style></head><body>
<header class="hero"><div class="wrap">
<div class="eyebrow">검수 결과 보고서</div>
<h1>${esc(run.tc)}</h1>
<div class="meta"><span>${esc(when(run.startedAt))}</span><span>소요 ${esc(duration(runMs(run)))}</span><span>${esc(run.url)}</span></div>
</div></header>
<main class="wrap">
<div class="panel">
<div class="sum"><div class="k-pass">통과 <b>${c.pass}</b></div><div class="k-fail">실패 <b>${c.fail}</b></div><div class="k-needs-review">확인 필요 <b>${c['needs-review']}</b></div><div class="k-not-run">미실행 <b>${c['not-run']}</b></div><div class="k-total">전체 <b>${total}</b></div></div>
<div class="dist">${dist}</div>
<div class="notes"><p>결과는 함께 내려받은 TC 엑셀(원본 양식)에 기록되어 있습니다. 확인 필요는 TC에 Passed + [확인 필요]로 적혀 있으며, 아래에 캡처와 함께 이유와 확인한 방법을 적었습니다.</p>
${run.cross === undefined || run.cross === null ? '' : `<p>로컬 AI 교차 확인: ${esc(runCrossText(run.cross))}. 판정은 코드가 하고, 로컬 AI(이 PC 안)에 따로 물어 같게 본 단계만 "교차 확인됨"으로 표시했습니다.</p>`}</div>
</div>
<nav class="toc"><a href="#sec-all">전체 단계<b>${total}</b></a><a href="#sec-review">확인 필요<b>${c['needs-review']}</b></a><a href="#sec-fail">실패<b>${c.fail}</b></a><a href="#sec-notrun">미실행<b>${c['not-run']}</b></a><a href="#sec-pass">통과<b>${c.pass}</b></a></nav>
<h2 id="sec-all">전체 단계 <span class="n">${total}</span></h2>
<div class="panel tablebox"><table><thead><tr><th>단계</th><th>이름</th><th>판정</th><th>설명 (TC Issue Detail)</th></tr></thead><tbody>${rows}</tbody></table></div>
${section('review', '확인 필요', 'needs-review')}
${section('fail', '실패', 'fail')}
${section('notrun', '미실행', 'not-run')}
${section('pass', '통과', 'pass')}
</main>
<footer>FocusProof · ${esc(when(run.startedAt))}</footer>
</body></html>
`;
}

/** 보고서에 넣을 캡처 파일 이름 (모든 단계, 있는 것만) */
export function reportCaptures(run: Run, has: (name: string) => boolean): string[] {
	const names = new Set<string>();
	for (const s of run.steps) for (const c of reviewGuide(s).captures) if (has(c.name)) names.add(c.name);
	return [...names];
}
