import { useEffect, useState } from 'react';
import { Dashboard } from './pages/Dashboard';
import { History } from './pages/History';
import { LiveRun } from './pages/LiveRun';
import { NewRun } from './pages/NewRun';
import { Result } from './pages/Result';
import { parseRoute } from './route';
import { applyTheme, currentTheme, nextTheme } from './theme';
import type { Theme } from './theme';
import type { Route } from './route';
import { useLiveStream } from './useLiveStream';

export type { Route };

export function go(path: string): void {
	window.location.hash = path;
}

export function App() {
	const [route, setRoute] = useState<Route>(() => parseRoute(window.location.hash));
	// 진행·로그·실시간 화면은 서버가 바뀌는 즉시 밀어 준다 (SSE)
	const stream = useLiveStream();
	const [theme, setTheme] = useState<Theme>(currentTheme);
	const toggleTheme = (): void => {
		const t = nextTheme(theme);
		applyTheme(t);
		setTheme(t);
	};
	const live = stream.live;

	useEffect(() => {
		const on = (): void => setRoute(parseRoute(window.location.hash));
		window.addEventListener('hashchange', on);
		return () => window.removeEventListener('hashchange', on);
	}, []);

	const running = live?.running === true;
	const tab = (page: Route['page'], href: string, label: string) => (
		<a href={href} className={route.page === page ? 'on' : ''}>
			{label}
			{page === 'live' && (
				<span className={running ? 'dot live' : 'dot'} style={running ? undefined : { opacity: 0 }} />
			)}
		</a>
	);

	return (
		<>
			<header className="top">
				<a className="brand" href="#/">
					FocusProof
				</a>
				<nav className="nav">
					{tab('home', '#/', '홈')}
					{tab('new', '#/new', '새 검수')}
					{tab('live', '#/live', '검수 중')}
					{tab('result', '#/result', '결과')}
					{tab('history', '#/history', '이력')}
				</nav>
				<button
					className="theme-toggle"
					onClick={toggleTheme}
					title={theme === 'dark' ? '밝은 화면으로' : '어두운 화면으로'}
					aria-label={theme === 'dark' ? '밝은 화면으로' : '어두운 화면으로'}
				>
					{theme === 'dark' ? '☀ 밝게' : '☾ 어둡게'}
				</button>
			</header>
			{route.page === 'home' && <Dashboard live={live} />}
			{route.page === 'new' && <NewRun running={running} stream={stream} />}
			{route.page === 'live' && <LiveRun stream={stream} />}
			{route.page === 'result' && <Result id={route.id} step={route.step} />}
			{route.page === 'history' && <History />}
			<footer className="foot">
				<span>
					<b>FocusProof</b>AI 기반 TV 앱 UX 시나리오·TC 자동 검수
				</span>
			</footer>
		</>
	);
}
