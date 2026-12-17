// MBTA feed normalisation shared by the app and the Cloudflare Dispatcher.
// Pure functions only: no Svelte runes, no browser APIs, so the Worker can bundle this file as is.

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
}

/** The subset of the network the normalisers need. `Network` from network.svelte.ts satisfies it. */
export interface FeedNet {
	routes: { id: string }[];
	stations: Record<string, { lat: number; lon: number; routes: string[] }>;
	childToParent: Record<string, string>;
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
export const ALERT_PARAMS: Record<string, string> = {
	'filter[activity]': 'ALL',
	'filter[datetime]': 'NOW',
	'fields[alert]': 'header,short_header,effect,severity,cause,lifecycle,informed_entity,updated_at'
};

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
		let stop = parentOfStop(net, rel(v, 'stop'));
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
			status: a.current_status,
			stop,
			prevStop: p ? (p.stop !== stop ? p.stop : p.prevStop) : null,
			headsign: (tripId && trips.get(tripId)?.attributes.headsign) || p?.headsign || '',
			tripId,
			updatedAt: Date.parse(a.updated_at),
			carriages: (a.carriages ?? []).map((c: any) => ({
				label: c.label,
				occupancy: c.occupancy_status,
				pct: c.occupancy_percentage ?? null
			})),
			occupancy: a.occupancy_status
		};
	}
	return next;
}

export function normalizeAlerts(doc: FeedDoc, net: FeedNet): Alert[] {
	const routeIds = new Set(net.routes.map((r) => r.id));
	const out: Alert[] = [];
	for (const al of doc.data) {
		const a = al.attributes;
		const routes = new Set<string>();
		const stops = new Set<string>();
		let facility = false;
		for (const e of a.informed_entity ?? []) {
			if (e.route && routeIds.has(e.route)) routes.add(e.route);
			const p = e.stop ? parentOfStop(net, e.stop) : null;
			if (p) stops.add(p);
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
			lifecycle: a.lifecycle,
			routes: [...routes],
			stops: [...stops],
			facility,
			updatedAt: Date.parse(a.updated_at)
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
}
