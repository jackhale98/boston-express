// The rail network: routes, stations, canonical stop patterns and line shapes.
// Loaded from the V3 API once a day and cached in IndexedDB so the app starts offline.
import { get as idbGet, set as idbSet } from 'idb-keyval';
import { get, indexIncluded, relId, relIds } from './api.svelte';
import { decodePolyline, haversineKm, thin, type LngLat } from './geo';

export type Mode = 'subway' | 'light' | 'commuter';

export interface Route {
	id: string;
	name: string;
	short: string;
	color: string;
	textColor: string;
	type: number;
	mode: Mode;
	directionNames: string[];
	directionDestinations: string[];
	sort: number;
}
export interface Station {
	id: string;
	name: string;
	lat: number;
	lon: number;
	routes: string[];
}
export interface Pattern {
	id: string;
	routeId: string;
	direction: number;
	headsign: string;
	stops: string[]; // parent station ids in travel order
}
export interface Strip {
	main: string[];
	branches: { after: string; stops: string[]; label: string }[];
}
export interface Network {
	version: number;
	fetchedAt: number;
	routes: Route[];
	stations: Record<string, Station>;
	patterns: Pattern[];
	childToParent: Record<string, string>;
	shapes: Record<string, LngLat[][]>;
}

const VERSION = 4;

/** Two- and three-letter line codes; letters always travel with colour so neither carries meaning alone. */
const SHORT: Record<string, string> = {
	Red: 'RL',
	Orange: 'OL',
	Blue: 'BL',
	Mattapan: 'M',
	'CR-Fairmount': 'FMT',
	'CR-NewBedford': 'NBD',
	'CR-Fitchburg': 'FBG',
	'CR-Worcester': 'WOR',
	'CR-Franklin': 'FRK',
	'CR-Foxboro': 'FOX',
	'CR-Greenbush': 'GRB',
	'CR-Haverhill': 'HVL',
	'CR-Kingston': 'KNG',
	'CR-Lowell': 'LWL',
	'CR-Needham': 'NDM',
	'CR-Newburyport': 'NBP',
	'CR-Providence': 'PVD'
};
const CACHE_KEY = 'bx.network';
const MAX_AGE = 24 * 3600_000;

export function modeOf(type: number): Mode {
	return type === 2 ? 'commuter' : type === 0 ? 'light' : 'subway';
}

async function fetchNetwork(): Promise<Network> {
	const routesDoc = await get('/routes', {
		'filter[type]': '0,1,2',
		'fields[route]':
			'long_name,short_name,color,text_color,type,direction_names,direction_destinations,sort_order'
	});
	const routes: Route[] = routesDoc.data.map((r) => {
		const a = r.attributes;
		const mode = modeOf(a.type);
		return {
			id: r.id,
			name: mode === 'commuter' ? a.long_name.replace(/ Line$/, '') : a.long_name,
			short: a.short_name || SHORT[r.id] || (r.id.startsWith('Green-') ? r.id.slice(6) : r.id.replace('CR-', '').slice(0, 3).toUpperCase()),
			color: '#' + a.color,
			textColor: '#' + a.text_color,
			type: a.type,
			mode,
			directionNames: a.direction_names,
			directionDestinations: a.direction_destinations,
			sort: a.sort_order
		};
	});
	routes.sort((a, b) => a.sort - b.sort);

	const pDoc = await get('/route_patterns', {
		'filter[route]': routes.map((r) => r.id).join(','),
		'filter[canonical]': 'true',
		include: 'representative_trip.stops,representative_trip.shape',
		'fields[route_pattern]': 'direction_id,name',
		'fields[trip]': 'headsign',
		'fields[stop]': 'name,latitude,longitude',
		'fields[shape]': 'polyline'
	});
	const inc = indexIncluded(pDoc);
	const childToParent: Record<string, string> = {};
	const acc: Record<string, { name: string; lat: number; lon: number; n: number; routes: Set<string> }> = {};
	const patterns: Pattern[] = [];
	const shapes: Record<string, LngLat[][]> = {};

	for (const p of pDoc.data) {
		const routeId = relId(p, 'route')!;
		const trip = inc.get(`trip:${relId(p, 'representative_trip')}`);
		if (!trip) continue;
		const stops: string[] = [];
		for (const sid of relIds(trip, 'stops')) {
			const s = inc.get(`stop:${sid}`);
			if (!s) continue;
			const parent = relId(s, 'parent_station') ?? s.id;
			childToParent[s.id] = parent;
			const a = (acc[parent] ??= { name: s.attributes.name, lat: 0, lon: 0, n: 0, routes: new Set() });
			a.lat += s.attributes.latitude;
			a.lon += s.attributes.longitude;
			a.n++;
			a.routes.add(routeId);
			if (stops[stops.length - 1] !== parent) stops.push(parent);
		}
		patterns.push({
			id: p.id,
			routeId,
			direction: p.attributes.direction_id,
			headsign: trip.attributes.headsign,
			stops
		});
		const shape = inc.get(`shape:${relId(trip, 'shape')}`);
		if (shape && p.attributes.direction_id === 0) {
			(shapes[routeId] ??= []).push(thin(decodePolyline(shape.attributes.polyline)));
		}
	}

	const stations: Record<string, Station> = {};
	for (const [id, a] of Object.entries(acc)) {
		stations[id] = {
			id,
			name: a.name,
			lat: +(a.lat / a.n).toFixed(5),
			lon: +(a.lon / a.n).toFixed(5),
			routes: [...a.routes]
		};
	}
	for (const r of routes) {
		// Parent ids map to themselves so vehicle stop ids that are already parents resolve.
		for (const s of Object.keys(stations)) childToParent[s] ??= s;
		void r;
	}
	return { version: VERSION, fetchedAt: Date.now(), routes, stations, patterns, childToParent, shapes };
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

/** Typical minutes between adjacent stations, from distance and mode. Used for routing and estimates. */
export function legMinutes(km: number, mode: Mode): number {
	if (mode === 'commuter') return Math.max(3, km * 1.1 + 1);
	if (mode === 'light') return Math.max(1.5, km * 2.6 + 0.6);
	return Math.max(1.5, km * 1.9 + 0.6);
}
