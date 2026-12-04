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

	it('교차 확인 시간(분)은 교차 확인을 켰을 때만 넘기고 범위를 검사한다', () => {
		expect(aiArgs({ aiCheck: true, aiBudgetMin: 5 })).toEqual(['--ai-check', '--ai-budget-min', '5']);
		expect(aiArgs({ aiAssist: true, aiBudgetMin: 5 })).toEqual(['--ai-assist']);
		expect(() => aiArgs({ aiCheck: true, aiBudgetMin: 0 })).toThrow(/교차 확인 시간/);
		expect(() => aiArgs({ aiCheck: true, aiBudgetMin: Number.NaN })).toThrow(/교차 확인 시간/);
		expect(() => aiArgs({ aiCheck: true, aiBudgetMin: '5; rm' as never })).toThrow(/교차 확인 시간/);
	});

	it('명령줄에 넘길 수 없는 글자·값은 막는다', () => {
		expect(() => aiArgs({ aiCheck: true, aiModel: 'a & del x' })).toThrow(/모델 이름/);
		expect(() => aiArgs({ aiCheck: true, aiOnDisagree: 'auto' as never })).toThrow(/mark/);
	});
});
