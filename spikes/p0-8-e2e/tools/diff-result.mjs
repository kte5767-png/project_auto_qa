// TC 실행 결과 두 개의 조건별 판정 차이. node tools/diff-result.mjs <기준 result.json> <새 result.json>
import { readFileSync } from 'node:fs';

const [base, next] = process.argv.slice(2).map((p) => JSON.parse(readFileSync(p, 'utf8')));
const verdicts = (run) => {
	const out = {};
	for (const step of run.steps)
		for (const [i, r] of step.results.entries()) out[`${step.key}#${i} ${r.clause.slice(0, 30)}`] = r.verdict;
	return out;
};
const a = verdicts(base);
const b = verdicts(next);
let n = 0;
for (const key of new Set([...Object.keys(a), ...Object.keys(b)])) {
	if (a[key] === b[key]) continue;
	n++;
	console.log(key, a[key], '->', b[key]);
}
console.log('diffs', n);
