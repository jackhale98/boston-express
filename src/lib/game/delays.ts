// How the trains really run, measured: from every trip the Dispatcher recorded (both cities, stop by stop),
// how long trips take against the timetable, and how far apart trains really come against its spacing.
// The server folds each day's trips into histograms that remember about the last 90 days (older days count
// for less); the app loads them and works out, for a route and a job's spare minutes, the chance of missing
// full pay. Pure functions: the Dispatcher, the app and the tests all run this file.
import { BANDS, bandAt, headway, measured, routeSchedule, runMinutes } from '../schedule.ts';
import type { Leg, RouteOption } from './routing.ts';
import { legRouteIds, legTiming, reliability, SNOW_SLOW, WALK } from './routing.ts';
import { ECONOMY_WAIT } from './engine/tuning.ts';

/** Run time against the timetable's (1 = on time): the upper edge of each bin; the last bin is anything over. */
export const RUN_EDGES = [0.85, 0.95, 1.02, 1.08, 1.15, 1.25, 1.4, 1.6, 1.9, 2.4];
/** Gap between trains against the timetable's spacing: bunched trains come close, then a long gap. */
export const GAP_EDGES = [0.25, 0.5, 0.75, 0.9, 1.1, 1.3, 1.6, 2, 2.5, 3.2];
/** A day's weight halves in about two months: the histograms remember roughly the last 90 days. */
export const DAILY_DECAY = Math.exp(-1 / 45);
/** Fewer trips than this in a line's part of the week: use the line's whole week, then the published records. */
const MIN_SAMPLES = 40;

export interface DelayStats {
	/** Bumped whenever the way trips are folded changes: older tables are folded again from the records. */
	v: typeof STATS_VERSION;
	/** Service days folded in so far, oldest first (the last few). */
	days: string[];
	/** Per "route|direction": per band (BANDS), counts per bin, run times and gaps. */
	r: Record<string, { run?: number[][]; gap?: number[][] }>;
}

export const STATS_VERSION = 2;
export const emptyStats = (): DelayStats => ({ v: STATS_VERSION, days: [], r: {} });

const binOf = (edges: number[], x: number) => {
	const i = edges.findIndex((e) => x <= e);
	return i < 0 ? edges.length : i;
};

export interface RecordedTrip {
	route_id: string;
	direction: number;
	stops: [string, number][]; // [station, arrival epoch seconds]
}

// Kept per line's timetable, so a new timetable starts afresh.
const hops = new WeakMap<object, Map<string, number | null>>();
/** A hop's timetabled minutes in the trip's own direction (null where the timetable has no such run), cached. */
function hopMinutes(route: string, dir: number, a: string, b: string): number | null {
	const r = routeSchedule(route);
	if (!r) return null;
	let cache = hops.get(r);
	if (!cache) hops.set(r, (cache = new Map()));
	const k = `${dir}|${a}|${b}`;
	let m = cache.get(k);
	if (m === undefined) cache.set(k, (m = runMinutes(route, a, b, undefined, dir)));
	return m;
}

/**
 * What one recorded trip says about its line: the stretch of the record that can be trusted, and how long it
 * ran against the timetable (null if too short to time). Only hops the timetable runs in the trip's own
 * direction count: a record that runs back on itself (a train's turn at the end of the line joined to its trip
 * back) or lists a station out of order is no measure.
 */
export function measureTrip(t: RecordedTrip, bandOfSec: (sec: number) => number = (sec) => bandAt(sec * 1000)): { stops: [string, number][]; band: number; ratio: number | null } | null {
	if (!Array.isArray(t.stops) || t.stops.length < 2 || !routeSchedule(t.route_id)) return null;
	const keeps = (i: number) => t.stops[i][1] >= t.stops[i - 1][1] && hopMinutes(t.route_id, t.direction, t.stops[i - 1][0], t.stops[i][0]) !== null;
	// A first stop off the line (a bus's garage, say) is dropped; then as far as the order holds.
	const from = keeps(1) ? 0 : 1;
	let n = from + 1;
	while (n < t.stops.length && keeps(n)) n++;
	const stops = t.stops.slice(from, n);
	// A train waiting at its first stop can be stamped at the next one before it leaves: stops stamped within
	// a minute of the one after them at the start of the record are that, not a run.
	while (stops.length > 2 && stops[1][1] - stops[0][1] < 60) stops.shift();
	if (stops.length < 3) return null;
	const band = bandOfSec(stops[0][1]);
	const pace = routeSchedule(t.route_id)?.pace[band] || 1;
	let obs = 0;
	let sched = 0;
	// From the second stop on: at its first a train may have sat waiting to leave since long before.
	for (let i = 2; i < stops.length; i++) {
		const m = hopMinutes(t.route_id, t.direction, stops[i - 1][0], stops[i][0]);
		if (m === null || m <= 0) continue;
		obs += (stops[i][1] - stops[i - 1][1]) / 60;
		sched += m * pace;
	}
	return { stops, band, ratio: sched >= 4 && obs > 0 ? obs / sched : null };
}

