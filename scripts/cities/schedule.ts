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
//   bus       New York's buses as nyc-buses.ts wrote them out: lines "nyc:B-M15-SBS", stops already the network's
//
// Output (see src/lib/schedule.ts for the reader):
//   { v, city, dates: {weekday, saturday, sunday} (most lines'; each line is read from its own), days: {date: kind} (holidays), bands: [...],
//     r: { routeId: { pace: [per band], d: { "0": { c: [{ s: [stops], t: [seconds from the first], w: [trains per kind of day] }], h: { stop: [minutes between departures per band, 0 none] },
//                                                  e: { stop: [first, last] x weekday/saturday/sunday, minutes after the service day's midnight (past 1440 in the small hours),
//                                                       then Friday's [first, last] where Friday runs later into the night than other weekdays } } } } } },
//     on: [service dates, YYYY-MM-DD] }
// Each chain may also carry y: { date: [each train's departure from its first stop, minutes after that service
// day's midnight] } for the real dates in `on` (yesterday to the day after tomorrow, as of the build): the app
// times those days by their own trains, and the kinds of day above stand in for any other.
import { keepBus, nycBusId } from '../../src/lib/netbuild.ts';
import { BANDS, MIDDAY } from '../../src/lib/schedule.ts';
import { csv, stopTimes } from './gtfs.ts';

const [CITY, ...FEEDS] = process.argv.slice(2);
if (!CITY || !FEEDS.length) throw new Error('usage: schedule.ts <city> <gtfs dir>:<system> ...');

const DAYS = ['weekday', 'saturday', 'sunday'] as const;
type Day = (typeof DAYS)[number];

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

/** The last date a feed lists anything for (YYYYMMDD). */
function lastDate(cal: Record<string, string>[], dates: Record<string, string>[]): string {
	const ends = [...cal.map((c) => c.end_date), ...dates.filter((d) => d.exception_type === '1').map((d) => d.date)].filter(Boolean);
	return ends.reduce((a, b) => (b > a ? b : a), '');
}

/** How many weeks back from its end a feed is read for the days after it. */
const STAND_IN_WEEKS = 5;
/**
 * The date whose services stand in for one after the feed's end. New York's buses list one season at a time, and the
 * next can come out after the last has ended: until it does they go on as in their last weeks, not off the road. The
 * latest same day of the week, passing over holidays. How long that may go on is the check's to say (data-check.ts).
 */
function standIn(date: string, last: string, trips: (date: string) => number): string {
	if (!last || date <= last) return date;
	const weeks: string[] = [];
	for (let t = Date.parse(`${dash(date)}T12:00:00Z`); weeks.length < STAND_IN_WEEKS; t -= 7 * 86_400_000) if (ymd(new Date(t)) <= last) weeks.push(ymd(new Date(t)));
	const most = Math.max(...weeks.map(trips));
	return weeks.find((d) => trips(d) >= most * HOLIDAY_SHARE) ?? date;
}

/** The dates to look at: three weeks from today, each with its kind of day by the calendar. */
function windowDates(days = 21): { date: string; kind: Day | null; fri?: boolean }[] {
	const out: { date: string; kind: Day | null; fri?: boolean }[] = [];
	// SCHEDULE_TODAY (YYYY-MM-DD) fixes the start, for tests.
	const start = process.env.SCHEDULE_TODAY ? new Date(`${process.env.SCHEDULE_TODAY}T12:00:00Z`) : new Date();
	for (let i = 0; i < days; i++) {
		const d = new Date(start.getTime() + i * 86_400_000);
		const dow = d.getUTCDay();
		out.push({ date: ymd(d), kind: dow === 6 ? 'saturday' : dow === 0 ? 'sunday' : dow >= 2 && dow <= 4 ? 'weekday' : null, ...(dow === 5 ? { fri: true } : {}) });
	}
	return out;
}

/**
 * For each line and kind of day, the date to read it from: of the Tuesdays to Thursdays (or Saturdays, or
 * Sundays) in the next three weeks, the one on which the line makes the most station calls. A weekend when
 * part of the line is replaced by buses, or a holiday, makes fewer, so the line's usual service is the one
 * kept: each line on its own, since one line's diversion says nothing about another's.
 */
