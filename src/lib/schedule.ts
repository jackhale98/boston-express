// The real timetable, as the game reads it: how long a line takes between two stations, how often it leaves
// a station at a given time of the week, and when its first and last trains go. Built in CI from the
// agencies' GTFS by scripts/cities/schedule.ts into static/data/cities/<city>/schedule.json, which the app
// and the Dispatcher both load with the network, so they always time trips the same way.
//
// Lookups go by route id, which is unique across cities ("Red", "nyc:A"), so the schedules of every city
// loaded sit in one table. Where a schedule has nothing (a new line, an old save), callers fall back to the
// rule-of-thumb times they used before.

/** The parts of the week timed separately. Hours run past midnight (26 = 2 am) within a service day. */
export const BANDS = [
	{ id: 'weekday early', day: 'weekday', from: 4, to: 7 },
	{ id: 'weekday morning rush', day: 'weekday', from: 7, to: 9.5 },
	{ id: 'weekday midday', day: 'weekday', from: 9.5, to: 15.5 },
	{ id: 'weekday evening rush', day: 'weekday', from: 15.5, to: 18.5 },
	{ id: 'weekday evening', day: 'weekday', from: 18.5, to: 22 },
	{ id: 'weekday night', day: 'weekday', from: 22, to: 26 },
	{ id: 'saturday', day: 'saturday', from: 4, to: 22 },
	{ id: 'saturday night', day: 'saturday', from: 22, to: 26 },
	{ id: 'sunday', day: 'sunday', from: 4, to: 22 },
	{ id: 'sunday night', day: 'sunday', from: 22, to: 26 }
] as const;
export const MIDDAY = 2;
export const SCHEDULE_DAYS = ['weekday', 'saturday', 'sunday'] as const;

export interface RouteSchedule {
	/** How long trips take in each band against a weekday midday (1.2 = a fifth slower). */
	pace: number[];
	/** Per direction ("0", "1"). */
	d: Record<
		string,
		{
			/**
			 * Stopping orders, with seconds from the first stop to each, at weekday midday. Railroads and boats
			 * also list each train's departure from the first stop (x: weekday, saturday, sunday; minutes after
			 * the service day's midnight), since they run to the clock, not every few minutes.
			 */
			c: { s: string[]; t: number[]; w?: number; x?: number[][] }[];
			/** Minutes between departures from each station, per band; 0 when nothing leaves then. */
			h: Record<string, number[]>;
			/** First and last departures from each station, minutes after the service day's midnight (may pass 1440): weekday, saturday, sunday; -1 when none. */
			e: Record<string, number[]>;
		}
	>;
}
export interface Schedule {
	v: number;
	city: string;
	dates: Record<string, Record<string, string>>;
	bands: string[];
	r: Record<string, RouteSchedule>;
}

const table = new Map<string, RouteSchedule>();
const mapped = new WeakMap<Schedule, Schedule>();
/**
 * The schedule with each stop named as the network names it: the timetable lists every bus stop by its own
 * id, while the network snaps a bus stop to the station it serves (Boston's 66 stops at "1357", which the
 * network calls Roxbury Crossing). Where two stops land on one station, the first one counts.
 */
export function atStations(s: Schedule, toStation?: Record<string, string>): Schedule {
	if (!toStation) return s;
	const hit = mapped.get(s);
	if (hit) return hit;
	const at = (id: string) => toStation[id] ?? id;
	const keyed = <T,>(o: Record<string, T>) => {
		const out: Record<string, T> = {};
		for (const [k, v] of Object.entries(o)) if (!(at(k) in out)) out[at(k)] = v;
		return out;
	};
	const r: Record<string, RouteSchedule> = {};
	for (const [id, rs] of Object.entries(s.r)) {
		const d: RouteSchedule['d'] = {};
		for (const [dir, x] of Object.entries(rs.d)) d[dir] = { c: x.c.map((c) => ({ ...c, s: c.s.map(at) })), h: keyed(x.h), e: keyed(x.e) };
		r[id] = { ...rs, d };
	}
	const out = { ...s, r };
	mapped.set(s, out);
	return out;
}
/** Make a city's schedule the one its routes are timed by (called wherever its network's graph is built). */
export function useSchedule(s: Schedule | undefined | null, toStation?: Record<string, string>) {
	if (!s?.r) return;
	for (const [id, r] of Object.entries(atStations(s, toStation).r)) table.set(id, r);
}
/** For tests: forget every schedule. */
export function clearSchedules() {
	table.clear();
}
export const routeSchedule = (routeId: string) => table.get(routeId);

