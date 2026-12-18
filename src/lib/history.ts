// Historical service data built nightly from MBTA LAMP files (scripts/etl/build_history.py).
// Everything here is read-only and loaded on demand from static/data/history/.
import type { Network } from './network.svelte';
import { stripFor } from './network.svelte';

export type Hourly<T> = (T | null)[]; // index = hour of day in Boston, 0..23
export type Triple = [number, number, number]; // p10, p50, p90 seconds
export type Pair = [number, number]; // p50, p90 seconds

export interface Manifest {
	version: number;
	generated_at: string;
	coverage?: { first: string | null; last: string | null; days: number };
	files: Record<string, number>;
	failures: string[];
}
/** dir -> "fromId>toId" -> hourly arrival-to-arrival percentiles */
export type Segments = Record<string, Record<string, Hourly<Triple>>>;
/** station -> dir -> weekday/weekend hourly gap percentiles */
export type Waits = Record<string, Record<string, { wd?: Hourly<Pair>; we?: Hourly<Pair> }>>;
export type Lines = Record<
	string,
	{ dirs: Record<string, { from: string; to: string; days: [string, number, number][] }>; regularity: [string, number][] }
>;
export interface Elevators {
	days: number;
	stations: { station: string; hours: number; outages: number; elevators: number }[];
}

/** The whole network over the window (network.json). Station ids are parent stations ("place-..."). */
export interface NetworkSummary {
	totals: { days: number; trips: number; stops: number; stations: number; trains: number | null; cars: number | null };
	/** [date, trips run, share of departures on schedule or null] */
	days: [string, number, number | null][];
	/** Average stops made per day in each clock hour, 0..23. */
	hours: number[];
	/** On-schedule share by weekday (Monday first) and clock hour; null where too few trains ran. */
	week: (number | null)[][];
	busiest: { station: string; per_day: number; lines: string[] }[];
	reliable: { station: string; share: number; n: number }[];
	unreliable: { station: string; share: number; n: number }[];
	peak_waits: { station: string; line: string; p50: number; p90: number; n: number }[];
	slow: { line: string; dir: number; from: string; to: string; fast: number; typical: number; slow: number; lost_hours: number; n: number }[];
	lines: Record<string, { trips: number; stops: number; trains: number | null; cars: number | null; top_train: { label: string; trips: number } | null }>;
}

/** One calendar month of the permanent record (months.json). */
export interface MonthRecord {
	month: string; // YYYY-MM
	days: number; // service days recorded
	partial: boolean; // fewer days than the calendar month has
	trips: number;
	stops: number;
	share: number | null; // departures on schedule
	cars: number | null;
	lines: Record<string, { trips: number; share: number | null; e2e: number | null; cars: number | null }>;
	busiest: [string, number][]; // [station, departures a day]
	slow: [string, string, string, number][]; // [line, from, to, hours lost]
	elevator_hours: number | null;
	elevator_top: [string, number] | null;
}
export interface MonthsFile {
	version: number;
	archive_start: string | null; // set once the backfill has reached the start of the archive
	months: MonthRecord[];
}

export const monthName = (m: string, style: 'long' | 'short' = 'long') =>
	new Date(`${m}-15T12:00:00`).toLocaleDateString('en-US', { month: style, year: 'numeric' });
export const monthShort = (m: string) => new Date(`${m}-15T12:00:00`).toLocaleDateString('en-US', { month: 'short' });

/** The latest month with a full record, compared with the same month a year earlier (or the month before). */
export function compareMonths(months: MonthRecord[]): { now: MonthRecord; then: MonthRecord; yearAgo: boolean } | null {
	const full = months.filter((m) => !m.partial && m.share !== null);
	const now = full.at(-1);
	if (!now) return null;
	const [y, mo] = now.month.split('-').map(Number);
	const lastYear = `${y - 1}-${String(mo).padStart(2, '0')}`;
	const ya = months.find((m) => m.month === lastYear && m.share !== null && !m.partial);
	if (ya) return { now, then: ya, yearAgo: true };
	const prev = full.at(-2);
	return prev ? { now, then: prev, yearAgo: false } : null;
}

