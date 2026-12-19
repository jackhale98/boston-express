// What belongs to one city: its medals toward "every station on the network", its reputation toward its
// charters, and its branch prices.
import { afterAll, describe, expect, it } from 'vitest';
import { BOSTON } from './city/boston';
import type { CityPack } from './city/pack';
import { branchCost, MILESTONES } from './company';
import { linesFor, milestoneStats, migrate, newGame, progressOf, settle, type Ctx, type GameState } from './engine';
import { fixtureNet } from './fixtures';
import { CITIES, chartersTo } from './meta';
import { buildGraph } from './routing';

const net = fixtureNet();
const graph = buildGraph(net);
const T0 = Date.parse('2026-12-15T17:00:00Z');

// A second city with branch offices from its third charter (it plays on the same made-up network).
const TESTVILLE: CityPack = {
	...BOSTON,
	id: 'testville',
	name: 'Testville',
	levelCap: 'heavy',
	ladder: [
		{ ...BOSTON.ladder[0], features: [] },
		{ ...BOSTON.ladder[1], need: { deliveries: 2 } },
		{ id: 'fresh', name: 'Fresh goods', rule: 'Fish.', need: { deliveries: 4 }, kinds: ['perishables'], upgrades: [], features: ['branches'] }
	],
	clients: BOSTON.clients.filter((c) => !c.kinds.some((k) => ['street', 'harbor', 'mainline', 'mail'].includes(k))),
	objectives: BOSTON.objectives.filter((o) => !o.after)
};
CITIES[TESTVILLE.id] = TESTVILLE;
afterAll(() => {
	delete CITIES[TESTVILLE.id];
});
const ctxIn = (city: CityPack, now = T0): Ctx => ({ city, net, graph, now });
const network = MILESTONES.find((m) => m.id === 'network')!;

describe('one city’s record', () => {
	it('counts only this network’s medals toward every station on the network', () => {
		const lines = linesFor(net);
		const s = newGame(T0);
		// As many New York medals as this network has lines, and none here.
		s.medals = lines.map((_, i) => ({ routeId: `nyc:L${i}`, t: T0 }));
		const x = milestoneStats(s, net);
		expect(x.medals).toBe(lines.length);
		expect(x.allMedals).toBe(0);
		expect(network.met(x)).toBe(false);
		expect(network.progress?.(x)).toEqual([0, lines.length]);
		s.medals.push(...lines.map((l) => ({ routeId: l.id, t: T0 })));
		expect(network.met(milestoneStats(s, net))).toBe(true);
		// Through the engine too: New York's medals don't earn Boston's history.
		const t = newGame(T0);
		t.medals = lines.map((_, i) => ({ routeId: `nyc:L${i}`, t: T0 }));
		const after = settle(t, { type: 'catchup' }, ctxIn(BOSTON));
		expect(after.milestones.some((m) => m.id === 'network')).toBe(false);
	});

	it('counts only this city’s reputation toward its charters', () => {
		const s: GameState = { ...newGame(T0), rep: { Red: 30, Orange: 12, 'nyc:A': 25, 'nyc:7': 4 } };
		expect(progressOf(s, 'boston').repTotal).toBe(42);
		expect(progressOf(s, 'nyc').repTotal).toBe(29);
		expect(progressOf(s).repTotal).toBe(71);
		// New York's Railroads charter asks for 40: Boston's 42 no longer meets it.
		const ny = CITIES.nyc;
		const trunk = ny.ladder.find((t) => t.id === 'trunk')!;
		expect(trunk.need.repTotal).toBeGreaterThan(progressOf(s, 'nyc').repTotal);
	});
});

describe('branch prices by city', () => {
	const branchesAt = (stations: string[]) => stations.map((station) => ({ station, openedAt: T0, day: '2026-12-15' }));

	it('prices a new city’s first branch as a first branch, and the home city’s by its own', () => {
		// What the log says it cost (milestones for the company's branch count may pay out at the same time).
		const paid = (x: GameState) => Number(/for \$([\d,]+)/.exec(x.log.find((e) => e.code === 'branch-opened')!.text)![1].replace(',', ''));
		let s: GameState = { ...newGame(T0), cash: 100_000, charters: chartersTo(BOSTON, 7), offices: { testville: { charters: chartersTo(TESTVILLE, 2), openedAt: T0 } }, branches: branchesAt(['a1', 'a2', 'a3']) };
		s = settle(s, { type: 'open-branch', station: 'b1' }, ctxIn(TESTVILLE));
		expect(paid(s)).toBe(branchCost(0));
		expect(s.cash).toBe(100_000 - branchCost(0));
		expect(s.branches.at(-1)).toMatchObject({ station: 'b1', city: 'testville' });
		s = settle(s, { type: 'open-branch', station: 'b2' }, ctxIn(TESTVILLE));
		expect(paid(s)).toBe(branchCost(1));
		// Back home: the fourth Boston branch, whatever Testville has.
		s = settle(s, { type: 'open-branch', station: 'a4' }, ctxIn(BOSTON));
		expect(paid(s)).toBe(branchCost(3));
		expect(s.branches.at(-1)!.city).toBeUndefined();
	});

	it('sells a branch that closes for unpaid rent by its own city’s price', () => {
		const s: GameState = {
			...newGame(T0),
			cash: 0,
			charters: chartersTo(BOSTON, 7),
			offices: { testville: { charters: chartersTo(TESTVILLE, 2), openedAt: T0 } },
			branches: [...branchesAt(['a1', 'a2', 'a3']), { station: 'b1', openedAt: T0, day: '2026-12-15', city: 'testville' }],
			upkeepDay: '2026-12-14',
			businessDay: '2026-12-14'
		};
		const after = settle(s, { type: 'catchup' }, ctxIn(BOSTON));
		const lost = after.log.find((e) => e.code === 'branch-lost' && /B1/.test(e.text));
		expect(lost?.text).toContain(`$${Math.round(branchCost(0) * 0.4)}`);
	});

	it('version 10 saves name each branch’s city from its station', () => {
		const boston = migrate({ ...newGame(T0), v: 10, branches: branchesAt(['place-pktrm', 'nyc:701']) }, T0);
		expect(boston.branches.map((b) => b.city)).toEqual([undefined, 'nyc']);
		const york = migrate({ ...newGame(T0, 'nyc'), v: 10, branches: branchesAt(['nyc:701', 'place-pktrm']) }, T0);
		expect(york.branches.map((b) => b.city)).toEqual([undefined, 'boston']);
	});
});
