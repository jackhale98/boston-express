import { afterEach, describe, expect, it } from 'vitest';
import { fixtureNet } from '../game/fixtures';
import { clearSchedules, type Schedule } from '../schedule';
import { CHANGE_MIN, dayKind, gapsOf, hourTrip, nextDay, tripGraph } from './trip';

// The made-up network with a timetable: line A every 4 minutes at weekday midday, A1 to A5 in 8 minutes, from 5:00 am
// to 12:30 am; the Commuter Rail A5 to F2 at 7:50 and 8:50 on weekdays, 20 minutes to A1.
const ten = (n: number) => Array.from({ length: 10 }, () => n);
const stops = ['a1', 'a2', 'a3', 'a4'];
const schedule: Schedule = {
	v: 1,
	city: 'test',
	dates: {},
	days: { '2026-12-25': 'sunday' },
	bands: [],
	r: {
		A: {
			pace: ten(1),
			d: {
				'0': {
					c: [{ s: [...stops, 'a5'], t: [0, 120, 240, 360, 480] }],
					h: Object.fromEntries(stops.map((s) => [s, [6, 3, 4, 3, 6, 10, 8, 12, 15, 20]])),
					e: Object.fromEntries(stops.map((s) => [s, [300, 1470, 360, 1500, 420, 1410]]))
				}
			}
		},
		'CR-C': {
			pace: ten(1),
			d: { '0': { c: [{ s: ['a5', 'a1', 'f1', 'f2'], t: [0, 1200, 1800, 2400], x: [[470, 530], [], []] }], h: { a5: [0, 60, 60, 0, 0, 0, 0, 0, 0, 0] }, e: {} } }
		}
	}
};
const ZONE = 'America/New_York';
const at = (iso: string) => Date.parse(`${iso}:00-05:00`);
const world = () => {
	const net = { ...fixtureNet(), schedule };
	return { net, g: tripGraph(net) };
};

afterEach(() => clearSchedules());

describe('a trip by the timetable, hour by hour', () => {
	it('rides for the timetable’s time and leaves the first wait out', () => {
		const { net, g } = world();
		const x = hourTrip(net, g, 'a1', 'a5', at('2026-12-16T12:00'))!;
		expect([x.lo, x.mid, x.hi]).toEqual([8, 8, 8]);
		expect(x.trip.changes).toBe(0);
		expect(x.trip.parts).toHaveLength(1);
		expect(x.trip.parts[0]).toMatchObject({ routeIds: ['A'], from: 'a1', to: 'a5', stops: 4, minutes: 8, wait: 0 });
		expect(x.trip.parts[0].every).toBeCloseTo(4);
	});

	it('counts the change and the wait for a train that runs to the clock', () => {
		const { net, g } = world();
		const x = hourTrip(net, g, 'a2', 'f2', at('2026-12-16T08:00'))!;
		const train = x.trip.parts.at(-1)!;
		expect(train.routeIds).toEqual(['CR-C']);
		expect(train.leaves).toBe(at('2026-12-16T09:10')); // the 8:50 from A5, at A1
		expect(train.wait).toBeGreaterThanOrEqual(CHANGE_MIN);
		// Whatever the wait, the parts add up to the trip.
		expect(x.trip.parts.reduce((n, p) => n + p.minutes + p.wait, 0)).toBeCloseTo(x.trip.minutes);
		expect(x.trip.leave + x.trip.minutes * 60_000).toBeCloseTo(at('2026-12-16T09:30'));
	});

	it('has no trip while the line is shut', () => {
		const { net, g } = world();
		expect(hourTrip(net, g, 'a2', 'a4', at('2026-12-16T03:00'))).toBeNull();
	});
});

describe('the days it can be asked about', () => {
	it('reads the small hours as the night before, and a holiday as the day it runs like', () => {
		world();
		expect(dayKind(at('2026-12-19T02:00'), ZONE)).toBe('weekday'); // Friday night
		expect(dayKind(at('2026-12-19T12:00'), ZONE)).toBe('saturday');
		expect(dayKind(at('2026-12-25T12:00'), ZONE)).toBe('sunday');
	});

	it('finds the next one, today counting', () => {
		expect(nextDay('weekday', at('2026-12-16T12:00'), ZONE)).toBe(at('2026-12-16T00:00'));
		expect(nextDay('saturday', at('2026-12-16T12:00'), ZONE)).toBe(at('2026-12-19T00:00'));
		expect(nextDay('weekday', at('2026-12-19T12:00'), ZONE)).toBe(at('2026-12-21T00:00'));
	});
});

describe('the spacing between trains', () => {
	it('gives each gap, the average and the longest, in any order', () => {
		const t = at('2026-12-16T12:00');
		expect(gapsOf([t + 18 * 60_000, t, t + 4 * 60_000])).toEqual({ gaps: [4, 14], average: 9, longest: 14 });
		expect(gapsOf([t])).toBeNull();
		expect(gapsOf([])).toBeNull();
	});
});
