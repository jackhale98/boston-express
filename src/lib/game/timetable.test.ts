import { afterEach, describe, expect, it } from 'vitest';
import { clearSchedules, type Schedule, useSchedule } from '../schedule';
import { fixtureNet } from './fixtures';
import { buildGraph, estimateMinutes, legTiming, plan, waitFor, WAIT } from './routing';

// The made-up network with a timetable: line A every 4 minutes at weekday midday and every 15 on Sunday,
// A1 to A5 in 8 minutes; the Commuter Rail A5 to F2 at 7:50 and 8:50 on weekdays, 20 minutes to A1.
const zeros = (n: number) => Array.from({ length: 10 }, () => n);
const schedule: Schedule = {
	v: 1,
	city: 'test',
	dates: {},
	bands: [],
	r: {
		A: {
			pace: zeros(1).map((x, i) => (i === 1 ? 1.25 : x)),
			d: {
				'0': {
					c: [{ s: ['a1', 'a2', 'a3', 'a4', 'a5'], t: [0, 120, 240, 360, 480] }],
					h: Object.fromEntries(['a1', 'a2', 'a3', 'a4'].map((s) => [s, [6, 3, 4, 3, 6, 10, 8, 12, 15, 20]])),
					e: {}
				}
			}
		},
		'CR-C': {
			pace: zeros(1),
			d: { '0': { c: [{ s: ['a5', 'a1', 'f1', 'f2'], t: [0, 1200, 1800, 2400], x: [[470, 530], [], []] }], h: { a5: [0, 60, 60, 0, 0, 0, 0, 0, 0, 0] }, e: {} } }
		}
	}
};
const wednesday = (hhmm: string) => Date.parse(`2026-12-16T${hhmm}:00-05:00`);

afterEach(() => clearSchedules());

describe('trips timed by the real timetable', () => {
	it('rides each hop for the time the timetable gives', () => {
		const net = { ...fixtureNet(), schedule };
		const g = buildGraph(net);
		expect(g.a1.find((e) => e.to === 'a2' && e.routeId === 'A')!.minutes).toBe(2);
		const legs = plan(net, g, 'a1', 'a5')!;
		expect(legs[0].minutes).toBe(8);
	});

	it('waits for the line as often as it comes at that hour, and longer when it comes less', () => {
		const net = { ...fixtureNet(), schedule };
		const legs = plan(net, buildGraph(net), 'a1', 'a5')!;
		expect(waitFor(legs[0])).toBeCloseTo(0.6 * 4); // weekday midday when no time is given
		expect(waitFor(legs[0], wednesday('08:00'))).toBeCloseTo(0.6 * 3);
		expect(waitFor(legs[0], Date.parse('2026-12-20T12:00:00-05:00'))).toBeCloseTo(0.6 * 15); // Sunday
		// The morning rush runs a quarter slower.
		expect(estimateMinutes(legs, 3, wednesday('08:00'))).toBe(Math.round(0.6 * 3 + 8 * 1.25));
	});

	it('takes the Commuter Rail train by train: the wait is until the next one leaves', () => {
		const net = { ...fixtureNet(), schedule };
		const g = buildGraph(net, { modes: ['subway', 'commuter'] });
		const leg = plan(net, g, 'a5', 'a1', { modeWeight: { subway: 10 } })!.find((l) => l.routeId === 'CR-C')!;
		expect(legTiming(leg, wednesday('07:40'))).toEqual({ wait: 10, ride: 20 });
		expect(legTiming(leg, wednesday('07:55'))).toEqual({ wait: 55, ride: 20 }); // just missed the 7:50
	});

	it('falls back to typical times where there is no timetable', () => {
		const legs = plan(fixtureNet(), buildGraph(fixtureNet()), 'a1', 'a5')!;
		expect(waitFor(legs[0])).toBe(WAIT.subway);
	});
});