/** The service day and hour of a moment in Eastern time: before 4 am still counts as the night before. */
function serviceClock(now: number): { day: (typeof SCHEDULE_DAYS)[number]; hour: number } {
	const parts = new Intl.DateTimeFormat('en-US', { timeZone: 'America/New_York', weekday: 'short', hour: 'numeric', minute: 'numeric', hourCycle: 'h23' }).formatToParts(new Date(now));
	const get = (t: string) => parts.find((p) => p.type === t)?.value ?? '';
	let hour = Number(get('hour')) + Number(get('minute')) / 60;
	let wd = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'].indexOf(get('weekday'));
	if (hour < 4) {
		hour += 24;
		wd = (wd + 6) % 7;
	}
	return { day: wd === 0 ? 'sunday' : wd === 6 ? 'saturday' : 'weekday', hour };
}

/** Which band a moment falls in. */
export function bandAt(now: number): number {
	const { day, hour } = serviceClock(now);
	const i = BANDS.findIndex((b) => b.day === day && hour >= b.from && hour < b.to);
	return i >= 0 ? i : MIDDAY;
}

/** The direction and stopping order in which a route runs from one station to another, if it does. */
function chainFor(r: RouteSchedule, from: string, to: string) {
	for (const [dir, d] of Object.entries(r.d)) {
		for (const c of d.c) {
			const i = c.s.indexOf(from);
			if (i < 0) continue;
			const j = c.s.indexOf(to, i + 1);
			if (j > i) return { dir, d, c, i, j };
		}
	}
	return null;
}

/** Minutes a route takes from one station to another by the timetable, in a band (weekday midday if none); null if it doesn't list that run. */
export function runMinutes(routeId: string, from: string, to: string, band?: number): number | null {
	const r = table.get(routeId);
	const hit = r && chainFor(r, from, to);
	if (!hit) return null;
	const pace = band === undefined ? 1 : r!.pace[band] || 1;
	return ((hit.c.t[hit.j] - hit.c.t[hit.i]) / 60) * pace;
}

/** Minutes between a route's departures from a station toward another, in a band: 0 when none leave then, null if unknown. */
export function headway(routeId: string, from: string, to: string, band: number): number | null {
	const r = table.get(routeId);
	const hit = r && chainFor(r, from, to);
	if (!hit) return null;
	const h = hit.d.h[from]?.[band];
	if (h === undefined || h === null) return null;
	if (!h) return 0;
	// Of the trains leaving this station this way, the share that goes on to the other: on a branching line,
	// only the branch's own trains count. (Stopping orders the timetable left out count as going everywhere.)
	let all = 0;
	let going = 0;
	for (const c of hit.d.c) {
		const i = c.s.indexOf(from);
		if (i < 0 || i === c.s.length - 1) continue;
		const w = c.w ?? 1;
		all += w;
		if (c.s.indexOf(to, i + 1) > i) going += w;
	}
	return all && going ? h * (all / going) : h;
}

/** Midnight (Eastern) of the calendar day a moment falls on, and that day's kind. */
function calendarDay(at: number): { midnight: number; day: (typeof SCHEDULE_DAYS)[number] } {
	const parts = new Intl.DateTimeFormat('en-US', { timeZone: 'America/New_York', weekday: 'short', hour: 'numeric', minute: 'numeric', second: 'numeric', hourCycle: 'h23' }).formatToParts(new Date(at));
	const get = (t: string) => Number(parts.find((p) => p.type === t)?.value ?? 0);
	const wd = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'].indexOf(parts.find((p) => p.type === 'weekday')?.value ?? '');
	const midnight = at - ((get('hour') * 60 + get('minute')) * 60 + get('second')) * 1000 - (at % 1000);
	return { midnight, day: wd === 0 ? 'sunday' : wd === 6 ? 'saturday' : 'weekday' };
}

/**
 * When a route leaves a station toward another, as spans of real time: each calendar day's first to last
 * departure around a moment (a day's last may run past midnight; a day's first may be in its small hours).
 */
