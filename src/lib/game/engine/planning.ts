// Route options for the screens that plan a job.
import { haversineKm } from '../../geo.ts';
import type { Network } from '../../network.svelte';
import { type CargoKind, combine, conditions, modesFor, tierIn, withTier } from '../meta.ts';
import { bandAt, BANDS, headway, routeSchedule, zoneOf, zoneOfCity } from '../../schedule.ts';
import { type Leg, type PlanOptions, type RouteOption, WAIT, WALK, lastTrains, legRouteIds, legTiming, serviceHandling, serviceNow, waitFor, type Weather, choose, estimateMinutes, labelOptions, makeOption, options, passageBetween, plan, relayLegs } from '../routing.ts';
import { missChance, tripSamples, type ChanceOptions } from '../delays.ts';
import { lastCall } from './clock.ts';
import { changeMinutes, forCompany, graphFor, trainSpace, weatherOf, windowFor } from './movement.ts';
import { classRates, handlingMinutes, NO_UPGRADES } from './tuning.ts';
import { atCity, levelsIn, withLevel } from './levels.ts';
import { basePay, jobValue } from './pay.ts';
import type { AlertView, Contract, Ctx, GameState, Shipment } from './types.ts';

// ---------- planning helpers used by the UI ----------

export function routeOptionsFor(
	s: GameState,
	ctx: Ctx,
	from: string,
	to: string,
	alerts: AlertView[] = [],
	kind?: CargoKind,
	via?: string,
	all = false,
	pay?: number,
	crates?: number,
	job?: { value: number; km: number }
): RouteOption[] {
	const { avoidRoutes, avoidStops, avoidEnds, noHandling } = constraints(s, ctx, alerts, kind);
	// Cargo that can't be loaded where it starts (a closed station, or heavy freight at a broken elevator
	// with no hoist) has no route: offering one would only strand it at the door.
	if (noHandling.has(from)) return [];
	const here = atCity(s, ctx.city);
	const riskAlerts = alerts.filter((a) => a.lifecycle !== 'UPCOMING' || s.upgrades.telegraph >= 2);
	const o: PlanOptions & { charterLine: string | null; charterLevel: number; alerts: AlertView[]; weather: Weather; all: boolean; pay?: number; crates?: number; value?: number; km?: number } = {
		avoidRoutes,
		avoidStops,
		avoidEnds,
		noHandling,
		handlingMinutes: handlingMinutes(here.upgrades.porters),
		// Timed by the timetable of the hour it leaves: an evening trip waits longer than a rush-hour one.
		at: ctx.now,
		charterLine: here.charterLine,
		charterLevel: here.upgrades.charters,
		alerts: riskAlerts,
		weather: weatherOf(ctx.now, alerts),
		all,
		pay,
		crates,
		// The class rate (second balance): priced from the job's value and distance.
		...(job ? { value: job.value, km: job.km } : {})
	};
	const shortlist = (x: RouteOption[]) => (all ? x : choose(x));
	const g = graphFor(s, ctx);
	if (!via) {
		let opts = options(ctx.net, g, from, to, o);
		// A line on the way that has stopped for the night (the 42 St Shuttle after midnight): look again
		// without it, and offer whichever ways come out quicker.
		const closed = closedOnTheWay(opts, o.handlingMinutes ?? 3, ctx.now);
		if (closed.size) {
			const around = options(ctx.net, g, from, to, { ...o, avoidRoutes: new Set([...avoidRoutes, ...closed]) });
			if (around.length) opts = shortlist([...opts, ...around]);
		}
		return tagged(withLastCall(withLoads(s, ctx, opts, crates), ctx.now, ctx.city, o.handlingMinutes), all);
	}
	// Two-stop jobs: combine the ways to the first drop with the ways on from it.
	const first = options(ctx.net, g, from, via, { ...o, all: false });
	const second = options(ctx.net, g, via, to, { ...o, all: false, noHandling: new Set([...noHandling].filter((x) => x !== via)) });
	const combos = first.flatMap((a) => second.map((b) => makeOption(ctx.net, [...a.legs, ...b.legs], { ...o })));
	return tagged(withLastCall(withLoads(s, ctx, shortlist(combos), crates), ctx.now, ctx.city, o.handlingMinutes), all);
}

