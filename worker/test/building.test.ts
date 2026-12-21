// The company's building on the Dispatcher: the move downtown is bought through the same action path as
// everything else and applied by the server; an upload can't claim a building its charters don't give; an old
// save is moved into the building its charters earned.
import { readFileSync } from 'node:fs';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { makeDispatcher } from './support/harness';
import { buildGraph } from '../../src/lib/game/routing';
import { HQ_PRICE, newGame, type GameState } from '../../src/lib/game/engine';
import { BOSTON } from '../../src/lib/game/city/boston';
import { NEW_YORK } from '../../src/lib/game/city/nyc';
import { withTier } from '../../src/lib/game/meta';

const root = new URL('../../', import.meta.url).pathname;
const T0 = Date.parse('2026-12-14T15:00:00Z');
const net = JSON.parse(readFileSync(`${root}static/data/cities/boston/network.json`, 'utf8'));
const graph = buildGraph(net);
const MAINLINE = BOSTON.ladder.findIndex((t) => t.id === 'mainline');
const nycNet = JSON.parse(readFileSync(`${root}static/data/cities/nyc/network.json`, 'utf8'));
const nycGraph = buildGraph(nycNet);
const RAILROADS = NEW_YORK.ladder.findIndex((t) => t.id === 'trunk');

afterEach(() => {
	vi.useRealTimers();
	vi.restoreAllMocks();
});

async function company(state: GameState) {
	vi.useFakeTimers({ toFake: ['Date'] });
	vi.setSystemTime(T0);
	const { d, priv } = makeDispatcher();
	priv.net = net;
	priv.graph = graph;
	priv.refresh = async () => {};
	priv.nyc.net = nycNet;
	priv.nyc.graph = nycGraph;
	priv.nyc.refresh = async () => {};
	const p = await d.createPlayer();
	const auth = `Bearer ${p.id}.${p.secret}`;
	const up = await d.putSave(auth, { state, baseRev: null });
	return { d, auth, up: up.state as GameState };
}

/** A Boston company holding Mainline, in its own building, with a branch at Downtown Crossing. */
function atMainline(cash: number): GameState {
	const s = withTier(newGame(T0 - 20 * 86_400_000, 'boston'), BOSTON, MAINLINE);
	s.cash = cash;
	s.branches = [{ station: 'place-dwnxg', openedAt: T0 - 86_400_000, day: '2026-12-13' }];
	s.upkeepDay = '2026-12-13';
	return s;
}

describe('the building on the Dispatcher', () => {
	it('sells the move downtown through the action path, once', async () => {
		const { d, auth, up } = await company(atMainline(HQ_PRICE + 500));
		expect(up.building).toEqual({ stage: 2 });
		const r = await d.events(auth, { device: 'device-abcdef', events: [{ type: 'move' }], seqs: [1] });
		expect(r.errors).toEqual([]);
		const s = r.state as GameState;
		expect(s.building).toEqual({ stage: 3, station: 'place-dwnxg' });
		// The price, and a day's rent for the branch, which fell due on the way.
		expect(s.cash).toBeLessThanOrEqual(500);
		expect(s.cash).toBeGreaterThan(300);
		expect(s.log.some((e) => e.code === 'moved')).toBe(true);
		const again = await d.events(auth, { device: 'device-abcdef', events: [{ type: 'move' }], seqs: [2] });
		expect(again.errors).toEqual(['Headquarters is already downtown.']);
		expect((again.state as GameState).cash).toBe(s.cash);
	});

	it('refuses it without the cash or the charter', async () => {
		const poor = await company(atMainline(HQ_PRICE - 1));
		const r = await poor.d.events(poor.auth, { device: 'device-abcdef', events: [{ type: 'move' }], seqs: [1] });
		expect(r.errors[0]).toMatch(/costs \$14,000/);
		expect((r.state as GameState).building?.stage).toBe(2);

		const early = withTier(newGame(T0, 'boston'), BOSTON, MAINLINE - 1);
		early.cash = 50_000;
		const e = await company(early);
		const r2 = await e.d.events(e.auth, { device: 'device-abcdef', events: [{ type: 'move' }], seqs: [1] });
		expect(r2.errors[0]).toMatch(/comes with the Mainline charter/);
	});

	it('keeps an upload to the building its charters give', async () => {
		const s = newGame(T0, 'boston');
		s.building = { stage: 3, station: 'place-dwnxg' };
		const { up } = await company(s);
		expect(up.building ?? { stage: 1 }).toEqual({ stage: 1 });
	});

	it('moves an old save into the building its charters earned', async () => {
		const s = atMainline(2_000) as GameState & { v: number };
		delete s.building;
		s.v = 15;
		const { up } = await company(s);
		expect(up.building).toEqual({ stage: 3, station: 'place-dwnxg' });
		expect(up.cash).toBe(2_000);
		expect(up.branches).toHaveLength(1);
	});
});

/** A New York company holding Railroads, in its own building, with a branch at Union Square. */
function atRailroads(cash: number): GameState {
	const s = withTier(newGame(T0 - 20 * 86_400_000, 'nyc'), NEW_YORK, RAILROADS);
	s.cash = cash;
	s.branches = [{ station: 'nyc:R20', openedAt: T0 - 86_400_000, day: '2026-12-13' }];
	s.upkeepDay = '2026-12-13';
	return s;
}

describe('New York’s building on the Dispatcher', () => {
	it('sells the move downtown with Railroads through the action path', async () => {
		const { d, auth, up } = await company(atRailroads(HQ_PRICE + 500));
		expect(up.building).toEqual({ stage: 2 });
		const r = await d.events(auth, { device: 'device-abcdef', events: [{ type: 'move' }], seqs: [1] });
		expect(r.errors).toEqual([]);
		const s = r.state as GameState;
		expect(s.building).toEqual({ stage: 3, station: 'nyc:R20' });
		expect(s.cash).toBeLessThanOrEqual(500);
		expect(s.log.some((e) => e.code === 'moved')).toBe(true);
	});

	it('refuses it before Railroads, and keeps an upload to what its charters give', async () => {
		const early = withTier(newGame(T0, 'nyc'), NEW_YORK, RAILROADS - 1);
		early.cash = 50_000;
		const e = await company(early);
		expect(e.up.building).toEqual({ stage: 2 });
		const r = await e.d.events(e.auth, { device: 'device-abcdef', events: [{ type: 'move' }], seqs: [1] });
		expect(r.errors[0]).toMatch(/comes with the Railroads charter/);
		const claimed = { ...early, building: { stage: 3 as const, station: 'nyc:R20' } };
		const c = await company(claimed);
		expect(c.up.building).toEqual({ stage: 2 });
	});

	it('gives a save from before New York’s headquarters the stage its charters earned', async () => {
		const s = atRailroads(2_000) as GameState & { v: number };
		s.v = 16;
		const { up } = await company(s);
		expect(up.building).toEqual({ stage: 3, station: 'nyc:R20' });
		expect(up.cash).toBe(2_000);
		expect(up.branches).toHaveLength(1);
	});
});
