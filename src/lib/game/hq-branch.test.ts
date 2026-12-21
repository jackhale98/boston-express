// The branch headquarters stands at (engine/building.ts, isHeadquarters): the player can't close it, and unpaid rent
// closes the other branches, newest first, but never it.
import { describe, expect, it } from 'vitest';
import { BOSTON } from './city/boston';
import { HQ_PRICE, newGame, settle, type Ctx, type GameState } from './engine';
import { payUpkeep } from './engine/progress';
import { fixtureNet } from './fixtures';
import { tierIndex, withTier } from './meta';
import { buildGraph } from './routing';

const net = fixtureNet();
const graph = buildGraph(net);
const T0 = Date.parse('2026-12-21T15:00:00Z');
const ctx = (now = T0): Ctx => ({ city: BOSTON, net, graph, now });
/** A Boston company downtown, headquarters at a3, with two more branches opened after it. */
const downtown = (cash: number): GameState => {
	const base = withTier(settle(newGame(T0, 'boston'), { type: 'catchup' }, ctx()), BOSTON, tierIndex(BOSTON, 'mainline'));
	const s = settle(
		{
			...base,
			cash: HQ_PRICE,
			branches: [
				{ station: 'a3', openedAt: T0, day: '2026-12-21' },
				{ station: 'b2', openedAt: T0, day: '2026-12-21' }
			]
		},
		{ type: 'move', station: 'a3' },
		ctx()
	);
	return { ...s, cash, branches: [...s.branches, { station: 'a5', openedAt: T0, day: '2026-12-21' }] };
};

describe('the headquarters branch', () => {
	it('can’t be closed; the others can', () => {
		const s = downtown(1000);
		expect(s.building).toEqual({ stage: 3, station: 'a3' });
		expect(() => settle(s, { type: 'close-branch', station: 'a3' }, ctx())).toThrow(/Headquarters stands at this branch/);
		expect(settle(s, { type: 'close-branch', station: 'b2' }, ctx()).branches.map((b) => b.station)).toEqual(['a3', 'a5']);
	});

	it('stays open when the rent can’t be paid: the other branches go, newest first', () => {
		const s = { ...downtown(-1e6), upkeepDay: '2026-12-21', businessDay: '2026-12-21' };
		payUpkeep(s, ctx(T0 + 86_400_000));
		expect(s.branches.map((b) => b.station)).toEqual(['a3']);
		// The log is newest first: A5 went first, then B2.
		expect(s.log.filter((e) => e.code === 'branch-lost').map((e) => e.text)).toEqual([
			expect.stringMatching(/^The B2 branch closed/),
			expect.stringMatching(/^The A5 branch closed/)
		]);
	});
});
