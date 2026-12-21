// The company's building (engine/building.ts): the free move into its own building with the charter that opens
// branch offices, the old room kept as the first branch, the move downtown bought with the next, in Boston and in
// New York, and saves from before buildings and from before New York's headquarters.
import { describe, expect, it } from 'vitest';
import { BOSTON } from './city/boston';
import { NEW_YORK } from './city/nyc';
import { checkUpload, ENGINE_VERSION, HQ_PRICE, migrate, newGame, settle, stageIn, totalRent, type Ctx, type GameState, type LedgerEntry } from './engine';
import { fittings, nearness } from './engine/building';
import { payUpkeep } from './engine/progress';
import { fixtureNet } from './fixtures';
import { chartersTo, stageFor, stageHeld, tierIndex, withTier } from './meta';
import { buildGraph } from './routing';

const net = fixtureNet();
const graph = buildGraph(net);
const T0 = Date.parse('2026-12-21T15:00:00Z');
const ctx = (now = T0, city = BOSTON): Ctx => ({ city, net, graph, now });
const tier = (id: string) => tierIndex(BOSTON, id);
const nyTier = (id: string) => tierIndex(NEW_YORK, id);
const line = (from: string, to: string, i: number): LedgerEntry => ({ contractId: `d#${i}`, day: '2026-12-20', kind: 'parcels', payout: 50, tariff: 10, minutes: 20, onTime: true, routes: ['A'], from, to });
/** A company that has just been granted the Perishables charter, with a ledger that uses a3 most. */
const arriving = (): GameState => ({
	...newGame(T0, 'boston'),
	cash: 500,
	charters: chartersTo(BOSTON, tier('perishables')),
	ledger: [line('a1', 'a3', 1), line('a3', 'a5', 2), line('a2', 'a3', 3), line('a1', 'a5', 4)]
});