function spansAround(routeId: string, from: string, to: string, at: number): { first: number; last: number }[] {
	const r = table.get(routeId);
	const hit = r && chainFor(r, from, to);
	const e = hit?.d.e[from];
	if (!e) return [];
	const out: { first: number; last: number }[] = [];
	const { midnight } = calendarDay(at);
	for (let k = -1; k <= 3; k++) {
		const d = calendarDay(midnight + (24 * k + 12) * 3600_000);
		const i = SCHEDULE_DAYS.indexOf(d.day) * 2;
		if (e[i] < 0) continue;
		out.push({ first: d.midnight + e[i] * 60_000, last: d.midnight + e[i + 1] * 60_000 });
	}
	return out.sort((a, b) => a.first - b.first);
}

/** First and last departures (ms) of the stretch of service around a moment: null if unknown or none near. */
export function serviceSpan(routeId: string, from: string, to: string, now: number): { first: number; last: number } | null {
	const r = running(routeId, from, to, now);
	if (!r) return null;
	if (!r.open) return null;
	const spans = spansAround(routeId, from, to, now);
	const first = Math.min(...spans.filter((s) => s.first <= now).map((s) => s.first));
	return { first, last: r.last };
}

/** The service day a moment belongs to (before 4 am, the day before): its kind and its midnight. */
function serviceDay(now: number): { day: (typeof SCHEDULE_DAYS)[number]; midnight: number } {
	const { day, hour } = serviceClock(now);
	return { day, midnight: now - hour * 3600_000 };
}

/**
 * The next scheduled train of a route that runs to the clock (Commuter Rail, boats) from a station toward
 * another, leaving at or after a moment: when it leaves and when it gets in. Looks into the next service
 * day when today's last has gone. Null where the route isn't kept train by train, or runs no such train.
 */
export function nextTrain(routeId: string, from: string, to: string, at: number): { dep: number; arr: number } | null {
	const r = table.get(routeId);
	if (!r) return null;
	const today = serviceDay(at);
	const days = [today, serviceDay(today.midnight + 36 * 3600_000)];
	let best: { dep: number; arr: number } | null = null;
	for (const d of Object.values(r.d)) {
		for (const c of d.c) {
			if (!c.x) continue;
			const i = c.s.indexOf(from);
			if (i < 0) continue;
			const j = c.s.indexOf(to, i + 1);
			if (j < 0) continue;
			for (const sd of days) {
				const starts = c.x[SCHEDULE_DAYS.indexOf(sd.day)] ?? [];
				for (const start of starts) {
					const dep = sd.midnight + start * 60_000 + c.t[i] * 1000;
					if (dep < at) continue;
					if (!best || dep < best.dep) best = { dep, arr: sd.midnight + start * 60_000 + c.t[j] * 1000 };
					break; // starts are in order: the first that hasn't gone is this pattern's next
				}
				if (best && best.dep < sd.midnight + 30 * 3600_000) break;
			}
		}
	}
	return best;
}

/**
 * Whether a route is running from a station toward another at a moment, by the timetable: if it is, when
 * its last departure tonight leaves; if not, when its first one leaves again. Null when unknown.
 */
export function running(routeId: string, from: string, to: string, at: number): { open: true; last: number } | { open: false; resumes: number } | null {
	const r = table.get(routeId);
	const hit = r && chainFor(r, from, to);
	if (!hit?.d.e[from]) return null; // no first and last trains listed here
	const spans = spansAround(routeId, from, to, at);
	if (!spans.length) return { open: false, resumes: at + 24 * 3600_000 }; // nothing for days: as good as closed
	// Days whose service runs into the next (all night, or a gap of under an hour) count as one stretch.
	const merged: { first: number; last: number }[] = [];
	for (const s of spans) {
		const prev = merged.at(-1);
		if (prev && s.first <= prev.last + 60 * 60_000) prev.last = Math.max(prev.last, s.last);
		else merged.push({ ...s });
	}
	const now = merged.find((s) => at >= s.first - 30 * 60_000 && at <= s.last);
	if (now) return { open: true, last: now.last };
	const next = merged.find((s) => s.first > at);
	return { open: false, resumes: next ? next.first : at + 24 * 3600_000 };
}
