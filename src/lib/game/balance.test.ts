// The second balance's pin (audit 07, §8 test 7): a small harness on real Boston boards, the engine's own
// options, tariffs and deadlines, each way played out by the gauge's sampler on the trains as measured
// (balance.stats.json: the Dispatcher's /stats for Boston over two December days, kept still so the pin doesn't
// move with the live figures). The deadlines themselves come from the published records, as in the game.
// Run by CI; scripts/sim and the balance audit hold the full runs.
import { readFileSync } from 'node:fs';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { Network } from '../network.svelte';
import { BOSTON } from './city/boston';
import { dailyBoard, rushJobs } from './contracts';
import { quantile, useDelayStats } from './delays';
import { jobValue, newGame, optionsForContract, payAt, priorityBack, settle, tripsOf, type Contract, type Ctx, type GameState, type RouteOption } from './engine';
import { BALANCE, CLASS_RATE } from './engine/tuning';
import { kindTier, withTier } from './meta';
import { buildGraph } from './routing';

const read = (f: string) => JSON.parse(readFileSync(new URL(`../../../static/data/cities/boston/${f}`, import.meta.url), 'utf8'));
const net = { ...read('network.json'), schedule: read('schedule.json') } as Network;
const graph = buildGraph(net);
const stats = JSON.parse(readFileSync(new URL('./balance.stats.json', import.meta.url), 'utf8'));

/** A weekday midday and a weekday evening rush (Tuesday 15 December 2026). */
const MOMENTS = ['2026-12-15T12:30:00-05:00', '2026-12-15T17:30:00-05:00'];
const STAGES = {
	mid: { tier: 4, up: { porters: 2, depot: 2, telegraph: 1, insurance: 1 }, rep: 5, trust: 4 },
	late: { tier: 5, up: { porters: 4, depot: 4, telegraph: 3, insurance: 3, wagons: 3, hoist: 2, cold: 2 }, rep: 10, trust: 8 }
};

interface Way {
	o: RouteOption;
	tariff: number;
	ev: number;
	on: number;
}
type Strategy = 'careful' | 'fastest standard' | 'always economy' | 'always priority' | 'cheapest' | 'heuristic';

/** Each job's ways at each moment, accepted by the engine and played out: expected profit and on-time share. */
const runs = new Map<string, ReturnType<typeof play>>();
const harness = (stage: keyof typeof STAGES) => runs.get(stage) ?? runs.set(stage, play(stage)).get(stage)!;
function play(stage: keyof typeof STAGES) {
	const st = STAGES[stage];
	const jobs: { c: Contract; ways: Way[]; rush: boolean }[] = [];
	for (const m of MOMENTS) {
		const now = Date.parse(m);
		const s: GameState = { ...withTier(newGame(now, 'boston'), BOSTON, st.tier), cash: 1e6 };
		Object.assign(s.upgrades, st.up);
		for (const r of net.routes) s.rep[r.id] = st.rep;
		for (const cl of BOSTON.clients) s.clients[cl.id] = { trust: st.trust, delivered: 10 };
		const ctx = { city: BOSTON, net, graph, now } as Ctx;
		const day = m.slice(0, 10);
		const hour = new Date(now).getUTCHours() - 5;
		for (const c of [...dailyBoard(net, graph, day), ...rushJobs(net, graph, day, now)]) {
			if (c.hours && (hour < c.hours[0] || hour >= c.hours[1])) continue;
			const tier = kindTier(BOSTON, c.kind);
			if (tier < 0 || tier > st.tier) continue;
			const ways: Way[] = [];
			for (const o of optionsForContract(s, ctx, c, [], true)) {
				const after = settle(structuredClone(s), { type: 'accept', contract: c, option: o, alerts: [] }, ctx);
				const sh = after.shipments.find((x) => x.contract.id === c.id)!;
				const xs = tripsOf(s, now, o, [], c.crates, BOSTON.timezone, 100);
				let ev = 0,
					on = 0;
				for (const t of xs) {
					const p = payAt(after, sh, t);
					ev += p.pay + priorityBack(sh, p.onTime) - sh.tariff;
					if (p.onTime) on++;
				}
				ways.push({ o, tariff: sh.tariff, ev: ev / xs.length, on: on / xs.length, win: sh.window, p50: quantile(xs, 0.5) } as Way);
			}
			if (ways.length) jobs.push({ c, ways, rush: /rush/.test(m) || hour === 17 });
		}
	}
	return jobs;
}

