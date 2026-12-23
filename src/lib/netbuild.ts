// Building the network from MBTA V3 documents. Pure functions: the app (network.svelte.ts) and the
// Cloudflare Dispatcher (worker/src/network.ts) fetch the same documents and build the same network
// here, and the tests feed it fixtures.
import { decodePolyline, haversineKm, thin, type LngLat } from './geo.ts';
import type { Schedule } from './schedule.ts';

export type Mode = 'subway' | 'light' | 'commuter' | 'ferry' | 'bus';
export const RAIL_MODES: Mode[] = ['subway', 'light', 'commuter'];
export const isRail = (m: Mode | string) => m === 'subway' || m === 'light' || m === 'commuter';
/** Subway and streetcar: the city lines every company starts on. */
/** Commuter Rail route ids: Boston's "CR-Lowell", and other cities' with their prefix ("nyc:CR-LI1"). */
export const isCommuterId = (id: string) => /^(?:[a-z]+:)?CR-/.test(id);
/** New York's buses: the MTA's "M15+" (Select Bus Service) is "nyc:B-M15-SBS", its "M42" "nyc:B-M42". */
export const nycBusId = (raw: string) => `nyc:B-${raw.replace(/\+$/, '-SBS')}`;
/** Bus route ids: Boston's are plain numbers ("28", the Silver Line's "741" included), New York's "nyc:B-...". */
export const isBusId = (id: string) => /^(?:\d+|nyc:B-.+)$/.test(id);
/** Boston's Silver Line: buses, but with stations of their own. */
export const isSilverLine = (id: string) => /^(?:74[1236]|749|751)$/.test(id);
/** The lines whose stations take a passport stamp: every railway, every ferry and the Silver Line. Other buses have none. */
export const stampRoutes = (net: Pick<Network, 'routes'>) => new Set(net.routes.filter((r) => isRail(r.mode) || r.mode === 'ferry' || isSilverLine(r.id)).map((r) => r.id));
/**
 * The stations that take a stamp, for the app's check-in and the server's check alike: on a railway or a ferry, or
 * a Silver Line station (the MBTA's own station ids, "place-..."; its stops at the kerb have bare numbers).
 */
export function stampStations(net: Pick<Network, 'routes' | 'stations'>): Set<string> {
	const lines = stampRoutes(net);
	return new Set(
		Object.values(net.stations ?? {})
			.filter((s) => s.routes?.some((r) => lines.has(r) && (!isSilverLine(r) || s.id.startsWith('place-'))))
			.map((s) => s.id)
	);
}
export const isCityRail = (m: Mode | string) => m === 'subway' || m === 'light';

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
	/** The MBTA's long name, kept for buses whose display name is just the number. */
	desc?: string;
	/** A ferry that only runs part of the year ("Seasonal Ferry"). */
	seasonal?: boolean;
}
export interface Station {
	id: string;
	name: string;
	lat: number;
	lon: number;
	routes: string[];
	/** The neighbourhood it stands in, where the city publishes them (New York: "Upper East Side"). */
	area?: string;
	/** The borough, in New York. */
	borough?: string;
}
export interface Pattern {
	id: string;
	routeId: string;
	direction: number;
	headsign: string;
	stops: string[]; // parent station ids in travel order
	/** Buses only: along-the-street km between kept stops, summed over the kerbside stops skipped. */
	hopKm?: number[];
}
export interface Network {
	/** The city pack this network belongs to; Boston's when absent (networks built before cities). */
	city?: string;
	/** Places found when the network was built (New York's railroad terminals), added to the pack's own. */
	places?: { hubs?: string[] };
	version: number;
	fetchedAt: number;
	routes: Route[];
	stations: Record<string, Station>;
	patterns: Pattern[];
	childToParent: Record<string, string>;
	/** The real timetable (static/data/cities/<city>/schedule.json), attached once loaded; absent, trips are timed by rule of thumb. */
	schedule?: Schedule;
	shapes: Record<string, LngLat[][]>;
	/**
	 * Kerbside bus stops the network skips, keyed "<route>|<stop>", mapped to the next kept station on
	 * that route. A bus reported at one is on its way to that station.
	 */
	passThrough?: Record<string, string>;
	/** Walks between linked stations inside the system: [station, station, minutes, what it's called]. */
	passages?: [string, string, number, string][];
}

