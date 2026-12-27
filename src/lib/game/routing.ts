// Route planning over the real network. Pure functions: no Svelte, no network calls,
// so the browser, the Cloudflare Dispatcher and the balance simulator all run the same code.
import { haversineKm } from '../geo.ts';
import type { ShuttleRun } from '../feed.ts';
import { legMinutes, RAIL_MODES, type Mode as NetMode, type Network } from '../netbuild.ts';
import { isBusId, isCommuterId } from '../netbuild.ts';
import { RELIABILITY } from './reliability.gen.ts';
import { BANDS, bandAt, headway, measured, MIDDAY, nextTrain, routeSchedule, runMinutes, running, scheduleEpoch, useSchedule, zoneOf, zoneOfCity } from '../schedule.ts';
import {
	CLASS_RATE,
	classRates,
	EARLY,
	ECONOMY_CROWD,
	ECONOMY_CUTOFF,
	ECONOMY_WAIT,
	PRIORITY_HOLD,
	PRIORITY_MIN,
	PRIORITY_SHARE,
	priorityChange,
	TARIFF_CRATES
} from './engine/tuning.ts';
export { legMinutes };

/** Network modes (rail, ferry, bus) plus 'walk': a porter's cart or wagon between two nearby stations. */
export type Mode = NetMode | 'walk';
export const WALK = 'WALK';

export interface Edge {
	to: string;
	routeId: string;
	mode: Mode;
	minutes: number;
	/** Which way the line's trains run on this hop (the pattern's direction); 0 for carts and passages. */
	dir?: number;
	/** A ride on the replacement buses where the trains are stopped (planned like a cart: timed, no train to catch). */
	shuttle?: boolean;
}
export type Graph = Record<string, Edge[]>;

/** A train service that can carry a leg: any pattern that visits `from` before `to`. */
export interface Accept {
	routeId: string;
	direction: number;
	headsign: string;
	stops: string[];
}
export interface Leg {
	routeId: string;
	mode: Mode;
	from: string;
	to: string;
	stops: string[]; // inclusive
	minutes: number; // riding minutes estimate
	/** On the replacement buses, not a porter's cart (routeId is WALK either way). */
	shuttle?: boolean;
	accept: Accept[];
	/** Headsigns of same-line trains that do not serve this leg (e.g. Ashmont trains for a Braintree leg). */
	reject: string[];
}
/**
 * How the cargo is handled, chosen per shipment. Economy waits its turn at the freight door: a
 * handling spell before it first boards and twice the handling at every change, so good porters make
 * it cheaper to run. Priority loading pays for the porters' first call: one-minute changes and a place
 * on packed trains.
 */
export type Service = 'economy' | 'standard' | 'priority';
export const SERVICE: Record<Service, { name: string; tariffMul: number; extra: number }> = {
	economy: { name: 'Economy', tariffMul: 0.55, extra: 0 },
	standard: { name: 'Standard', tariffMul: 1, extra: 0 },
	priority: { name: 'Priority loading', tariffMul: 1.6, extra: 3 }
};
export const PRIORITY_HANDLING = 1;

/**
 * Minutes per change for cargo of this service, from the porters' own (`handling`). Priority loading has their
 * first call: under the first balance a change in a minute at most; under the second (BALANCE 2) half the
 * porters' time, never under half a minute.
 */
export const serviceHandling = (handling: number, service?: Service) =>
	service !== 'priority' ? handling : classRates() ? priorityChange(handling) : Math.min(handling, PRIORITY_HANDLING);

/** A leg that runs to the clock: Commuter Rail (in New York, the LIRR and Metro-North) and the boats. */
export const isTimedLeg = (l: Pick<Leg, 'mode' | 'routeId'>) => l.routeId !== WALK && (l.mode === 'commuter' || l.mode === 'ferry');

/**
 * Minutes cargo of this service spends at the freight door before it looks for a leg's train: economy waits its
 * turn (ECONOMY_WAIT) and, under the second balance, must then be on a railroad's or boat's platform a cut-off's
 * time before it leaves (ECONOMY_CUTOFF), so it can only take a train that far off. The engine holds it this long
 * (readyAt); the card, the gauge and the projection count the same.
 */
export function doorMinutes(l: Pick<Leg, 'mode' | 'routeId'>, service?: Service): number {
	if (service !== 'economy') return 0;
	return ECONOMY_WAIT + (classRates() && isTimedLeg(l) ? ECONOMY_CUTOFF : 0);
}

/** Is it rush hour on this line's timetable at a moment? */
export const rushOn = (routeId: string, at: number) => /rush/.test(BANDS[bandAt(at, zoneOf(routeId))]?.id ?? '');

/**
 * Under the second balance, the share of a line's trains economy freight passes up as too full, where nothing
 * says how full they are: about half at rush, a few off-peak. Never a railroad or boat (they have the cut-off).
 */
export function economySkips(l: Pick<Leg, 'mode' | 'routeId'>, at?: number): number {
	if (!classRates() || l.routeId === WALK || isTimedLeg(l)) return 0;
	return at !== undefined && rushOn(l.routeId, at) ? ECONOMY_CROWD.rush : ECONOMY_CROWD.offPeak;
}

/**
 * A leg's wait and ride for cargo of a given service, once it is at the platform (after doorMinutes). Under the
 * second balance:
 * - priority freight has its railroad or boat held: a train that left up to PRIORITY_HOLD minutes before still
 *   takes it, at once;
 * - economy passes up the trains too full for it (economySkips): each one it lets go costs a gap between trains.
 */
export function boardTiming(l: Leg, at: number | undefined, service?: Service, waited = 0): { wait: number; ride: number } {
	const t = legTiming(l, at, waited);
	if (!classRates() || l.routeId === WALK) return t;
	if (service === 'priority' && at !== undefined) {
		const held = nextScheduled(l, at - PRIORITY_HOLD * 60_000);
		if (held && held.dep <= at) return { wait: 0, ride: scheduledRide(held) };
	}
	if (service === 'economy') {
		const p = economySkips(l, at);
		// A train passed up, then the next: on average p / (1 - p) gaps more, a gap being the wait over WAIT_SHARE.
		if (p > 0) return { ...t, wait: t.wait + (p / (1 - p)) * (waitFor(l, at) / WAIT_SHARE) };
	}
	return t;
}

export interface RouteOption {
	service?: Service;
	legs: Leg[];
	minutes: number; // door to door estimate incl. waits and handling
	tariff: number;
	transfers: number;
	risk: number; // 0..1 chance the trip runs well over its estimate
	label: string;
	/** Late at night: the route finishes close to, or after, the last trains. */
	/** Near the last trains: 'miss' waits for the morning; 'close' has only minutesLeft in hand at the tightest connection. */
	lastCall?: { status: 'close' | 'miss'; minutesLeft: number; lastAt?: number; resumes?: number };
	/** Priority loading: what it adds to the standard tariff, paid back if the delivery misses full pay. */
	surcharge?: number;
	/** Trains the whole load needs on its busiest leg, where more than one (the minutes count them all). */
	trainloads?: number;
}

/** Expected wait for the next train, boat or bus, minutes. Boats sail about hourly; frequent buses come often but bunch. */
export const WAIT: Record<Mode, number> = { subway: 5, light: 7, commuter: 40, ferry: 30, bus: 8, walk: 0 };

/**
 * The routes whose trains can carry a leg. Where lines share track (the D and E between Lechmere and
 * Government Center, the 4 and 5 down Lexington Avenue) any of them will do, so a leg is one service.
 */
