// Adds New York's buses to the network nyc-network.ts built: the Select Bus Service and busiest frequent routes
// that link subway lines (ROUTES), as Boston has its Silver Line and frequent buses. A bus calls only at stations
// already on the network and at its own two ends; the kerbside stops between are folded into the hop.
//
//   node scripts/cities/nyc-buses.ts <network.json> <bus-stops.json> <out gtfs dir> <bus gtfs dir>...
//
// Rewrites network.json with the buses in it. Writes bus-stops.json, which the Dispatcher reads the live feed
// through (see BusStops in src/lib/gtfsrt.ts), and a small GTFS of just these routes with the network's own stops,
// for schedule.ts to read as the "bus" system. The MTA splits its bus timetable by depot into six feeds, and one
// route's trips can be in several, so all six are read together.
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { haversineKm, thin, type LngLat } from '../../src/lib/geo.ts';
import type { BusStops } from '../../src/lib/gtfsrt.ts';
import { BUS_SNAP_M, nycBusId, type Network, type Pattern, type Route, type Station } from '../../src/lib/netbuild.ts';
import { csv, stopTimes } from './gtfs.ts';

/** The routes to carry, by the MTA's ids ("+" is Select Bus Service). audit/13-new-york-parity.md says how they were chosen. */
const ROUTES = ['M15+', 'M14D+', 'M23+', 'M42', 'M86+', 'M96', 'M101', 'M60+', 'BX6+', 'BX9', 'BX12+', 'BX19', 'BX36', 'B1', 'B6', 'B35', 'B38', 'B41', 'B82+', 'Q25', 'Q44+', 'Q53+', 'Q58', 'Q60'];
/** A route's end this close to a station is that station; two ends (or one's two kerbs) this close are one terminal. */
const TERMINAL_M = 300;
/**
 * The bus-only terminals: a name riders know and a place of their own, so a company's office or a passport stamp
 * there outlives the MTA renumbering or moving a stop. An end near none of these gets one made from its stop.
 */
const TERMINALS: [id: string, name: string, lat: number, lon: number][] = [
	['E126', 'E 126 St & 2 Av', 40.80319, -73.93236],
	['W18', 'W 18 St & 11 Av', 40.74497, -74.00786],
	['DELANCEY', 'Delancey St & Columbia St', 40.71643, -73.98038],
	['W23', 'Chelsea Piers', 40.7488, -74.00799],
	['W42', 'W 42 St Pier', 40.76255, -74.00105],
	['UN', 'United Nations', 40.74792, -73.96968],
	['E92', 'York Av & E 92 St', 40.78, -73.94567],
	['LGA', 'LaGuardia Airport', 40.77301, -73.87249],
	['W157', 'Riverside Dr & W 157 St', 40.83626, -73.94846],
	['HUNTS', 'Hunts Point Market', 40.81004, -73.87637],
	['W262', 'Riverdale-W 262 St', 40.91009, -73.89661],
	['BAYPLAZA', 'Bay Plaza', 40.86583, -73.82746],
	['RIVERBANK', 'Riverbank State Park', 40.82673, -73.95544],
	['NYBG', 'NY Botanical Garden', 40.86123, -73.8807],
	['OLMSTEAD', 'Castle Hill-Olmstead Av', 40.81959, -73.8516],
	['MANHBEACH', 'Manhattan Beach', 40.57812, -73.93987],
	['CROPSEY', 'Cropsey Av & Bay 37 St', 40.59288, -73.99343],
	['39ST', '39 St & 3 Av', 40.65402, -74.00844],
	['HEGEMAN', 'Hegeman Av & Watkins St', 40.65679, -73.90449],
	['STARR', 'Metropolitan Av & Starr St', 40.71334, -73.9145],
	['KINGSPLAZA', 'Kings Plaza', 40.60923, -73.92153],
	['SPRINGCREEK', 'Spring Creek Towers', 40.64299, -73.8782],
	['COLLEGEPT', 'College Point', 40.79182, -73.85069],
	['MERRICK', 'Merrick Blvd & Archer Av', 40.70492, -73.79331],
	['BRONXZOO', 'Bronx Zoo-E 180 St', 40.84251, -73.87772],
	['E60', 'E 60 St & 2 Av', 40.76123, -73.96368],
	['109AV', '109 Av & 157 St', 40.69327, -73.79456]
];