/** The whole monthly record in a few numbers, for the Almanac's ledger. */
export interface RecordTotals {
	since: string; // first month, YYYY-MM
	months: number;
	days: number;
	trips: number;
	stops: number;
	share: number | null; // on schedule, weighted by trips
	best: MonthRecord | null; // best full month for timekeeping
	worst: MonthRecord | null;
	busiestMonth: MonthRecord | null; // most trips a day, full months
	elevatorHours: number | null;
	busiestStation: [string, number] | null; // [station, departures a day over the record]
}
export function recordTotals(months: MonthRecord[]): RecordTotals | null {
	const ms = months.filter((m) => m.days > 0);
	if (!ms.length) return null;
	const sum = (f: (m: MonthRecord) => number) => ms.reduce((a, m) => a + f(m), 0);
	const timed = ms.filter((m) => m.share !== null);
	const tripsTimed = timed.reduce((a, m) => a + m.trips, 0);
	// Months recorded on most days count as whole months; a month a few days short is still a fair month.
	const whole = (m: MonthRecord) => m.days >= 25;
	const full = timed.filter(whole);
	const byShare = [...full].sort((a, b) => (b.share as number) - (a.share as number));
	// A month far above the usual count is a fault in the archive (duplicated trips), not a busy month.
	const perDay = ms.map((m) => m.trips / m.days).sort((a, b) => a - b);
	const median = perDay[Math.floor(perDay.length / 2)];
	const fullAll = ms.filter((m) => whole(m) && m.trips / m.days <= median * 1.6);
	const busiestMonth = fullAll.length ? fullAll.reduce((a, m) => (m.trips / m.days > a.trips / a.days ? m : a)) : null;
	const lifts = ms.filter((m) => m.elevator_hours !== null);
	// A station's departures a day over the record: its daily figure weighted by the days of each month it led.
	const station = new Map<string, { dep: number; days: number }>();
	for (const m of ms)
		for (const [id, perDay] of m.busiest) {
			const e = station.get(id) ?? { dep: 0, days: 0 };
			e.dep += perDay * m.days;
			e.days += m.days;
			station.set(id, e);
		}
	const total = sum((m) => m.days);
	let busiestStation: [string, number] | null = null;
	for (const [id, e] of station) {
		// Only stations in the top list for most of the record, so one busy month can't win.
		if (e.days < total * 0.6) continue;
		const v = e.dep / e.days;
		if (!busiestStation || v > busiestStation[1]) busiestStation = [id, v];
	}
	return {
		since: ms[0].month,
		months: ms.length,
		days: total,
		trips: sum((m) => m.trips),
		stops: sum((m) => m.stops),
		share: tripsTimed ? timed.reduce((a, m) => a + m.trips * (m.share as number), 0) / tripsTimed : null,
		best: byShare[0] ?? null,
		worst: byShare.length > 1 ? byShare.at(-1)! : null,
		busiestMonth,
		elevatorHours: lifts.length ? lifts.reduce((a, m) => a + (m.elevator_hours as number), 0) : null,
		busiestStation
	};
}

const cache = new Map<string, Promise<unknown>>();

/** Fetch a history file; resolves to null when it hasn't been generated yet. */
export function loadHistory<T>(path: string): Promise<T | null> {
	if (!cache.has(path)) {
		cache.set(
			path,
			fetch(new URL(`data/history/${path}`, document.baseURI))
				.then((r) => (r.ok ? (r.json() as Promise<T>) : null))
				.catch(() => null)
		);
	}
	return cache.get(path) as Promise<T | null>;
}

/** LAMP groups the Green Line branches under one trunk; every other line is its own trunk. */
export const TRUNKS = ['Red', 'Orange', 'Blue', 'Green', 'Mattapan'] as const;
export type Trunk = (typeof TRUNKS)[number];
export function trunkOf(routeId: string): string {
	return routeId.startsWith('Green-') ? 'Green' : routeId;
}
export function routesOf(net: Network, trunk: string): string[] {
	return net.routes.filter((r) => trunkOf(r.id) === trunk).map((r) => r.id);
}

/** Stations of a line in travel order (main line first, then branches), without repeats. */
export function stationsOf(net: Network, trunk: string): string[] {
	const seen = new Set<string>();
	const out: string[] = [];
	for (const r of routesOf(net, trunk)) {
		const s = stripFor(net, r);
		for (const id of [...s.main, ...s.branches.flatMap((b) => b.stops)]) {
			if (!seen.has(id)) {
				seen.add(id);
				out.push(id);
			}
		}
	}
	return out;
}

/** A pattern on this line that visits `from` before `to`; gives the direction and the stops between. */
export function pathBetween(net: Network, trunk: string, from: string, to: string): { dir: number; stops: string[] } | null {
	const routes = new Set(routesOf(net, trunk));
	let best: { dir: number; stops: string[] } | null = null;
	for (const p of net.patterns) {
		if (!routes.has(p.routeId)) continue;
		const i = p.stops.indexOf(from);
		const j = i < 0 ? -1 : p.stops.indexOf(to, i + 1);
		if (i < 0 || j < 0) continue;
		const stops = p.stops.slice(i, j + 1);
		if (!best || stops.length < best.stops.length) best = { dir: p.direction, stops };
	}
	return best;
}

export interface Range {
	lo: number;
	mid: number;
	hi: number;
}

