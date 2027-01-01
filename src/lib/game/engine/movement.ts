// Cargo on the move: boarding, changing trains, delivering, rerouting and each tick.
import type { Network } from '../../network.svelte';
import { BRANCH_HANDLING_MIN } from '../company.ts';
import { type CargoKind, type Condition, bostonClock, cityPack, clientById, combine, conditions, modesFor, tierIn, unlocked } from '../meta.ts';
import { routeSchedule } from '../../schedule.ts';
import {
	CAPACITY_MUL,
	type Graph,
	type Leg,
	type RouteOption,
	type Service,
	WALK,
	classTariff,
	doorMinutes,
	economySkips,
	hopCut,
	isTimedLeg,
	legTiming,
	serviceHandling,
	shuttleMinutes,
	serviceNow,
	type Weather,
	buildGraph,
	estimateMinutes,
	paidMinutes,
	isBoatRoute,
	isBusRoute,
	makeOption,
	plan,
	rideFor,
	tariffFor
} from '../routing.ts';
import { quantile, tripSamples } from '../delays.ts';
import { activeMinutes, afterNight, dayOf, hash, localAt } from './clock.ts';
import { loadDelivered } from './bookings.ts';
import { hasBranch, jobValue, payAt, payMulFor, priorityBack } from './pay.ts';
import { kmBetween } from './planning.ts';
import { cap, log, name, routeName, vehicleWords } from './text.ts';
import { checkTrack } from './track.ts';
import {
	BASE_HANDLING,
	CARGO,
	CLASS_RATE,
	CLOCK,
	capacity,
	classRates,
	crackChance,
	ECONOMY_CROWD,
	handlingMinutes,
	hoistMinutes,
	LOGBOOK,
	NO_UPGRADES,
	PORTER_SHARE,
	PRIORITY_HOLD,
	PRIORITY_LOAD,
	PROBATION_DAYS,
	walkRadius,
	WINDOW_Q
} from './tuning.ts';
import { recordDelivery } from './standing.ts';
import { atCity, levelsIn } from './levels.ts';
import { arrivedAt, beat, gradeOf, heldBeat, leftBehind, missedBeat, splitBeat } from './story.ts';
import type { AlertView, Contract, Ctx, GameState, Lot, Shipment, VehicleView } from './types.ts';
import { isCommuterId } from '../../netbuild.ts';

/** Minutes to change trains for this shipment: priority loading and your own branch are quickest. */
export function changeMinutes(s: GameState, sh: { service?: Service; city?: string }, station?: string): number {
	let m = serviceHandling(handlingMinutes(levelsIn(s, sh.city ?? s.city).porters), sh.service);
	if (station && hasBranch(s, station)) m = Math.min(m, BRANCH_HANDLING_MIN);
	return m;
}


export const graphCache = new WeakMap<Network, Map<string, Graph>>();
/**
 * The planning graph for this company: buses and boats once it holds their charters (only the boats
 * still sailing today), and cart links once it owns wagons.
 */
export function graphFor(s: GameState, ctx: Ctx): Graph {
	const r = walkRadius(levelsIn(s, ctx.city).wagons);
	const modes = modesFor(ctx.city, tierIn(s, ctx.city));
	const off = modes.includes('ferry') ? [...(ctx.offRoutes ?? [])].sort() : [];
	// Replacement buses, for companies on the street (Street routes) or with wagons to follow them.
	const shuttles = mayShuttle(s, ctx) ? (ctx.shuttles ?? []) : [];
	// The city's starting services are what ctx.graph was built with.
	if (!r && !shuttles.length && modes.length === ctx.city.baseModes.length && modes.every((m) => ctx.city.baseModes.includes(m))) return ctx.graph;
	const key = `${r}|${modes.join()}|${off.join()}|${shuttles.map((x) => `${x.stops.join('>')}:${x.hops.join(',')}:${x.headway}`).join(';')}`;
	let m = graphCache.get(ctx.net);
	if (!m) graphCache.set(ctx.net, (m = new Map()));
	if (!m.has(key)) {
		if (m.size > 24) m.clear();
		m.set(key, buildGraph(ctx.net, { walkRadiusM: r, modes, offRoutes: off, shuttles }));
	}
	return m.get(key)!;
}

/** Can this company send cargo by the replacement buses? With the Street routes charter, or wagons to follow them. */
export function mayShuttle(s: GameState, ctx: Ctx): boolean {
	return levelsIn(s, ctx.city).wagons > 0 || modesFor(ctx.city, tierIn(s, ctx.city)).includes('bus');
}

/** Does this shipment move in the city being played? */
export const inCity = (s: GameState, sh: Shipment, ctx: Ctx) => (sh.city ?? s.city) === ctx.city.id;

/** Can this company book cargo on this mode in the city being played? */
export function modeAllowed(s: GameState, ctx: Ctx, mode: string): boolean {
	return mode === 'walk' || (modesFor(ctx.city, tierIn(s, ctx.city)) as string[]).includes(mode);
}

/** Is it snowing on the network? Snow hits buses hardest. */
export function weatherOf(now: number, alerts: AlertView[]): Weather {
	return { snow: conditions(now, alerts).some((c) => c.id === 'snow') };
}

/** The kind of service a route id belongs to: rapid transit, Commuter Rail, ferry or bus. */
type Family = 'rapid' | 'commuter' | 'ferry' | 'bus' | null;
export function routeFamily(routeId: string): Family {
	let f = families.get(routeId);
	if (f === undefined) {
		// Ids come in saves too: never more than a few hundred kept.
		if (families.size > 1000) families.clear();
		families.set(routeId, (f = familyOf(routeId)));
	}
	return f;
}
const families = new Map<string, Family>();
function familyOf(routeId: string): Family {
	if (isBoatRoute(routeId)) return 'ferry';
	if (isCommuterId(routeId)) return 'commuter';
	if (/^(Red|Orange|Blue|Mattapan|Green)/.test(routeId)) return 'rapid';
	if (isBusRoute(routeId)) return 'bus';
	return null;
}
export const legFamily = (leg: Leg) => (leg.mode === 'subway' || leg.mode === 'light' ? 'rapid' : leg.mode);
/** The routes that may carry a leg: never a bus for a train leg (or the reverse), even in a save made before this rule. */
export function legAccepts(leg: Leg): Leg['accept'] {
	return leg.accept.filter((a) => mayCarry(a.routeId, leg));
}
const mayCarry = (routeId: string, leg: Leg) => {
	const f = routeFamily(routeId);
	return f === null || f === legFamily(leg);
};

/** Does this vehicle run the leg, and if it is on a branch, the right branch? */
export function vehicleServes(v: VehicleView, leg: Leg): Leg['accept'][number] | null {
	// Asked of every vehicle in the city for every waiting lot, each tick: the cheap questions first, and no lists made.
	let first: Leg['accept'][number] | null = null;
	for (const a of leg.accept) {
		if (a.routeId !== v.routeId || a.direction !== v.direction || !mayCarry(a.routeId, leg)) continue;
		if (!v.headsign) return a;
		if (!first && leg.reject?.includes(v.headsign)) return null;
		if (a.headsign === v.headsign) return a;
		first ??= a;
	}
	return first;
}

/** The end of the leg this vehicle's own list of stops leaves out, if it does: an express, or a run that ends short. */
const missedEnd = (v: VehicleView, leg: Leg): string | null => (!v.misses?.length ? null : v.misses.includes(leg.from) ? leg.from : v.misses.includes(leg.to) ? leg.to : null);

/**
 * The pattern on which this vehicle will carry the leg: it runs it (vehicleServes) and, as far as is known of its own
 * stops, calls at both ends of it. For cargo still to board; cargo aboard rides on whatever its train does (reached).
 */
export function carries(v: VehicleView, leg: Leg): Leg['accept'][number] | null {
	const pat = vehicleServes(v, leg);
	return pat && (missedEnd(v, leg) || v.skips?.includes(leg.to)) ? null : pat;
}

/** A train that will carry the leg is on its way to `at` (or heading into it), known from its own stops to call there. */
export function callingAhead(vehicles: VehicleView[], leg: Leg, at: string): boolean {
	return vehicles.some((v) => {
		if (!v.misses || !v.stop || v.skips?.includes(at)) return false;
		const pat = carries(v, leg);
		if (!pat) return false;
		const b = pat.stops.indexOf(v.stop);
		return b >= 0 && b <= pat.stops.indexOf(at);
	});
}

export function legBlocked(leg: Leg, alerts: AlertView[]): AlertView | null {
	if (leg.routeId === WALK) return null;
	for (const a of alerts) {
		// An alert about particular trains blocks nothing: the next one runs.
		if (a.lifecycle === 'UPCOMING' || a.trains) continue;
		if (!a.routes.some((r) => legAccepts(leg).some((x) => x.routeId === r))) continue;
		if (a.effect === 'SUSPENSION' || a.effect === 'SHUTTLE') {
			if (!a.stops.length) return a;
			// Any hop into the stopped stretch; trains from outside still run as far as its ends.
			const o = { avoidStops: new Map([['*', new Set(a.stops)]]), avoidEnds: a.ends?.length ? new Map([['*', new Set(a.ends)]]) : undefined };
			if (leg.stops.some((x, i) => i > 0 && hopCut(o, '*', leg.stops[i - 1], x))) return a;
		} else if (a.effect === 'STATION_CLOSURE' || a.effect === 'STOP_CLOSURE') {
			if (a.stops.includes(leg.from) || a.stops.includes(leg.to)) return a;
		} else if (a.effect === 'CANCELLATION' && leg.mode === 'ferry' && !a.trips?.length && !a.stops.length) {
			// Sailings cancelled for the day (wind, fog): the boat isn't coming.
			return a;
		} else if (a.effect === 'DETOUR' && leg.mode === 'bus') {
			// A detoured bus skips the stops on the detour: no loading or unloading there.
			if (a.stops.includes(leg.from) || a.stops.includes(leg.to)) return a;
		}
	}
	return null;
}

