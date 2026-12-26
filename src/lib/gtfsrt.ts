// GTFS-realtime, the binary feed New York (and most agencies) publish: a small protobuf reader for the
// fields the game uses, and New York's trains and alerts turned into the same Vehicle and Alert shapes
// the MBTA's feed becomes (feed.ts). Pure: the Dispatcher fetches, this decodes, the tests feed it bytes.
import { arrivalsOf, leftAtOf, missesOf, type Alert, type Vehicle } from './feed.ts';
import { haversineKm } from './geo.ts';
import { nycBusId, type Network } from './netbuild.ts';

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
	/** The train runs through without calling (schedule_relationship SKIPPED). */
	skipped?: true;
}
export interface RtEntity {
	id: string;
	trip?: { trip: RtTrip; stops: RtStopTime[]; timestamp?: number; train?: RtTrain };
	vehicle?: { trip?: RtTrip; stopId?: string; status?: number; timestamp?: number; seq?: number; train?: RtTrain; position?: { lat: number; lon: number } };
	alert?: {
		routes: string[];
		stops: string[];
		effect?: number;
		cause?: number;
		header: string;
		description: string;
		/** The first active period (epoch seconds); `periods` has them all. */
		start?: number;
		end?: number;
		periods?: { start?: number; end?: number }[];
		/** Each informed entity: its route, stop, direction and trip, as given. */
		informed?: { route?: string; stop?: string; direction?: number; trip?: string }[];
		/** New York's Mercury extension: the MTA's own name for the alert ("Delays", "Planned - Part Suspended"...). */
		type?: string;
	};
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
					return { stopId: str(one(st, 4)), arrival: timeOf(msg(one(st, 2))), departure: timeOf(msg(one(st, 3))), ...(num(one(st, 5)) === 1 ? { skipped: true as const } : {}) };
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
			const periods = all(a, 1).map((x) => ({ start: num(one(msg(x), 1)), end: num(one(msg(x), 2)) }));
			const mercury = one(a, 1001);
			ent.alert = {
				routes: [...new Set(informed.map((x) => str(one(x, 2))).filter(Boolean))],
				stops: [...new Set(informed.map((x) => str(one(x, 5))).filter(Boolean))],
				cause: num(one(a, 6)),
				effect: num(one(a, 7)),
				header: translated(msg(one(a, 10))),
				description: translated(msg(one(a, 11))),
				start: num(one(period, 1)),
				end: num(one(period, 2)),
				periods,
				informed: informed.map((x) => ({ route: str(one(x, 2)) || undefined, stop: str(one(x, 5)) || undefined, direction: num(one(x, 6)), ...(one(x, 4) ? { trip: str(one(msg(one(x, 4)), 1)) || undefined } : {}) })),
				...(mercury ? { type: str(one(msg(mercury), 3)) || undefined } : {})
			};
		}
		entities.push(ent);
	}
	return { timestamp: num(one(header, 3)), entities };
}

// ---------- New York ----------

/** The subway's realtime feeds, by the lines in each. */
export const NYC_FEEDS = ['gtfs-ace', 'gtfs-bdfm', 'gtfs-g', 'gtfs-jz', 'gtfs-nqrw', 'gtfs-l', 'gtfs', 'gtfs-si'];
/** The feed each of the subway's lines comes in. */
const LINE_FEED: Record<string, string> = Object.fromEntries(
	Object.entries({
		'gtfs-ace': 'A C E H',
		'gtfs-bdfm': 'B D F FX M FS',
		'gtfs-g': 'G',
		'gtfs-jz': 'J Z',
		'gtfs-nqrw': 'N Q R W',
		'gtfs-l': 'L',
		gtfs: '1 2 3 4 5 6 6X 7 7X GS',
		'gtfs-si': 'SI'
	}).flatMap(([feed, lines]) => lines.split(' ').map((l) => [`nyc:${l}`, feed]))
);
/** The feed a New York line's trains come in: a subway feed, 'LI', 'MN' or 'buses'. Null for the boats, whose timetable stands in. */
export function feedOfLine(routeId: string): string | null {
	const rail = /^nyc:CR-(LI|MN)/.exec(routeId);
	return rail ? rail[1] : routeId.startsWith('nyc:B-') ? 'buses' : (LINE_FEED[routeId] ?? null);
}