export function legRouteIds(l: Pick<Leg, 'routeId' | 'mode' | 'accept'>): string[] {
	if (l.routeId === WALK) return [WALK];
	// Asked for every leg of every play-out of a trip: kept per leg while its route, mode and trains stay the same.
	const hit = legIds.get(l);
	if (hit && hit.routeId === l.routeId && hit.mode === l.mode && hit.accept === l.accept && hit.n === (l.accept?.length ?? 0)) return hit.ids.slice();
	const ids = new Set([l.routeId]);
	for (const a of l.accept ?? []) if (sameKind(a.routeId, l.mode)) ids.add(a.routeId);
	const out = [...ids];
	legIds.set(l, { routeId: l.routeId, mode: l.mode, accept: l.accept, n: l.accept?.length ?? 0, ids: out.slice() });
	return out;
}
const legIds = new WeakMap<object, { routeId: string; mode: Mode; accept: Leg['accept'] | undefined; n: number; ids: string[] }>();
const sameKind = (routeId: string, mode: Mode) => {
	const f = isBoatRoute(routeId) ? 'ferry' : isCommuterId(routeId) ? 'commuter' : isBusRoute(routeId) ? 'bus' : 'rapid';
	return f === (mode === 'subway' || mode === 'light' ? 'rapid' : mode);
};
/** How far into an evenly spaced gap a rider arriving at random waits, with a little for trains that bunch. */
const WAIT_SHARE = 0.6;
/** A stretch whose trains take this much longer to come than the one boarded for is a rarer service, not chance. */
const RARE_WAIT = 10;
/** No train in this part of the week: the wait the planner charges, so it looks for another way. */
export const NO_SERVICE_WAIT = 60;

/**
 * Expected wait for a leg's next train at a moment (weekday midday if none given): from the real timetable,
 * how often the routes that can carry it leave its first station toward its last, taken together. Where
 * the timetable says nothing, a typical wait for the kind of service.
 */
export function waitFor(l: Pick<Leg, 'routeId' | 'mode' | 'accept' | 'from' | 'to'>, at?: number): number {
	const ids = legRouteIds(l);
	if (l.routeId !== WALK && l.from && l.to) {
		const band = at === undefined ? MIDDAY : bandAt(at, zoneOf(l.routeId));
		let known = false;
		let perMinute = 0;
		for (const id of ids) {
			const h = headway(id, l.from, l.to, band, at);
			if (h === null) continue;
			known = true;
			if (h > 0) perMinute += 1 / h;
		}
		if (known) return perMinute ? WAIT_SHARE / perMinute : NO_SERVICE_WAIT;
	}
	const k = ids.length;
	return WAIT[l.mode] * (k > 1 ? 0.5 + 0.5 / k : 1);
}

/**
 * The rest of a wait for a frequent train that has already lasted `waited` minutes, where `w` is the wait expected
 * from the start (waitFor). Cargo reaching the platform at a random moment waits anywhere from nothing to twice
 * that, evenly, so the rest still to wait is E[W − waited | W > waited] = w − waited / 2: the expected arrival
 * moves later by half a minute for each minute waited, not a whole one, and is back where it started when the
 * train comes on time. A train that much overdue keeps a tenth of the wait in hand.
 */
export const waitLeft = (w: number, waited: number) => (waited > 0 ? Math.max(w - waited / 2, w * 0.1) : w);

/**
 * A leg's wait and ride from a moment. Railroads and boats run to the clock: the wait is until the next
 * scheduled train that can carry it and the ride is that train's own time. Everything else comes every few
 * minutes: the wait is from how often it comes then (less what the cargo has already `waited` on the
 * platform, waitLeft), and the ride the run time for that part of the week.
 */
export function legTiming(l: Leg, at?: number, waited = 0): { wait: number; ride: number } {
	if (at !== undefined && l.routeId !== WALK) {
		const best = nextScheduled(l, at);
		if (best) return { wait: (best.dep - at) / 60_000, ride: scheduledRide(best) };
		// After the last train of the night, it waits for the first of the morning.
		const r = serviceNow(l, at);
		if (r && !r.open) return { wait: (r.resumes - at) / 60_000 + waitFor(l, r.resumes), ride: rideFor(l, r.resumes) };
	}
	return { wait: waitLeft(waitFor(l, at), waited), ride: rideFor(l, at) };
}

/** The next scheduled train (a railroad's or boat's) that can carry a leg, leaving at or after a moment. */
function nextScheduled(l: Leg, at: number): { dep: number; arr: number; id: string } | null {
	let best: { dep: number; arr: number; id: string } | null = null;
	for (const id of legRouteIds(l)) {
		const t = nextTrain(id, l.from, l.to, at);
		if (t && (!best || t.dep < best.dep)) best = { ...t, id };
	}
	return best;
}
/** A scheduled train's ride, at its line's measured pace. */
const scheduledRide = (t: { dep: number; arr: number; id: string }) => ((t.arr - t.dep) / 60_000) * measured(t.id, bandAt(t.dep, zoneOf(t.id)));

/**
 * Whether any route that can carry a leg is running at a moment, by the timetable: the latest last train
 * among them if so, the soonest first train if not. Null when the timetable doesn't know these routes.
 */
export function serviceNow(l: Pick<Leg, 'routeId' | 'mode' | 'accept' | 'from' | 'to'>, at: number): { open: true; last: number } | { open: false; resumes: number } | null {
	if (l.routeId === WALK) return null;
	let last = -Infinity;
	let resumes = Infinity;
	let known = false;
	for (const id of legRouteIds(l)) {
		const r = running(id, l.from, l.to, at);
		if (!r) continue;
		known = true;
		if (r.open) last = Math.max(last, r.last);
		else resumes = Math.min(resumes, r.resumes);
	}
	if (!known) return null;
	return Number.isFinite(last) ? { open: true, last } : { open: false, resumes };
}

/**
 * Last trains, by the timetable: walking a route leg by leg from a moment, does any leg reach its station
 * after its line's last train (it then waits for the morning), and how close does the tightest come?
 * Null when every connection has more than three hours in hand, or the timetable doesn't know the lines.
 */
export function lastTrains(
	legs: Leg[],
	handling: number,
	at: number,
	service?: Service,
	firstDoor = true
): { status: 'close' | 'miss'; minutesLeft: number; lastAt?: number; leg?: number; resumes?: number } | null {
	let m = 0;
	let left = Infinity;
	let lastAt: number | undefined;
	let known = false;
	for (let i = 0; i < legs.length; i++) {
		const l = legs[i];
		if (i > 0) m += handling;
		// Economy waits its turn at the door before each leg (estimateMinutes); `firstDoor` false: it already has for the first.
		if (i > 0 || firstDoor) m += doorMinutes(l, service);
		const t = at + m * 60_000;
		const r = serviceNow(l, t);
		const lt = boardTiming(l, t, service);
		if (r) {
			known = true;
			if (!r.open) return { status: 'miss', minutesLeft: Math.round(Math.min(left, 0)), ...(lastAt ? { lastAt } : {}), leg: i, resumes: r.resumes };
			// In hand here: from boarding (the next train it can take, a railroad's actual next one) to the last.
			const spare = (r.last - t) / 60_000 - lt.wait;
			if (spare < left) {
				left = spare;
				lastAt = r.last;
			}
		}
		m += lt.wait + lt.ride;
	}
	if (!known) return null;
	// minutesLeft: minutes in hand at the tightest connection.
	return left < 10 ? { status: 'close', minutesLeft: Math.round(left), ...(lastAt ? { lastAt } : {}) } : null;
}

