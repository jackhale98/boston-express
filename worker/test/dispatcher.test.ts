import { describe, expect, it, vi } from 'vitest';
import { makeDispatcher } from './support/harness';

const quiet = () => {
	vi.spyOn(console, 'error').mockImplementation(() => {});
	vi.spyOn(console, 'warn').mockImplementation(() => {});
};

/** Replace every stage of the tick with a spy, so each can be made to fail on its own. */
function stubStages(priv: any) {
	const s = {
		boston: vi.fn(async () => {}),
		nyc: vi.fn(async () => {}),
		nycTrips: vi.fn(async () => {}),
		settle: vi.fn(async () => {}),
		sweep: vi.fn(async () => {}),
		stats: vi.fn(async () => {})
	};
	priv.refresh = s.boston;
	priv.nyc.refresh = s.nyc;
	priv.recordNycTrips = s.nycTrips;
	priv.settlePlayers = s.settle;
	priv.sweep = s.sweep;
	priv.foldStats = s.stats;
	return s;
}

describe('the tick', () => {
	it('runs every stage when Boston fails to refresh, and says which failed', async () => {
		quiet();
		const { d, priv, alarm } = makeDispatcher();
		const s = stubStages(priv);
		s.boston.mockRejectedValue(new Error('MBTA 429 for /vehicles'));
		await d.alarm();
		for (const f of Object.values(s)) expect(f).toHaveBeenCalledTimes(1);
		expect(priv.lastError).toBe('boston: MBTA 429 for /vehicles');
		expect(alarm()).toBeGreaterThan(Date.now());
	});

	it('carries on past a failing middle stage, and names every stage that failed', async () => {
		quiet();
		const { d, priv } = makeDispatcher();
		const s = stubStages(priv);
		s.settle.mockRejectedValue(new Error('D1 down'));
		s.stats.mockRejectedValue(new Error('too many rows'));
		await d.alarm();
		expect(s.sweep).toHaveBeenCalledTimes(1);
		expect(s.stats).toHaveBeenCalledTimes(1);
		expect(priv.lastError).toBe('settle: D1 down; stats: too many rows');
	});

	it('clears lastError once a tick goes through', async () => {
		quiet();
		const { d, priv } = makeDispatcher();
		const s = stubStages(priv);
		s.nyc.mockRejectedValueOnce(new Error('feeds down'));
		await d.alarm();
		expect(priv.lastError).toBe('nyc: feeds down');
		await d.alarm();
		expect(priv.lastError).toBe('');
	});

	it('keeps lastError short', async () => {
		quiet();
		const { d, priv } = makeDispatcher();
		const s = stubStages(priv);
		for (const f of Object.values(s)) f.mockRejectedValue(new Error('x'.repeat(500)));
		await d.alarm();
		expect(priv.lastError.length).toBeLessThanOrEqual(200);
	});
});

describe('settling companies', () => {
	it('settles the rest when one company fails', async () => {
		quiet();
		const { priv } = makeDispatcher();
		priv.net = {};
		priv.activeLoaded = true;
		for (const id of ['a', 'b', 'c']) priv.players.set(id, {});
		const settled: string[] = [];
		priv.settleOne = vi.fn(async (id: string) => {
			if (id === 'b') throw new Error('bad save');
			settled.push(id);
			return [];
		});
		await priv.settlePlayers(Date.now());
		expect(settled).toEqual(['a', 'c']);
	});

	it('loads every other active company when one save is damaged', async () => {
		quiet();
		const { priv, db } = makeDispatcher();
		priv.net = {};
		const now = Date.now();
		for (const id of ['a', 'b', 'c']) {
			db.db.prepare('INSERT INTO players (id, secret_hash, created_at, last_seen) VALUES (?, ?, ?, ?)').run(id, 'h', now, now);
			db.db.prepare('INSERT INTO saves (player_id, rev, engine, state, active, updated_at) VALUES (?, 1, 10, ?, 1, ?)').run(id, new Uint8Array([1, 2, 3]), now);
		}
		const loaded: string[] = [];
		priv.loadPlayer = vi.fn(async (id: string) => {
			if (id === 'b') throw new Error('not gzip');
			loaded.push(id);
			return null;
		});
		priv.settleOne = vi.fn(async () => []);
		await priv.settlePlayers(now);
		expect(loaded.sort()).toEqual(['a', 'c']);
		expect(priv.activeLoaded).toBe(true);
	});

	it('settles a city only on trains seen in the last two minutes', () => {
		const { priv } = makeDispatcher();
		const now = Date.now();
		priv.at = now - 30_000;
		priv.nyc.at = now - 5 * 60_000;
		expect(priv.feedFresh('boston', now)).toBe(true);
		expect(priv.feedFresh('nyc', now)).toBe(false);
		priv.at = now - 3 * 60_000;
		expect(priv.feedFresh('boston', now)).toBe(false);
		priv.at = 0;
		expect(priv.feedFresh('boston', now)).toBe(false);
	});
});