/** Bump when the network's shape changes, so cached copies in browsers and the Dispatcher refresh. */
export const NETWORK_VERSION = 5;

/** Two- and three-letter line codes; letters always travel with colour so neither carries meaning alone. */
export const SHORT: Record<string, string> = {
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
	'CR-Providence': 'PVD',
	'Boat-EastBoston': 'EB'
};

export function modeOf(type: number): Mode {
	return type === 2 ? 'commuter' : type === 0 ? 'light' : type === 4 ? 'ferry' : type === 3 ? 'bus' : 'subway';
}

/** Bus descriptions that make the cut: the Silver Line and the frequent routes. Not the local buses. */
const KEPT_BUS = new Set(['Frequent Bus', 'Key Bus', 'Rapid Transit']);
export function keepBus(shortName: string, description: string): boolean {
	return /^SL/i.test(shortName ?? '') || KEPT_BUS.has(description ?? '');
}

/** Parameters for /routes. Buses are filtered after the fact, by description. */
export const ROUTE_PARAMS: Record<string, string> = {
	'filter[type]': '0,1,2,3,4',
	'fields[route]': 'long_name,short_name,description,color,text_color,type,direction_names,direction_destinations,sort_order'
};

/** Parameters for /route_patterns. Rail asks for canonical patterns; boats and buses for all, kept by typicality. */
export function patternParams(routeIds: string[], kind: 'rail' | 'other', shapes: boolean): Record<string, string> {
	const p: Record<string, string> = {
		'filter[route]': routeIds.join(','),
		include: shapes ? 'representative_trip.stops,representative_trip.shape' : 'representative_trip.stops',
		'fields[route_pattern]': kind === 'rail' ? 'direction_id,name' : 'direction_id,name,typicality',
		'fields[trip]': 'headsign',
		'fields[stop]': 'name,latitude,longitude'
	};
	if (kind === 'rail') p['filter[canonical]'] = 'true';
	if (shapes) p['fields[shape]'] = 'polyline';
	return p;
}

interface Res {
	id: string;
	type: string;
	attributes: Record<string, any>;
	relationships?: Record<string, { data: any }>;
}
export interface Doc {
	data: Res[];
	included?: Res[];
}
const rel = (r: Res, name: string): string | null => {
	const d = r.relationships?.[name]?.data;
	return d && !Array.isArray(d) ? d.id : null;
};
const rels = (r: Res, name: string): string[] => {
	const d = r.relationships?.[name]?.data;
	return !d ? [] : Array.isArray(d) ? d.map((x: any) => x.id) : [d.id];
};

export function routesFrom(doc: Doc): Route[] {
	const routes: Route[] = [];
	for (const r of doc.data) {
		const a = r.attributes;
		const mode = modeOf(a.type);
		if (mode === 'bus' && !keepBus(a.short_name, a.description)) continue;
		const short = a.short_name || SHORT[r.id] || (r.id.startsWith('Green-') ? r.id.slice(6) : r.id.replace(/^(CR|Boat)-/, '').slice(0, 3).toUpperCase());
		let name: string = a.long_name;
		if (mode === 'commuter') name = name.replace(/ Line$/, '');
		if (mode === 'bus') name = /^SL/i.test(short) ? short : `Route ${short}`;
		routes.push({
			id: r.id,
			name,
			short,
			color: '#' + a.color,
			textColor: '#' + a.text_color,
			type: a.type,
			mode,
			directionNames: a.direction_names,
			directionDestinations: a.direction_destinations,
			sort: a.sort_order,
			...(mode === 'bus' ? { desc: a.long_name } : {}),
			...(mode === 'ferry' && /seasonal/i.test(a.description ?? '') ? { seasonal: true } : {})
		});
	}
	routes.sort((a, b) => a.sort - b.sort);
	return routes;
}

/** A ferry landing this close to a station is the same place for freight: one short walk along the wharf. */
export const LANDING_SNAP_M = 400;
/** A kerbside bus stop this close to a station is that station's bus stop. */
export const BUS_SNAP_M = 180;

interface Acc {
	name: string;
	lat: number;
	lon: number;
	n: number;
	routes: Set<string>;
}

