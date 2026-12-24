// A new company's first upload, when it doesn't go through first time: the company plays on this device meanwhile,
// and once the server takes it every action is there once.
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { newGame, type GameEvent, type GameState } from './game/engine';

const kept = new Map<string, unknown>();
vi.mock('idb-keyval', () => ({
	get: async (k: string) => structuredClone(kept.get(k)),
	set: async (k: string, v: unknown) => void kept.set(k, structuredClone(v)),
	del: async (k: string) => void kept.delete(k),
	delMany: async (ks: string[]) => ks.forEach((k) => kept.delete(k))
}));
vi.mock('$app/state', () => ({ updated: { check: async () => false } }));

const storage = () => {
	const m = new Map<string, string>();
	return { getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => void m.set(k, v), removeItem: (k: string) => void m.delete(k) };
};

/** The server's part of it: one company, its actions numbered; `fail` answers in its place, or loses an answer. */
function serve() {
	const s = {
		players: 0,
		company: null as GameState | null,
		seqs: {} as Record<string, number>,
		done: [] as string[],
		fail: null as null | ((path: string) => 'refuse' | 'lose' | null)
	};
	const json = (status: number, body: unknown) => new Response(JSON.stringify(body), { status });
	const answer = (path: string, method: string, body: any): Response => {
		if (path === '/players') return json(201, { id: `p${++s.players}`, secret: 'x' });
		if (path === '/save' && method === 'GET') return json(200, { rev: s.company ? 1 : 0, state: s.company });
		if (path === '/save') {
			if (s.company) return json(409, { conflict: true, rev: 1, state: s.company });
			s.company = body.state;
			if (body.device) s.seqs[body.device] = body.seq;
			return json(200, { rev: 1, state: s.company });
		}
		if (!s.company) return json(404, { error: 'Upload your company first', code: 'no-company' });
		for (const [i, ev] of body.events.entries())
			if (body.seqs[i] > (s.seqs[body.device] ?? 0)) {
				s.seqs[body.device] = body.seqs[i];
				s.done.push(ev.type);
				s.company = { ...s.company, seq: s.company.seq + 1 };
			}
		return json(200, { rev: 1 + s.done.length, state: s.company, applied: s.seqs[body.device] });
	};
	vi.stubGlobal('fetch', async (url: string, init: RequestInit = {}) => {
		const path = new URL(url).pathname;
		const fate = s.fail?.(path);
		if (fate === 'refuse') return json(429, { error: 'Too many new companies just now; try again later.' });
		const r = answer(path, init.method ?? 'GET', init.body ? JSON.parse(String(init.body)) : null);
		if (fate === 'lose') throw new TypeError('Failed to fetch');
		return r;
	});
	return s;
}

/** The app opened on this device: fresh modules, whatever storage holds. An action counts itself in `seq`. */
async function open() {
	vi.resetModules();
	const { game } = await import('./game/store.svelte');
	const { startSync, sync } = await import('./sync.svelte');
	game.state = (kept.get('game') as GameState) ?? newGame(Date.now());
	game.dispatch = () => {
		game.state = { ...game.state!, seq: game.state!.seq + 1 };
		kept.set('game', game.state);
		return true;
	};
	game.adopt = (state: GameState, waiting: GameEvent[] = []) => void (game.state = { ...state, seq: state.seq + waiting.length });
	return { game, sync, startSync, act: () => game.dispatch({ type: 'buy', upgrade: 'porters' }) };
}

beforeEach(() => {
	vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval', 'Date'] });
	kept.clear();
	vi.stubEnv('VITE_SERVER_URL', 'https://srv.test');
	vi.stubGlobal('localStorage', storage());
	vi.stubGlobal('sessionStorage', storage());
	vi.stubGlobal('document', { hidden: false, addEventListener() {}, documentElement: { dataset: {} } });
	vi.stubGlobal('addEventListener', () => {});
});
afterEach(() => {
	vi.useRealTimers();
	vi.unstubAllGlobals();
	vi.unstubAllEnvs();
});

it('goes up at once when all is well, and the server runs it', async () => {
	const s = serve();
	const a = await open();
	await a.startSync();
	expect(s.company?.city).toBe('boston');
	expect(a.game.serverDriven).toBe(true);
	a.act();
	await vi.advanceTimersByTimeAsync(1000);
	expect(s.done).toEqual(['buy']);
	expect(a.sync).toMatchObject({ waiting: 0, error: '' });
});

for (const [name, path] of [
	['sign-ups are refused', '/players'],
	['the upload is', '/save']
])
	it(`keeps trying when ${name}, the company running here until it lands`, async () => {
		const s = serve();
		s.fail = (p) => (p === path ? 'refuse' : null);
		const a = await open();
		await a.startSync();
		expect(a.game.serverDriven).toBe(false);
		expect(a.sync.error).toMatch(/Too many/);
		a.act();
		await vi.advanceTimersByTimeAsync(5000);
		expect(s.company).toBeNull();
		s.fail = null;
		a.act();
		await vi.advanceTimersByTimeAsync(65_000);
		// Both actions went up inside the copy, so none is applied again.
		expect(s.company?.seq).toBe(2);
		expect(s.done).toEqual([]);
		expect(a.game.serverDriven).toBe(true);
		expect(a.sync).toMatchObject({ waiting: 0, error: '' });
		a.act();
		await vi.advanceTimersByTimeAsync(1000);
		expect(s.company?.seq).toBe(3);
	});

it('goes up after the app is closed and opened again with actions waiting', async () => {
	const s = serve();
	s.fail = (p) => (p === '/save' || p === '/events' ? 'refuse' : null);
	const a = await open();
	await a.startSync();
	a.act();
	await vi.advanceTimersByTimeAsync(3000);
	vi.clearAllTimers();
	s.fail = null;
	const b = await open();
	await b.startSync();
	await vi.advanceTimersByTimeAsync(5000);
	expect(s.company?.seq).toBe(1);
	expect(s.done).toEqual([]);
	expect(b.game.state?.seq).toBe(1);
	expect(b.sync).toMatchObject({ waiting: 0, error: '' });
});

it('applies what came after once, when an upload landed but its answer was lost', async () => {
	const s = serve();
	let lost = 0;
	s.fail = (p) => (p === '/save' && !lost++ ? 'lose' : null);
	const a = await open();
	a.act(); // before there is any syncing: in the copy, not in the queue
	localStorage.setItem('bx.player', JSON.stringify({ id: 'p0', secret: 'x' }));
	await a.startSync();
	a.act();
	await vi.advanceTimersByTimeAsync(65_000);
	expect(s.company?.seq).toBe(2);
	expect(a.game.state?.seq).toBe(2);
	expect(a.sync).toMatchObject({ waiting: 0, error: '' });
});
