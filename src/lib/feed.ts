// MBTA feed normalisation shared by the app and the Cloudflare Dispatcher.
// Pure functions only: no Svelte runes, no browser APIs, so the Worker can bundle this file as is.
import type { Contract } from './game/engine/types';

export interface Carriage {
	label: string;
	occupancy: string | null;
	pct: number | null;
}
export interface Vehicle {
	id: string;
	label: string;
	routeId: string;
	direction: number;
	lat: number;
	lon: number;
	bearing: number;
	status: 'STOPPED_AT' | 'INCOMING_AT' | 'IN_TRANSIT_TO';
	stop: string | null; // parent station id
	prevStop: string | null; // last different parent station we saw it at
	headsign: string;
	tripId: string | null;
	updatedAt: number;
	carriages: Carriage[];
	occupancy: string | null;
	/** Set on boats placed from the published timetable because none report a live position. */
	source?: 'timetable';
	/** When it was first seen past prevStop (ms): it left there no later than this. */
	leftAt?: number;
	/**
	 * The stations its trip is next predicted to reach, in order, with when (ms): from the agency's own predictions,
	 * at most ARRIVALS_MAX of them within ARRIVALS_AHEAD_MS. For estimates and words only: the engine never reads them.
	 */
	arrivals?: [string, number][];
	/** Stations its trip is predicted to run through without calling (SKIPPED). The engine reads these (movement.ts). */
	skips?: string[];
	/**
	 * Stations ahead on its line that its own list of stops leaves out (missesOf): an express's, or those past the end
	 * of a short run. An empty list says it calls at every one; absent, its stops aren't known. The engine reads these.
	 */
	misses?: string[];
}
export interface Alert {
	id: string;
	header: string;
	short: string;
	effect: string;
	severity: number;
	cause: string;
	lifecycle: string;
	routes: string[];
	stops: string[]; // parent station ids
	facility: boolean;
	updatedAt: number;
	/** Individual trips named by the alert (a cancelled sailing, say). */
	trips?: string[];
	/** Only particular trains are affected (a late 9:05, say), not their line: told, but no trouble for the line. */
	trains?: boolean;
	/**
	 * Of `stops`, those at the ends of a stopped stretch: the alert stops only boarding or only alighting there,
	 * because trains from the open side still run in and turn back.
	 */
	ends?: string[];
	/**
	 * The replacement buses running in place of the trains, from the MBTA's own shuttle timetable: the stations
	 * they call at, in order, and how long they take. Added by the Dispatcher; absent where none are scheduled.
	 */
	shuttle?: ShuttleRun[];
}

/** One way a replacement bus runs: stations in order, minutes between each pair, and how often it comes. */
export interface ShuttleRun {
	stops: string[];
	hops: number[];
	headway: number;
}

/** The subset of the network the normalisers need. `Network` from network.svelte.ts satisfies it. */
export interface FeedNet {
	routes: { id: string; mode?: string; seasonal?: boolean }[];
	stations: Record<string, { lat: number; lon: number; routes: string[] }>;
	childToParent: Record<string, string>;
	passThrough?: Record<string, string>;
	patterns?: { routeId: string; direction: number; headsign: string; stops: string[] }[];
}

interface Res {
	id: string;
	type: string;
	attributes: Record<string, any>;
	relationships?: Record<string, { data: { id: string; type: string } | { id: string; type: string }[] | null }>;
}
export interface FeedDoc {
	data: Res[];
	included?: Res[];
}

/** Query parameters used for the vehicles request, shared so app and server ask for the same thing. */
export const VEHICLE_PARAMS: Record<string, string> = {
	'filter[route_type]': '0,1,2',
	include: 'trip',
	'fields[vehicle]':
		'label,latitude,longitude,bearing,current_status,direction_id,updated_at,carriages,occupancy_status',
	'fields[trip]': 'headsign'
};

/**
 * The vehicles request for a loaded network: one call naming every route on it, so the chosen buses
 * come along without the other local buses. Without a network, the rail-only request.
 */
export function vehicleParams(net: FeedNet | null): Record<string, string> {
	if (!net?.routes.length) return VEHICLE_PARAMS;
	const { 'filter[route_type]': _, ...rest } = VEHICLE_PARAMS;
	return { ...rest, 'filter[route]': net.routes.map((r) => r.id).join(',') };
}
/**
 * Every alert, with when it's in force: what's on now, and what starts within the next few hours (planned
 * closures, which a company with the Telegraph's second level plans around). Ones further off are dropped.
 */
export const ALERT_PARAMS: Record<string, string> = {
	'filter[activity]': 'ALL',
	'fields[alert]': 'header,short_header,effect,severity,cause,lifecycle,informed_entity,updated_at,active_period'
};
/** How far ahead a planned closure counts. */
export const UPCOMING_HOURS = 6;

