// The real timetable, as the game reads it: how long a line takes between two stations, how often it leaves
// a station at a given time of the week, and when its first and last trains go. Built in CI from the
// agencies' GTFS by scripts/cities/schedule.ts into static/data/cities/<city>/schedule.json, which the app
// and the Dispatcher both load with the network, so they always time trips the same way.
//
// Lookups go by route id, which is unique across cities ("Red", "nyc:A"), so the schedules of every city
// loaded sit in one table. Where a schedule has nothing (a new line, an old save), callers fall back to the
// rule-of-thumb times they used before.

/** The parts of the week timed separately. Hours run past midnight (26 = 2 am) within a service day, which ends at 4 am. */
export const BANDS = [
	{ id: 'weekday early', day: 'weekday', from: 4, to: 7 },
	{ id: 'weekday morning rush', day: 'weekday', from: 7, to: 9.5 },
	{ id: 'weekday midday', day: 'weekday', from: 9.5, to: 15.5 },
	{ id: 'weekday evening rush', day: 'weekday', from: 15.5, to: 18.5 },
	{ id: 'weekday evening', day: 'weekday', from: 18.5, to: 22 },
	{ id: 'weekday night', day: 'weekday', from: 22, to: 28 },
	{ id: 'saturday', day: 'saturday', from: 4, to: 22 },
	{ id: 'saturday night', day: 'saturday', from: 22, to: 28 },
	{ id: 'sunday', day: 'sunday', from: 4, to: 22 },
	{ id: 'sunday night', day: 'sunday', from: 22, to: 28 }
] as const;
export const MIDDAY = 2;
export const SCHEDULE_DAYS = ['weekday', 'saturday', 'sunday'] as const;

export interface RouteSchedule {
	/** How long trips take in each band against a weekday midday (1.2 = a fifth slower), by the timetable. */
	pace: number[];
	/** The real dates this route's trains are listed for (the schedule's `on`, copied here as it's loaded). */
	on?: string[];
	/**
	 * How much longer trips really take than the timetable says, per band (1.15 = 15% longer), measured from
	 * the trips the Dispatcher recorded (scripts/cities/measured-pace.ts). Absent where too few were seen.
	 */
	m?: number[];
	/** Per direction ("0", "1"). */
	d: Record<
		string,
		{
			/**
			 * Stopping orders, with seconds from the first stop to each, at weekday midday. Railroads and boats
			 * also list each train's departure from the first stop (x: weekday, saturday, sunday; minutes after
			 * the service day's midnight), since they run to the clock, not every few minutes.
			 */
			/** w: how many of the line's trains run this way, per kind of day (older files: one count). */
			c: { s: string[]; t: number[]; w?: number | number[]; x?: number[][]; y?: Record<string, number[]> }[];
			/** Minutes between departures from each station, per band; 0 when nothing leaves then. */
			h: Record<string, number[]>;
			/** First and last departures from each station, minutes after the service day's midnight (may pass 1440): weekday, saturday, sunday, then Friday where it runs later than other weekdays; -1 when none. */
			e: Record<string, number[]>;
		}
	>;
}
export interface Schedule {
	v: number;
	city: string;
	dates: Record<string, Record<string, string>>;
	/** Dates (YYYY-MM-DD) that run another kind of day's timetable: a weekday holiday on Sunday service. */
	days?: Record<string, (typeof SCHEDULE_DAYS)[number]>;
	bands: string[];
	r: Record<string, RouteSchedule>;
	/**
	 * Real service dates (YYYY-MM-DD) timed train by train: each stopping order's y[date] lists every train's
	 * departure from its first stop that day, minutes after the service day's midnight. On these dates a route
	 * is timed by its own trains (none listed: it doesn't run); on any other, by the kinds of day.
	 */
	on?: string[];
}

// ---------- local time ----------
// Every city's timetable runs on its own clock. Boston's and New York's are both Eastern; a city pack names its
// zone (CityPack.timezone) and meta.ts registers each one here, so a schedule is read in its own city's time. The
// zone's name also keeps the city's calendar of holidays, so no two cities may share one.