/** A leg's riding minutes at a moment: the timetable's run time slowed or quickened for that part of the week. */
export function rideFor(l: Pick<Leg, 'routeId' | 'minutes'>, at?: number): number {
	// As the trains really run: the timetable's time, and how much longer they've been taking at that part of the week.
	if (at === undefined) return l.minutes * measured(l.routeId);
	const band = bandAt(at, zoneOf(l.routeId));
	const pace = routeSchedule(l.routeId)?.pace[band];
	return l.minutes * (pace || 1) * measured(l.routeId, band);
}
/** How dependable a leg's service is: the routes that can carry it, taken together. */
export function legReliability(l: Pick<Leg, 'routeId' | 'mode' | 'accept'>): number {
	const ids = legRouteIds(l);
	return ids.reduce((t, id) => t + reliability(id), 0) / ids.length;
}

/** Crates aboard compared with a train: a boat's hold takes plenty, a bus has room by the driver. */
export const CAPACITY_MUL: Record<Mode, number> = { subway: 1, light: 1, commuter: 1, ferry: 2.5, bus: 0.4, walk: 1 };

// ---------- reliability ----------

/**
 * Share of trips on each line that run close to their typical time. The Almanac's records set the
 * subway's (reliability.gen.ts, rebuilt with the data); these defaults cover what they don't.
 */
const DEFAULT_RELIABILITY: Record<string, number> = {
	Red: 0.9,
	Orange: 0.92,
	Blue: 0.94,
	Mattapan: 0.9,
	'Green-B': 0.82,
	'Green-C': 0.85,
	'Green-D': 0.88,
	'Green-E': 0.83,
	[WALK]: 0.98
};
let reliabilityTable: Record<string, number> = { ...DEFAULT_RELIABILITY, ...RELIABILITY };
export function setReliability(table: Record<string, number>) {
	reliabilityTable = { ...DEFAULT_RELIABILITY, ...RELIABILITY, ...table };
}
export function reliability(routeId: string): number {
	return reliabilityTable[routeId] ?? defaultReliability(routeId);
}
/** Boston's ferries are "Boat-F1"; New York's "nyc:NF-ER" (NYC Ferry) and "nyc:SF-…" (Staten Island Ferry). */
export const isBoatRoute = (routeId: string) => /^(?:Boat-|nyc:(?:NF|SF)-)/.test(routeId);
export const isBusRoute = isBusId;

/** Boats keep good time unless the weather turns; buses share the street with everyone else. */
function defaultReliability(routeId: string): number {
	if (isCommuterId(routeId)) return 0.86;
	if (isBoatRoute(routeId)) return 0.9;
	if (isBusRoute(routeId)) return 0.74;
	return 0.88;
}

/** How much snow takes off each mode's dependability: buses most, then streetcars and boats. */
export const SNOW_HIT: Record<Mode, number> = { subway: 0.02, light: 0.07, commuter: 0.04, ferry: 0.08, bus: 0.18, walk: 0.05 };
/** Extra riding time in snow, as a share of the usual. */
export const SNOW_SLOW: Record<Mode, number> = { subway: 0, light: 0.1, commuter: 0.05, ferry: 0.1, bus: 0.35, walk: 0.2 };

// ---------- graph ----------

export interface GraphOptions {
	/** Metres within which stations are linked by porter's cart (needs the Wagons upgrade). */
	walkRadiusM?: number;
	/** Modes to plan on. Rail only unless boats or buses are asked for. */
	modes?: NetMode[];
	/** Routes left out entirely: boats with no sailing left today, say. */
	offRoutes?: Iterable<string>;
	/** Replacement buses to ride where the trains are stopped (for companies that may use them). */
	shuttles?: ShuttleRun[];
}

export function buildGraph(net: Network, o: GraphOptions = {}): Graph {
	// The city's real timetable times every route from here on (waits and run times alike).
	useSchedule(net.schedule, net.childToParent);
	const g: Graph = {};
	const modeOf = new Map(net.routes.map((r) => [r.id, r.mode]));
	const modes = new Set(o.modes ?? RAIL_MODES);
	const off = new Set(o.offRoutes ?? []);
	const seen = new Set<string>();
	for (const p of net.patterns) {
		const mode = modeOf.get(p.routeId) ?? 'subway';
		if (!modes.has(mode) || off.has(p.routeId)) continue;
		for (let i = 0; i < p.stops.length - 1; i++) {
			const a = p.stops[i],
				b = p.stops[i + 1];
			const key = `${a}>${b}>${p.routeId}>${p.direction}`;
			if (seen.has(key)) continue;
			seen.add(key);
			const sa = net.stations[a],
				sb = net.stations[b];
			if (!sa || !sb) continue;
			// Buses carry the along-the-street distance of the kerbside stops folded into each hop.
			const km = p.hopKm?.[i] ?? haversineKm(sa.lat, sa.lon, sb.lat, sb.lon);
			// The timetable's run time where it lists one; otherwise a typical time for the distance.
			(g[a] ??= []).push({ to: b, routeId: p.routeId, mode, minutes: runMinutes(p.routeId, a, b) ?? legMinutes(km, mode), dir: p.direction });
		}
	}
	addPassages(net, g);
	if (o.walkRadiusM) addWalkLinks(net, g, o.walkRadiusM);
	if (o.shuttles?.length) addShuttles(net, g, o.shuttles);
	return g;
}

/**
 * Replacement buses, as direct rides between every pair of stations a bus calls at in order: the timetable's
 * minutes between them, plus the usual share of the gap between buses for the wait. Timed like a cart, since
 * the buses don't report where they are.
 */
export function addShuttles(net: Network, g: Graph, runs: ShuttleRun[]) {
	for (const r of runs) {
		for (let i = 0; i < r.stops.length - 1; i++) {
			let ride = 0;
			for (let j = i + 1; j < r.stops.length; j++) {
				ride += r.hops[j - 1] ?? 0;
				const a = r.stops[i],
					b = r.stops[j];
				if (!net.stations[a] || !net.stations[b]) continue;
				const minutes = Math.round(ride + WAIT_SHARE * r.headway);
				const list = (g[a] ??= []);
				const had = list.find((e) => e.shuttle && e.to === b);
				if (had) had.minutes = Math.min(had.minutes, minutes);
				else list.push({ to: b, routeId: WALK, mode: 'walk', minutes, shuttle: true });
			}
		}
	}
}

/** Minutes by replacement bus from one station to another, the wait included; null where no run serves both in that order. */
export function shuttleMinutes(runs: ShuttleRun[] | undefined, from: string, to: string): number | null {
	let best: number | null = null;
	for (const r of runs ?? []) {
		const i = r.stops.indexOf(from),
			j = r.stops.indexOf(to);
		if (i < 0 || j <= i) continue;
		const m = Math.round(r.hops.slice(i, j).reduce((x, y) => x + y, 0) + WAIT_SHARE * r.headway);
		if (best === null || m < best) best = m;
	}
	return best;
}

/**
 * Passages inside the system, walked with a hand truck and no Wagons needed: [station, station, minutes, name].
 * The Winter Street Concourse joins Park Street and Downtown Crossing under Winter Street.
 */
