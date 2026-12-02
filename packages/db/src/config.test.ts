import { describe, expect, it } from 'vitest';
import { DbConfigError, describeDb, isLocalDbHost, parseDatabaseUrl } from './config';

describe('parseDatabaseUrl', () => {
	it('비었으면 DB 끔', () => {
		expect(parseDatabaseUrl(undefined)).toBeNull();
		expect(parseDatabaseUrl('  ')).toBeNull();
	});

	it('이 PC의 PostgreSQL 서버', () => {
		expect(parseDatabaseUrl('postgresql://autoqa:autoqa@localhost:5432/autoqa')).toEqual({
			kind: 'postgres',
			url: 'postgresql://autoqa:autoqa@localhost:5432/autoqa',
			host: 'localhost',
			database: 'autoqa'
		});
		expect(parseDatabaseUrl('postgres://u@127.0.0.1/db')?.kind).toBe('postgres');
		expect(parseDatabaseUrl('postgres://u@[::1]:5432/db')?.kind).toBe('postgres');
		// 유닉스 소켓
		expect(parseDatabaseUrl('postgresql:///autoqa?host=/var/run/postgresql')?.kind).toBe('postgres');
	});

	it('다른 PC의 DB는 막는다 (회사 자료를 밖으로 보내지 않음)', () => {
		expect(() => parseDatabaseUrl('postgresql://u:p@db.example.com:5432/x')).toThrow(DbConfigError);
		expect(() => parseDatabaseUrl('postgresql://u:p@192.168.0.20/x')).toThrow(/이 PC 안/);
	});

	it('형식이 틀리면 알려 준다', () => {
		expect(() => parseDatabaseUrl('mysql://localhost/x')).toThrow(/postgresql:\/\/ 또는 pglite:/);
		expect(() => parseDatabaseUrl('그냥 글자')).toThrow(DbConfigError);
	});

	it('내장 PostgreSQL (PGlite) 폴더·메모리', () => {
		expect(parseDatabaseUrl('pglite:./.data/pglite')).toEqual({ kind: 'pglite', dir: './.data/pglite' });
		expect(parseDatabaseUrl('pglite://.data/pg')).toEqual({ kind: 'pglite', dir: '.data/pg' });
		expect(parseDatabaseUrl('pglite:memory')).toEqual({ kind: 'pglite', dir: null });
	});
});

describe('isLocalDbHost / describeDb', () => {
	it('이 PC 주소', () => {
		for (const h of ['localhost', '127.0.0.1', '127.0.1.1', '::1', '', '/tmp']) expect(isLocalDbHost(h)).toBe(true);
		for (const h of ['10.0.0.1', 'example.com']) expect(isLocalDbHost(h)).toBe(false);
	});

	it('비밀번호 없이 위치만', () => {
		const c = parseDatabaseUrl('postgresql://autoqa:secret@localhost:5432/autoqa');
		expect(c === null ? '' : describeDb(c)).toBe('PostgreSQL localhost:5432/autoqa');
		expect(describeDb({ kind: 'pglite', dir: null })).toBe('내장 PostgreSQL (메모리)');
		expect(describeDb({ kind: 'pglite', dir: '.data/pglite' })).toBe('내장 PostgreSQL (.data/pglite)');
	});
});
