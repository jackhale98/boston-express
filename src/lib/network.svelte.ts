// The network: rail lines, ferries and the key buses, with stop patterns and line shapes.
// Loaded from the V3 API once a day and cached in IndexedDB so the app starts offline.
import { get as idbGet, set as idbSet } from 'idb-keyval';
import { get } from './api.svelte';
import { haversineKm } from './geo';
import { buildNetwork, isRail, NETWORK_VERSION, patternParams, ROUTE_PARAMS, routesFrom, type Network } from './netbuild';

export type { Mode, Route, Station, Pattern, Network } from './netbuild';
export { legMinutes, modeOf, isRail, isCityRail, NETWORK_VERSION } from './netbuild';

export interface Strip {
	main: string[];
	branches: { after: string; stops: string[]; label: string }[];
}

const VERSION = NETWORK_VERSION;
const CACHE_KEY = 'bx.network';
const MAX_AGE = 24 * 3600_000;

async function fetchNetwork(): Promise<Network> {
	const routes = routesFrom(await get('/routes', ROUTE_PARAMS));
	const rail = routes.filter((r) => isRail(r.mode)).map((r) => r.id);
	const other = routes.filter((r) => !isRail(r.mode)).map((r) => r.id);
	const [railDoc, otherDoc] = await Promise.all([
		get('/route_patterns', patternParams(rail, 'rail', true)),
		other.length ? get('/route_patterns', patternParams(other, 'other', true)) : Promise.resolve(null)
	]);
	return buildNetwork(routes, railDoc as any, otherDoc as any, { shapes: true, now: Date.now() });
}

class NetworkStore {
	net = $state<Network | null>(null);
	error = $state('');
	loading = $state(false);

	async load(force = false) {
		if (this.loading) return;
		this.loading = true;
		try {
			const cached = (await idbGet(CACHE_KEY).catch(() => null)) as Network | null;
			if (cached && cached.version === VERSION) {
				this.net = cached;
				if (!force && Date.now() - cached.fetchedAt < MAX_AGE) return;
			}
			const fresh = await fetchNetwork();
			this.net = fresh;
			await idbSet(CACHE_KEY, $state.snapshot(fresh)).catch(() => {});
			this.error = '';
		} catch (e) {
			if (!this.net) this.error = (e as Error).message;
		} finally {
			this.loading = false;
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
	const pats = net.patterns.filter((p) => p.routeId === routeId && p.direction === 0);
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