export const PASSAGES: [string, string, number, string][] = [['place-pktrm', 'place-dwnxg', 4, 'the Winter Street Concourse']];
/** Every passage in a network: Boston's named ones, plus any the network brings (New York's transfers). */
export const passagesOf = (net?: Network): [string, string, number, string][] => [...PASSAGES, ...(net?.passages ?? [])];
export function passageBetween(a: string, b: string, net?: Network): string | null {
	return passagesOf(net).find(([x, y]) => (x === a && y === b) || (x === b && y === a))?.[3] ?? null;
}
/** What carries a leg that isn't on a train: "Replacement bus", "Hand truck through …" or "Porter’s cart". */
export function cartWords(l: Pick<Leg, 'from' | 'to' | 'shuttle'>, net?: Network): string {
	if (l.shuttle) return 'Replacement bus';
	const p = passageBetween(l.from, l.to, net);
	return p ? `Hand truck through ${p}` : 'Porter’s cart';
}
function addPassages(net: Network, g: Graph) {
	for (const [a, b, minutes] of passagesOf(net)) {
		if (!net.stations[a] || !net.stations[b] || !g[a] || !g[b]) continue;
		g[a].push({ to: b, routeId: WALK, mode: 'walk', minutes });
		g[b].push({ to: a, routeId: WALK, mode: 'walk', minutes });
	}
}

/** Street links between stations that are a short cart ride apart and share no line. */
export function walkLinks(net: Network, radiusM: number): { a: string; b: string; km: number }[] {
	const list = Object.values(net.stations).filter((s) => !s.routes.every((r) => isCommuterId(r)));
	const out: { a: string; b: string; km: number }[] = [];
	for (let i = 0; i < list.length; i++) {
		for (let j = i + 1; j < list.length; j++) {
			const a = list[i],
				b = list[j];
			if (Math.abs(a.lat - b.lat) > 0.01 || Math.abs(a.lon - b.lon) > 0.014) continue;
			const km = haversineKm(a.lat, a.lon, b.lat, b.lon);
			if (km * 1000 > radiusM) continue;
			if (a.routes.some((r) => b.routes.includes(r))) continue;
			out.push({ a: a.id, b: b.id, km });
		}
	}
	return out;
}
function addWalkLinks(net: Network, g: Graph, radiusM: number) {
	for (const { a, b, km } of walkLinks(net, radiusM)) {
		const minutes = legMinutes(km, 'walk');
		(g[a] ??= []).push({ to: b, routeId: WALK, mode: 'walk', minutes });
		(g[b] ??= []).push({ to: a, routeId: WALK, mode: 'walk', minutes });
	}
}

/** Vehicles that can carry a leg: same kind of service as the leg (subway and streetcar count as one). */
const family = (m: Mode | undefined) => (m === 'subway' || m === 'light' ? 'rapid' : m);
export function acceptsFor(net: Network, from: string, to: string, mode?: Mode): Accept[] {
	const out: Accept[] = [];
	const { modeOf, at } = patternIndex(net);
	// Only the patterns that call at the first station, in the network's order.
	for (const p of at.get(from) ?? []) {
		// A train leg never boards a bus that happens to stop at both ends, nor a bus leg a train.
		if (mode && family(modeOf.get(p.routeId)) !== family(mode)) continue;
		const i = p.stops.indexOf(from);
		if (i < 0) continue;
		const j = p.stops.indexOf(to, i + 1);
		if (j < 0) continue;
		out.push({ routeId: p.routeId, direction: p.direction, headsign: p.headsign, stops: p.stops });
	}
	return out;
}
/** Each route's mode and the patterns calling at each station, in order: worked out once per network (again if its lists change). */
type PatternIndex = { routes: Network['routes']; patterns: Network['patterns']; sizes: string; modeOf: Map<string, Mode>; at: Map<string, Network['patterns']> };
const patternIndexes = new WeakMap<Network, PatternIndex>();
function patternIndex(net: Network): PatternIndex {
	let x = patternIndexes.get(net);
	const sizes = `${net.routes.length}|${net.patterns.length}`;
	if (!x || x.routes !== net.routes || x.patterns !== net.patterns || x.sizes !== sizes) {
		const at = new Map<string, Network['patterns']>();
		for (const p of net.patterns) for (const st of new Set(p.stops)) (at.get(st) ?? at.set(st, []).get(st)!).push(p);
		x = { routes: net.routes, patterns: net.patterns, sizes, modeOf: new Map(net.routes.map((r) => [r.id, r.mode])), at };
		patternIndexes.set(net, x);
	}
	return x;
}

export function rejectsFor(net: Network, accept: Accept[]): string[] {
	const ok = new Set(accept.map((a) => `${a.routeId}|${a.direction}|${a.headsign}`));
	const lines = new Set(accept.map((a) => `${a.routeId}|${a.direction}`));
	return net.patterns
		.filter((p) => lines.has(`${p.routeId}|${p.direction}`) && !ok.has(`${p.routeId}|${p.direction}|${p.headsign}`))
		.map((p) => p.headsign);
}

export interface PlanOptions {
	avoidRoutes?: Set<string>;
	/** Per-route stations a suspension or shuttle covers: no train runs into or out of them on that route. */
	avoidStops?: Map<string, Set<string>>;
	/** Of those, the ones at either end of a stopped stretch: trains still run to them from outside it. */
	avoidEnds?: Map<string, Set<string>>;
	noHandling?: Set<string>; // stations where cargo cannot be loaded or unloaded
	handlingMinutes?: number;
	penalty?: Map<string, number>; // per-route cost multiplier, used to find alternatives
	transferPenalty?: number; // extra minutes charged per change of train in the search only
	modeWeight?: Partial<Record<Mode, number>>; // multiply riding cost by mode in the search only
	/** When the trip starts, for timing it by the timetable of that part of the week; weekday midday if not given. */
	at?: number;
}

/** What the weather is doing to the network: snow slows buses most and makes every leg less sure. */
export interface Weather {
	snow?: boolean;
}

/**
 * Is the hop from a to b on this route stopped? Any hop touching a stopped station is, except one between an
 * end of the stopped stretch and a station outside it: the trains from the open side still run that far.
 */
export function hopCut(o: Pick<PlanOptions, 'avoidStops' | 'avoidEnds'>, routeId: string, a: string, b: string): boolean {
	const cut = o.avoidStops?.get(routeId);
	if (!cut || (!cut.has(a) && !cut.has(b))) return false;
	const ends = o.avoidEnds?.get(routeId);
	if (!ends) return true;
	return (cut.has(a) && !ends.has(a)) || (cut.has(b) && !ends.has(b)) || (cut.has(a) && cut.has(b));
}

interface Node {
	station: string;
	route: string | null;
	/** Which way the train aboard runs: going back the other way, or onto another branch through a junction, is a change. */
	dir: number;
	/** "station|route|dir", the search's key for it. */
	key: string;
	/** The wait charged for the train it is on. */
	wait: number;
}
/** The key of the node an edge arrives at: the same every time the edge is followed, so worked out once per edge. */
const arrivals = new WeakMap<Edge, { to: string; routeId: string; dir: number | undefined; key: string }>();
function arrivalKey(e: Edge): string {
	const hit = arrivals.get(e);
	if (hit && hit.to === e.to && hit.routeId === e.routeId && hit.dir === e.dir) return hit.key;
	const key = `${e.to}|${e.routeId}|${e.dir ?? 0}`;
	arrivals.set(e, { to: e.to, routeId: e.routeId, dir: e.dir, key });
	return key;
}

/**
 * The waits to board that plan() has looked up for one moment (and band): the same for every search from that
 * moment, and a job's ways are a dozen searches. The last few moments are kept, until the timetables change.
 */