/** A shortlist's tags once its minutes and risks are final (every way found, for the server's check, has none). */
const tagged = (opts: RouteOption[], all: boolean) => (all ? opts : labelOptions(opts));

/** What today's trouble rules out: lines or stretches not running, and stations where cargo can't be handled. */
function constraints(s: GameState, ctx: Ctx, alerts: AlertView[], kind?: CargoKind) {
	const avoidRoutes = new Set<string>();
	const avoidStops = new Map<string, Set<string>>();
	// Stations at the ends of a stopped stretch, which trains still reach from outside it; and those inside some stretch.
	const ends = new Map<string, Set<string>>();
	const inner = new Map<string, Set<string>>();
	const add = (m: Map<string, Set<string>>, r: string, x: string) => (m.get(r) ?? m.set(r, new Set()).get(r)!).add(x);
	const here = levelsIn(s, ctx.city);
	for (const a of alerts) {
		if (a.trains || (a.lifecycle === 'UPCOMING' && s.upgrades.telegraph < 2)) continue;
		if (!['SUSPENSION', 'SHUTTLE', 'DETOUR'].includes(a.effect)) continue;
		// Wagons or shuttle buses bridge the gap. Where the MBTA's shuttle timetable is known, the trains are
		// planned around and the buses' own runs (graphFor) take their place; otherwise a shuttled stretch is
		// planned as if the trains ran and timed as a bus ride when the cargo gets there.
		if (a.effect === 'SHUTTLE' && !a.shuttle?.length && (here.wagons > 0 || modesFor(ctx.city, tierIn(s, ctx.city)).includes('bus'))) continue;
		if (a.effect === 'DETOUR') {
			// Detoured buses skip some stops; other lines run as usual.
			for (const r of a.routes) if (ctx.net.routes.find((x) => x.id === r)?.mode === 'bus') a.stops.forEach((x) => (avoidStops.get(r) ?? avoidStops.set(r, new Set()).get(r)!).add(x));
			continue;
		}
		if (!a.stops.length) a.routes.forEach((r) => avoidRoutes.add(r));
		else
			for (const r of a.routes)
				for (const x of a.stops) {
					add(avoidStops, r, x);
					add(a.ends?.includes(x) ? ends : inner, r, x);
				}
	}
	const avoidEnds = new Map<string, Set<string>>();
	for (const [r, xs] of ends) {
		const kept = [...xs].filter((x) => !inner.get(r)?.has(x));
		if (kept.length) avoidEnds.set(r, new Set(kept));
	}
	const noHandling = new Set<string>();
	for (const a of alerts) {
		if (a.lifecycle === 'UPCOMING' || a.trains) continue;
		if (a.effect === 'STATION_CLOSURE' || a.effect === 'STOP_CLOSURE') a.stops.forEach((x) => noHandling.add(x));
		if (kind === 'heavy' && !here.hoist && a.effect === 'ELEVATOR_CLOSURE') a.stops.forEach((x) => noHandling.add(x));
	}
	for (const b of s.branches ?? []) noHandling.delete(b.station); // your own clerks carry it up the stairs
	return { avoidRoutes, avoidStops, avoidEnds, noHandling };
}

/**
 * A job's quickest standard trip as things stand for this company: door-to-door minutes and the tariff.
 * One search, cheap enough to run for every job on the board, so jobs can be compared by what they
 * clear a minute.
 */
