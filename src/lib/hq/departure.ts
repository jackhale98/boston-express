// What a job would catch if it were taken now: the first train or boat of its way, when it leaves, and the last
// moment to take the job and still be on it, or to be through before tonight's last connection.
import { vehicleServes } from '#lib/game/engine.ts';
import type { PredictingVehicle } from '#lib/game/predicted.ts';
import { boardTiming, doorMinutes, isTimedLeg, lastTrains, legRouteIds, serviceHandling, WALK, type RouteOption } from '#lib/game/routing.ts';
import { nextTrain } from '#lib/schedule.ts';
import { PRIORITY_HOLD } from '#lib/game/engine/tuning.ts';

type Way = Pick<RouteOption, 'legs' | 'service'>;
const MIN = 60_000;

export interface Catch {
	routeId: string;
	/** Where it is boarded. */
	from: string;
	/** When it leaves. */
	dep: number;
	/** Known by how often the line comes, not by a train: no timetable of single trains, and none predicted there yet. */
	about?: true;
	/** The last moment to take the job and be aboard it; none for a line whose next train is minutes behind. */
	takeBy?: number;
}

/**
 * The first train a way would board if the job were taken at a moment. `handling`: the company's minutes at a change
 * (handlingMinutes). A railroad's or boat's from its timetable; a subway's or bus's from live predictions, or from how
 * often it comes when none is predicted there yet.
 */
export function firstTrain(o: Way, handling: number, at: number, vehicles: Record<string, PredictingVehicle>): Catch | null {
	const i = o.legs.findIndex((l) => l.routeId !== WALK);
	if (i < 0) return null;
	const leg = o.legs[i];
	// To the platform: the cart before it and the change, then the freight door. As the estimate counts them (estimateMinutes).
	let m = 0;
	for (let k = 0; k <= i; k++) {
		if (k > 0) m += serviceHandling(handling, o.service);
		m += doorMinutes(o.legs[k], o.service);
		if (k < i) {
			const t = boardTiming(o.legs[k], at + m * MIN, o.service);
			m += t.wait + t.ride;
		}
	}
	const there = at + m * MIN;
	if (isTimedLeg(leg)) {
		// Priority freight has its train held a few minutes.
		const hold = o.service === 'priority' ? PRIORITY_HOLD * MIN : 0;
		let best: { dep: number; routeId: string } | null = null;
		for (const routeId of legRouteIds(leg)) {
			const t = nextTrain(routeId, leg.from, leg.to, there - hold);
			if (t && (!best || t.dep < best.dep)) best = { dep: t.dep, routeId };
		}
		return best && { ...best, from: leg.from, takeBy: Math.floor((best.dep + hold - m * MIN) / MIN) * MIN };
	}
	let best: Catch | null = null;
	for (const v of Object.values(vehicles)) {
		if (!v.arrivals?.length || v.skips?.includes(leg.from) || !vehicleServes(v, leg)) continue;
		const due = v.arrivals.find(([st]) => st === leg.from)?.[1];
		if (due === undefined || due < there || (best && due >= best.dep)) continue;
		best = { routeId: v.routeId, from: leg.from, dep: due };
	}
	return best ?? { routeId: leg.routeId, from: leg.from, dep: there + boardTiming(leg, there, o.service).wait * MIN, about: true };
}

/** How far ahead tonight's last connection is worth naming. */
const LAST_CALL_AHEAD = 90;

/**
 * The last moment tonight to take a job this way and still make every connection, to the minute; null when that is
 * more than an hour and a half off, or already past.
 */
export function lastCallFor(o: Way, handling: number, at: number): number | null {
	const h = serviceHandling(handling, o.service);
	// Gone, or the usual wait there runs past it. Nothing in hand is still in time: it catches the last train itself.
	const misses = (m: number) => {
		const c = lastTrains(o.legs, h, at + m * MIN, o.service);
		return !!c && (c.status === 'miss' || c.minutesLeft < 0);
	};
	if (misses(0) || !misses(LAST_CALL_AHEAD)) return null;
	let [ok, late] = [0, LAST_CALL_AHEAD];
	while (late - ok > 1) {
		const mid = (ok + late) >> 1;
		if (misses(mid)) late = mid;
		else ok = mid;
	}
	return Math.floor(at / MIN) * MIN + ok * MIN;
}

/** Why a job can't start at this hour, for its button: it opens later today, or it has closed. */
export function shutWords(c: { hours?: [number, number]; open?: [number, number] }, hour: number, now: number, clock: (t: number) => string): string | null {
	const h = (x: number) => (x % 24 === 0 ? 'midnight' : x < 12 ? `${x} am` : x === 12 ? 'noon' : `${x - 12} pm`);
	if (c.hours && hour < c.hours[0]) return `Opens at ${h(c.hours[0])}`;
	if (c.hours && hour >= c.hours[1]) return `Closed at ${h(c.hours[1])}`;
	if (c.open && now < c.open[0]) return `Opens at ${clock(c.open[0])}`;
	if (c.open && now > c.open[1]) return `Closed at ${clock(c.open[1])}`;
	return null;
}