/** How each line has run in the last hour: the middle of its trips' run times against the timetable, and how many. */
export type Running = Record<string, { r: number; n: number }>;
export const RUNNING_WINDOW_MS = 60 * 60_000;

/**
 * Each line's running over the last hour, from trips finished in it and trips still under way (as far as
 * they've got), for the Dispatcher to publish.
 */
export function runningNow(trips: RecordedTrip[], now: number): Running {
	const by = new Map<string, number[]>();
	for (const t of trips) {
		const last = t.stops?.[t.stops.length - 1]?.[1];
		if (!last || now - last * 1000 > RUNNING_WINDOW_MS) continue;
		const m = measureTrip(t);
		if (!m || m.ratio === null) continue;
		const k = `${t.route_id}|${t.direction}`;
		(by.get(k) ?? by.set(k, []).get(k)!).push(m.ratio);
	}
	const out: Running = {};
	for (const [k, rs] of by) {
		rs.sort((a, b) => a - b);
		out[k] = { r: Math.round(rs[Math.floor(rs.length / 2)] * 100) / 100, n: rs.length };
	}
	return out;
}

/**
 * Fold one service day's recorded trips into the histograms (older counts fade first). Run times compare each
 * trip's recorded stretch with the timetable's time for it at that part of the week; gaps compare the time
 * between one train and the next at each station with the timetable's spacing there and then.
 */
export function foldDay(stats: DelayStats, day: string, trips: RecordedTrip[]): DelayStats {
	if (stats.days.includes(day)) return stats;
	for (const e of Object.values(stats.r)) for (const k of ['run', 'gap'] as const) for (const row of e[k] ?? []) for (let i = 0; i < row.length; i++) row[i] = Math.round(row[i] * DAILY_DECAY * 1000) / 1000;
	const add = (key: string, kind: 'run' | 'gap', band: number, x: number) => {
		const e = (stats.r[key] ??= {});
		const rows = (e[kind] ??= BANDS.map(() => Array((kind === 'run' ? RUN_EDGES : GAP_EDGES).length + 1).fill(0)));
		rows[band][binOf(kind === 'run' ? RUN_EDGES : GAP_EDGES, x)] += 1;
	};
	const arrivals = new Map<string, number[]>(); // "route|dir|station" -> arrival times (s)
	// Tens of thousands of trips a day: look each band and each timetabled hop up once.
	const bands = new Map<number, number>();
	const bandOfSec = (sec: number) => {
		const m = Math.floor(sec / 60);
		let b = bands.get(m);
		if (b === undefined) bands.set(m, (b = bandAt(m * 60_000)));
		return b;
	};
	for (const t of trips) {
		const m = measureTrip(t, bandOfSec);
		if (!m) continue;
		const key = `${t.route_id}|${t.direction}`;
		if (m.ratio !== null) add(key, 'run', m.band, m.ratio);
		const stops = m.stops;
		// Gaps where trains pass through: at its first stop a train may have sat waiting to leave since long before.
		for (const [st, at] of stops.slice(1, -1)) (arrivals.get(`${key}|${st}`) ?? arrivals.set(`${key}|${st}`, []).get(`${key}|${st}`)!).push(at);
	}
	for (const [k, ats] of arrivals) {
		const [route, dir, st] = k.split('|');
		const h = routeSchedule(route)?.d[dir]?.h[st];
		if (!h) continue;
		ats.sort((a, b) => a - b);
		for (let i = 1; i < ats.length; i++) {
			const band = bandOfSec(ats[i]);
			const want = h[band];
			if (!want) continue;
			// Two records of one train (a trip renumbered on the way) aren't a gap: no two trains of a line
			// reach a station within 45 seconds of each other.
			if (ats[i] - ats[i - 1] < 45) continue;
			const g = (ats[i] - ats[i - 1]) / 60 / want;
			// A gap of many times the spacing is the line's night off or a gap in the records, not a wait.
			if (g > 0 && g <= 4) add(`${route}|${dir}`, 'gap', band, g);
		}
	}
	stats.days = [...stats.days, day].slice(-10);
	return stats;
}

// ---------- the app's side: the chance of missing full pay ----------

let table: DelayStats | null = null;
/** Measured histograms for the city on screen (from the Dispatcher's /stats). */
export function useDelayStats(s: DelayStats | null | undefined) {
	if (s?.v === STATS_VERSION) table = s;
}

