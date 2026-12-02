import { pageExpression } from '@auto-qa/core';
import type { ScriptRunner } from '@auto-qa/core';

/**
 * 보이는 글자의 모양 (길이 + 간단한 해시). 글자를 넣거나 확인을 보낸 뒤 앱이 반응했는지(목록·"결과 없음" 안내가
 * 그려졌는지) 볼 때 넣기 전과 비교한다. 판정에는 쓰지 않는다
 */
function textSignatureInPage(): string {
	const t = document.body ? document.body.innerText : '';
	let h = 0;
	for (let i = 0; i < t.length; i++) h = (h * 31 + t.charCodeAt(i)) | 0;
	return t.length + ':' + h;
}

export function textSignatureScript(): string {
	return pageExpression(textSignatureInPage, null);
}

export function readTextSignature(runner: ScriptRunner): Promise<string> {
	return runner.evaluate<string>(textSignatureScript());
}
