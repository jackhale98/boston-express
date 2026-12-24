// The tick's D1 writes: one batch a tick, only the saves that are due, last_seen now and then, and nothing lost
// or overwritten by a stale copy.
import { afterEach, describe, expect, it, vi } from 'vitest';
import { makeDispatcher } from './support/harness';
import { CHECKPOINT_MS, CLOCK_MS, LAST_SEEN_MS, nextRev, saveDue, seenDue, weightKey } from '../src/saving';
import { newGame, type GameState } from '../../src/lib/game/engine';
import { gunzipJson } from '../src/codec';

const T0 = Date.parse('2026-12-14T15:00:00Z');

afterEach(() => {
	vi.useRealTimers();
	vi.restoreAllMocks();
});

/** A state with one shipment moving (enough for hasCargo and weightKey; the tick is stubbed in these tests). */
function moving(s: GameState, id = 'sh1'): GameState {
	return { ...s, shipments: [{ id, status: 'active', lots: [], contract: { kind: 'parcel' } } as unknown as GameState['shipments'][number]] };
}

async function company(d: any, now = T0) {
	vi.setSystemTime(now);
	const p = await d.createPlayer();
	const auth = `Bearer ${p.id}.${p.secret}`;
	await d.putSave(auth, { state: newGame(now, 'boston'), baseRev: null });
	return { id: p.id as string, auth };
}

/** Count D1 batches and the statements in them, and any write run on its own. */
function countWrites(db: any) {
	const n = { batches: 0, statements: 0, alone: 0 };
	let batching = false;
	const prepare = db.prepare.bind(db);
	db.prepare = (sql: string) => {
		const wrap = (st: any): any => ({
			...st,
			bind: (...a: unknown[]) => wrap(st.bind(...a)),
			run: () => {
				if (/^\s*(INSERT|UPDATE|DELETE)/i.test(sql) && !batching) n.alone++;
				return st.run();
			}
		});
		return wrap(prepare(sql));
	};
	const batch = db.batch.bind(db);
	db.batch = async (list: unknown[]) => {
		n.batches++;
		n.statements += list.length;
		batching = true;
		try {
			return await batch(list);
		} finally {
			batching = false;
		}
	};
	return n;
}

describe('the save policy', () => {
	const base = (over: Partial<Parameters<typeof saveDue>[0]> = {}) => {
		const state = moving(newGame(T0, 'boston'));
		return { rev: 5, state, savedRev: 5, savedWeight: weightKey(state), savedAt: T0, savedTick: state.lastTick, ...over };
	};

	it('writes a weighty change at once: money, a shipment taken or finished, news worth a notification', () => {
		const d = base();
		const paid = { ...d.state, cash: d.state.cash + 40 };
		expect(saveDue({ ...d, rev: 6, state: paid }, T0 + 15_000)).toBe(true);
		const done = { ...d.state, shipments: d.state.shipments.map((x) => ({ ...x, status: 'delivered' as const })) };
		expect(saveDue({ ...d, rev: 6, state: done }, T0 + 15_000)).toBe(true);
		const held = { ...d.state, log: [{ id: 99, t: T0, code: 'held', kind: 'bad', text: 'Held' } as GameState['log'][number], ...d.state.log] };
		expect(saveDue({ ...d, rev: 6, state: held }, T0 + 15_000)).toBe(true);
	});

	it('writes a lot boarding, leaving or changing trains at once, and a story beat such as being left behind', () => {
		const lot = { id: 'l1', crates: 2, legs: [], leg: 0, at: 'place-pktrm', state: 'waiting', readyAt: T0 };
		const withLot = (l: object, story: unknown[] = []) => ({ ...moving(newGame(T0, 'boston')), shipments: [{ id: 'sh1', status: 'active', lots: [l], story, contract: { kind: 'parcel' } }] }) as unknown as GameState;
		const waiting = withLot(lot);
		const d = { rev: 5, state: waiting, savedRev: 5, savedWeight: weightKey(waiting), savedAt: T0, savedTick: waiting.lastTick };
		const boarded = withLot({ ...lot, state: 'riding', vehicleId: 'R-1' });
		expect(saveDue({ ...d, rev: 6, state: boarded }, T0 + 15_000)).toBe(true);
		const changing = withLot({ ...lot, leg: 1, state: 'handling', at: 'place-dwnxg' });
		expect(saveDue({ ...d, rev: 6, state: changing }, T0 + 15_000)).toBe(true);
		const leftBehind = withLot(lot, [[3, 'l', 'place-pktrm']]);
		expect(saveDue({ ...d, rev: 6, state: leftBehind }, T0 + 15_000)).toBe(true);
	});

	it('keeps plain progress for the checkpoint', () => {
		const d = base();
		const boarded = { ...d.state, log: [{ id: 99, t: T0, code: 'loaded', kind: 'info', text: 'Loaded' } as GameState['log'][number], ...d.state.log] };
		expect(saveDue({ ...d, rev: 6, state: boarded }, T0 + 15_000)).toBe(false);
		expect(saveDue({ ...d, rev: 6, state: boarded }, T0 + CHECKPOINT_MS - 1)).toBe(false);
		expect(saveDue({ ...d, rev: 6, state: boarded }, T0 + CHECKPOINT_MS)).toBe(true);
	});

	it('writes a moved clock alone only every CLOCK_MS, and an untouched save never', () => {
		const d = base();
		const later = { ...d.state, lastTick: T0 + 60_000 };
		expect(saveDue({ ...d, state: later }, T0 + CLOCK_MS - 1)).toBe(false);
		expect(saveDue({ ...d, state: later }, T0 + CLOCK_MS)).toBe(true);
		expect(saveDue(d, T0 + 24 * 3600_000)).toBe(false);
	});

	it('writes last_seen only when well behind, or for a company leaving memory', () => {
		expect(seenDue(T0 + 60_000, T0)).toBe(false);
		expect(seenDue(T0 + LAST_SEEN_MS, T0)).toBe(true);
		expect(seenDue(T0 + 60_000, T0, true)).toBe(true);
		expect(seenDue(T0, T0, true)).toBe(false);
	});

	it('moves revisions on, never below the clock in seconds', () => {
		expect(nextRev(7, T0)).toBe(Math.floor(T0 / 1000));
		expect(nextRev(Math.floor(T0 / 1000), T0)).toBe(Math.floor(T0 / 1000) + 1);
		// After a restart from an older row, the next revision still beats any handed out before.
		const handedOut = nextRev(nextRev(10, T0), T0 + 15_000);
		expect(nextRev(10, T0 + 60_000)).toBeGreaterThan(handedOut);
	});
});