/**
 * Build the network. `rail` is the canonical-pattern document for subway, streetcar and Commuter Rail;
 * `other` the pattern document for ferries and the chosen buses (optional, for older callers).
 *
 * Buses stop only at stations already on the network (rail or ferry), at busways and Silver Line
 * stations (stops with a parent station), and at their own terminals. Kerbside stops in between are
 * dropped and their run folded into the hop, so legs connect hub to hub.
 */
export function buildNetwork(routes: Route[], rail: Doc, other: Doc | null, o: { shapes: boolean; now: number }): Network {
	const modeById = new Map(routes.map((r) => [r.id, r.mode]));
	const included = new Map<string, Res>();
	for (const d of [rail, other]) for (const r of d?.included ?? []) included.set(`${r.type}:${r.id}`, r);
	const childToParent: Record<string, string> = {};
	const acc: Record<string, Acc> = {};
	const patterns: Pattern[] = [];
	const shapes: Record<string, LngLat[][]> = {};
	// The other direction's track, for a route whose outbound trips carry none (some ferries).
	const backShapes: Record<string, LngLat[][]> = {};
	const passThrough: Record<string, string> = {};

	const station = (id: string, name: string) => (acc[id] ??= { name, lat: 0, lon: 0, n: 0, routes: new Set() });
	const place = (id: string, s: Res) => {
		const a = station(id, s.attributes.name);
		a.lat += s.attributes.latitude;
		a.lon += s.attributes.longitude;
		a.n++;
	};
	const near = (lat: number, lon: number, radiusM: number, only?: (id: string) => boolean): string | null => {
		let best: string | null = null;
		let bestD = radiusM / 1000;
		for (const [id, a] of Object.entries(acc)) {
			if (!a.n || (only && !only(id))) continue;
			const d = haversineKm(lat, lon, a.lat / a.n, a.lon / a.n);
			if (d < bestD) {
				bestD = d;
				best = id;
			}
		}
		return best;
	};
	const addShape = (p: Res, routeId: string, trip: Res) => {
		const shape = included.get(`shape:${rel(trip, 'shape')}`);
		if (!o.shapes || !shape) return;
		const into = p.attributes.direction_id === 0 ? shapes : backShapes;
		(into[routeId] ??= []).push(thin(decodePolyline(shape.attributes.polyline)));
	};

	// Rail first: its stations are what boats and buses connect to.
	for (const p of rail.data) {
		const routeId = rel(p, 'route')!;
		const trip = included.get(`trip:${rel(p, 'representative_trip')}`);
		if (!trip || !modeById.has(routeId)) continue;
		const stops: string[] = [];
		for (const sid of rels(trip, 'stops')) {
			const s = included.get(`stop:${sid}`);
			if (!s) continue;
			const parent = rel(s, 'parent_station') ?? s.id;
			childToParent[s.id] = parent;
			place(parent, s);
			acc[parent].routes.add(routeId);
			if (stops[stops.length - 1] !== parent) stops.push(parent);
		}
		patterns.push({ id: p.id, routeId, direction: p.attributes.direction_id, headsign: trip.attributes.headsign, stops });
		addShape(p, routeId, trip);
	}
	const railStations = new Set(Object.keys(acc));

	// Boats and buses: typical patterns only (the most typical each route has).
	const others = (other?.data ?? []).filter((p) => modeById.has(rel(p, 'route')!));
	const bestTyp = new Map<string, number>();
	for (const p of others) {
		const r = rel(p, 'route')!;
		const t = p.attributes.typicality ?? 1;
		bestTyp.set(r, Math.min(bestTyp.get(r) ?? 9, t));
	}
	const keep = others.filter((p) => (p.attributes.typicality ?? 1) === bestTyp.get(rel(p, 'route')!));
	// Ferries before buses, so a bus can stop at a ferry landing.
	keep.sort((a, b) => Number(modeById.get(rel(a, 'route')!) === 'bus') - Number(modeById.get(rel(b, 'route')!) === 'bus'));

	for (const p of keep) {
		const routeId = rel(p, 'route')!;
		const mode = modeById.get(routeId)!;
		const trip = included.get(`trip:${rel(p, 'representative_trip')}`);
		if (!trip) continue;
		const raw = rels(trip, 'stops')
			.map((id) => included.get(`stop:${id}`))
			.filter((s): s is Res => !!s);
		if (raw.length < 2) continue;
		const stops: string[] = [];
		const hopKm: number[] = [];
		const skipped: string[] = [];
		let run = 0;
		let last: Res | null = null;
		raw.forEach((s, i) => {
			if (last) run += haversineKm(last.attributes.latitude, last.attributes.longitude, s.attributes.latitude, s.attributes.longitude);
			last = s;
			const parent = rel(s, 'parent_station');
			let at: string | null = null;
			if (mode === 'ferry') {
				// A landing beside a station is that station; otherwise the landing is a stop of its own.
				at = (parent && railStations.has(parent) ? parent : null) ?? near(s.attributes.latitude, s.attributes.longitude, LANDING_SNAP_M, (x) => railStations.has(x));
				if (!at) {
					at = parent ?? s.id;
					place(at, s);
				}
			} else {
				if (parent && acc[parent]?.n) at = parent;
				else at = near(s.attributes.latitude, s.attributes.longitude, BUS_SNAP_M);
				if (!at && (parent || i === 0 || i === raw.length - 1)) {
					// A busway, a Silver Line station or the route's own terminal.
					at = parent ?? s.id;
					place(at, s);
				}
			}
			if (!at) {
				skipped.push(s.id);
				return;
			}
			childToParent[s.id] = at;
			acc[at].routes.add(routeId);
			for (const k of skipped) passThrough[`${routeId}|${k}`] = at;
			skipped.length = 0;
			if (stops[stops.length - 1] === at) return;
			if (stops.length) hopKm.push(+run.toFixed(2));
			stops.push(at);
			run = 0;
		});
		if (stops.length < 2) continue;
		patterns.push({
			id: p.id,
			routeId,
			direction: p.attributes.direction_id,
			headsign: trip.attributes.headsign,
			stops,
			...(mode === 'bus' ? { hopKm } : {})
		});
		addShape(p, routeId, trip);
	}

	const stations: Record<string, Station> = {};
	for (const [id, a] of Object.entries(acc)) {
		if (!a.n) continue;
		stations[id] = { id, name: a.name, lat: +(a.lat / a.n).toFixed(5), lon: +(a.lon / a.n).toFixed(5), routes: [...a.routes] };
		// Parent ids map to themselves so vehicle stop ids that are already parents resolve.
		childToParent[id] ??= id;
	}
	// Drop routes that ended up with no pattern (a bus whose stops all fell away, say).
	const withPatterns = new Set(patterns.map((p) => p.routeId));
	// Every route the map lists gets a track: the outbound shape, else the inbound one, else straight hops
	// between the stations of its longest pattern.
	if (o.shapes)
		for (const id of withPatterns) {
			if (shapes[id]?.length) continue;
			if (backShapes[id]?.length) {
				shapes[id] = backShapes[id];
				continue;
			}
			const longest = patterns.filter((p) => p.routeId === id).sort((a, b) => b.stops.length - a.stops.length)[0];
			const pts = longest.stops.map((sid) => stations[sid]).filter(Boolean).map((st): LngLat => [st.lon, st.lat]);
			if (pts.length >= 2) shapes[id] = [pts];
		}
	return {
		version: NETWORK_VERSION,
		fetchedAt: o.now,
		routes: routes.filter((r) => isRail(r.mode) || withPatterns.has(r.id)),
		stations,
		patterns,
		childToParent,
		shapes,
		passThrough
	};
}

/** Typical minutes between adjacent stops, from distance and mode. Used for routing and estimates. */
export function legMinutes(km: number, mode: Mode | 'walk'): number {
	if (mode === 'walk') return Math.max(3, km * 14 + 1); // a loaded cart at about 4 km/h
	if (mode === 'commuter') return Math.max(3, km * 1.1 + 1);
	if (mode === 'light') return Math.max(1.5, km * 2.6 + 0.6);
	// A boat at about 25 km/h, plus time to come alongside and tie up.
	if (mode === 'ferry') return Math.max(6, km * 2.4 + 5);
	// A bus in traffic at about 14 km/h, kerbside stops included.
	if (mode === 'bus') return Math.max(2, km * 4.3 + 1);
	return Math.max(1.5, km * 1.9 + 0.6);
}
