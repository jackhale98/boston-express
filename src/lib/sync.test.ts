// A new company's first upload, when it doesn't go through first time: the company plays on this device meanwhile,
// and once the server takes it every action is there once.
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { newGame, type GameEvent, type GameState } from './game/engine';

const kept = new Map<string, unknown>();
vi.mock('idb-keyval', () => ({
	get: async (k: string) => structuredClone(kept.get(k)),
	set: async (k: string, v: unknown) => void kept.set(k, structuredClone(v)),
	getMany: async (ks: string[]) => ks.map((k) => structuredClone(kept.get(k))),
	setMany: async (es: [string, unknown][]) => es.forEach(([k, v]) => kept.set(k, structuredClone(v))),
	update: async (k: string, fn: (old: unknown) => unknown) => void kept.set(k, structuredClone(fn(structuredClone(kept.get(k))))),
	delMany: async (ks: string[]) => ks.forEach((k) => kept.delete(k))
}));
vi.mock('$app/state', () => ({ updated: { check: async () => false } }));

/** Told of every change, as a browser tells the other tabs. */
let heard: ((e: { key: string; newValue: string | null }) => void)[] = [];
const storage = () => {
	const m = new Map<string, string>();
	const tell = (key: string, newValue: string | null) => [...heard].forEach((f) => f({ key, newValue }));
	return {
		getItem: (k: string) => m.get(k) ?? null,
		setItem: (k: string, v: string) => (m.set(k, v), tell(k, v)),
		removeItem: (k: string) => void (m.delete(k) && tell(k, null))
	};
};
/** One lock at a time by name, in the order asked, as the browser's. */
const locks = () => {
	const last = new Map<string, Promise<unknown>>();
	return {
		request: (name: string, _: unknown, fn: () => Promise<unknown>) => {
			const run = (last.get(name) ?? Promise.resolve()).then(fn);
			last.set(name, run.catch(() => {}));
			return run;
		}
	};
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

/** A tab of the app beside others: its own memory, the same storage, its copy of the company saved as the game does. */
async function tab({ choosing = false } = {}) {
	vi.resetModules();
	const { game } = await import('./game/store.svelte');
	const { startSync, sync, leaveCompany } = await import('./sync.svelte');
	const { server, setPlayer } = await import('./dispatcher.svelte');
	await game.init();
	if (!choosing) game.state ??= newGame(Date.now());
	game.dispatch = (ev: GameEvent) => {
		game.state = { ...game.state!, seq: game.state!.seq + 1, log: [...game.state!.log, { id: game.state!.seq, t: 0, code: 'took', text: (ev as { note?: string }).note ?? '' } as never] };
		game.save(true);
		return true;
	};
	game.adopt = (state: GameState, waiting: GameEvent[] = []) => {
		game.state = { ...state, seq: state.seq + waiting.length };
		game.save(true);
	};
	const act = () => game.dispatch({ type: 'buy', upgrade: 'porters' });
	return { game, sync, server, setPlayer, startSync, leaveCompany, act };
}

beforeEach(() => {
	vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval', 'Date'] });
	kept.clear();
	heard = [];
	vi.stubEnv('VITE_SERVER_URL', 'https://srv.test');
	vi.stubGlobal('localStorage', storage());
	vi.stubGlobal('sessionStorage', storage());
	vi.stubGlobal('document', { hidden: false, addEventListener() {}, documentElement: { dataset: {} } });
	vi.stubGlobal('addEventListener', (type: string, f: (e: unknown) => void) => void (type === 'storage' && heard.push(f)));
	vi.stubGlobal('location', { reload: vi.fn(), replace: vi.fn() });
	vi.stubGlobal('navigator', { locks: locks() });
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

it('counts every action once when two tabs act before either has heard from the server', async () => {
	const s = serve();
	const a = await tab();
	await a.startSync();
	const b = await tab();
	await b.startSync();
	expect(s.players).toBe(1);
	a.act();
	b.act();
	a.act();
	b.act();
	await vi.advanceTimersByTimeAsync(5000);
	expect(s.done).toHaveLength(4);
	expect(s.company?.seq).toBe(4);
	expect(Object.keys(s.seqs)).toHaveLength(1);
	expect((kept.get('bx.outbox') as { pending: unknown[] }).pending).toEqual([]);
	expect(a.sync.waiting + b.sync.waiting).toBe(0);
	expect(a.game.state?.seq).toBe(4);
	expect(b.game.state?.seq).toBe(4);
});

it('sends what a tab closed before sending, from the one still open', async () => {
	const s = serve();
	const a = await tab();
	await a.startSync();
	const b = await tab();
	await b.startSync();
	s.fail = (p) => (p === '/events' ? 'refuse' : null);
	a.act();
	await vi.advanceTimersByTimeAsync(400);
	expect(s.done).toEqual([]);
	// The first tab goes away; its timers with it.
	vi.clearAllTimers();
	s.fail = null;
	b.act();
	await vi.advanceTimersByTimeAsync(1000);
	expect(s.done).toHaveLength(2);
	expect(b.game.state?.seq).toBe(2);
});

it('founds one company when two tabs sign up at once, with both tabs’ actions in it', async () => {
	const s = serve();
	s.fail = () => 'refuse';
	const a = await tab();
	await a.startSync();
	const b = await tab();
	await b.startSync();
	// No signal yet: played on this device, each tab's action seen by the other.
	a.act();
	await vi.advanceTimersByTimeAsync(10);
	expect(b.game.state?.seq).toBe(1);
	b.act();
	await vi.advanceTimersByTimeAsync(10);
	expect(a.game.state?.seq).toBe(2);
	s.fail = null;
	await vi.advanceTimersByTimeAsync(65_000);
	expect(s.players).toBe(1);
	expect(s.company?.seq).toBe(2);
	expect(s.done).toEqual([]);
	expect(a.game.serverDriven && b.game.serverDriven).toBe(true);
	expect(a.server.player).toEqual(b.server.player);
});

it('goes on with the company founded in another tab, from a tab still choosing a city', async () => {
	const s = serve();
	const b = await tab({ choosing: true });
	await b.startSync();
	expect(b.game.state).toBeNull();
	const a = await tab();
	a.game.save(true);
	await a.startSync();
	await vi.advanceTimersByTimeAsync(3000);
	expect(b.game.state?.city).toBe('boston');
	expect(b.sync.on).toBe(true);
	b.act();
	a.act();
	await vi.advanceTimersByTimeAsync(5000);
	expect(s.players).toBe(1);
	expect(s.company?.seq).toBe(2);
	expect(a.sync.waiting + b.sync.waiting).toBe(0);
});

it('does not hang when the company goes while its first copy is about to go up', async () => {
	const s = serve();
	s.fail = () => 'refuse';
	const a = await tab();
	await a.startSync();
	a.act();
	void a.leaveCompany('deleted');
	a.act();
	await vi.advanceTimersByTimeAsync(65_000);
	expect(s.company).toBeNull();
	expect(kept.has('bx.game')).toBe(false);
	expect(kept.has('bx.outbox')).toBe(false);
});

it('sends nothing for a company another tab has left or swapped, and writes none of it back', async () => {
	const s = serve();
	const a = await tab();
	await a.startSync();
	const b = await tab();
	await b.startSync();
	// The first tab joins another company; the second must not send its next action there.
	a.setPlayer({ id: 'other', secret: 'y' });
	expect(b.act()).toBe(false);
	await vi.advanceTimersByTimeAsync(2000);
	expect(location.reload).toHaveBeenCalled();
	expect(s.done).toEqual([]);
	expect((kept.get('bx.outbox') as { pending: unknown[] } | undefined)?.pending ?? []).toEqual([]);
	const before = structuredClone(kept.get('bx.game'));
	b.game.save(true);
	expect(kept.get('bx.game')).toEqual(before);
});
