// GTFS-realtime, the binary feed New York (and most agencies) publish: a small protobuf reader for the
// fields the game uses, and New York's trains and alerts turned into the same Vehicle and Alert shapes
// the MBTA's feed becomes (feed.ts). Pure: the Dispatcher fetches, this decodes, the tests feed it bytes.
import { leftAtOf, type Alert, type Vehicle } from './feed.ts';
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
	trip?: { trip: RtTrip; stops: RtStopTime[]; timestamp?: number; train?: RtTrain };
	vehicle?: { trip?: RtTrip; stopId?: string; status?: number; timestamp?: number; seq?: number; train?: RtTrain; position?: { lat: number; lon: number } };
	alert?: { routes: string[]; stops: string[]; effect?: number; cause?: number; header: string; description: string; start?: number; end?: number };
}

/** A VehicleDescriptor: the railroads name their trains here (Metro-North's positions carry only this and a train number). */
export interface RtTrain {
	id?: string;
	label?: string;
}
/** A Position message's latitude and longitude (floats), when both are there. */
function positionOf(b: Field | undefined): { lat: number; lon: number } | undefined {
	const fs = msg(b);
	const f32 = (f?: Field) => (f && f.v instanceof Uint8Array && f.v.length === 4 ? new DataView(f.v.buffer, f.v.byteOffset, 4).getFloat32(0, true) : undefined);
	const lat = f32(one(fs, 1)),
		lon = f32(one(fs, 2));
	return lat !== undefined && lon !== undefined && lat !== 0 && lon !== 0 ? { lat, lon } : undefined;
}