/** Alerts that slow a line without stopping it: counted as trouble on the way, never as a block. */
const SLOWING = new Set(['DELAY', 'DETOUR']);

/**
 * Trouble on a leg: an alert in force that blocks it (legBlocked: a suspension, shuttle buses or a closure on
 * the stretch, a cancelled day of sailings, a detoured bus's stop) or slows its line (a delay or detour on the
 * line, at one of the leg's stops if the alert names stops). One about particular trains is no trouble on the leg
 * but for cargo on one of them, or waiting for it (lateTrain).
 */
export function troubleOn(leg: Leg, alerts: AlertView[]): AlertView | null {
	if (leg.routeId === WALK) return null;
	const blocked = legBlocked(leg, alerts);
	if (blocked) return blocked;
	const lines = new Set(legAccepts(leg).map((x) => x.routeId));
	return alerts.find((a) => a.lifecycle !== 'UPCOMING' && !a.trains && SLOWING.has(a.effect) && a.routes.some((r) => lines.has(r)) && (!a.stops.length || a.stops.some((x) => leg.stops.includes(x)))) ?? null;
}

/**
 * Through trouble: mark each shipment under way in this city whose cargo is waiting for, or riding, a leg with
 * trouble on it (troubleOn), or is heavy freight waiting at a station whose elevator is out. Hand deliveries
 * count by the leg the player is on. Run on every tick and catch-up with the alerts in force, before anything
 * moves, so cargo delivered on the same tick is counted. Once marked, a shipment stays marked.
 */
export function markTrouble(s: GameState, ctx: Ctx, alerts: AlertView[], vehicles: VehicleView[] = []) {
	if (!alerts.length) return;
	for (const sh of s.shipments) {
		if (sh.status !== 'active' || sh.contract.kind === 'mail' || !inCity(s, sh, ctx)) continue;
		if (!sh.trouble && troubled(sh, alerts, vehicles)) sh.trouble = true;
		// Priority's surcharge comes back for trouble that began after it was taken: an alert not in force on its way then.
		if (sh.known && !sh.fresh) {
			const later = alerts.filter((a) => !sh.known!.includes(a.id));
			if (later.length && troubled(sh, later, vehicles)) sh.fresh = true;
		}
	}
}

/** Is any of a shipment's cargo waiting for, or riding, a leg with trouble on it, or heavy freight at a broken elevator? */
function troubled(sh: Shipment, alerts: AlertView[], vehicles: VehicleView[]): boolean {
	const named = alerts.filter((a) => a.trains && a.trips?.length && a.lifecycle !== 'UPCOMING' && (SLOWING.has(a.effect) || a.effect === 'CANCELLATION'));
	for (const lot of sh.lots) {
		if (lot.state === 'delivered') continue;
		const leg = lot.legs[lot.leg];
		const lift = sh.contract.kind === 'heavy' && lot.state !== 'riding' && elevatorOut(lot.at, alerts);
		if (lift || (leg && (troubleOn(leg, alerts) || lateTrain(lot, leg, named, vehicles)))) return true;
	}
	return false;
}

/** Is a lot aboard a train one of these alerts names, or waiting where the next train it can take is one? */
function lateTrain(lot: Lot, leg: Leg, named: AlertView[], vehicles: VehicleView[]): boolean {
	if (!named.length || leg.routeId === WALK) return false;
	const late = (trip: string | null | undefined) => !!trip && named.some((a) => a.trips!.includes(trip));
	if (lot.state === 'riding') return late(lot.boardedTrip);
	let next: { d: number; trip: string | null | undefined } | null = null;
	for (const v of vehicles) {
		const pat = v.stop ? carries(v, leg) : null;
		if (!pat) continue;
		const d = pat.stops.indexOf(lot.at) - pat.stops.indexOf(v.stop!);
		if (pat.stops.includes(v.stop!) && d >= 0 && (!next || d < next.d)) next = { d, trip: v.tripId };
	}
	return late(next?.trip);
}

/**
 * The alerts in force on a way as it is taken (their ids): any that touch one of its legs (troubleOn), and for
 * heavy freight a broken elevator where it loads or changes. What priority's `known` records.
 */
export function alertsOnWay(legs: Leg[], alerts: AlertView[], heavy = false): string[] {
	const ids = new Set<string>();
	for (const a of alerts) {
		if (a.lifecycle === 'UPCOMING') continue;
		const named = a.trains && legs.some((l) => legAccepts(l).some((x) => a.routes.includes(x.routeId)));
		if (named || legs.some((l) => troubleOn(l, [a])) || (heavy && a.effect === 'ELEVATOR_CLOSURE' && legs.some((l) => a.stops.includes(l.from)))) ids.add(a.id);
	}
	return [...ids];
}

export function elevatorOut(station: string, alerts: AlertView[]): boolean {
	return alerts.some((a) => a.effect === 'ELEVATOR_CLOSURE' && a.stops.includes(station));
}

/**
 * Crates that go aboard one train of a leg for this company and service: the porters' load (more on a chartered
 * line), a boat's hold or a bus's corner. Priority loading gets the porters' first call and extra hands: twice
 * the load, and crowds and rush hour don't shrink it. Other cargo gets `crowd` of it: how full the train is
 * (crowdFactor), or the hour's rush (capacityMul) where nothing says. The engine boards by this, and the card's
 * trainloads and gauge count by it, so all three split a load the same way.
 */
export function trainSpace(s: Pick<GameState, 'upgrades' | 'charterLine'>, l: Pick<Leg, 'routeId' | 'mode'>, service?: Service, crowd = 1): number {
	const priority = service === 'priority';
	const cap = Math.max(1, Math.floor((capacity(s.upgrades.porters) + (s.charterLine === l.routeId ? 3 * s.upgrades.charters : 0)) * CAPACITY_MUL[l.mode] * (priority ? PRIORITY_LOAD : 1)));
	return Math.max(1, Math.floor(cap * (priority ? 1 : crowd)));
}

export function crowdPct(v: VehicleView): number | null {
	const pcts = v.carriages.map((c) => c.pct).filter((p): p is number => p !== null);
	if (!pcts.length) return null;
	return pcts.reduce((a, b) => a + b, 0) / pcts.length;
}
export function crowdFactor(v: VehicleView): number {
	const p = crowdPct(v);
	if (p === null) return 1;
	return p > 60 ? 0.5 : p > 35 ? 0.75 : 1;
}

/**
 * Has vehicle `v` reached station `to` on its pattern? 'skipped' when it has gone past without calling there:
 * an express on the same line (the feeds list a trip's next stop, so one that calls at `to` is seen heading
 * for it, or leaving it, on some update). `seen` holds the stops this ride's train was seen at or heading for.
 */
export function reached(v: VehicleView, leg: Leg, to: string, seen?: string[]): boolean | 'skipped' {
	// Heading for the station isn't arriving: wait until it stops there or has gone past.
	if (v.stop === to) return v.status === 'STOPPED_AT';
	if (v.prevStop === to) return true;
	const pat = vehicleServes(v, leg);
	if (!pat || !v.stop) return false;
	const iTo = pat.stops.indexOf(to);
	const iNow = pat.stops.indexOf(v.stop);
	if (!(iTo >= 0 && iNow > iTo)) return false;
	// Gone past. Rides from before trains were watched stop by stop can't tell: count it as reached.
	if (!seen || seen.includes(to)) return true;
	// It was seen heading for stops before `to` and now for one after it, never for `to`: it ran through.
	const before = seen.some((x) => pat.stops.indexOf(x) >= 0 && pat.stops.indexOf(x) < iTo);
	return before ? 'skipped' : true;
}

/**
 * Can cargo ready at a station since `readyAt` board this vehicle? A train standing there, yes. One that
 * has just pulled out (positions come every 15 seconds and a stop can be shorter) only if the cargo was
 * ready before it left: a package can miss its train.
 */
export function boardable(v: VehicleView, leg: Leg, at: string, readyAt?: number, holdMs = 0): boolean {
	const pat = carries(v, leg);
	return !!pat && atPlatform(v, pat, at, readyAt, holdMs);
}
function atPlatform(v: VehicleView, pat: Leg['accept'][number], at: string, readyAt?: number, holdMs = 0): boolean {
	if (v.stop === at && v.status === 'STOPPED_AT') return true;
	if (v.prevStop === at && v.stop !== at) {
		const i = pat.stops.indexOf(at);
		if (i < 0 || pat.stops[i + 1] !== v.stop) return false;
		// Feeds from before departures were noted (and timetable boats) keep the old leniency. A train held for the
		// cargo (`holdMs`: priority on a railroad or boat) waits that much longer for it.
		return v.leftAt === undefined || readyAt === undefined || readyAt - holdMs <= v.leftAt;
	}
	return false;
}

/**
 * Has train `v` run past station `at` without calling? Its last stop was before `at` on the leg's pattern and it
 * is now heading for, or at, one after. Only for subway and light rail: their feed names each next station for
 * the whole run to it, so a call isn't missed between polls, where a bus's close stops or a railroad's expresses
 * would look the same without being a closure.
 */
export function passedBy(v: VehicleView, leg: Leg, at: string): boolean {
	if (leg.mode !== 'subway' && leg.mode !== 'light') return false;
	const pat = vehicleServes(v, leg);
	if (!pat || !v.stop || !v.prevStop) return false;
	const i = pat.stops.indexOf(at);
	const a = pat.stops.indexOf(v.prevStop);
	const b = pat.stops.indexOf(v.stop);
	return i > 0 && a >= 0 && a < i && b > i;
}
/** Trains seen running past a waiting lot's station before it is held there as not served (passedBy). */
export const PASSED_TO_HOLD = 2;
/**
 * Trains in a row whose own stops leave out an end of the leg, with none that calls there on its way, before the
 * station is taken as not served. Measured on two evenings' trips of the whole subway: four held every station no
 * train was calling at and hardly another; two or three also held ones whose next local hadn't left its terminal.
 */