/** The zone of the first city (Boston): what a moment is read in where nothing names a city. */
export const DEFAULT_ZONE = 'America/New_York';
const cityZones = new Map<string, string>();
/** A city's time zone, by its id (registered from its pack). */
export function setCityZone(city: string, zone: string) {
	cityZones.set(city, zone);
}
export const zoneOfCity = (city: string | undefined) => (city && cityZones.get(city)) || DEFAULT_ZONE;
/** Each loaded route's zone: its schedule's city's. */
const routeZones = new Map<string, string>();
export const zoneOf = (routeId: string) => routeZones.get(routeId) ?? DEFAULT_ZONE;

/** Each city's holidays by date, from its schedule, under its zone: on Martin Luther King Day New York runs Saturday's trains and Boston doesn't. */
const holidays = new Map<string, Map<string, (typeof SCHEDULE_DAYS)[number]>>();
const KINDS = ['sunday', 'weekday', 'weekday', 'weekday', 'weekday', 'weekday', 'saturday'] as const;
/**
 * The holidays every agency in the game runs Sunday service on: New Year's Day, Memorial Day, Independence Day,
 * Labor Day, Thanksgiving and Christmas. Known here as well as from the timetables, so a build that misses one, or
 * looks too short a way ahead, can't make Christmas morning a rush hour.
 */
export function sundayHoliday(date: string): boolean {
	const md = date.slice(5);
	if (md === '01-01' || md === '07-04' || md === '12-25') return true;
	const [month, day] = md.split('-').map(Number);
	const wd = new Date(`${date}T12:00:00Z`).getUTCDay();
	if (wd === 1) return (month === 5 && day > 24) || (month === 9 && day <= 7);
	return wd === 4 && month === 11 && day >= 22 && day <= 28;
}
/** A calendar date's kind of day in a city (by its zone): its timetable's, a holiday's where the agency runs another one. */
function kindOf(date: string, wd: number, zone: string): (typeof SCHEDULE_DAYS)[number] {
	return holidays.get(zone)?.get(date) ?? (sundayHoliday(date) ? 'sunday' : KINDS[wd]);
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
	const zone = zoneOfCity(s.city);
	for (const [id, r] of Object.entries(atStations(s, toStation).r)) {
		table.set(id, s.on ? { ...r, on: s.on } : r);
		routeZones.set(id, zone);
	}
	holidays.set(zone, new Map(Object.entries(s.days ?? {})));
	forgetLookups();
}
let epoch = 0;
/** Bumped whenever the timetables (or holidays) change, for lookups remembered elsewhere (routing.ts). */
export const scheduleEpoch = () => epoch;
/**
 * Everything looked up from the timetables is remembered, since a card plays each trip out hundreds of times; all of
 * it is forgotten whenever a timetable (or the holidays) is loaded, even the same one again.
 */
function forgetLookups() {
	epoch++;
	departures.clear();
	clockMemo.clear();
	bandMemo.clear();
	dayMemo.clear();
	spanMemo.clear();
	callsMemo.clear();
	ordered = new WeakMap();
	onSets = new WeakMap();
	medians = new WeakMap();
	chains = new WeakMap();
	chainDepartures = new WeakMap();
	chainSpans = new WeakMap();
	bandHeadways = new WeakMap();
	clockRoutes = new WeakMap();
}
/** For tests: forget every schedule. */
export function clearSchedules() {
	table.clear();
	routeZones.clear();
	holidays.clear();
	forgetLookups();
}
export const routeSchedule = (routeId: string) => table.get(routeId);

/**
 * Lookups the same for every moment of a minute in a zone, remembered by zone and minute (forgotten past a few
 * thousand minutes, or when the timetables change).
 */
class MinuteMemo<T> {
	private zones = new Map<string, Map<number, T>>();
	get(zone: string, minute: number): T | undefined {
		return this.zones.get(zone)?.get(minute);
	}
	set(zone: string, minute: number, x: T) {
		let m = this.zones.get(zone);
		if (!m) this.zones.set(zone, (m = new Map()));
		if (m.size > 4000) m.clear();
		m.set(minute, x);
	}
	clear() {
		this.zones.clear();
	}
}