export function quickTrip(s: GameState, ctx: Ctx, c: Contract, alerts: AlertView[] = [], o2: { midday?: boolean } = {}): { minutes: number; tariff: number; late?: boolean } | null {
	const { avoidRoutes, avoidStops, avoidEnds, noHandling } = constraints(s, ctx, alerts, c.kind);
	if (noHandling.has(c.from)) return null;
	const g = graphFor(s, ctx);
	const here = atCity(s, ctx.city);
	const o = { avoidRoutes, avoidStops, avoidEnds, noHandling, handlingMinutes: handlingMinutes(here.upgrades.porters) };
	const a = plan(ctx.net, g, c.from, c.via ?? c.to, o);
	const b = c.via ? plan(ctx.net, g, c.via, c.to, { ...o, noHandling: new Set([...noHandling].filter((x) => x !== c.via)) }) : [];
	if (!a || !b) return null;
	const opt = makeOption(ctx.net, [...a, ...b], {
		...o,
		at: o2.midday ? undefined : ctx.now,
		charterLine: here.charterLine,
		charterLevel: here.upgrades.charters,
		service: 'standard',
		weather: weatherOf(ctx.now, alerts),
		value: jobValue(c),
		km: c.km
	});
	// Past tonight's last connection the cargo waits for the morning.
	const late = !o2.midday && withLastCall([opt], ctx.now, ctx.city, o.handlingMinutes)[0].lastCall?.status === 'miss';
	return { minutes: opt.minutes, tariff: opt.tariff, ...(late ? { late } : {}) };
}

/**
 * A way the player chose, rebuilt here as if planned here: the same lines between the same stations, at
 * this end's times, tariff and risk. Null when it can't be run today (a line out, a closed station, a
 * mode the company hasn't got, or not the job's own stations).
 */
export function replanOption(s: GameState, ctx: Ctx, c: Contract, sent: Pick<RouteOption, 'legs' | 'service'>, alerts: AlertView[] = []): RouteOption | null {
	const service = sent.service ?? 'standard';
	if (!['standard', 'economy', 'priority'].includes(service) || !Array.isArray(sent.legs)) return null;
	const { avoidRoutes, avoidStops, avoidEnds, noHandling } = constraints(s, ctx, alerts, c.kind);
	if (c.via) noHandling.delete(c.via);
	const legs = relayLegs(ctx.net, graphFor(s, ctx), sent.legs, { avoidRoutes, avoidStops, avoidEnds, noHandling }, c.via);
	if (!legs || legs[0].from !== c.from || legs[legs.length - 1].to !== c.to) return null;
	if (c.via && !legs.slice(1).some((l) => l.from === c.via)) return null;
	const riskAlerts = alerts.filter((a) => a.lifecycle !== 'UPCOMING' || s.upgrades.telegraph >= 2);
	const here = atCity(s, ctx.city);
	const handling = handlingMinutes(here.upgrades.porters);
	const opt = makeOption(ctx.net, legs, {
		handlingMinutes: handling,
		at: ctx.now,
		charterLine: here.charterLine,
		charterLevel: here.upgrades.charters,
		alerts: riskAlerts,
		weather: weatherOf(ctx.now, alerts),
		service,
		pay: jobPay(s, ctx, c),
		crates: c.crates,
		value: jobValue(c),
		km: c.km
	});
	return withLastCall(withLoads(s, ctx, [opt], c.crates), ctx.now, ctx.city, handling)[0];
}

/**
 * A job's ways, as its card offers them. Every way is found and timed in full first (loads that take more than
 * one train, the last trains); then the shortlist and its "Safest" tag go by the card's own gauge (missChanceOf,
 * with the window and allowance the job gets), so what is offered, its tags and its gauge agree. A way all but
 * sure to miss full pay is offered only when there is nothing better.
 */
export function optionsForContract(s: GameState, ctx: Ctx, c: Contract, alerts: AlertView[] = [], all = false) {
	return gaugedOptions(s, ctx, c, alerts, all).options;
}

/**
 * optionsForContract, with the gauge each way on the shortlist was chosen by: its chance of missing full pay at
 * `ctx.now` with `spare` minutes in hand (missChanceOf). The card shows these, so it needn't play the ways out again.
 */