export const MISSED_TO_HOLD = 4;

/** An express at a waiting lot's platform, or running past it: the end of its leg where that train doesn't call. */
function missing(v: VehicleView, leg: Leg, at: string): string | null {
	if (leg.mode !== 'subway' && leg.mode !== 'light') return null;
	const end = missedEnd(v, leg);
	const pat = end && vehicleServes(v, leg);
	return pat && (passedBy(v, leg, at) || atPlatform(v, pat, at)) ? end : null;
}

/** The end of its leg a waiting lot's trains aren't calling at, once enough of them have gone by; null while it is served. */
const unserved = (lot: Lot): string | null =>
	(lot.passed?.length ?? 0) >= PASSED_TO_HOLD ? lot.at : (lot.missed?.trains.length ?? 0) >= MISSED_TO_HOLD ? lot.missed!.at : null;

/**
 * The next trains due at a waiting lot's station on its leg, when each of them is predicted to run through it (or
 * through the station the leg ends at): the
 * agency marks the stop SKIPPED on their trips (`skips`, served with the trains, so the phone and the server read the
 * same). Then a bypass is known before the first train goes by. Only the nearest PASSED_TO_HOLD count, so one train
 * turning short while the one behind it calls holds nothing. Subway and light rail only, as passedBy: a railroad's
 * express skipping a stop says nothing of the next train. Their ids, nearest first, or none.
 */
export function skippingAhead(vehicles: VehicleView[], leg: Leg, at: string): string[] {
	if (leg.mode !== 'subway' && leg.mode !== 'light') return [];
	const due: { id: string; d: number; skips: boolean }[] = [];
	for (const v of vehicles) {
		// An express that never calls here says nothing of the trains that do.
		const pat = missedEnd(v, leg) ? null : vehicleServes(v, leg);
		if (!pat || !v.stop) continue;
		const i = pat.stops.indexOf(at);
		const b = pat.stops.indexOf(v.stop);
		// Still to come: heading for, or standing at, a station before it, or heading for it.
		if (i < 0 || b < 0 || b > i || (b === i && v.status === 'STOPPED_AT')) continue;
		due.push({ id: v.id, d: i - b + (v.status === 'STOPPED_AT' ? 0 : 0.5), skips: !!(v.skips?.includes(at) || v.skips?.includes(leg.to)) });
	}
	const next = due.sort((x, y) => x.d - y.d || (x.id < y.id ? -1 : x.id > y.id ? 1 : 0)).slice(0, PASSED_TO_HOLD);
	return next.length === PASSED_TO_HOLD && next.every((x) => x.skips) ? next.map((x) => x.id) : [];
}

/**
 * Second balance: does economy freight pass this train up as too full? Where its cars say how full, above
 * ECONOMY_CROWD.pct; where they don't, a fixed draw per train and station (the same on the server and in the
 * app) passes up about half the trains at rush and a few off-peak (economySkips). Railroads and boats never: economy
 * has their cut-off instead.
 */
export function passesUp(v: VehicleView, leg: Leg, at: string, now: number): boolean {
	if (!classRates() || isTimedLeg(leg)) return false;
	const pct = crowdPct(v);
	if (pct !== null) return pct > ECONOMY_CROWD.pct;
	return roll(`economy|${v.id}|${v.tripId ?? ''}|${at}`) < economySkips(leg, now);
}

/** A train missing from the feed this long, after it was watched going, has really gone (not a dropped update or two). */
export const GONE_GRACE_MS = 3 * 60_000;
/** Seen within this of going missing, the train was watched leaving the feed; longer, and it went while no one looked. */
export const WATCH_GAP_MS = 3 * 60_000;
/** How often a riding lot notes its train is still in the feed: enough to tell watched from not, without a write every tick. */
const SEEN_REFRESH_MS = 60_000;

/** The stop a train's last known position puts it at: the furthest of the leg's stations it was seen at or heading for. */
export function lastKnownStop(lot: Lot, leg: Leg): string {
	let best = 0;
	for (const x of lot.seen ?? []) {
		const i = leg.stops.indexOf(x);
		if (i > best) best = i;
	}
	return leg.stops[best] ?? lot.at;
}

/** Does every train that can carry this leg end its trip where the leg ends? Then it leaving the feed there is expected. */
const tripsEndAt = (leg: Leg) => {
	const acc = legAccepts(leg);
	return acc.length > 0 && acc.every((a) => a.stops[a.stops.length - 1] === leg.to);
};

/** Is the train the cargo boarded running under another trip's number now? */
const renumbered = (lot: Lot, v: VehicleView) => !!lot.boardedTrip && !!v.tripId && v.tripId !== lot.boardedTrip;

/**
 * Has the train the cargo boarded turned back? Yes once it runs the other way. Another trip's number alone doesn't
 * say so: the agencies renumber trains as they go (one Green Line trip in ten, often at Blandford St, December 2026;
 * New York's buses all the time). Renumbered, it is still the cargo's train while it serves the leg and is no
 * further back than the cargo was last seen.
 */
export function turnedBack(lot: Lot, v: VehicleView): boolean {
	if (lot.boardedDir !== undefined && v.direction !== lot.boardedDir) return true;
	if (!renumbered(lot, v)) return false;
	const pat = vehicleServes(v, lot.legs[lot.leg]);
	if (!pat) return true;
	if (!v.stop) return false;
	const at = pat.stops.indexOf(v.stop);
	return at < 0 || at < Math.max(...(lot.seen ?? [lot.at]).map((x) => pat.stops.indexOf(x)));
}

/** Has a train gone past the end of the cargo's leg on its run (seen from where it is now, not stop by stop)? */
function passedEnd(v: VehicleView, leg: Leg): boolean {
	if (v.prevStop === leg.to) return true;
	const pat = vehicleServes(v, leg);
	if (!pat || !v.stop) return false;
	const iTo = pat.stops.indexOf(leg.to);
	return iTo >= 0 && pat.stops.indexOf(v.stop) > iTo;
}

/** Longer than this without a tick is time away: what nobody watched is caught up (catchUp). */
const AWAY_MS = 4 * 60_000;

/** When a city's cargo was last ticked: the company's last tick, unless that city sat it out. */
export const tickedAt = (s: GameState, cityId: string): number => s.ticks?.[cityId] ?? s.lastTick;

/** This city is ticked up to now. Others with work moving keep the time they had got to. */
function ticked(s: GameState, ctx: Ctx) {
	const busy = new Set(s.shipments.filter((sh) => sh.status === 'active' && !sh.carry).map((sh) => sh.city ?? s.city));
	// Mail routes run in the home city, with or without a run on its way.
	if (s.mail.length) busy.add(s.city);
	busy.delete(ctx.city.id);
	const behind = [...busy].map((id): [string, number] => [id, tickedAt(s, id)]).filter(([, t]) => t < ctx.now);
	if (behind.length) s.ticks = Object.fromEntries(behind);
	else delete s.ticks;
	s.lastTick = ctx.now;
}

/**
 * Does this lot depend on a line with no live data just now? Waiting: every line that could take it is silent.
 * Riding: its train isn't in the feed and a line it may be on is. On a cart, or with the porters, it needs no feed.
 */
function unheard(lot: Lot, silent: Set<string>, has: (id: string) => boolean): boolean {
	if (!silent.size || lot.state === 'delivered' || lot.state === 'handling' || lot.vehicleId === 'cart') return false;
	const leg = lot.legs[lot.leg];
	if (leg.routeId === WALK) return false;
	const ids = legAccepts(leg).map((a) => a.routeId);
	return lot.state === 'riding' ? !has(lot.vehicleId ?? '') && ids.some((r) => silent.has(r)) : ids.length > 0 && ids.every((r) => silent.has(r));
}

export type LostTrain = { kind: 'wait' } | { kind: 'arrived'; at: number } | { kind: 'strand'; at: string; why: string };

/**
 * A riding lot whose train is not in the feed: has it arrived, should it wait a little, or is the cargo put off
 * where the train was last known to be? Only evidence delivers it:
 * - Watched going (seen within WATCH_GAP_MS of going missing): after GONE_GRACE_MS missing, it arrived if it was
 *   last seen at or heading for the leg's end, or at the stop before on a trip that ends there (and the line is
 *   running). If other trains of the line are still in the feed it was taken out of service: the cargo comes
 *   off at its last known stop. If none are, the line's feed may be down: wait.
 * - Gone while no one watched (the app closed, a gap in the feed, a save from before this rule): by the
 *   planner's own ride time it arrived, unless the line is suspended now, when the cargo is put off at its last
 *   known stop rather than handed a delivery nobody saw.
 * Never earlier than it was seen. `last` is when the lot was last moved on live data.
 */