/** A seeded random source, so the same job shows the same chance from one look to the next. */
function rng(seed: number) {
	let x = seed >>> 0 || 1;
	return () => ((x = (x * 1664525 + 1013904223) >>> 0) / 2 ** 32);
}

function histFor(routeId: string, dir: number, kind: 'run' | 'gap', band: number): number[] | null {
	const e = table?.r[`${routeId}|${dir}`]?.[kind];
	if (!e) return null;
	const row = e[band];
	if (row && row.reduce((a, b) => a + b, 0) >= MIN_SAMPLES) return row;
	// The line's whole week, if its part of the week is thin.
	const all = e.reduce((acc, r) => acc.map((x, i) => x + (r[i] ?? 0)), Array(e[0].length).fill(0) as number[]);
	return all.reduce((a, b) => a + b, 0) >= MIN_SAMPLES ? all : null;
}

/** A value from a histogram: a bin by its weight (times `bias`, for gaps a rider is likelier to land in), then a point in it. */
function draw(row: number[], edges: number[], r: () => number, bias?: (mid: number) => number): number {
	const lo = (i: number) => (i === 0 ? edges[0] * 0.6 : edges[i - 1]);
	const hi = (i: number) => (i === edges.length ? edges[edges.length - 1] * 1.4 : edges[i]);
	const w = row.map((n, i) => n * (bias ? bias((lo(i) + hi(i)) / 2) : 1));
	let pick = r() * w.reduce((a, b) => a + b, 0);
	let i = 0;
	while (i < w.length - 1 && pick > w[i]) pick -= w[i++];
	return lo(i) + r() * (hi(i) - lo(i));
}

/** Where nothing is measured yet: the published share of trips that run well, the rest running a quarter to a half over. */
function fallbackRun(routeId: string, r: () => number): number {
	return r() < reliability(routeId) ? 0.95 + r() * 0.12 : 1.15 + r() * 0.4;
}

/** Minutes between the trains that can carry a leg at a moment, all of them together; null if not in the timetable. */
function legHeadway(l: Leg, band: number): number | null {
	let per = 0;
	let known = false;
	for (const id of legRouteIds(l)) {
		const h = headway(id, l.from, l.to, band);
		if (h === null) continue;
		known = true;
		if (h > 0) per += 1 / h;
	}
	return known && per ? 1 / per : null;
}

export interface ChanceOptions {
	at: number;
	/** Minutes per change for this company and service. */
	handling: number;
	/** Economy waits its turn before boarding and at every change. */
	economy?: boolean;
	/** Priority loading gets aboard packed trains; other cargo can be left for the next at rush hour. */
	priority?: boolean;
	snow?: boolean;
	/** Lines with delays reported now: they count as running a quarter slow where the last hour hasn't been measured. */
	delayed?: Set<string>;
	/**
	 * When the trains that can carry the first leg are predicted to leave its station (epoch ms, soonest first),
	 * from the live feeds; the timetable and the measured gaps decide where there are none.
	 */
	first?: number[];
	samples?: number;
}

let running: Running = {};
/** How each line of the city on screen has run in the last hour (from the Dispatcher's /running). */
export function useRunning(r: Running | null | undefined) {
	running = r ?? {};
}

/** The middle of a histogram (its median bin's midpoint). */
function middle(row: number[], edges: number[]): number | null {
	const n = row.reduce((a, b) => a + b, 0);
	if (!n) return null;
	let c = 0;
	for (let i = 0; i < row.length; i++) {
		c += row[i];
		if (c >= n / 2) return i === 0 ? edges[0] : i >= edges.length ? edges[edges.length - 1] : (edges[i - 1] + edges[i]) / 2;
	}
	return null;
}

/** Trips seen in the last hour that count as much as the line's whole history: fewer lean on the history more. */
const RUNNING_WEIGHT = 4;

/**
 * How much slower (over 1) or quicker a line is running now than it usually does at this time of week: the
 * last hour's trips against the measured history (or the timetable's usual pace), counting for more the more
 * trips there are. Null when the last hour has too few trips to say.
 */
export function runningFactor(routeId: string, dir: number, band: number): number | null {
	const now = running[`${routeId}|${dir}`];
	if (!now || now.n < 2) return null;
	const runs = histFor(routeId, dir, 'run', band);
	const usual = (runs && middle(runs, RUN_EDGES)) || measured(routeId, band);
	const w = now.n / (now.n + RUNNING_WEIGHT);
	return Math.min(2, Math.max(0.8, 1 + w * (now.r / usual - 1)));
}

/** A standard normal draw. */
function normal(r: () => number): number {
	return Math.sqrt(-2 * Math.log(1 - r())) * Math.cos(2 * Math.PI * r());
}

