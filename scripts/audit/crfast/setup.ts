// Shared set-up for the audit 11 harnesses (audit/11-commuter-fast-lane.md): the city, its network and timetable,
// the D1 timing (the Dispatcher's two-day histograms, as the balance pin uses), the company stages, the in-town
// stations, and the ways of a job: every way the planner finds, plus (FORCE) the railroad ways it only finds when
// Commuter Rail is made to look cheap. Today's rules, no fast lane. Simulator only: nothing here changes the game.
import { readFileSync } from 'node:fs';
import { makeSampler } from './sampler.ts';
export const R = process.env.R ?? new URL('../../../', import.meta.url).pathname;
export const Rt = await import(R + 'src/lib/game/routing.ts');
export const E = await import(R + 'src/lib/game/engine.ts');
export const T = await import(R + 'src/lib/game/engine/tuning.ts');
export const P = await import(R + 'src/lib/game/engine/planning.ts');
export const S = await import(R + 'src/lib/schedule.ts');
export const M = await import(R + 'src/lib/game/meta.ts');
export const C = await import(R + 'src/lib/game/contracts.ts');
export const D = await import(R + 'src/lib/game/delays.ts');
export const G = await import(R + 'src/lib/geo.ts');
export const CITY = process.env.CITY ?? 'boston';
export const PACK = M.cityPack(CITY);
T.BALANCE.rules = 2;
const dir = CITY === 'nyc' ? 'nyc' : 'boston';
const raw = JSON.parse(readFileSync(R + `static/data/cities/${dir}/network.json`, 'utf8'));
const schedule = JSON.parse(readFileSync(R + `static/data/cities/${dir}/schedule.json`, 'utf8'));
export const net = { ...raw, schedule };
S.useSchedule?.(schedule);
export const graph = Rt.buildGraph(net);
const statsFile = process.env.STATS ?? (CITY === 'nyc' ? null : R + 'src/lib/game/balance.stats.json');
export const stats = statsFile ? JSON.parse(readFileSync(statsFile, 'utf8')) : null;
if (stats) D.useDelayStats(stats);
export const samples = await makeSampler(R, stats);

// In town, as audit 11 drew it: Boston within 9 km of the pack's centre (about fare zone 1A, with Porter and
// Malden); New York the five boroughs.
export const town = new Set<string>();
for (const st of Object.values<any>(net.stations))
	if (CITY === 'nyc' ? !!st.borough : G.haversineKm(PACK.center.lat, PACK.center.lon, st.lat, st.lon) <= 9) town.add(st.id);

export type Stage = { tier: number; up: Record<string, number>; rep: number; trust: number };
export const STAGES: Record<string, Stage> = {
	early: { tier: 0, up: {}, rep: 0, trust: 0 },
	mid: { tier: 4, up: { porters: 2, depot: 2, telegraph: 1, insurance: 1 }, rep: 5, trust: 4 },
	late: { tier: 5, up: { porters: 4, depot: 4, telegraph: 3, insurance: 3, wagons: 3, hoist: 2, cold: 2 }, rep: 10, trust: 8 }
};
if (CITY === 'nyc') {
	STAGES.early = { tier: 3, up: { porters: 1, depot: 1 }, rep: 2, trust: 2 };
	STAGES.late.tier = 6;
}

export const at = (day: string, hour: number) => Date.parse(`${day}T00:00:00-05:00`) + hour * 3600_000;
export const localHour = (t: number) => {
	const k = M.bostonClock(t, PACK.timezone);
	return k.hour + k.minute / 60;
};

export function company(stage: Stage, now: number) {
	const s = M.withTier(E.newGame(now, PACK.id), PACK, stage.tier);
	Object.assign(s.upgrades, stage.up);
	s.cash = 1e6;
	for (const r of net.routes) s.rep[r.id] = stage.rep;
	for (const cl of PACK.clients) s.clients[cl.id] = { trust: stage.trust, delivered: 10 };
	return s;
}
export const ctxAt = (now: number, shuttles?: any[]) => ({ city: PACK, net, graph, now, stamps: new Set<string>(), ...(shuttles?.length ? { shuttles } : {}) }) as any;

/** Can the job be taken at `now` (its hours, a rush job's open hour)? */
export function takeable(c: any, now: number): boolean {
	if (c.open && (now < c.open[0] || now > c.open[1])) return false;
	if (c.hours) {
		const h = localHour(now);
		if (h < c.hours[0] || h >= c.hours[1]) return false;
	}
	return true;
}