export function gaugedOptions(s: GameState, ctx: Ctx, c: Contract, alerts: AlertView[] = [], all = false): { options: RouteOption[]; gauges: { miss: number; spare: number }[] } {
	const ways = waysFor(s, ctx, c, alerts, true);
	if (all || !ways.length) return { options: ways, gauges: [] };
	const conds = conditions(ctx.now, alerts, ctx.city.timezone);
	const job = forCompany(s, ctx, c);
	const extra = disruptionAllowance(s, ctx, c, alerts)?.minutes ?? 0;
	const spares = ways.map((o) => windowFor(s, job, o, conds, ctx.city.id) + extra - o.minutes);
	const miss = ways.map((o, i) => missChanceOf(atCity(s, ctx.city), ctx.now, o, spares[i], alerts, c.crates, ctx.city.timezone));
	const options = choose(ways, miss);
	return { options, gauges: options.map((o) => ({ miss: miss[ways.indexOf(o)], spare: spares[ways.indexOf(o)] })) };
}
/** A job's ways, tagged by the planner's own risk: for the engine's own uses, which need no gauge. */
const waysFor = (s: GameState, ctx: Ctx, c: Contract, alerts: AlertView[] = [], all = false) =>
	routeOptionsFor(s, ctx, c.from, c.to, alerts, c.kind, c.via, all, jobPay(s, ctx, c), c.crates, { value: jobValue(c), km: c.km });

/**
 * The job card's gauge: the chance a way misses full pay with `spare` minutes in hand, from how the lines
 * really run (delays.ts), for this company's porters and the way's service, today's snow and delays, and a load
 * that may need more than one train (crowds shrink what goes aboard unless it's priority). Past tonight's
 * last connection it waits for the morning, which alone decides it, unless the deadline allows for the night (the
 * trial job's) and the way's own minutes reach past the first train of the morning.
 */
export function missChanceOf(
	s: Pick<GameState, 'upgrades' | 'charterLine'> | null,
	now: number,
	o: Pick<RouteOption, 'legs' | 'minutes' | 'service' | 'lastCall'>,
	spare: number,
	alerts: AlertView[] = [],
	crates?: number,
	zone?: string
): number {
	const p = missChance(o, spare, gaugeOptions(s, now, o, alerts, crates, zone));
	const resumes = o.lastCall?.resumes;
	const allowedFor = spare > 0 && resumes !== undefined && o.minutes >= (resumes - now) / 60_000;
	return o.lastCall?.status === 'miss' && !allowedFor ? Math.max(p, 0.95) : p;
}

/** What the gauge plays a way out with: this company's porters and space, the way's service, today's snow and delays. */
export function gaugeOptions(
	s: Pick<GameState, 'upgrades' | 'charterLine'> | null,
	now: number,
	o: Pick<RouteOption, 'service'>,
	alerts: AlertView[] = [],
	crates?: number,
	zone?: string
): ChanceOptions {
	const co = s ?? { upgrades: NO_UPGRADES, charterLine: null };
	const handling = handlingMinutes(co.upgrades.porters);
	const conds = conditions(now, alerts, zone);
	const capacityMul = combine(conds).capacityMul;
	return {
		at: now,
		handling: serviceHandling(handling, o.service),
		economy: o.service === 'economy',
		service: o.service,
		snow: conds.some((x) => x.id === 'snow'),
		delayed: new Set(alerts.filter((a) => a.effect === 'DELAY' && !a.trains && a.lifecycle !== 'UPCOMING').flatMap((a) => a.routes)),
		...(crates ? { crates, space: (l: Leg) => trainSpace(co, l, o.service, capacityMul) } : {})
	};
}

/**
 * The gauge's play-outs of a way from `now` (door-to-door minutes, sorted): the job card's "arrives" range and
 * the balance harness read them. Seeded by the way, so a look gives the same range as the last.
 */