// ---------- predictions ----------

/**
 * How many of a vehicle's next predicted arrivals are served, and how far ahead: the next three stations (about
 * 6 minutes of subway, longer on a railroad) cost about 2 KB on Boston's gzipped /live and 5 KB on New York's.
 */
export const ARRIVALS_MAX = 3;
export const ARRIVALS_AHEAD_MS = 30 * 60_000;
/** Predicted arrivals this far in the past still count: the train may be pulling in. */
const ARRIVALS_BEHIND_MS = 60_000;

type Patterns = NonNullable<FeedNet['patterns']>;
const patternsByWay = new WeakMap<Patterns, Map<string, Patterns>>();
/** A line's patterns one way, sorted out once per network. */
function patternsOf(all: Patterns, routeId: string, direction: number): Patterns {
	let by = patternsByWay.get(all);
	if (!by) {
		by = new Map();
		for (const p of all) (by.get(`${p.routeId}|${p.direction}`) ?? by.set(`${p.routeId}|${p.direction}`, []).get(`${p.routeId}|${p.direction}`)!).push(p);
		patternsByWay.set(all, by);
	}
	return by.get(`${routeId}|${direction}`) ?? [];
}

/**
 * The stations ahead of a train, on the patterns of its line it might be running, that its own list of stops leaves
 * out. Lines whose expresses and locals share a name and a destination (New York's A and F, a Commuter Rail express)
 * can't be told apart any other way, and cargo was loaded on trains that ran past its station (audit, 24 Dec).
 * `stops` is the trip's list from here on, skipped stops included; `toEnd` when the list is known to run to the end of
 * the trip, so stations past its last stop are missed too. A null is a stop the network doesn't know (the MTA lists some
 * timing points): it could be any station between its neighbours, so none of those is called missed.
 */
export function missesOf(net: FeedNet, v: Pick<Vehicle, 'routeId' | 'direction' | 'headsign' | 'stop'>, stops: (string | null)[], toEnd: boolean): string[] | undefined {
	const listed = new Set(stops.filter((x): x is string => !!x));
	if (!net.patterns || listed.size < (toEnd ? 1 : 2)) return undefined;
	const all = patternsOf(net.patterns, v.routeId, v.direction);
	// Its destination names its branch, as the engine reads it (vehicleServes); one no pattern has could be any of them.
	const named = all.filter((p) => p.headsign === v.headsign);
	const out = new Set<string>();
	for (const p of named.length ? named : all) {
		let from = v.stop ? p.stops.indexOf(v.stop) : -1;
		if (from < 0) from = p.stops.findIndex((x) => listed.has(x));
		if (from < 0) continue;
		let end = p.stops.length;
		if (!toEnd) while (end > 0 && !listed.has(p.stops[end - 1])) end--;
		// Each unknown stop, as the stretch of this pattern between the nearest stops listed either side of it.
		const on = stops.map((x) => (x ? p.stops.indexOf(x) : -1));
		const unsure = stops.flatMap((x, k) => (x ? [] : [[on.slice(0, k).findLast((i) => i >= 0) ?? -1, on.slice(k + 1).find((i) => i >= 0) ?? p.stops.length]]));
		for (let i = from + 1; i < end; i++) if (!listed.has(p.stops[i]) && !unsure.some(([a, b]) => i > a && i < b)) out.add(p.stops[i]);
	}
	return [...out];
}

/** The predictions request: one call for the rail and boat routes on the network (buses are left out). */
export function predictionParams(net: FeedNet): Record<string, string> | null {
	const routes = net.routes.filter((r) => r.mode === 'subway' || r.mode === 'light' || r.mode === 'commuter' || r.mode === 'ferry').map((r) => r.id);
	if (!routes.length) return null;
	return { 'filter[route]': routes.join(','), 'fields[prediction]': 'arrival_time,departure_time,schedule_relationship' };
}

/**
 * One trip's stop-by-stop predictions, already in order, as a vehicle's `arrivals` and `skips`: parent stations,
 * the same station twice in a row once, only the next few, and the skipped stations apart.
 */
