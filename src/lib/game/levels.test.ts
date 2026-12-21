// Improvements city by city (engine 14): each city's own levels, the company-wide Telegraph office and Insurance,
// one purse, the office price, home against away, and the migration of saves from before.
import { describe, expect, it } from 'vitest';
import { BOSTON } from './city/boston';
import { NEW_YORK } from './city/nyc';
import { fixtureNet } from './fixtures';
import { firstBalance } from './firstBalance';
import {
	ENGINE_VERSION,
	OFFICE_PRICE,
	UPGRADE_PRICES,
	atCity,
	capacity,
	changeMinutes,
	checkUpload,
	handlingMinutes,
	levelsAllowed,
	levelsIn,
	lineIn,
	migrate,
	newGame,
	optionsForContract,
	settle,
	shopFor,
	trainSpace,
	upgradeCost,
	windowFor,
	type Contract,
	type Ctx,
	type GameState,
	type Shipment
} from './engine';
import { chartersTo, conditions, tierIn } from './meta';
import { buildGraph } from './routing';
import type { CityPack } from './city/pack';

const T0 = Date.parse('2026-12-17T16:00:00Z');
const net = fixtureNet();
const graph = buildGraph(net);
// Both cities play on the same made-up network: the rules under test don't care whose trains they are.
const ctxIn = (city: CityPack, now = T0): Ctx => ({ city, net, graph, now });

/** A Boston company far up its ladder, with every level its charters allow, and an office in New York. */
function bostonWithOffice(nycTier = 0): GameState {
	return {
		...newGame(T0),
		cash: 50_000,
		charters: chartersTo(BOSTON, 8),
		upgrades: { porters: 6, depot: 5, telegraph: 5, insurance: 3, wagons: 4, hoist: 3, cold: 4, charters: 5 },
		charterLine: 'A',
		offices: { nyc: { charters: chartersTo(NEW_YORK, nycTier), openedAt: T0 } }
	};
}

const job = (id: string): Contract => ({ id, day: '2026-12-17', kind: 'parcels', goods: 'parcels', crates: 4, from: 'a1', to: 'a3', km: 3, bestMin: 12, windowMin: 40, rate: 1.6 });
const activeAt = (id: string, city?: string): Shipment =>
	({ id, ...(city ? { city } : {}), contract: job(`busy-${id}`), acceptedAt: T0, tariff: 1, window: 40, payMul: 1, status: 'active', lots: [] }) as unknown as Shipment;