/** The service day and hour of a moment in a zone's local time: before 4 am still counts as the night before. */
// The clock is asked the same minute thousands of times while routes are searched and trips played out.
const clockMemo = new MinuteMemo<{ day: (typeof SCHEDULE_DAYS)[number]; hour: number; date: string }>();
function serviceClock(now: number, zone = DEFAULT_ZONE): { day: (typeof SCHEDULE_DAYS)[number]; hour: number; date: string } {
	const minute = Math.floor(now / 60_000);
	const c = clockAt(minute, zone);
	return { ...c, hour: c.hour + (now - minute * 60_000) / 3600_000 };
}
/** The service clock at the start of a minute (shared: not to be changed). */
function clockAt(minute: number, zone: string): { day: (typeof SCHEDULE_DAYS)[number]; hour: number; date: string } {
	let c = clockMemo.get(zone, minute);
	if (!c) clockMemo.set(zone, minute, (c = serviceClockOf(minute * 60_000, zone)));
	return c;
}
function serviceClockOf(now: number, zone: string): { day: (typeof SCHEDULE_DAYS)[number]; hour: number; date: string } {
	let hour = localHour(now, zone);
	// Before 4 am: the service day that began the morning before.
	const at = hour < 4 ? now - 12 * 3600_000 : now;
	if (hour < 4) hour += 24;
	const { date, wd } = localDate(at, zone);
	return { day: kindOf(date, wd, zone), hour, date };
}

// ---------- real dates, train by train ----------

/** Is this route's every train listed for a service date? Then that day goes by them alone. */
let onSets = new WeakMap<string[], Set<string>>();
function covers(r: RouteSchedule | undefined, date: string): boolean {
	const on = r?.on;
	if (!on) return false;
	let set = onSets.get(on);
	if (!set) onSets.set(on, (set = new Set(on)));
	return set.has(date);
}
/** departuresOn, for the stopping order that serves the two stations (which stands for them): remembered by it. */
let chainDepartures = new WeakMap<Chain, Map<string, number[]>>();
function departuresBy(hit: Chain, routeId: string, from: string, to: string, date: string): number[] {
	let m = chainDepartures.get(hit);
	if (!m) chainDepartures.set(hit, (m = new Map()));
	let deps = m.get(date);
	if (!deps) m.set(date, (deps = departuresOn(routeId, from, to, date)));
	return deps;
}
/** Departures (minutes after the service day's midnight, in order) from one station toward another on a real date. */
const departures = new Map<string, number[]>();
function departuresOn(routeId: string, from: string, to: string, date: string): number[] {
	const key = `${routeId}|${from}|${to}|${date}`;
	let out = departures.get(key);
	if (out) return out;
	out = [];
	const r = table.get(routeId);
	for (const d of Object.values(r?.d ?? {}))
		for (const c of d.c) {
			const i = c.s.indexOf(from);
			if (i < 0 || c.s.indexOf(to, i + 1) < 0) continue;
			for (const start of c.y?.[date] ?? []) out.push(start + c.t[i] / 60);
		}
	out.sort((a, b) => a - b);
	if (departures.size > 4000) departures.clear();
	departures.set(key, out);
	return out;
}
/**
 * How often a route leaves a station toward another around a moment, from that day's own trains: the usual gap
 * between those leaving from half an hour before to an hour and a half after; 0 when none is left that day;
 * null when the day isn't listed train by train.
 */
function realHeadway(routeId: string, from: string, to: string, at: number, hit?: Chain): number | null {
	const r = table.get(routeId);
	const minute = Math.floor(at / 60_000);
	const clock = clockAt(minute, zoneOf(routeId));
	const { date } = clock;
	if (!covers(r, date)) return null;
	const deps = hit ? departuresBy(hit, routeId, from, to, date) : departuresOn(routeId, from, to, date);
	const m = (clock.hour + (at - minute * 60_000) / 3600_000) * 60;
	// The departures are in order: the next, and those in the window, found by halving.
	const k = firstFrom(deps, (x) => x >= m);
	if (k === deps.length) return 0;
	const next = deps[k];
	const lo = firstFrom(deps, (x) => x >= m - 30);
	const hi = firstFrom(deps, (x) => x > m + 90);
	if (hi - lo >= 2) {
		const g = medianGap(deps, lo, hi);
		// The gap the cargo actually waits through, if the next train is further off than the usual.
		return Math.max(g, (next - m) / 0.6);
	}
	// A lone train in the window (late at night, a sparse line): the wait is until it.
	return Math.max(1, (next - m) / 0.6);
}
/** The first index of an ordered list from which a test holds (it holds for every later one too); the length if none. */
function firstFrom(xs: number[], ok: (x: number) => boolean): number {
	let a = 0;
	let b = xs.length;
	while (a < b) {
		const mid = (a + b) >> 1;
		if (ok(xs[mid])) b = mid;
		else a = mid + 1;
	}
	return a;
}
/** The usual (median, the lower of two) gap between departures lo to hi (exclusive), remembered per list. */
let medians = new WeakMap<number[], Map<number, number>>();
function medianGap(deps: number[], lo: number, hi: number): number {
	let m = medians.get(deps);
	if (!m) medians.set(deps, (m = new Map()));
	const key = lo * 65_536 + hi;
	let g = m.get(key);
	if (g === undefined) {
		const gaps: number[] = [];
		for (let i = lo + 1; i < hi; i++) gaps.push(deps[i] - deps[i - 1]);
		gaps.sort((a, b) => a - b);
		m.set(key, (g = gaps[Math.floor((gaps.length - 1) / 2)]));
	}
	return g;
}