describe('the building', () => {
	it('starts every company in a rented room', () => {
		const s = newGame(T0, 'boston');
		expect(s.building).toBeUndefined();
		expect(stageIn(s, 'boston')).toBe(1);
		expect(stageFor(BOSTON, 0)).toBe(1);
		expect(stageFor(BOSTON, tier('perishables'))).toBe(2);
		expect(stageHeld(BOSTON, tier('mainline'))).toBe(3);
		// New York's stages come with its own charters: Perishables brings the building, Railroads offers the move.
		expect(stageFor(NEW_YORK, nyTier('perishables'))).toBe(2);
		expect(stageHeld(NEW_YORK, nyTier('perishables'))).toBe(2);
		expect(stageHeld(NEW_YORK, nyTier('trunk'))).toBe(3);
		expect(stageHeld(NEW_YORK, NEW_YORK.ladder.length - 1)).toBe(3);
	});

	it('moves into its own building with the branches charter, and keeps the old room as the first branch, free', () => {
		const s = settle(arriving(), { type: 'catchup' }, ctx());
		expect(s.building).toEqual({ stage: 2 });
		expect(s.branches).toEqual([{ station: 'a3', openedAt: T0, day: '2026-12-21', old: true }]);
		expect(s.cash).toBe(500);
		expect(s.log[0].code).toBe('moved');
		expect(s.log[0].text).toMatch(/old room at A3 stays on as your first branch/);
		expect(s.log[0].text).toContain(`$${totalRent(s)} a day`);
		// Once only.
		const again = settle(s, { type: 'catchup' }, ctx(T0 + 60_000));
		expect(again.branches).toHaveLength(1);
		expect(again.log[0].code).not.toBe('moved');
		// Its rent is a branch's like any other; if it can't be paid, its fittings fetch nothing (it cost nothing).
		expect(fittings(s, s.branches[0], 'boston')).toBe(0);
		expect(fittings(s, { old: false }, 'boston')).toBeGreaterThan(0);
	});

	it('gives no second free branch to a company that already has one there', () => {
		const had = { ...arriving(), branches: [{ station: 'b2', openedAt: T0 - 1, day: '2026-12-20' }] };
		const s = settle(had, { type: 'catchup' }, ctx());
		expect(stageIn(s, 'boston')).toBe(2);
		expect(s.branches.map((b) => b.station)).toEqual(['b2']);
	});

	it('closes the old room for unpaid rent without paying for its fittings', () => {
		let s = settle(arriving(), { type: 'catchup' }, ctx());
		s = { ...s, cash: 10, upkeepDay: '2026-12-21', businessDay: '2026-12-21' };
		payUpkeep(s, ctx(T0 + 86_400_000));
		expect(s.branches).toHaveLength(0);
		expect(s.cash).toBeLessThan(10);
		expect(s.log[0].text).toMatch(/fittings sold for \$0/);
	});

	it('sells the move downtown with the Mainline charter, into the oldest branch unless another is named', () => {
		const ready = (cash: number): GameState => ({ ...settle(arriving(), { type: 'catchup' }, ctx()), cash });
		expect(() => settle(ready(1e6), { type: 'move' }, ctx())).toThrow(/comes with the Mainline charter/);
		const held = (cash: number) => withTier(ready(cash), BOSTON, tier('mainline'));
		expect(() => settle(held(HQ_PRICE - 1), { type: 'move' }, ctx())).toThrow(/costs \$/);
		expect(() => settle(held(1e6), { type: 'move', station: 'b5' }, ctx())).toThrow(/one of your branches/);
		const s = settle(held(HQ_PRICE + 7), { type: 'move' }, ctx());
		expect(s.building).toEqual({ stage: 3, station: 'a3' });
		expect(s.cash).toBe(7);
		expect(s.log.find((e) => e.code === 'moved')?.text).toBe(`Headquarters moves downtown, into the A3 branch, for $${HQ_PRICE.toLocaleString('en-US')}.`);
		expect(() => settle(s, { type: 'move' }, ctx())).toThrow(/already downtown/);
		// Into another branch, by name.
		const two = { ...held(1e6), branches: [...held(1e6).branches, { station: 'b2', openedAt: T0, day: '2026-12-21' }] };
		expect(settle(two, { type: 'move', station: 'b2' }, ctx()).building).toEqual({ stage: 3, station: 'b2' });
		// With no branch at all, headquarters still moves.
		expect(settle({ ...held(1e6), branches: [] }, { type: 'move' }, ctx()).building).toEqual({ stage: 3 });
	});

	it('keeps the stage city by city, and offers no move where a city’s pack doesn’t', () => {
		// A city whose ladder has no headquarters charter stops at its own building.
		const plain = { ...NEW_YORK, ladder: NEW_YORK.ladder.map(({ features, ...t }) => ({ ...t, features: features?.filter((f) => f !== 'headquarters') })) };
		const nyc = withTier(newGame(T0, 'nyc'), plain, plain.ladder.length - 1);
		expect(stageIn(nyc, 'nyc')).toBe(2);
		expect(stageHeld(plain, plain.ladder.length - 1)).toBe(2);
		expect(() => settle({ ...nyc, cash: 1e6 }, { type: 'move' }, ctx(T0, plain))).toThrow(/isn’t offered in New York yet/);
		// A Boston company's New York office starts again in a rented room, and moves there on New York's ladder.
		const office = withTier(withTier(newGame(T0, 'boston'), BOSTON, BOSTON.ladder.length - 1), NEW_YORK, 0);
		expect(stageIn(office, 'boston')).toBe(2);
		expect(stageIn(office, 'nyc')).toBe(1);
		const there = withTier(office, NEW_YORK, tierIndex(NEW_YORK, 'perishables'));
		expect(stageIn(there, 'nyc')).toBe(2);
	});

	it('raises the scaffolding as the next move nears', () => {
		const s = newGame(T0, 'boston');
		expect(nearness(s, BOSTON, 0)).toBe(0);
		expect(nearness(s, BOSTON, 45)).toBe(1);
		const own = withTier(s, BOSTON, tier('perishables'));
		expect(nearness(own, BOSTON, 45)).toBeCloseTo(0.3, 1);
		const offered = { ...withTier(s, BOSTON, tier('mainline')), cash: HQ_PRICE / 2 };
		expect(nearness(offered, BOSTON, 100)).toBeCloseTo(0.8, 5);
		expect(nearness({ ...offered, building: { stage: 3 } }, BOSTON, 100)).toBe(0);
	});
});