export function tripsOf(
	s: Pick<GameState, 'upgrades' | 'charterLine'> | null,
	now: number,
	o: Pick<RouteOption, 'legs' | 'service'>,
	alerts: AlertView[] = [],
	crates?: number,
	zone?: string,
	samples = 120
): number[] {
	const seed = o.legs.reduce((h, l) => (h * 31 + l.from.length * 7 + l.to.length + l.routeId.length) | 0, 29);
	return tripSamples(o, { ...gaugeOptions(s, now, o, alerts, crates, zone), samples }, seed);
}

/**
 * A job's full pay before the company's own bonuses: what priority loading is priced by under the first balance.
 * Kept on this bare figure on purpose, though the board shows what is really paid (quotedPay, about a quarter more
 * for a late company): pricing priority on that would make it dearer, a change of balance, not of honesty. (The
 * second balance prices every service from jobValue.)
 */
export const jobPay = (s: GameState, ctx: Ctx, c: Contract) => basePay(forCompany(s, ctx, c), ctx.city, Math.max(0, tierIn(s, ctx.city)));

/** Trouble that closes track or a station outright, lengthening a trip in a way the timetable never planned for. */
const BLOCKING = new Set(['SUSPENSION', 'SHUTTLE', 'STATION_CLOSURE', 'STOP_CLOSURE']);

/** A new company's trial job (contracts.ts, starterContract). */
export const isTrial = (c: Pick<Contract, 'id'>) => c.id.endsWith('#starter');

/** Extra minutes a job is given when taken, and why. */
export interface Allowance {
	minutes: number;
	/** Lines whose trouble added time. */
	lines: string[];
	/** Minutes for trouble already in force (suspensions, shuttles, closures). */
	trouble: number;
	/** Minutes for the hour's timetable: evenings, nights and weekends run less often than a weekday midday. */
	hour: number;
	/** A new company's trial job taken while the trains are stopped: the minutes until they run again. */
	night?: number;
}

/**
 * Extra minutes for what the company can't help when it takes a job: trouble already on the lines (how
 * much longer the quickest way is today than without it), and the timetable of the hour (how much longer
 * it is now than at a weekday midday, which posted windows assume). Never more than the window itself.
 * Trouble that starts after the job is taken earns nothing: that is the risk the company runs. Rescue
 * and ride-along jobs are priced around their conditions already. A new company's trial job, taken at night, also
 * gets the hours until the first train, or, where trains run all night but seldom, the longer wait for one: nobody's
 * first delivery is late before it could start.
 */
export function disruptionAllowance(s: GameState, ctx: Ctx, c: Contract, alerts: AlertView[] = []): Allowance | null {
	if (c.rescue || c.carry) return null;
	// The hour: the quickest trip now against the same at a weekday midday, both without trouble. Under the second
	// balance a deadline is set by the timetable when the job is posted, so only trouble already announced counts.
	const now = classRates() ? null : quickTrip(s, ctx, c, []);
	const midday = classRates() ? null : quickTrip(s, ctx, c, [], { midday: true });
	const hour = now && midday ? Math.max(0, Math.round(now.minutes - midday.minutes)) : 0;
	let trouble = 0;
	let lines: string[] = [];
	const blocking = alerts.filter((a) => a.lifecycle !== 'UPCOMING' && !a.trains && BLOCKING.has(a.effect));
	if (blocking.length) {
		const today = waysFor(s, ctx, c, blocking);
		const usual = waysFor(s, ctx, c, []);
		if (today.length && usual.length) {
			const quickest = (o: RouteOption[]) => o.reduce((a, b) => (b.minutes < a.minutes ? b : a));
			const was = quickest(usual);
			trouble = Math.max(0, Math.round(quickest(today).minutes - was.minutes));
			const used = new Set(was.legs.flatMap((l) => legRouteIds(l)));
			lines = [...new Set(blocking.flatMap((a) => a.routes).filter((r) => used.has(r)))];
		}
	}
	if (trouble < 3) (trouble = 0), (lines = []);
	const first = isTrial(c) && !s.ledger.length ? quickTrip(s, ctx, c, []) : null;
	const over = first ? Math.max(0, Math.round(first.minutes - c.bestMin)) : 0;
	const night = first?.late ? over : 0;
	// Trains running, but so seldom that the wait would use up more than half the time in hand.
	const thin = !night && over * 2 > c.windowMin - c.bestMin ? over : 0;
	const h = Math.max(hour < 3 ? 0 : hour, thin);
	const minutes = Math.min(c.windowMin + thin, trouble + h) + night;
	return minutes ? { minutes, lines, trouble, hour: h, ...(night ? { night } : {}) } : null;
}