describe('levels city by city', () => {
	it('reads the home city’s levels from the company, an office’s from the office, with the company-wide two', () => {
		const s = bostonWithOffice(2);
		s.offices.nyc.upgrades = { porters: 2, wagons: 1 };
		expect(levelsIn(s, BOSTON)).toBe(s.upgrades);
		expect(levelsIn(s, 'nyc')).toEqual({ porters: 2, depot: 0, telegraph: 5, insurance: 3, wagons: 1, hoist: 0, cold: 0, charters: 0 });
		// A city with no office holds none of its own, but the company's telegraph and insurance still count.
		const lone = newGame(T0);
		lone.upgrades.telegraph = 2;
		expect(levelsIn(lone, NEW_YORK)).toMatchObject({ telegraph: 2, porters: 0 });
	});

	it('buys a city’s own levels in the city being played, at the office price away from home, from the one purse', () => {
		let s = bostonWithOffice(0);
		const price = UPGRADE_PRICES.porters[0];
		s = settle(s, { type: 'buy', upgrade: 'porters', city: 'nyc' }, ctxIn(NEW_YORK));
		expect(s.offices.nyc.upgrades).toEqual({ porters: 1 });
		expect(s.upgrades.porters).toBe(6);
		expect(s.cash).toBe(50_000 - Math.round(price * OFFICE_PRICE));
		expect(s.log[0].text).toBe('Porters upgraded to level 1 in New York.');
		// The Boston purse paid for it, and a Boston purchase comes out of the same cash.
		const before = s.cash;
		s.upgrades.depot = 4;
		s = settle(s, { type: 'buy', upgrade: 'depot' }, ctxIn(BOSTON));
		expect(s.cash).toBe(before - UPGRADE_PRICES.depot[4]);
		expect(s.upgrades.depot).toBe(5);
		expect(levelsIn(s, NEW_YORK).depot).toBe(0);
	});

	it('opens an office’s levels with the charters held there, not at home', () => {
		const s = bostonWithOffice(0);
		s.offices.nyc.upgrades = { porters: 2 };
		// Boston holds every charter, but New York's ladder decides New York's levels.
		expect(() => settle(s, { type: 'buy', upgrade: 'porters' }, ctxIn(NEW_YORK))).toThrow(/Level 3 of Porters comes with the Perishables charter in New York/);
		expect(() => settle(s, { type: 'buy', upgrade: 'hoist' }, ctxIn(NEW_YORK))).toThrow(/Freight hoist come with the .* charter in New York/);
		const up = { ...s, offices: { nyc: { ...s.offices.nyc, charters: chartersTo(NEW_YORK, 2) } } };
		expect(settle(up, { type: 'buy', upgrade: 'porters' }, ctxIn(NEW_YORK)).offices.nyc.upgrades?.porters).toBe(3);
		// No office, nothing of the city's own to buy.
		expect(() => settle(newGame(T0), { type: 'buy', upgrade: 'porters' }, ctxIn(NEW_YORK))).toThrow(/Open an office in New York/);
	});

	it('keeps the Telegraph office and Insurance company-wide: one level, the home ladder, the home price', () => {
		let s = bostonWithOffice(0);
		s.upgrades.telegraph = 2;
		s = settle(s, { type: 'buy', upgrade: 'telegraph' }, ctxIn(NEW_YORK));
		expect(s.upgrades.telegraph).toBe(3);
		expect(s.offices.nyc.upgrades).toBeUndefined();
		expect(s.cash).toBe(50_000 - UPGRADE_PRICES.telegraph[2]);
		expect(levelsIn(s, NEW_YORK).telegraph).toBe(3);
		expect(s.log[0].text).toBe('Telegraph office upgraded to level 3.');
		// Gated by the home city's ladder: a new company can't buy level 3 from an office's charters.
		const young = { ...newGame(T0), cash: 9999, upgrades: { ...newGame(T0).upgrades, insurance: 2 }, offices: { nyc: { charters: chartersTo(NEW_YORK, 7), openedAt: T0 } } };
		expect(() => settle(young, { type: 'buy', upgrade: 'insurance' }, ctxIn(NEW_YORK))).toThrow(/Level 3 of Insurance comes with the .* charter\.$/);
		expect(shopFor(young, NEW_YORK, 'insurance')).toMatchObject({ city: BOSTON, away: false, cost: UPGRADE_PRICES.insurance[2] });
	});

	it('prices a city’s own levels away from home at OFFICE_PRICE times, under both balances, and never the company-wide two', () => {
		expect(OFFICE_PRICE).toBe(1.5);
		for (const lvl of [0, 1, 2]) {
			expect(upgradeCost('porters', lvl, true)).toBe(Math.round(upgradeCost('porters', lvl) * OFFICE_PRICE));
			expect(upgradeCost('telegraph', lvl, true)).toBe(upgradeCost('telegraph', lvl));
		}
		firstBalance();
		expect(upgradeCost('porters', 0)).toBe(72);
		expect(upgradeCost('porters', 0, true)).toBe(108);
		expect(upgradeCost('insurance', 1, true)).toBe(upgradeCost('insurance', 1));
	});

	it('is symmetric: a company founded in New York climbs again in Boston', () => {
		let s: GameState = {
			...newGame(T0, 'nyc'),
			cash: 20_000,
			charters: chartersTo(NEW_YORK, 7),
			upgrades: { porters: 6, depot: 5, telegraph: 5, insurance: 3, wagons: 4, hoist: 3, cold: 4, charters: 5 },
			offices: { boston: { charters: chartersTo(BOSTON, 1), openedAt: T0 } }
		};
		expect(levelsIn(s, BOSTON)).toMatchObject({ porters: 0, telegraph: 5, insurance: 3 });
		s = settle(s, { type: 'buy', upgrade: 'wagons', city: 'boston' }, ctxIn(BOSTON));
		expect(s.offices.boston.upgrades).toEqual({ wagons: 1 });
		expect(s.cash).toBe(20_000 - Math.round(UPGRADE_PRICES.wagons[0] * OFFICE_PRICE));
		expect(shopFor(s, BOSTON, 'porters')).toMatchObject({ away: true, cost: Math.round(UPGRADE_PRICES.porters[0] * OFFICE_PRICE) });
		expect(shopFor(s, NEW_YORK, 'porters')).toMatchObject({ away: false, lvl: 6 });
		// Boston's charters there open Boston's levels: cold storage comes with Perishables, three charters on.
		expect(() => settle(s, { type: 'buy', upgrade: 'cold' }, ctxIn(BOSTON))).toThrow(/Cold storage come with the Perishables charter in Boston/);
	});

	it('gives each city its own depot', () => {
		const s = bostonWithOffice(0);
		s.upgrades.depot = 0;
		s.shipments = [activeAt('S1'), activeAt('S2')];
		// Boston's depot (2 places) is full; New York's is empty.
		const boston = optionsForContract(s, ctxIn(BOSTON), job('j1'))[0];
		expect(() => settle(s, { type: 'accept', contract: job('j1'), option: boston }, ctxIn(BOSTON))).toThrow(/Your depot is full/);
		const nyc = optionsForContract(s, ctxIn(NEW_YORK), job('j2'))[0];
		const after = settle(s, { type: 'accept', contract: job('j2'), option: nyc, city: 'nyc' }, ctxIn(NEW_YORK));
		expect(after.shipments[0].city).toBe('nyc');
		// And New York's fills on its own.
		s.shipments.push(activeAt('S3', 'nyc'), activeAt('S4', 'nyc'));
		expect(() => settle(s, { type: 'accept', contract: job('j2'), option: nyc, city: 'nyc' }, ctxIn(NEW_YORK))).toThrow(/Your depot in New York is full/);
	});

	it('charters a line per city, and each city’s trains load by its own porters and charter', () => {
		let s = bostonWithOffice(3);
		expect(() => settle(s, { type: 'charter', routeId: 'B', city: 'nyc' }, ctxIn(NEW_YORK))).toThrow(/Buy a charter in New York first/);
		s.offices.nyc.upgrades = { porters: 1, charters: 1 };
		s = settle(s, { type: 'charter', routeId: 'B', city: 'nyc' }, ctxIn(NEW_YORK));
		expect(lineIn(s, NEW_YORK)).toBe('B');
		expect(lineIn(s, BOSTON)).toBe('A');
		const leg = { routeId: 'B', mode: 'subway' as const };
		expect(trainSpace(atCity(s, NEW_YORK), leg)).toBe(capacity(1) + 3);
		expect(trainSpace(atCity(s, BOSTON), leg)).toBe(capacity(6));
		expect(trainSpace(atCity(s, BOSTON), { ...leg, routeId: 'A' })).toBe(capacity(6) + 15);
		// Changes go by the shipment's city's porters.
		expect(changeMinutes(s, { city: 'nyc' })).toBe(handlingMinutes(1));
		expect(changeMinutes(s, {})).toBe(handlingMinutes(6));
		// Cold storage widens a perishable job's spare by the city's own level.
		const fish: Contract = { ...job('fish'), kind: 'perishables', refMin: 20, windowMin: 40 };
		const conds = conditions(T0, []);
		expect(windowFor(s, fish, { legs: [] }, conds, 'boston')).toBe(20 + 20 * (1 + 0.25 * 4));
		expect(windowFor(s, fish, { legs: [] }, conds, 'nyc')).toBe(40);
	});
});

