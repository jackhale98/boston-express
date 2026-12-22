// How long a trip between two stations takes by the timetable kept on the phone, for the Almanac of a city with no
// recorded trip times (New York). The way there is the game's own (game/routing.ts) and so are its times: the
// timetable's run, at the pace trains have really been keeping. Pure functions, no Svelte.
import { isTimedLeg, legRouteIds, legTiming, type Graph, type Leg, plan, buildGraph, serviceNow, waitFor, WALK } from '../game/routing.ts';
import { RAIL_MODES, type Network } from '../netbuild.ts';
import { bandAt, BANDS, headway, localHour, nextTrain, SCHEDULE_DAYS, zoneOf } from '../schedule.ts';

const MIN = 60_000;
const HOUR = 3600_000;
/** Minutes to walk from one train to another at the same station. */
export const CHANGE_MIN = 2;
/** The share of a gap between trains the planner's usual wait stands for (WAIT_SHARE in game/routing.ts). */
const GAP_SHARE = 0.6;
/** A change that means standing about longer than this isn't a trip anyone would plan. */
const LONGEST_WAIT = 90;

export type DayKind = (typeof SCHEDULE_DAYS)[number];

export interface TripPart {
	/** Every line whose trains will do; none on foot. */
	routeIds: string[];
	from: string;
	to: string;
	stops: number;
	/** Where the train is headed, as its sign says. */
	toward: string;
	/** Riding (or walking) minutes. */
	minutes: number;
	/** Minutes from the last train (or the walk) to this one leaving: none counted for the first train. */
	wait: number;
	/** Minutes between trains, where they come every few minutes. */
	every?: number;
	/** The next one's time (ms), where they run to the clock. */
	leaves?: number;
}
export interface Trip {
	parts: TripPart[];
	minutes: number;
	/** When it sets out (ms): in time for the first train. */
	leave: number;
	changes: number;
}
/** Trips setting out in one hour: every change lucky, a typical one, and every change just missed. */
export interface HourTrip {
	lo: number;
	mid: number;
	hi: number;
	trip: Trip;
}

/** The subway, the railroads and the boats, with the walks between them. */
export const tripGraph = (net: Network): Graph => buildGraph(net, { modes: [...RAIL_MODES, 'ferry'] });

/** Local midnight of the service day a moment falls in (before 4 am, the day before's). */
export function dayStart(now: number, zone: string): number {
	const at = now - 4 * HOUR;
	return Math.round((at - localHour(at, zone) * HOUR) / MIN) * MIN;
}
/** The kind of timetable that runs on the service day a moment falls in: a holiday's is a Sunday's. */
export const dayKind = (now: number, zone: string): DayKind => BANDS[bandAt(dayStart(now, zone) + 12 * HOUR, zone)].day;
/** The midnight of the next service day of a kind, today's if it is one. */
export function nextDay(kind: DayKind, now: number, zone: string): number {
	let m = dayStart(now, zone);
	for (let i = 0; i < 14 && dayKind(m + 12 * HOUR, zone) !== kind; i++) m = dayStart(m + 36 * HOUR, zone);
	return m;
}

/**
 * One trip along these legs from a moment. `luck` stretches the wait at each change for a train that comes every
 * few minutes: 0 when it is just pulling in, 1 for the usual wait. Railroads and boats run to the clock, so a wait
 * for one is until its next. A leg whose line isn't running then, or is too long coming, is given back instead.
 */
export function timeTrip(net: Network, legs: Leg[], at: number, luck = 1): Trip | { stuck: Leg } {
	let t = at;
	let leave = at;
	let aboard = false;
	let offTrain = false;
	const parts: TripPart[] = [];
	for (const l of legs) {
		if (l.routeId === WALK) {
			parts.push({ routeIds: [], from: l.from, to: l.to, stops: 0, toward: '', minutes: l.minutes, wait: 0 });
			t += l.minutes * MIN;
			offTrain = false;
			continue;
		}
		const change = offTrain ? CHANGE_MIN : 0;
		t += change * MIN;
		const timed = isTimedLeg(l);
		if (!timed && serviceNow(l, t)?.open === false) return { stuck: l };
		const { wait, ride } = legTiming(l, t);
		const w = timed ? wait : aboard ? wait * luck : 0;
		// The trip starts in time for its first train, so the wait for it isn't part of it.
		if (!aboard) leave += w * MIN;
		else if (w > LONGEST_WAIT) return { stuck: l };
		t += w * MIN;
		const band = bandAt(t, zoneOf(l.routeId));
		const running = timed ? legRouteIds(l).filter((id) => nextTrain(id, l.from, l.to, t)?.dep === Math.round(t)) : legRouteIds(l).filter((id) => headway(id, l.from, l.to, band, t));
		const routeIds = running.length ? running : [l.routeId];
		const sign = l.accept.find((a) => a.routeId === routeIds[0]) ?? l.accept[0];
		parts.push({
			routeIds,
			from: l.from,
			to: l.to,
			stops: l.stops.length - 1,
			toward: sign?.headsign || net.stations[sign?.stops.at(-1) ?? l.to]?.name || '',
			minutes: ride,
			wait: aboard ? change + w : 0,
			...(timed ? { leaves: t } : { every: waitFor(l, t) / GAP_SHARE })
		});
		t += ride * MIN;
		aboard = offTrain = true;
	}
	const rides = parts.filter((p) => p.routeIds.length).length;
	return { parts, minutes: (t - leave) / MIN, leave, changes: Math.max(0, rides - 1) };
}

