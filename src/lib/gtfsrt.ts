// GTFS-realtime, the binary feed New York (and most agencies) publish: a small protobuf reader for the
// fields the game uses, and New York's trains and alerts turned into the same Vehicle and Alert shapes
// the MBTA's feed becomes (feed.ts). Pure: the Dispatcher fetches, this decodes, the tests feed it bytes.
import type { Alert, Vehicle } from './feed.ts';
import type { Network } from './netbuild.ts';

// ---------- protobuf, just enough ----------

type Field = { n: number; wire: number; v: number | bigint | Uint8Array };

/** Every field of one message, in order. Varints come back as numbers (or bigints past 2^53). */
export function fields(buf: Uint8Array): Field[] {
	const out: Field[] = [];
	let i = 0;
	const varint = (): number | bigint => {
		let lo = 0;
		let shift = 0;
		let big: bigint | null = null;
		for (;;) {
			if (i >= buf.length) throw new Error('truncated varint');
			const b = buf[i++];
			if (shift < 28) lo |= (b & 0x7f) << shift;
			else {
				big ??= BigInt(lo >>> 0);
				big |= BigInt(b & 0x7f) << BigInt(shift);
			}
			shift += 7;
			if (!(b & 0x80)) break;
			if (shift > 70) throw new Error('varint too long');
		}
		if (big === null) return lo >>> 0;
		return big <= BigInt(Number.MAX_SAFE_INTEGER) ? Number(big) : big;
	};
	while (i < buf.length) {
		const key = Number(varint());
		const n = key >>> 3;
		const wire = key & 7;
		if (wire === 0) out.push({ n, wire, v: varint() });
		else if (wire === 2) {
			const len = Number(varint());
			out.push({ n, wire, v: buf.subarray(i, i + len) });
			i += len;
		} else if (wire === 1) {
			out.push({ n, wire, v: buf.subarray(i, i + 8) });
			i += 8;
		} else if (wire === 5) {
			out.push({ n, wire, v: buf.subarray(i, i + 4) });
			i += 4;
		} else throw new Error(`unsupported wire type ${wire}`);
	}
	return out;
}
const dec = new TextDecoder();
const str = (f?: Field) => (f && f.v instanceof Uint8Array ? dec.decode(f.v) : '');
const num = (f?: Field) => (f ? Number(f.v) : undefined);
const one = (fs: Field[], n: number) => fs.find((f) => f.n === n);
const all = (fs: Field[], n: number) => fs.filter((f) => f.n === n);
const msg = (f?: Field) => (f && f.v instanceof Uint8Array ? fields(f.v) : []);

// ---------- the parts of GTFS-realtime the game reads ----------

export interface RtTrip {
	tripId: string;
	routeId: string;
	direction?: number;
	startTime?: string;
	/** New York's extension: which way the train is headed (1 north, 3 south) and its train id. */
	nyctDirection?: number;
	trainId?: string;
}
export interface RtStopTime {
	stopId: string;
	arrival?: number; // epoch seconds
	departure?: number;
}
export interface RtEntity {
	id: string;
	trip?: { trip: RtTrip; stops: RtStopTime[]; timestamp?: number };
	vehicle?: { trip?: RtTrip; stopId?: string; status?: number; timestamp?: number; seq?: number };
	alert?: { routes: string[]; stops: string[]; effect?: number; cause?: number; header: string; description: string; start?: number; end?: number };
}

function tripOf(fs: Field[]): RtTrip {
	const ext = msg(one(fs, 1001));
	return {
		tripId: str(one(fs, 1)),
		routeId: str(one(fs, 5)),
		direction: num(one(fs, 6)),
		startTime: str(one(fs, 2)) || undefined,
		nyctDirection: num(one(ext, 3)),
		trainId: str(one(ext, 1)) || undefined
	};
}
const timeOf = (fs: Field[]) => num(one(fs, 2));
const translated = (fs: Field[]) => {
	const t = all(fs, 1).map(msg);
	const en = t.find((x) => !str(one(x, 2)) || str(one(x, 2)).startsWith('en')) ?? t[0];
	return en ? str(one(en, 1)) : '';
};