/** The trains' feeds are made afresh every few seconds, the buses' every half minute. One this old has stopped, however well it answers. */
export const FROZEN_MS = 90_000;
/** A feed of trains that is still being made, by its own time; an error for one that has frozen. (Alerts' feeds change only when an alert does.) */
export function stillMoving<T extends { timestamp?: number }>(feed: T, nowMs: number, name: string): T {
	const old = feed.timestamp ? nowMs - feed.timestamp * 1000 : 0;
	if (old > FROZEN_MS) throw new Error(`${name} feed frozen ${Math.round(old / 60_000)} min ago`);
	return feed;
}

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
/**
 * Where each bus stop is on the network, by the MTA's route and stop ids (scripts/cities/nyc-buses.ts): `at` a
 * station, with the kerb's own place, or along the way (`via`) to the next one.
 */
export type BusStops = Record<string, { at: Record<string, [station: string, lat: number, lon: number]>; via: Record<string, string> }>;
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
/** A trip update's next arrivals and skipped stations, as a vehicle carries them (feed.ts `arrivalsOf`). */
function arrivalsFrom(net: Network, ids: RtIds, tu: { stops: RtStopTime[] } | undefined, nowMs: number): Pick<Vehicle, 'arrivals' | 'skips'> {
	if (!tu) return {};
	return arrivalsOf(
		tu.stops.map((x) => {
			const t = x.arrival ?? x.departure;
			return { station: stationOf(net, ids, x.stopId), ...(t ? { at: t * 1000 } : {}), ...(x.departure ? { until: x.departure * 1000 } : {}), ...(x.skipped ? { skipped: true } : {}) };
		}),
		nowMs
	);
}

/** Places the subway's updates time a train at that aren't stations: its river tunnels, and junctions. */
const TIMING_POINTS = /^(R60|R65|X22|H19)[NS]$/;
/**
 * The stations ahead that a train's own stops leave out (feed.ts `missesOf`). The MTA lists every stop left on a trip,
 * to its end; the railroads' lists can begin before where the train is now.
 */
function missesFrom(net: Network, ids: RtIds, tu: { stops: RtStopTime[] } | undefined, v: Vehicle): Pick<Vehicle, 'misses'> {
	if (!tu?.stops.length) return {};
	const stops = tu.stops.filter((x) => !TIMING_POINTS.test(x.stopId ?? '')).map((x) => stationOf(net, ids, x.stopId));
	const here = v.stop ? stops.indexOf(v.stop) : -1;
	const misses = missesOf(net, v, here > 0 ? stops.slice(here) : stops, true);
	return misses ? { misses } : {};
}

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

/** "5:26 pm", from minutes past midnight: any day's. */
function clockOf(minutes: number): string {
	const m = ((Math.floor(minutes) % 1440) + 1440) % 1440;
	const h = Math.floor(m / 60);
	return `${h % 12 || 12}:${String(m % 60).padStart(2, '0')} ${h < 12 ? 'am' : 'pm'}`;
}
/**
 * What riders call a New York train: when it set out ("11:54 am"), or on the Long Island Rail Road its train number.
 * The numbered lines and the L give no start time, but every subway trip's id begins with it, in hundredths of a
 * minute past midnight ("104600_6..S01R" left at 5:26 pm). An LIRR trip's id has the number, after the working
 * timetable's name or before the date ("GO203_26_6170", "6262X_2026-12-26"). Never the MTA's own mark for a train
 * ("04 1548+ WDL/UTI").
 */