export function arrivalsOf(stops: { station: string | null; at?: number; until?: number; skipped?: boolean }[], now: number): Pick<Vehicle, 'arrivals' | 'skips'> {
	const arrivals: [string, number][] = [];
	const skips: string[] = [];
	// The first stop to come at a platform no station is known for (a terminal's track): better no arrivals than a
	// train said to have left the station it stands at.
	let unknownFirst = false;
	for (const x of stops) {
		if (x.skipped) {
			if (x.station && !skips.includes(x.station)) skips.push(x.station);
			continue;
		}
		// Arrived a while ago but not yet gone (`until`, its departure) still counts: it is standing there.
		if (x.at === undefined || !Number.isFinite(x.at) || Math.max(x.at, x.until ?? 0) < now - ARRIVALS_BEHIND_MS || x.at > now + ARRIVALS_AHEAD_MS) continue;
		if (!x.station) {
			if (!arrivals.length) unknownFirst = true;
			continue;
		}
		if (unknownFirst || arrivals.length >= ARRIVALS_MAX) continue;
		if (arrivals.at(-1)?.[0] === x.station) continue;
		arrivals.push([x.station, x.at]);
	}
	return { ...(arrivals.length ? { arrivals } : {}), ...(skips.length ? { skips } : {}) };
}

/**
 * The MBTA's predictions laid on the vehicles they belong to (in place): each vehicle's next arrivals and the stations
 * its trip skips. Only predictions for the trip the vehicle is running now count, not the one it starts next.
 * Cancelled stops are left out; a vehicle with none keeps no `arrivals` or `skips`. Platforms the network doesn't map
 * (terminal and railroad tracks, "Alewife-02", "NEC-2287-03") are looked up in `parents`; the ids still unknown are
 * returned, for the caller to look up (stopParents).
 */
export function attachPredictions(vehicles: Record<string, Vehicle>, doc: FeedDoc, net: FeedNet, now: number, parents: Record<string, string> = {}): string[] {
	const by = new Map<string, { station: string | null; at?: number; until?: number; skipped?: boolean }[]>();
	const unknown = new Set<string>();
	for (const p of doc.data) {
		if (p.type !== 'prediction') continue;
		const vid = rel(p, 'vehicle');
		const v = vid ? vehicles[vid] : undefined;
		if (!v || (v.tripId && rel(p, 'trip') !== v.tripId)) continue;
		const a = p.attributes;
		if (a.schedule_relationship === 'CANCELLED') continue;
		const t = Date.parse(a.arrival_time ?? a.departure_time ?? '');
		const until = Date.parse(a.departure_time ?? '');
		const list = by.get(v.id) ?? [];
		const stop = rel(p, 'stop');
		const station = parentOfStop(net, stop) ?? (stop ? (parents[stop] ?? null) : null);
		if (!station && stop) unknown.add(stop);
		list.push({
			station,
			...(Number.isFinite(t) ? { at: t } : {}),
			...(Number.isFinite(until) ? { until } : {}),
			...(a.schedule_relationship === 'SKIPPED' ? { skipped: true } : {})
		});
		by.set(v.id, list);
	}
	const railroads = new Set(net.routes.filter((r) => r.mode === 'commuter').map((r) => r.id));
	for (const v of Object.values(vehicles)) {
		delete v.arrivals;
		delete v.skips;
		delete v.misses;
		const list = by.get(v.id);
		if (!list) continue;
		// In the order the train reaches them; skipped stops carry no time and only go to `skips`.
		Object.assign(v, arrivalsOf(list.sort((a, b) => (a.at ?? 0) - (b.at ?? 0)), now));
		// Only the Commuter Rail has expresses. Its predictions may stop short of the trip's end, so nothing is read into that.
		const misses = railroads.has(v.routeId) ? missesOf(net, v, list.map((x) => x.station), false) : undefined;
		if (misses) v.misses = misses;
	}
	return [...unknown];
}

/** Parent stations of platforms the network doesn't know (a /stops answer): child id -> station, where it has one. */
export function stopParents(doc: FeedDoc, net: FeedNet): Record<string, string> {
	const out: Record<string, string> = {};
	for (const r of doc.data) {
		const parent = rel(r, 'parent_station');
		if (parent && net.stations[parent]) out[r.id] = parent;
	}
	return out;
}

/**
 * When the predictions couldn't be fetched this time: each vehicle keeps what it had, if it is on the same trip,
 * less the arrivals now behind it.
 */
export function keepPredictions(vehicles: Record<string, Vehicle>, prev: Record<string, Vehicle>, now: number): void {
	for (const v of Object.values(vehicles)) {
		const p = prev[v.id];
		delete v.arrivals;
		delete v.skips;
		delete v.misses;
		if (!p || p.tripId !== v.tripId) continue;
		const arrivals = p.arrivals?.filter(([, t]) => t >= now - ARRIVALS_BEHIND_MS);
		if (arrivals?.length) v.arrivals = arrivals;
		if (p.skips?.length) v.skips = p.skips;
		if (p.misses) v.misses = p.misses;
	}
}

function rel(r: Res, name: string): string | null {
	const d = r.relationships?.[name]?.data;
	if (!d || Array.isArray(d)) return null;
	return d.id;
}

