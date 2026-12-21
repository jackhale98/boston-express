// Where a train is, in a rider's words, allowing for how old the report is.
//
// The MBTA's positions for moving subway trains are already 13-18 s old when fetched, and the Dispatcher's poll
// and the app's own refresh add about as much again: a train shown "at" the station it left may be pulling into
// the next one. Where the agency predicts the train's next arrivals (served with it, `arrivals`), those say: within
// half a minute of its predicted arrival, or past it, it is arriving; a train reported standing at a station its
// predictions have moved on from has left it. Otherwise a train on its way is placed by when it was seen leaving its
// last station (`leftAt`) and the time a hop of that length takes, and a report that is plainly behind says
// "arriving" rather than "at".
import type { Network } from './network.svelte';
import { haversineKm } from './geo';

/** Speed between stops, accelerating and braking included (km/h), by mode. */
const HOP_KMH: Record<string, number> = { subway: 30, light: 20, commuter: 55, ferry: 25, bus: 16 };
/** Just left: for this long after leaving, a train is "leaving" its last station. */
const LEAVING_MS = 20_000;
/** This close to its predicted arrival, or past it, a train is arriving. */
const ARRIVING_MS = 30_000;

export interface PlaceView {
	routeId: string;
	status: string;
	stop: string | null;
	prevStop: string | null;
	updatedAt: number;
	leftAt?: number;
	/** Predicted arrivals: station, when (ms), in order. */
	arrivals?: [string, number][];
}

/** Minutes a hop between two stations takes, by its length. */
export function hopMinutes(net: Network, a: string, b: string, routeId: string): number {
	const x = net.stations[a];
	const y = net.stations[b];
	if (!x || !y) return 2;
	const kmh = HOP_KMH[net.routes.find((r) => r.id === routeId)?.mode ?? 'subway'] ?? 30;
	return Math.max(0.75, (haversineKm(x.lat, x.lon, y.lat, y.lon) / kmh) * 60);
}

export type Place = { kind: 'at' | 'arriving'; station: string } | { kind: 'leaving'; station: string; next: string } | { kind: 'between'; from: string; to: string } | { kind: 'toward'; station: string };

/** Where train `v` most likely is at `now`. */
export function trainPlace(net: Network, v: PlaceView, now: number): Place | null {
	if (!v.stop) return null;
	const a = v.arrivals?.length ? v.arrivals : null;
	const due = a?.find(([st]) => st === v.stop);
	// Its predictions have moved past the stop it reports: it has left there for the first one they name.
	if (a && !due) return a[0][1] - now <= ARRIVING_MS ? { kind: 'arriving', station: a[0][0] } : { kind: 'between', from: v.stop, to: a[0][0] };
	if (v.status === 'STOPPED_AT') return { kind: 'at', station: v.stop };
	if (due && due[1] - now <= ARRIVING_MS) return { kind: 'arriving', station: v.stop };
	// Reported pulling in: so it is, unless its prediction puts it over a minute out (the MBTA's own say -10 to 80 s).
	if (v.status === 'INCOMING_AT' && (!due || due[1] - now <= 2 * ARRIVING_MS)) return { kind: 'arriving', station: v.stop };
	const prev = v.prevStop && v.prevStop !== v.stop ? v.prevStop : null;
	if (!prev) return { kind: 'toward', station: v.stop };
	const since = now - (v.leftAt ?? v.updatedAt);
	if (!due && since >= hopMinutes(net, prev, v.stop, v.routeId) * 60_000) return { kind: 'arriving', station: v.stop };
	if (since < LEAVING_MS) return { kind: 'leaving', station: prev, next: v.stop };
	return { kind: 'between', from: prev, to: v.stop };
}

/** The same in words: "at Back Bay", "arriving at Back Bay", "leaving Massachusetts Avenue", … */
export function placeWords(net: Network, v: PlaceView, now: number): string | null {
	const p = trainPlace(net, v, now);
	const nm = (id: string) => net.stations[id]?.name ?? id;
	if (!p) return null;
	switch (p.kind) {
		case 'at':
			return `at ${nm(p.station)}`;
		case 'arriving':
			return `arriving at ${nm(p.station)}`;
		case 'leaving':
			return `leaving ${nm(p.station)}`;
		case 'between':
			return `${nm(p.from)} to ${nm(p.to)}`;
		case 'toward':
			return `on its way to ${nm(p.station)}`;
	}
}