describe('the tick writes in one batch', () => {
	it('one batch for every company due, the trips and last_seen; none written on their own', async () => {
		vi.useFakeTimers({ toFake: ['Date'] });
		const { d, priv, db } = makeDispatcher();
		priv.net = {};
		priv.activeLoaded = true;
		const cos: { id: string; auth: string }[] = [];
		for (let i = 0; i < 4; i++) cos.push(await company(d));
		// Cargo on the move for each, as D1 already holds it.
		for (const c of cos) {
			const state = moving(priv.players.get(c.id).state);
			Object.assign(priv.players.get(c.id), { state, savedWeight: weightKey(state) });
		}
		const n = countWrites(db);
		// The tick's settling, stubbed: two companies are paid (weighty), two only make progress (checkpoint).
		priv.settleOne = vi.fn(async (id: string, now: number) => {
			const doc = priv.players.get(id);
			const pay = cos.findIndex((c) => c.id === id) < 2;
			doc.state = { ...doc.state, lastTick: now, cash: doc.state.cash + (pay ? 50 : 0), seq: doc.state.seq + 1 };
			doc.key = String(Math.random());
			doc.rev = nextRev(doc.rev, now);
			return [];
		});
		priv.writeTrips([{ serviceDay: '2026-12-14', tripId: 't1', routeId: 'Red', direction: 0, vehicle: 'v', stops: [['place-pktrm', 1]] }]);
		const at = T0 + 15_000;
		vi.setSystemTime(at);
		await priv.settlePlayers(at);
		await priv.flushWrites(at);
		expect(n.batches).toBe(1);
		expect(n.alone).toBe(0);
		// Two weighty saves and one trip; the progress-only two wait for the checkpoint.
		expect(n.statements).toBe(3);
		expect(db.db.prepare('SELECT COUNT(*) AS n FROM trips').get()).toEqual({ n: 1 });

		// Ticks later, all four are at the checkpoint: one batch again.
		const later = T0 + CHECKPOINT_MS + 15_000;
		vi.setSystemTime(later);
		await priv.settlePlayers(later);
		await priv.flushWrites(later);
		expect(n.batches).toBe(2);
		expect(n.alone).toBe(0);
		for (const c of cos) expect(priv.players.get(c.id).savedRev).toBe(priv.players.get(c.id).rev);
		const row = db.db.prepare('SELECT rev, state FROM saves WHERE player_id = ?').get(cos[3].id) as { rev: number; state: Uint8Array };
		expect(row.rev).toBe(priv.players.get(cos[3].id).rev);
		expect((await gunzipJson<{ state: GameState }>(row.state)).state.lastTick).toBe(later);
	});

	it('one company that can’t be written out keeps nobody else’s from being saved, and shows on /health', async () => {
		vi.useFakeTimers({ toFake: ['Date'] });
		vi.spyOn(console, 'error').mockImplementation(() => {});
		const { d, priv } = makeDispatcher();
		const [broken, fine] = [await company(d), await company(d)];
		for (const c of [broken, fine]) {
			const doc = priv.players.get(c.id);
			Object.assign(doc, { state: { ...doc.state, cash: doc.state.cash + 5 }, rev: nextRev(doc.rev, T0 + 15_000) });
		}
		priv.players.get(broken.id).state.shipments = [{ id: 'S1', status: 'active' }];
		await priv.flushWrites(T0 + 15_000);
		expect(priv.players.get(fine.id).savedRev).toBe(priv.players.get(fine.id).rev);
		expect((await d.status()).writes).toMatchObject({ failed: 1, lastError: expect.stringMatching(/^one company: /) });
	});

	it('a damaged upload is turned down and never reaches the tick', async () => {
		vi.useFakeTimers({ toFake: ['Date'] });
		vi.setSystemTime(T0);
		const { d, priv } = makeDispatcher();
		const p = await d.createPlayer();
		const auth = `Bearer ${p.id}.${p.secret}`;
		const route = { id: 'm', from: 'a', to: 'b', crates: 4, everyMin: 240, rate: 10, nextAt: T0, runs: 0 };
		const mail = (over: object, n = 1) => ({ ...newGame(T0), mail: Array.from({ length: n }, (_, i) => ({ ...route, id: `m${i}`, ...over })) });
		for (const state of [
			{ ...newGame(T0), shipments: [{ id: 'S1', status: 'active', contract: { id: 'x', kind: 'parcels' }, lots: 'x' }] },
			mail({ everyMin: 0 }),
			mail({}, 4000)
		])
			await expect(d.putSave(auth, { state: state as unknown as GameState, baseRev: null })).rejects.toMatchObject({ status: 400 });
		expect(priv.players.size).toBe(0);
		await d.putSave(auth, { state: mail({}), baseRev: null });
		expect(priv.players.size).toBe(1);
	});

	it('knows which of a device’s actions an upload already holds', async () => {
		vi.useFakeTimers({ toFake: ['Date'] });
		vi.setSystemTime(T0);
		const { d, priv } = makeDispatcher();
		const p = await d.createPlayer();
		await d.putSave(`Bearer ${p.id}.${p.secret}`, { state: newGame(T0), baseRev: null, device: 'device-abcdef', seq: 3 });
		expect(priv.players.get(p.id).seqs).toEqual({ 'device-abcdef': 3 });
	});

	it('writes a boarding in the same tick', async () => {
		vi.useFakeTimers({ toFake: ['Date'] });
		const { d, priv, db } = makeDispatcher();
		priv.net = {};
		priv.activeLoaded = true;
		const c = await company(d);
		const lot = { id: 'l1', crates: 2, legs: [], leg: 0, at: 'place-pktrm', state: 'waiting', readyAt: T0 };
		const doc = priv.players.get(c.id);
		const state = { ...doc.state, shipments: [{ id: 'sh1', status: 'active', lots: [lot], contract: { kind: 'parcel' } }] } as unknown as GameState;
		Object.assign(doc, { state, savedWeight: weightKey(state) });
		const n = countWrites(db);
		// The tick's settling, stubbed: the lot boards a train.
		priv.settleOne = vi.fn(async (id: string, now: number) => {
			const x = priv.players.get(id);
			x.state = { ...x.state, lastTick: now, shipments: [{ ...x.state.shipments[0], lots: [{ ...lot, state: 'riding', vehicleId: 'R-1547', boardedAt: now }] }] };
			x.key = 'boarded';
			x.rev = nextRev(x.rev, now);
			return [];
		});
		const at = T0 + 15_000;
		vi.setSystemTime(at);
		await priv.settlePlayers(at);
		await priv.flushWrites(at);
		expect(n.batches).toBe(1);
		const row = db.db.prepare('SELECT rev, state FROM saves WHERE player_id = ?').get(c.id) as { rev: number; state: Uint8Array };
		expect(row.rev).toBe(priv.players.get(c.id).rev);
		const saved = (await gunzipJson<{ state: GameState }>(row.state)).state;
		expect(saved.shipments[0].lots[0]).toMatchObject({ state: 'riding', vehicleId: 'R-1547', boardedAt: at });
	});

	it('writes nothing in a tick where nothing is due', async () => {
		vi.useFakeTimers({ toFake: ['Date'] });
		const { d, priv, db } = makeDispatcher();
		await company(d);
		const n = countWrites(db);
		await priv.flushWrites(T0 + 15_000);
		expect(n.batches).toBe(0);
	});

	it('never lets an older copy overwrite a newer one written meanwhile', async () => {
		vi.useFakeTimers({ toFake: ['Date'] });
		const { d, priv, db } = makeDispatcher();
		const c = await company(d);
		const doc = priv.players.get(c.id);
		doc.state = { ...doc.state, cash: doc.state.cash + 10 };
		doc.rev = nextRev(doc.rev, T0 + 15_000);
		const stale = await priv.saveStatement(c.id, doc, T0 + 15_000);
		// A player's action lands first, with a newer revision.
		const newer = { ...doc, rev: doc.rev + 1, state: { ...doc.state, cash: 777 } };
		await priv.storePlayer(c.id, newer);
		await db.batch([stale.stmt]);
		const row = db.db.prepare('SELECT rev, state FROM saves WHERE player_id = ?').get(c.id) as { rev: number; state: Uint8Array };
		expect(row.rev).toBe(newer.rev);
		expect((await gunzipJson<{ state: GameState }>(row.state)).state.cash).toBe(777);
	});

	it('keeps saves due and trips queued when the batch fails', async () => {
		vi.useFakeTimers({ toFake: ['Date'] });
		vi.spyOn(console, 'warn').mockImplementation(() => {});
		const { d, priv, db } = makeDispatcher();
		const c = await company(d);
		const doc = priv.players.get(c.id);
		doc.state = { ...doc.state, cash: doc.state.cash + 10 };
		doc.rev = nextRev(doc.rev, T0 + 15_000);
		priv.writeTrips([{ serviceDay: '2026-12-14', tripId: 't1', routeId: 'Red', direction: 0, vehicle: 'v', stops: [] }]);
		const batch = db.batch;
		(db as any).batch = async () => {
			throw new Error('D1 overloaded');
		};
		await expect(priv.flushWrites(T0 + 15_000)).rejects.toThrow('D1 overloaded');
		expect(priv.players.get(c.id).savedRev).toBeLessThan(priv.players.get(c.id).rev);
		expect(priv.tripRows).toHaveLength(1);
		(db as any).batch = batch;
		await priv.flushWrites(T0 + 30_000);
		expect(priv.players.get(c.id).savedRev).toBe(priv.players.get(c.id).rev);
		expect(priv.tripRows).toHaveLength(0);
		expect(db.db.prepare('SELECT COUNT(*) AS n FROM trips').get()).toEqual({ n: 1 });
	});
});

