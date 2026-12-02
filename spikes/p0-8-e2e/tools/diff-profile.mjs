// 자동 프로필 두 개의 차이: 화면 표시(detect)·진입(entry)·콜아웃 선택자. node tools/diff-profile.mjs <기준> <새것>
import { readFileSync } from 'node:fs';

const [base, next] = process.argv.slice(2).map((p) => JSON.parse(readFileSync(p, 'utf8')));
const flat = (profile) => {
	const out = {};
	for (const [screen, def] of Object.entries(profile.screens)) {
		out[`${screen} detect`] = def.detect;
		out[`${screen} entry`] = JSON.stringify(def.entry);
		for (const [no, c] of Object.entries(def.callouts)) out[`${screen}#${no}`] = JSON.stringify(c);
	}
	return out;
};
const a = flat(base);
const b = flat(next);
let n = 0;
for (const key of new Set([...Object.keys(a), ...Object.keys(b)])) {
	if (a[key] === b[key]) continue;
	n++;
	console.log(key, '\n  old', a[key], '\n  new', b[key]);
}
console.log('diffs', n);
