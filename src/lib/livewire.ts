// The live snapshot as sent to the app (/live?v=2): the same vehicles in a much smaller shape. Short keys,
// positions to about ten metres, times in seconds before the snapshot, and anything empty or repeated left out:
// no null fields, a label only when it differs from the id, and only the cars that report how full they are.
// Pure functions: the Worker packs, the app unpacks, and both bundle this file.
import type { Carriage, LiveSnapshot, Vehicle } from './feed';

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
}

// Four places: about 10 metres, finer than a train drawn on the map.
const round4 = (x: number) => Math.round(x * 1e4) / 1e4;

/** A car's crowding worth sending: a percentage, or a word other than "no data". */
export function carReports(c: Carriage): boolean {
	return c.pct !== null || (!!c.occupancy && c.occupancy !== 'NO_DATA_AVAILABLE');
}

export function packLive(snap: LiveSnapshot): PackedLive {
	return {
		v: 2,
		at: snap.at,
		alertsAt: snap.alertsAt,
		vs: snap.vehicles.map((v) => {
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
			return p;
		}),
		alerts: snap.alerts,
		...(snap.ferries !== undefined ? { ferries: snap.ferries } : {}),
		...(snap.offers ? { offers: snap.offers } : {}),
		...(snap.data ? { data: snap.data } : {})
	};
}

export function unpackLive(w: PackedLive): LiveSnapshot {
	return {
		at: w.at,
		alertsAt: w.alertsAt,
		vehicles: w.vs.map(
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
				...(p.g !== undefined ? { leftAt: w.at - p.g * 1000 } : {})
			})
		),
		alerts: w.alerts,
		...(w.ferries !== undefined ? { ferries: w.ferries } : {}),
		...(w.offers ? { offers: w.offers } : {}),
		...(w.data ? { data: w.data } : {})
	};
}