const [NET, STOPS, OUT, ...DIRS] = process.argv.slice(2);
if (!NET || !STOPS || !OUT || !DIRS.length) throw new Error('usage: nyc-buses.ts <network.json> <bus-stops.json> <out gtfs dir> <bus gtfs dir>...');
const net = JSON.parse(readFileSync(NET, 'utf8')) as Network;

interface Stop {
	id: string;
	name: string;
	lat: number;
	lon: number;
}
interface Trip {
	id: string;
	route: string;
	dir: number;
	service: string;
	shape: string;
	calls: { seq: number; stop: string; arr: number; dep: number }[];
}

// ---------- the feeds, read together ----------
const wanted = new Set(ROUTES);
const trips = new Map<string, Trip>();
const stops = new Map<string, Stop>();
const routeRows = new Map<string, Record<string, string>>();
const services = new Map<string, Record<string, string>>();
const exceptions = new Map<string, Record<string, string>>();
const shapePts = new Map<string, { seq: number; pt: LngLat }[]>();
for (const dir of DIRS) {
	for (const r of csv(dir, 'routes.txt')) if (wanted.has(r.route_id) && !routeRows.has(r.route_id)) routeRows.set(r.route_id, r);
	for (const s of csv(dir, 'stops.txt')) if (!stops.has(s.stop_id)) stops.set(s.stop_id, { id: s.stop_id, name: s.stop_name, lat: Number(s.stop_lat), lon: Number(s.stop_lon) });
	const here = new Map<string, Trip>();
	for (const t of csv(dir, 'trips.txt')) {
		if (!wanted.has(t.route_id) || trips.has(t.trip_id)) continue;
		here.set(t.trip_id, { id: t.trip_id, route: t.route_id, dir: Number(t.direction_id || 0), service: t.service_id, shape: t.shape_id, calls: [] });
	}
	if (!here.size) continue;
	await stopTimes(dir, here, (trip, seq, stop, arr, dep) => void here.get(trip)!.calls.push({ seq, stop, arr, dep }));
	const used = new Set([...here.values()].map((t) => t.service));
	for (const c of csv(dir, 'calendar.txt')) if (used.has(c.service_id)) services.set(c.service_id, c);
	for (const c of csv(dir, 'calendar_dates.txt')) if (used.has(c.service_id)) exceptions.set(`${c.service_id}|${c.date}`, c);
	const shapes = new Set([...here.values()].map((t) => t.shape));
	for (const s of csv(dir, 'shapes.txt')) {
		if (!shapes.has(s.shape_id)) continue;
		(shapePts.get(s.shape_id) ?? shapePts.set(s.shape_id, []).get(s.shape_id)!).push({ seq: Number(s.shape_pt_sequence), pt: [Number(Number(s.shape_pt_lon).toFixed(5)), Number(Number(s.shape_pt_lat).toFixed(5))] });
	}
	for (const [id, t] of here) if (t.calls.length > 1) (t.calls.sort((a, b) => a.seq - b.seq), trips.set(id, t));
}

// ---------- where a bus stop is on the network ----------
const modes = new Map(net.routes.map((r) => [r.id, r.mode]));
const subway = Object.values(net.stations).filter((s) => s.routes.some((r) => modes.get(r) === 'subway'));
const others = Object.values(net.stations).filter((s) => !s.routes.some((r) => modes.get(r) === 'subway'));
const nearest = (at: Stop, among: Station[], metres: number) => {
	let best: Station | null = null,
		bestKm = metres / 1000;
	for (const s of among) {
		const km = haversineKm(at.lat, at.lon, s.lat, s.lon);
		if (km <= bestKm) (best = s), (bestKm = km);
	}
	return best;
};
/**
 * A complex the network holds as several stations of one name joined by passages (Grand Central-42 St's three)
 * is one place to a bus outside it: the part with the most lines, so a run along 42 St names it once.
 */
