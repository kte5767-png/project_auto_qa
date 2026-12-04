import { describe, expect, it } from 'vitest';
import type { AutoReview } from './api';
import { acceptedAuto, makeBlocker, pathLine, reviewState, reviewSummary } from './autoProfile';

const review: AutoReview = {
	id: 'auto-1',
	url: 'http://localhost:8091/',
	noSeed: true,
	profile: 'spikes/p0-8-e2e/out/auto-1/auto-profile.local.json',
	screens: [],
	problems: ['4.5: 못 들어감'],
	invalid: [],
	aliases: [],
	testData: {},
	totals: { screens: 5, callouts: 30, linked: 24, problems: 1 }
};

describe('자동 프로필 만들기 조건 (makeBlocker)', () => {
	const ok = { tc: true, spec: true, seed: null, busy: false };
	const s = { url: 'http://localhost:8091/', sheets: ['Search'] };

	it('파일·시트·주소가 다 있으면 만들 수 있다 (씨앗은 비워도 됨)', () => {
		expect(makeBlocker(s, ok)).toBeNull();
	});

	it('빠진 것을 순서대로 알려 준다', () => {
		expect(makeBlocker(s, { ...ok, busy: true })).toMatch(/이미 실행 중/);
		expect(makeBlocker(s, { ...ok, tc: null })).toMatch(/TC 엑셀/);
		expect(makeBlocker(s, { ...ok, spec: false })).toMatch(/화면설계서/);
		expect(makeBlocker({ ...s, sheets: [] }, ok)).toMatch(/시트/);
		expect(makeBlocker({ ...s, url: 'localhost:8091' }, ok)).toMatch(/앱 주소/);
		expect(makeBlocker(s, { ...ok, seed: false })).toMatch(/씨앗/);
	});
});

describe('확인 상태 (reviewState)', () => {
	it('만드는 중 → 확인 기다림 → 확인함', () => {
		expect(reviewState(null, null)).toBe('none');
		expect(reviewState({ running: true, review: null }, null)).toBe('making');
		expect(reviewState({ running: false, review: null }, null)).toBe('failed');
		expect(reviewState({ running: false, review }, null)).toBe('review');
		expect(reviewState({ running: false, review }, review.profile)).toBe('accepted');
		// 다른(이전) 프로필을 확인했던 것은 새 프로필의 확인이 아니다
		expect(reviewState({ running: false, review }, 'old.json')).toBe('review');
	});

	it('형식이 틀린 프로필은 확인할 수 없다', () => {
		expect(reviewState({ running: false, review: { ...review, invalid: ['x'] } }, review.profile)).toBe('invalid');
	});
});

describe('요약·진입 경로 글', () => {
	it('요약 한 줄', () => {
		expect(reviewSummary(review)).toBe('화면 5개 · 콜아웃 연결 24/30 · 확인할 문제 1개 · 씨앗 없이');
		expect(
			reviewSummary({ ...review, noSeed: false, problems: [], totals: { ...review.totals, problems: 0 } })
		).toBe('화면 5개 · 콜아웃 연결 24/30 · 못 들어간 화면 없음 · 씨앗 프로필 사용');
	});

	it('진입 경로', () => {
		expect(pathLine({ from: null, path: ['GNB로 이동', 'OK'] })).toBe('앱 첫 화면 → GNB로 이동 → OK');
		expect(pathLine({ from: '4', path: ['▼ (#3까지)'] })).toBe('4 → ▼ (#3까지)');
	});
});

describe('확인한 자동 프로필 (acceptedAuto)', () => {
	it('마지막으로 만든 폴더의 프로필만', () => {
		const p = 'spikes/p0-8-e2e/out/auto-2/auto-profile.local.json';
		expect(acceptedAuto(p, 'auto-2')).toBe(true);
		expect(acceptedAuto(p.replace(/\//g, '\\'), 'auto-2')).toBe(true);
		expect(acceptedAuto(p, 'auto-3')).toBe(false);
		expect(acceptedAuto(p, undefined)).toBe(false);
		expect(acceptedAuto('', 'auto-2')).toBe(false);
	});
});