export function parentOfStop(net: FeedNet, stopId: string | null | undefined): string | null {
	if (!stopId) return null;
	return net.childToParent[stopId] ?? (net.stations[stopId] ? stopId : null);
}

function nearest(net: FeedNet, lat: number, lon: number, routeId: string): string | null {
	let best: string | null = null;
	let bestD = Infinity;
	const k = Math.cos((lat * Math.PI) / 180);
	for (const [id, s] of Object.entries(net.stations)) {
		if (!s.routes.includes(routeId)) continue;
		const d = (s.lat - lat) ** 2 + ((s.lon - lon) * k) ** 2;
		if (d < bestD) {
			bestD = d;
			best = id;
		}
	}
	return best;
}

/** When a vehicle seen at `stop` at `seenAt` left its last station: now if it has just moved on, else as before. */
export function leftAtOf(p: Pick<Vehicle, 'stop' | 'leftAt'> | undefined, stop: string | null, seenAt: number): number | undefined {
	return p && p.stop !== stop ? seenAt : p?.leftAt;
}

/** Vehicles keyed by id, with parent stations and `prevStop` carried over from the previous snapshot. */
export function normalizeVehicles(doc: FeedDoc, net: FeedNet, prev: Record<string, Vehicle>): Record<string, Vehicle> {
	const routeIds = new Set(net.routes.map((r) => r.id));
	const trips = new Map<string, Res>();
	for (const r of doc.included ?? []) if (r.type === 'trip') trips.set(r.id, r);
	const next: Record<string, Vehicle> = {};
	const now = Date.now();
	for (const v of doc.data) {
		const a = v.attributes;
		const routeId = rel(v, 'route');
		if (!routeId || !routeIds.has(routeId)) continue;
		// A train that hasn't reported for a quarter of an hour has finished for the night or lost its signal.
		if (a.updated_at && now - Date.parse(a.updated_at) > 15 * 60_000) continue;
		const tripId = rel(v, 'trip');
		const rawStop = rel(v, 'stop');
		let stop = parentOfStop(net, rawStop);
		let status = a.current_status;
		// A bus at a kerbside stop the network skips is on its way to the next kept station.
		const via = rawStop ? net.passThrough?.[`${routeId}|${rawStop}`] : undefined;
		if (!stop && via) {
			stop = via;
			status = 'IN_TRANSIT_TO';
		}
		if (!stop && a.latitude) stop = nearest(net, a.latitude, a.longitude, routeId);
		const p = prev[v.id];
		next[v.id] = {
			id: v.id,
			label: a.label,
			routeId,
			direction: a.direction_id,
			lat: a.latitude,
			lon: a.longitude,
			bearing: a.bearing ?? 0,
			status,
			stop,
			prevStop: p ? (p.stop !== stop ? p.stop : p.prevStop) : null,
			...(leftAtOf(p, stop, Date.parse(a.updated_at)) !== undefined ? { leftAt: leftAtOf(p, stop, Date.parse(a.updated_at)) } : {}),
			headsign: (tripId && trips.get(tripId)?.attributes.headsign) || p?.headsign || '',
			tripId,
			updatedAt: Date.parse(a.updated_at),
			// Only the cars that say how full they are: the rest report "no data" and tell nobody anything.
			carriages: (a.carriages ?? [])
				.map((c: any) => ({
					label: c.label,
					occupancy: c.occupancy_status && c.occupancy_status !== 'NO_DATA_AVAILABLE' ? c.occupancy_status : null,
					pct: c.occupancy_percentage ?? null
				}))
				.filter((c: Carriage) => c.pct !== null || c.occupancy !== null),
			occupancy: a.occupancy_status
		};
	}
	return next;
}

/** An alert naming more trains than this is trouble on their line, whatever it says of each. */
export const TRAINS_MOST = 3;

