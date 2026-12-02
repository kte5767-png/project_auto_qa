/**
 * DATABASE_URL 읽기 (순수 함수).
 * - `postgresql://user:pass@localhost:5432/db` → PostgreSQL 서버 (docker-compose.yml, `pnpm db:up`)
 * - `pglite:./.data/pglite` → 내장 PostgreSQL(PGlite) 데이터 폴더 (Docker 없는 PC). 경로는 저장소 기준
 * - `pglite:memory` → 메모리 (테스트용, 끄면 사라짐)
 * 회사 자료(TC 문구·판정 설명)가 들어가므로 이 PC 안의 DB만 허용한다 (D-026과 같은 원칙).
 */

export type DbConfig =
	{ kind: 'postgres'; url: string; host: string; database: string } | { kind: 'pglite'; dir: string | null };

export class DbConfigError extends Error {
	override name = 'DbConfigError';
}

const LOCAL_HOSTS = new Set(['localhost', '127.0.0.1', '::1', '[::1]', 'host.docker.internal']);

export function isLocalDbHost(host: string): boolean {
	const h = host.trim().toLowerCase();
	// 빈 호스트 = 유닉스 소켓 (같은 PC)
	return h === '' || h.startsWith('/') || LOCAL_HOSTS.has(h) || /^127\.\d+\.\d+\.\d+$/.test(h);
}

/** DATABASE_URL 값 → 설정. 비었으면 null (DB 끔: 결과는 파일에만) */
export function parseDatabaseUrl(value: string | undefined | null): DbConfig | null {
	const raw = (value ?? '').trim();
	if (raw === '') return null;
	if (raw.startsWith('pglite:')) {
		const rest = raw.slice('pglite:'.length).replace(/^\/\//, '').trim();
		if (rest === '' || rest === 'memory') return { kind: 'pglite', dir: null };
		return { kind: 'pglite', dir: rest };
	}
	let url: URL;
	try {
		url = new URL(raw);
	} catch {
		throw new DbConfigError(
			'DATABASE_URL 형식이 틀렸습니다 (예: postgresql://autoqa:autoqa@localhost:5432/autoqa)'
		);
	}
	if (url.protocol !== 'postgres:' && url.protocol !== 'postgresql:')
		throw new DbConfigError(`DATABASE_URL은 postgresql:// 또는 pglite: 로 시작해야 합니다 (${url.protocol})`);
	const host = decodeURIComponent(url.hostname || url.searchParams.get('host') || '');
	if (!isLocalDbHost(host))
		throw new DbConfigError(
			`DB는 이 PC 안(localhost)만 씁니다 — 회사 자료(TC·판정 설명)를 밖으로 보내지 않음 (지금 호스트: ${host})`
		);
	return { kind: 'postgres', url: raw, host: host || 'localhost', database: url.pathname.replace(/^\//, '') };
}

/** 화면·로그에 보일 위치 (비밀번호 없이) */
export function describeDb(config: DbConfig): string {
	if (config.kind === 'pglite')
		return config.dir === null ? '내장 PostgreSQL (메모리)' : `내장 PostgreSQL (${config.dir})`;
	let port = '';
	try {
		port = new URL(config.url).port;
	} catch {
		// 위에서 이미 확인함
	}
	return `PostgreSQL ${config.host}${port === '' ? '' : `:${port}`}/${config.database}`;
}