export function lostTrain(s: GameState, ctx: Ctx, lot: Lot, vehicles: VehicleView[], alerts: AlertView[], watching = true, last = tickedAt(s, ctx.city.id)): LostTrain {
	const leg = lot.legs[lot.leg];
	const boarded = lot.boardedAt ?? last;
	// Not yet missed at any tick (catching up): it was there at the last one.
	const seenAt = lot.goneAt === undefined ? Math.max(lot.seenAt ?? boarded, last) : (lot.seenAt ?? boarded);
	const goneAt = lot.goneAt ?? ctx.now;
	const ride = rideFor(leg, boarded);
	const due = boarded + ride * 60_000;
	const where = lastKnownStop(lot, leg);
	const block = legBlocked(leg, alerts);
	const line = routeName(ctx.net, leg.routeId);
	if (watching && goneAt - seenAt <= WATCH_GAP_MS) {
		if (ctx.now - goneAt < GONE_GRACE_MS) return { kind: 'wait' };
		const hops = Math.max(1, leg.stops.length - 1);
		const i = Math.max(0, leg.stops.indexOf(where));
		const atEnd = (lot.seen ?? []).includes(leg.to);
		const lastHop = !block && tripsEndAt(leg) && i >= hops - 1 && ctx.now >= seenAt + (ride / hops) * 60_000;
		if (atEnd || lastHop) return { kind: 'arrived', at: Math.max(seenAt, Math.min(due, goneAt)) };
		// No train of the line in the feed and no word of trouble: the line's feed may be down, not the train.
		const ids = new Set(legAccepts(leg).map((a) => a.routeId));
		if (!block && !vehicles.some((v) => ids.has(v.routeId))) return { kind: 'wait' };
		return { kind: 'strand', at: where, why: `its train on the ${line} left service short of ${name(ctx, leg.to)}` };
	}
	if (block) return { kind: 'strand', at: where, why: `its train on the ${line} wasn’t seen again (${block.short}), so the dispatcher puts it at its last known stop` };
	if (ctx.now >= due) return { kind: 'arrived', at: Math.max(seenAt, due) };
	return { kind: 'wait' };
}

export function finishLeg(s: GameState, ctx: Ctx, sh: Shipment, lot: Lot, when: number, estimated = false) {
	const leg = lot.legs[lot.leg];
	lot.vehicleId = undefined;
	lot.vehicleLabel = undefined;
	lot.rideMinutes = undefined;
	lot.seenAt = undefined;
	lot.goneAt = undefined;
	lot.at = leg.to;
	if (estimated) lot.estimated = true;
	if (lot.leg === lot.legs.length - 1) {
		lot.state = 'delivered';
		lot.deliveredAt = when;
		if (sh.lots.some((l) => l !== lot && l.state !== 'delivered')) beat(sh, when, 'a', leg.to, lot.crates, ...(estimated ? [1] : []));
		return;
	}
	lot.leg++;
	lot.state = 'handling';
	if (lot === sh.lots[0]) beat(sh, when, 'x', lot.at, ...(estimated ? [1] : []));
	let handling = changeMinutes(s, sh, lot.at);
	// Economy waits its turn at the freight door (and must make a railroad's or boat's cut-off).
	handling += doorMinutes(lot.legs[lot.leg], sh.service);
	if (!hasBranch(s, lot.at) && sh.contract.kind === 'heavy' && elevatorOutCache.has(lot.at)) handling += hoistMinutes(levelsIn(s, ctx.city).hoist);
	lot.readyAt = when + handling * 60_000;
	// Fragile goods may crack at a change onto another train or the replacement buses (a cart is gentle). The
	// roll is fixed by the shipment, the load and the change, so the server and the app agree on it.
	const next = lot.legs[lot.leg];
	if (sh.contract.kind === 'fragile' && (next.routeId !== WALK || next.shuttle) && (sh.cracked ?? 0) < sh.contract.crates) {
		if (roll(`${sh.contract.id}|${lot.id}|${lot.leg}|${lot.at}`) < crackChance(levelsIn(s, ctx.city).porters, sh.service)) {
			sh.cracked = (sh.cracked ?? 0) + 1;
			beat(sh, when, 'f', lot.at);
			log(s, ctx, 'cracked', `A crate of ${sh.contract.goods} cracked changing at ${name(ctx, lot.at)}.`, sh.id);
		}
	}
	if (sh.contract.via && leg.to === sh.contract.via) {
		beat(sh, when, 'v', leg.to);
		log(s, ctx, 'first-drop', `First drop made at ${name(ctx, leg.to)}.`, sh.id);
	}
}
export let elevatorOutCache = new Set<string>();
/** A fixed draw in [0, 1) from a string: the same on the server and in the app. */
const roll = (key: string) => (hash(key) % 100_000) / 100_000;

/**
 * Cargo put off a train before its stop (it turned back short, or ran through): unloaded where the train is,
 * and planned on from there to the end of that leg, then the rest as before. It waits on the platform for its
 * porters like any change.
 */
function offShort(s: GameState, ctx: Ctx, sh: Shipment, lot: Lot, at: string, why: string, how: 't' | 'r' | 'g') {
	const leg = lot.legs[lot.leg];
	lot.vehicleId = undefined;
	lot.vehicleLabel = undefined;
	lot.seen = undefined;
	lot.boardedDir = undefined;
	lot.boardedTrip = undefined;
	lot.seenAt = undefined;
	lot.goneAt = undefined;
	if (at === leg.to) return finishLeg(s, ctx, sh, lot, ctx.now);
	beat(sh, ctx.now, 'o', at, how, leg.to);
	const onward = plan(ctx.net, graphFor(s, ctx), at, leg.to, { handlingMinutes: handlingMinutes(levelsIn(s, ctx.city).porters), at: ctx.now }) ?? [];
	lot.legs = [...lot.legs.slice(0, lot.leg), ...onward, ...lot.legs.slice(lot.leg + 1)];
	lot.at = at;
	lot.state = 'handling';
	lot.readyAt = ctx.now + changeMinutes(s, sh, at) * 60_000;
	if (!onward.length) sh.stranded = `No way on from ${name(ctx, at)}`;
	log(s, ctx, 'held', `${cap(sh.contract.goods)}: ${why}. ${lot.crates} crates off at ${name(ctx, at)}, going on by the next train.`, sh.id);
}

/** An alert's words, short enough for the trip's story. */
const clip = (t: string) => (t.length > 60 ? `${t.slice(0, 59)}…` : t);

/**
 * The trip's story: a train of the lot's next line that pulled out of its station after the cargo got there but
 * before it was ready to board (with priority's hold on a railroad or boat). Only where the feed says when it
 * left: a missed connection is noted once a visit, for the first part of a load.
 */
function noteMissed(sh: Shipment, lot: Lot, vehicles: VehicleView[], now: number, holdMs: number) {
	const leg = lot.legs[lot.leg];
	// The first part of a load only: its arrivals are the ones the story notes.
	if (!leg || leg.routeId === WALK || lot !== sh.lots[0]) return;
	const since = arrivedAt(sh, lot.at);
	for (const x of vehicles) {
		if (x.leftAt === undefined || x.prevStop !== lot.at || x.stop === lot.at || x.leftAt < since || x.leftAt >= lot.readyAt - holdMs) continue;
		const pat = carries(x, leg);
		const i = pat ? pat.stops.indexOf(lot.at) : -1;
		if (i < 0 || pat!.stops[i + 1] !== x.stop) continue;
		missedBeat(sh, now, lot.at, x.label, (lot.readyAt - holdMs - x.leftAt) / 60_000);
		return;
	}
}

export function payout(s: GameState, ctx: Ctx, sh: Shipment, when: number) {
	return payAt(s, sh, activeMinutes(sh, when), ctx.stamps);
}


export function maybeComplete(s: GameState, ctx: Ctx, sh: Shipment) {
	if (sh.status !== 'active' || !sh.lots.every((l) => l.state === 'delivered')) return;
	const when = Math.max(...sh.lots.map((l) => l.deliveredAt ?? ctx.now));
	const { pay, minutes, routes, onTime } = payout(s, ctx, sh, when);
	sh.status = 'delivered';
	sh.payout = pay;
	sh.deliveredAt = when;
	sh.onTime = onTime;
	beat(sh, when, 'd', sh.contract.to, gradeOf(minutes, sh.window), ...(sh.lots.some((l) => l.estimated) ? [1] : []));
	s.cash += pay;
	// Priority loading's guarantee: late, and its surcharge comes back (under the second balance, only for fresh trouble).
	const refund = priorityBack(sh, onTime);
	s.cash += refund;
	for (const r of routes) {
		if (r === WALK) continue;
		s.rep[r] = Math.max(0, (s.rep[r] ?? 0) + (onTime ? 1 : minutes > 2 * sh.window ? -1 : 0));
	}
	const c = sh.contract.client;
	if (c) {
		const rec = (s.clients[c] ??= { trust: 0, delivered: 0 });
		rec.delivered++;
		rec.trust = Math.max(0, Math.min(10, rec.trust + (onTime ? 1 : minutes > 2 * sh.window ? -2 : -1)));
	}
	s.ledger.push({
		contractId: sh.contract.id,
		...(sh.city ? { city: sh.city } : {}),
		day: sh.contract.day,
		kind: sh.contract.kind,
		payout: pay,
		tariff: sh.tariff - refund,
		minutes: Math.round(minutes),
		onTime,
		routes,
		to: sh.contract.to,
		transfers: Math.max(...sh.lots.map((l) => l.legs.length - 1)),
		client: c,
		rescue: sh.contract.rescue,
		from: sh.contract.from,
		crates: sh.contract.crates,
		event: sh.contract.event?.type,
		branch: sh.contract.branch ? true : undefined
	});
	if (sh.contract.booking) loadDelivered(s, sh, onTime);
	// Good days, probation and the Commission's logbook (standing.ts).
	const { met, licensed } = recordDelivery(s, sh);
	const served = new Set(s.served);
	for (const x of [sh.contract.from, sh.contract.to, sh.contract.via]) if (x && !served.has(x)) s.served.push(x);
	const est = sh.lots.some((l) => l.estimated) ? ' (dispatcher’s estimate)' : '';
	const who = c ? ` for ${clientById(cityPack(sh.city ?? s.city), c)?.name}` : '';
	log(
		s,
		ctx,
		onTime ? 'delivered' : 'delivered-late',
		`${cap(sh.contract.goods)} delivered to ${name(ctx, sh.contract.to)}${who} in ${Math.round(minutes)} min${est}. Paid $${pay}${onTime ? ', on time' : ', late'}${refund ? `, and the $${refund} priority surcharge back` : ''}.`,
		sh.id
	);
	for (const k of licensed) log(s, ctx, 'licensed', `Full licence for ${CARGO[k].label.toLowerCase()}: on time on ${PROBATION_DAYS} different days. Take as many at once as the depot holds.`);
	for (const id of met) log(s, ctx, 'logbook', `Entered in the Commission’s logbook: ${LOGBOOK[id].name}.`);
}

