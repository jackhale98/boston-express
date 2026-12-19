// Route tags name what each way wins on once its minutes are final, and "Safest" follows the job card's gauge.
import { describe, expect, it } from 'vitest';
import { BOSTON } from './city/boston';
import { conditions, tierIndex } from './meta';
import { forCompany, missChanceOf, newGame, optionsForContract, windowFor, type Contract, type Ctx, type RouteOption } from './engine';
import { fixtureNet } from './fixtures';
import { buildGraph, labelOptions } from './routing';

const net = fixtureNet();
const graph = buildGraph(net);
const T0 = Date.parse('2026-12-15T13:00:00Z'); // a Tuesday, 8 am in Boston
const ctx: Ctx = { city: BOSTON, net, graph, now: T0 };
const company = () => {
	const s = newGame(T0, 'boston');
	s.tier = tierIndex(BOSTON, 'mainline');
	s.cash = 9999;
	return s;
};
// a1 to f2: the Commuter Rail is quick but comes every 40 minutes; the streetcar is slower and frequent.
const job = (crates: number, windowMin: number): Contract => ({ id: 'x#1', day: '2026-12-15', kind: 'parcels', goods: 'parcels', crates, from: 'a1', to: 'f2', km: 20, bestMin: 30, windowMin, rate: 1.6 });
const tagged = (o: RouteOption[], tag: string) => o.filter((x) => x.label.toLowerCase().includes(tag));
/** The card's gauge for each way, as the page works it out. */
const gauge = (s: ReturnType<typeof company>, c: Contract, opts: RouteOption[]) =>
	opts.map((o) => Math.round(100 * missChanceOf(s, T0, o, windowFor(s, forCompany(s, ctx, c), o, conditions(T0, [])) - o.minutes, [], c.crates)));

describe('route tags', () => {
	it('names the fastest way after counting the trains a big load needs', () => {
		const s = company();
		const opts = optionsForContract(s, ctx, job(20, 110));
		const quickest = Math.min(...opts.map((o) => o.minutes));
		const fastest = tagged(opts, 'fastest');
		expect(fastest.length).toBeGreaterThan(0);
		for (const o of fastest) expect(o.minutes).toBe(quickest);
		// The Commuter Rail is quickest for one trainload, but three of them, 40 minutes apart, are not.
		expect(fastest[0].legs.map((l) => l.routeId)).toEqual(['E']);
		expect(opts.some((o) => o.legs[0].routeId === 'CR-C' && (o.trainloads ?? 1) > 1)).toBe(true);
	});

	it('names the safest way by the job card’s gauge, not the planner’s rough risk', () => {
		const s = company();
		const c = job(4, 70);
		const opts = optionsForContract(s, ctx, c);
		const g = gauge(s, c, opts);
		const best = Math.min(...g);
		expect(tagged(opts, 'safest').length).toBeGreaterThan(0);
		opts.forEach((o, i) => expect(o.label.toLowerCase().includes('safest')).toBe(g[i] === best));
		// Here the two disagree: the streetcar's rough risk is lower than the Commuter Rail's, but it is the likelier
		// to miss full pay, and it isn't named safest.
		const std = opts.filter((o) => o.service === 'standard');
		const lowRisk = std.reduce((a, b) => (b.risk < a.risk ? b : a));
		expect(lowRisk.legs[0].routeId).toBe('E');
		expect(lowRisk.label.toLowerCase()).not.toContain('safest');
	});

	it('names no safest way when the gauge can’t tell them apart', () => {
		const s = company();
		const opts = optionsForContract(s, ctx, job(4, 60));
		expect(new Set(gauge(s, job(4, 60), opts)).size).toBe(1);
		expect(tagged(opts, 'safest')).toEqual([]);
	});

	it('keeps tags true to the final minutes and the gauge across loads and windows', () => {
		const s = company();
		for (const crates of [2, 6, 12, 24])
			for (const win of [70, 90, 120, 160]) {
				const c = job(crates, win);
				const opts = optionsForContract(s, ctx, c);
				const quickest = Math.min(...opts.map((o) => o.minutes));
				for (const o of tagged(opts, 'fastest')) expect(o.minutes).toBe(quickest);
				const g = gauge(s, c, opts);
				opts.forEach((o, i) => {
					if (o.label.toLowerCase().includes('safest')) expect(g[i]).toBe(Math.min(...g));
				});
			}
	});

	it('labels by risk where no gauge is given', () => {
		const base = { legs: [], transfers: 0, label: '', service: 'standard' as const };
		const out = labelOptions([
			{ ...base, minutes: 10, tariff: 5, risk: 0.2 },
			{ ...base, minutes: 14, tariff: 4, risk: 0.1 }
		]);
		expect(out.map((o) => o.label)).toEqual(['Standard: fastest', 'Standard: cheapest, safest']);
	});
});
