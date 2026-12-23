// One company, several cities: a home city with its own charter, offices elsewhere with theirs.
import { afterAll, describe, expect, it } from 'vitest';
import { cityNet } from '../../../../scripts/sim/city';
import { checkUpload, ENGINE_VERSION, migrate, newGame, settle, type Ctx, type GameState, type LedgerEntry } from '../engine';
import { CITIES, chartersTo, cityPack, homeOf, kindTier, modesFor, tierIn, unlocked } from '../meta';
import { buildGraph } from '../routing';
import { BOSTON } from './boston';
import { officeCost } from '../company';
import type { CityPack } from './pack';

const T0 = Date.parse('2026-12-15T16:00:00Z');
const net = cityNet();
const graph = buildGraph(net);

// A small second city with no buses, no boats and no mail: three charters.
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
const delivered = (city: string | undefined, n: number): LedgerEntry[] =>
	Array.from({ length: n }, (_, i) => ({ contractId: `c${i}`, ...(city ? { city } : {}), day: '2026-12-15', kind: 'parcels', payout: 10, tariff: 1, minutes: 10, onTime: true, routes: ['Red'], to: 'a1' }));

describe('a company and its cities', () => {
	it('is founded in a home city, Boston unless it says otherwise', () => {
		expect(newGame(T0).city).toBe('boston');
		expect(newGame(T0, 'testville').city).toBe('testville');
		expect(homeOf(newGame(T0, 'testville')).name).toBe('Testville');
		expect(newGame(T0).offices).toEqual({});
	});

	it('holds a charter per city, and nothing where it has no office', () => {
		const s: GameState = { ...newGame(T0), charters: chartersTo(BOSTON, 4), offices: { testville: { charters: chartersTo(TESTVILLE, 1), openedAt: T0 } } };
		expect(tierIn(s, BOSTON)).toBe(4);
		expect(tierIn(s, TESTVILLE)).toBe(1);
		expect(tierIn(newGame(T0), TESTVILLE)).toBe(-1);
		expect(modesFor(TESTVILLE, -1)).toEqual([]);
	});

	it('reads each city’s ladder by name: no bus charter, no boats, no mail in Testville', () => {
		expect(kindTier(TESTVILLE, 'harbor')).toBe(-1);
		expect(kindTier(TESTVILLE, 'perishables')).toBe(2);
		expect(unlocked(TESTVILLE, 2, 'mail')).toBe(false);
		expect(unlocked(TESTVILLE, 2, 'branches')).toBe(true);
		expect(modesFor(TESTVILLE, 2)).not.toContain('ferry');
	});

	it('won’t take work in a city without an office', () => {
		const s = newGame(T0);
		const ev = { type: 'accept' as const, contract: { id: 'x', kind: 'parcels' } as never, option: { legs: [], tariff: 0 } as never };
		expect(() => settle(s, ev, ctxIn(TESTVILLE))).toThrow(/Open an office in Testville/);
	});

	it('raises an office’s charter on the work done in that city only', () => {
		let s: GameState = { ...newGame(T0), offices: { testville: { charters: ['cartage'], openedAt: T0 } }, ledger: [...delivered(undefined, 30), ...delivered('testville', 2)] };
		s = settle(s, { type: 'catchup' }, ctxIn(TESTVILLE));
		expect(tierIn(s, TESTVILLE)).toBe(1); // two Testville deliveries: Heavy freight there
		expect(tierIn(s, BOSTON)).toBe(0); // home charters move only when Boston is played
		expect(s.log[0].text).toMatch(/New charter: Heavy freight/);
		s = settle(s, { type: 'catchup' }, ctxIn(BOSTON));
		expect(tierIn(s, BOSTON)).toBeGreaterThan(0); // thirty Boston deliveries count in Boston
		expect(tierIn(s, TESTVILLE)).toBe(1);
	});
});