const boardWaits = new Map<string, WeakMap<Edge, { at: string; w: number }>>();
let boardWaitsEpoch = -1;
function waitsFor(band: number, at: number | undefined): WeakMap<Edge, { at: string; w: number }> {
	if (boardWaitsEpoch !== scheduleEpoch()) {
		boardWaits.clear();
		boardWaitsEpoch = scheduleEpoch();
	}
	const k = `${band}|${at ?? ''}`;
	let m = boardWaits.get(k);
	if (!m) {
		if (boardWaits.size >= 8) boardWaits.delete(boardWaits.keys().next().value!);
		boardWaits.set(k, (m = new WeakMap()));
	}
	return m;
}

/**
 * Dijkstra over (station, current route and direction) so changing trains costs a wait plus handling time.
 * The wait to board is the timetable's for that line, station and part of the week; a typical one where the
 * timetable says nothing.
 *
 * The search charges a train's wait where it is boarded, by how often the line runs to the next stop. Where only a
 * few of its trains go on to the leg's end (a late 4 down the local track), the cargo waits for one of those: then it
 * searches again with that counted, and the quicker of the two ways stands.
 */
export function plan(net: Network, g: Graph, from: string, to: string, o: PlanOptions = {}): Leg[] | null {
	const first = search(net, g, from, to, o, false);
	if (!first?.some((l) => isRapid(l) && waitFor(l, o.at) > waitFor({ ...l, to: l.stops[1] ?? l.to, accept: [] }, o.at) + RARE_WAIT)) return first;
	const second = search(net, g, from, to, o, true);
	const minutes = (legs: Leg[]) => estimateMinutes(legs, o.handlingMinutes ?? 4, o.at) + (o.transferPenalty ?? 0) * (legs.length - 1);
	return second && minutes(second) < minutes(first) ? second : first;
}
const isRapid = (e: { mode: Mode }) => e.mode === 'subway' || e.mode === 'light';

/** One search for plan(). `rare`: a stretch only some of the train's line go on to costs their wait. */
function search(net: Network, g: Graph, from: string, to: string, o: PlanOptions, rare: boolean): Leg[] | null {
	if (from === to) return null;
	const handling = o.handlingMinutes ?? 4;
	const band = o.at === undefined ? MIDDAY : bandAt(o.at, zoneOfCity(net.city));
	const waits = waitsFor(band, o.at);
	const boardWait = (e: Edge, at: string): number => {
		if (e.routeId === WALK) return 0;
		// An edge leaves one station, so it stands for its route, mode and stations; the station is checked all the same.
		const hit = waits.get(e);
		if (hit && hit.at === at) return hit.w;
		const h = headway(e.routeId, at, e.to, band, o.at);
		const w = h === null ? WAIT[e.mode] : h > 0 ? WAIT_SHARE * h : NO_SERVICE_WAIT;
		if (!hit) waits.set(e, { at, w });
		return w;
	};
	const key = (n: Node) => n.key;
	const dist = new Map<string, number>();
	const prev = new Map<string, { node: Node; edge: Edge | null }>();
	const start: Node = { station: from, route: null, dir: 0, key: `${from}||0`, wait: 0 };
	dist.set(key(start), 0);
	const heap: [number, Node][] = [[0, start]];
	const push = (d: number, n: Node) => {
		heap.push([d, n]);
		let i = heap.length - 1;
		while (i > 0) {
			const p = (i - 1) >> 1;
			if (heap[p][0] <= heap[i][0]) break;
			[heap[p], heap[i]] = [heap[i], heap[p]];
			i = p;
		}
	};
	const pop = () => {
		const top = heap[0];
		const last = heap.pop()!;
		if (heap.length) {
			heap[0] = last;
			let i = 0;
			for (;;) {
				const l = 2 * i + 1,
					r = l + 1;
				let m = i;
				if (l < heap.length && heap[l][0] < heap[m][0]) m = l;
				if (r < heap.length && heap[r][0] < heap[m][0]) m = r;
				if (m === i) break;
				[heap[m], heap[i]] = [heap[i], heap[m]];
				i = m;
			}
		}
		return top;
	};
	let goal: Node | null = null;
	while (heap.length) {
		const [d, n] = pop();
		const kn = key(n);
		if (d > (dist.get(kn) ?? Infinity)) continue;
		if (n.station === to && n.route) {
			goal = n;
			break;
		}
		for (const e of g[n.station] ?? []) {
			if (o.avoidRoutes?.has(e.routeId)) continue;
			if (hopCut(o, e.routeId, n.station, e.to)) continue;
			const dir = e.dir ?? 0;
			const changing = n.route !== e.routeId || (e.routeId !== WALK && n.dir !== dir);
			if (changing && o.noHandling?.has(n.station)) continue;
			// Two cart rides in a row are one longer cart ride; don't chain them.
			if (e.routeId === WALK && n.route === WALK) continue;
			let cost = e.minutes * (o.penalty?.get(e.routeId) ?? 1) * (o.modeWeight?.[e.mode] ?? 1);
			let wait = n.wait;
			if (changing) {
				wait = boardWait(e, n.station);
				cost += wait + (n.route ? handling + (o.transferPenalty ?? 0) : 0);
			} else if (rare && isRapid(e)) {
				// It has to be aboard one of the trains that go on from the start, so theirs is the wait.
				const w = boardWait(e, n.station);
				if (w > wait + RARE_WAIT) {
					cost += w - wait;
					wait = w;
				}
			}
			const nn: Node = { station: e.to, route: e.routeId, dir, key: arrivalKey(e), wait };
			const nd = d + cost;
			const knn = key(nn);
			if (nd < (dist.get(knn) ?? Infinity)) {
				dist.set(knn, nd);
				prev.set(knn, { node: n, edge: e });
				push(nd, nn);
			}
		}
	}
	if (!goal || o.noHandling?.has(to)) return null;

	const edges: { from: string; e: Edge }[] = [];
	let cur: Node = goal;
	while (prev.has(key(cur))) {
		const p = prev.get(key(cur))!;
		edges.unshift({ from: p.node.station, e: p.edge! });
		cur = p.node;
	}
	const runs: { routeId: string; mode: Mode; dir: number; stops: string[]; hops: number[]; shuttle?: boolean }[] = [];
	for (const { from: f, e } of edges) {
		const last = runs[runs.length - 1];
		if (last && last.routeId === e.routeId && e.routeId !== WALK && last.dir === (e.dir ?? 0)) {
			last.stops.push(e.to);
			last.hops.push(e.minutes);
		} else {
			runs.push({ routeId: e.routeId, mode: e.mode, dir: e.dir ?? 0, stops: [f, e.to], hops: [e.minutes], ...(e.shuttle ? { shuttle: true } : {}) });
		}
	}
	return runs.flatMap((r) => legsOf(net, r.routeId, r.mode, r.stops, r.hops, r.shuttle));
}

/**
 * A stretch ridden on one line, as legs some train really runs: one leg if a single train can carry the
 * cargo all the way, otherwise split where the trains that can do the first part stop going its way (the
 * cargo changes there). Hop minutes are the graph's, one per pair of stops.
 */
