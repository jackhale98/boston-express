import { describe, expect, it } from 'vitest';
import { dailyBoard } from './contracts';
import { CARGO, forCompany, jobValue, newGame, optionsForContract, payAt, quotedPay, settle, type Contract, type Ctx, type GameState } from './engine';
import { CLOCK } from './engine/tuning';
import { fixtureNet } from './fixtures';
import { chartersTo, CITIES, featureTier, kindTier } from './meta';
import { BOSTON } from './city/boston';
import { buildGraph } from './routing';

// Jobs against the clock: more pay on a deadline from the company's own way, and little of it once late.
const net = fixtureNet();
const graph = buildGraph(net);
const DAY = '2027-01-12';
const T0 = Date.parse(`${DAY}T17:00:00Z`);
const ctx = (now = T0): Ctx => ({ city: BOSTON, net, graph, now });
const jobs = dailyBoard(net, graph, DAY).filter((c) => c.clock);
const at = featureTier(BOSTON, 'clock');
function company(tier = at, upgrades: Partial<GameState['upgrades']> = {}): GameState {
	const s = newGame(T0);
	s.charters = chartersTo(BOSTON, tier);
	s.cash = 5000;
	s.upgrades = { ...s.upgrades, ...upgrades };
	return s;
}
const take = (s: GameState, c: Contract) => settle(s, { type: 'accept', contract: c, option: optionsForContract(s, ctx(), c)[0] }, ctx());

describe('jobs against the clock', () => {
	it('are on every board, the same for everyone, and leave the rest of it alone', () => {
		expect(jobs.length).toBeGreaterThan(0);
		expect(jobs.length).toBeLessThanOrEqual(CLOCK.perDay);
		expect(jobs).toEqual(dailyBoard(net, graph, DAY).filter((c) => c.clock));
		for (const c of jobs) {
			expect(c.id).toMatch(/#clock\d$/);
			expect(c.client).toBeUndefined();
		}
	});

	it('come with one charter in each city, which brings every kind they carry', () => {
		for (const city of Object.values(CITIES)) {
			const tier = featureTier(city, 'clock');
			expect(tier).toBeGreaterThan(2);
			for (const k of CLOCK.kinds) expect(kindTier(city, k)).toBeLessThanOrEqual(tier);
		}
		expect(() => take(company(at - 1), jobs[0])).toThrow(/Jobs against the clock come with the Mainline charter/);
		expect(take(company(), jobs[0]).shipments).toHaveLength(1);
	});

	it('pay half as much again on time and a quarter of that late, whatever Insurance covers, at the ordinary tariff', () => {
		const c = jobs[0];
		const { clock: _, ...plain } = c;
		const s = take(company(at, { insurance: 3 }), c);
		const sh = s.shipments[0];
		const full = payAt(s, sh, sh.window).pay;
		expect(full / payAt(s, { ...sh, contract: plain }, sh.window).pay).toBeCloseTo(CLOCK.pay, 1);
		for (const late of [sh.window + 1, sh.window * 5]) expect(Math.abs(payAt(s, sh, late).pay - full * CLOCK.late)).toBeLessThan(1);
		expect(jobValue(c)).toBe(jobValue(plain));
		expect(Math.abs(quotedPay(company(at, { insurance: 3 }), ctx(), c) - full)).toBeLessThanOrEqual(1);
	});

	it('set a deadline from the company’s own way: shorter for quicker porters, the same all day, and nothing widens it', () => {
		for (const c of jobs) {
			const slow = forCompany(company(at, { porters: 0 }), ctx(), c);
			const quick = forCompany(company(at, { porters: 6, cold: 3 }), ctx(), c);
			expect(quick.windowMin).toBeLessThanOrEqual(slow.windowMin);
			expect(quick.windowMin).toBeLessThan(c.windowMin);
			expect(quick.refMin).toBe(quick.windowMin);
			expect(forCompany(company(at, { porters: 6, cold: 3 }), ctx(T0 + 5 * 3600_000), c).windowMin).toBe(quick.windowMin);
			expect(CARGO[c.kind]).toBeTruthy();
		}
		const s = take(company(at, { cold: 3 }), jobs[0]);
		expect(s.shipments[0].window).toBe(s.shipments[0].contract.windowMin);
	});

	it('works the deadline out afresh on a server that never saw the app’s', () => {
		const c = jobs[0];
		const other = fixtureNet();
		const there: Ctx = { city: BOSTON, net: other, graph: buildGraph(other), now: T0 + 30_000 };
		expect(forCompany(company(), there, c).windowMin).toBe(forCompany(company(), ctx(), c).windowMin);
	});
});