const parts = new Map<string, Intl.DateTimeFormat>();
const offsets = new Map<string, number>();
/**
 * How far a zone's clock is ahead of UTC at a moment, ms. Asking Intl is slow and the gauge asks thousands of
 * times a card, so it is asked once per zone and quarter hour: every zone changes its clocks on a quarter hour.
 */
export function zoneOffset(at: number, zone: string): number {
	const k = `${zone}|${Math.floor(at / 900_000)}`;
	let off = offsets.get(k);
	if (off === undefined) {
		const f = parts.get(zone) ?? parts.set(zone, new Intl.DateTimeFormat('en-US', { timeZone: zone, year: 'numeric', month: 'numeric', day: 'numeric', hour: 'numeric', minute: 'numeric', second: 'numeric', hourCycle: 'h23' })).get(zone)!;
		const p = f.formatToParts(new Date(at));
		const get = (t: string) => Number(p.find((x) => x.type === t)?.value ?? 0);
		const sec = Math.floor(at / 1000) * 1000;
		off = Date.UTC(get('year'), get('month') - 1, get('day'), get('hour'), get('minute'), get('second')) - sec;
		if (offsets.size > 4000) offsets.clear();
		offsets.set(k, off);
	}
	return off;
}
/** The local hour of a moment in a zone, with minutes and seconds as a fraction. */
export function localHour(at: number, zone: string): number {
	const d = new Date(at + zoneOffset(at, zone));
	return d.getUTCHours() + d.getUTCMinutes() / 60 + d.getUTCSeconds() / 3600;
}
/** The local calendar date (YYYY-MM-DD) of a moment in a zone, and its day of the week (0 = Sunday). */
function localDate(at: number, zone: string): { date: string; wd: number } {
	const d = new Date(at + zoneOffset(at, zone));
	return { date: d.toISOString().slice(0, 10), wd: d.getUTCDay() };
}

/**
 * Which band a moment falls in, by a zone's local time (Boston's when none is named). Bands begin and end on whole
 * minutes, so a minute's band is its first moment's: remembered per minute.
 */
const bandMemo = new MinuteMemo<number>();
export function bandAt(now: number, zone = DEFAULT_ZONE): number {
	const minute = Math.floor(now / 60_000);
	let i = bandMemo.get(zone, minute);
	if (i === undefined) {
		const { day, hour } = serviceClock(now, zone);
		i = BANDS.findIndex((b) => b.day === day && hour >= b.from && hour < b.to);
		if (i < 0) i = MIDDAY;
		bandMemo.set(zone, minute, i);
	}
	return i;
}

/** The direction and stopping order in which a route runs from one station to another, if it does (remembered). */
type Chain = { dir: string; d: RouteSchedule['d'][string]; c: RouteSchedule['d'][string]['c'][number]; i: number; j: number };
let chains = new WeakMap<RouteSchedule, Map<string, Map<string, Chain | null>>>();
function chainFor(r: RouteSchedule, from: string, to: string, only?: string): Chain | null {
	let m = chains.get(r);
	if (!m) chains.set(r, (m = new Map()));
	const a = only === undefined ? from : `${from}|${only}`;
	let tos = m.get(a);
	if (!tos) m.set(a, (tos = new Map()));
	let hit = tos.get(to);
	if (hit === undefined) tos.set(to, (hit = findChain(r, from, to, only)));
	return hit;
}
function findChain(r: RouteSchedule, from: string, to: string, only?: string): Chain | null {
	for (const [dir, d] of Object.entries(r.d)) {
		if (only !== undefined && dir !== only) continue;
		for (const c of d.c) {
			const i = c.s.indexOf(from);
			if (i < 0) continue;
			const j = c.s.indexOf(to, i + 1);
			if (j > i) return { dir, d, c, i, j };
		}
	}
	return null;
}