function legsOf(net: Network, routeId: string, mode: Mode, stops: string[], hops: number[], shuttle?: boolean): Leg[] {
	const leg = (a: number, b: number): Leg => {
		const l: Leg = { routeId, mode, from: stops[a], to: stops[b], stops: stops.slice(a, b + 1), minutes: Math.round(hops.slice(a, b).reduce((x, y) => x + y, 0)), accept: [], reject: [] };
		if (shuttle) l.shuttle = true;
		if (routeId !== WALK) {
			l.accept = acceptsFor(net, l.from, l.to, l.mode);
			l.reject = rejectsFor(net, l.accept);
		}
		return l;
	};
	if (routeId === WALK) return [leg(0, stops.length - 1)];
	const out: Leg[] = [];
	let a = 0;
	while (a < stops.length - 1) {
		// The furthest stop one train goes to from here; at least the next one (every hop is on some pattern).
		let b = stops.length - 1;
		while (b > a + 1 && !acceptsFor(net, stops[a], stops[b], mode).some((x) => x.routeId === routeId || sameKind(x.routeId, mode))) b--;
		out.push(leg(a, b));
		a = b;
	}
	return out;
}

/** A leg some train can carry: every rail, boat or bus leg needs at least one pattern that runs it. */
export const runnable = (l: Pick<Leg, 'routeId' | 'accept'>) => l.routeId === WALK || l.accept.length > 0;

/**
 * The legs a player chose, laid again on this graph: each on its own line, from where the last one left
 * off, by stops that line really runs between, within the day's limits (lines out, stops closed, stations
 * where cargo can't be handled). Null when any part isn't possible here. The server uses it to take a way
 * its own search didn't happen to list, at its own times and prices. `drop` is a two-stop job's first stop:
 * cargo comes off there, so the ride ends there even where the same line goes on.
 */
export function relayLegs(net: Network, g: Graph, given: Pick<Leg, 'routeId' | 'from' | 'to'>[], o: PlanOptions = {}, drop?: string): Leg[] | null {
	if (!Array.isArray(given) || !given.length || given.length > 8) return null;
	// Two legs in a row on the same line are one ride (the cargo stays aboard): join them.
	const sent: Pick<Leg, 'routeId' | 'from' | 'to'>[] = [];
	for (const x of given) {
		if (typeof x?.routeId !== 'string' || typeof x.from !== 'string' || typeof x.to !== 'string' || x.from === x.to) return null;
		const last = sent[sent.length - 1];
		if (last && x.from !== last.to) return null;
		if (last && last.routeId === x.routeId && x.routeId !== WALK && x.from !== drop) last.to = x.to;
		else sent.push({ routeId: x.routeId, from: x.from, to: x.to });
	}
	const legs: Leg[] = [];
	for (const x of sent) {
		if (x.from === x.to) return null;
		if (o.avoidRoutes?.has(x.routeId)) return null;
		// Loaded at the start of every leg: never where cargo can't be handled.
		if (o.noHandling?.has(x.from)) return null;
		// The stops along this line from one end of the leg to the other, one way: trains run one direction.
		let back = new Map<string, string>();
		let mins = new Map<string, number>();
		let mode: Mode | null = null;
		const dirs = new Set((g[x.from] ?? []).filter((e) => e.routeId === x.routeId).map((e) => e.dir ?? 0));
		for (const d of dirs) {
			back = new Map([[x.from, '']]);
			mins = new Map([[x.from, 0]]);
			const queue = [x.from];
			while (queue.length && !back.has(x.to)) {
				const at = queue.shift()!;
				for (const e of g[at] ?? []) {
					if (e.routeId !== x.routeId || (e.dir ?? 0) !== d || back.has(e.to)) continue;
					if (hopCut(o, x.routeId, at, e.to)) continue;
					mode = e.mode;
					back.set(e.to, at);
					mins.set(e.to, mins.get(at)! + e.minutes);
					queue.push(e.to);
				}
			}
			if (back.has(x.to)) break;
		}
		if (!back.has(x.to) || !mode) return null;
		const stops = [x.to];
		while (stops[0] !== x.from) stops.unshift(back.get(stops[0])!);
		const leg: Leg = { routeId: x.routeId, mode, from: x.from, to: x.to, stops, minutes: Math.round(mins.get(x.to)!), accept: [], reject: [] };
		// A ride on the replacement buses where one runs straight there: the bus's time, not a cart's.
		const bus = x.routeId === WALK ? (g[x.from] ?? []).find((e) => e.shuttle && e.to === x.to) : undefined;
		if (bus && (stops.length !== 2 || bus.minutes <= leg.minutes)) {
			leg.stops = [x.from, x.to];
			leg.minutes = bus.minutes;
			leg.shuttle = true;
		}
		if (leg.routeId !== WALK) {
			leg.accept = acceptsFor(net, leg.from, leg.to, leg.mode);
			leg.reject = rejectsFor(net, leg.accept);
			// No train runs the whole of it (round a junction, or back on itself): not a way anyone can send cargo.
			if (!leg.accept.length) return null;
		}
		legs.push(leg);
	}
	if (o.noHandling?.has(legs[legs.length - 1].to)) return null;
	return legs;
}

// ---------- prices and risk ----------

export interface TariffOptions {
	charterLine?: string | null;
	charterLevel?: number;
	/** The job's full pay: priority loading is priced as a share of it (what its guarantee covers). */
	pay?: number;
	/** The load: tariffs are for TARIFF_CRATES crates, and a bigger one pays in proportion. */
	crates?: number;
	/** Second balance: the job's value (jobValue: its base pay on time, before the company's own bonuses), which the class rate is a share of. */
	value?: number;
	/** Second balance: the job's own distance, km as the crow flies, which the route index is reckoned against. */
	km?: number;
}

/**
 * Freight tariff charged up front, priced by speed rather than by changes: each kilometre costs more
 * on faster, more reliable service. Heavy rail is quick and dear, the Green Line streetcars cheaper
 * and slower, the Mattapan trolley cheapest. Commuter Rail charges a big fee to board and little a
 * kilometre: dearer than heavy rail on a short trip, cheaper beyond about 16 km.
 */
export const TARIFF = {
	// Boats and buses are the cheap ways about: slow, and the bus is the least dependable of all.
	perKm: { subway: 1.5, light: 0.85, commuter: 1.0, ferry: 0.4, bus: 0.5, walk: 0 } as Record<Mode, number>,
	boarding: { subway: 1, light: 0.5, commuter: 9, ferry: 3, bus: 0.5, walk: 3 } as Record<Mode, number>,
	/** A small fee per change of train: the porters' time, not the main cost. */
	transfer: 1,
	/** Everything above, times this: a quarter dearer than at first, so shipping is a real share of what a job pays (the simulator found double too harsh early on). */
	scale: Number(globalThis.process?.env?.TARIFF_SCALE ?? 1.25)
};
const legKm = (net: Network, l: Leg) => {
	let km = 0;
	for (let i = 1; i < l.stops.length; i++) {
		const a = net.stations[l.stops[i - 1]],
			b = net.stations[l.stops[i]];
		if (a && b) km += haversineKm(a.lat, a.lon, b.lat, b.lon);
	}
	return km;
};
export function tariffFor(net: Network, legs: Leg[], o: TariffOptions = {}): number {
	let t = 0;
	for (const l of legs) {
		// The replacement buses are priced as buses.
		const mode = l.shuttle ? 'bus' : l.routeId === 'Mattapan' ? 'light' : l.mode;
		let perKm = TARIFF.perKm[mode];
		if (l.routeId === 'Mattapan') perKm *= 0.7;
		// More dependable lines charge a little more for the same distance.
		const dependable = l.mode === 'walk' ? 1 : 0.7 + 0.35 * legReliability(l);
		let leg = TARIFF.boarding[l.shuttle ? 'bus' : l.mode] + perKm * legKm(net, l) * dependable;
		if (o.charterLine && l.routeId === o.charterLine) leg *= 1 - 0.06 * (o.charterLevel ?? 0);
		t += leg;
	}
	t += TARIFF.transfer * Math.max(0, legs.length - 1);
	return Math.max(1, Math.round(t * TARIFF.scale));
}

