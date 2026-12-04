import { describe, expect, it } from 'vitest';
import { nextTheme, resolveTheme } from './theme';

describe('resolveTheme', () => {
	it('저장된 값이 있으면 OS 설정보다 먼저 따른다', () => {
		expect(resolveTheme('dark', false)).toBe('dark');
		expect(resolveTheme('light', true)).toBe('light');
	});

	it('저장된 값이 없거나 이상하면 OS 설정을 따른다', () => {
		expect(resolveTheme(null, true)).toBe('dark');
		expect(resolveTheme(null, false)).toBe('light');
		expect(resolveTheme('blue', true)).toBe('dark');
	});
});

describe('nextTheme', () => {
	it('밝게와 어둡게를 오간다', () => {
		expect(nextTheme('light')).toBe('dark');
		expect(nextTheme('dark')).toBe('light');
	});
});