/** How far off a live departure prediction tends to be, in minutes, by how far ahead it looks. */
export const predictionSpread = (aheadMin: number) => Math.min(6, 0.3 + 0.1 * Math.max(0, aheadMin));

/**
 * The chance a route runs more than `spare` minutes over its estimate (so misses full pay), by playing it
 * out many times: each wait drawn from how far apart that line's trains really come then (a rider is likelier
 * to arrive in a long gap than a short one), each ride from how long its trips really take; a railroad or
 * boat waits for its actual next train, so a late connection costs the wait for the one after. Lines without
 * enough measured trips yet use their published on-time records.
 */
export function missChance(o: Pick<RouteOption, 'legs' | 'minutes'>, spare: number, c: ChanceOptions): number {
	const n = c.samples ?? 300;
	const r = rng(o.legs.reduce((h, l) => h * 31 + l.from.length * 7 + l.to.length + l.routeId.length, 17) + Math.floor(spare));
	let late = 0;
	for (let k = 0; k < n; k++) {
		let t = c.at;
		for (let i = 0; i < o.legs.length; i++) {
			const l = o.legs[i];
			// Changes take the porters' time; economy also waits its turn, before boarding and at every change.
			t += ((i > 0 ? c.handling : 0) + (c.economy ? ECONOMY_WAIT : 0)) * 60_000;
			if (l.routeId === WALK) {
				t += l.minutes * (c.snow ? 1 + SNOW_SLOW.walk : 1) * 60_000;
				continue;
			}
			const band = bandAt(t);
			const dir = l.accept[0]?.direction ?? 0;
			const id = l.routeId;
			let timing = legTiming(l, t);
			const h = legHeadway(l, band);
			let wait = timing.wait;
			const live = i === 0 && c.first?.length ? boardLive(c.first, c.at, t, !c.priority && isRush(band), r) : null;
			if (live !== null) {
				// The live prediction says when a train comes: the ride is the one that train makes.
				wait = live;
				timing = legTiming(l, t + live * 60_000);
				wait = Math.max(wait, 0);
			} else if (h !== null && h < 30) {
				// Frequent service: the wait is the rest of whatever gap the cargo lands in.
				const gaps = histFor(id, dir, 'gap', band);
				const g = gaps ? draw(gaps, GAP_EDGES, r, (m) => m) : r() < reliability(id) ? 0.8 + r() * 0.4 : 0.5 + r() * 1.8;
				wait = r() * g * h;
				// At rush hour a packed train can leave cargo behind for the next one.
				if (!c.priority && isRush(band) && r() < LEFT_BEHIND) wait += g * h;
			}
			const runs = histFor(id, dir, 'run', band);
			// The estimate already runs at the line's usual measured pace: draw around that, not on top of it.
			let ratio = runs ? draw(runs, RUN_EDGES, r) / measured(id, band) : fallbackRun(id, r);
			// How the line is running this past hour, where it's been seen; a posted delay where it hasn't.
			const today = runningFactor(id, dir, band);
			if (today !== null) ratio *= today;
			else if (c.delayed?.has(id)) ratio *= 1.25;
			if (c.snow) ratio *= 1 + SNOW_SLOW[l.mode];
			t += (wait + timing.ride * ratio) * 60_000;
		}
		if ((t - c.at) / 60_000 > o.minutes + spare) late++;
	}
	return late / n;
}

/** At rush hour, the share of trains too packed to take cargo that isn't priority. */
const LEFT_BEHIND = 0.12;
const isRush = (band: number) => BANDS[band].id === 'weekday morning rush' || BANDS[band].id === 'weekday evening rush';

/**
 * Minutes from `ready` until the cargo boards one of the predicted trains (each off its prediction by about
 * as much as predictions that far ahead usually are, never leaving before now), or null past the last
 * prediction, for the timetable and the measured gaps to decide.
 */
function boardLive(first: number[], now: number, ready: number, crowded: boolean, r: () => number): number | null {
	for (const p of first) {
		const ahead = (p - now) / 60_000;
		const dep = Math.max(now, p + normal(r) * predictionSpread(ahead) * 60_000);
		if (dep < ready) continue;
		if (crowded && r() < LEFT_BEHIND) continue;
		return (dep - ready) / 60_000;
	}
	return null;
}

/** Words for a chance of missing full pay, and its level for colour (0 low, 1 some, 2 high). */
export function chanceWords(p: number): { text: string; level: 0 | 1 | 2 } {
	const pct = Math.round(p * 100);
	const level = p < 0.15 ? 0 : p < 0.35 ? 1 : 2;
	if (pct < 3) return { text: 'Almost sure of full pay', level };
	if (pct > 97) return { text: 'Almost sure to miss full pay', level };
	return { text: `${pct}% chance of missing full pay`, level };
}