describe('the engine 14 migration', () => {
	/** A two-city save as engine 13 left it: a Boston company far along, its New York office on its third charter. */
	function v13(): any {
		return {
			...newGame(T0),
			v: 13,
			cash: 61_234,
			charters: chartersTo(BOSTON, 8),
			upgrades: { porters: 6, depot: 5, telegraph: 5, insurance: 3, wagons: 4, hoist: 3, cold: 2, charters: 2 },
			charterLine: 'nyc:A',
			offices: { nyc: { charters: ['cartage', 'heavy', 'perishables'], openedAt: T0 - 86_400_000 } },
			branches: [{ station: 'place-pktrm', openedAt: T0, day: '2026-12-10' }],
			shipments: [activeAt('S9', 'nyc')]
		};
	}

	it('keeps every level at home and gives the office what its charters there allow', () => {
		const s = migrate(v13(), T0);
		expect(s.v).toBe(ENGINE_VERSION);
		expect(s.upgrades).toEqual({ porters: 6, depot: 5, telegraph: 5, insurance: 3, wagons: 4, hoist: 3, cold: 2, charters: 2 });
		// New York at Perishables (third charter): porters and depot to 4, hoist and wagons to 2, cold storage 2, no charters yet.
		expect(s.offices.nyc.upgrades).toEqual({ porters: 4, depot: 4, wagons: 2, hoist: 2, cold: 2 });
		expect(levelsIn(s, NEW_YORK)).toEqual({ porters: 4, depot: 4, telegraph: 5, insurance: 3, wagons: 2, hoist: 2, cold: 2, charters: 0 });
		// The New York line moves to the office; Boston's chartered line was never one of its own.
		expect(s.offices.nyc.charterLine).toBe('nyc:A');
		expect(s.charterLine).toBeNull();
		// Nothing charged, nothing else touched.
		expect(s.cash).toBe(61_234);
		expect(s.offices.nyc.charters).toEqual(['cartage', 'heavy', 'perishables']);
		expect(s.log[0].text).toMatch(/Boston keeps every level it had, and the office in New York keeps the levels its charters there allow/);
		expect(() => checkUpload(v13(), T0)).not.toThrow();
	});

	it('never gives an office more than the company had', () => {
		const old = v13();
		old.upgrades = { porters: 1, depot: 0, telegraph: 0, insurance: 0, wagons: 0, hoist: 0, cold: 0, charters: 0 };
		old.offices.nyc.charters = chartersTo(NEW_YORK, 7);
		const s = migrate(old, T0);
		expect(s.offices.nyc.upgrades).toEqual({ porters: 1 });
	});

	it('leaves a home-city line at home, and a company with no office as it was', () => {
		const one = { ...v13(), charterLine: 'Red', offices: {} };
		const s = migrate(one, T0);
		expect(s.charterLine).toBe('Red');
		expect(s.offices).toEqual({});
		expect(s.upgrades.porters).toBe(6);
		expect(s.log[0].text).not.toMatch(/city by city/);
		const kept = migrate(v13(), T0);
		expect(migrate({ ...v13(), charterLine: 'Red' }, T0).charterLine).toBe('Red');
		expect(kept.offices.nyc.charterLine).toBe('nyc:A');
	});

	it('works home against away: a New York company’s Boston office', () => {
		const old: any = {
			...newGame(T0, 'nyc'),
			v: 13,
			charters: chartersTo(NEW_YORK, 7),
			upgrades: { porters: 6, depot: 5, telegraph: 5, insurance: 3, wagons: 4, hoist: 3, cold: 4, charters: 5 },
			charterLine: 'Red',
			offices: { boston: { charters: ['cartage', 'heavy'], openedAt: T0 } }
		};
		const s = migrate(old, T0);
		expect(s.upgrades.cold).toBe(4);
		expect(s.offices.boston.upgrades).toEqual({ porters: 2, depot: 2, wagons: 2, hoist: 2 });
		expect(s.offices.boston.charterLine).toBe('Red');
		expect(s.charterLine).toBeNull();
		expect(tierIn(s, BOSTON)).toBe(1);
	});

	it('reckons the levels a city’s charters allow from its ladder', () => {
		expect(levelsAllowed(NEW_YORK, 'porters', 0)).toBe(2);
		expect(levelsAllowed(NEW_YORK, 'porters', 2)).toBe(4);
		expect(levelsAllowed(NEW_YORK, 'porters', 4)).toBe(6);
		expect(levelsAllowed(NEW_YORK, 'charters', 2)).toBe(0);
		expect(levelsAllowed(BOSTON, 'charters', 8)).toBe(5);
		expect(levelsAllowed(BOSTON, 'cold', 2)).toBe(0);
		expect(levelsAllowed(BOSTON, 'porters', -1)).toBe(0);
	});

	it('an upload’s office levels must be a city’s own, within their levels', () => {
		const s = migrate(v13(), T0);
		expect(() => checkUpload({ ...s, offices: { nyc: { ...s.offices.nyc, upgrades: { telegraph: 1 } } } }, T0)).toThrow(/New York improvements/);
		expect(() => checkUpload({ ...s, offices: { nyc: { ...s.offices.nyc, upgrades: { porters: 9 } } } }, T0)).toThrow(/New York improvements/);
		expect(() => checkUpload({ ...s, offices: { nyc: { ...s.offices.nyc, charterLine: 7 } } }, T0)).toThrow(/chartered line/);
	});
});
