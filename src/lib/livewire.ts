// The live snapshot as sent to the app: the same vehicles in a much smaller shape. Short keys, positions to
// about ten metres, times in seconds before the snapshot, and anything empty or repeated left out: no null
// fields, a label only when it differs from the id, and only the cars that report how full they are.
//
// Two shapes. /live?v=2 has everything in one, as apps from before December 2026 read it. /live?v=3 has the
// trains, the jobs on offer and the rest, but not the alerts (about 70% of the bytes, and they change only now
// and then): it names the alerts' current tag, and the app fetches /alerts only when that differs from the
// one it holds. Both carry a strong ETag, so an unchanged answer is a 304.
// Pure functions: the Worker packs, the app unpacks, and both bundle this file.
import type { Alert, Carriage, LiveSnapshot, Vehicle } from './feed';

const STATUS = ['STOPPED_AT', 'INCOMING_AT', 'IN_TRANSIT_TO'] as const;

interface PackedVehicle {
	i: string; // id
	l?: string; // label, when not the id
	r: string; // route id
	d: number; // direction
	a: number; // latitude
	o: number; // longitude
	b?: number; // bearing, when not 0
	s: number; // status, index into STATUS
	t?: string; // stop
	p?: string; // previous stop
	h?: string; // headsign
	j?: string; // trip id
	u: number; // seconds between the vehicle's report and the snapshot
	c?: ([string, number | null] | [string, number | null, string])[]; // cars that report crowding: label, percent full, the feed's word
	x?: 'timetable';
	g?: number; // seconds between leaving the previous stop and the snapshot
	/**
	 * Predicted arrivals, flat: a station then seconds, for each. The first time counts from the snapshot, each next
	 * one from the one before. The first station is left out when it is the vehicle's next stop (`t`).
	 */
	n?: (string | number)[];
	k?: string[]; // stations its trip skips
	m?: string[]; // stations ahead its own stops leave out: empty when it calls at every one, absent when not known
}
export interface PackedLive {
	v: 2;
	at: number;
	alertsAt: number;
	vs: PackedVehicle[];
	alerts: LiveSnapshot['alerts'];
	ferries?: LiveSnapshot['ferries'];
	offers?: LiveSnapshot['offers'];
	data?: LiveSnapshot['data'];
	silent?: LiveSnapshot['silent'];
}

/** /live?v=3: everything but the alerts. */
export interface PackedTrains {
	v: 3;
	at: number;
	alertsAt: number;
	/** The ETag /alerts answers with now: the app fetches the alerts only when this differs from the tag it holds. */
	alertsTag: string;
	/** When the server expects to look again (its clock): the app asks just after, not on a timer of its own. */
	next?: number;
	vs: PackedVehicle[];
	ferries?: LiveSnapshot['ferries'];
	offers?: LiveSnapshot['offers'];
	data?: LiveSnapshot['data'];
	silent?: LiveSnapshot['silent'];
}

/** /alerts: a city's alerts, apart from the trains. */
export interface PackedAlerts {
	alerts: Alert[];
}

// Four places: about 10 metres, finer than a train drawn on the map.
const round4 = (x: number) => Math.round(x * 1e4) / 1e4;

/** A car's crowding worth sending: a percentage, or a word other than "no data". */
export function carReports(c: Carriage): boolean {
	return c.pct !== null || (!!c.occupancy && c.occupancy !== 'NO_DATA_AVAILABLE');
}

function packArrivals(list: [string, number][], next: string | null, at: number): (string | number)[] {
	const out: (string | number)[] = [];
	let last = 0;
	list.forEach(([station, t], i) => {
		const sec = Math.round((t - at) / 1000);
		if (i > 0 || station !== next) out.push(station);
		out.push(sec - last);
		last = sec;
	});
	return out;
}

function unpackArrivals(n: (string | number)[], next: string | null, at: number): [string, number][] {
	const out: [string, number][] = [];
	let station: string | null = null;
	let sec = 0;
	for (const x of n) {
		if (typeof x === 'string') {
			station = x;
			continue;
		}
		sec += x;
		const st = station ?? (out.length ? null : next);
		if (st) out.push([st, at + sec * 1000]);
		station = null;
	}
	return out;
}

export function packLive(snap: LiveSnapshot): PackedLive {
	return {
		v: 2,
		at: snap.at,
		alertsAt: snap.alertsAt,
		vs: packVehicles(snap),
		alerts: snap.alerts,
		...(snap.ferries !== undefined ? { ferries: snap.ferries } : {}),
		...(snap.offers ? { offers: snap.offers } : {}),
		...(snap.data ? { data: snap.data } : {}),
		...(snap.silent?.length ? { silent: snap.silent } : {})
	};
}