/** The class-rate coefficients for a leg's way of travelling (CLASS_RATE.modes). */
function rateClass(l: Leg) {
	const m = CLASS_RATE.modes;
	if (l.shuttle) return m.bus;
	if (l.routeId === WALK) return m.cart;
	if (l.routeId === 'Mattapan') return m.mattapan;
	if (/^nyc:SF-/.test(l.routeId)) return m.islandFerry;
	return m[l.mode] ?? m.subway;
}

/**
 * Second balance: how dear a way is to ship by, against a direct trip of the job's distance (CLASS_RATE). Each leg
 * costs its mode's charge to board and its charge per km ridden (a dependable line a little more), more on the
 * trains at rush hour; each change costs a little more. A chartered line takes 6% a level off its legs.
 */
export function routeIndex(net: Network, legs: Leg[], jobKm: number, o: { at?: number; charterLine?: string | null; charterLevel?: number } = {}): number {
	let cost = CLASS_RATE.change * Math.max(0, legs.length - 1);
	for (const l of legs) {
		const k = rateClass(l);
		const dependable = l.routeId === WALK ? 1 : 0.8 + 0.25 * legReliability(l);
		let leg = (k.board + k.perKm * legKm(net, l) * dependable) * (o.at !== undefined && l.routeId !== WALK && !l.shuttle && rushOn(l.routeId, o.at) ? k.peak : 1);
		if (o.charterLine && l.routeId === o.charterLine) leg *= 1 - 0.06 * (o.charterLevel ?? 0);
		cost += leg;
	}
	return cost / (1 + CLASS_RATE.perJobKm * Math.max(0, jobKm));
}

/** Second balance: the class rate for a way at a service level: a share of the job's value, by the route index (capped). */
export function classTariff(net: Network, legs: Leg[], o: TariffOptions & { at?: number; service?: Service }): number {
	// A roundabout way across a short job can index very high: standard never asks more than maxShare of the value.
	const idx = Math.min(routeIndex(net, legs, o.km ?? 0, o), CLASS_RATE.maxShare / CLASS_RATE.share);
	return Math.max(1, Math.round(CLASS_RATE.share * (o.value ?? 0) * idx * (CLASS_RATE.service[o.service ?? 'standard'] ?? 1)));
}

/**
 * Door to door: waits, rides and handling at each change, by the timetable at a moment (weekday midday if none).
 * Economy cargo waits its turn at the freight door before each leg, as the engine holds it, and only then looks
 * for its train: on a railroad or a boat that can mean the one after (doorMinutes). Under the second balance its
 * service's own rules count too (boardTiming): trains economy passes up, a railroad held for priority.
 */
export function estimateMinutes(legs: Leg[], handling: number, at?: number, svc?: Service | boolean): number {
	// `true`: economy (as callers before the services had their own rules said it).
	const service = svc === true ? 'economy' : svc || undefined;
	const when = (m: number) => (at === undefined ? undefined : at + m * 60_000);
	let m = 0;
	legs.forEach((l, i) => {
		if (i > 0) m += handling;
		m += doorMinutes(l, service);
		const t = boardTiming(l, when(m), service);
		m += t.wait + t.ride;
	});
	return Math.round(m);
}

/**
 * The longest wait for a train a job's pay counts, on each leg: about an hourly railroad's or a slow subway's.
 * Where few trains call (three a day at Silver Hill) the usual wait is hours, and nobody pays for those.
 */
export const PAID_WAIT: Record<Mode, number> = { subway: 20, light: 20, bus: 20, commuter: 60, ferry: 60, walk: 0 };

/** The minutes a job is paid by: estimateMinutes at midday, with each wait held to PAID_WAIT. */
export function paidMinutes(legs: Leg[], handling: number): number {
	const over = legs.reduce((n, l) => n + Math.max(0, boardTiming(l, undefined).wait - PAID_WAIT[l.mode]), 0);
	return Math.round(estimateMinutes(legs, handling) - over);
}

export interface RiskAlert {
	effect: string;
	severity: number;
	routes: string[];
	lifecycle: string;
	/** Only particular trains, not the line (feed.Alert.trains). */
	trains?: boolean;
}

/** Chance the trip runs well over its estimate: each line's unreliability, live trouble, weather, and every change. */
export function riskFor(legs: Leg[], alerts: RiskAlert[] = [], weather: Weather = {}): number {
	let ok = 1;
	for (const l of legs) {
		const ids = legRouteIds(l);
		let r = legReliability(l);
		if (weather.snow) r -= SNOW_HIT[l.mode];
		for (const a of alerts) {
			// A late train is one of many; a cancelled one leaves a gap for whatever would have taken it.
			if (a.trains && a.effect !== 'CANCELLATION') continue;
			// Trouble on one of several routes sharing the track hurts only its share of the trains.
			const hit = ids.filter((id) => a.routes.includes(id)).length / ids.length;
			// Planned closures about to start count here only when the caller passed them (the Telegraph's second level).
			if (!hit) continue;
			if (a.effect === 'DELAY') r -= 0.04 * Math.max(1, a.severity / 3) * hit;
			if (a.effect === 'DETOUR') r -= (l.mode === 'bus' ? 0.1 : 0.03) * hit;
			// A cancelled sailing means waiting for the next boat, an hour or more.
			if (a.effect === 'CANCELLATION') r -= (l.mode === 'ferry' ? 0.2 : 0.05) * hit;
			if (a.effect === 'SHUTTLE' || a.effect === 'SUSPENSION') r -= 0.25 * hit;
		}
		ok *= Math.max(0.2, r);
	}
	ok *= 0.97 ** Math.max(0, legs.length - 1);
	return Math.min(0.95, Math.max(0.02, 1 - ok));
}

export function riskWord(r: number): string {
	return r < 0.15 ? 'Low risk' : r < 0.3 ? 'Some risk' : 'High risk';
}

/**
 * Up to four route options that are real alternatives: none is beaten on time, tariff and risk at once,
 * and each differs from the others in at least two of the three.
 */
export function options(
	net: Network,
	g: Graph,
	from: string,
	to: string,
	o: PlanOptions & TariffOptions & { alerts?: RiskAlert[]; weather?: Weather; all?: boolean } = {}
): RouteOption[] {
	const handling = o.handlingMinutes ?? 4;
	// Searches with different tastes: fastest, fewest changes, the cheap streetcar, the quick heavy
	// rail, Commuter Rail or not, and carts. The tariff then prices each by speed.
	const variants: PlanOptions[] = [
		{},
		{ transferPenalty: 25 },
		{ modeWeight: { subway: 1.9, commuter: 2.5 } },
		{ modeWeight: { light: 1.8 } },
		{ modeWeight: { commuter: 0.55 } },
		{ modeWeight: { commuter: 6 } },
		{ modeWeight: { walk: 0.6 } },
		// The slow, cheap ways round: by bus, by boat, or neither.
		{ modeWeight: { bus: 0.6, subway: 1.4 } },
		{ modeWeight: { ferry: 0.5 } },
		{ modeWeight: { bus: 3, ferry: 3 } }
	];
	const cands: RouteOption[] = [];
	const sigs = new Set<string>();
	const add = (legs: Leg[] | null) => {
		if (!legs || !legs.every(runnable)) return;
		// D or E over the same stretch is the same trip: any train on the shared track carries it.
		const sig = legs.map((l) => `${legRouteIds(l).sort().join('+')}:${l.from}:${l.to}`).join('/');
		if (sigs.has(sig)) return;
		sigs.add(sig);
		for (const service of ['standard', 'economy', 'priority'] as Service[]) cands.push(makeOption(net, legs, { ...o, handlingMinutes: handling, service }));
	};
	for (const v of variants) add(plan(net, g, from, to, { ...o, ...v }));
	// Alternatives that avoid the lines already used.
	const penalty = new Map<string, number>();
	for (let k = 0; k < 3; k++) {
		const legs = plan(net, g, from, to, { ...o, penalty });
		if (!legs) break;
		for (const l of legs) penalty.set(l.routeId, (penalty.get(l.routeId) ?? 1) * 1.9);
		add(legs);
	}

	// all: every way found, before the shortlist (the server's check on a way the app chose).
	return o.all ? cands : choose(cands);
}