/**
 * How cargo starts: waiting for its train, or first handled at the door. Economy cargo waits its turn at the
 * freight door; heavy freight loaded by the hoist where the elevator is out takes the hoist's minutes.
 */
function firstHandling(s: GameState, c: Contract, option: RouteOption, now: number, alerts: AlertView[], city: string): { state: 'waiting' | 'handling'; readyAt: number } {
	let minutes = doorMinutes(option.legs[0], option.service);
	const { hoist } = levelsIn(s, city);
	if (c.kind === 'heavy' && hoist > 0 && !hasBranch(s, c.from) && elevatorOut(c.from, alerts)) minutes += hoistMinutes(hoist);
	return minutes > 0 ? { state: 'handling', readyAt: now + minutes * 60_000 } : { state: 'waiting', readyAt: now };
}

/**
 * Windows are built on 3-minute changes. A company whose porters change quicker keeps half the time they
 * save as spare and gives the other half back: upgrades still buy time, without making every job easy. A
 * new company's porters are slower: the window gives it all of that time back (a negative share), so a
 * young company isn't late by design.
 */
export function porterShare(s: GameState, option: Pick<RouteOption, 'legs'>, city: string): number {
	// Under the second balance the deadline is the client's, set when posted: quicker porters are the company's own edge.
	if (classRates()) return 0;
	const quicker = BASE_HANDLING - handlingMinutes(levelsIn(s, city).porters);
	const changes = Math.max(0, option.legs.filter((l) => l.routeId !== WALK).length - 1);
	return changes * (quicker > 0 ? quicker * PORTER_SHARE.share : quicker);
}

/**
 * The full-pay window a job gets if taken now on this way, before any allowance for trouble or the hour:
 * the posted window, longer in snow, for cold storage on perishables and for a trusting client, less the
 * porters' share. The job card shows this same number.
 */
export function windowFor(s: GameState, c: Contract, option: Pick<RouteOption, 'legs'>, conds: Condition[], city: string): number {
	const m = combine(conds);
	const { cold } = levelsIn(s, city);
	if (classRates()) {
		// The posted deadline, the same for everyone; cold storage and a trusting client widen only its spare over
		// the reference company's middle time (WINDOW_Q). Snow lengthens the whole.
		const ref = Math.min(c.refMin ?? c.bestMin, c.windowMin);
		let spare = c.windowMin - ref;
		if (c.kind === 'perishables' || c.kind === 'vip') spare *= 1 + WINDOW_Q.coldSpare * cold;
		if (c.client && (s.clients[c.client]?.trust ?? 0) >= 6) spare *= WINDOW_Q.trustSpare;
		return (ref + spare) * m.windowMul;
	}
	let window = c.windowMin * m.windowMul;
	if (c.kind === 'perishables' || c.kind === 'vip') window *= 1 + 0.2 * cold;
	if (c.client && (s.clients[c.client]?.trust ?? 0) >= 6) window *= 1.1;
	return window - porterShare(s, option, city);
}

/**
 * Second balance: a job's deadline as posted, the same for every company: the quantile (WINDOW_Q) of its
 * door-to-door minutes for the reference company (porters at level 2, standard service), by the timetable and
 * the lines' published records only (never the measured histograms the app may have loaded), with the cargo
 * turning up at any moment over `spreadMin` minutes from `at` and a load that may need more than one train.
 * Also the reference's middle time, which cold storage and trust widen the spare over. Seeded by the job.
 */
export function postedWindow(
	legs: Leg[],
	c: Pick<Contract, 'id' | 'kind' | 'crates' | 'open' | 'consignment'>,
	at: number,
	spreadMin: number,
	zone?: string
): { windowMin: number; refMin: number } {
	const tight = !!c.open || WINDOW_Q.tightKinds.includes(c.kind);
	const q = tight ? WINDOW_Q.tight : c.consignment ? WINDOW_Q.big : WINDOW_Q.generousKinds.includes(c.kind) ? WINDOW_Q.generous : WINDOW_Q.normal;
	const porters = c.consignment || c.kind === 'bulk' ? WINDOW_Q.loadPorters : WINDOW_Q.earlyKinds.includes(c.kind) ? WINDOW_Q.earlyPorters : WINDOW_Q.porters;
	const ref = { upgrades: { ...NO_UPGRADES, porters }, charterLine: null };
	const crowd = combine(conditions(at, [], zone)).capacityMul;
	const xs = tripSamples(
		{ legs },
		{ at, handling: handlingMinutes(porters), service: 'standard', crates: c.crates, space: (l) => trainSpace(ref, l, 'standard', crowd), measured: false, spread: spreadMin, samples: 240 },
		hash(`deadline|${c.id}`)
	);
	// The published records run tighter than the lines really do (the measured histograms spread wider), so the
	// spare over the middle time is stretched to land near the quantile on the trains as they run.
	const mid = quantile(xs, 0.5);
	return { windowMin: Math.round(mid + (quantile(xs, q) - mid) * WINDOW_Q.stretch), refMin: Math.round(mid) };
}

/** Kinds whose deadlines are tight or generous under the second balance, by name. */
export const deadlineKind = (k: CargoKind) => (WINDOW_Q.tightKinds.includes(k) ? 'tight' : WINDOW_Q.generousKinds.includes(k) ? 'generous' : 'normal');

// The company's own quickest time for a run, per graph (what the company can ride): planned once each.
const bestCache = new WeakMap<Graph, Map<string, number | null>>();

/**
 * A job as this company sees it. The board's time for a job is the quickest by the trains everyone has; a
 * company with buses, carts or boats may have a much quicker way, and then the job's time is that, with the
 * window shrunk by the time saved and the pay going by it too. Never more than the board's own figures.
 */
export function forCompany(s: GameState, ctx: Ctx, c: Contract): Contract {
	if (c.kind === 'mail' || c.carry) return c;
	if (c.clock) return againstClock(s, ctx, c);
	return quickerWay(s, ctx, c);
}

function quickerWay(s: GameState, ctx: Ctx, c: Contract): Contract {
	const g = graphFor(s, ctx);
	let m = bestCache.get(g);
	if (!m) bestCache.set(g, (m = new Map()));
	const k = `${c.from}|${c.via ?? ''}|${c.to}`;
	let best = m.get(k);
	if (best === undefined) {
		const legs = c.via
			? (() => {
					const a = plan(ctx.net, g, c.from, c.via!, {});
					const b = plan(ctx.net, g, c.via!, c.to, {});
					return a && b ? [...a, ...b] : null;
				})()
			: plan(ctx.net, g, c.from, c.to, {});
		best = legs ? paidMinutes(legs, BASE_HANDLING) : null;
		if (m.size > 2000) m.clear();
		m.set(k, best);
	}
	if (best === null || best >= c.bestMin - 1) return c;
	const saved = c.bestMin - best;
	// Under the second balance the deadline stays as posted: a quicker way is the company's own edge.
	return { ...c, bestMin: best, windowMin: classRates() ? c.windowMin : Math.max(best + 3, Math.round(c.windowMin - saved * CARGO[c.kind].window)) };
}

const clockCache = new WeakMap<Graph, Map<string, number | null>>();
/**
 * A job against the clock as this company sees it: the deadline is a quantile (CLOCK) of its own trips, on its own
 * quickest way with its own porters, for cargo turning up at any moment from 7 am to 9 pm. It goes by the timetable
 * and the published records alone and is seeded by the job, so the app and the server work out the same one. The
 * deadline holds all day: what changes is how good a moment it is to take it. Nothing widens it (no spare: refMin).
 */
function againstClock(s: GameState, ctx: Ctx, job: Contract): Contract {
	const c = quickerWay(s, ctx, job);
	const g = graphFor(s, ctx);
	const mine = atCity(s, ctx.city);
	let m = clockCache.get(g);
	if (!m) clockCache.set(g, (m = new Map()));
	const k = `${c.id}|${mine.upgrades.porters}|${mine.charterLine ?? ''}|${mine.upgrades.charters}`;
	let window = m.get(k);
	if (window === undefined) {
		const legs = plan(ctx.net, g, c.from, c.to, {});
		const at = localAt(c.day, 7, ctx.city.timezone);
		const crowd = combine(conditions(at, [], ctx.city.timezone)).capacityMul;
		window = legs
			? Math.round(
					quantile(
						tripSamples(
							{ legs },
							{ at, handling: handlingMinutes(mine.upgrades.porters), service: 'standard', crates: c.crates, space: (l) => trainSpace(mine, l, 'standard', crowd), measured: false, spread: 14 * 60, samples: 240 },
							hash(`clock|${c.id}`)
						),
						CLOCK.quantile
					)
				)
			: null;
		if (m.size > 200) m.clear();
		m.set(k, window);
	}
	// A way shut for the day would set a deadline days off: the posted one stands.
	if (window === null || window > 3 * c.windowMin) return { ...c, refMin: c.windowMin };
	return { ...c, windowMin: window, refMin: window };
}

