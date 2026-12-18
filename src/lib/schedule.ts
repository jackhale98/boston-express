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
			/** Stopping orders, with seconds from the first stop to each, at weekday midday. */
			c: { s: string[]; t: number[] }[];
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
/** Make a city's schedule the one its routes are timed by (called wherever its network's graph is built). */
export function useSchedule(s: Schedule | undefined | null) {
	if (!s?.r) return;
	for (const [id, r] of Object.entries(s.r)) table.set(id, r);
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
	const h = hit.d.h[from];
	return h ? (h[band] ?? null) : null;
}

/** First and last departures (ms) of a route from a station toward another on the service day of a moment, or null if unknown or none. */
export function serviceSpan(routeId: string, from: string, to: string, now: number): { first: number; last: number } | null {
	const r = table.get(routeId);
	const hit = r && chainFor(r, from, to);
	const e = hit?.d.e[from];
	if (!e) return null;
	const { day, hour } = serviceClock(now);
	const k = SCHEDULE_DAYS.indexOf(day) * 2;
	if (e[k] < 0) return null;
	const midnight = now - hour * 3600_000; // the service day's midnight, an hour off on the two clock-change nights
	return { first: midnight + e[k] * 60_000, last: midnight + e[k + 1] * 60_000 };
}