export function makeOption(
	net: Network,
	legs: Leg[],
	o: TariffOptions & { handlingMinutes?: number; alerts?: RiskAlert[]; service?: Service; weather?: Weather; at?: number } = {}
): RouteOption {
	const service = o.service ?? 'standard';
	const handling = serviceHandling(o.handlingMinutes ?? 4, service);
	const rail = legs.filter((l) => l.routeId !== WALK);
	let minutes = estimateMinutes(legs, handling, o.at, service);
	if (o.weather?.snow) minutes += Math.round(legs.reduce((m, l) => m + l.minutes * SNOW_SLOW[l.mode], 0));
	let risk = riskFor(legs, o.alerts, o.weather);
	if (service === 'economy') risk = Math.min(0.95, risk + 0.03 * rail.length);
	if (service === 'priority') risk = Math.max(0.02, risk * 0.75);
	if (classRates() && o.value !== undefined) {
		// The class rate: priced from the job's value, the way and the hour, for every service alike. Priority's
		// surcharge over standard comes back only for trouble that began after the job was taken (movement.ts).
		const tariff = classTariff(net, legs, { ...o, service });
		const surcharge = service === 'priority' ? Math.max(0, tariff - classTariff(net, legs, { ...o, service: 'standard' })) : 0;
		return { service, legs, minutes, tariff, ...(surcharge ? { surcharge } : {}), transfers: legs.length - 1, risk, label: '' };
	}
	const base = tariffFor(net, legs, o) * Math.max(1, (o.crates ?? 0) / TARIFF_CRATES);
	const standard = Math.max(1, Math.round(base));
	// Priority loading: a share of the job's pay on top of the standard tariff (or, with no job to price it
	// by, the old rate), all of it paid back if the delivery misses full pay.
	const surcharge =
		service !== 'priority' ? 0 : o.pay !== undefined ? Math.max(PRIORITY_MIN, Math.round(o.pay * PRIORITY_SHARE)) : Math.round(base * SERVICE.priority.tariffMul + SERVICE.priority.extra) - standard;
	return {
		service,
		legs,
		minutes,
		tariff: service === 'priority' ? standard + surcharge : Math.max(1, Math.round(base * SERVICE[service].tariffMul + SERVICE[service].extra)),
		...(surcharge ? { surcharge } : {}),
		transfers: legs.length - 1,
		risk,
		label: ''
	};
}

/**
 * One plain sentence comparing an option with the others: what it saves, what it costs, and whether
 * it can still make the full-pay window.
 */
/**
 * What the minutes and tariff beside an option don't already say: only whether it's too slow for full pay, or
 * early enough for the bonus. Empty otherwise. (The measured chance of missing full pay follows on the card.)
 */
export function tradeoffWords(o: RouteOption, windowMin: number): string {
	const spare = Math.round(windowMin - o.minutes);
	if (spare < 0) return 'Too slow for full pay';
	if (spare >= windowMin * (1 - EARLY.within)) return 'Early enough for the bonus';
	return '';
}

/** A way the card can't recommend: it all but certainly misses full pay. */
export const HOPELESS = 0.95;

/**
 * Keep options that no other option beats on every count and that differ from each other in two ways. The
 * counts are minutes, tariff and safety: with `miss` (the job card's chance of missing full pay, one per
 * candidate, the figure its gauge shows) safety is that, in the gauge's whole percents, and a way all but sure to
 * miss full pay is left off while any other is offered. Without it (no job, so no window), the planner's risk.
 */
export function choose(cands: RouteOption[], miss?: number[]): RouteOption[] {
	const raw = new Map(cands.map((c, i) => [c, miss ? miss[i] : c.risk]));
	const safety = (c: RouteOption) => (miss ? Math.round(raw.get(c)! * 100) / 100 : c.risk);
	const hopeful = miss ? cands.filter((c) => raw.get(c)! <= HOPELESS) : cands;
	const pool = hopeful.length ? hopeful : cands;
	const better = (a: RouteOption, b: RouteOption) =>
		a.minutes <= b.minutes &&
		a.tariff <= b.tariff &&
		safety(a) <= safety(b) + 0.005 &&
		(a.minutes < b.minutes || a.tariff < b.tariff || safety(a) < safety(b) - 0.005);
	const front = pool.filter((c) => !pool.some((d) => d !== c && better(d, c)));
	front.sort((a, b) => a.minutes - b.minutes);
	const distinct = (a: RouteOption, b: RouteOption) =>
		Number(Math.abs(a.minutes - b.minutes) >= 3) + Number(Math.abs(a.tariff - b.tariff) >= 2) + Number(Math.abs(safety(a) - safety(b)) >= 0.03) >= 2;
	const out: RouteOption[] = [];
	for (const c of front) if (out.every((x) => distinct(x, c)) && out.length < 4) out.push(c);
	return labelOptions(out, miss ? out.map((c) => raw.get(c)!) : undefined);
}

/**
 * Name what each option on a shortlist wins on: fastest, cheapest, safest, fewest changes. Run once the
 * minutes are final (loads that take more than one train, the last trains), so a tag never lands on a slower
 * way. Safest goes by `miss` where given (the job card's chance of missing full pay, one per option, the same
 * figure its gauge shows), else by `risk`; it is only named where the options differ on it.
 */
export function labelOptions(out: RouteOption[], miss?: number[]): RouteOption[] {
	if (!out.length) return out;
	// As the gauge shows it: whole percents.
	const safety = out.map((r, i) => (miss ? Math.round(miss[i] * 100) : r.risk));
	const fastest = Math.min(...out.map((r) => r.minutes));
	const cheapest = Math.min(...out.map((r) => r.tariff));
	const safest = Math.min(...safety);
	const spread = Math.max(...safety) > safest || !miss;
	const fewest = Math.min(...out.map((r) => r.transfers));
	out.forEach((r, i) => {
		const tags: string[] = [];
		if (r.minutes === fastest) tags.push('Fastest');
		if (r.tariff === cheapest) tags.push('Cheapest');
		if (spread && safety[i] === safest) tags.push('Safest');
		if (r.transfers === fewest && out.length > 1 && new Set(out.map((x) => x.transfers)).size > 1) tags.push('fewest changes');
		const svc = SERVICE[r.service ?? 'standard'].name;
		const t = tags.join(', ').toLowerCase();
		r.label = t ? `${svc}: ${t}` : svc;
	});
	return out;
}