/** Minutes a route takes from one station to another by the timetable, in a band (weekday midday if none); null if it doesn't list
 * that run (in the given direction, if one is given). */
export function runMinutes(routeId: string, from: string, to: string, band?: number, dir?: number | string): number | null {
	const r = table.get(routeId);
	const hit = r && chainFor(r, from, to, dir === undefined ? undefined : String(dir));
	if (!hit) return null;
	const pace = band === undefined ? 1 : r!.pace[band] || 1;
	return ((hit.c.t[hit.j] - hit.c.t[hit.i]) / 60) * pace;
}

/** How much longer a route's trips really run than its timetable in a band (weekday midday if none): 1 where not measured. */
export function measured(routeId: string, band = MIDDAY): number {
	return table.get(routeId)?.m?.[band] || 1;
}

/**
 * Minutes between a route's departures from a station toward another, in a band: 0 when none leave then, null if
 * unknown. Given the moment (`at`) and a real date listed train by train, that day's own trains say.
 */
export function headway(routeId: string, from: string, to: string, band: number, at?: number): number | null {
	// A trip played out asks the same twice running for each leg (its wait, then its spacing): the last few are kept.
	for (const h of lastHeadways) if (h.routeId === routeId && h.at === at && h.band === band && h.from === from && h.to === to && h.epoch === epoch) return h.h;
	const h = headwayOf(routeId, from, to, band, at);
	lastHeadways[nextHeadway] = { routeId, from, to, band, at, epoch, h };
	nextHeadway = (nextHeadway + 1) % 4;
	return h;
}
const lastHeadways: { routeId: string; from: string; to: string; band: number; at?: number; epoch: number; h: number | null }[] = [];
let nextHeadway = 0;
function headwayOf(routeId: string, from: string, to: string, band: number, at?: number): number | null {
	const r = table.get(routeId);
	const hit = r && chainFor(r, from, to);
	if (!hit) return null;
	if (at !== undefined) {
		const real = realHeadway(routeId, from, to, at, hit);
		if (real !== null) return real;
	}
	return bandHeadway(r!, hit, from, to, band);
}
/** headway() by the kinds of day: the same for every moment in a band, so remembered. */
let bandHeadways = new WeakMap<RouteSchedule, Map<string, number | null>>();
function bandHeadway(r: RouteSchedule, hit: Chain, from: string, to: string, band: number): number | null {
	let m = bandHeadways.get(r);
	if (!m) bandHeadways.set(r, (m = new Map()));
	const key = `${from}|${to}|${band}`;
	let h = m.get(key);
	if (h === undefined) m.set(key, (h = bandHeadwayOf(hit, from, to, band)));
	return h;
}
function bandHeadwayOf(hit: Chain, from: string, to: string, band: number): number | null {
	const h = hit.d.h[from]?.[band];
	if (h === undefined || h === null) return null;
	if (!h) return 0;
	const dayIndex = SCHEDULE_DAYS.indexOf(BANDS[band]?.day ?? 'weekday');
	// Of the trains leaving this station this way, the share that goes on to the other: on a branching line,
	// only the branch's own trains count. (Stopping orders the timetable left out count as going everywhere.)
	let all = 0;
	let going = 0;
	for (const c of hit.d.c) {
		const i = c.s.indexOf(from);
		if (i < 0 || i === c.s.length - 1) continue;
		const w = Array.isArray(c.w) ? (c.w[dayIndex] ?? 0) : (c.w ?? 1);
		all += w;
		if (c.s.indexOf(to, i + 1) > i) going += w;
	}
	return all && going ? h * (all / going) : h;
}

/**
 * Local midnight of the calendar day a moment falls on, and that day's kind. The same for every moment of a minute
 * (zones change their clocks on the quarter hour): remembered per minute.
 */
type CalendarDay = { midnight: number; day: (typeof SCHEDULE_DAYS)[number]; friday: boolean; date: string };
const dayMemo = new MinuteMemo<CalendarDay>();
function calendarDay(at: number, zone: string): CalendarDay {
	const minute = Math.floor(at / 60_000);
	let d = dayMemo.get(zone, minute);
	if (!d) dayMemo.set(zone, minute, (d = calendarDayOf(at, zone)));
	return d;
}
function calendarDayOf(at: number, zone: string): CalendarDay {
	const midnight = at - Math.round(localHour(at, zone) * 3600) * 1000 - (at % 1000);
	const { date, wd } = localDate(at, zone);
	const day = kindOf(date, wd, zone);
	return { midnight, day, friday: wd === 5 && day === 'weekday', date };
}