const HOUR_WORDS: Record<string, string> = {
	'weekday early': 'early-morning',
	'weekday morning rush': 'morning',
	'weekday midday': 'midday',
	'weekday evening rush': 'evening rush',
	'weekday evening': 'evening',
	'weekday night': 'late-night',
	saturday: 'Saturday',
	'saturday night': 'late-night',
	sunday: 'Sunday',
	'sunday night': 'late-night'
};

/** What the extra minutes are for: the lines in trouble (or the closures), and the hour's timetable. */
export function allowanceWhy(ctx: Pick<Ctx, 'net'>, a: Pick<Allowance, 'lines' | 'trouble' | 'hour' | 'night'>, now: number): string {
	const why: string[] = [];
	if (a.trouble) {
		const names = a.lines.slice(0, 2).map((r) => ctx.net.routes.find((x) => x.id === r)?.name ?? r);
		why.push(names.length ? `trouble on the ${names.join(' and ')}` : 'today’s closures');
	}
	if (a.hour) why.push(`the ${HOUR_WORDS[BANDS[bandAt(now, zoneOfCity(ctx.net.city))].id] ?? 'hour’s'} timetable`);
	if (a.night) why.push('the night');
	return why.join(' and ');
}

/** Lines that have stopped for the night by the time each option's cargo would reach them, by the timetable. */
function closedOnTheWay(opts: RouteOption[], handling: number, now: number): Set<string> {
	const out = new Set<string>();
	for (const o of opts) {
		let m = 0;
		o.legs.forEach((l, i) => {
			if (i > 0) m += handling;
			const t = now + m * 60_000;
			const r = serviceNow(l, t);
			if (r && !r.open && r.resumes - t > 30 * 60_000) for (const id of legRouteIds(l)) out.add(id);
			const lt = legTiming(l, t);
			m += lt.wait + lt.ride;
		});
	}
	return out;
}

/**
 * A load bigger than one train takes: the job is done when the last of it arrives, a train behind for each
 * trainload after the first on the leg where the load is split most. Counted into each way's minutes, so
 * the estimate (and the time to spare) is for the whole load. What goes aboard a train is the engine's own
 * rule (trainSpace), with the hour's crowding: at rush hour less fits.
 */
function withLoads(s: GameState, ctx: Ctx, opts: RouteOption[], crates?: number): RouteOption[] {
	if (!crates) return opts;
	const crowd = combine(conditions(ctx.now, [], ctx.city.timezone)).capacityMul;
	const here = atCity(s, ctx.city);
	for (const o of opts) {
		let extra = 0;
		let most = 1;
		for (const l of o.legs) {
			if (l.routeId === WALK) continue;
			const loads = Math.ceil(crates / trainSpace(here, l, o.service, crowd));
			if (loads <= 1) continue;
			most = Math.max(most, loads);
			const h = headway(l.routeId, l.from, l.to, bandAt(ctx.now, zoneOf(l.routeId)), ctx.now) || WAIT[l.mode] * 2;
			extra = Math.max(extra, (loads - 1) * h);
		}
		if (most > 1) {
			o.minutes = Math.round(o.minutes + extra);
			o.trainloads = most;
		}
	}
	return opts;
}

