import { describe, expect, it } from 'vitest';
import type { Vehicle } from '../../src/lib/feed';
import { advanceTrips, bostonMinutes, serviceDay, tripsCutoff, TRIP_TIMEOUT_MS, type OpenTrip } from '../src/trips';

const T0 = Date.parse('2026-12-17T15:00:00Z'); // 10:00 am Boston
const v = (over: Partial<Vehicle>): Vehicle => ({
	id: 'v1',
	label: '1501',
	routeId: 'A',
	direction: 0,
	lat: 0,
	lon: 0,
	bearing: 0,
	status: 'STOPPED_AT',
	stop: 's1',
	prevStop: null,
	headsign: 'S4',
	tripId: 't1',
	updatedAt: T0,
	carriages: [],
	occupancy: null,
	...over
});

describe('stop events and trips', () => {
	it('records stations as the train stops, and backfills a stop missed between polls', () => {
		const open = new Map<string, OpenTrip>();
		advanceTrips(open, [v({ stop: 's1', updatedAt: T0 })], T0);
		advanceTrips(open, [v({ stop: 's2', status: 'IN_TRANSIT_TO', prevStop: 's1', updatedAt: T0 + 60_000 })], T0 + 60_000);
		// Missed the dwell at s2: next seen heading for s3 having left s2.
		advanceTrips(open, [v({ stop: 's3', status: 'IN_TRANSIT_TO', prevStop: 's2', updatedAt: T0 + 150_000 })], T0 + 150_000);
		advanceTrips(open, [v({ stop: 's3', status: 'STOPPED_AT', prevStop: 's2', updatedAt: T0 + 180_000 })], T0 + 180_000);
		expect(open.get('t1')!.stops.map(([s]) => s)).toEqual(['s1', 's2', 's3']);
		expect(open.get('t1')!.stops[0][1]).toBe(T0 / 1000);
	});

	it('finishes a trip when the vehicle starts a new one, without carrying the terminal over', () => {
		const open = new Map<string, OpenTrip>();
		advanceTrips(open, [v({ stop: 's1' })], T0);
		advanceTrips(open, [v({ stop: 's4', prevStop: 's1', updatedAt: T0 + 600_000 })], T0 + 600_000);
		const done = advanceTrips(open, [v({ tripId: 't2', stop: 's4', status: 'STOPPED_AT', prevStop: 's1', updatedAt: T0 + 700_000 })], T0 + 700_000);
		expect(done).toHaveLength(1);
		expect(done[0].tripId).toBe('t1');
		expect(done[0].stops.map(([s]) => s)).toEqual(['s1', 's4']);
		expect(done[0].serviceDay).toBe('2026-12-17');
		expect(open.get('t2')!.stops.map(([s]) => s)).toEqual(['s4']);
	});

	it('finishes quiet trips after the timeout and drops ones with fewer than two stops', () => {
		const open = new Map<string, OpenTrip>();
		advanceTrips(open, [v({ stop: 's1' }), v({ id: 'v2', tripId: 'x', stop: 's2' })], T0);
		advanceTrips(open, [v({ stop: 's2', prevStop: 's1' })], T0 + 60_000);
		const done = advanceTrips(open, [], T0 + 60_000 + TRIP_TIMEOUT_MS + 1);
		expect(done.map((d) => d.tripId)).toEqual(['t1']);
		expect(open.size).toBe(0);
	});

	it('uses the Boston service day and clock', () => {
		expect(serviceDay(Date.parse('2026-12-17T06:30:00Z'))).toBe('2026-12-16'); // 1:30 am Boston
		expect(serviceDay(Date.parse('2026-12-17T15:00:00Z'))).toBe('2026-12-17');
		expect(bostonMinutes(Date.parse('2026-12-17T06:30:00Z'))).toBe(90);
	});
});

describe('boats and buses', () => {
	it('records a bus at the hubs only, however many kerbside stops it passes', async () => {
		const { normalizeVehicles } = await import('../../src/lib/feed');
		const net = {
			routes: [{ id: '28', mode: 'bus' }],
			stations: { 'place-nubn': { lat: 42.329, lon: -71.084, routes: ['28'] }, 'place-rugg': { lat: 42.336, lon: -71.089, routes: ['28'] } },
			childToParent: { 'nub-1': 'place-nubn', 'st-rugg': 'place-rugg', 'place-nubn': 'place-nubn', 'place-rugg': 'place-rugg' },
			passThrough: { '28|k1': 'place-nubn', '28|k2': 'place-nubn', '28|k3': 'place-rugg' }
		};
		const doc = (stop: string, status: string, t: number) => ({
			data: [
				{
					id: 'y1',
					type: 'vehicle',
					attributes: { label: '1801', latitude: 42.3, longitude: -71.08, current_status: status, direction_id: 0, updated_at: new Date(t).toISOString() },
					relationships: { route: { data: { id: '28', type: 'route' } }, stop: { data: { id: stop, type: 'stop' } }, trip: { data: { id: 'bt1', type: 'trip' } } }
				}
			]
		});
		const open = new Map<string, OpenTrip>();
		let prev = {};
		const now = Date.now();
		const steps: [string, string][] = [
			['k1', 'STOPPED_AT'],
			['k2', 'STOPPED_AT'],
			['nub-1', 'STOPPED_AT'],
			['k3', 'STOPPED_AT'],
			['st-rugg', 'STOPPED_AT']
		];
		steps.forEach(([stop, status], i) => {
			prev = normalizeVehicles(doc(stop, status, now + i * 60_000), net, prev);
			advanceTrips(open, Object.values(prev), now + i * 60_000);
		});
		const done = advanceTrips(open, [], now + 10 * 60_000 + TRIP_TIMEOUT_MS);
		expect(done).toHaveLength(1);
		expect(done[0].stops.map(([s]) => s)).toEqual(['place-nubn', 'place-rugg']);
	});

	it('records nothing for boats placed from the timetable', () => {
		const open = new Map<string, OpenTrip>();
		const boat = (over: Partial<Vehicle>) => v({ id: 'tt:s1', routeId: 'Boat-F1', tripId: 's1', source: 'timetable', ...over });
		advanceTrips(open, [boat({ stop: 'hing' })], T0);
		advanceTrips(open, [boat({ stop: 'a5', prevStop: 'hing', updatedAt: T0 + 1800_000 })], T0 + 1800_000);
		expect(open.size).toBe(0);
	});
});

describe('keeping recorded trips', () => {
	it('keeps thirty service days and clears what is older', () => {
		expect(tripsCutoff(T0)).toBe('2026-11-17');
		expect(tripsCutoff(T0, 7)).toBe('2026-12-10');
		// Before 3 am the day still belongs to yesterday's service, and so does the cutoff.
		expect(tripsCutoff(Date.parse('2026-12-17T06:30:00Z'))).toBe('2026-11-16');
	});
});
