// Companies leave the Durable Object's memory when idle (or past the cap) and come back from D1 on their next
// request with nothing lost. Cargo on its way never leaves: the tick settles it.
import { afterEach, describe, expect, it, vi } from 'vitest';
import { makeDispatcher } from './support/harness';
import { newGame, type GameState } from '../../src/lib/game/engine';
import { nextRev, weightKey } from '../src/saving';

const T0 = Date.parse('2026-12-14T15:00:00Z');
const MIN = 60_000;

afterEach(() => {
	vi.useRealTimers();
	vi.restoreAllMocks();
});

function moving(s: GameState): GameState {
	return { ...s, shipments: [{ id: 'sh1', status: 'active', lots: [], contract: { kind: 'parcel' } } as unknown as GameState['shipments'][number]] };
}

async function setup(n: number) {
	vi.useFakeTimers({ toFake: ['Date'] });
	vi.setSystemTime(T0);
	const { d, priv, db } = makeDispatcher();
	const cos: { id: string; auth: string }[] = [];
	for (let i = 0; i < n; i++) {
		const p = await d.createPlayer();
		const auth = `Bearer ${p.id}.${p.secret}`;
		await d.putSave(auth, { state: newGame(T0, 'boston'), baseRev: null });
		cos.push({ id: p.id, auth });
	}
	return { d, priv, db, cos };
}

/** Give a company cargo on its way, as D1 already holds it. */
async function withCargo(priv: any, id: string) {
	const doc = priv.players.get(id);
	doc.state = moving(doc.state);
	doc.rev = nextRev(doc.rev, Date.now());
	await priv.storePlayer(id, doc);
	expect(priv.players.get(id).savedWeight).toBe(weightKey(doc.state));
}

