import { PAGE_SCRIPT_ECMA_VERSION } from '@auto-qa/core';
import { parse } from 'acorn';
import { describe, expect, it } from 'vitest';
import { textSignatureScript } from './textSignature';

describe('textSignatureScript', () => {
	it('구형 TV 엔진(ES2017)에서 파싱되는 문법만 쓴다', () => {
		expect(() => parse(textSignatureScript(), { ecmaVersion: PAGE_SCRIPT_ECMA_VERSION })).not.toThrow();
	});
});