function pick(ways: Way[], st: Strategy, rush: boolean): Way {
	const min = (xs: Way[], f: (w: Way) => number) => xs.reduce((a, b) => (f(b) < f(a) ? b : a));
	const only = (svc: string) => (ways.some((w) => w.o.service === svc) ? ways.filter((w) => w.o.service === svc) : ways);
	const fastest = (svc: string) => min(only(svc), (w) => w.o.minutes * 1000 + w.tariff);
	if (st === 'careful') return min(ways, (w) => -w.ev);
	if (st === 'fastest standard') return fastest('standard');
	if (st === 'always economy') return fastest('economy');
	if (st === 'always priority') return fastest('priority');
	if (st === 'cheapest') return min(ways, (w) => w.tariff * 1000 + w.o.minutes);
	// Economy with plenty of spare, priority when tight or at rush, standard otherwise.
	const f = fastest('standard') as Way & { win: number; p50: number };
	const spare = f.win - f.p50;
	return spare >= 0.25 * f.win ? fastest('economy') : spare < 0.1 * f.win || rush ? fastest('priority') : f;
}

describe('the second balance (BALANCE.rules 2)', () => {
	let rules: 1 | 2;
	beforeAll(() => {
		rules = BALANCE.rules;
		BALANCE.rules = 2;
		useDelayStats(stats);
	});
	afterAll(() => {
		BALANCE.rules = rules;
	});

	for (const stage of ['mid', 'late'] as const) {
		// A few seconds each on a laptop; room for a busy CI machine.
		it(`${stage} game: thinking it over pays, the plain way usually makes it, and priority isn't a default`, { timeout: 60_000 }, () => {
			const jobs = harness(stage);
			expect(jobs.length).toBeGreaterThan(20);
			const mean = (st: Strategy, f: (w: Way) => number) => jobs.reduce((a, j) => a + f(pick(j.ways, st, j.rush)), 0) / jobs.length;
			const fixed: Strategy[] = ['fastest standard', 'always economy', 'always priority', 'cheapest', 'heuristic'];
			const careful = mean('careful', (w) => w.ev);
			const best = Math.max(...fixed.map((st) => mean(st, (w) => w.ev)));
			// Audit 07 aimed for 6% over the best fixed play. It was 3.5-4.5% here until late work cost a quarter of the
			// pay and loads of several trains had deadlines worth the name (24 Dec); 5% and 7% since.
			expect(careful / best).toBeGreaterThanOrEqual(1.04);
			expect(mean('fastest standard', (w) => w.on)).toBeGreaterThanOrEqual(0.7);
			// The first two charters' cargo is timed for a company with no porters (WINDOW_Q.earlyPorters), so a late
			// company makes those easily: about 96% on these two moments, 87% across the whole harness.
			expect(mean('fastest standard', (w) => w.on)).toBeLessThanOrEqual(0.97);
			expect(mean('always priority', (w) => w.ev)).toBeLessThanOrEqual(careful * 0.98);
		});
	}

	it('loads of several trains leave something to choose: the plain way usually makes them, the cheapest often not', { timeout: 60_000 }, () => {
		const loads = harness('mid').filter((j) => j.c.kind === 'bulk' || j.c.consignment);
		expect(loads.length).toBeGreaterThanOrEqual(5);
		const on = (st: Strategy) => loads.reduce((a, j) => a + pick(j.ways, st, j.rush).on, 0) / loads.length;
		// 77% and 55% on this day's board, within two points on each of a week's nightly timetables (it was 99% and 90%).
		expect(on('fastest standard')).toBeGreaterThanOrEqual(0.7);
		expect(on('cheapest')).toBeLessThanOrEqual(0.7);
	});

	it('never asks more than 45% of the value for a VIP or street job by standard', { timeout: 60_000 }, () => {
		for (const { c, ways } of harness('late'))
			for (const w of ways)
				if (w.o.service === 'standard' && (c.kind === 'vip' || c.kind === 'street')) expect(w.tariff, c.id).toBeLessThanOrEqual(CLASS_RATE.maxShare * jobValue(c) + 0.5);
	});
});