export function startShipment(s: GameState, ctx: Ctx, job: Contract, option: RouteOption, tariff: number, conds: Condition[], alerts: AlertView[] = []) {
	const c = forCompany(s, ctx, job);
	const window = windowFor(s, c, option, conds, ctx.city.id);
	const id = `S${++s.seq}`;
	s.shipments.unshift({
		id,
		// Home-city work carries no city, so saves stay as they were; an office's work names its city.
		...(ctx.city.id !== s.city ? { city: ctx.city.id } : {}),
		contract: c,
		acceptedAt: ctx.now,
		tariff,
		...(option.service === 'priority' && option.surcharge ? { guarantee: Math.min(tariff, option.surcharge) } : {}),
		// Second balance: the alerts already on its way, so only trouble that begins later brings priority's surcharge back.
		...(option.service === 'priority' && option.surcharge && classRates() ? { known: alertsOnWay(option.legs, alerts, c.kind === 'heavy') } : {}),
		window: Math.round(window),
		payMul: payMulFor(c, conds),
		service: option.service ?? 'standard',
		status: 'active',
		// Economy cargo waits its turn at the freight door before it first boards.
		lots: [
			{ id: `${id}.1`, crates: c.crates, legs: option.legs, leg: 0, at: c.from, ...firstHandling(s, c, option, ctx.now, alerts, ctx.city.id) }
		]
	});
	if (s.shipments.length > 60) {
		// Keep every active shipment and the 40 most recent finished ones.
		const act = s.shipments.filter((x) => x.status === 'active');
		const done = s.shipments.filter((x) => x.status !== 'active').slice(0, 40);
		s.shipments = [...act, ...done].sort((a, b) => b.acceptedAt - a.acceptedAt);
	}
	return id;
}

/** How far porters will cart crates to another station when nothing leaves the one they're at. */
const CART_AROUND_KM = 0.9;

function cartAround(
	s: GameState,
	ctx: Ctx,
	at: string,
	target: string,
	avoidRoutes: Set<string>,
	noHandling: Set<string>,
	onward: (legs: Leg[] | null) => Leg[] | null
): Leg[] | null {
	const here = ctx.net.stations[at];
	if (!here) return null;
	const near = Object.values(ctx.net.stations)
		.filter((x) => x.id !== at && !noHandling.has(x.id))
		.map((x) => ({ x, km: kmBetween(ctx.net, at, x.id) }))
		.filter((n) => n.km <= CART_AROUND_KM)
		.sort((a, b) => a.km - b.km)
		.slice(0, 6);
	let best: { legs: Leg[]; minutes: number } | null = null;
	for (const { x, km } of near) {
		const rest = onward(
			x.id === target ? [] : plan(ctx.net, graphFor(s, ctx), x.id, target, { avoidRoutes, noHandling, handlingMinutes: handlingMinutes(levelsIn(s, ctx.city).porters) })
		);
		if (!rest) continue;
		const cart: Leg = { routeId: WALK, mode: 'walk', from: at, to: x.id, stops: [at, x.id], minutes: Math.max(3, Math.round(3 + km * 15)), accept: [], reject: [] };
		const legs = [cart, ...rest];
		const minutes = legs.reduce((a, l) => a + l.minutes, 0);
		if (!best || minutes < best.minutes) best = { legs, minutes };
	}
	return best?.legs ?? null;
}

/**
 * Another way for the cargo still waiting to leave. Cargo held up (`quicker` false: a line down, a station
 * closed) takes whatever way gets it moving, by porter's cart from a station nearby if need be. Cargo that's
 * only running late (`quicker` true) takes a new way only if it gets there at least two minutes sooner than
 * the way it's on, and never by cart from another station: a detour is no help to cargo that can still go.
 */
export function reroute(s: GameState, ctx: Ctx, sh: Shipment, avoidRoutes: Set<string>, noHandling: Set<string>, auto = false, quicker = false): boolean {
	let extra = 0;
	let changed = 0;
	let from: string | undefined;
	const here = atCity(s, ctx.city);
	const handling = handlingMinutes(here.upgrades.porters);
	for (const lot of sh.lots) {
		if (lot.state !== 'waiting' && lot.state !== 'handling') continue;
		const target = sh.contract.via && !lot.legs.slice(0, lot.leg).some((l) => l.to === sh.contract.via) && lot.at !== sh.contract.via ? sh.contract.via : sh.contract.to;
		const nh = new Set(noHandling);
		nh.delete(lot.at);
		const g = graphFor(s, ctx);
		const opts = { avoidRoutes, noHandling: nh, handlingMinutes: handling };
		const onward = (legs: Leg[] | null) => {
			if (!legs || target === sh.contract.to) return legs;
			const rest = plan(ctx.net, g, target, sh.contract.to, opts);
			return rest ? [...legs, ...rest] : null;
		};
		let legs: Leg[] | null;
		if (quicker) {
			const from = lot.state === 'handling' ? Math.max(ctx.now, lot.readyAt) : ctx.now;
			const minutes = (x: Leg[]) => estimateMinutes(x, handling, from);
			const now = minutes(lot.legs.slice(lot.leg));
			// Off the lines it's on, or on any line: whichever is quickest, if it beats the way it's on.
			const ways = [plan(ctx.net, g, lot.at, target, opts), plan(ctx.net, g, lot.at, target, { ...opts, avoidRoutes: new Set() })]
				.map(onward)
				.filter((x): x is Leg[] => !!x && minutes(x) <= now - 2)
				.sort((a, b) => minutes(a) - minutes(b));
			legs = ways[0] ?? null;
		} else {
			legs = onward(plan(ctx.net, g, lot.at, target, opts));
			// Nothing from here (a closed station, or the only line through it down): porters cart the crates to a
			// station nearby and it goes on from there. First keeping off the troubled lines, then, if that finds
			// nothing, on any line but from another station, which is what a closed station needs.
			if (!legs) legs = cartAround(s, ctx, lot.at, target, avoidRoutes, nh, onward);
			if (!legs) legs = cartAround(s, ctx, lot.at, target, new Set(), new Set([...nh, lot.at]), onward);
		}
		if (!legs) continue;
		const charter = { charterLine: here.charterLine, charterLevel: here.upgrades.charters };
		// Half the new legs' tariff: under the second balance, half their class rate for the job.
		extra += classRates()
			? Math.round(CLASS_RATE.reroute * classTariff(ctx.net, legs, { ...charter, value: jobValue(sh.contract), km: sh.contract.km, at: ctx.now }))
			: Math.round(tariffFor(ctx.net, legs, charter) * 0.5);
		lot.legs = legs;
		lot.leg = 0;
		lot.passed = lot.missed = undefined;
		// With no live data to have watched it by, its new way is caught up from now, not from before it was given it.
		if (lot.silent !== undefined || ctx.now - tickedAt(s, ctx.city.id) > AWAY_MS) lot.silent = ctx.now;
		from ??= lot.at;
		changed++;
	}
	if (!changed) return false;
	s.cash -= extra;
	sh.tariff += extra;
	sh.stranded = undefined;
	beat(sh, ctx.now, 'r', from!, auto ? 1 : 0, extra);
	log(s, ctx, 'rerouted', `${auto ? 'Dispatcher rerouted' : 'Rerouted'} ${sh.contract.goods}. Extra tariff $${extra}.`, sh.id);
	return true;
}