export function trainName(t: Pick<RtTrip, 'tripId' | 'startTime'>): string {
	const start = /^(\d+):(\d\d)/.exec(t.startTime ?? '');
	if (start) return clockOf(Number(start[1]) * 60 + Number(start[2]));
	const origin = /^(-?\d{5,6})_/.exec(t.tripId);
	if (origin) return clockOf(Number(origin[1]) / 100);
	return /^(?:GO\w*?_\d+_)?(\d{1,4})(?!\d)/.exec(t.tripId)?.[1] ?? t.tripId.slice(0, 6);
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
	/**
	 * Where a train was seen, for a train whose update came in the same entity. Metro-North sends both together, and
	 * names the position's trip by train number where the update gives a trip id: read apart, one train became two.
	 */
	const seen = new Map<NonNullable<RtEntity['trip']>, NonNullable<RtEntity['vehicle']>>();
	const next: Record<string, Vehicle> = {};
	for (const f of feeds) {
		for (const e of f.entities) {
			const vp = e.vehicle;
			const trip = vp?.trip;
			if (!vp) continue;
			if (e.trip && ids !== SUBWAY_IDS) {
				if (!vp.timestamp || Math.abs(nowMs - vp.timestamp * 1000) <= 15 * 60_000) seen.set(e.trip, vp);
				continue;
			}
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
				label: trainName(trip),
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
				occupancy: null,
				...arrivalsFrom(net, ids, tu, nowMs)
			};
			Object.assign(next[id], missesFrom(net, ids, tu, next[id]));
			if (tu) placed.add(tu);
		}
	}
	// The railroads' updates carry every train's stops and times, positions or not: a train with no position of its
	// own above is placed from its update, at the stop it was seen at or heading for, else the next by its times.
	if (ids !== SUBWAY_IDS) {
		const nowS = nowMs / 1000;
		for (const tu of updates.values()) {
			if (placed.has(tu)) continue;
			const id = ids.trip(tu.trip.tripId);
			if (next[id]) continue;
			const routeId = routeFor(net, ids, tu.trip, tu, routeIds);
			if (!routeId) continue;
			const at = (x: RtStopTime) => x.departure ?? x.arrival;
			const byTimes = tu.stops.findIndex((x) => (at(x) ?? 0) >= nowS - 30);
			if (byTimes < 0) continue; // every stop is behind it: the run is over
			const first = at(tu.stops[0]);
			if (byTimes === 0 && first !== undefined && first - nowS > 10 * 60) continue; // not running yet
			const vp = seen.get(tu);
			const seenAt = vp?.stopId ? tu.stops.findIndex((x) => x.stopId === vp.stopId) : -1;
			// Still listed at its first stop after it left: the times know better.
			const atStop = seenAt > 0 || (seenAt === 0 && byTimes === 0);
			const k = atStop ? seenAt : byTimes;
			const stop = stationOf(net, ids, tu.stops[k].stopId);
			if (!stop) continue;
			const p = prev[id];
			const before = k > 0 ? stationOf(net, ids, tu.stops[k - 1].stopId) : null;
			const prevStop = before ?? (p ? (p.stop !== stop ? p.stop : p.prevStop) : null);
			const arr = tu.stops[k].arrival ?? at(tu.stops[k]) ?? 0;
			const dwell = atStop && vp?.status !== undefined ? vp.status === 1 : arr <= nowS + 30;
			const status = dwell ? 'STOPPED_AT' : 'IN_TRANSIT_TO';
			const here = net.stations[stop];
			const from = prevStop ? net.stations[prevStop] : undefined;
			const between = !dwell && from;
			const last = stationOf(net, ids, tu.stops[tu.stops.length - 1]?.stopId) ?? undefined;
			const direction = railDirection(net, routeId, tu.trip, tu, ids) ?? (prevStop ? directionFromStops(net, routeId, prevStop, stop) : null) ?? p?.direction ?? 0;
			next[id] = {
				id,
				label: trainName(tu.trip),
				routeId,
				direction,
				lat: vp?.position ? vp.position.lat : between ? (here.lat + from.lat) / 2 : here.lat,
				lon: vp?.position ? vp.position.lon : between ? (here.lon + from.lon) / 2 : here.lon,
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
				updatedAt: Math.max(vp?.timestamp ?? 0, tu.timestamp ?? 0) * 1000 || nowMs,
				carriages: [],
				occupancy: null,
				...arrivalsFrom(net, ids, tu, nowMs)
			};
			Object.assign(next[id], missesFrom(net, ids, tu, next[id]));
		}
	}
	return next;
}

// ---------- New York's buses ----------

/** Every bus on the road, with its route, direction, next stop and place. The MTA asks for a free key (`?key=`). */
export const NYC_BUS_FEED = 'https://gtfsrt.prod.obanyc.com/vehiclePositions';
/** A bus this close to the kerb it is heading for is standing at it. */
const AT_KERB_KM = 0.045;

/**
 * Minutes until a bus's trip begins, by the start in its number ("...-137600_BX19_340" leaves at 1,376.00 minutes
 * past midnight); 0 once it has begun, or when the number doesn't say. The feed names a bus's next trip while it
 * finishes the last one or lays over.
 */
export function busWaits(tripId: string | undefined, nowMs: number): number {
	const m = /-(\d{6})_/.exec(tripId ?? '');
	if (!m) return 0;
	const [h, min] = new Intl.DateTimeFormat('en-US', { timeZone: 'America/New_York', hour: 'numeric', minute: 'numeric', hourCycle: 'h23' }).format(new Date(nowMs)).split(':').map(Number);
	// Round the clock: trips after midnight count on past 1,440. Beyond an hour and a half it isn't a wait.
	const wait = ((((Number(m[1]) / 100 - h * 60 - min + 720) % 1440) + 1440) % 1440) - 720;
	return wait > 0 && wait <= 90 ? wait : 0;
}