const joined = new Map<string, string[]>();
for (const [a, b] of net.passages ?? []) (joined.get(a) ?? joined.set(a, []).get(a)!).push(b), (joined.get(b) ?? joined.set(b, []).get(b)!).push(a);
const mainPart = (st: Station): Station => {
	const all = [st];
	for (const x of all) for (const id of joined.get(x.id) ?? []) if (net.stations[id]?.name === st.name && !all.includes(net.stations[id])) all.push(net.stations[id]);
	return all.sort((a, b) => b.routes.length - a.routes.length || a.id.localeCompare(b.id))[0];
};
const near = (s: Stop, metres: number) => {
	const st = nearest(s, subway, metres) ?? nearest(s, others, metres);
	return st && mainPart(st);
};
const terminals: Station[] = TERMINALS.map(([id, name, lat, lon]) => ({ id: `nyc:BT-${id}`, name, lat, lon, routes: [] }));
const listed = terminals.length;
const snapped = new Map<string, string | null>();
/** The station a stop is at: a subway station's stop first, then a railroad's or a landing's; null along the kerb. */
const stationAt = (id: string): string | null => {
	let got = snapped.get(id);
	if (got === undefined) {
		const s = stops.get(id);
		snapped.set(id, (got = (s && near(s, BUS_SNAP_M)?.id) ?? null));
	}
	return got;
};
/** "E 126 ST/2 AV" as a sign would have it: "E 126 St & 2 Av". */
const signed = (name: string) =>
	name
		.split('/')
		.map((x) => x.trim().toLowerCase().replace(/(^|[\s\-(.])([a-z])/g, (_, a, b) => a + b.toUpperCase()))
		.join(' & ');

// ---------- each route's usual ways, and its ends ----------
const found = ROUTES.filter((r) => routeRows.has(r) && [...trips.values()].some((t) => t.route === r));
const ways = new Map<string, { trip: Trip; n: number }[]>();
for (const t of trips.values()) {
	const k = `${t.route}|${t.dir}`;
	const list = ways.get(k) ?? ways.set(k, []).get(k)!;
	const key = t.calls.map((c) => c.stop).join('>');
	const same = list.find((w) => w.trip.calls.map((c) => c.stop).join('>') === key);
	if (same) same.n++;
	else list.push({ trip: t, n: 1 });
}
for (const list of ways.values()) list.sort((a, b) => b.n - a.n);
// The ends of the way most buses run are stations whether or not a train is near: where one direction ends and the
// other begins is one place, though the two kerbs may be a block apart.
const apart = (a: Stop, b: { lat: number; lon: number }) => haversineKm(a.lat, a.lon, b.lat, b.lon) * 1000;
for (const r of found) {
	const [out, back] = [0, 1].map((dir) => ways.get(`${r}|${dir}`)?.[0]?.trip.calls ?? []);
	for (const pair of [[out[0], back.at(-1)], [back[0], out.at(-1)]]) {
		const kerbs = pair.flatMap((c) => (c ? [stops.get(c.stop)!] : []));
		if (!kerbs.length) continue;
		const sets = kerbs.length === 2 && apart(kerbs[0], kerbs[1]) <= 1.5 * TERMINAL_M ? [kerbs] : kerbs.map((k) => [k]);
		for (const set of sets) {
			const mid = { ...set[0], lat: set.reduce((n, k) => n + k.lat, 0) / set.length, lon: set.reduce((n, k) => n + k.lon, 0) / set.length };
			const known = set.map((k) => stationAt(k.id)).find((x) => x);
			let end = (known && (net.stations[known] ?? terminals.find((t) => t.id === known))) || near(mid, TERMINAL_M) || nearest(mid, terminals, TERMINAL_M);
			if (!end) terminals.push((end = { id: `nyc:BT${set[0].id}`, name: signed(set[0].name), lat: +mid.lat.toFixed(5), lon: +mid.lon.toFixed(5), routes: [] }));
			for (const k of set) snapped.set(k.id, end.id);
		}
	}
}

/** A trip's stations in order, each once, with the first and last of its calls there and the km from the one before. */
function calling(calls: Trip['calls']) {
	const out: { at: string; arr: number; dep: number; km: number }[] = [];
	let km = 0;
	let last: Stop | undefined;
	for (const c of calls) {
		const s = stops.get(c.stop);
		if (last && s) km += haversineKm(last.lat, last.lon, s.lat, s.lon);
		last = s ?? last;
		const at = stationAt(c.stop);
		if (!at) continue;
		const prev = out.at(-1);
		if (prev?.at === at) prev.dep = c.dep;
		else if (!out.some((x) => x.at === at)) (out.push({ at, arr: c.arr, dep: c.dep, km }), (km = 0));
	}
	return out;
}

// ---------- the network's routes, stopping patterns and drawings ----------
const routes: Route[] = [];
const patterns: Pattern[] = [];
const shapes: Network['shapes'] = {};
const busStops: BusStops = {};
const stations = { ...net.stations, ...Object.fromEntries(terminals.map((t) => [t.id, t])) };
/** Which way a run heads. Manhattan's own north is 29 degrees east of the compass's: a crosstown bus runs east and west. */
const compass = (a: Station, b: Station, turn = 0) => {
	const dy = b.lat - a.lat,
		dx = (b.lon - a.lon) * 0.76,
		th = (turn * Math.PI) / 180;
	const north = dy * Math.cos(th) + dx * Math.sin(th),
		east = dx * Math.cos(th) - dy * Math.sin(th);
	return Math.abs(north) >= Math.abs(east) ? (north > 0 ? 'Northbound' : 'Southbound') : east > 0 ? 'Eastbound' : 'Westbound';
};
found.forEach((raw, i) => {
	const id = nycBusId(raw);
	const row = routeRows.get(raw)!;
	const sbs = raw.endsWith('+');
	const ends = ['', ''],
		names = ['Outbound', 'Inbound'];
	for (const dir of [0, 1]) {
		const list = ways.get(`${raw}|${dir}`) ?? [];
		const total = list.reduce((n, w) => n + w.n, 0);
		const seen = new Set<string>();
		// The way most buses run, then any other a good share do that calls differently (a short turn, a branch).
		for (const w of list) {
			if (seen.size && w.n < total * 0.1) break;
			const calls = calling(w.trip.calls);
			const key = calls.map((c) => c.at).join('>');
			if (calls.length < 2 || seen.has(key) || seen.size >= 3) continue;
			const main = !seen.size;
			seen.add(key);
			const last = stations[calls.at(-1)!.at];
			if (main) (ends[dir] = last.name), (names[dir] = compass(stations[calls[0].at], last, raw.startsWith('M') ? 29 : 0));
			patterns.push({ id: `nyc:Bp-${raw.replace(/\+$/, '-SBS')}-${dir}-${seen.size - 1}`, routeId: id, direction: dir, headsign: last.name, stops: calls.map((c) => c.at), hopKm: calls.slice(1).map((c) => +c.km.toFixed(2)) });
			for (const c of calls) if (!stations[c.at].routes.includes(id)) stations[c.at].routes.push(id);
			const pts = main ? shapePts.get(w.trip.shape)?.sort((a, b) => a.seq - b.seq).map((p) => p.pt) : undefined;
			// One drawing a route, as the kerbs of its two directions would only double the line.
			if (pts?.length && !shapes[id]) shapes[id] = [thin(pts)];
		}
	}
	const short = row.route_short_name.replace(/[+]|-SBS$/, '').replace(/^BX/, 'Bx');
	routes.push({
		id,
		name: `${short}${sbs ? ' Select Bus' : ' bus'}`,
		short,
		color: `#${row.route_color || '006CB7'}`,
		textColor: `#${row.route_text_color || 'FFFFFF'}`,
		type: 3,
		mode: 'bus',
		directionNames: names,
		directionDestinations: ends,
		sort: 300 + i,
		// The MTA's own words, with its slips tidied ("Coney Island -spring Creek Towers").
		desc: row.route_long_name.replace(/\s+-\s*|\s*-\s+/g, ' - ').replace(/- ([a-z])/g, (_: string, c: string) => `- ${c.toUpperCase()}`)
	});
	// Every stop its buses call at: at a station (and where its kerb is), or on the way to the next one.
	const at: BusStops[string]['at'] = {},
		via: BusStops[string]['via'] = {};
	for (const dir of [0, 1])
		for (const w of ways.get(`${raw}|${dir}`) ?? []) {
			let ahead: string | null = null;
			for (const c of [...w.trip.calls].reverse()) {
				const st = stationAt(c.stop);
				if (st) {
					const s = stops.get(c.stop)!;
					at[c.stop] = [st, +s.lat.toFixed(5), +s.lon.toFixed(5)];
					ahead = st;
				} else if (ahead) via[c.stop] ??= ahead;
			}
		}
	busStops[raw] = { at, via };
});
const missing = ROUTES.filter((r) => !found.includes(r));

net.routes = [...net.routes.filter((r) => r.mode !== 'bus'), ...routes];
net.patterns = [...net.patterns.filter((p) => !p.id.startsWith('nyc:Bp-')), ...patterns];
// A terminal every pattern left out stands on nothing: drop it.
net.stations = Object.fromEntries(Object.entries(stations).filter(([, s]) => s.routes.length));
net.shapes = { ...net.shapes, ...shapes };
writeFileSync(NET, JSON.stringify(net));
writeFileSync(STOPS, JSON.stringify(busStops));

// ---------- a small GTFS of these routes at these stations, for the timetable ----------
mkdirSync(OUT, { recursive: true });
const q = (x: string) => (/[",\n]/.test(x) ? `"${x.replace(/"/g, '""')}"` : x);
const table = (file: string, head: string[], rows: Iterable<(string | number)[]>) => writeFileSync(join(OUT, file), [head.join(','), ...[...rows].map((r) => r.map((x) => q(String(x))).join(','))].join('\n') + '\n');
const hms = (s: number) => [Math.floor(s / 3600), Math.floor((s % 3600) / 60), s % 60].map((x) => String(x).padStart(2, '0')).join(':');
const cal = ['service_id', 'monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday', 'sunday', 'start_date', 'end_date'];
table('routes.txt', ['route_id', 'route_short_name', 'route_type'], found.map((r) => [r, routeRows.get(r)!.route_short_name, 3]));
table('stops.txt', ['stop_id', 'stop_name', 'stop_lat', 'stop_lon'], Object.values(net.stations).filter((s) => s.routes.some((r) => r.startsWith('nyc:B-'))).map((s) => [s.id, s.name, s.lat, s.lon]));
table('calendar.txt', cal, [...services.values()].map((c) => cal.map((k) => c[k])));
table('calendar_dates.txt', ['service_id', 'date', 'exception_type'], [...exceptions.values()].map((c) => [c.service_id, c.date, c.exception_type]));
const timed = [...trips.values()].map((t) => ({ t, calls: calling(t.calls) })).filter((x) => x.calls.length > 1);
table('trips.txt', ['route_id', 'service_id', 'trip_id', 'direction_id'], timed.map(({ t }) => [t.route, t.service, t.id, t.dir]));
table('stop_times.txt', ['trip_id', 'arrival_time', 'departure_time', 'stop_id', 'stop_sequence'], timed.flatMap(({ t, calls }) => calls.map((c, i) => [t.id, hms(i ? c.arr : c.dep), hms(i < calls.length - 1 ? c.dep : c.arr), c.at, i + 1])));
process.stderr.write(`${routes.length} bus routes, ${patterns.length} patterns, ${terminals.filter((t) => t.routes.length).length} bus terminals (${terminals.slice(listed).map((t) => t.name).join(', ') || 'all'} ${terminals.length > listed ? 'not' : ''} on the list), ${timed.length} trips${missing.length ? `; not in the feeds: ${missing.join(', ')}` : ''}\n`);