export function tick(s: GameState, vehicles: VehicleView[], alerts: AlertView[], ctx: Ctx, silent: string[] = []) {
	// Before catching up, so changes made while away use this city's elevators, not the last city ticked.
	elevatorOutCache = new Set(alerts.filter((a) => a.effect === 'ELEVATOR_CLOSURE').flatMap((a) => a.stops));
	markTrouble(s, ctx, alerts, vehicles);
	if (ctx.now - tickedAt(s, ctx.city.id) > AWAY_MS) catchUp(s, ctx, { vehicles, alerts, silent });
	spawnMail(s, ctx, alerts);
	const quiet = new Set(silent);
	const byId = new Map(vehicles.map((v) => [v.id, v]));
	const has = (id: string) => byId.has(id);
	const byIdRecord = Object.fromEntries(byId);
	// Crates already aboard each train, from earlier ticks too: the porters' space is per train, not per stop.
	const loaded = new Map<string, number>();
	for (const sh of s.shipments) {
		if (sh.status !== 'active' || sh.carry || !inCity(s, sh, ctx)) continue;
		for (const lot of sh.lots)
			if (lot.state === 'riding' && lot.vehicleId && lot.vehicleId !== 'cart') loaded.set(lot.vehicleId, (loaded.get(lot.vehicleId) ?? 0) + lot.crates);
	}
	const unload = (id: string, crates: number) => loaded.set(id, Math.max(0, (loaded.get(id) ?? 0) - crates));
	const conds = combine(conditions(ctx.now, alerts, ctx.city.timezone));
	const rulesOn = unlocked(ctx.city, tierIn(s, ctx.city), 'rules');
	const shuttles = mayShuttle(s, ctx);
	const here = atCity(s, ctx.city);

	for (const sh of s.shipments) {
		// Each city's trains move only that city's cargo.
		// A messenger job moves with the player, not the trains (messenger.ts).
		if (sh.status !== 'active' || sh.carry || !inCity(s, sh, ctx)) continue;
		let strandedBy: string | undefined;
		// The trip's story: how it is held, for a beat once the hold is new.
		let held: ['h' | 'p' | 'e', string, ...(string | number)[]] | undefined;
		const heavy = sh.contract.kind === 'heavy';
		for (const lot of [...sh.lots]) {
			// Its line is heard from again: what happened to it meanwhile, as after time away.
			if (lot.silent !== undefined && !unheard(lot, quiet, has)) {
				const from = lot.silent;
				delete lot.silent;
				if (!sh.stranded && ctx.now - from > AWAY_MS) advance(s, ctx, sh, lot, from, { byId, vehicles, alerts, silent: quiet });
			}
			if (lot.state === 'handling' && ctx.now >= lot.readyAt) lot.state = 'waiting';
			if (lot.state === 'waiting') {
				const leg = lot.legs[lot.leg];
				if (leg.routeId === WALK) {
					lot.state = 'riding';
					lot.vehicleId = 'cart';
					lot.vehicleLabel = leg.shuttle ? 'shuttle bus' : 'cart';
					lot.boardedAt = ctx.now;
					lot.rideMinutes = leg.minutes;
					beat(sh, ctx.now, 'c', lot.at, leg.to, leg.shuttle ? 's' : 'c', lot.crates);
					log(
						s,
						ctx,
						'carted',
						leg.shuttle
							? `${lot.crates} crates ride the replacement buses from ${name(ctx, lot.at)} to ${name(ctx, leg.to)}.`
							: `Porters wheel ${lot.crates} crates from ${name(ctx, lot.at)} to ${name(ctx, leg.to)}.`,
						sh.id
					);
					continue;
				}
				const block = legBlocked(leg, alerts);
				// Where the replacement buses call at both ends, they carry it, at their own timetabled pace.
				const byBus = shuttles ? shuttleMinutes(block?.shuttle, leg.from, leg.to) : null;
				if (block) {
					if (shuttles && (byBus !== null || block.effect === 'SHUTTLE')) {
						// Wagons take the street; with the Street routes charter the shuttle buses carry it.
						const bus = here.upgrades.wagons === 0 || byBus !== null;
						lot.state = 'riding';
						lot.vehicleId = 'cart';
						lot.vehicleLabel = bus ? 'shuttle bus' : 'wagon';
						lot.boardedAt = ctx.now;
						lot.rideMinutes = byBus ?? Math.round(leg.minutes * (bus ? 1.8 : 1.6) + (bus ? 8 : 5));
						beat(sh, ctx.now, 'c', lot.at, leg.to, bus ? 's' : 'w', lot.crates);
						log(
							s,
							ctx,
							'carted',
							bus
								? `${lot.crates} crates ride the shuttle buses past the closed track toward ${name(ctx, leg.to)}.`
								: `A wagon takes ${lot.crates} crates past the shuttle gap toward ${name(ctx, leg.to)}.`,
							sh.id
						);
						continue;
					}
					if (rulesOn && s.rules.reroute && reroute(s, ctx, sh, new Set(block.routes), new Set(), true)) continue;
					strandedBy = `${routeName(ctx.net, leg.routeId)}: ${block.short}`;
					held = ['h', lot.at, leg.routeId, clip(block.short)];
					continue;
				}
				// No live data for its line: it waits, and is caught up when there is.
				if (unheard(lot, quiet, has)) {
					lot.silent ??= ctx.now;
					continue;
				}
				// Trains running past without calling (a platform closed with no alert to say so): note each one; a train
				// that calls clears them. Enough of them and the station is held as closed that way.
				// The next trains on their way, predicted to run through it, count as well (skippingAhead).
				// Expresses run past by design: while a train that calls is on its way, they count for nothing (callingAhead).
				const ahead = skippingAhead(vehicles, leg, lot.at);
				const calls = callingAhead(vehicles, leg, lot.at);
				const boards = vehicles.some((x) => boardable(x, leg, lot.at));
				if (boards || calls) lot.missed = undefined;
				if (boards || (calls && !ahead.length)) lot.passed = undefined;
				else
					for (const x of vehicles) {
						const end = missing(x, leg, lot.at);
						if (end && !calls && !lot.missed?.trains.includes(x.id)) lot.missed = { at: end, trains: [...(lot.missed?.trains ?? []), x.id].slice(-MISSED_TO_HOLD) };
						if (!end && (passedBy(x, leg, lot.at) || ahead.includes(x.id)) && !lot.passed?.includes(x.id)) lot.passed = [...(lot.passed ?? []), x.id].slice(-PASSED_TO_HOLD);
					}
				const shut = unserved(lot);
				if (shut) {
					if (rulesOn && s.rules.reroute && reroute(s, ctx, sh, new Set(legAccepts(leg).map((x) => x.routeId)), new Set(), true)) continue;
					strandedBy = `${routeName(ctx.net, leg.routeId)}: trains are running past ${name(ctx, shut)} without stopping`;
					held = ['p', lot.at, leg.routeId, ...(shut === lot.at ? [] : [name(ctx, shut)])];
					continue;
				}
				if (heavy && !here.upgrades.hoist) {
					if (elevatorOut(lot.at, alerts) && !hasBranch(s, lot.at)) {
						strandedBy = `Elevator out at ${name(ctx, lot.at)}; heavy freight can’t be loaded there`;
						held = ['e', lot.at];
						continue;
					}
					// Rule: before leaving, steer clear of changes at stations whose elevator has since failed.
					if (rulesOn && s.rules.liftOut) {
						const changes = lot.legs.slice(lot.leg, -1).map((l) => l.to);
						const bad = changes.filter((x) => elevatorOut(x, alerts));
						if (bad.length && reroute(s, ctx, sh, new Set(), new Set(bad), true)) continue;
					}
				}
				const priority = sh.service === 'priority';
				// How full this train is, from its own cars where they report (or, in New York, the MTA's measured
				// ridership for the hour); only a train that says nothing gets the rush-hour rule of thumb.
				const space = (x: VehicleView) => trainSpace(here, leg, sh.service, crowdPct(x) !== null ? crowdFactor(x) : conds.capacityMul);
				// Second balance: a railroad or boat waits a few minutes for priority freight.
				const hold = priority && classRates() && isTimedLeg(leg) ? PRIORITY_HOLD * 60_000 : 0;
				const v = vehicles.find((x) => {
					if (!boardable(x, leg, lot.at, lot.readyAt, hold)) return false;
					if (!priority && rulesOn && s.rules.crowdLimit !== null) {
						const p = crowdPct(x);
						if (p !== null && p > s.rules.crowdLimit) return false;
					}
					if (sh.service === 'economy' && passesUp(x, leg, lot.at, ctx.now)) return false;
					return (loaded.get(x.id) ?? 0) < space(x);
				});
				if (!v) {
					// The trip's story: a train that called and left without it, or one that pulled out before it was ready.
					const came = vehicles.find((x) => boardable(x, leg, lot.at, lot.readyAt, hold));
					if (came) {
						const ruled = !priority && rulesOn && s.rules.crowdLimit !== null && (crowdPct(came) ?? -1) > s.rules.crowdLimit;
						leftBehind(sh, ctx.now, lot.at, sh.service === 'economy' && passesUp(came, leg, lot.at, ctx.now) ? 'e' : ruled ? 'r' : 'f', came.label);
					} else noteMissed(sh, lot, vehicles, ctx.now, hold);
					continue;
				}
				const room = space(v) - (loaded.get(v.id) ?? 0);
				if (lot.crates > room) {
					const rest: Lot = { ...structuredClone(lot), id: `${lot.id}.${sh.lots.length + 1}`, crates: lot.crates - room };
					lot.crates = room;
					sh.lots.push(rest);
					splitBeat(sh, ctx.now, lot.at, rest.crates);
				}
				loaded.set(v.id, (loaded.get(v.id) ?? 0) + lot.crates);
				lot.state = 'riding';
				lot.vehicleId = v.id;
				lot.vehicleLabel = v.label;
				lot.boardedAt = ctx.now;
				lot.boardedDir = v.direction;
				if (v.tripId) lot.boardedTrip = v.tripId;
				lot.seen = [lot.at];
				lot.passed = lot.missed = undefined;
				const pct = crowdPct(v);
				beat(sh, ctx.now, 'b', lot.at, v.routeId, v.label, lot.crates, ...(pct !== null ? [Math.round(pct)] : []));
				log(s, ctx, 'loaded', `${lot.crates} crates loaded on ${vehicleWords(ctx.net, v)} at ${name(ctx, lot.at)}.`, sh.id);
			} else if (lot.state === 'handling') {
				// Still with the porters: a train of its next line pulling out now is a connection missed.
				noteMissed(sh, lot, vehicles, ctx.now, sh.service === 'priority' && classRates() && isTimedLeg(lot.legs[lot.leg]) ? PRIORITY_HOLD * 60_000 : 0);
			} else if (lot.state === 'riding') {
				const leg = lot.legs[lot.leg];
				if (lot.vehicleId === 'cart') {
					if (ctx.now >= (lot.boardedAt ?? 0) + (lot.rideMinutes ?? leg.minutes) * 60_000) finishLeg(s, ctx, sh, lot, ctx.now);
					continue;
				}
				if (unheard(lot, quiet, has)) {
					lot.silent ??= ctx.now;
					continue;
				}
				const v = lot.vehicleId ? byId.get(lot.vehicleId) : undefined;
				const was = lot.vehicleId!;
				// The train turned back short of the stop (it now runs the other way, or another trip): off it goes.
				const turned = !!v && turnedBack(lot, v);
				if (v) {
					// Still in the feed: noted now and then (not every tick, which would rewrite the save each time).
					if (lot.goneAt !== undefined || ctx.now - (lot.seenAt ?? lot.boardedAt ?? 0) >= SEEN_REFRESH_MS) lot.seenAt = ctx.now;
					lot.goneAt = undefined;
				}
				if (v && !turned) {
					if (lot.seen) for (const x of [v.stop, v.prevStop]) if (x && !lot.seen.includes(x)) lot.seen.push(x);
					const r = reached(v, leg, leg.to, lot.seen);
					if (r === true) {
						unload(was, lot.crates);
						finishLeg(s, ctx, sh, lot, ctx.now);
					} else if (r === 'skipped' && v.status === 'STOPPED_AT' && v.stop) {
						unload(was, lot.crates);
						offShort(s, ctx, sh, lot, v.stop, `${vehicleWords(ctx.net, v)} ran through ${name(ctx, leg.to)} without stopping`, 'r');
					}
				} else if (v && turned) {
					// Where it is now (a terminal it turned at, usually), or the stop it just left.
					const at = v.status === 'STOPPED_AT' && v.stop ? v.stop : v.prevStop;
					if (at) {
						unload(was, lot.crates);
						offShort(s, ctx, sh, lot, at, `${vehicleWords(ctx.net, v)} turned back short of ${name(ctx, leg.to)}`, 't');
					}
				} else if (!v) {
					// The train left the feed: its trip ended there, it was taken out of service, or the feed dropped it.
					lot.goneAt ??= ctx.now;
					const lost = lostTrain(s, ctx, lot, vehicles, alerts);
					if (lost.kind === 'arrived') {
						unload(was, lot.crates);
						finishLeg(s, ctx, sh, lot, lost.at, true);
					} else if (lost.kind === 'strand') {
						unload(was, lot.crates);
						offShort(s, ctx, sh, lot, lost.at, lost.why, 'g');
					}
				}
			}
		}
		if (strandedBy && sh.stranded !== strandedBy) {
			log(s, ctx, 'held', `${cap(sh.contract.goods)} held: ${strandedBy}. Reroute or wait.`, sh.id);
			if (held) heldBeat(sh, ctx.now, ...held);
		}
		sh.stranded = strandedBy;
		maybeComplete(s, ctx, sh);
		checkTrack(s, ctx, sh, byIdRecord, alerts);
	}
	// Hand deliveries move with the player, not the feed: only their spare time is noted (track.ts).
	for (const sh of s.shipments) if (sh.status === 'active' && sh.carry && inCity(s, sh, ctx)) checkTrack(s, ctx, sh, byIdRecord, alerts);
	ticked(s, ctx);
}