/**
 * The game's buses from the MTA's bus positions. The feed names each bus's next stop: one at a station the network
 * keeps, or a kerb on the way to it (`stops`, see BusStops). A bus is known by its number, so one that turns round
 * at its terminal is the same bus on another trip, as Boston's are.
 */
export function nycBuses(feed: { entities: RtEntity[] }, net: Network, stops: BusStops, prev: Record<string, Vehicle>, nowMs: number): Record<string, Vehicle> {
	const routes = new Map(net.routes.filter((r) => r.mode === 'bus').map((r) => [r.id, r]));
	const next: Record<string, Vehicle> = {};
	for (const e of feed.entities) {
		const vp = e.vehicle;
		const raw = vp?.trip?.routeId;
		const known = raw ? stops[raw] : undefined;
		if (!vp?.position || !vp.stopId || !raw || !known) continue;
		const route = routes.get(nycBusId(raw));
		if (!route) continue;
		const ts = (vp.timestamp ?? 0) * 1000;
		if (ts && (nowMs - ts > 5 * 60_000 || ts - nowMs > 60_000)) continue;
		const { lat, lon } = vp.position;
		const heading = vp.trip!.direction;
		// Its trip hasn't begun: it takes nothing on along the way, and is bound for the start of its route.
		const starts = busWaits(vp.trip!.tripId, nowMs) > 1 ? net.patterns.filter((x) => x.routeId === route.id && x.direction === heading).map((x) => net.stations[x.stops[0]]) : [];
		const start = starts.length ? starts.reduce((a, b) => (haversineKm(lat, lon, b.lat, b.lon) < haversineKm(lat, lon, a.lat, a.lon) ? b : a)) : null;
		const kerb = start ? undefined : known.at[vp.stopId];
		const stop = start?.id ?? kerb?.[0] ?? known.via[vp.stopId];
		if (!stop || !net.stations[stop]) continue;
		const number = (vp.train?.id ?? e.id).replace(/^.*[_ ]/, '');
		const id = `nyc:B${number}`;
		const p = prev[id];
		const direction = vp.trip!.direction ?? p?.direction ?? 0;
		const seen = ts || nowMs;
		const left = leftAtOf(p, stop, seen);
		next[id] = {
			id,
			label: number,
			routeId: route.id,
			direction,
			lat: +lat.toFixed(5),
			lon: +lon.toFixed(5),
			bearing: 0,
			status: kerb && haversineKm(lat, lon, kerb[1], kerb[2]) <= AT_KERB_KM ? 'STOPPED_AT' : 'IN_TRANSIT_TO',
			stop,
			prevStop: p ? (p.stop !== stop ? p.stop : p.prevStop) : null,
			...(left !== undefined ? { leftAt: left } : {}),
			headsign: route.directionDestinations[direction] ?? '',
			tripId: vp.trip!.tripId || null,
			updatedAt: seen,
			carriages: [],
			occupancy: null
		};
	}
	return next;
}

const EFFECTS = ['', 'NO_SERVICE', 'REDUCED_SERVICE', 'SIGNIFICANT_DELAYS', 'DETOUR', 'ADDITIONAL_SERVICE', 'MODIFIED_SERVICE', 'OTHER_EFFECT', 'UNKNOWN_EFFECT', 'STOP_MOVED', 'NO_EFFECT', 'ACCESSIBILITY_ISSUE'];
const CAUSES = ['', 'UNKNOWN_CAUSE', 'OTHER_CAUSE', 'TECHNICAL_PROBLEM', 'STRIKE', 'DEMONSTRATION', 'ACCIDENT', 'HOLIDAY', 'WEATHER', 'MAINTENANCE', 'CONSTRUCTION', 'POLICE_ACTIVITY', 'MEDICAL_EMERGENCY'];
/** How far ahead an alert that hasn't started yet is shown as upcoming (as Boston's, feed.ts UPCOMING_HOURS). */
const NYC_UPCOMING_HOURS = 6;

/** What an MTA alert says is happening, before it is put in the MBTA's terms. */
export type NycAlertKind = 'suspension' | 'buses' | 'cancelled' | 'delay' | 'skipped' | 'reroute' | 'slower' | 'closed' | 'elevator' | 'notice';