describe('requests', () => {
	it('a pull writes nothing; last_seen follows in a tick batch once it is a quarter hour behind', async () => {
		vi.useFakeTimers({ toFake: ['Date'] });
		const { d, priv, db } = makeDispatcher();
		const c = await company(d);
		const n = countWrites(db);
		for (let t = T0; t < T0 + LAST_SEEN_MS; t += 15_000) {
			vi.setSystemTime(t);
			await d.getSave(c.auth);
			await priv.flushWrites(t);
		}
		expect(n.batches + n.alone).toBe(0);
		vi.setSystemTime(T0 + LAST_SEEN_MS);
		await d.getSave(c.auth);
		await priv.flushWrites(T0 + LAST_SEEN_MS);
		expect(n.batches).toBe(1);
		expect(n.statements).toBe(1);
		expect(db.db.prepare('SELECT last_seen FROM players WHERE id = ?').get(c.id)).toEqual({ last_seen: T0 + LAST_SEEN_MS });
	});

	it('actions that change nothing write nothing and keep the revision', async () => {
		vi.useFakeTimers({ toFake: ['Date'] });
		const { d, priv, db } = makeDispatcher();
		priv.net = {};
		const c = await company(d);
		const rev = priv.players.get(c.id).rev;
		const n = countWrites(db);
		const r = await d.events(c.auth, { device: 'device-abcdef', events: [{ type: 'no-such-thing' }], seqs: [1] });
		expect(r.errors).toHaveLength(1);
		expect(r.applied).toBe(1);
		// The device's number moved on (so it stops resending), which is worth keeping.
		expect(n.batches).toBe(1);
		const again = await d.events(c.auth, { device: 'device-abcdef', events: [{ type: 'no-such-thing' }], seqs: [1] });
		expect(again.rev).toBe(r.rev);
		expect(n.batches).toBe(1);
		expect(r.rev).toBeGreaterThan(rev);
	});
});
