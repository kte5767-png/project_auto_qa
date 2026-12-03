import { describe, expect, it } from 'vitest';
import { aiArgs } from './runArgs';

describe('aiArgs', () => {
	it('교차 확인을 켜지 않으면 인자 없음', () => {
		expect(aiArgs({})).toEqual([]);
		expect(aiArgs({ aiCheck: false, aiModel: 'gemma4:e4b' })).toEqual([]);
	});

	it('켜면 모델·불일치 처리를 넘긴다', () => {
		expect(aiArgs({ aiCheck: true })).toEqual(['--ai-check']);
		expect(aiArgs({ aiCheck: true, aiModel: ' gemma4:e4b ', aiOnDisagree: 'review' })).toEqual([
			'--ai-check',
			'--ai-model',
			'gemma4:e4b',
			'--ai-on-disagree',
			'review'
		]);
	});

	it('해석 보조만 켜도 모델을 넘긴다', () => {
		expect(aiArgs({ aiAssist: true, aiModel: 'gemma4:e4b', aiOnDisagree: 'review' })).toEqual([
			'--ai-assist',
			'--ai-model',
			'gemma4:e4b'
		]);
	});

	it('명령줄에 넘길 수 없는 글자·값은 막는다', () => {
		expect(() => aiArgs({ aiCheck: true, aiModel: 'a & del x' })).toThrow(/모델 이름/);
		expect(() => aiArgs({ aiCheck: true, aiOnDisagree: 'auto' as never })).toThrow(/mark/);
	});
});
