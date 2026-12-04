import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { openStore } from './open';

describe('openStore — 내장 PostgreSQL 데이터 폴더', () => {
	it('상위 폴더(.data)가 없는 처음 PC에서도 연다', async () => {
		const root = await mkdtemp(join(tmpdir(), 'auto-qa-db-'));
		try {
			const opened = await openStore({ kind: 'pglite', dir: './.data/pglite' }, { root });
			expect(opened.config.kind).toBe('pglite');
			await opened.store.close();
		} finally {
			await rm(root, { recursive: true, force: true });
		}
	}, 30_000);
});