function pickDates(
	routes: string[],
	cands: { date: string; kind: Day | null; fri?: boolean }[],
	on: Map<string, Set<string>>,
	callsByRouteSvc: Map<string, Map<string, number>>
): Map<string, Partial<Record<Day | 'friday', string>>> {
	const out = new Map<string, Partial<Record<Day | 'friday', string>>>();
	for (const r of routes) {
		const bySvc = callsByRouteSvc.get(r) ?? new Map<string, number>();
		const pick: Partial<Record<Day | 'friday', string>> = {};
		const best: Record<Day | 'friday', number> = { weekday: 0, saturday: 0, sunday: 0, friday: 0 };
		for (const { date, kind, fri } of cands) {
			// Fridays are read only for how late they run (the MBTA runs about an hour later then).
			const k = fri ? 'friday' : kind;
			if (!k) continue;
			const n = [...(on.get(date) ?? [])].reduce((t, svc) => t + (bySvc.get(svc) ?? 0), 0);
			if (n > best[k]) {
				best[k] = n;
				pick[k] = date;
			}
		}
		out.set(r, pick);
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
	if (name === 'bus') return { route: nycBusId, stop: (id) => id, keepRoute: () => true };
	return {
		route: (id) => (ferry ? `nyc:${name}-${id}` : `nyc:CR-${name}${id}`),
		stop: (id) => `nyc:${name}${id}`,
		// NYC Ferry's feed also carries its Rockaway shuttle buses: boats only.
		keepRoute: (r) => !ferry || !r.route_type || r.route_type === '4' || r.route_type.startsWith('12')
	};
}

/**
 * The service day a departure belongs to and its time in it (seconds after that day's midnight, past 24 h in
 * the small hours). Some agencies list the small hours under the next calendar day (New York: 01:30 on
 * Sunday's schedule), others under the day before (Boston: 25:30 on Saturday's). Both count as the night before.
 */
function serviceOf(day: Day, s: number): { day: Day; s: number } {
	if (s < 4 * 3600) return { day: day === 'sunday' ? 'saturday' : 'weekday', s: s + 24 * 3600 };
	return { day, s };
}

/** How far ahead to look for holidays. */
const HOLIDAY_DAYS = 60;
/** A weekday with fewer than this share of a usual weekday's trips, and nearer a weekend day's, is a holiday. */
const HOLIDAY_SHARE = 0.86;
/** Per date, each feed's say on what kind of day it runs, weighted by its trips that day. */
const votes = new Map<string, Map<Day, number>>();
const naturalKind = (date: string): Day => {
	const dow = new Date(`${dash(date)}T12:00:00Z`).getUTCDay();
	return dow === 6 ? 'saturday' : dow === 0 ? 'sunday' : 'weekday';
};

/**
 * What kind of day each date of the window runs, by the services on it: a holiday runs the very services of
 * a usual Sunday (or Saturday), while a diversion only swaps a few, so dates are compared by the trips they
 * share with each kind's usual day, not by how many there are. A feed says nothing of the days after its end (`last`):
 * they only show its usual day of a kind that it has none of left.
 */
function voteHolidays(on: Map<string, Set<string>>, trips: Map<string, number>, last: string) {
	const weight = (xs: Iterable<string>) => [...xs].reduce((t, x) => t + (trips.get(x) ?? 0), 0);
	const keyOf = (set: Set<string>) => [...set].sort().join('|');
	const usual = {} as Record<Day, Set<string>>;
	for (const day of DAYS) {
		const count = new Map<string, { n: number; set: Set<string> }>();
		const all = [...on].filter(([date]) => naturalKind(date) === day);
		const own = all.filter(([date]) => date <= last);
		for (const [, set] of own.length ? own : all) {
			const k = keyOf(set);
			count.set(k, { n: (count.get(k)?.n ?? 0) + 1, set });
		}
		usual[day] = [...count.values()].sort((a, b) => b.n - a.n)[0]?.set ?? new Set();
	}
	for (const [date, set] of on) {
		const total = weight(set);
		if (!total || date > last) continue;
		const like = (day: Day) => {
			const both = [...set].filter((x) => usual[day].has(x));
			const all = new Set([...set, ...usual[day]]);
			return weight(both) / Math.max(1, weight(all));
		};
		const own = naturalKind(date);
		const best = DAYS.reduce((a, b) => (like(b) > like(a) ? b : a), own);
		// Some agencies (the MBTA, New York's buses) give holidays services of their own: then the trips run tell, a
		// weekday nearer a weekend day's count than its own. Christmas keeps up to 82% of a weekday's trips (the
		// Staten Island Ferry), a holiday the MBTA mostly works through 88%.
		const count = (day: Day) => weight(usual[day]);
		const nearest = DAYS.reduce((a, b) => (Math.abs(count(b) - total) < Math.abs(count(a) - total) ? b : a), own);
		const byCount = own === 'weekday' && nearest !== own && total < count('weekday') * HOLIDAY_SHARE;
		const kind = best !== own && like(best) >= 0.6 && like(own) < 0.4 ? best : byCount ? nearest : own;
		const v = votes.get(date) ?? votes.set(date, new Map()).get(date)!;
		v.set(kind, (v.get(kind) ?? 0) + total);
	}
}

type Chain = { s: string[]; t: number[]; w: number[]; x?: number[][]; y?: Record<string, number[]> };
type RouteOut = { pace: number[]; d: Record<string, { c: Chain[]; h: Record<string, number[]>; e: Record<string, number[]> }> };

/** The real service dates kept train by train (GTFS form, YYYYMMDD): yesterday, today and the next two. */
function realDates(): string[] {
	const start = process.env.SCHEDULE_TODAY ? new Date(`${process.env.SCHEDULE_TODAY}T12:00:00Z`) : new Date();
	return [-1, 0, 1, 2].map((k) => ymd(new Date(start.getTime() + k * 86_400_000)));
}
const REAL = realDates();

async function read(dir: string, sysName: string, out: Record<string, RouteOut>, used: Record<string, Record<Day, string>>) {
	const sys = system(sysName);
	const routes = csv(dir, 'routes.txt').filter(sys.keepRoute);
	const keptRoutes = new Set(routes.map((r) => r.route_id));
	// Railroads and boats run to the clock, train by train: they keep every train's departure, not just how often.
	const timed = new Set(routes.filter((r) => r.route_type === '2' || r.route_type === '4' || r.route_type.startsWith('12') || sysName === 'LI' || sysName === 'MN').map((r) => r.route_id));
	const cal = csv(dir, 'calendar.txt');
	const calDates = csv(dir, 'calendar_dates.txt');
	const trips = csv(dir, 'trips.txt').filter((t) => keptRoutes.has(t.route_id));
	// Every date of the window, with the services that run on it; and how many trips run each date (for holidays).
	const cands = windowDates(HOLIDAY_DAYS);
	const tripsBySvc = new Map<string, number>();
	for (const t of trips) tripsBySvc.set(t.service_id, (tripsBySvc.get(t.service_id) ?? 0) + 1);
	const last = lastDate(cal, calDates);
	const listed = (date: string) => [...servicesOn(cal, calDates, date)].reduce((t, svc) => t + (tripsBySvc.get(svc) ?? 0), 0);
	const readFrom = (date: string) => standIn(date, last, listed);
	const on = new Map(cands.map((c) => [c.date, servicesOn(cal, calDates, readFrom(c.date))]));
	voteHolidays(on, tripsBySvc, last);
	const pickFrom = cands.slice(0, 21);
	const wanted = new Set(pickFrom.flatMap((c) => (c.kind || c.fri ? [...on.get(c.date)!] : [])));
	// The real dates, and the calendar day after the last (some agencies list the small hours under it).
	const realOn = new Map([...REAL, ymd(new Date(new Date(`${dash(REAL.at(-1)!)}T12:00:00Z`).getTime() + 86_400_000))].map((d) => [d, servicesOn(cal, calDates, readFrom(d))]));
	for (const set of realOn.values()) for (const svc of set) wanted.add(svc);

	// Stations: a platform counts as its parent station, as in the game's network.
	const parentOf = new Map<string, string>();
	for (const s of csv(dir, 'stops.txt')) parentOf.set(s.stop_id, s.location_type === '1' ? s.stop_id : s.parent_station || s.stop_id);

	// Every trip that runs on any candidate date: the dates are chosen by what the trips really call at.
	const tripInfo = new Map(trips.map((t) => [t.trip_id, t]));
	const calls = new Map<string, { seq: number; stop: string; arr: number; dep: number }[]>();
	await stopTimes(dir, new Set(trips.filter((t) => wanted.has(t.service_id)).map((t) => t.trip_id)), (trip, seq, stop, arr, dep) => {
		(calls.get(trip) ?? calls.set(trip, []).get(trip)!).push({ seq, stop, arr, dep });
	});
	const callsByRouteSvc = new Map<string, Map<string, number>>();
	for (const [id, cs] of calls) {
		const t = tripInfo.get(id)!;
		const m = callsByRouteSvc.get(t.route_id) ?? callsByRouteSvc.set(t.route_id, new Map()).get(t.route_id)!;
		m.set(t.service_id, (m.get(t.service_id) ?? 0) + cs.length);
	}
	const picks = pickDates([...keptRoutes], pickFrom, on, callsByRouteSvc);
	// The dates most lines were read from, to say in the file which week it shows.
	const common = {} as Record<Day, string>;
	for (const day of DAYS) {
		const count = new Map<string, number>();
		for (const p of picks.values()) if (p[day]) count.set(p[day]!, (count.get(p[day]!) ?? 0) + 1);
		const top = [...count].sort((a, b) => b[1] - a[1])[0];
		if (top) common[day] = dash(readFrom(top[0]));
	}
	used[sysName] = common;
	// The days each trip counts for: those of its own line's chosen dates that it runs on.
	const tripDays = new Map<string, Day[]>();
	// And the trips that run on the line's chosen Friday, for how late Fridays go.
	const friday = new Set<string>();
	for (const t of trips) {
		const p = picks.get(t.route_id) ?? {};
		const ds = DAYS.filter((d) => p[d] && on.get(p[d]!)!.has(t.service_id));
		if (!calls.has(t.trip_id)) continue;
		if (ds.length) tripDays.set(t.trip_id, ds);
		if (p.friday && on.get(p.friday)!.has(t.service_id)) friday.add(t.trip_id);
	}
	// And the real dates each trip runs on, as service dates with its first departure in them.
	const realOf = new Map<string, { date: string; min: number }[]>();
	for (const t of trips) {
		const cs = calls.get(t.trip_id);
		if (!cs) continue;
		const first = Math.min(...cs.map((c) => c.dep));
		const got: { date: string; min: number }[] = [];
		for (const [date, set] of realOn) {
			if (!set.has(t.service_id)) continue;
			// The small hours listed under a calendar day belong to the service day before it.
			const night = first < 4 * 3600;
			const d = night ? ymd(new Date(new Date(`${dash(date)}T12:00:00Z`).getTime() - 86_400_000)) : date;
			if (REAL.includes(d)) got.push({ date: dash(d), min: Math.round((night ? first + 86_400 : first) / 60) });
		}
		if (got.length) realOf.set(t.trip_id, got);
	}
	for (const id of [...calls.keys()]) if (!tripDays.has(id) && !friday.has(id) && !realOf.has(id)) calls.delete(id);

	type Trip = { route: string; dir: string; stations: string[]; arr: number[]; dep: number[]; days: Day[]; fri: boolean; real?: { date: string; min: number }[] };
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
		list.push({ route: t.route_id, dir: t.direction_id || '0', stations, arr, dep, days: tripDays.get(id) ?? [], fri: friday.has(id), ...(realOf.has(id) ? { real: realOf.get(id) } : {}) });
	}

	// Some agencies list the small hours under the next calendar day (New York: 01:30 on Sunday's
	// schedule), others under the day before (Boston: 25:30 on Saturday's). Both count as the night before.
	const bandOf = (day: Day, s: number) => {
		const x = serviceOf(day, s);
		return BANDS.findIndex((b) => b.day === x.day && x.s >= b.from * 3600 && x.s < b.to * 3600);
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
				if (!t.days.length && !t.fri) continue; // only on a real date: kept below, train by train
				const k = t.stations.join('>');
				(groups.get(k) ?? groups.set(k, []).get(k)!).push(t);
			}
			const sorted = [...groups.entries()].sort((a, b) => b[1].length - a[1].length);
			const total = [...groups.values()].reduce((n, g) => n + g.length, 0);
			const c: Chain[] = [];
			const clock = timed.has(route);
			sorted.forEach(([k, g], i) => {
				// The usual stopping orders; a railroad's every one, since each train is kept to its time.
				if (!clock && i > 0 && (g.length < total * 0.04 || i >= 6)) return;
				if (g.length > mainCount) (mainCount = g.length), (mainKey = `${dir}|${k}`);
				const mid = g.filter((t) => t.days.includes('weekday') && bandOf('weekday', t.dep[0]) === MIDDAY);
				const use = mid.length >= 2 ? mid : g;
				const stations = g[0].stations;
				// w: how many of the line's trains run this way, so a branch's wait counts only its own trains.
				// Per kind of day (weekday, Saturday, Sunday): a pattern that runs only at weekends doesn't share weekday trains.
				const chain: Chain = {
					s: stations.map(sys.stop),
					t: stations.map((_, j) => median(use.map((t) => t.arr[j] - t.dep[0]))),
					w: DAYS.map((day) => g.filter((t) => t.days.includes(day)).length)
				};
				// Each train's departure from the first stop, minutes after the service day's midnight, per day.
				if (clock) chain.x = DAYS.map((day) => g.filter((t) => t.days.includes(day)).map((t) => Math.round(t.dep[0] / 60)).sort((a, b) => a - b));
				c.push(chain);
			});
			// ---- the real dates, train by train: each train under its own stopping order ----
			// A stopping order the usual days don't run (a diversion, a short turn) is added for the real dates
			// alone, if a railroad's or run by a few trains; a lone odd bus trip goes under nothing.
			const real = new Map<string, Trip[]>();
			for (const t of dts) if (t.real) (real.get(t.stations.join('>')) ?? real.set(t.stations.join('>'), []).get(t.stations.join('>'))!).push(t);
			for (const [k, g] of real) {
				const s = g[0].stations.map(sys.stop);
				let chain = c.find((x) => x.s.join('>') === s.join('>'));
				if (!chain && (clock || g.length >= 3)) {
					chain = { s, t: g[0].stations.map((_, j) => median(g.map((t) => t.arr[j] - t.dep[0]))), w: DAYS.map(() => 0) };
					c.push(chain);
				}
				if (!chain) continue;
				for (const t of g)
					for (const r of t.real!) {
						const y = (chain.y ??= {});
						(y[r.date] ??= []).push(r.min);
					}
				void k;
			}
			for (const x of c) if (x.y) for (const d of Object.keys(x.y)) x.y[d].sort((a, b) => a - b);
			// ---- how often it comes, and its first and last departures, at each station ----
			const h: Record<string, number[]> = {};
			const e: Record<string, number[]> = {};
			const times = new Map<string, number[][]>();
			const span = new Map<string, number[]>();
			for (const t of dts) {
				if (!t.days.length && !t.fri) continue; // a real date's train alone: it's in y, not the usual week
				t.stations.forEach((st, j) => {
					if (j === t.stations.length - 1) return; // nothing leaves from the end of the line
					const tb = times.get(st) ?? times.set(st, BANDS.map(() => [])).get(st)!;
					const sp = span.get(st) ?? span.set(st, [...DAYS, 'friday'].flatMap(() => [Infinity, -Infinity])).get(st)!;
					// Friday's own service day: its departures from 4 am on, past midnight included (Boston lists
					// them as 25:xx under Friday). Small hours listed under the Friday itself are Thursday night's.
					if (t.fri && t.dep[j] >= 4 * 3600) {
						sp[6] = Math.min(sp[6], t.dep[j]);
						sp[7] = Math.max(sp[7], t.dep[j]);
					}
					for (const day of t.days) {
						const b = bandOf(day, t.dep[j]);
						if (b >= 0) tb[b].push(t.dep[j]);
						// First and last by service day (4 am to 4 am), as the game reads them: a train in the small
						// hours closes the evening before, wherever the agency lists it.
						const { day: sday, s: sec } = serviceOf(day, t.dep[j]);
						const k = DAYS.indexOf(sday) * 2;
						sp[k] = Math.min(sp[k], sec);
						sp[k + 1] = Math.max(sp[k + 1], sec);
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
				const mins = span.get(st)!.map((x) => (Number.isFinite(x) ? Math.round(x / 60) : -1));
				// Friday's pair only where it runs later than the other weekdays: otherwise a Friday is a weekday.
				e[sys.stop(st)] = mins[7] > mins[1] + 5 ? mins : mins.slice(0, 6);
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

/**
 * Dates that run another kind of day's timetable (Christmas on Sunday service): when most of the feeds' trips say
 * it isn't its own kind of day, the kind most of those say (some may run a Saturday's and some a Sunday's).
 */
function holidays(): Record<string, Day> {
	const out: Record<string, Day> = {};
	for (const [date, v] of votes) {
		const total = [...v.values()].reduce((a, b) => a + b, 0);
		const own = naturalKind(date);
		const others = [...v].filter(([k]) => k !== own).sort((a, b) => b[1] - a[1]);
		if (others.length && total - (v.get(own) ?? 0) > total / 2) out[dash(date)] = others[0][0];
	}
	return out;
}

/**
 * A check before the file is written: a rapid transit line that runs on a kind of day should call at most
 * of the stations it serves on weekdays. If not, the dates read caught a diversion or a fault in the feed:
 * fail, so CI keeps the last good timetable rather than teach the game the line is closed.
 */
function sanity(out: Record<string, RouteOut>, strict: (route: string) => boolean): string[] {
	const problems: string[] = [];
	for (const [route, ro] of Object.entries(out)) {
		if (!strict(route)) continue;
		for (const [dir, d] of Object.entries(ro.d)) {
			const stations = Object.entries(d.e);
			const weekday = stations.filter(([, e]) => e[0] >= 0);
			if (weekday.length < 3) continue;
			for (const [k, day] of [[1, 'Saturday'], [2, 'Sunday']] as const) {
				const runs = stations.filter(([, e]) => e[k * 2] >= 0).length;
				if (runs && runs < weekday.length * 0.6) problems.push(`${route} direction ${dir}: ${runs} of ${weekday.length} stations on ${day}`);
			}
		}
	}
	return problems;
}

const out: Record<string, RouteOut> = {};
const used: Record<string, Record<Day, string>> = {};
const rapid = new Set<string>();
for (const f of FEEDS) {
	const i = f.lastIndexOf(':');
	const dir = f.slice(0, i);
	const name = f.slice(i + 1);
	await read(dir, name, out, used);
	// Boston's subway and streetcars are checked strictly; elsewhere lines change at weekends by design (New York's B and W).
	if (name === 'mbta') for (const r of csv(dir, 'routes.txt')) if (r.route_type === '0' || r.route_type === '1') rapid.add(r.route_id);
}
const problems = sanity(out, (r) => rapid.has(r));
if (problems.length) {
	process.stderr.write(`The timetable looks wrong:\n  ${problems.join('\n  ')}\n`);
	process.exit(1);
}
process.stdout.write(JSON.stringify({ v: 1, city: CITY, dates: used, days: holidays(), bands: BANDS.map((b) => b.id), on: REAL.map(dash), r: out }));