/** The v3 shape: the snapshot without its alerts, naming the alerts' tag and when the server looks next. */
export function packTrains(snap: LiveSnapshot, alertsTag: string, next?: number): PackedTrains {
	return {
		v: 3,
		at: snap.at,
		alertsAt: snap.alertsAt,
		alertsTag,
		...(next ? { next } : {}),
		vs: packVehicles(snap),
		...(snap.ferries !== undefined ? { ferries: snap.ferries } : {}),
		...(snap.offers ? { offers: snap.offers } : {}),
		...(snap.data ? { data: snap.data } : {}),
		...(snap.silent?.length ? { silent: snap.silent } : {})
	};
}

/** A v3 answer and the alerts held for it, as one snapshot. */
export function unpackTrains(w: PackedTrains, alerts: Alert[], alertsAt = w.alertsAt): LiveSnapshot {
	return {
		at: w.at,
		alertsAt,
		vehicles: unpackVehicles(w),
		alerts,
		...(w.ferries !== undefined ? { ferries: w.ferries } : {}),
		...(w.offers ? { offers: w.offers } : {}),
		...(w.data ? { data: w.data } : {}),
		...(w.silent?.length ? { silent: w.silent } : {})
	};
}

function packVehicles(snap: LiveSnapshot): PackedVehicle[] {
	return snap.vehicles.map((v) => {
			const p: PackedVehicle = {
				i: v.id,
				r: v.routeId,
				d: v.direction,
				a: round4(v.lat),
				o: round4(v.lon),
				s: Math.max(0, STATUS.indexOf(v.status)),
				u: Math.round((snap.at - v.updatedAt) / 1000)
			};
			if (v.label !== v.id) p.l = v.label;
			if (v.bearing) p.b = Math.round(v.bearing);
			if (v.stop) p.t = v.stop;
			if (v.prevStop) p.p = v.prevStop;
			if (v.headsign) p.h = v.headsign;
			if (v.tripId) p.j = v.tripId;
			const cars = v.carriages.filter(carReports).map((c): [string, number | null] | [string, number | null, string] => {
				// The word adds nothing beside a percentage, except New York's mark that the figure is an estimate.
				const word = c.occupancy && c.occupancy !== 'NO_DATA_AVAILABLE' && (c.pct === null || c.occupancy === 'ESTIMATE') ? c.occupancy : null;
				return word ? [c.label, c.pct, word] : [c.label, c.pct];
			});
			if (cars.length) p.c = cars;
			if (v.source) p.x = v.source;
			if (v.leftAt !== undefined) p.g = Math.round((snap.at - v.leftAt) / 1000);
			if (v.arrivals?.length) p.n = packArrivals(v.arrivals, v.stop, snap.at);
			if (v.skips?.length) p.k = v.skips;
			if (v.misses) p.m = v.misses;
			return p;
		});
}

export function unpackLive(w: PackedLive): LiveSnapshot {
	return {
		at: w.at,
		alertsAt: w.alertsAt,
		vehicles: unpackVehicles(w),
		alerts: w.alerts,
		...(w.ferries !== undefined ? { ferries: w.ferries } : {}),
		...(w.offers ? { offers: w.offers } : {}),
		...(w.data ? { data: w.data } : {}),
		...(w.silent?.length ? { silent: w.silent } : {})
	};
}

function unpackVehicles(w: { at: number; vs: PackedVehicle[] }): Vehicle[] {
	return w.vs.map(
			(p): Vehicle => ({
				id: p.i,
				label: p.l ?? p.i,
				routeId: p.r,
				direction: p.d,
				lat: p.a,
				lon: p.o,
				bearing: p.b ?? 0,
				status: STATUS[p.s] ?? 'IN_TRANSIT_TO',
				stop: p.t ?? null,
				prevStop: p.p ?? null,
				headsign: p.h ?? '',
				tripId: p.j ?? null,
				updatedAt: w.at - p.u * 1000,
				carriages: (p.c ?? []).map(([label, pct, word]) => ({ label, occupancy: word ?? null, pct })),
				occupancy: null,
				...(p.x ? { source: p.x } : {}),
				...(p.g !== undefined ? { leftAt: w.at - p.g * 1000 } : {}),
				...(p.n?.length ? { arrivals: unpackArrivals(p.n, p.t ?? null, w.at) } : {}),
				...(p.k?.length ? { skips: p.k } : {}),
				...(p.m ? { misses: p.m } : {})
			})
		);
}
