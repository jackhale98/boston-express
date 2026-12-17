// Turning a stream of vehicle snapshots into finished trips (one D1 row each).
// Pure functions so the logic is unit-tested without the Workers runtime.
import type { Vehicle } from '../../src/lib/feed';

export interface OpenTrip {
	tripId: string;
	routeId: string;
	direction: number;
	vehicle: string; // vehicle id
	label: string; // car or train number
	stops: [string, number][]; // [parent station id, arrival epoch seconds]
	lastSeen: number; // epoch ms
}

export interface FinishedTrip {
	serviceDay: string;
	tripId: string;
	routeId: string;
	direction: number;
	vehicle: string;
	stops: [string, number][];
}

/** A trip not reported for this long is considered finished. */
export const TRIP_TIMEOUT_MS = 10 * 60_000;

/** Boston service day: trips that run after midnight still belong to the previous day until 3 am. */
export function serviceDay(epochMs: number): string {
	const parts = new Intl.DateTimeFormat('en-CA', {
		timeZone: 'America/New_York',
		year: 'numeric',
		month: '2-digit',
		day: '2-digit'
	}).formatToParts(new Date(epochMs - 3 * 3600_000));
	const get = (t: string) => parts.find((p) => p.type === t)!.value;
	return `${get('year')}-${get('month')}-${get('day')}`;
}

/** How many service days of recorded trips the database keeps. */
export const TRIPS_KEEP_DAYS = 30;

/** The oldest service day still kept: anything before it is cleared out each night. */
export function tripsCutoff(epochMs: number, keepDays = TRIPS_KEEP_DAYS): string {
	return serviceDay(epochMs - keepDays * 86_400_000);
}

/** Minutes since midnight in Boston, for the overnight back-off. */
export function bostonMinutes(epochMs: number): number {
	const parts = new Intl.DateTimeFormat('en-US', {
		timeZone: 'America/New_York',
		hour: '2-digit',
		minute: '2-digit',
		hourCycle: 'h23'
	}).formatToParts(new Date(epochMs));
	const h = Number(parts.find((p) => p.type === 'hour')!.value);
	const m = Number(parts.find((p) => p.type === 'minute')!.value);
	return h * 60 + m;
}

function record(trip: OpenTrip, station: string | null, at: number) {
	if (!station) return false;
	if (trip.stops.some(([s]) => s === station)) return false;
	trip.stops.push([station, Math.round(at / 1000)]);
	return true;
}

/**
 * Advance open trips with a new snapshot. A station is recorded when a train is seen stopped there,
 * or, if a poll missed the stop, when the train is first seen having left it (`prevStop`).
 * Returns the trips that finished: the vehicle started a new trip, or the trip went quiet.
 */
export function advanceTrips(open: Map<string, OpenTrip>, vehicles: Vehicle[], now: number): FinishedTrip[] {
	const finished: OpenTrip[] = [];
	const tripOfVehicle = new Map<string, string>();
	for (const t of open.values()) tripOfVehicle.set(t.vehicle, t.tripId);

	for (const v of vehicles) {
		// Boats placed from the timetable didn't really report: nothing to record.
		if (!v.tripId || v.source === 'timetable') continue;
		const before = tripOfVehicle.get(v.id);
		const changedTrip = Boolean(before && before !== v.tripId);
		if (before && before !== v.tripId) {
			const old = open.get(before);
			if (old) {
				finished.push(old);
				open.delete(before);
			}
		}
		let trip = open.get(v.tripId);
		if (!trip) {
			trip = { tripId: v.tripId, routeId: v.routeId, direction: v.direction, vehicle: v.id, label: v.label, stops: [], lastSeen: now };
			open.set(v.tripId, trip);
		}
		trip.lastSeen = now;
		const at = Number.isFinite(v.updatedAt) ? v.updatedAt : now;
		// prevStop belongs to the previous trip when the vehicle has just started a new one (terminal turn).
		if (v.prevStop && v.stop !== v.prevStop && !(changedTrip && trip.stops.length === 0)) record(trip, v.prevStop, at);
		if (v.status === 'STOPPED_AT') record(trip, v.stop, at);
	}

	for (const t of [...open.values()]) {
		if (now - t.lastSeen > TRIP_TIMEOUT_MS) {
			finished.push(t);
			open.delete(t.tripId);
		}
	}

	return finished
		.filter((t) => t.stops.length >= 2)
		.map((t) => ({
			serviceDay: serviceDay(t.stops[0][1] * 1000),
			tripId: t.tripId,
			routeId: t.routeId,
			direction: t.direction,
			vehicle: t.label,
			stops: t.stops
		}));
}