/** "between X and Y" (or "from X to Y"): a part of a line named in a header, as two station names. */
function stretchOf(header: string): [string, string] | null {
	const m = /\b(?:between|from)\s+(.+?)\s+(?:and|to)\s+(.+?)(?:\s+-\s+|\s+in both directions|\s+while\b|\s+due\b|\s+because\b|\s+after\b|\s+following\b|\s+until\b|\s+for\b|\s+then\b|,\s*(?:then|take|and)\b|[.;]|$)/i.exec(header);
	return m ? [m[1], m[2]] : null;
}
/** The station names in "skips A, B, C and D" or "no [C] at A, B and C". */
function namesAfter(header: string, word: RegExp): string[] {
	const m = word.exec(header);
	if (!m) return [];
	const rest = header.slice(m.index + m[0].length).split(/[.;\n]|\s+-\s+/)[0];
	return rest
		.split(/,\s*(?:and\s+)?|\s+and\s+/)
		.map((x) => x.trim())
		.filter(Boolean);
}
const norm = (x: string) =>
	x
		.toLowerCase()
		.replace(/,\s*(manhattan|brooklyn|queens|the bronx|bronx|staten island)$/, '')
		.replace(/&/g, 'and')
		.replace(/[^a-z0-9]/g, '');
/** The station in `among` a name in a header means: the same name, else the one it starts (headers shorten long names). */
function stationNamed(name: string, among: string[], net: Network): string | undefined {
	const n = norm(name);
	if (!n) return undefined;
	const named = among.map((id) => ({ id, n: norm(net.stations[id]?.name ?? '') }));
	return (named.find((x) => x.n === n) ?? named.find((x) => x.n.startsWith(n) || (x.n && n.startsWith(x.n))))?.id;
}

/**
 * What an MTA alert is about. The MTA's own alert type (its Mercury extension, on every subway alert) decides
 * where it is given; then the GTFS-realtime effect where it is specific; then the header's words. Planned work
 * ("Planned - Part Suspended") is classed as the change it makes, and its active periods say when it applies.
 */