describe('the building in New York', () => {
	const nyCtx = (now = T0) => ctx(now, NEW_YORK);
	/** A New York company just granted Perishables, with a ledger that uses b2 most. */
	const nyArriving = (): GameState => ({
		...newGame(T0, 'nyc'),
		cash: 500,
		charters: chartersTo(NEW_YORK, nyTier('perishables')),
		ledger: [line('b2', 'a3', 1), line('a5', 'b2', 2), line('b2', 'a1', 3)]
	});

	it('starts in a rented room, and moves into its own building with Perishables, free, the old room its first branch', () => {
		const early = withTier(newGame(T0, 'nyc'), NEW_YORK, nyTier('heavy'));
		expect(stageIn(settle(early, { type: 'catchup' }, nyCtx()), 'nyc')).toBe(1);
		const s = settle(nyArriving(), { type: 'catchup' }, nyCtx());
		expect(s.building).toEqual({ stage: 2 });
		expect(s.branches).toEqual([{ station: 'b2', openedAt: T0, day: '2026-12-21', old: true }]);
		expect(s.cash).toBe(500);
		expect(s.log[0].text).toMatch(/building of its own in New York\. The old room at B2 stays on as your first branch/);
	});

	it('sells the move downtown with the Railroads charter, at the same price', () => {
		const own = settle(nyArriving(), { type: 'catchup' }, nyCtx());
		expect(() => settle({ ...own, cash: 1e6 }, { type: 'move' }, nyCtx())).toThrow(/comes with the Railroads charter/);
		const held = (cash: number) => ({ ...withTier(own, NEW_YORK, nyTier('trunk')), cash });
		expect(stageIn(held(0), 'nyc')).toBe(2);
		expect(() => settle(held(HQ_PRICE - 1), { type: 'move' }, nyCtx())).toThrow(/costs \$14,000/);
		const s = settle(held(HQ_PRICE + 3), { type: 'move' }, nyCtx());
		expect(s.building).toEqual({ stage: 3, station: 'b2' });
		expect(s.cash).toBe(3);
		expect(() => settle(s, { type: 'move' }, nyCtx())).toThrow(/already downtown/);
	});

	it('raises the scaffolding toward Perishables, then Railroads, then the price', () => {
		const s = newGame(T0, 'nyc');
		const need = (id: string) => NEW_YORK.ladder[nyTier(id)].need.deliveries!;
		expect(nearness(s, NEW_YORK, need('perishables'))).toBe(1);
		const own = withTier(s, NEW_YORK, nyTier('perishables'));
		expect(nearness(own, NEW_YORK, need('trunk') / 2)).toBeCloseTo(0.3, 5);
		const offered = { ...withTier(s, NEW_YORK, nyTier('trunk')), cash: HQ_PRICE / 2 };
		expect(nearness(offered, NEW_YORK, 0)).toBeCloseTo(0.8, 5);
		expect(nearness({ ...offered, building: { stage: 3 } }, NEW_YORK, 0)).toBe(0);
	});

	it('moves a Boston company’s New York office through New York’s own stages', () => {
		const office = withTier(withTier(newGame(T0, 'boston'), BOSTON, BOSTON.ladder.length - 1), NEW_YORK, nyTier('trunk'));
		expect(stageIn(office, 'nyc')).toBe(2);
		const s = settle({ ...office, cash: HQ_PRICE }, { type: 'move' }, nyCtx());
		expect(stageIn(s, 'nyc')).toBe(3);
		expect(stageIn(s, 'boston')).toBe(2);
		expect(s.offices.nyc.building).toEqual({ stage: 3 });
	});
});