/** A FeedMessage's header time (epoch seconds) and entities. */
export function decodeFeed(buf: Uint8Array): { timestamp?: number; entities: RtEntity[] } {
	const top = fields(buf);
	const header = msg(one(top, 1));
	const entities: RtEntity[] = [];
	for (const e of all(top, 2)) {
		const fs = msg(e);
		const ent: RtEntity = { id: str(one(fs, 1)) };
		const tu = one(fs, 3);
		if (tu) {
			const t = msg(tu);
			ent.trip = {
				trip: tripOf(msg(one(t, 1))),
				stops: all(t, 2).map((s) => {
					const st = msg(s);
					return { stopId: str(one(st, 4)), arrival: timeOf(msg(one(st, 2))), departure: timeOf(msg(one(st, 3))) };
				}),
				timestamp: num(one(t, 4))
			};
		}
		const vp = one(fs, 4);
		if (vp) {
			const v = msg(vp);
			const trip = one(v, 1);
			ent.vehicle = { trip: trip ? tripOf(msg(trip)) : undefined, seq: num(one(v, 3)), status: num(one(v, 4)), timestamp: num(one(v, 5)), stopId: str(one(v, 7)) || undefined };
		}
		const al = one(fs, 5);
		if (al) {
			const a = msg(al);
			const informed = all(a, 5).map(msg);
			const period = msg(one(a, 1));
			ent.alert = {
				routes: [...new Set(informed.map((x) => str(one(x, 2))).filter(Boolean))],
				stops: [...new Set(informed.map((x) => str(one(x, 5))).filter(Boolean))],
				cause: num(one(a, 6)),
				effect: num(one(a, 7)),
				header: translated(msg(one(a, 10))),
				description: translated(msg(one(a, 11))),
				start: num(one(period, 1)),
				end: num(one(period, 2))
			};
		}
		entities.push(ent);
	}
	return { timestamp: num(one(header, 3)), entities };
}

// ---------- New York ----------

/** The subway's realtime feeds, by the lines in each. */
export const NYC_FEEDS = ['gtfs-ace', 'gtfs-bdfm', 'gtfs-g', 'gtfs-jz', 'gtfs-nqrw', 'gtfs-l', 'gtfs', 'gtfs-si'];
export const nycFeedUrl = (feed: string) => `https://api-endpoint.mta.info/Dataservice/mtagtfsfeeds/nyct%2F${feed}`;
export const NYC_ALERTS_URL = 'https://api-endpoint.mta.info/Dataservice/mtagtfsfeeds/camsys%2Fsubway-alerts';

const STATUS = ['INCOMING_AT', 'STOPPED_AT', 'IN_TRANSIT_TO'] as const;
const P = (id: string) => `nyc:${id}`;

/** Which way a New York train runs, as the network's direction ids: 0 toward the north end, 1 south. */
function directionOf(t: RtTrip): number {
	if (t.direction === 0 || t.direction === 1) return t.direction;
	if (t.nyctDirection === 1) return 0;
	if (t.nyctDirection === 3) return 1;
	const m = /\.\.?([NS])/.exec(t.tripId);
	return m?.[1] === 'S' ? 1 : 0;
}

/** "11:54 am" from a trip's "11:54:00" start, as a New York train is known on the board. */
function startWords(t: RtTrip): string {
	const m = /^(\d+):(\d\d)/.exec(t.startTime ?? '');
	if (!m) return t.trainId?.trim() || t.tripId.slice(0, 6);
	const h = Number(m[1]) % 24;
	return `${h % 12 || 12}:${m[2]} ${h < 12 ? 'am' : 'pm'}`;
}

/**
 * New York's trains from its decoded feeds. Only trains that report a position are counted; the stop
 * is the parent station, and a train between stations is drawn halfway along.
 */
export function nycVehicles(feeds: { entities: RtEntity[] }[], net: Network, prev: Record<string, Vehicle>, nowMs: number): Record<string, Vehicle> {
	const routeIds = new Set(net.routes.map((r) => r.id));
	const updates = new Map<string, NonNullable<RtEntity['trip']>>();
	for (const f of feeds) for (const e of f.entities) if (e.trip) updates.set(e.trip.trip.tripId, e.trip);
	const next: Record<string, Vehicle> = {};
	for (const f of feeds) {
		for (const e of f.entities) {
			const vp = e.vehicle;
			const trip = vp?.trip;
			if (!vp || !trip?.tripId) continue;
			const routeId = P(trip.routeId);
			if (!routeIds.has(routeId)) continue;
			const ts = (vp.timestamp ?? 0) * 1000;
			// A train silent for a quarter of an hour has finished its run or lost its signal.
			if (ts && nowMs - ts > 15 * 60_000) continue;
			// The MTA lists trains waiting to start with a position stamped at their departure time: not running yet.
			if (ts && ts - nowMs > 60_000) continue;
			const tu = updates.get(trip.tripId);
			const rawStop = vp.stopId ?? tu?.stops[0]?.stopId;
			const stop = rawStop ? (net.childToParent[P(rawStop)] ?? (net.stations[P(rawStop)] ? P(rawStop) : null)) : null;
			if (!stop) continue;
			const id = P(trip.tripId);
			const p = prev[id];
			const prevStop = p ? (p.stop !== stop ? p.stop : p.prevStop) : null;
			const status = STATUS[vp.status ?? 2] ?? 'IN_TRANSIT_TO';
			const here = net.stations[stop];
			const from = prevStop ? net.stations[prevStop] : undefined;
			const between = status !== 'STOPPED_AT' && from;
			const lastStop = tu?.stops[tu.stops.length - 1]?.stopId;
			const last = lastStop ? net.childToParent[P(lastStop)] : undefined;
			next[id] = {
				id,
				label: startWords(trip),
				routeId,
				direction: directionOf(trip),
				lat: between ? (here.lat + from.lat) / 2 : here.lat,
				lon: between ? (here.lon + from.lon) / 2 : here.lon,
				bearing: 0,
				status,
				stop,
				prevStop,
				headsign: (last && net.stations[last]?.name) || p?.headsign || net.routes.find((r) => r.id === routeId)?.directionDestinations[directionOf(trip)] || '',
				tripId: trip.tripId,
				updatedAt: ts || nowMs,
				carriages: [],
				occupancy: null
			};
		}
	}
	return next;
}