export function nycAlertKind(type: string | undefined, effect: string, header: string): { kind: NycAlertKind; severity: number } {
	if (/elevator/i.test(header) || effect === 'ACCESSIBILITY_ISSUE') return { kind: 'elevator', severity: 3 };
	// "No [W] between 57 St-7 Av and Astoria-Ditmars Blvd - take the [N] instead": a suspension, whatever its type.
	const none = /(^|[,.]\s*|\bin\b[^,]*,\s*)no\b[^.[]*\[[A-Z0-9]+\][^.]*?\b(between|at)\b/i.test(header) || /\b(not running|not operating|suspended)\b/i.test(header);
	const t = (type ?? '').toLowerCase().replace(/^planned\s*-\s*/, '');
	if (t) {
		if (/severe delays/.test(t)) return { kind: 'delay', severity: 7 };
		if (/^delays$/.test(t)) return { kind: 'delay', severity: 5 };
		if (/delays|slow speeds/.test(t)) return { kind: 'delay', severity: 3 };
		if (/suspend|no scheduled service|no service/.test(t)) return { kind: 'suspension', severity: 7 };
		if (/substitute bus/.test(t)) return { kind: 'buses', severity: 7 };
		if (/cancel/.test(t)) return { kind: 'cancelled', severity: 4 };
		if (/stops skipped|skip|local to express/.test(t)) return { kind: 'skipped', severity: 5 };
		if (/express to local/.test(t)) return { kind: 'slower', severity: 3 };
		if (/reroute|rerouted|detour/.test(t)) return none ? { kind: 'suspension', severity: 7 } : { kind: 'reroute', severity: 4 };
		if (/station clos/.test(t)) return { kind: 'closed', severity: 6 };
		if (/reduced service/.test(t)) return { kind: 'notice', severity: 3 };
		if (/multiple changes/.test(t)) return none ? { kind: 'suspension', severity: 7 } : { kind: 'reroute', severity: 4 };
		if (/information outage/.test(t)) return { kind: 'notice', severity: 2 };
		return { kind: 'notice', severity: 1 };
	}
	if (effect === 'NO_SERVICE') return { kind: 'suspension', severity: 7 };
	if (effect === 'SIGNIFICANT_DELAYS') return { kind: 'delay', severity: 5 };
	if (effect === 'DETOUR') return { kind: 'reroute', severity: 4 };
	if (/severe delays/i.test(header)) return { kind: 'delay', severity: 7 };
	if (/\bdelay|slower|slow speeds/i.test(header)) return { kind: 'delay', severity: 5 };
	if (none) return { kind: 'suspension', severity: 7 };
	if (/\bskips?\b|\brun(s)? express\b/i.test(header)) return { kind: 'skipped', severity: 5 };
	if (/\bruns? via\b|\brerouted\b|\bdetour/i.test(header)) return { kind: 'reroute', severity: 4 };
	if (/\bstation\b[^.]*\bis closed\b/i.test(header) && !/entrance|exit|stair|escalator|side of|platform|booth|machine/i.test(header)) return { kind: 'closed', severity: 6 };
	return { kind: 'notice', severity: effect === 'REDUCED_SERVICE' ? 3 : 1 };
}

/** In force now, about to be (upcoming), or neither: from every active period, as Boston's are read. */
function nycLifecycle(periods: { start?: number; end?: number }[], now: number): 'NEW' | 'UPCOMING' | null {
	if (!periods.length) return 'NEW';
	const span = periods.map((p) => ({ start: p.start || -Infinity, end: p.end || Infinity }));
	if (span.some((p) => p.start <= now && now < p.end)) return 'NEW';
	if (span.some((p) => p.start > now && p.start - now < NYC_UPCOMING_HOURS * 3600)) return 'UPCOMING';
	return null;
}

/**
 * New York's service alerts in the MBTA's terms, so the game reads them as it reads Boston's:
 * - suspensions (all or part of a line, planned or not) are SUSPENSION, with the stopped stretch's stations, and
 *   its ends (still reached from outside) where the MTA marks them or the header names them;
 * - delays and slow running are DELAY, by how bad;
 * - stops skipped in both directions are STOP_CLOSURE at those stations (as the MBTA posts a bypass);
 * - reroutes, and stops skipped or suspended one way only, are DETOUR: trains still call there the other way;
 * - express trains running local are DELAY (slower, nothing skipped); elevators out are ELEVATOR_CLOSURE;
 * - notices (boarding changes, holiday schedules, extra or reduced service) are SERVICE_CHANGE.
 * Planned work counts from its active periods: in force now, or UPCOMING within six hours.
 */
/** The MTA's alerts for its buses. */
export const NYC_BUS_ALERTS_URL = 'https://api-endpoint.mta.info/Dataservice/mtagtfsfeeds/camsys%2Fbus-alerts';
/** Trouble on the game's bus routes: detours, delays and suspensions. A stop moved along the kerb changes nothing here. */
export function nycBusAlerts(feed: { entities: RtEntity[] }, net: Network, nowMs: number): Alert[] {
	const told = feed.entities.filter((e) => e.alert && nycAlertKind(e.alert.type, EFFECTS[e.alert.effect ?? 0] ?? '', e.alert.header).kind !== 'skipped');
	return nycAlerts({ entities: told }, net, nowMs, nycBusId).filter((a) => ['DETOUR', 'DELAY', 'SUSPENSION'].includes(a.effect) && a.routes.length);
}

/** The railroads' service alerts: the subway's format, with each railroad's own line and station numbers. */
export const NYC_RAIL_ALERTS: { key: 'LI' | 'MN'; url: string }[] = [
	{ key: 'LI', url: 'https://api-endpoint.mta.info/Dataservice/mtagtfsfeeds/camsys%2Flirr-alerts' },
	{ key: 'MN', url: 'https://api-endpoint.mta.info/Dataservice/mtagtfsfeeds/camsys%2Fmnr-alerts' }
];
/** "The 10:49am train from Oyster Bay to Jamaica is…": the railroads' word for one train, or a few by name. */
const ONE_TRAIN = /^\W*(?:the\s+)?\d{1,2}:\d{2}\s*[ap]\.?m\b.*\btrains?\b/is;
/**
 * What a railroad's alert is about. Its type is as the subway's (nycAlertKind), but its headers speak plainly, and a
 * storm's alerts are kept up under their first type while the words move on: "delayed between" under "Part
 * Suspended", "service will resume with the 12:03pm train", "trains have resumed stopping".
 */
export function railAlertKind(type: string | undefined, effect: string, header: string): { kind: NycAlertKind; severity: number; trains: boolean } {
	const trains = ONE_TRAIN.test(header);
	const said = nycAlertKind(type, effect, header);
	if (/\b(have|has) resumed\b/i.test(header)) return { kind: 'notice', severity: 1, trains };
	if (trains) {
		if (/\bcancell?ed\b/i.test(header)) return { kind: 'cancelled', severity: 4, trains };
		// However it is typed, it's one train: late at worst.
		return ['suspension', 'buses'].includes(said.kind) ? { kind: 'delay', severity: 3, trains } : { ...said, trains };
	}
	if (['suspension', 'buses'].includes(said.kind)) {
		if (/\bwill resume\b/i.test(header)) return { kind: 'delay', severity: 6, trains };
		if (/\bdelay(s|ed)?\b/i.test(header) && !/\bsuspended\b|\bbuses\b/i.test(header)) return { kind: 'delay', severity: 7, trains };
	}
	return { ...said, trains };
}
export function nycRailAlerts(feed: { entities: RtEntity[] }, net: Network, nowMs: number, key: 'LI' | 'MN'): Alert[] {
	const ids = railIds(key);
	return nycAlerts(feed, net, nowMs, ids.route, { stop: ids.stop, id: (x) => `nyc:${key}:${x}`, kind: railAlertKind });
}

/** Where a feed other than the subway's differs: its station and alert ids, and how its alerts are worded. */
interface AlertIds {
	stop: (raw: string) => string;
	id: (raw: string) => string;
	kind: (type: string | undefined, effect: string, header: string) => { kind: NycAlertKind; severity: number; trains?: boolean };
}
export function nycAlerts(feed: { entities: RtEntity[] }, net: Network, nowMs: number, routeOf: (raw: string) => string = P, as: AlertIds = { stop: P, id: P, kind: nycAlertKind }): Alert[] {
	const out: Alert[] = [];
	const now = nowMs / 1000;
	const station = (s: string) => net.childToParent[as.stop(s)] ?? as.stop(s);
	for (const e of feed.entities) {
		const a = e.alert;
		if (!a || !a.header) continue;
		const lifecycle = nycLifecycle(a.periods ?? (a.start || a.end ? [{ start: a.start, end: a.end }] : []), now);
		if (!lifecycle) continue;
		const routes = [...new Set(a.routes.map(routeOf))].filter((r) => net.routes.some((x) => x.id === r));
		let stops = [...new Set(a.stops.map(station).filter((s) => net.stations[s]))];
		if (!routes.length && !stops.length) continue;
		const raw = EFFECTS[a.effect ?? 0] ?? '';
		const { kind, severity, trains } = as.kind(a.type, raw, a.header);
		const trips = [...new Set((a.informed ?? []).map((x) => x.trip).filter((x): x is string => !!x))];
		// Which way: an alert whose every station is named for one direction of its line applies that way only.
		const informed = (a.informed ?? []).filter((x) => x.route && routes.includes(routeOf(x.route)));
		const byRoute = new Map<string, Set<number | undefined>>();
		for (const x of informed) (byRoute.get(x.route!) ?? byRoute.set(x.route!, new Set()).get(x.route!)!).add(x.direction);
		const oneWay = byRoute.size > 0 && [...byRoute.values()].every((d) => d.size === 1 && !d.has(undefined));
		let effect: string;
		let sev = severity;
		let ends: string[] = [];
		if (kind === 'suspension' || kind === 'buses') {
			const stretch = stretchOf(a.header);
			if (!stops.length && stretch) {
				// Only the line is named: find the stretch on its own patterns.
				const set = new Set<string>();
				for (const p of net.patterns.filter((x) => routes.includes(x.routeId))) {
					const i = p.stops.indexOf(stationNamed(stretch[0], p.stops, net) ?? '');
					const j = p.stops.indexOf(stationNamed(stretch[1], p.stops, net) ?? '');
					if (i >= 0 && j >= 0) p.stops.slice(Math.min(i, j), Math.max(i, j) + 1).forEach((x) => set.add(x));
				}
				stops = [...set];
			}
			if (stops.length > 1) {
				// The MTA names a stretch's ends for the one direction trains still reach them from; its inside without one.
				const dirs = new Map<string, Set<number | undefined>>();
				for (const x of informed) if (x.stop) (dirs.get(station(x.stop)) ?? dirs.set(station(x.stop), new Set()).get(station(x.stop))!).add(x.direction);
				const marked = stops.filter((x) => dirs.get(x) && ![...dirs.get(x)!].includes(undefined));
				if (marked.length && marked.length < stops.length) ends = marked;
				else if (stretch && !oneWay) ends = stretch.map((n) => stationNamed(n, stops, net)).filter((x): x is string => !!x);
			}
			if (!stops.length && (stretch || /\bat\b/i.test(a.header))) {
				// Part of the line, but which part can't be told: trouble on the line rather than the whole line stopped.
				effect = 'DELAY';
				sev = 6;
			} else effect = oneWay ? 'DETOUR' : kind === 'buses' ? 'SHUTTLE' : 'SUSPENSION';
		} else if (kind === 'skipped') {
			// The stations skipped, by name; the alert also names the stops either side, where trains still call.
			let skipped = namesAfter(a.header, /\bskips?\b/i)
				.map((n) => stationNamed(n, stops, net))
				.filter((x): x is string => !!x);
			if (!skipped.length) {
				const stretch = stretchOf(a.header);
				const either = stretch ? stretch.map((n) => stationNamed(n, stops, net)) : [];
				skipped = either.length && either.every(Boolean) ? stops.filter((x) => !either.includes(x)) : [];
			}
			if (skipped.length) {
				stops = [...new Set(skipped)];
				effect = oneWay ? 'DETOUR' : 'STOP_CLOSURE';
			} else effect = 'DETOUR';
		} else {
			effect = { delay: 'DELAY', slower: 'DELAY', reroute: 'DETOUR', closed: 'STATION_CLOSURE', elevator: 'ELEVATOR_CLOSURE', cancelled: trains ? 'CANCELLATION' : 'DELAY', notice: 'SERVICE_CHANGE' }[kind];
		}
		const planned = /^planned\b/i.test(a.type ?? '');
		out.push({
			id: as.id(e.id),
			header: a.header,
			short: a.header.length > 90 ? `${a.header.slice(0, 87)}…` : a.header,
			effect,
			severity: sev,
			cause: CAUSES[a.cause ?? 0] || (planned ? 'MAINTENANCE' : 'UNKNOWN_CAUSE'),
			lifecycle,
			routes,
			stops,
			facility: kind === 'elevator',
			updatedAt: nowMs,
			// The trains named are only worth sending where they are what it's about.
			...(trains ? { trains, ...(trips.length ? { trips } : {}) } : {}),
			...(ends.length ? { ends } : {})
		});
	}
	return out;
}

// ---------- elevators ----------

/** The MTA's lists of elevators and escalators: those out now or soon, and every one with the stops it serves. */
export const NYC_OUTAGES_URL = 'https://api-endpoint.mta.info/Dataservice/mtagtfsfeeds/nyct%2Fnyct_ene.json';
export const NYC_EQUIPMENT_URL = 'https://api-endpoint.mta.info/Dataservice/mtagtfsfeeds/nyct%2Fnyct_ene_equipments.json';
export interface NycOutage {
	equipment?: string;
	equipmenttype?: string;
	serving?: string;
	reason?: string;
	isupcomingoutage?: string;
}
export interface NycEquipment {
	equipmentno?: string;
	equipmenttype?: string;
	elevatorsgtfsstopid?: string;
	/** 1 where another elevator does the same job. */
	redundant?: number | string;
}
/** An elevator's stations in our network, and whether another stands in for it when it's out. */
export interface Elevator {
	stops: string[];
	spare: boolean;
}
/** The elevators at stations in our network, by number ("EL293"). */
export function elevatorStations(list: NycEquipment[], net: Network): Record<string, Elevator> {
	const out: Record<string, Elevator> = {};
	for (const e of list) {
		if (e.equipmenttype !== 'EL' || !e.equipmentno) continue;
		const at = (e.elevatorsgtfsstopid ?? '')
			.split(/[^A-Za-z0-9]+/)
			.filter(Boolean)
			.map((s) => net.childToParent[P(s)] ?? P(s))
			.filter((s) => net.stations[s]);
		if (at.length) out[e.equipmentno] = { stops: [...new Set(at)], spare: Number(e.redundant) === 1 };
	}
	return out;
}
/**
 * The subway's elevators out of service now, in the MBTA's terms (ELEVATOR_CLOSURE at their stations), one alert
 * an elevator, so heavy freight meets them as it does in Boston. Where another elevator stands in, it's only an
 * ACCESS_ISSUE, told at the station and stopping nothing. Escalators, and outages still to come, are left out.
 */
export function nycElevators(list: NycOutage[], elevators: Record<string, Elevator>, net: Network, nowMs: number): Alert[] {
	const out = new Map<string, Alert>();
	for (const o of list) {
		const lift = o.equipment ? elevators[o.equipment] : undefined;
		if (o.equipmenttype !== 'EL' || o.isupcomingoutage === 'Y' || !lift) continue;
		const { stops, spare } = lift;
		const at = net.stations[stops[0]].name;
		out.set(o.equipment!, {
			id: P(`ene:${o.equipment}`),
			header: `${at}: elevator ${o.equipment} is out of service${o.serving ? ` (${o.serving.trim().replace(/\.$/, '')})` : ''}.${spare ? ' Another elevator serves the station.' : ''}`,
			short: `Elevator out at ${at}`,
			effect: spare ? 'ACCESS_ISSUE' : 'ELEVATOR_CLOSURE',
			severity: 3,
			cause: /maint|capital|replace/i.test(o.reason ?? '') ? 'MAINTENANCE' : 'UNKNOWN_CAUSE',
			lifecycle: 'ONGOING',
			routes: [],
			stops,
			facility: true,
			updatedAt: nowMs
		});
	}
	return [...out.values()];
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
				if (st.skipped) continue;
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