export function normalizeAlerts(doc: FeedDoc, net: FeedNet, now = Date.now()): Alert[] {
	const routeIds = new Set(net.routes.map((r) => r.id));
	const out: Alert[] = [];
	for (const al of doc.data) {
		const a = al.attributes;
		// In force now, about to be, or neither (then left out). Without periods, as the feed says.
		let lifecycle: string = a.lifecycle;
		const periods = (a.active_period ?? []) as { start?: string | null; end?: string | null }[];
		if (periods.length) {
			const span = periods.map((p) => ({ start: p.start ? Date.parse(p.start) : -Infinity, end: p.end ? Date.parse(p.end) : Infinity }));
			if (span.some((p) => p.start <= now && now < p.end)) lifecycle = lifecycle === 'UPCOMING' ? 'NEW' : lifecycle;
			else if (span.some((p) => p.start > now && p.start - now < UPCOMING_HOURS * 3600_000)) lifecycle = 'UPCOMING';
			else continue;
		}
		const routes = new Set<string>();
		const stops = new Set<string>();
		let facility = false;
		let line = false;
		const trips = new Set<string>();
		const ends = new Set<string>();
		const stopping = a.effect === 'SUSPENSION' || a.effect === 'SHUTTLE';
		for (const e of a.informed_entity ?? []) {
			if (e.route && routeIds.has(e.route)) routes.add(e.route);
			if (e.trip && e.route && routeIds.has(e.route)) trips.add(e.trip);
			else if (e.route) line = true;
			const p = e.stop ? parentOfStop(net, e.stop) : null;
			if (p) stops.add(p);
			if (p && stopping && Array.isArray(e.activities) && (!e.activities.includes('BOARD') || !e.activities.includes('EXIT'))) ends.add(p);
			if (e.facility) facility = true;
		}
		if (!routes.size && !stops.size) continue;
		out.push({
			id: al.id,
			header: a.header,
			short: a.short_header || a.header,
			effect: a.effect,
			severity: a.severity ?? 0,
			cause: a.cause,
			lifecycle,
			routes: [...routes],
			stops: [...stops],
			facility,
			updatedAt: Date.parse(a.updated_at),
			...(trips.size ? { trips: [...trips] } : {}),
			// A day's sailings called off name every trip too, as a suspension: that is the line's.
			...(trips.size && trips.size <= TRAINS_MOST && !line && !stopping ? { trains: true } : {}),
			...(ends.size ? { ends: [...ends] } : {})
		});
	}
	out.sort((a, b) => b.severity - a.severity);
	return out;
}

/** The /live snapshot the Dispatcher serves. */
export interface LiveSnapshot {
	at: number; // when vehicles were fetched
	alertsAt: number;
	vehicles: Vehicle[];
	alerts: Alert[];
	/** Today's ferry sailings in brief, so clients know which boats run and until when. */
	ferries?: FerryService | null;
	/** The live and rescue jobs the server will honour right now: the app shows these and no others. */
	offers?: { live: Contract[]; rescues: Contract[] };
	/** Fingerprints of the network and timetable files the server plans with (the site's data.json). */
	data?: DataPrint;
	/** Lines with no live data just now, their feed being down or frozen: having no trains here says nothing about them. */
	silent?: string[];
}

/** A line whose feed has said nothing new for this long has no live data. */
export const SILENT_MS = 2 * 60_000;
/** The MBTA's own vehicles are given a little longer, some kinds reporting less often than others. */
const QUIET_MS = 3 * 60_000;
/** Fewer reporting than this say too little: a kind of service may just have next to nothing out. */
const ENOUGH_TO_JUDGE = 5;
/**
 * The lines the MBTA's trains have gone quiet on. Its answer doesn't say when it was made, but its vehicles say when
 * they last reported, and each kind (subway, light rail, Commuter Rail, buses, boats) reports through a system of its
 * own, several times a minute between them. A kind with a few out and not one report in QUIET_MS has frozen, and has until one
 * of them reports: its old trains drop out of the feed after a while (normalizeVehicles). `was` is the last answer.
 */
export function silentLines(vehicles: Vehicle[], routes: { id: string; mode: string }[], nowMs: number, was: string[] = []): string[] {
	const mode = new Map(routes.map((r) => [r.id, r.mode]));
	const kinds = new Map<string, { n: number; newest: number }>();
	for (const v of vehicles) {
		const m = mode.get(v.routeId);
		if (!m || v.source) continue;
		const k = kinds.get(m) ?? { n: 0, newest: 0 };
		kinds.set(m, { n: k.n + 1, newest: Math.max(k.newest, v.updatedAt) });
	}
	return routes.filter((r) => {
		const k = kinds.get(r.mode);
		if (k && nowMs - k.newest <= QUIET_MS) return false;
		return was.includes(r.id) || (!!k && k.n >= ENOUGH_TO_JUDGE);
	}).map((r) => r.id);
}

/** Which version of a city's network and timetable files: short content hashes, as in the site's data.json. */
export interface DataPrint {
	network: string;
	schedule: string;
}

// ---------- replacement buses ----------

/** Rail routes stopped by an alert in force now: where replacement buses may be running. */
export function shuttledRoutes(alerts: Alert[], net: FeedNet): string[] {
	const rail = new Set(net.routes.filter((r) => r.mode === 'subway' || r.mode === 'light' || r.mode === 'commuter').map((r) => r.id));
	const out = new Set<string>();
	for (const a of alerts) {
		if (a.lifecycle === 'UPCOMING' || (a.effect !== 'SUSPENSION' && a.effect !== 'SHUTTLE')) continue;
		for (const r of a.routes) if (rail.has(r)) out.add(r);
	}
	return [...out].sort();
}