/** Late in the evening, a route that runs past the last trains carries that risk, plainly. */
export function withLastCall(opts: RouteOption[], now: number, city?: { allNight?: boolean }, handling = 3): RouteOption[] {
	for (const o of opts) {
		// Each line's real last train where the timetable is in; otherwise the city's usual end of service.
		const timed = o.legs.some((l) => routeSchedule(l.routeId));
		const old = timed ? null : lastCall(now, o.minutes, city);
		// Either way, minutesLeft is the time in hand at the tightest connection.
		const call = timed ? lastTrains(o.legs, serviceHandling(handling, o.service), now, o.service) : old && { ...old, minutesLeft: old.minutesLeft - o.minutes };
		if (!call) continue;
		o.lastCall = call;
		o.risk = call.status === 'miss' ? Math.max(o.risk, 0.9) : Math.min(0.95, o.risk + 0.25);
	}
	return opts;
}

export function etaMinutes(s: GameState, sh: Shipment, now: number): number {
	const handling = changeMinutes(s, sh);
	let worst = 0;
	for (const lot of sh.lots) {
		if (lot.state === 'delivered') continue;
		const remaining = lot.legs.slice(lot.leg);
		let m = estimateMinutes(remaining, handling, now);
		if (lot.state === 'riding' && lot.boardedAt)
			m -= waitFor(remaining[0], now) + Math.min(lot.rideMinutes ?? remaining[0].minutes, (now - lot.boardedAt) / 60_000);
		if (lot.state === 'handling') m += Math.max(0, (lot.readyAt - now) / 60_000);
		worst = Math.max(worst, m);
	}
	return Math.max(0, Math.round(worst));
}

export function kmBetween(net: Network, a: string, b: string) {
	const x = net.stations[a],
		y = net.stations[b];
	return +haversineKm(x.lat, x.lon, y.lat, y.lon).toFixed(1);
}

// ---------- why a job has no route ----------

const MODE_WORDS: Record<string, string> = { ferry: 'boat', bus: 'bus', commuter: 'train', subway: 'train', light: 'streetcar', walk: 'cart' };

/** A job with no route: why, and the way it would go, with the part that stops it marked. */
export interface NoRoute {
	text: string;
	/** The route it would take once the problem is out of the way. */
	option?: RouteOption;
	/** Which legs (indices into option.legs) and stations are the problem, and a word or two for them. */
	blocked?: { legs: number[]; stations: string[]; tag: string };
}

/**
 * When a job has no route, the reason, in the player's terms: something they haven't got yet (Wagons for a
 * porter's cart, a charter that adds boats or buses), or trouble on the lines today. Tries the job again with
 * each thing granted in turn and names the first that opens a way, with that way and its problem part.
 */
