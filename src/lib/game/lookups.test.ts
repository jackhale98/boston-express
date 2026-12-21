// The planner and the gauge remember what they look up (the waits to board a line, which patterns call at a
// station, which trains can carry a leg, a histogram's weights) so a job's card opens quickly on a phone. What
// they remember must never change an answer: these check it is forgotten when what it came from changes, and that
// real Boston jobs plan and gauge exactly as they do worked out afresh.
import { readFileSync } from 'node:fs';
import { afterEach, describe, expect, it } from 'vitest';
import type { Network } from '../network.svelte';
import { clearSchedules, type Schedule, useSchedule } from '../schedule';
import { fixtureNet } from './fixtures';
import { BOSTON } from './city/boston';
import { dailyBoard } from './contracts';
import { useDelayStats } from './delays';
import { atCity, disruptionAllowance, forCompany, gaugedOptions, missChanceOf, newGame, optionsForContract, quickTrip, quotedPay, tripsOf, windowFor, type Ctx } from './engine';
import { conditions, withTier } from './meta';
import { acceptsFor, buildGraph, legRouteIds, plan, waitFor } from './routing';

const every = (n: number) => Array.from({ length: 10 }, () => n);
/** Line A every `n` minutes all week, A1 to A5 in 8 minutes. */
const lineA = (n: number): Schedule => ({
	v: 1,
	city: 'test',
	dates: {},
	bands: [],
	r: {
		A: {
			pace: every(1),
			d: {
				'0': {
					c: [{ s: ['a1', 'a2', 'a3', 'a4', 'a5'], t: [0, 120, 240, 360, 480] }],
					h: Object.fromEntries(['a1', 'a2', 'a3', 'a4'].map((s) => [s, every(n)])),
					e: Object.fromEntries(['a1', 'a2', 'a3', 'a4'].map((s) => [s, [300, 1470, 360, 1500, 420, 1410]]))
				}
			}
		}
	}
});
const noon = Date.parse('2026-12-16T12:00:00-05:00');

afterEach(() => clearSchedules());

describe('what the planner remembers', () => {
	it('waits by the timetable loaded now, not the one before', () => {
		const net = { ...fixtureNet(), schedule: lineA(4) };
		const g = buildGraph(net);
		// From the suburbs: the streetcar and line A while A comes every 4 minutes, at the same moment as before.
		const before = plan(net, g, 'f1', 'a5', { at: noon })!;
		expect(before.map((l) => l.routeId)).toEqual(['E', 'A']);
		expect(waitFor(before[1], noon)).toBeCloseTo(0.6 * 4);
		// A new timetable with A every 200 minutes: the search charges the new wait and takes the railroad instead.
		useSchedule(lineA(200));
		expect(plan(net, g, 'f1', 'a5', { at: noon })!.map((l) => l.routeId)).toEqual(['CR-C']);
		useSchedule(lineA(4));
		expect(plan(net, g, 'f1', 'a5', { at: noon })).toEqual(before);
	});

	it('finds the trains that call at a station, also after patterns are added', () => {
		const net = fixtureNet();
		expect(acceptsFor(net, 'a1', 'f2', 'light').map((a) => a.routeId)).toEqual(['E']);
		net.patterns.push({ id: 'E2', routeId: 'E', direction: 0, headsign: 'F2 express', stops: ['a1', 'f2'] });
		expect(acceptsFor(net, 'a1', 'f2', 'light').map((a) => a.headsign)).toEqual(['F2', 'F2 express']);
		// A train leg never boards a streetcar, nor the other way round.
		expect(acceptsFor(net, 'a1', 'f2', 'commuter').map((a) => a.routeId)).toEqual(['CR-C']);
	});

	it('gives each caller its own list of the trains that can carry a leg, and sees a leg change', () => {
		const net = fixtureNet();
		const leg = plan(net, buildGraph(net), 'a1', 'a5')![0];
		const ids = legRouteIds(leg);
		expect(ids).toEqual(['A']);
		ids.push('mine');
		expect(legRouteIds(leg)).toEqual(['A']);
		leg.accept = [...leg.accept, { routeId: 'B', direction: 0, headsign: 'B5', stops: [] }];
		expect(legRouteIds(leg)).toEqual(['A', 'B']);
	});
});