/**
 * Trips along these legs setting out in the hour from `start` (ms). When none does: the leg that isn't running then,
 * and when the first trip after the hour would get there (ms), if one runs.
 */
function hourOn(net: Network, legs: Leg[], start: number): HourTrip | { stuck: Leg; later: number } {
	let stuck: Leg | undefined;
	let later = Infinity;
	const times = (luck: number) =>
		Array.from({ length: 6 }, (_, k) => timeTrip(net, legs, start + k * 10 * MIN, luck)).filter((x): x is Trip => {
			if ('stuck' in x) stuck ??= x.stuck;
			else if (x.leave >= start + HOUR) later = Math.min(later, x.leave + x.minutes * MIN);
			return !('stuck' in x) && x.leave < start + HOUR;
		});
	// A railroad train looked up twice is one trip.
	const usual = [...new Map(times(1).map((x) => [x.leave, x])).values()].sort((a, b) => a.minutes - b.minutes);
	if (!usual.length) return { stuck: stuck ?? legs.find((l) => l.routeId !== WALK) ?? legs[0], later };
	const trip = usual[(usual.length - 1) >> 1];
	return {
		lo: Math.min(trip.minutes, ...times(0).map((x) => x.minutes)),
		mid: trip.minutes,
		hi: Math.max(trip.minutes, ...times(1 / GAP_SHARE).map((x) => x.minutes)),
		trip
	};
}

/**
 * Trips between two stations setting out in the hour from `start` (ms), the quickest way there: null when nothing
 * runs then. The search goes by how often a line leaves for its next stop, so what it finds is timed whole: a second
 * way that would rather stay aboard is tried too (a direct railroad train beats a change it thought quicker), and
 * where a line's trains don't go the whole leg at that hour, the search is made again without it. A long way round
 * that gets there no sooner than waiting for the next hour's boat or train is no trip at all.
 */
export function hourTrip(net: Network, g: Graph, from: string, to: string, start: number): HourTrip | null {
	let best: HourTrip | null = null;
	let later = Infinity;
	const tried = new Set<string>();
	const avoidStops = new Map<string, Set<string>>();
	for (let i = 0; i < 2 || (!best && i < 5); i++) {
		const transferPenalty = i === 1 ? 15 : 0;
		const legs = plan(net, g, from, to, { at: start + HOUR / 2, handlingMinutes: CHANGE_MIN, transferPenalty, avoidStops });
		if (!legs) break;
		const way = legs.map((l) => `${l.routeId}|${l.from}|${l.to}`).join();
		if (tried.has(way)) continue;
		tried.add(way);
		const x = hourOn(net, legs, start);
		if (!('stuck' in x)) {
			if (!best || x.mid < best.mid) best = x;
			continue;
		}
		later = Math.min(later, x.later);
		if (x.stuck.routeId !== WALK) {
			const cut = avoidStops.get(x.stuck.routeId) ?? new Set<string>();
			avoidStops.set(x.stuck.routeId, cut.add(x.stuck.to));
		}
	}
	return best && best.trip.leave + best.mid * MIN < later ? best : null;
}

/** The minutes between each departure (ms) and the one before, their average and the longest: null for fewer than two. */
export function gapsOf(times: number[]): { gaps: number[]; average: number; longest: number } | null {
	const at = [...times].sort((a, b) => a - b);
	const gaps = at.slice(1).map((t, i) => (t - at[i]) / MIN);
	if (!gaps.length) return null;
	return { gaps, average: gaps.reduce((a, b) => a + b, 0) / gaps.length, longest: Math.max(...gaps) };
}