export function noRoute(s: GameState, ctx: Ctx, c: Contract, alerts: AlertView[] = []): NoRoute {
	const net = ctx.net;
	const st = (id: string) => net.stations[id]?.name ?? id;
	const line = (id: string) => net.routes.find((r) => r.id === id)?.name ?? id;
	const tier = tierIn(s, ctx.city);
	const atTier = (t: number): GameState => withTier(s, ctx.city, t);
	const here = levelsIn(s, ctx.city);
	const withWagons = (x: GameState): GameState => withLevel(x, ctx.city, 'wagons', Math.max(1, levelsIn(x, ctx.city).wagons));
	const carts = (o: RouteOption) => o.legs.flatMap((l, i) => (l.mode === 'walk' && !passageBetween(l.from, l.to, net) ? [i] : []));
	const live = alerts.filter((a) => a.lifecycle !== 'UPCOMING' && !a.trains);

	// Trouble today: a closed station at either end, or heavy freight at a broken elevator.
	for (const a of live) {
		for (const end of [c.from, c.to]) {
			if (!a.stops.includes(end)) continue;
			const closed = a.effect === 'STATION_CLOSURE' || a.effect === 'STOP_CLOSURE';
			const lift = end === c.from && c.kind === 'heavy' && !here.hoist && a.effect === 'ELEVATOR_CLOSURE';
			if (!closed && !lift) continue;
			const option = waysFor(s, ctx, c, alerts.filter((x) => x !== a))[0];
			return {
				text: closed
					? `${st(end)} is closed today, so nothing can be loaded or unloaded there.`
					: `The elevator at ${st(end)} is out, and heavy freight needs the Hoist to go by the stairs.`,
				option,
				blocked: option ? { legs: [], stations: [end], tag: closed ? 'Closed today' : 'Elevator out' } : undefined
			};
		}
	}

	// Something to buy: carts between nearby stations come with Wagons.
	if (!here.wagons) {
		const option = waysFor(withWagons(s), ctx, c, alerts)[0];
		if (option) {
			const legs = carts(option);
			const leg = legs.length ? option.legs[legs[0]] : undefined;
			return {
				text: leg
					? `The only way needs a porter's cart from ${st(leg.from)} to ${st(leg.to)}, and carts come with Wagons. Buy Wagons in the Company tab.`
					: `The only way needs Wagons, to cart it past a gap in the line. Buy Wagons in the Company tab.`,
				option,
				blocked: { legs, stations: [], tag: 'Needs Wagons' }
			};
		}
	}

	// Something to earn: a charter that adds boats, buses or trains this job needs.
	for (let t = tier + 1; t < ctx.city.ladder.length; t++) {
		const plain = waysFor(atTier(t), ctx, c, alerts)[0];
		const option = plain ?? waysFor(withWagons(atTier(t)), ctx, c, alerts)[0];
		if (!option) continue;
		const have = new Set(modesFor(ctx.city, tier));
		const legs = option.legs.flatMap((l, i) => (l.mode !== 'walk' && !have.has(l.mode as never) ? [i] : []));
		const leg = legs.length ? option.legs[legs[0]] : undefined;
		const name = ctx.city.ladder[t].name;
		return {
			text: leg
				? `The only way is by ${MODE_WORDS[leg.mode] ?? leg.mode} on the ${line(leg.routeId)}, which comes with the ${name} charter.`
				: `The only way opens with the ${name} charter.`,
			option,
			blocked: { legs: [...legs, ...(plain || here.wagons ? [] : carts(option))].sort((a, b) => a - b), stations: [], tag: `${name} charter` }
		};
	}

	// Trouble on the way: a suspension, a shuttle or a closed station in the middle.
	const option = waysFor(s, ctx, c, [])[0];
	if (option) {
		const used = new Set(option.legs.map((l) => l.routeId));
		const a = live.find((x) => x.routes.some((r) => used.has(r)) && ['SUSPENSION', 'SHUTTLE', 'STATION_CLOSURE', 'STOP_CLOSURE'].includes(x.effect));
		if (a) {
			const r = line(a.routes.find((x) => used.has(x))!);
			const closed = a.effect === 'STATION_CLOSURE' || a.effect === 'STOP_CLOSURE';
			const legs = closed ? [] : option.legs.flatMap((l, i) => (a.routes.includes(l.routeId) ? [i] : []));
			const stations = closed ? option.legs.flatMap((l) => [l.from, l.to]).filter((x) => a.stops.includes(x)) : [];
			const tag = a.effect === 'SHUTTLE' ? 'Shuttle buses' : a.effect === 'SUSPENSION' ? 'Suspended' : 'Closed today';
			const text =
				a.effect === 'SHUTTLE'
					? `Shuttle buses are replacing part of the ${r}, and there's no other way round. Wagons would carry it across the gap.`
					: a.effect === 'SUSPENSION'
						? `Part of the ${r} is suspended, and there's no other way round right now.`
						: `A station it would change at on the ${r} is closed, and there's no other way round right now.`;
			return { text, option, blocked: { legs, stations, tag } };
		}
		return { text: 'The lines it needs are in trouble right now, and there is no other way round.', option };
	}
	return { text: 'None of the lines you can book reach it today.' };
}

/** Why a job has no route, in a sentence. */
export const whyNoRoute = (s: GameState, ctx: Ctx, c: Contract, alerts: AlertView[] = []) => noRoute(s, ctx, c, alerts).text;