export const crLegs = (legs: any[]) => legs.filter((l: any) => l.mode === 'commuter' && l.routeId !== Rt.WALK);
export const crTown = (legs: any[]) => {
	const cr = crLegs(legs);
	return cr.length > 0 && cr.every((l: any) => town.has(l.from) && town.has(l.to));
};
export const modeClass = (legs: any[]) => {
	const ms = new Set(legs.map((l: any) => (l.routeId === Rt.WALK ? (l.shuttle ? 'shuttle' : 'cart') : l.routeId === 'Mattapan' ? 'light' : l.mode)));
	return ms.has('ferry') ? 'ferry' : ms.has('commuter') ? 'commuter' : ms.has('bus') ? 'bus' : ms.has('shuttle') ? 'shuttle' : ms.has('cart') ? 'rail+cart' : ms.has('light') ? 'light' : 'subway';
};
export const seedOf = (legs: any[]) => legs.reduce((h: number, l: any) => (h * 31 + l.from.length * 7 + l.to.length + l.routeId.length) | 0, 29);
export const legsKey = (legs: any[]) => legs.map((l: any) => `${l.routeId === Rt.WALK ? (l.shuttle ? 'shuttle' : 'cart') : l.routeId}:${l.from}>${l.to}`).join(' ');

/** Every way at `now`: the planner's (all, not only the shortlist), and with FORCE the railroad ways it finds when Commuter Rail is made cheap. */
export function waysAt(s: any, ctx: any, c: any, alerts: any[] = [], force = true): any[] {
	let all: any[];
	try {
		all = E.optionsForContract(s, ctx, c, alerts, true);
	} catch {
		return [];
	}
	if (force && !c.via) {
		const keys = new Set(all.map((o: any) => E.optionKey(o)));
		const g = E.graphFor(s, ctx);
		const { avoidRoutes, avoidStops, avoidEnds, noHandling } = avoidFor(alerts);
		for (const w of [0.4, 0.15, 0.05])
			for (const tp of [0, 15]) {
				const legs = Rt.plan(net, g, c.from, c.to, { handlingMinutes: E.handlingMinutes(s.upgrades.porters), at: ctx.now, modeWeight: { commuter: w }, transferPenalty: tp, avoidRoutes, avoidStops, avoidEnds, noHandling });
				if (!legs || !legs.some((l: any) => l.mode === 'commuter')) continue;
				for (const service of ['standard', 'economy', 'priority']) {
					const o = P.replanOption(s, ctx, c, { legs, service }, alerts);
					if (!o || keys.has(E.optionKey(o))) continue;
					keys.add(E.optionKey(o));
					o.forced = true;
					all.push(o);
				}
			}
	}
	return all;
}

/** Roughly what the planner avoids for these alerts (only used to steer the FORCE search; replanOption checks properly). */
function avoidFor(alerts: any[]) {
	const avoidStops = new Map<string, Set<string>>();
	const avoidEnds = new Map<string, Set<string>>();
	for (const a of alerts) {
		if (!['SUSPENSION', 'SHUTTLE'].includes(a.effect)) continue;
		for (const r of a.routes)
			for (const x of a.stops) {
				const m = a.ends?.includes(x) ? avoidEnds : avoidStops;
				(m.get(r) ?? m.set(r, new Set()).get(r)!).add(x);
			}
	}
	return { avoidRoutes: new Set<string>(), avoidStops, avoidEnds, noHandling: new Set<string>() };
}

/**
 * A way taken at `now`: accepted by the engine (its tariff, posted deadline and any allowance for trouble already
 * in force) and played out `n` times (D1 timing; `exact`: railroads by their actual next train). Expected profit
 * (pay less tariff), pay, on-time share and the median door-to-door minutes.
 */
export function playOut(s: any, ctx: any, c: any, o: any, alerts: any[], n: number, seed: number, exact = true) {
	let s2;
	try {
		s2 = E.settle(structuredClone(s), { type: 'accept', contract: c, option: o, alerts }, ctx);
	} catch {
		return null;
	}
	const sh = s2.shipments.find((x: any) => x.contract.id === c.id);
	if (!sh) return null;
	const go = P.gaugeOptions(s, ctx.now, o, alerts, c.crates, PACK.timezone);
	const xs = samples(o, { ...go, samples: n }, seed, { exact });
	let ev = 0,
		pay = 0,
		on = 0;
	for (const t of xs) {
		const p = E.payAt(s2, sh, t);
		const back = E.priorityBack(sh, p.onTime);
		pay += p.pay + back;
		ev += p.pay + back - sh.tariff;
		if (p.onTime) on++;
	}
	return { ev: ev / xs.length, pay: pay / xs.length, on: on / xs.length, p50: D.quantile(xs, 0.5), p90: D.quantile(xs, 0.9), tariff: sh.tariff, win: sh.window, allowance: sh.allowance ?? 0 };
}

/** The sampler copy against the engine's own tripsOf (exact off): they must agree. */
export function checkSampler(s: any, now: number, o: any, c: any) {
	const ref = E.tripsOf(s, now, o, [], c.crates, PACK.timezone, 60);
	const xs = samples(o, { ...P.gaugeOptions(s, now, o, [], c.crates, PACK.timezone), samples: 60 }, seedOf(o.legs), { exact: false });
	if (ref.length !== xs.length || ref.some((x: number, i: number) => Math.abs(x - xs[i]) > 1e-9)) throw new Error('sampler copy differs from tripsOf');
}