describe('saves from before New York’s headquarters (engine 17)', () => {
	const v16 = (s: GameState) => ({ ...s, v: 16 }) as unknown as GameState;

	it('gives a New York company already holding Railroads its headquarters, free, in its oldest branch there', () => {
		const branches = [
			{ station: 'nyc:R20', openedAt: 1, day: '2026-12-01' },
			{ station: 'nyc:631', openedAt: 2, day: '2026-12-02' }
		];
		const held = { ...withTier(newGame(T0, 'nyc'), NEW_YORK, nyTier('harbor')), cash: 321, branches };
		const s = migrate(v16(held), T0);
		expect(s.v).toBe(ENGINE_VERSION);
		expect(s.building).toEqual({ stage: 3, station: 'nyc:R20' });
		expect(s.cash).toBe(321);
		expect(s.branches).toEqual(branches);
		// Without a branch, headquarters all the same; without Railroads, nothing moves.
		expect(migrate(v16({ ...held, branches: [] }), T0).building).toEqual({ stage: 3 });
		expect(migrate(v16(withTier(newGame(T0, 'nyc'), NEW_YORK, nyTier('perishables'))), T0).building).toEqual({ stage: 2 });
		expect(migrate(v16(newGame(T0, 'nyc')), T0).building).toBeUndefined();
	});

	it('leaves Boston’s move on offer, and raises a Boston company’s New York office', () => {
		const boston = withTier(newGame(T0, 'boston'), BOSTON, tier('mainline'));
		expect(migrate(v16(boston), T0).building).toEqual({ stage: 2 });
		const office = withTier(withTier(newGame(T0, 'boston'), BOSTON, tier('harbor')), NEW_YORK, nyTier('trunk'));
		const s = migrate(v16({ ...office, branches: [{ station: 'place-dwnxg', openedAt: 1, day: '2026-12-01' }, { station: 'nyc:R20', openedAt: 2, day: '2026-12-02', city: 'nyc' }] }), T0);
		expect(s.offices.nyc.building).toEqual({ stage: 3, station: 'nyc:R20' });
		expect(s.building).toEqual({ stage: 2 });
	});

	it('gives a New York save from before buildings the stage its charters earned', () => {
		const old = { ...withTier(newGame(T0, 'nyc'), NEW_YORK, nyTier('trunk')), v: 15 } as unknown as GameState & { building?: unknown };
		delete old.building;
		expect(migrate(old, T0).building).toEqual({ stage: 3 });
	});

	it('takes an uploaded New York headquarters only with Railroads', () => {
		const own = withTier(newGame(T0, 'nyc'), NEW_YORK, nyTier('perishables'));
		expect(checkUpload({ ...own, building: { stage: 3, station: 'x' } }, T0).building).toEqual({ stage: 2 });
		const top = withTier(own, NEW_YORK, nyTier('trunk'));
		expect(checkUpload({ ...top, building: { stage: 3, station: 'nyc:R20' } }, T0).building).toEqual({ stage: 3, station: 'nyc:R20' });
	});
});

describe('saves from before the building (engine 16)', () => {
	const old = (charters: string[], extra: object = {}) => ({ ...newGame(T0, 'boston'), v: 15, charters, ...extra }) as unknown as GameState;

	it('starts each company at the stage its charters hold, headquarters without paying, and opens no branch', () => {
		const early = migrate(old(chartersTo(BOSTON, tier('street'))), T0);
		expect(early.v).toBe(ENGINE_VERSION);
		expect(early.building).toBeUndefined();
		const own = migrate(old(chartersTo(BOSTON, tier('harbor')).filter((id) => id !== 'mainline' && id !== 'harbor')), T0);
		expect(own.building).toEqual({ stage: 2 });
		expect(own.branches).toEqual([]);
		const branches = [
			{ station: 'place-bbsta', openedAt: 1, day: '2026-12-01' },
			{ station: 'place-sstat', openedAt: 2, day: '2026-12-02' }
		];
		const top = migrate(old(chartersTo(BOSTON, tier('rules')), { cash: 123, branches }), T0);
		expect(top.building).toEqual({ stage: 3, station: 'place-bbsta' });
		expect(top.cash).toBe(123);
		expect(top.branches).toEqual(branches);
		// Played on, nothing moves again.
		const after = settle(top, { type: 'catchup' }, ctx());
		expect(after.branches).toHaveLength(2);
		expect(after.building).toEqual(top.building);
	});

	it('gives offices in other cities their own stage', () => {
		const s = migrate(
			old(chartersTo(BOSTON, tier('rules')), { offices: { nyc: { charters: chartersTo(NEW_YORK, tierIndex(NEW_YORK, 'perishables')), openedAt: 1 } } }),
			T0
		);
		expect(s.offices.nyc.building).toEqual({ stage: 2 });
		const fresh = migrate(old(chartersTo(BOSTON, tier('rules')), { offices: { nyc: { charters: ['cartage'], openedAt: 1 } } }), T0);
		expect(fresh.offices.nyc.building).toBeUndefined();
	});

	it('checks an uploaded building: a real stage, no further than its charters allow', () => {
		const s = withTier(newGame(T0, 'boston'), BOSTON, tier('perishables'));
		expect(checkUpload({ ...s, building: { stage: 2 } }, T0).building).toEqual({ stage: 2 });
		expect(checkUpload({ ...s, building: { stage: 3, station: 'x' } }, T0).building).toEqual({ stage: 2 });
		expect(() => checkUpload({ ...s, building: { stage: 7 } }, T0)).toThrow(/building is damaged/);
		expect(() => checkUpload({ ...s, building: 'big' }, T0)).toThrow(/building is damaged/);
		const top = withTier(s, BOSTON, tier('mainline'));
		expect(checkUpload({ ...top, building: { stage: 3, station: 'place-bbsta' } }, T0).building).toEqual({ stage: 3, station: 'place-bbsta' });
	});
});