describe('idle companies leave memory', () => {
	it('after ten minutes untouched with no cargo; one with cargo or seen lately stays', async () => {
		const { d, priv, cos } = await setup(3);
		await withCargo(priv, cos[1].id);
		vi.setSystemTime(T0 + 9 * MIN);
		await d.getSave(cos[2].auth);
		await priv.flushWrites(T0 + 9 * MIN);
		expect(priv.players.size).toBe(3);
		vi.setSystemTime(T0 + 11 * MIN);
		await priv.flushWrites(T0 + 11 * MIN);
		expect([...priv.players.keys()].sort()).toEqual([cos[1].id, cos[2].id].sort());
		// Hours later the one with cargo is still there; the other has gone.
		vi.setSystemTime(T0 + 300 * MIN);
		await priv.flushWrites(T0 + 300 * MIN);
		expect([...priv.players.keys()]).toEqual([cos[1].id]);
		expect((await priv.status()).players.evicted).toBe(2);
	});

	it('comes back from D1 on its next request with nothing lost, even what only memory had', async () => {
		const { d, priv, cos } = await setup(1);
		const c = cos[0];
		const doc = priv.players.get(c.id);
		// News that only memory has (plain progress, not due for a write yet), and a device seen a minute ago.
		doc.state = { ...doc.state, seq: doc.state.seq + 7, lastTick: T0 + MIN };
		doc.key = 'moved';
		doc.rev = nextRev(doc.rev, T0 + MIN);
		vi.setSystemTime(T0 + MIN);
		await d.getSave(c.auth);
		const before = { rev: doc.rev, state: JSON.stringify(doc.state), book: JSON.stringify(doc.book) };
		await priv.flushWrites(T0 + 5 * MIN);
		expect(priv.players.has(c.id)).toBe(true);
		vi.setSystemTime(T0 + 12 * MIN);
		await priv.flushWrites(T0 + 12 * MIN);
		expect(priv.players.has(c.id)).toBe(false);
		expect(priv.secrets.has(c.id)).toBe(false);
		// The next pull reads it back: same revision (the device's `since` still matches), same state.
		const same = await d.getSave(c.auth, before.rev);
		expect(same).toMatchObject({ rev: before.rev, unchanged: true });
		const full = await d.getSave(c.auth);
		expect(full.rev).toBe(before.rev);
		expect(JSON.stringify(full.state)).toBe(before.state);
		expect(JSON.stringify(full.book)).toBe(before.book);
		expect(priv.players.has(c.id)).toBe(true);
		// last_seen went with it.
		const { db } = { db: (priv.env as any).DB };
		expect(db.db.prepare('SELECT last_seen FROM players WHERE id = ?').get(c.id)).toEqual({ last_seen: T0 + MIN });
	});

	it('takes an action after coming back, from the copy D1 holds', async () => {
		const { d, priv, cos } = await setup(1);
		const c = cos[0];
		vi.setSystemTime(T0 + 11 * MIN);
		await priv.flushWrites(T0 + 11 * MIN);
		expect(priv.players.size).toBe(0);
		priv.net = {};
		const r = await d.events(c.auth, { device: 'device-abcdef', events: [{ type: 'no-such-thing' }], seqs: [3] });
		expect(r.applied).toBe(3);
		expect(priv.players.get(c.id).seqs).toEqual({ 'device-abcdef': 3 });
	});

	it('stays while a request is under way, and when the write fails', async () => {
		const { priv, db, cos } = await setup(2);
		vi.spyOn(console, 'warn').mockImplementation(() => {});
		let release!: () => void;
		const held = priv.withPlayer(cos[0].id, () => new Promise<void>((r) => (release = r)));
		// The other has something to write, and D1 refuses it.
		const doc = priv.players.get(cos[1].id);
		doc.state = { ...doc.state, seq: doc.state.seq + 1 };
		doc.rev = nextRev(doc.rev, T0 + MIN);
		const batch = db.batch;
		(db as any).batch = async () => {
			throw new Error('D1 down');
		};
		vi.setSystemTime(T0 + 11 * MIN);
		await expect(priv.flushWrites(T0 + 11 * MIN)).rejects.toThrow('D1 down');
		expect(priv.players.size).toBe(2);
		(db as any).batch = batch;
		release();
		await held;
		await new Promise((r) => setTimeout(r, 0)); // the lock is let go just after
		await priv.flushWrites(T0 + 12 * MIN);
		expect(priv.players.size).toBe(0);
	});

	it('past the cap, the least recently seen without cargo leave first; cargo stays even over the cap', async () => {
		const { d, priv, cos } = await setup(5);
		priv.maxPlayers = 2;
		await withCargo(priv, cos[0].id);
		await withCargo(priv, cos[1].id);
		for (const [i, c] of cos.entries()) {
			vi.setSystemTime(T0 + i * 1000);
			await d.getSave(c.auth);
		}
		vi.setSystemTime(T0 + 2 * MIN);
		await priv.flushWrites(T0 + 2 * MIN);
		// Five in memory, cap two: three must go, and only the three without cargo can, oldest first.
		expect([...priv.players.keys()].sort()).toEqual([cos[0].id, cos[1].id].sort());
		priv.maxPlayers = 3;
		await d.getSave(cos[2].auth);
		await d.getSave(cos[3].auth);
		await priv.flushWrites(T0 + 3 * MIN);
		expect(priv.players.has(cos[2].id)).toBe(false);
		expect(priv.players.has(cos[3].id)).toBe(true);
	});

	it('loads a company once when two requests ask at the same moment', async () => {
		const { d, priv, cos } = await setup(1);
		vi.setSystemTime(T0 + 11 * MIN);
		await priv.flushWrites(T0 + 11 * MIN);
		const reads = vi.spyOn(priv, 'readPlayer');
		const [a, b] = await Promise.all([priv.loadPlayer(cos[0].id), priv.loadPlayer(cos[0].id)]);
		expect(a).toBe(b);
		expect(reads).toHaveBeenCalledTimes(1);
	});
});
