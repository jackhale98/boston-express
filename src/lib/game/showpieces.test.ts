// Showpieces (hq/showpieces.ts): one for each room at headquarters, after the room's own improvement is at its
// top level, for the building of the city being played, and never for anything but looks.
import { describe, expect, it } from 'vitest';
import { BOSTON } from './city/boston';
import { NEW_YORK } from './city/nyc';
import { checkUpload, HQ_PRICE, newGame, settle, UPGRADES, type Ctx, type GameState } from './engine';
import { fixtureNet } from './fixtures';
import { ROOMS } from './hq/rooms';
import { pieceState, piecesIn, SHOWPIECES } from './hq/showpieces';
import { frameFor } from './hq/frames';
import { withTier } from './meta';
import { buildGraph } from './routing';

const net = fixtureNet();
const graph = buildGraph(net);
const T0 = Date.parse('2026-12-21T15:00:00Z');
const ctx = (city = BOSTON): Ctx => ({ city, net, graph, now: T0 });

/** Headquarters downtown with every charter, no improvement bought yet. */
function downtown(cash: number): GameState {
	const s = { ...withTier(newGame(T0, 'boston'), BOSTON, BOSTON.ladder.length - 1), cash: HQ_PRICE };
	return { ...settle(s, { type: 'move' }, ctx()), cash };
}
const full = (s: GameState): GameState => ({ ...s, upgrades: Object.fromEntries(Object.keys(UPGRADES).map((k) => [k, UPGRADES[k as keyof typeof UPGRADES].max])) as GameState['upgrades'] });

describe('showpieces', () => {
	it('has one for every room, each a real goal, and every room at headquarters has a place for it', () => {
		expect(Object.keys(SHOWPIECES).sort()).toEqual(ROOMS.map((r) => r.id).sort());
		for (const p of Object.values(SHOWPIECES)) {
			expect(p.price).toBeGreaterThanOrEqual(8_000);
			expect(p.price).toBeLessThanOrEqual(15_000);
		}
		for (const city of [BOSTON, NEW_YORK]) {
			const placed = frameFor(city, 3)!.floors.flatMap((f) => f.rooms);
			expect([...placed].sort()).toEqual(ROOMS.map((r) => r.id).sort());
		}
	});

	it('is offered only at headquarters', () => {
		const s = { ...withTier(newGame(T0, 'boston'), BOSTON, BOSTON.ladder.length - 1), cash: 1e6 };
		expect(pieceState(s, BOSTON, 'counter')).toEqual({ is: 'none' });
		expect(() => settle(s, { type: 'fit-out', room: 'counter' }, ctx())).toThrow(/for headquarters downtown/);
	});

	it('is bought once, takes its price and nothing else, and is told in the log', () => {
		const price = SHOWPIECES.counter.price;
		expect(() => settle(downtown(price - 1), { type: 'fit-out', room: 'counter' }, ctx())).toThrow(/You need \$9,000/);
		const before = downtown(price + 5);
		const s = settle(before, { type: 'fit-out', room: 'counter' }, ctx());
		expect(s.cash).toBe(5);
		expect(piecesIn(s, 'boston')).toEqual(['counter']);
		expect(s.building).toEqual({ ...before.building, pieces: ['counter'] });
		expect(s.upgrades).toEqual(before.upgrades);
		expect(s.log.find((e) => e.code === 'fitted')?.text).toBe('Marble counter. Front counter, Boston: 1 of 15 showpieces.');
		expect(() => settle({ ...s, cash: 1e6 }, { type: 'fit-out', room: 'counter' }, ctx())).toThrow(/already has its showpiece/);
		expect(() => settle({ ...s, cash: 1e6 }, { type: 'fit-out', room: 'attic' }, ctx())).toThrow(/No such room/);
	});

	it('comes after the top level of the room’s own improvement', () => {
		const s = downtown(1e6);
		expect(pieceState(s, BOSTON, 'depot')).toEqual({ is: 'level', level: 5 });
		expect(() => settle(s, { type: 'fit-out', room: 'depot' }, ctx())).toThrow(/after level 5 of Depot/);
		expect(piecesIn(settle(full(s), { type: 'fit-out', room: 'depot' }, ctx()), 'boston')).toEqual(['depot']);
	});

	it('stands in one city’s building only', () => {
		const s = settle(full(downtown(1e6)), { type: 'fit-out', room: 'parlour' }, ctx());
		const both = withTier(s, NEW_YORK, NEW_YORK.ladder.length - 1);
		const moved = settle(both, { type: 'move' }, ctx(NEW_YORK));
		expect(pieceState(moved, NEW_YORK, 'parlour')).toEqual({ is: 'open' });
		const two = settle(moved, { type: 'fit-out', room: 'counter' }, ctx(NEW_YORK));
		expect(piecesIn(two, 'nyc')).toEqual(['counter']);
		expect(piecesIn(two, 'boston')).toEqual(['parlour']);
	});

	it('survives an upload, once each, and is dropped where headquarters isn’t held', () => {
		const s = settle(full(downtown(1e6)), { type: 'fit-out', room: 'parlour' }, ctx());
		expect(checkUpload(structuredClone(s), T0).building).toEqual(s.building);
		expect(checkUpload({ ...structuredClone(s), building: { ...s.building!, pieces: ['parlour', 'parlour'] } }, T0).building!.pieces).toEqual(['parlour']);
		expect(() => checkUpload({ ...structuredClone(s), building: { stage: 3, pieces: 'all' } } as never, T0)).toThrow(/building is damaged/);
		expect(checkUpload({ ...structuredClone(s), building: { stage: 2, pieces: ['parlour'] } }, T0).building).toEqual({ stage: 2 });
	});
});