/** Runs due longer ago than this are skipped, not made up: no inventing a day's worth of them. */
const MAIL_MAKE_UP_MS = 12 * 3600_000;

/** When a company's next mail run is due; null with no mail routes. */
export const nextMail = (s: Pick<GameState, 'mail'>): number | null => (s.mail?.length ? Math.min(...s.mail.map((m) => m.nextAt)) : null);

/** Mail routes start a run every few hours during service, even while you are away. */
export function spawnMail(s: GameState, ctx: Ctx, alerts: AlertView[] = []) {
	// Mail routes run in the home city.
	if (ctx.city.id !== s.city) return;
	for (const m of s.mail) {
		const every = Math.max(60, m.everyMin || 0) * 60_000;
		const missed = Math.ceil((ctx.now - MAIL_MAKE_UP_MS - m.nextAt) / every);
		if (missed > 0) m.nextAt += missed * every;
		let guard = 0;
		while (m.nextAt <= ctx.now && guard++ < 4) {
			const at = m.nextAt;
			m.nextAt += every;
			const legs = plan(ctx.net, graphFor(s, ctx), m.from, m.to, { handlingMinutes: handlingMinutes(s.upgrades.porters), at });
			if (!legs) continue;
			// No mail while its first line is shut for the night, by the timetable (New York's subway never is).
			const open = serviceNow(legs[0], at);
			if (open ? !open.open : !ctx.city.allNight && bostonClock(at, ctx.city.timezone).hour >= 1 && bostonClock(at, ctx.city.timezone).hour < 6) continue;
			// The run's window from the timetable of its hour, on the changes the windows assume, like every job's.
			const best = estimateMinutes(legs, BASE_HANDLING, at);
			const run = ++m.runs;
			const c: Contract = {
				id: `mail:${m.id}:${run}`,
				day: dayOf(at, ctx.city.timezone),
				kind: 'mail',
				goods: 'mail sacks',
				crates: m.crates,
				from: m.from,
				to: m.to,
				km: kmBetween(ctx.net, m.from, m.to),
				bestMin: best,
				windowMin: Math.round(best * CARGO.mail.window + 4),
				rate: m.rate,
				client: 'post'
			};
			// Second balance: the run's deadline as any job's is posted (from when it leaves), and its class rate.
			if (classRates()) Object.assign(c, postedWindow(legs, c, at, 0, ctx.city.timezone));
			const opt = makeOption(ctx.net, legs, { charterLine: s.charterLine, charterLevel: s.upgrades.charters, alerts, at, value: jobValue(c), km: c.km });
			s.cash -= opt.tariff;
			const id = startShipment(s, { ...ctx, now: at }, c, opt, opt.tariff, []);
			log(s, ctx, 'mail-run', `Mail run ${run} leaves ${name(ctx, m.from)} for ${name(ctx, m.to)}.`, id);
		}
	}
}

/** Would live play hold this lot where it is: its line down, or heavy freight at a broken elevator with no hoist? */
function heldHere(s: GameState, sh: Shipment, lot: Lot, alerts: AlertView[]): boolean {
	const leg = lot.legs[lot.leg];
	if (leg.routeId === WALK) return false;
	if (legBlocked(leg, alerts) || (lot.state === 'waiting' && unserved(lot))) return true;
	return sh.contract.kind === 'heavy' && !levelsIn(s, sh.city ?? s.city).hoist && !hasBranch(s, lot.at) && elevatorOut(lot.at, alerts);
}

/**
 * After time away, advance what no one watched, by the planner's own waits and ride times (rideFor: the hour's
 * pace and the lines' measured pace). Deterministic: the same save, feed and time give the same result on the
 * phone, the server and the simulator.
 *
 * With the feed at hand (always on a tick; on a 'catchup' event when the app sends what it has):
 * - A train still in the feed is followed by the tick from here, not skipped past; unless it has plainly gone
 *   past the cargo's stop, or run its trip and come back, while no one looked, when the cargo got off there.
 * - A train no longer in the feed: as lostTrain() reads a train that went while no one watched.
 * - Today's trouble holds cargo as live play would: a lot waiting for a line suspended now, or heavy freight at
 *   a broken elevator, doesn't ride; the tick holds it and says why. Nothing says when an alert began, so one in
 *   force now counts for the whole time away: the cautious reading.
 * Without the feed (an older app's catch-up) it is all estimated, as before. Every move made here is logged as
 * the dispatcher's estimate.
 */
export function catchUp(s: GameState, ctx: Ctx, feed?: { vehicles: VehicleView[]; alerts: AlertView[]; silent?: string[] }) {
	const alerts = feed?.alerts ?? [];
	if (feed) elevatorOutCache = new Set(alerts.filter((a) => a.effect === 'ELEVATOR_CLOSURE').flatMap((a) => a.stops));
	markTrouble(s, ctx, alerts, feed?.vehicles);
	spawnMail(s, ctx, alerts);
	const byId = new Map((feed?.vehicles ?? []).map((v) => [v.id, v]));
	const seen: Seen | undefined = feed && { byId, vehicles: feed.vehicles, alerts, silent: new Set(feed.silent) };
	const last = tickedAt(s, ctx.city.id);
	for (const sh of s.shipments) {
		if (sh.status !== 'active' || sh.carry || sh.stranded || !inCity(s, sh, ctx)) continue;
		for (const lot of sh.lots) {
			const from = lot.silent ?? last;
			delete lot.silent;
			advance(s, ctx, sh, lot, from, seen);
		}
		maybeComplete(s, ctx, sh);
	}
	ticked(s, ctx);
}

/** The feed as it is now, for catching a lot up. */
type Seen = { byId: Map<string, VehicleView>; vehicles: VehicleView[]; alerts: AlertView[]; silent: Set<string> };

/** One lot's way since `from`, when nobody could watch it. Where it comes to a line with no live data it stops, to be gone on with later. */
function advance(s: GameState, ctx: Ctx, sh: Shipment, lot: Lot, from: number, feed?: Seen) {
	let t = Math.max(from, sh.acceptedAt, lot.state === 'handling' ? lot.readyAt : 0);
	let guard = 0;
	while (lot.state !== 'delivered' && guard++ < 20) {
		const leg = lot.legs[lot.leg];
		if (lot.state === 'handling' && t <= ctx.now) lot.state = 'waiting';
		if (feed && unheard(lot, feed.silent, (id) => feed.byId.has(id))) {
			lot.silent = t;
			return;
		}
		let done: number;
		if (lot.state === 'riding' && lot.vehicleId === 'cart') done = (lot.boardedAt ?? t) + (lot.rideMinutes ?? leg.minutes) * 60_000;
		else if (lot.state === 'riding') {
			const boarded = lot.boardedAt ?? t;
			const due = boarded + rideFor(leg, boarded) * 60_000;
			const v = lot.vehicleId ? feed?.byId.get(lot.vehicleId) : undefined;
			if (v) {
				const turned = turnedBack(lot, v);
				// On another trip's number after a time away it may have been round and back: by its due time it arrived.
				if (!((turned || renumbered(lot, v)) && ctx.now >= due) && (turned || !passedEnd(v, leg))) return;
				done = Math.min(ctx.now, Math.max(from, due));
			} else if (feed) {
				const lost = lostTrain(s, ctx, lot, feed.vehicles, feed.alerts, false, from);
				if (lost.kind === 'strand') offShort(s, ctx, sh, lot, lost.at, `${lost.why} (dispatcher’s estimate)`, 'g');
				if (lost.kind !== 'arrived') return;
				done = lost.at;
			} else done = due;
		} else {
			if (feed && heldHere(s, sh, lot, feed.alerts)) return;
			// The next train comes after a typical wait, unless the last one has already gone.
			// By the timetable where it's in (overnight waits included); otherwise the usual night off.
			const timed = !!routeSchedule(leg.routeId);
			const ready = timed ? t : afterNight(t, ctx.city);
			const lt = legTiming(leg, ready);
			const board = timed ? ready + lt.wait * 60_000 : afterNight(ready + lt.wait * 60_000, ctx.city);
			done = board + lt.ride * 60_000;
		}
		if (done > ctx.now) return;
		finishLeg(s, ctx, sh, lot, done, true);
		if (lot.state !== 'handling') return;
		// Its change takes the porters' own time there (a branch, the hoist); still with them, the tick moves it on.
		t = lot.readyAt;
		if (t <= ctx.now) lot.state = 'waiting';
	}
}