describe('real Boston jobs, remembered or worked out afresh', () => {
	const read = (f: string) => JSON.parse(readFileSync(new URL(`../../../static/data/cities/boston/${f}`, import.meta.url), 'utf8'));
	const raw = { ...read('network.json'), schedule: read('schedule.json') } as Network;
	const stats = JSON.parse(readFileSync(new URL('./balance.stats.json', import.meta.url), 'utf8'));

	/** A late company's card for each of a day's first jobs: ways, their gauges and play-outs, and the board's figures. */
	function cards(net: Network, jobs: number[], now: number) {
		const graph = buildGraph(net);
		const board = dailyBoard(net, graph, '2026-12-21');
		const s = { ...withTier(newGame(now - 3600_000, 'boston'), BOSTON, 8), cash: 1e6 };
		Object.assign(s.upgrades, { porters: 3, depot: 4, telegraph: 2, wagons: 1 });
		const ctx = { city: BOSTON, net, graph, now, stamps: new Set<string>() } as Ctx;
		return jobs.map((k) => {
			const c = board[k];
			const opts = optionsForContract(s, ctx, c, []);
			const job = forCompany(s, ctx, c);
			const extra = disruptionAllowance(s, ctx, c, [])?.minutes ?? 0;
			return {
				board: board.map((x) => [x.id, x.windowMin, x.bestMin]),
				opts,
				gauge: opts.map((o) => missChanceOf(atCity(s, BOSTON), now + 4321, o, windowFor(s, job, o, [], 'boston') + extra - o.minutes, [], c.crates, BOSTON.timezone)),
				trips: opts.slice(0, 1).map((o) => tripsOf(atCity(s, BOSTON), now + 999, o, [], c.crates, BOSTON.timezone, 60)),
				quick: quickTrip(s, ctx, c, []),
				pay: quotedPay(s, ctx, c, { alerts: [] })
			};
		});
	}

	it("give the card each way's gauge as the shortlist read it", { timeout: 60_000 }, () => {
		useDelayStats(stats);
		const net = { ...raw };
		const graph = buildGraph(net);
		const now = Date.parse('2026-12-21T17:45:00-05:00');
		const s = { ...withTier(newGame(now - 3600_000, 'boston'), BOSTON, 8), cash: 1e6 };
		const ctx = { city: BOSTON, net, graph, now, stamps: new Set<string>() } as Ctx;
		for (const c of dailyBoard(net, graph, '2026-12-21').slice(0, 6)) {
			const { options, gauges } = gaugedOptions(s, ctx, c, []);
			expect(options).toEqual(optionsForContract(s, ctx, c, []));
			const job = forCompany(s, ctx, c);
			const extra = disruptionAllowance(s, ctx, c, [])?.minutes ?? 0;
			options.forEach((o, i) => {
				const spare = windowFor(s, job, o, conditions(now, [], BOSTON.timezone), 'boston') + extra - o.minutes;
				expect(gauges[i]).toEqual({ spare, miss: missChanceOf(atCity(s, BOSTON), now, o, spare, [], c.crates, BOSTON.timezone) });
			});
		}
	});

	it('plan, price and gauge the same, in any order', { timeout: 60_000 }, () => {
		useDelayStats(stats);
		const jobs = [0, 3, 7, 11];
		// 21 December is listed train by train; the 17th goes by the kinds of day.
		for (const at of ['2026-12-21T12:30:00-05:00', '2026-12-21T17:45:00-05:00', '2026-12-17T08:10:00-05:00']) {
			const now = Date.parse(at);
			// Afresh: a new copy of the network (its own graph and indexes) and the timetable loaded again for each job.
			const fresh = jobs.map((k) => cards({ ...raw }, [k], now)[0]);
			const net = { ...raw };
			expect(cards(net, jobs, now)).toEqual(fresh);
			expect(cards(net, [...jobs].reverse(), now).reverse()).toEqual(fresh);
		}
	});
});