function trainOf(b: Field | undefined): RtTrain | undefined {
	if (!b) return undefined;
	const fs = msg(b);
	const t = { id: str(one(fs, 1)) || undefined, label: str(one(fs, 2)) || undefined };
	return t.id || t.label ? t : undefined;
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
				timestamp: num(one(t, 4)),
				train: trainOf(one(t, 3))
			};
		}
		const vp = one(fs, 4);
		if (vp) {
			const v = msg(vp);
			const trip = one(v, 1);
			ent.vehicle = { trip: trip ? tripOf(msg(trip)) : undefined, seq: num(one(v, 3)), status: num(one(v, 4)), timestamp: num(one(v, 5)), stopId: str(one(v, 7)) || undefined, train: trainOf(one(v, 8)), position: positionOf(one(v, 2)) };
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

/** How one system's feed ids become the network's: the subway's "A" is "nyc:A"; the LIRR's line "1" is "nyc:CR-LI1". */
export interface RtIds {
	route: (id: string) => string;
	stop: (id: string) => string;
	trip: (id: string) => string;
	/** The timetable's line (its own route id) for a train number, where a railroad's positions name trains only by number. */
	routeOfTrain?: (train: string) => string | undefined;
}
export const SUBWAY_IDS: RtIds = { route: (id) => `nyc:${id}`, stop: (id) => `nyc:${id}`, trip: (id) => `nyc:${id}` };
/** The ferries' ids: lines "nyc:NF-ER" (never "CR-", which marks a railroad), landings "nyc:NF87". */
export const ferryIds = (key: 'NF' | 'SF'): RtIds => ({ route: (id) => `nyc:${key}-${id}`, stop: (id) => `nyc:${key}${id}`, trip: (id) => `nyc:${key}${id}` });
/** NYC Ferry's realtime feeds: positions and trip updates, no key. The Staten Island Ferry publishes none. */
export const NYC_FERRY_FEEDS = [
	'http://nycferry.connexionz.net/rtt/public/utility/gtfsrealtime.aspx/vehicleposition',
	'http://nycferry.connexionz.net/rtt/public/utility/gtfsrealtime.aspx/tripupdate'
];

/** A ferry timetable from scripts/cities/timetable.ts. */
export interface Timetable {
	key: string;
	services: Record<string, { days: string; start: string; end: string; add: string[]; drop: string[] }>;
	trips: { id: string; route: string; service: string; stops: [string, number][] }[];
}

/** Does a timetable's service run on this service day ("2026-12-17")? */
export function serviceRuns(svc: Timetable['services'][string] | undefined, day: string): boolean {
	if (!svc) return false;
	const d = day.replaceAll('-', '');
	if (svc.drop.includes(d)) return false;
	if (svc.add.includes(d)) return true;
	if (d < svc.start || d > svc.end) return false;
	const weekday = (new Date(`${day}T12:00:00Z`).getUTCDay() + 6) % 7; // Monday first
	return svc.days[weekday] === '1';
}

const hms = (s: number) => `${String(Math.floor(s / 3600)).padStart(2, '0')}:${String(Math.floor((s % 3600) / 60)).padStart(2, '0')}:00`;

/** Midnight in New York at the start of a service day, as epoch seconds. */
export function nyMidnight(day: string): number {
	const noonUtc = Date.parse(`${day}T12:00:00Z`);
	const hour = Number(new Intl.DateTimeFormat('en-US', { timeZone: 'America/New_York', hour: '2-digit', hourCycle: 'h23' }).format(new Date(noonUtc)));
	return Math.round(Date.parse(`${day}T00:00:00Z`) / 1000) + (12 - hour) * 3600;
}

/**
 * The timetable's trips running around `now`, as trip updates the realtime readers take: boats are then
 * placed from their times like any train whose position is missing. Today's trips and last night's late ones.
 */
export function timetableEntities(tt: Timetable, nowMs: number): RtEntity[] {
	const nowS = nowMs / 1000;
	const out: RtEntity[] = [];
	for (const back of [0, 1]) {
		const day = new Date(nowMs - back * 86_400_000 - 3 * 3600_000).toLocaleDateString('en-CA', { timeZone: 'America/New_York' });
		const base = nyMidnight(day);
		for (const t of tt.trips) {
			const first = base + t.stops[0][1],
				last = base + t.stops[t.stops.length - 1][1];
			if (first - nowS > 15 * 60 || last < nowS - 60) continue;
			if (!serviceRuns(tt.services[t.service], day)) continue;
			out.push({
				id: `tt:${day}:${t.id}`,
				trip: { trip: { tripId: `${t.id}@${day}`, routeId: t.route, startTime: hms(t.stops[0][1]) }, stops: t.stops.map(([stopId, s]) => ({ stopId, arrival: base + s, departure: base + s })) }
			});
		}
	}
	return out;
}

export const railIds = (key: 'LI' | 'MN'): RtIds => ({ route: (id) => `nyc:CR-${key}${id}`, stop: (id) => `nyc:${key}${id}`, trip: (id) => `nyc:${key}${id}` });
/** The Long Island Rail Road and Metro-North: same endpoint, same format, no key. */
export const NYC_RAIL_FEEDS: { key: 'LI' | 'MN'; url: string }[] = [
	{ key: 'LI', url: 'https://api-endpoint.mta.info/Dataservice/mtagtfsfeeds/lirr%2Fgtfs-lirr' },
	{ key: 'MN', url: 'https://api-endpoint.mta.info/Dataservice/mtagtfsfeeds/mnr%2Fgtfs-mnr' }
];

/** A feed stop id as a network station: its parent station, or itself. */
function stationOf(net: Network, ids: RtIds, raw: string | undefined): string | null {
	if (!raw) return null;
	const id = ids.stop(raw);
	return net.childToParent[id] ?? (net.stations[id] ? id : null);
}

/**
 * Which way a train runs, from two of its stops in order, read against the line's patterns: for feeds (the
 * railroads') that don't say. Null when no pattern holds both.
 */
export function directionFromStops(net: Network, routeId: string, a: string, b: string): number | null {
	for (const p of net.patterns) {
		if (p.routeId !== routeId) continue;
		const i = p.stops.indexOf(a),
			j = p.stops.indexOf(b);
		if (i < 0 || j < 0 || i === j) continue;
		return i < j ? p.direction : 1 - p.direction;
	}
	return null;
}

/**
 * Which line a train runs on. The subway feeds say; the railroads' often leave the route out (the Long Island
 * Rail Road's positions and Metro-North's both do), so then it is read from the trip's update, and failing that
 * from its stops: the line with a pattern calling at the most of them, in order. Null when nothing fits.
 */
export function routeFor(net: Network, ids: RtIds, trip: RtTrip, tu: { trip?: RtTrip; stops: RtStopTime[] } | undefined, routeIds: Set<string>, train?: string): string | null {
	for (const raw of [trip.routeId, tu?.trip?.routeId, train ? ids.routeOfTrain?.(train) : undefined]) {
		if (raw && routeIds.has(ids.route(raw))) return ids.route(raw);
	}
	if (!tu?.stops.length) return null;
	const stations: string[] = [];
	for (const s of tu.stops) {
		const st = stationOf(net, ids, s.stopId);
		if (st && stations.at(-1) !== st) stations.push(st);
	}
	if (!stations.length) return null;
	let best: string | null = null,
		bestN = 0;
	for (const p of net.patterns) {
		if (!routeIds.has(p.routeId) || !p.routeId.startsWith(ids.route(''))) continue;
		let n = 0,
			at = -1;
		for (const st of stations) {
			const i = p.stops.indexOf(st, at + 1);
			if (i > at) {
				n++;
				at = i;
			}
		}
		if (n > bestN) {
			bestN = n;
			best = p.routeId;
		}
	}
	return bestN >= Math.min(2, stations.length) ? best : null;
}

/** The station on a line nearest a point (within 3 km), for trains that report only where they are. */
function nearestOnRoute(net: Network, routeId: string, at: { lat: number; lon: number }): string | null {
	let best: string | null = null,
		bestD = 3;
	const kx = Math.cos((at.lat * Math.PI) / 180) * 111,
		ky = 111;
	for (const s of Object.values(net.stations)) {
		if (!s.routes.includes(routeId)) continue;
		const d = Math.hypot((s.lon - at.lon) * kx, (s.lat - at.lat) * ky);
		if (d < bestD) {
			bestD = d;
			best = s.id;
		}
	}
	return best;
}

const STATUS = ['INCOMING_AT', 'STOPPED_AT', 'IN_TRANSIT_TO'] as const;
const P = (id: string) => `nyc:${id}`;

/** Which way a New York train runs, as the network's direction ids: 0 toward the north end, 1 south. */
function directionOf(t: RtTrip): number {
	// The MTA's own marks first: its direction extension, then the N or S in the trip id. Some lines' feeds
	// (the L) send direction_id 0 for every train, so that comes last.
	if (t.nyctDirection === 1) return 0;
	if (t.nyctDirection === 3) return 1;
	const m = /\.\.?([NS])/.exec(t.tripId);
	if (m) return m[1] === 'S' ? 1 : 0;
	if (t.direction === 0 || t.direction === 1) return t.direction;
	return 0;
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
/** A railroad train's direction: the feed's own if it gives one, else read from its next two stops. */
function railDirection(net: Network, routeId: string, trip: RtTrip, tu: { stops: RtStopTime[] } | undefined, ids: RtIds): number | null {
	if (trip.direction === 0 || trip.direction === 1) return trip.direction;
	const st = (tu?.stops ?? []).map((x) => stationOf(net, ids, x.stopId)).filter((x): x is string => !!x);
	for (let i = 0; i + 1 < st.length; i++) {
		const d = directionFromStops(net, routeId, st[i], st[i + 1]);
		if (d !== null) return d;
	}
	return null;
}

/** Why trains were left out, for the server's status page: a count per reason and a few raw examples. */
export interface VehicleDiag {
	skips: Record<string, number>;
	sample: string[];
}

export function nycVehicles(feeds: { entities: RtEntity[] }[], net: Network, prev: Record<string, Vehicle>, nowMs: number, ids: RtIds = SUBWAY_IDS, diag?: VehicleDiag): Record<string, Vehicle> {
	const skip = (why: string, e: RtEntity) => {
		if (!diag) return;
		diag.skips[why] = (diag.skips[why] ?? 0) + 1;
		if (diag.sample.length < 4) {
			const vp = e.vehicle;
			diag.sample.push(
				`${why}: route ${vp?.trip?.routeId ?? '-'} stop ${vp?.stopId ?? '-'} trip ${vp?.trip?.tripId ?? '-'} train ${vp?.train?.id ?? '-'}/${vp?.train?.label ?? '-'} at ${vp?.position ? `${vp.position.lat.toFixed(3)},${vp.position.lon.toFixed(3)}` : '-'} ts ${vp?.timestamp ?? '-'} update ${vp?.trip ? (updateFor(vp, vp.trip.tripId) ? 'found' : 'none') : '-'}`
			);
			if (diag.sample.length === 1) {
				const u = [...updates.values()][0];
				if (u) diag.sample.push(`an update: trip ${u.trip.tripId} route ${u.trip.routeId || '-'} train ${u.train?.id ?? '-'}/${u.train?.label ?? '-'} stops ${u.stops.length} first ${u.stops[0]?.stopId ?? '-'}`);
			}
		}
	};
	const routeIds = new Set(net.routes.map((r) => r.id));
	const updates = new Map<string, NonNullable<RtEntity['trip']>>();
	// The same train by its name too: Metro-North's positions give a train number where its updates give a trip id.
	const byTrain = new Map<string, NonNullable<RtEntity['trip']>>();
	for (const f of feeds)
		for (const e of f.entities)
			if (e.trip) {
				updates.set(e.trip.trip.tripId, e.trip);
				for (const k of [e.trip.train?.id, e.trip.train?.label, e.trip.trip.trainId]) if (k) byTrain.set(k, e.trip);
			}
	/** Updates already matched to a reported position. */
	const placed = new Set<NonNullable<RtEntity['trip']>>();
	const updateFor = (vp: NonNullable<RtEntity['vehicle']>, tripId: string) =>
		updates.get(tripId) ?? byTrain.get(vp.train?.label ?? '') ?? byTrain.get(vp.train?.id ?? '') ?? byTrain.get(tripId);
	const next: Record<string, Vehicle> = {};
	for (const f of feeds) {
		for (const e of f.entities) {
			const vp = e.vehicle;
			const trip = vp?.trip;
			if (!vp) continue;
			if (!trip?.tripId) {
				skip('no trip', e);
				continue;
			}
			const tu = updateFor(vp, trip.tripId);
			// Metro-North names its trains by number: the timetable says which line that number runs on.
			const train = vp.train?.label ?? vp.train?.id ?? trip.tripId;
			const routeId = routeFor(net, ids, trip, tu, routeIds, train);
			if (!routeId) {
				skip('route', e);
				continue;
			}
			const ts = (vp.timestamp ?? 0) * 1000;
			// A train silent for a quarter of an hour has finished its run or lost its signal.
			if (ts && nowMs - ts > 15 * 60_000) {
				skip('stale', e);
				continue;
			}
			// The MTA lists trains waiting to start with a position stamped at their departure time: not running yet.
			if (ts && ts - nowMs > 60_000) {
				skip('future', e);
				continue;
			}
			const rawStop = vp.stopId ?? tu?.stops[0]?.stopId;
			// No stop named and no update to read one from: the line's station nearest the train's reported position.
			const stop = stationOf(net, ids, rawStop) ?? (vp.position ? nearestOnRoute(net, routeId, vp.position) : null);
			if (!stop) {
				skip('stop', e);
				continue;
			}
			const id = ids.trip(trip.tripId);
			const p = prev[id];
			const prevStop = p ? (p.stop !== stop ? p.stop : p.prevStop) : null;
			const status = STATUS[vp.status ?? 2] ?? 'IN_TRANSIT_TO';
			const here = net.stations[stop];
			const from = prevStop ? net.stations[prevStop] : undefined;
			const between = status !== 'STOPPED_AT' && from;
			const lastStop = tu?.stops[tu.stops.length - 1]?.stopId;
			const last = stationOf(net, ids, lastStop) ?? undefined;
			const direction =
				ids === SUBWAY_IDS
					? directionOf(trip)
					: (railDirection(net, routeId, trip, tu, ids) ?? (prevStop ? directionFromStops(net, routeId, prevStop, stop) : null) ?? p?.direction ?? 0);
			next[id] = {
				id,
				label: startWords(trip),
				routeId,
				direction,
				lat: vp.position && !vp.stopId ? vp.position.lat : between ? (here.lat + from.lat) / 2 : here.lat,
				lon: vp.position && !vp.stopId ? vp.position.lon : between ? (here.lon + from.lon) / 2 : here.lon,
				bearing: 0,
				status,
				stop,
				prevStop,
				...(leftAtOf(p, stop, ts || nowMs) !== undefined ? { leftAt: leftAtOf(p, stop, ts || nowMs) } : {}),
				headsign: (last && net.stations[last]?.name) || p?.headsign || net.routes.find((r) => r.id === routeId)?.directionDestinations[direction] || '',
				tripId: trip.tripId,
				updatedAt: ts || nowMs,
				carriages: [],
				occupancy: null
			};
			if (tu) placed.add(tu);
		}
	}
	// The railroads' updates carry every train's remaining stops and times, positions or not (Metro-North's
	// positions name no line, stop or place): a train with no usable position is placed from its timetable,
	// heading for its next stop.
	if (ids !== SUBWAY_IDS) {
		const nowS = nowMs / 1000;
		for (const tu of updates.values()) {
			if (placed.has(tu)) continue;
			const id = ids.trip(tu.trip.tripId);
			if (next[id]) continue;
			const routeId = routeFor(net, ids, tu.trip, tu, routeIds);
			if (!routeId) continue;
			const at = (x: RtStopTime) => x.departure ?? x.arrival;
			const k = tu.stops.findIndex((x) => (at(x) ?? 0) >= nowS - 30);
			if (k < 0) continue; // every stop is behind it: the run is over
			const first = at(tu.stops[0]);
			if (k === 0 && first !== undefined && first - nowS > 10 * 60) continue; // not running yet
			const stop = stationOf(net, ids, tu.stops[k].stopId);
			if (!stop) continue;
			const p = prev[id];
			const before = k > 0 ? stationOf(net, ids, tu.stops[k - 1].stopId) : null;
			const prevStop = before ?? (p ? (p.stop !== stop ? p.stop : p.prevStop) : null);
			const arr = tu.stops[k].arrival ?? at(tu.stops[k]) ?? 0;
			const dwell = arr <= nowS + 30;
			const status = dwell ? 'STOPPED_AT' : 'IN_TRANSIT_TO';
			const here = net.stations[stop];
			const from = prevStop ? net.stations[prevStop] : undefined;
			const between = !dwell && from;
			const last = stationOf(net, ids, tu.stops[tu.stops.length - 1]?.stopId) ?? undefined;
			const direction = railDirection(net, routeId, tu.trip, tu, ids) ?? (prevStop ? directionFromStops(net, routeId, prevStop, stop) : null) ?? p?.direction ?? 0;
			next[id] = {
				id,
				label: startWords(tu.trip),
				routeId,
				direction,
				lat: between ? (here.lat + from.lat) / 2 : here.lat,
				lon: between ? (here.lon + from.lon) / 2 : here.lon,
				bearing: 0,
				status,
				stop,
				prevStop,
				// A railroad train placed from its trip update: it left the station before by that stop's departure.
				...((k > 0 && tu.stops[k - 1].departure ? tu.stops[k - 1].departure! * 1000 : leftAtOf(p, stop, nowMs)) !== undefined
					? { leftAt: k > 0 && tu.stops[k - 1].departure ? tu.stops[k - 1].departure! * 1000 : leftAtOf(p, stop, nowMs) }
					: {}),
				headsign: (last && net.stations[last]?.name) || p?.headsign || net.routes.find((r) => r.id === routeId)?.directionDestinations[direction] || '',
				tripId: tu.trip.tripId,
				updatedAt: (tu.timestamp ?? 0) * 1000 || nowMs,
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
	perStation = 40,
	ids: RtIds = SUBWAY_IDS
): Record<string, Departure[]> {
	const routeIds = new Set(net.routes.map((r) => r.id));
	const by: Record<string, Departure[]> = {};
	for (const f of feeds) {
		for (const e of f.entities) {
			const tu = e.trip;
			if (!tu || !tu.stops.length) continue;
			const routeId = routeFor(net, ids, tu.trip, tu, routeIds);
			if (!routeId) continue;
			const lastRaw = tu.stops[tu.stops.length - 1].stopId;
			const last = stationOf(net, ids, lastRaw) ?? ids.stop(lastRaw);
			const headsign = net.stations[last]?.name ?? '';
			const direction = ids === SUBWAY_IDS ? directionOf(tu.trip) : (railDirection(net, routeId, tu.trip, tu, ids) ?? 0);
			const seen = new Set<string>();
			for (let i = 0; i < tu.stops.length - 1; i++) {
				const st = tu.stops[i];
				const t = (st.departure ?? st.arrival ?? 0) * 1000;
				if (!t || t < nowMs - 60_000 || t > nowMs + ahead) continue;
				const station = stationOf(net, ids, st.stopId);
				if (!station || station === last || seen.has(station)) continue;
				seen.add(station);
				(by[station] ??= []).push({ trip: ids.trip(tu.trip.tripId), routeId, direction, headsign, at: t });
			}
		}
	}
	for (const k of Object.keys(by)) by[k] = by[k].sort((a, b) => a.at - b.at).slice(0, perStation);
	return by;
}