/** The clock in Boston as the MBTA's schedule filter writes it: past midnight counts on from 24:00 until the service day turns. */
function scheduleClock(t: number): string {
	const parts = new Intl.DateTimeFormat('en-US', { timeZone: 'America/New_York', hour: 'numeric', minute: 'numeric', hourCycle: 'h23' }).formatToParts(new Date(t));
	let h = Number(parts.find((p) => p.type === 'hour')?.value ?? 0);
	const m = Number(parts.find((p) => p.type === 'minute')?.value ?? 0);
	if (h < 4) h += 24;
	return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`;
}

/** The next hour and a half of replacement-bus calls on these routes, with where each stop is. */
export function shuttleParams(routeIds: string[], now: number): Record<string, string> {
	const from = scheduleClock(now - 20 * 60_000);
	const to = scheduleClock(now + 90 * 60_000);
	return {
		'filter[route]': routeIds.join(','),
		'filter[date]': serviceDayOf(now),
		'filter[min_time]': from,
		// Past the end of the service day the clock starts again from 04:00: stop at the day's end instead.
		'filter[max_time]': to < from ? '27:59' : to,
		include: 'stop',
		'fields[stop]': 'latitude,longitude'
	};
}

const median = (xs: number[]) => {
	const v = [...xs].sort((a, b) => a - b);
	return v.length ? v[Math.floor(v.length / 2)] : 0;
};

/**
 * Replacement-bus timetable rows as runs between the network's stations. The buses stop at the kerb, so each
 * stop is matched to its station, or else to the nearest rail station within a few hundred metres (Haymarket
 * for the stop on Surface Road); stops near none are passed by. Each distinct calling pattern is one run, with
 * the typical minutes between its stations and the typical gap between buses.
 */
export function normalizeShuttles(doc: FeedDoc, net: FeedNet): ShuttleRun[] {
	const where = new Map<string, { lat: number; lon: number }>();
	for (const r of doc.included ?? []) if (r.type === 'stop') where.set(r.id, { lat: r.attributes.latitude, lon: r.attributes.longitude });
	const rail = new Set(net.routes.filter((r) => r.mode === 'subway' || r.mode === 'light' || r.mode === 'commuter').map((r) => r.id));
	const railStations = Object.entries(net.stations).filter(([, s]) => s.routes.some((r) => rail.has(r)));
	const snapped = new Map<string, string | null>();
	const stationOf = (stop: string): string | null => {
		if (snapped.has(stop)) return snapped.get(stop)!;
		let id = parentOfStop(net, stop);
		if (!id || !net.stations[id]) {
			id = null;
			const p = where.get(stop);
			if (p) {
				let best = 0.45; // km
				for (const [sid, s] of railStations) {
					const d = haversine(p.lat, p.lon, s.lat, s.lon);
					if (d < best) {
						best = d;
						id = sid;
					}
				}
			}
		}
		snapped.set(stop, id);
		return id;
	};
	const trips = new Map<string, { seq: number; stop: string; t: number }[]>();
	for (const s of doc.data) {
		const trip = rel(s, 'trip');
		const stop = rel(s, 'stop');
		const a = s.attributes;
		const t = Date.parse(a.departure_time ?? a.arrival_time);
		const station = stop ? stationOf(stop) : null;
		if (!trip || !station || !Number.isFinite(t)) continue;
		const list = trips.get(trip) ?? [];
		list.push({ seq: a.stop_sequence ?? list.length, stop: station, t });
		trips.set(trip, list);
	}
	const patterns = new Map<string, { stops: string[]; hops: number[][]; starts: number[] }>();
	for (const rows of trips.values()) {
		rows.sort((a, b) => a.seq - b.seq);
		const calls: { stop: string; t: number }[] = [];
		for (const r of rows) if (calls[calls.length - 1]?.stop !== r.stop) calls.push(r);
		if (calls.length < 2) continue;
		const key = calls.map((c) => c.stop).join('>');
		const p = patterns.get(key) ?? { stops: calls.map((c) => c.stop), hops: calls.slice(1).map(() => []), starts: [] };
		calls.slice(1).forEach((c, i) => {
			const m = (c.t - calls[i].t) / 60_000;
			if (m >= 0 && m < 90) p.hops[i].push(m);
		});
		p.starts.push(calls[0].t);
		patterns.set(key, p);
	}
	const out: ShuttleRun[] = [];
	for (const p of patterns.values()) {
		// A trip or two caught at the edge of the window isn't a service to plan on.
		if (p.starts.length < 2 || p.hops.some((h) => !h.length)) continue;
		const starts = [...new Set(p.starts)].sort((a, b) => a - b);
		const gaps = starts.slice(1).map((t, i) => (t - starts[i]) / 60_000);
		out.push({ stops: p.stops, hops: p.hops.map((h) => Math.max(1, Math.round(median(h)))), headway: Math.max(2, Math.round(median(gaps) || 15)) });
	}
	return out.sort((a, b) => a.stops.join().localeCompare(b.stops.join()));
}

/** Every replacement-bus run named by alerts in force now, each once. */
export function shuttlesOf(alerts: { lifecycle: string; shuttle?: ShuttleRun[] }[]): ShuttleRun[] {
	const seen = new Map<string, ShuttleRun>();
	for (const a of alerts) {
		if (a.lifecycle === 'UPCOMING') continue;
		for (const r of a.shuttle ?? []) seen.set(r.stops.join('>'), r);
	}
	return [...seen.values()];
}

function haversine(lat1: number, lon1: number, lat2: number, lon2: number): number {
	const R = 6371;
	const dLat = ((lat2 - lat1) * Math.PI) / 180;
	const dLon = ((lon2 - lon1) * Math.PI) / 180;
	const a = Math.sin(dLat / 2) ** 2 + Math.cos((lat1 * Math.PI) / 180) * Math.cos((lat2 * Math.PI) / 180) * Math.sin(dLon / 2) ** 2;
	return 2 * R * Math.asin(Math.sqrt(a));
}

// ---------- timetabled boats ----------

/** One scheduled sailing: its landings in order, with arrival and departure times (epoch ms). */
export interface Sailing {
	tripId: string;
	routeId: string;
	direction: number;
	headsign: string;
	stops: string[];
	arr: number[];
	dep: number[];
}
export interface Timetable {
	day: string; // service day, YYYY-MM-DD
	fetchedAt: number;
	routes: string[]; // routes asked about
	sailings: Sailing[];
}
/** Which ferry routes sail today, and their first and last departures (epoch ms). */
export interface FerryService {
	day: string;
	first: Record<string, number>;
	last: Record<string, number>;
}

/** Routes whose vehicles may not report positions: run from the timetable when none do. */
export const timetabledRoutes = (net: FeedNet) => net.routes.filter((r) => r.mode === 'ferry').map((r) => r.id);

/** Boston service day: boats after midnight still belong to yesterday until 3 am. */
export function serviceDayOf(now: number): string {
	return new Intl.DateTimeFormat('en-CA', { timeZone: 'America/New_York', year: 'numeric', month: '2-digit', day: '2-digit' }).format(
		new Date(now - 4 * 3600_000)
	);
}

export function timetableParams(routeIds: string[], day: string): Record<string, string> {
	return {
		'filter[route]': routeIds.join(','),
		'filter[date]': day,
		// No fields[schedule]: the trip, stop and route relationships must come back with each row.
		include: 'trip',
		'fields[trip]': 'headsign'
	};
}

export function normalizeTimetable(doc: FeedDoc, net: FeedNet, day: string, routes: string[], now: number): Timetable {
	const trips = new Map<string, Res>();
	for (const r of doc.included ?? []) if (r.type === 'trip') trips.set(r.id, r);
	const rows = new Map<string, { routeId: string; direction: number; seq: number; stop: string; arr: number; dep: number }[]>();
	for (const s of doc.data) {
		const tripId = rel(s, 'trip');
		const routeId = rel(s, 'route');
		const stop = parentOfStop(net, rel(s, 'stop'));
		const a = s.attributes;
		const arr = Date.parse(a.arrival_time ?? a.departure_time);
		const dep = Date.parse(a.departure_time ?? a.arrival_time);
		if (!tripId || !routeId || !stop || !Number.isFinite(arr) || !Number.isFinite(dep)) continue;
		const list = rows.get(tripId) ?? [];
		list.push({ routeId, direction: a.direction_id ?? 0, seq: a.stop_sequence ?? list.length, stop, arr, dep });
		rows.set(tripId, list);
	}
	const sailings: Sailing[] = [];
	for (const [tripId, list] of rows) {
		list.sort((x, y) => x.seq - y.seq);
		const kept = list.filter((r, i) => i === 0 || r.stop !== list[i - 1].stop);
		if (kept.length < 2) continue;
		sailings.push({
			tripId,
			routeId: kept[0].routeId,
			direction: kept[0].direction,
			headsign: trips.get(tripId)?.attributes.headsign ?? '',
			stops: kept.map((r) => r.stop),
			arr: kept.map((r) => r.arr),
			dep: kept.map((r) => r.dep)
		});
	}
	sailings.sort((a, b) => a.dep[0] - b.dep[0]);
	return { day, fetchedAt: now, routes, sailings };
}

export function ferryService(tt: Timetable | null): FerryService | null {
	if (!tt) return null;
	const first: Record<string, number> = {};
	const last: Record<string, number> = {};
	for (const s of tt.sailings) {
		first[s.routeId] = Math.min(first[s.routeId] ?? Infinity, s.dep[0]);
		last[s.routeId] = Math.max(last[s.routeId] ?? 0, s.dep[s.dep.length - 2]);
	}
	return { day: tt.day, first, last };
}

/** "7:40 am", Boston time: how a timetabled boat is named. */
export function clockWords(ms: number): string {
	const parts = new Intl.DateTimeFormat('en-US', { timeZone: 'America/New_York', hour: 'numeric', minute: '2-digit', hourCycle: 'h23' }).formatToParts(new Date(ms));
	const h = Number(parts.find((p) => p.type === 'hour')?.value ?? 0) % 24;
	const m = parts.find((p) => p.type === 'minute')?.value ?? '00';
	return `${h % 12 || 12}:${m} ${h < 12 ? 'am' : 'pm'}`;
}

/** Minutes a boat waits at its first landing before sailing, and at least at every other landing. */
const BOARDING_MIN = 10;
const CALL_MIN = 2;

/**
 * Boats placed where the timetable says they are, for routes with no live vehicle in `live`. Each is
 * stopped at a landing (loading) or on its way to the next one, so the game catches them exactly as it
 * catches a reporting train. Sailings cancelled or suspended by an alert are left out.
 */
export function timetableVehicles(tt: Timetable | null, net: FeedNet, now: number, live: Vehicle[], alerts: Alert[] = []): Vehicle[] {
	if (!tt) return [];
	const reporting = new Set(live.map((v) => v.routeId));
	const cancelled = new Set<string>();
	const suspended = new Set<string>();
	for (const a of alerts) {
		if (a.lifecycle === 'UPCOMING') continue;
		if (a.effect === 'CANCELLATION') a.trips?.forEach((t) => cancelled.add(t));
		if (a.effect === 'SUSPENSION' || (a.effect === 'CANCELLATION' && !a.trips?.length && !a.stops.length)) a.routes.forEach((r) => suspended.add(r));
	}
	const out: Vehicle[] = [];
	for (const s of tt.sailings) {
		if (reporting.has(s.routeId) || suspended.has(s.routeId) || cancelled.has(s.tripId)) continue;
		const n = s.stops.length;
		if (now < s.dep[0] - BOARDING_MIN * 60_000 || now > s.arr[n - 1] + CALL_MIN * 60_000) continue;
		let k = 0;
		let stopped = false;
		for (let i = 0; i < n; i++) {
			const from = i === 0 ? s.dep[0] - BOARDING_MIN * 60_000 : s.arr[i];
			const to = i === n - 1 ? s.arr[i] + CALL_MIN * 60_000 : Math.max(s.dep[i], s.arr[i] + CALL_MIN * 60_000);
			if (now >= from && now < to) {
				k = i;
				stopped = true;
				break;
			}
			if (i < n - 1 && now >= to && now < s.arr[i + 1]) {
				k = i + 1;
				break;
			}
		}
		const at = net.stations[s.stops[k]];
		const prev = k > 0 ? net.stations[s.stops[k - 1]] : null;
		let lat = at?.lat ?? 0,
			lon = at?.lon ?? 0;
		if (!stopped && prev && at) {
			const left = Math.max(s.dep[k - 1], s.arr[k - 1] + CALL_MIN * 60_000);
			const f = Math.min(1, Math.max(0, (now - left) / Math.max(60_000, s.arr[k] - left)));
			lat = prev.lat + (at.lat - prev.lat) * f;
			lon = prev.lon + (at.lon - prev.lon) * f;
		}
		const label = clockWords(s.dep[0]);
		out.push({
			id: `tt:${s.tripId}`,
			label,
			routeId: s.routeId,
			direction: s.direction,
			lat,
			lon,
			bearing: 0,
			status: stopped ? 'STOPPED_AT' : 'IN_TRANSIT_TO',
			stop: s.stops[k],
			prevStop: k > 0 ? s.stops[k - 1] : null,
			headsign: s.headsign,
			tripId: s.tripId,
			updatedAt: now,
			carriages: [],
			occupancy: null,
			source: 'timetable'
		});
	}
	return out;
}

/**
 * Ferry routes not to plan on now: ones with no sailing left today. Without a timetable, the seasonal
 * routes are left out and the year-round ones assumed to sail.
 */
export function ferriesOff(net: FeedNet, service: FerryService | null | undefined, now: number, slackMin = 20): string[] {
	const boats = net.routes.filter((r) => r.mode === 'ferry');
	if (!service) return boats.filter((r) => r.seasonal).map((r) => r.id);
	return boats.filter((r) => !(service.last[r.id] && service.last[r.id] > now + slackMin * 60_000)).map((r) => r.id);
}