/**
 * When a route leaves a station toward another, as spans of real time: each calendar day's first to last
 * departure around a moment (a day's last may run past midnight; a day's first may be in its small hours).
 * The same for every moment of a calendar day, so remembered per route, stations and day (callers only read them).
 */
type Span = { first: number; last: number };
const spanMemo = new Map<string | number, { spans: readonly Span[]; merged: readonly Span[] }>();
let chainSpans = new WeakMap<Chain, Map<string | number, { spans: readonly Span[]; merged: readonly Span[] }>>();
function spansAround(routeId: string, from: string, to: string, at: number): readonly Span[] {
	return spanDay(routeId, from, to, at).spans;
}
function spanDay(routeId: string, from: string, to: string, at: number, chain?: Chain): { spans: readonly Span[]; merged: readonly Span[] } {
	const zone = zoneOf(routeId);
	const { midnight } = calendarDay(at, zone);
	// Keyed by the stopping order serving the two stations, where the caller has it (it stands for route and stations).
	let memo: Map<string | number, { spans: readonly Span[]; merged: readonly Span[] }> = spanMemo;
	let key: string | number = `${routeId}|${from}|${to}|${midnight}`;
	if (chain) {
		let m = chainSpans.get(chain);
		if (!m) chainSpans.set(chain, (m = new Map()));
		memo = m;
		key = midnight;
	}
	let hit = memo.get(key);
	if (!hit) {
		const spans = spansOn(routeId, from, to, midnight, zone);
		// Days whose service runs into the next (all night, or a gap of under an hour) count as one stretch.
		const merged: Span[] = [];
		for (const s of spans) {
			const prev = merged.at(-1);
			if (prev && s.first <= prev.last + 60 * 60_000) prev.last = Math.max(prev.last, s.last);
			else merged.push({ ...s });
		}
		if (memo.size > 4000) memo.clear();
		memo.set(key, (hit = { spans, merged }));
	}
	return hit;
}
function spansOn(routeId: string, from: string, to: string, midnight: number, zone: string): { first: number; last: number }[] {
	const r = table.get(routeId);
	const hit = r && chainFor(r, from, to);
	const e = hit?.d.e[from];
	if (!e && !r?.on) return [];
	const out: { first: number; last: number }[] = [];
	for (let k = -1; k <= 3; k++) {
		const d = calendarDay(midnight + (24 * k + 12) * 3600_000, zone);
		// A real date listed train by train: its own first and last trains, or none at all.
		if (covers(r, d.date)) {
			const deps = departuresOn(routeId, from, to, d.date);
			if (deps.length) out.push({ first: d.midnight + deps[0] * 60_000, last: d.midnight + deps[deps.length - 1] * 60_000 });
			continue;
		}
		if (!e) continue;
		// A Friday runs the weekday timetable, but later at night where the timetable lists Friday's own (index 6).
		const i = d.friday && (e[6] ?? -1) >= 0 ? 6 : SCHEDULE_DAYS.indexOf(d.day) * 2;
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
function serviceDay(now: number, zone: string): { day: (typeof SCHEDULE_DAYS)[number]; midnight: number; date: string } {
	const { day, hour, date } = serviceClock(now, zone);
	return { day, midnight: now - hour * 3600_000, date };
}

/** Does a route run to the clock (its stopping orders list each train)? Remembered. */
let clockRoutes = new WeakMap<RouteSchedule, boolean>();
function runsToClock(r: RouteSchedule): boolean {
	let x = clockRoutes.get(r);
	if (x === undefined) clockRoutes.set(r, (x = Object.values(r.d).some((d) => d.c.some((c) => c.x))));
	return x;
}

/**
 * The next scheduled train of a route that runs to the clock (Commuter Rail, boats) from a station toward
 * another, leaving at or after a moment: when it leaves and when it gets in. Looks into the next service
 * day when today's last has gone. Null where the route isn't kept train by train, or runs no such train.
 */
export function nextTrain(routeId: string, from: string, to: string, at: number): { dep: number; arr: number } | null {
	const r = table.get(routeId);
	if (!r) return null;
	// Only railroads and boats run to the clock (their stopping orders list each train); the rest come every
	// few minutes, and a wait for them is from how often they come.
	if (!runsToClock(r)) return null;
	const zone = zoneOf(routeId);
	const today = serviceDay(at, zone);
	const days = [today, serviceDay(today.midnight + 36 * 3600_000, zone)];
	let best: { dep: number; arr: number } | null = null;
	for (const { c, i, j } of stoppingOrders(r, routeId, from, to)) {
		for (const sd of days) {
			// That day's own trains where it's listed train by train; otherwise its kind of day's.
			const starts = covers(r, sd.date) ? (c.y?.[sd.date] ?? []) : (c.x?.[SCHEDULE_DAYS.indexOf(sd.day)] ?? []);
			// The first that hasn't gone is this pattern's next: found by halving where the starts are in order, as they are listed.
			const k = inOrder(starts) ? firstFrom(starts, (start) => sd.midnight + start * 60_000 + c.t[i] * 1000 >= at) : starts.findIndex((start) => sd.midnight + start * 60_000 + c.t[i] * 1000 >= at);
			if (k >= 0 && k < starts.length) {
				const dep = sd.midnight + starts[k] * 60_000 + c.t[i] * 1000;
				if (!best || dep < best.dep) best = { dep, arr: sd.midnight + starts[k] * 60_000 + c.t[j] * 1000 };
			}
			if (best && best.dep < sd.midnight + 30 * 3600_000) break;
		}
	}
	return best;
}
/** The stopping orders that run from one station on to another, with where each calls at them: remembered. */
type Calls = { c: RouteSchedule['d'][string]['c'][number]; i: number; j: number }[];
const callsMemo = new Map<string, Calls>();
function stoppingOrders(r: RouteSchedule, routeId: string, from: string, to: string): Calls {
	const key = `${routeId}|${from}|${to}`;
	let out = callsMemo.get(key);
	if (!out) {
		out = [];
		for (const d of Object.values(r.d))
			for (const c of d.c) {
				const i = c.s.indexOf(from);
				if (i < 0) continue;
				const j = c.s.indexOf(to, i + 1);
				if (j >= 0) out.push({ c, i, j });
			}
		callsMemo.set(key, out);
	}
	return out;
}
/** Is a list of numbers in order (each no smaller than the one before)? Remembered per list. */
let ordered = new WeakMap<number[], boolean>();
function inOrder(xs: number[]): boolean {
	let ok = ordered.get(xs);
	if (ok === undefined) {
		ok = xs.every((x, k) => k === 0 || x >= xs[k - 1]);
		ordered.set(xs, ok);
	}
	return ok;
}

/**
 * Whether a route is running from a station toward another at a moment, by the timetable: if it is, when
 * its last departure tonight leaves; if not, when its first one leaves again. Null when unknown.
 */
export function running(routeId: string, from: string, to: string, at: number): { open: true; last: number } | { open: false; resumes: number } | null {
	const r = table.get(routeId);
	const hit = r && chainFor(r, from, to);
	if (!hit || (!hit.d.e[from] && !r?.on)) return null; // no first and last trains listed here
	const { spans, merged } = spanDay(routeId, from, to, at, hit);
	if (!spans.length) return { open: false, resumes: at + 24 * 3600_000 }; // nothing for days: as good as closed
	const now = merged.find((s) => at >= s.first && at <= s.last);
	if (now) return { open: true, last: now.last };
	const next = merged.find((s) => s.first > at);
	return { open: false, resumes: next ? next.first : at + 24 * 3600_000 };
}

/** A line's departures from a station, one way, through one service day. */
export interface ServiceHours {
	/** How many leave in each hour of the clock (0 to 23). */
	counts: number[];
	/** The first and last: minutes after the service day's midnight (may pass 1440). -1 when none run. */
	first: number;
	last: number;
	/** Every departure, in order; empty where only how often they come is known. */
	at: number[];
}
/** The day each way (0 and 1), made up from departures one by one: [way, minutes after the service day's midnight]. */
export function hoursOf(deps: [way: number, minute: number][], exact = true): ServiceHours[] {
	return [0, 1].map((way) => {
		const at = deps.filter((d) => d[0] === way).map((d) => d[1]).sort((a, b) => a - b);
		const counts: number[] = new Array(24).fill(0);
		for (const m of at) counts[Math.floor(m / 60) % 24]++;
		return { counts, first: at[0] ?? -1, last: at.at(-1) ?? -1, at: exact ? at : [] };
	});
}
/**
 * A route's departures from a station through the service day a moment belongs to, each way: that day's own trains
 * where they're listed one by one, else from how often they come. Null where the route isn't timetabled here.
 */
export function serviceByHour(routeId: string, station: string, at: number): ServiceHours[] | null {
	const r = table.get(routeId);
	if (!r) return null;
	const sd = serviceDay(at, zoneOf(routeId));
	const kind = SCHEDULE_DAYS.indexOf(sd.day);
	const real = covers(r, sd.date);
	const byTrain = real || runsToClock(r);
	const deps: [number, number][] = [];
	for (const [dir, d] of Object.entries(r.d)) {
		if (byTrain) {
			for (const c of d.c) {
				const i = c.s.indexOf(station);
				if (i < 0 || i === c.s.length - 1) continue; // nothing leaves from the end of the line
				for (const start of (real ? c.y?.[sd.date] : c.x?.[kind]) ?? []) deps.push([Number(dir), start + c.t[i] / 60]);
			}
			continue;
		}
		const h = d.h[station];
		const e = d.e[station];
		if (!h || !e || e[kind * 2] < 0) continue;
		const last = e[kind * 2 + 1];
		for (let m = e[kind * 2]; m <= last; ) {
			deps.push([Number(dir), m]);
			const hour = m / 60;
			const every = h[BANDS.findIndex((b) => b.day === sd.day && hour >= b.from && hour < b.to)];
			// Nothing listed in this part of the day: on to the next hour, and always to the last train.
			const next = every ? m + every : (Math.floor(hour) + 1) * 60;
			m = m < last && next > last ? last : next;
		}
	}
	return hoursOf(deps, byTrain);
}

/** What the timetable on the device says leaves a station on one route toward one terminus. */
export interface TimetableRow {
	dir: number;
	/** The last station of the stopping order. */
	to: string;
	/** Trains that run to the clock (railroads, boats): each departure (ms) in the window asked about. */
	deps: number[];
	/** Lines that come every few minutes: minutes between them now; 0 when none run now. Null for clock lines. */
	every: number | null;
	/** For a line every few minutes: tonight's last departure while it runs, the next first when it doesn't. */
	last?: number;
	resumes?: number;
}

/**
 * Departures from a station by the timetable kept on the device, for when nothing live can be had: trains
 * that run to the clock one by one between two moments, lines that come every few minutes as how often.
 */
export function timetableAt(routeId: string, station: string, from: number, until: number): TimetableRow[] {
	const r = table.get(routeId);
	if (!r) return [];
	const rows = new Map<string, TimetableRow>();
	// As in nextTrain: only railroads and boats run to the clock; the rest come every few minutes.
	const clock = Object.values(r.d).some((d) => d.c.some((c) => c.x));
	const zone = zoneOf(routeId);
	const today = serviceDay(from, zone);
	const days = [today, serviceDay(today.midnight + 36 * 3600_000, zone)];
	for (const [dir, d] of Object.entries(r.d)) {
		for (const c of d.c) {
			const i = c.s.indexOf(station);
			if (i < 0 || i === c.s.length - 1) continue;
			const to = c.s[c.s.length - 1];
			const key = `${dir}|${to}`;
			const row = rows.get(key) ?? { dir: Number(dir), to, deps: [], every: clock ? null : 0 };
			rows.set(key, row);
			if (!clock) continue;
			for (const sd of days) {
				const starts = covers(r, sd.date) ? (c.y?.[sd.date] ?? []) : (c.x?.[SCHEDULE_DAYS.indexOf(sd.day)] ?? []);
				for (const start of starts) {
					const dep = sd.midnight + start * 60_000 + c.t[i] * 1000;
					if (dep >= from && dep <= until && !row.deps.includes(dep)) row.deps.push(dep);
				}
			}
		}
	}
	for (const row of rows.values()) {
		row.deps.sort((a, b) => a - b);
		if (row.every === null) continue;
		const run = running(routeId, station, row.to, from);
		if (run && !run.open) {
			row.resumes = run.resumes;
			continue;
		}
		row.every = Math.round(headway(routeId, station, row.to, bandAt(from, zone), from) ?? 0);
		if (run?.open) row.last = run.last;
	}
	return [...rows.values()];
}
