import { existsSync } from 'node:fs';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { prepareDataDir } from './open';

describe('prepareDataDir — 내장 PostgreSQL 데이터 폴더', () => {
	it('상위 폴더(.data)가 없는 처음 PC에서 상위 폴더를 만든다 (데이터 폴더는 PGlite가 만듦)', async () => {
		const root = await mkdtemp(join(tmpdir(), 'auto-qa-db-'));
		try {
			const dir = join(root, '.data', 'pglite');
			await prepareDataDir(dir);
			expect(existsSync(join(root, '.data'))).toBe(true);
			expect(existsSync(dir)).toBe(false);
			await prepareDataDir(dir);
		} finally {
			await rm(root, { recursive: true, force: true });
		}
	});
});
