// The network: rail lines, ferries and the key buses, with stop patterns and line shapes.
// Boston's is loaded from the MBTA's V3 API, other cities' from a file built in CI; once a day, cached in
// IndexedDB per city so the app starts offline.
import { get as idbGet, set as idbSet } from 'idb-keyval';
import { get } from './api.svelte';
import { city } from './city.svelte';
import { cityPack } from './game/meta';
import { haversineKm } from './geo';
import { buildNetwork, isRail, NETWORK_VERSION, patternParams, ROUTE_PARAMS, routesFrom, type Network } from './netbuild';
import type { Schedule } from './schedule';

export type { Mode, Route, Station, Pattern, Network } from './netbuild';
export { legMinutes, modeOf, isRail, isCityRail, NETWORK_VERSION } from './netbuild';

export interface Strip {
	main: string[];
	branches: { after: string; stops: string[]; label: string }[];
}

const VERSION = NETWORK_VERSION;
const MAX_AGE = 24 * 3600_000;
/** Networks built by CI change when a job runs, not on the MBTA's clock: look for a new one more often. */
const STATIC_MAX_AGE = 3 * 3600_000;
const cacheKey = (cityId: string) => (cityId === 'boston' ? 'bx.network' : `bx.network.${cityId}`);

async function fetchMbtaNetwork(): Promise<Network> {
	const routes = routesFrom(await get('/routes', ROUTE_PARAMS));
	const rail = routes.filter((r) => isRail(r.mode)).map((r) => r.id);
	const other = routes.filter((r) => !isRail(r.mode)).map((r) => r.id);
	const [railDoc, otherDoc] = await Promise.all([
		get('/route_patterns', patternParams(rail, 'rail', true)),
		other.length ? get('/route_patterns', patternParams(other, 'other', true)) : Promise.resolve(null)
	]);
	return { ...buildNetwork(routes, railDoc as any, otherDoc as any, { shapes: true, now: Date.now() }), city: 'boston' };
}

/** A network built in CI from the city's published timetable, served with the app. */
async function fetchStaticNetwork(path: string): Promise<Network> {
	// Relative to the app's own address (this module is also compiled into the server, which never calls this).
	const baseURI = (globalThis as unknown as { document: { baseURI: string } }).document.baseURI;
	const res = await fetch(new URL(path, baseURI), { cache: 'no-cache' });
	if (!res.ok) throw new Error(`the timetable file answered ${res.status}`);
	const net = (await res.json()) as Network;
	// The file's own date is when the timetable was published; when we fetched it is what ages the cache.
	return { ...net, fetchedAt: Date.now() };
}

/** The city's real timetable, built weekly in CI; undefined when it can't be had (trips are then timed by rule of thumb). */
async function fetchSchedule(cityId: string): Promise<Schedule | undefined> {
	try {
		const baseURI = (globalThis as unknown as { document: { baseURI: string } }).document.baseURI;
		const res = await fetch(new URL(`data/cities/${cityId}/schedule.json`, baseURI), { cache: 'no-cache' });
		if (!res.ok) return undefined;
		const s = (await res.json()) as Schedule;
		return s?.r ? s : undefined;
	} catch {
		return undefined;
	}
}

class NetworkStore {
	net = $state<Network | null>(null);
	error = $state('');
	loading = $state(false);
	/** The city whose network is loading or loaded. */
	private for = '';

	/** Load the network of the city on screen: from the device's cache at once, then fresh once a day. */
	async load(force = false) {
		const id = city.id;
		if (this.loading && this.for === id) return;
		if (this.for !== id) {
			// Another city: nothing of the last one may stay on screen.
			this.for = id;
			this.net = null;
			this.error = '';
		}
		this.loading = true;
		try {
			const cached = (await idbGet(cacheKey(id)).catch(() => null)) as Network | null;
			if (this.for !== id) return;
			const feeds = cityPack(id).feeds;
			if (cached && cached.version === VERSION) {
				this.net = cached;
				if (!force && Date.now() - cached.fetchedAt < (feeds.kind === 'mbta' ? MAX_AGE : STATIC_MAX_AGE)) {
					// A network kept from before timetables came along: fetch its timetable now.
					if (!cached.schedule) {
						const schedule = await fetchSchedule(id);
						if (schedule && this.for === id) {
							this.net = { ...cached, schedule };
							await idbSet(cacheKey(id), $state.snapshot(this.net)).catch(() => {});
						}
					}
					return;
				}
			}
			const [built, schedule] = await Promise.all([feeds.kind === 'mbta' ? fetchMbtaNetwork() : fetchStaticNetwork(feeds.network), fetchSchedule(id)]);
			if (this.for !== id) return;
			// The real timetable rides with the network; the last one stays if this fetch failed.
			const keep = schedule ?? cached?.schedule;
			const fresh = keep ? { ...built, schedule: keep } : built;
			this.net = fresh;
			await idbSet(cacheKey(id), $state.snapshot(fresh)).catch(() => {});
			this.error = '';
		} catch (e) {
			if (this.for === id && !this.net) this.error = (e as Error).message;
		} finally {
			if (this.for === id) this.loading = false;
		}
	}
}
export const network = new NetworkStore();

// ---------- helpers that work on a loaded network ----------

export function routeById(net: Network, id: string) {
	return net.routes.find((r) => r.id === id);
}

export function parentOf(net: Network, stopId: string | null | undefined): string | null {
	if (!stopId) return null;
	return net.childToParent[stopId] ?? (net.stations[stopId] ? stopId : null);
}

/** Nearest station on a given route to a point; used when a vehicle reports an unknown platform id. */
export function nearestStation(net: Network, lat: number, lon: number, routeId?: string): string | null {
	let best: string | null = null;
	let bestD = Infinity;
	for (const s of Object.values(net.stations)) {
		if (routeId && !s.routes.includes(routeId)) continue;
		const d = haversineKm(lat, lon, s.lat, s.lon);
		if (d < bestD) {
			bestD = d;
			best = s.id;
		}
	}
	return best;
}

/** One vertical "timetable" strip per route: the longest pattern plus branches that leave it. */
export function stripFor(net: Network, routeId: string): Strip {
	let pats = net.patterns.filter((p) => p.routeId === routeId && p.direction === 0);
	// A route listed only inbound (a seasonal boat out of season): its stops read the other way round.
	if (!pats.length) pats = net.patterns.filter((p) => p.routeId === routeId).map((p) => ({ ...p, stops: [...p.stops].reverse() }));
	if (!pats.length) return { main: [], branches: [] };
	const sorted = [...pats].sort((a, b) => b.stops.length - a.stops.length);
	const main = sorted[0].stops;
	const inMain = new Set(main);
	const branches: Strip['branches'] = [];
	const seen = new Set<string>();
	for (const p of sorted.slice(1)) {
		let after = p.stops[0];
		let run: string[] = [];
		for (const s of p.stops) {
			if (inMain.has(s)) {
				if (run.length) break;
				after = s;
			} else if (!seen.has(s)) {
				run.push(s);
			}
		}
		if (run.length) {
			run.forEach((s) => seen.add(s));
			branches.push({ after, stops: run, label: net.stations[run[run.length - 1]]?.name ?? p.headsign });
		}
	}
	return { main, branches };
}
