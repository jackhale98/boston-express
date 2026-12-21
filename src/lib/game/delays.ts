// How the trains really run, measured: from every trip the Dispatcher recorded (both cities, stop by stop),
// how long trips take against the timetable, and how far apart trains really come against its spacing.
// The server folds each day's trips into histograms that remember about the last 90 days (older days count
// for less); the app loads them and works out, for a route and a job's spare minutes, the chance of missing
// full pay. Pure functions: the Dispatcher, the app and the tests all run this file.
import { BANDS, bandAt, headway, measured, routeSchedule, runMinutes, zoneOf } from '../schedule.ts';
import type { Leg, RouteOption, Service } from './routing.ts';
import { boardTiming, doorMinutes, economySkips, legRouteIds, legTiming, reliability, SNOW_SLOW, WALK } from './routing.ts';
import { classRates } from './engine/tuning.ts';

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
export function measureTrip(t: RecordedTrip, bandOfSec: (sec: number) => number = (sec) => bandAt(sec * 1000, zoneOf(t.route_id))): { stops: [string, number][]; band: number; ratio: number | null } | null {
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
	// Each line's band by its own city's clock.
	const bands = new Map<string, number>();
	const bandIn = (zone: string) => (sec: number) => {
		const m = Math.floor(sec / 60);
		const k = `${zone}|${m}`;
		let b = bands.get(k);
		if (b === undefined) bands.set(k, (b = bandAt(m * 60_000, zone)));
		return b;
	};
	for (const t of trips) {
		const bandOfSec = bandIn(zoneOf(t.route_id));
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
		const bandOfSec = bandIn(zoneOf(route));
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

function histFor(routeId: string, dir: number, kind: 'run' | 'gap', band: number, measuredToo = true): number[] | null {
	if (!measuredToo) return null;
	const e = table?.r[`${routeId}|${dir}`]?.[kind];
	if (!e) return null;
	const row = e[band];
	if (row && row.reduce((a, b) => a + b, 0) >= MIN_SAMPLES) return row;
	// The line's whole week, if its part of the week is thin.
	const all = e.reduce((acc, r) => acc.map((x, i) => x + (r[i] ?? 0)), Array(e[0].length).fill(0) as number[]);
	return all.reduce((a, b) => a + b, 0) >= MIN_SAMPLES ? all : null;
}

/** A value from a histogram: a bin by its weight (times `bias`, for gaps a rider is likelier to land in), then a point in it. */
function draw(row: number[], edges: number[], r: () => number, bias?: (mid: number) => number, weights?: Map<number[], { w: number[]; sum: number }>): number {
	const lo = (i: number) => (i === 0 ? edges[0] * 0.6 : edges[i - 1]);
	const hi = (i: number) => (i === edges.length ? edges[edges.length - 1] * 1.4 : edges[i]);
	// The bins' weights: the same for every draw from a row with the same bias, so a caller may keep them.
	let ws = weights?.get(row);
	if (!ws) {
		const w = row.map((n, i) => n * (bias ? bias((lo(i) + hi(i)) / 2) : 1));
		ws = { w, sum: w.reduce((a, b) => a + b, 0) };
		weights?.set(row, ws);
	}
	const w = ws.w;
	let pick = r() * ws.sum;
	let i = 0;
	while (i < w.length - 1 && pick > w[i]) pick -= w[i++];
	return lo(i) + r() * (hi(i) - lo(i));
}

/**
 * Where nothing is measured yet: the published share of trips that run well, the rest running a quarter to a half
 * over. The ride it scales already runs at the line's measured pace, so the draw is taken about that, not on top of
 * it: divided by its own mean (1.04 to 1.10 by the line's record), it is 1 on average and keeps its slow tail.
 */
export function fallbackRun(routeId: string, r: () => number): number {
	const ok = reliability(routeId);
	const x = r() < ok ? 0.95 + r() * 0.12 : 1.15 + r() * 0.4;
	return x / (ok * (0.95 + 0.06) + (1 - ok) * (1.15 + 0.2));
}

/** Minutes between the trains that can carry a leg at a moment, all of them together; null if not in the timetable. */
function legHeadway(l: Leg, band: number, at?: number): number | null {
	let per = 0;
	let known = false;
	for (const id of legRouteIds(l)) {
		const h = headway(id, l.from, l.to, band, at);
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
	/** The service, where more than economy or not matters (the second balance's rules for each; see boardTiming). */
	service?: Service;
	snow?: boolean;
	/** Lines with delays reported now: they count as running a quarter slow. */
	delayed?: Set<string>;
	/** The crates, and how many go aboard one train of a leg: a load bigger than that waits for the next for the rest. */
	crates?: number;
	space?: (l: Leg) => number;
	samples?: number;
	/** False: by the timetable and the lines' published records only, never the measured histograms (a job's posted deadline, the same for everyone whatever the app has loaded). */
	measured?: boolean;
	/** Start each play-out at a moment drawn evenly over this many minutes from `at`: cargo turning up at any time in that spell. */
	spread?: number;
}

/** How many trains it takes to carry a load on a leg, by what goes aboard one. */
export const trainloads = (crates: number, space: number) => Math.max(1, Math.ceil(crates / Math.max(1, space)));

/**
 * A way played out many times: door-to-door minutes from `at`, sorted. Each wait is drawn from how far apart that
 * line's trains really come then (a rider is likelier to arrive in a long gap than a short one), each ride from
 * how long its trips really take; a railroad or boat waits for its actual next train, so a late connection costs
 * the wait for the one after. Lines without enough measured trips yet use their published on-time records.
 * The service's own rules count as the engine plays them: economy's turn at the door (and, under the second
 * balance, its cut-off for railroads and boats and the trains it passes up as too full), priority's held
 * connection.
 */
export function tripSamples(o: Pick<RouteOption, 'legs'>, c: ChanceOptions, seed: number): number[] {
	const n = c.samples ?? 300;
	const r = rng(seed);
	const service: Service | undefined = c.service ?? (c.economy ? 'economy' : undefined);
	const measuredToo = c.measured !== false;
	// The histograms for each leg, kind and band, looked up once for all the play-outs.
	const hists: (number[] | null | undefined)[] = [];
	const hist = (i: number, id: string, dir: number, kind: 'run' | 'gap', band: number) => {
		const k = (i * BANDS.length + band) * 2 + (kind === 'gap' ? 1 : 0);
		let h = hists[k];
		if (h === undefined) h = hists[k] = histFor(id, dir, kind, band, measuredToo);
		return h;
	};
	// Each histogram's bin weights, worked out once: with the rider's bias toward long gaps, and without.
	const gapWeights = new Map<number[], { w: number[]; sum: number }>();
	const plainWeights = new Map<number[], { w: number[]; sum: number }>();
	const out: number[] = [];
	for (let k = 0; k < n; k++) {
		const start = c.at + (c.spread ? r() * c.spread * 60_000 : 0);
		let t = start;
		for (let i = 0; i < o.legs.length; i++) {
			const l = o.legs[i];
			// Changes take the porters' time; economy also waits its turn, before boarding and at every change.
			t += ((i > 0 ? c.handling : 0) + doorMinutes(l, service)) * 60_000;
			if (l.routeId === WALK) {
				t += l.minutes * (c.snow ? 1 + SNOW_SLOW.walk : 1) * 60_000;
				continue;
			}
			const id = l.routeId;
			const band = bandAt(t, zoneOf(id));
			const dir = l.accept[0]?.direction ?? 0;
			// A railroad held for priority, by the timetable; anything else by its own next train or how often it comes.
			const timing = classRates() && service === 'priority' ? boardTiming(l, t, service) : legTiming(l, t);
			const h = legHeadway(l, band, t);
			let wait = timing.wait;
			const frequent = h !== null && h < 30;
			const gaps = frequent ? hist(i, id, dir, 'gap', band) : null;
			const gap = () => (gaps ? draw(gaps, GAP_EDGES, r, (m) => m, gapWeights) : r() < reliability(id) ? 0.8 + r() * 0.4 : 0.5 + r() * 1.8);
			if (frequent) {
				// Frequent service: the wait is the rest of whatever gap the cargo lands in.
				// Packed trains don't leave cargo that fits behind: the engine boards it on the first that comes. A packed
				// train takes less of it (the space the caller passes), and the rest waits for the next, below.
				const g = gap();
				wait = r() * g * h!;
				// Economy, under the second balance: each train too full for it goes by, and it waits the next gap.
				const skip = service === 'economy' ? economySkips(l, t) : 0;
				for (let guard = 0; skip > 0 && guard < 12 && r() < skip; guard++) wait += gap() * h!;
			}
			// A load too big for one train: the last of it goes on a later one, a full spacing (or more) behind.
			const loads = c.crates && c.space ? trainloads(c.crates, c.space(l)) : 1;
			for (let k = 1; k < loads; k++) {
				wait += (h ?? 10) * (gaps ? draw(gaps, GAP_EDGES, r, undefined, plainWeights) : 1);
			}
			const runs = hist(i, id, dir, 'run', band);
			// The estimate already runs at the line's usual measured pace: draw around that, not on top of it.
			let ratio = runs ? draw(runs, RUN_EDGES, r, undefined, plainWeights) / measured(id, band) : fallbackRun(id, r);
			if (c.delayed?.has(id)) ratio *= 1.25;
			if (c.snow) ratio *= 1 + SNOW_SLOW[l.mode];
			t += (wait + timing.ride * ratio) * 60_000;
		}
		out.push((t - start) / 60_000);
	}
	return out.sort((a, b) => a - b);
}

/** The seed a way's gauge draws from: the same way and spare give the same chance from one look to the next. */
const seedOf = (legs: Leg[], spare: number) => legs.reduce((h, l) => h * 31 + l.from.length * 7 + l.to.length + l.routeId.length, 17) + Math.floor(spare);

/**
 * The chance a route runs more than `spare` minutes over its estimate (so misses full pay), from its play-outs
 * (tripSamples).
 */
export function missChance(o: Pick<RouteOption, 'legs' | 'minutes'>, spare: number, c: ChanceOptions): number {
	const xs = tripSamples(o, c, seedOf(o.legs, spare));
	const limit = o.minutes + spare;
	let late = 0;
	for (const x of xs) if (x > limit) late++;
	return late / xs.length;
}

/** A sorted sample's q-quantile. */
export const quantile = (xs: ArrayLike<number>, q: number) => xs[Math.min(xs.length - 1, Math.max(0, Math.floor(xs.length * q)))];

/** Words for a chance of missing full pay, and its level for colour (0 low, 1 some, 2 high). */
export function chanceWords(p: number): { text: string; level: 0 | 1 | 2 } {
	const pct = Math.round(p * 100);
	const level = p < 0.15 ? 0 : p < 0.35 ? 1 : 2;
	if (pct < 3) return { text: 'Almost sure of full pay', level };
	if (pct > 97) return { text: 'Almost sure to miss full pay', level };
	return { text: `${pct}% chance of missing full pay`, level };
}