/**
 * Typical door-to-door riding time from the first to the last stop, at an hour of the day.
 * The middle is the sum of segment medians. The spread combines each segment's spread as if
 * segments vary independently (square root of the sum of squares), which is closer to reality
 * than adding the extremes. A segment missing at that hour borrows the neighbouring hour.
 */
export function tripTime(seg: Segments, dir: number, stops: string[], hour: number): Range | null {
	const table = seg[String(dir)];
	if (!table || stops.length < 2) return null;
	let mid = 0,
		down = 0,
		up = 0;
	for (let k = 0; k < stops.length - 1; k++) {
		const hours = table[`${stops[k]}>${stops[k + 1]}`];
		if (!hours) return null;
		const t = hours[hour] ?? hours[(hour + 23) % 24] ?? hours[(hour + 1) % 24];
		if (!t) return null;
		const [p10, p50, p90] = t;
		mid += p50;
		down += (p50 - p10) ** 2;
		up += (p90 - p50) ** 2;
	}
	return { lo: Math.max(0, mid - Math.sqrt(down)), mid, hi: mid + Math.sqrt(up) };
}

export function tripByHour(seg: Segments, dir: number, stops: string[]): (Range | null)[] {
	return Array.from({ length: 24 }, (_, h) => tripTime(seg, dir, stops, h));
}

/** Line summary over the most recent `days` days: typical trip, how much worse a bad trip is, regularity. */
export function lineSummary(l: Lines[string], days = 30) {
	const all = Object.values(l.dirs).flatMap((d) => d.days.slice(-days));
	const reg = l.regularity.slice(-days);
	if (!all.length) return null;
	const median = (xs: number[]) => {
		const s = [...xs].sort((a, b) => a - b);
		return s[Math.floor(s.length / 2)];
	};
	return {
		trip: median(all.map((d) => d[1])),
		spread: median(all.map((d) => d[2] / Math.max(1, d[1]))),
		regularity: reg.length ? reg.reduce((s, r) => s + r[1], 0) / reg.length : null
	};
}

export const minutes = (s: number) => Math.round(s / 60);
/** An hour as it reads in a sentence: "midnight", "8 am", "noon", "5 pm". */
export function hourWords(h: number): string {
	return h === 0 ? 'midnight' : h === 12 ? 'noon' : h < 12 ? `${h} am` : `${h - 12} pm`;
}
export function hourLabel(h: number): string {
	return h === 0 ? '12a' : h < 12 ? `${h}a` : h === 12 ? '12p' : `${h - 12}p`;
}

export const WEEKDAYS = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'];

/** Group daily rows into weeks (Monday start), averaging the share weighted by trips. */
export function byWeek(days: NetworkSummary['days']): { start: string; trips: number; share: number | null }[] {
	const out = new Map<string, { trips: number; w: number; sum: number }>();
	for (const [d, trips, share] of days) {
		const dt = new Date(`${d}T12:00:00`);
		const monday = new Date(dt);
		monday.setDate(dt.getDate() - ((dt.getDay() + 6) % 7));
		const key = monday.toISOString().slice(0, 10);
		const e = out.get(key) ?? { trips: 0, w: 0, sum: 0 };
		e.trips += trips;
		if (share !== null) {
			e.w += trips;
			e.sum += share * trips;
		}
		out.set(key, e);
	}
	return [...out.entries()].sort(([a], [b]) => a.localeCompare(b)).map(([start, e]) => ({ start, trips: e.trips, share: e.w ? e.sum / e.w : null }));
}

/** Best and worst hour-of-week cells, ignoring empty ones. */
/** Best and worst hour of the week, from 6 am to 10 pm: the thin service of the small hours is too noisy to headline. */
export function extremes(week: NetworkSummary['week']) {
	let best: { d: number; h: number; v: number } | null = null;
	let worst: { d: number; h: number; v: number } | null = null;
	week.forEach((row, d) =>
		row.forEach((v, h) => {
			if (v === null || h < 6 || h > 22) return;
			if (!best || v > best.v) best = { d, h, v };
			if (!worst || v < worst.v) worst = { d, h, v };
		})
	);
	return { best: best as { d: number; h: number; v: number } | null, worst: worst as { d: number; h: number; v: number } | null };
}

export const pct = (x: number) => `${Math.round(x * 100)}%`;
export const thousands = (n: number) => n.toLocaleString('en-US');

/** buses.json: the MBTA's bus reliability, month by month (scripts/etl/bus_history.py). */
export interface BusesFile {
	generated_at: string;
	last_day: string;
	last_month: string | null;
	/** Per mode_type ("Bus", the Silver Line's own): [month, share on time, observations]. */
	system: Record<string, [string, number, number][]>;
	routes: Record<string, { name: string; desc: string; mode: string; months: [string, number][] }>;
}
