// The canonical rail network, loaded the same way as the app (src/lib/network.svelte.ts) but without
// line shapes: the Dispatcher needs stations and stop patterns, not geometry.
import type { Network, Route } from '../../src/lib/network.svelte';

export const MBTA = 'https://api-v3.mbta.com';

interface Res {
	id: string;
	type: string;
	attributes: Record<string, any>;
	relationships?: Record<string, { data: any }>;
}
interface Doc {
	data: Res[];
	included?: Res[];
}

let base = MBTA;
/** Point the Dispatcher at another V3-compatible server (local testing with a fake feed). */
export function setMbtaBase(url: string | undefined) {
	base = (url || MBTA).replace(/\/$/, '');
}

export async function mbtaGet(path: string, params: Record<string, string>, key: string): Promise<Doc> {
	const url = new URL(base + path);
	for (const [k, v] of Object.entries(params)) url.searchParams.set(k, v);
	if (key) url.searchParams.set('api_key', key);
	const res = await fetch(url, { headers: { accept: 'application/vnd.api+json' } });
	if (!res.ok) throw new Error(`MBTA ${res.status} for ${path}`);
	return res.json();
}

const rel = (r: Res, name: string): string | null => {
	const d = r.relationships?.[name]?.data;
	return d && !Array.isArray(d) ? d.id : null;
};
const rels = (r: Res, name: string): string[] => {
	const d = r.relationships?.[name]?.data;
	return !d ? [] : Array.isArray(d) ? d.map((x: any) => x.id) : [d.id];
};

export async function fetchNetwork(key: string): Promise<Network> {
	const routesDoc = await mbtaGet(
		'/routes',
		{
			'filter[type]': '0,1,2',
			'fields[route]': 'long_name,short_name,color,text_color,type,direction_names,direction_destinations,sort_order'
		},
		key
	);
	const routes: Route[] = routesDoc.data.map((r) => {
		const a = r.attributes;
		const mode = a.type === 2 ? 'commuter' : a.type === 0 ? 'light' : 'subway';
		return {
			id: r.id,
			name: mode === 'commuter' ? String(a.long_name).replace(/ Line$/, '') : a.long_name,
			short: a.short_name || r.id,
			color: '#' + a.color,
			textColor: '#' + a.text_color,
			type: a.type,
			mode,
			directionNames: a.direction_names,
			directionDestinations: a.direction_destinations,
			sort: a.sort_order
		} as Route;
	});
	routes.sort((a, b) => a.sort - b.sort);

	const pDoc = await mbtaGet(
		'/route_patterns',
		{
			'filter[route]': routes.map((r) => r.id).join(','),
			'filter[canonical]': 'true',
			include: 'representative_trip.stops',
			'fields[route_pattern]': 'direction_id,name',
			'fields[trip]': 'headsign',
			'fields[stop]': 'name,latitude,longitude'
		},
		key
	);
	const inc = new Map<string, Res>();
	for (const r of pDoc.included ?? []) inc.set(`${r.type}:${r.id}`, r);
	const childToParent: Record<string, string> = {};
	const acc: Record<string, { name: string; lat: number; lon: number; n: number; routes: Set<string> }> = {};
	const patterns: Network['patterns'] = [];
	for (const p of pDoc.data) {
		const routeId = rel(p, 'route')!;
		const trip = inc.get(`trip:${rel(p, 'representative_trip')}`);
		if (!trip) continue;
		const stops: string[] = [];
		for (const sid of rels(trip, 'stops')) {
			const s = inc.get(`stop:${sid}`);
			if (!s) continue;
			const parent = rel(s, 'parent_station') ?? s.id;
			childToParent[s.id] = parent;
			const a = (acc[parent] ??= { name: s.attributes.name, lat: 0, lon: 0, n: 0, routes: new Set() });
			a.lat += s.attributes.latitude;
			a.lon += s.attributes.longitude;
			a.n++;
			a.routes.add(routeId);
			if (stops[stops.length - 1] !== parent) stops.push(parent);
		}
		patterns.push({ id: p.id, routeId, direction: p.attributes.direction_id, headsign: trip.attributes.headsign, stops });
	}
	const stations: Network['stations'] = {};
	for (const [id, a] of Object.entries(acc)) {
		stations[id] = { id, name: a.name, lat: +(a.lat / a.n).toFixed(5), lon: +(a.lon / a.n).toFixed(5), routes: [...a.routes] };
		childToParent[id] ??= id;
	}
	return { version: 0, fetchedAt: Date.now(), routes, stations, patterns, childToParent, shapes: {} };
}
