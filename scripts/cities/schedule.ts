// The real timetable, boiled down for the game: how long each line takes between its stops, how often it
// comes at each stop through the day and week, and when its first and last trains leave. Read from the
// agencies' published GTFS, so the game times trips the way the trains really run, not by rule of thumb.
//
//   node scripts/cities/schedule.ts <city> <gtfs dir>:<system> [<gtfs dir>:<system> ...] > static/data/cities/<city>/schedule.json
//
// Systems name how a feed's ids become the game's, the same way the network builders do:
//   mbta      Boston: ids as they are ("Red", "place-pktrm", "Boat-F1"); frequent buses and the Silver Line only
//   subway    New York's subway: "nyc:A", "nyc:631"
//   LI, MN    the Long Island Rail Road and Metro-North: lines "nyc:CR-LI1", stations "nyc:LI237"
//   NF, SF    NYC Ferry and the Staten Island Ferry: lines "nyc:NF-ER", landings "nyc:NF12"
//
// Output (see src/lib/schedule.ts for the reader):
//   { v, city, dates: {weekday, saturday, sunday}, bands: [...],
//     r: { routeId: { pace: [per band], d: { "0": { c: [{ s: [stops], t: [seconds from the first] }], h: { stop: [minutes between departures per band, 0 none] },
//                                                  e: { stop: [first, last] x weekday/saturday/sunday, minutes after midnight } } } } } }
import { createReadStream, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { createInterface } from 'node:readline';
import { keepBus } from '../../src/lib/netbuild.ts';
import { BANDS, MIDDAY } from '../../src/lib/schedule.ts';

const [CITY, ...FEEDS] = process.argv.slice(2);
if (!CITY || !FEEDS.length) throw new Error('usage: schedule.ts <city> <gtfs dir>:<system> ...');

const DAYS = ['weekday', 'saturday', 'sunday'] as const;
type Day = (typeof DAYS)[number];

function csv(dir: string, file: string): Record<string, string>[] {
	let text: string;
	try {
		text = readFileSync(join(dir, file), 'utf8').replace(/^\uFEFF/, '');
	} catch {
		return [];
	}
	const rows: string[][] = [];
	let row: string[] = [],
		f = '',
		q = false;
	for (let i = 0; i < text.length; i++) {
		const c = text[i];
		if (q) {
			if (c === '"' && text[i + 1] === '"') (f += '"'), i++;
			else if (c === '"') q = false;
			else f += c;
		} else if (c === '"') q = true;
		else if (c === ',') (row.push(f), (f = ''));
		else if (c === '\n' || c === '\r') {
			if (c === '\r' && text[i + 1] === '\n') i++;
			row.push(f);
			f = '';
			if (row.length > 1 || row[0] !== '') rows.push(row);
			row = [];
		} else f += c;
	}
	if (f || row.length) rows.push([...row, f]);
	const [head, ...body] = rows;
	if (!head) return [];
	return body.map((r) => Object.fromEntries(head.map((h, i) => [h.trim(), (r[i] ?? '').trim()])));
}

/** stop_times.txt is the big one (millions of rows): read it line by line, keeping only the trips wanted. */
async function stopTimes(dir: string, keep: Set<string>, each: (trip: string, seq: number, stop: string, arr: number, dep: number) => void) {
	const rl = createInterface({ input: createReadStream(join(dir, 'stop_times.txt')), crlfDelay: Infinity });
	let idx: Record<string, number> | null = null;
	for await (let line of rl) {
		if (!idx) {
			const head = line.replace(/^\uFEFF/, '').split(',').map((h) => h.trim().replace(/^"|"$/g, ''));
			idx = Object.fromEntries(head.map((h, i) => [h, i]));
			continue;
		}
		if (!line) continue;
		// Quoted fields are rare in stop_times; strip any quotes and split.
		if (line.includes('"')) line = line.replace(/"/g, '');
		const p = line.split(',');
		const trip = p[idx.trip_id];
		if (!keep.has(trip)) continue;
		const arr = secs(p[idx.arrival_time]);
		const dep = secs(p[idx.departure_time]);
		if (arr === null && dep === null) continue; // untimed stops
		each(trip, Number(p[idx.stop_sequence]), p[idx.stop_id], arr ?? dep!, dep ?? arr!);
	}
}

const secs = (t: string | undefined): number | null => {
	if (!t) return null;
	const m = /^(\d+):(\d\d):(\d\d)$/.exec(t.trim());
	return m ? Number(m[1]) * 3600 + Number(m[2]) * 60 + Number(m[3]) : null;
};
const median = (xs: number[]) => {
	const s = [...xs].sort((a, b) => a - b);
	return s.length ? s[Math.floor((s.length - 1) / 2)] : 0;
};
const ymd = (d: Date) => d.toISOString().slice(0, 10).replace(/-/g, '');
const dash = (s: string) => `${s.slice(0, 4)}-${s.slice(4, 6)}-${s.slice(6, 8)}`;

/** Which service ids run on a date, by calendar.txt and its exceptions in calendar_dates.txt. */
function servicesOn(cal: Record<string, string>[], dates: Record<string, string>[], date: string): Set<string> {
	const wd = ['sunday', 'monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday'][new Date(`${dash(date)}T12:00:00Z`).getUTCDay()];
	const on = new Set(cal.filter((c) => c.start_date <= date && c.end_date >= date && c[wd] === '1').map((c) => c.service_id));
	for (const d of dates) {
		if (d.date !== date) continue;
		if (d.exception_type === '1') on.add(d.service_id);
		if (d.exception_type === '2') on.delete(d.service_id);
	}
	return on;
}

/**
 * The days to read: in the three weeks from today, the Wednesday, Saturday and Sunday with the most trips
 * (a holiday runs fewer, so it isn't picked).
 */
function pickDates(cal: Record<string, string>[], dates: Record<string, string>[], tripsBySvc: Map<string, number>): Record<Day, string> {
	const out = {} as Record<Day, string>;
	const best: Record<Day, number> = { weekday: -1, saturday: -1, sunday: -1 };
	const start = new Date();
	for (let i = 0; i < 21; i++) {
		const d = new Date(start.getTime() + i * 86_400_000);
		const dow = d.getUTCDay();
		const day: Day | null = dow === 3 ? 'weekday' : dow === 6 ? 'saturday' : dow === 0 ? 'sunday' : null;
		if (!day) continue;
		const on = servicesOn(cal, dates, ymd(d));
		const n = [...on].reduce((t, s) => t + (tripsBySvc.get(s) ?? 0), 0);
		if (n > best[day]) {
			best[day] = n;
			out[day] = ymd(d);
		}
	}
	return out;
}

interface System {
	route: (id: string) => string;
	stop: (id: string) => string;
	keepRoute: (r: Record<string, string>) => boolean;
}
function system(name: string): System {
	const ferry = name === 'NF' || name === 'SF';
	if (name === 'mbta')
		return {
			route: (id) => id,
			stop: (id) => id,
			keepRoute: (r) => r.route_type !== '3' || keepBus(r.route_short_name, r.route_desc)
		};
	if (name === 'subway') return { route: (id) => `nyc:${id}`, stop: (id) => `nyc:${id}`, keepRoute: () => true };
	return {
		route: (id) => (ferry ? `nyc:${name}-${id}` : `nyc:CR-${name}${id}`),
		stop: (id) => `nyc:${name}${id}`,
		// NYC Ferry's feed also carries its Rockaway shuttle buses: boats only.
		keepRoute: (r) => !ferry || !r.route_type || r.route_type === '4' || r.route_type.startsWith('12')
	};
}

type RouteOut = { pace: number[]; d: Record<string, { c: { s: string[]; t: number[]; w: number; x?: number[][] }[]; h: Record<string, number[]>; e: Record<string, number[]> }> };

async function read(dir: string, sysName: string, out: Record<string, RouteOut>, used: Record<string, Record<Day, string>>) {
	const sys = system(sysName);
	const routes = csv(dir, 'routes.txt').filter(sys.keepRoute);
	const keptRoutes = new Set(routes.map((r) => r.route_id));
	// Railroads and boats run to the clock, train by train: they keep every train's departure, not just how often.
	const timed = new Set(routes.filter((r) => r.route_type === '2' || r.route_type === '4' || r.route_type.startsWith('12') || sysName === 'LI' || sysName === 'MN').map((r) => r.route_id));
	const cal = csv(dir, 'calendar.txt');
	const calDates = csv(dir, 'calendar_dates.txt');
	const trips = csv(dir, 'trips.txt').filter((t) => keptRoutes.has(t.route_id));
	const tripsBySvc = new Map<string, number>();
	for (const t of trips) tripsBySvc.set(t.service_id, (tripsBySvc.get(t.service_id) ?? 0) + 1);
	const dates = pickDates(cal, calDates, tripsBySvc);
	used[sysName] = Object.fromEntries(Object.entries(dates).map(([k, v]) => [k, dash(v)])) as Record<Day, string>;
	const runs = Object.fromEntries(DAYS.map((d) => [d, dates[d] ? servicesOn(cal, calDates, dates[d]) : new Set<string>()])) as Record<Day, Set<string>>;
	// A trip may run on more than one of the days.
	const tripDays = new Map<string, Day[]>();
	for (const t of trips) {
		const ds = DAYS.filter((d) => runs[d].has(t.service_id));
		if (ds.length) tripDays.set(t.trip_id, ds);
	}
	const tripInfo = new Map(trips.map((t) => [t.trip_id, t]));

	// Stations: a platform counts as its parent station, as in the game's network.
	const parentOf = new Map<string, string>();
	for (const s of csv(dir, 'stops.txt')) parentOf.set(s.stop_id, s.location_type === '1' ? s.stop_id : s.parent_station || s.stop_id);

	const calls = new Map<string, { seq: number; stop: string; arr: number; dep: number }[]>();
	await stopTimes(dir, new Set(tripDays.keys()), (trip, seq, stop, arr, dep) => {
		(calls.get(trip) ?? calls.set(trip, []).get(trip)!).push({ seq, stop, arr, dep });
	});

	type Trip = { route: string; dir: string; stations: string[]; arr: number[]; dep: number[]; days: Day[] };
	const list: Trip[] = [];
	for (const [id, cs] of calls) {
		const t = tripInfo.get(id)!;
		cs.sort((a, b) => a.seq - b.seq);
		const stations: string[] = [],
			arr: number[] = [],
			dep: number[] = [];
		for (const c of cs) {
			const p = parentOf.get(c.stop) ?? c.stop;
			if (stations.at(-1) === p) {
				dep[dep.length - 1] = c.dep; // two platforms of one station: it leaves from the last
				continue;
			}
			stations.push(p);
			arr.push(c.arr);
			dep.push(c.dep);
		}
		if (stations.length < 2) continue;
		list.push({ route: t.route_id, dir: t.direction_id || '0', stations, arr, dep, days: tripDays.get(id)! });
	}

	// Some agencies list the small hours under the next calendar day (New York: 01:30 on Sunday's
	// schedule), others under the day before (Boston: 25:30 on Saturday's). Both count as the night before.
	const bandOf = (day: Day, s: number) => {
		if (s < 4 * 3600) {
			s += 24 * 3600;
			day = day === 'sunday' ? 'saturday' : 'weekday';
		}
		return BANDS.findIndex((b) => b.day === day && s >= b.from * 3600 && s < b.to * 3600);
	};
	const byRoute = new Map<string, Trip[]>();
	for (const t of list) (byRoute.get(t.route) ?? byRoute.set(t.route, []).get(t.route)!).push(t);

	for (const [route, ts] of byRoute) {
		const ro: RouteOut = { pace: BANDS.map(() => 1), d: {} };
		// ---- stopping orders and their run times: the patterns most trains run, timed at midday on a weekday ----
		const dirs = new Map<string, Trip[]>();
		for (const t of ts) (dirs.get(t.dir) ?? dirs.set(t.dir, []).get(t.dir)!).push(t);
		let mainKey = '';
		let mainCount = 0;
		for (const [dir, dts] of dirs) {
			const groups = new Map<string, Trip[]>();
			for (const t of dts) {
				const k = t.stations.join('>');
				(groups.get(k) ?? groups.set(k, []).get(k)!).push(t);
			}
			const sorted = [...groups.entries()].sort((a, b) => b[1].length - a[1].length);
			const total = dts.length;
			const c: { s: string[]; t: number[]; w: number; x?: number[][] }[] = [];
			const clock = timed.has(route);
			sorted.forEach(([k, g], i) => {
				// The usual stopping orders; a railroad's every one, since each train is kept to its time.
				if (!clock && i > 0 && (g.length < total * 0.04 || i >= 6)) return;
				if (g.length > mainCount) (mainCount = g.length), (mainKey = `${dir}|${k}`);
				const mid = g.filter((t) => t.days.includes('weekday') && bandOf('weekday', t.dep[0]) === MIDDAY);
				const use = mid.length >= 2 ? mid : g;
				const stations = g[0].stations;
				// w: how many of the line's trains run this way, so a branch's wait counts only its own trains.
				const chain: { s: string[]; t: number[]; w: number; x?: number[][] } = { s: stations.map(sys.stop), t: stations.map((_, j) => median(use.map((t) => t.arr[j] - t.dep[0]))), w: g.length };
				// Each train's departure from the first stop, minutes after the service day's midnight, per day.
				if (clock) chain.x = DAYS.map((day) => g.filter((t) => t.days.includes(day)).map((t) => Math.round(t.dep[0] / 60)).sort((a, b) => a - b));
				c.push(chain);
			});
			// ---- how often it comes, and its first and last departures, at each station ----
			const h: Record<string, number[]> = {};
			const e: Record<string, number[]> = {};
			const times = new Map<string, number[][]>();
			const span = new Map<string, number[]>();
			for (const t of dts) {
				t.stations.forEach((st, j) => {
					if (j === t.stations.length - 1) return; // nothing leaves from the end of the line
					const tb = times.get(st) ?? times.set(st, BANDS.map(() => [])).get(st)!;
					const sp = span.get(st) ?? span.set(st, DAYS.flatMap(() => [Infinity, -Infinity])).get(st)!;
					for (const day of t.days) {
						const b = bandOf(day, t.dep[j]);
						if (b >= 0) tb[b].push(t.dep[j]);
						const k = DAYS.indexOf(day) * 2;
						sp[k] = Math.min(sp[k], t.dep[j]);
						sp[k + 1] = Math.max(sp[k + 1], t.dep[j]);
					}
				});
			}
			for (const [st, tb] of times) {
				// The usual gap between departures while it runs: the median gap, so a band the service only
				// partly covers (the first trains at 5 in a band from 4) still reads as its real frequency.
				h[sys.stop(st)] = tb.map((xs, b) => {
					if (!xs.length) return 0;
					if (xs.length === 1) return Math.round((BANDS[b].to - BANDS[b].from) * 60);
					const sorted = [...xs].sort((a, b2) => a - b2);
					const gaps = sorted.slice(1).map((x, i) => x - sorted[i]).filter((g) => g > 0);
					return gaps.length ? Math.round((median(gaps) / 60) * 2) / 2 : 0;
				});
				e[sys.stop(st)] = span.get(st)!.map((x) => (Number.isFinite(x) ? Math.round(x / 60) : -1));
			}
			ro.d[dir] = { c, h, e };
		}
		// ---- how much slower or quicker trips run at other times than at midday on a weekday (traffic, mostly) ----
		const [mDir, mKey] = [mainKey.slice(0, mainKey.indexOf('|')), mainKey.slice(mainKey.indexOf('|') + 1)];
		const main = ts.filter((t) => t.dir === mDir && t.stations.join('>') === mKey);
		const dur = (t: Trip) => t.arr[t.arr.length - 1] - t.dep[0];
		const byBand = BANDS.map((b, i) => main.filter((t) => t.days.some((d) => bandOf(d, t.dep[0]) === i)).map(dur));
		const mid = median(byBand[MIDDAY]);
		ro.pace = byBand.map((xs) => (mid && xs.length >= 2 ? Math.round((median(xs) / mid) * 100) / 100 : 1));
		out[sys.route(route)] = ro;
	}
}

const out: Record<string, RouteOut> = {};
const used: Record<string, Record<Day, string>> = {};
for (const f of FEEDS) {
	const i = f.lastIndexOf(':');
	await read(f.slice(0, i), f.slice(i + 1), out, used);
}
process.stdout.write(JSON.stringify({ v: 1, city: CITY, dates: used, bands: BANDS.map((b) => b.id), r: out }));
