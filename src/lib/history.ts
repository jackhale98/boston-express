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
export function hourLabel(h: number): string {
	return h === 0 ? '12a' : h < 12 ? `${h}a` : h === 12 ? '12p' : `${h - 12}p`;
}