describe('saves', () => {
	it('opens an office in another city once the home charter allows it, for a price', () => {
		const rulesTier = BOSTON.ladder.findIndex((t) => t.features?.includes('offices'));
		expect(rulesTier).toBeGreaterThan(0);
		const early: GameState = { ...newGame(T0), cash: 100_000, charters: chartersTo(BOSTON, rulesTier - 1) };
		expect(() => settle(early, { type: 'open-office', at: 'testville' }, ctxIn(BOSTON))).toThrow(/Dispatcher rules charter/);
		const poor: GameState = { ...newGame(T0), cash: 100, charters: chartersTo(BOSTON, rulesTier) };
		expect(() => settle(poor, { type: 'open-office', at: 'testville' }, ctxIn(BOSTON))).toThrow(/costs \$50,000/);
		let s: GameState = { ...newGame(T0), cash: 100_000, charters: chartersTo(BOSTON, rulesTier), building: { stage: 2 } };
		s = settle(s, { type: 'open-office', at: 'testville' }, ctxIn(BOSTON));
		expect(s.offices.testville).toEqual({ charters: [TESTVILLE.ladder[0].id], openedAt: T0 });
		expect(s.cash).toBe(50_000);
		expect(s.log[0].code).toBe('office-opened');
		expect(tierIn(s, TESTVILLE)).toBe(0);
		expect(() => settle(s, { type: 'open-office', at: 'testville' }, ctxIn(BOSTON))).toThrow(/already has an office/);
		expect(() => settle(s, { type: 'open-office', at: 'boston' }, ctxIn(BOSTON))).toThrow(/already has an office/);
		expect(() => settle(s, { type: 'open-office', at: 'toString' }, ctxIn(BOSTON))).toThrow(/No such city/);
		// Provisional prices, to be tuned in the simulator: a first office $50,000, a second $80,000.
		expect([officeCost(0), officeCost(1)]).toEqual([50_000, 80_000]);
	});

	it('version 6 companies were all Boston’s', () => {
		const old: any = { ...newGame(T0), v: 6 };
		delete old.city;
		delete old.offices;
		const s = migrate(old, T0);
		expect(s.v).toBe(ENGINE_VERSION);
		expect(s.city).toBe('boston');
		expect(s.offices).toEqual({});
	});

	it('an upload must name a known city and sensible offices', () => {
		expect(() => checkUpload({ ...newGame(T0), city: 'atlantis' }, T0)).toThrow(/home city/);
		expect(() => checkUpload({ ...newGame(T0), offices: { atlantis: { charters: ['cartage'], openedAt: 0 } } }, T0)).toThrow(/unknown city/);
		expect(() => checkUpload({ ...newGame(T0), offices: { testville: { charters: ['nowhere'], openedAt: 0 } } }, T0)).toThrow(/Testville charter/);
		expect(tierIn(checkUpload({ ...newGame(T0), offices: { testville: { charters: chartersTo(TESTVILLE, 1), openedAt: 0 } } }, T0), TESTVILLE)).toBe(1);
	});
});
describe('New York’s Street routes charter', () => {
	const at = Date.parse('2026-12-23T15:00:00Z');
	const ny = cityPack('nyc');
	const holding = (...charters: string[]) => migrate({ ...newGame(at, 'nyc'), charters } as GameState, at);
	it('comes with any charter past it, for companies there before it was', () => {
		const s = holding('cartage', 'heavy', 'perishables', 'trunk');
		expect(ny.ladder[tierIn(s, ny)].id).toBe('trunk');
		expect(modesFor(ny, tierIn(s, ny))).toContain('bus');
		expect(kindTier(ny, 'street')).toBeLessThan(tierIn(s, ny));
	});
	it('is still ahead of a company on Heavy freight', () => {
		const s = holding('cartage', 'heavy');
		expect(modesFor(ny, tierIn(s, ny))).not.toContain('bus');
	});
});
describe('New York’s Harbor charter', () => {
	it('sits after Railroads, and older saves keep their New York charters by name', () => {
		const ny = cityPack('nyc');
		expect(ny.ladder.map((t) => t.id)).toEqual(['cartage', 'heavy', 'street', 'perishables', 'trunk', 'harbor', 'mail', 'rules', 'rescue']);
		const old = { ...newGame(Date.parse('2026-12-17T15:00:00Z'), 'nyc'), v: 8, tier: 5 } as GameState; // Rules, before Harbor
		const home = migrate(old, Date.parse('2026-12-17T15:00:00Z'));
		expect(ny.ladder[tierIn(home, ny)].id).toBe('rules');
		const boston = { ...newGame(Date.parse('2026-12-17T15:00:00Z')), v: 8, tier: 5, offices: { nyc: { tier: 4, openedAt: 0 } } } as unknown as GameState;
		const moved = migrate(boston, Date.parse('2026-12-17T15:00:00Z'));
		expect(tierIn(moved, BOSTON)).toBe(5);
		expect(ny.ladder[tierIn(moved, ny)].id).toBe('mail');
	});
});