const EFFECTS = ['', 'NO_SERVICE', 'REDUCED_SERVICE', 'SIGNIFICANT_DELAYS', 'DETOUR', 'ADDITIONAL_SERVICE', 'MODIFIED_SERVICE', 'OTHER_EFFECT', 'UNKNOWN_EFFECT', 'STOP_MOVED', 'NO_EFFECT', 'ACCESSIBILITY_ISSUE'];

/**
 * New York's service alerts in the MBTA's terms, so the game reads them the same way: no service is a
 * suspension, delays are delays, and elevator notices are elevator closures.
 */
export function nycAlerts(feed: { entities: RtEntity[] }, net: Network, nowMs: number): Alert[] {
	const out: Alert[] = [];
	const now = nowMs / 1000;
	for (const e of feed.entities) {
		const a = e.alert;
		if (!a || !a.header) continue;
		if ((a.start && a.start > now + 6 * 3600) || (a.end && a.end < now)) continue;
		const routes = a.routes.map(P).filter((r) => net.routes.some((x) => x.id === r));
		const stops = [...new Set(a.stops.map((s) => net.childToParent[P(s)] ?? P(s)).filter((s) => net.stations[s]))];
		if (!routes.length && !stops.length) continue;
		const raw = EFFECTS[a.effect ?? 0] ?? '';
		const elevator = /elevator/i.test(a.header);
		const effect = elevator ? 'ELEVATOR_CLOSURE' : raw === 'NO_SERVICE' ? 'SUSPENSION' : raw === 'SIGNIFICANT_DELAYS' ? 'DELAY' : raw === 'DETOUR' ? 'DETOUR' : 'SERVICE_CHANGE';
		out.push({
			id: P(e.id),
			header: a.header,
			short: a.header.length > 90 ? `${a.header.slice(0, 87)}…` : a.header,
			effect,
			severity: effect === 'SUSPENSION' ? 7 : effect === 'DELAY' ? 5 : 3,
			cause: String(a.cause ?? ''),
			lifecycle: a.start && a.start > now ? 'UPCOMING' : 'NEW',
			routes,
			stops,
			facility: elevator,
			updatedAt: nowMs
		});
	}
	return out;
}

/** A departure from a station, as the station page lists them. */
export interface Departure {
	trip: string;
	routeId: string;
	direction: number;
	headsign: string;
	/** Epoch ms. */
	at: number;
}

/**
 * The next departures from every station, from the trip updates' predicted times: up to `ahead` ms ahead
 * and `perStation` per station. A train's last stop is an arrival, not a departure, so it is left out.
 */
export function nycDepartures(
	feeds: { entities: RtEntity[] }[],
	net: Network,
	nowMs: number,
	ahead = 2 * 3600_000,
	perStation = 40
): Record<string, Departure[]> {
	const routeIds = new Set(net.routes.map((r) => r.id));
	const by: Record<string, Departure[]> = {};
	for (const f of feeds) {
		for (const e of f.entities) {
			const tu = e.trip;
			if (!tu || !tu.stops.length) continue;
			const routeId = P(tu.trip.routeId);
			if (!routeIds.has(routeId)) continue;
			const lastRaw = tu.stops[tu.stops.length - 1].stopId;
			const last = net.childToParent[P(lastRaw)] ?? P(lastRaw);
			const headsign = net.stations[last]?.name ?? '';
			const direction = directionOf(tu.trip);
			const seen = new Set<string>();
			for (let i = 0; i < tu.stops.length - 1; i++) {
				const st = tu.stops[i];
				const t = (st.departure ?? st.arrival ?? 0) * 1000;
				if (!t || t < nowMs - 60_000 || t > nowMs + ahead) continue;
				const station = net.childToParent[P(st.stopId)] ?? (net.stations[P(st.stopId)] ? P(st.stopId) : null);
				if (!station || station === last || seen.has(station)) continue;
				seen.add(station);
				(by[station] ??= []).push({ trip: P(tu.trip.tripId), routeId, direction, headsign, at: t });
			}
		}
	}
	for (const k of Object.keys(by)) by[k] = by[k].sort((a, b) => a.at - b.at).slice(0, perStation);
	return by;
}
