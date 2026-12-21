import { afterEach, describe, expect, it } from 'vitest';
import { firstBalance } from './firstBalance';
import { clearSchedules, type Schedule, useSchedule } from '../schedule';
import { fixtureNet } from './fixtures';
import { BOSTON } from './city/boston';
import { type Contract, newGame, routeOptionsFor, settle } from './engine';
import { buildGraph, estimateMinutes, lastTrains, legTiming, makeOption, plan, waitFor, WAIT } from './routing';
import { ECONOMY_WAIT } from './engine/tuning';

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
					// First and last trains: weekdays 5:00 am to 12:30 am, Saturdays 6:00 to 1:00, Sundays 7:00 to 11:30 pm.
					e: Object.fromEntries(['a1', 'a2', 'a3', 'a4'].map((s) => [s, [300, 1470, 360, 1500, 420, 1410]]))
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

	it('times economy from when its turn at the door is over: a train leaving in 2 minutes is gone, so the next one', () => {
		firstBalance();
		const net = { ...fixtureNet(), schedule };
		const g = buildGraph(net, { modes: ['subway', 'commuter'] });
		const legs = plan(net, g, 'a5', 'a1', { modeWeight: { subway: 10 } })!;
		expect(legs.map((l) => l.routeId)).toEqual(['CR-C']);
		const at = wednesday('07:48');
		const standard = makeOption(net, legs, { at, service: 'standard', handlingMinutes: 3 });
		const economy = makeOption(net, legs, { at, service: 'economy', handlingMinutes: 3 });
		expect(standard.minutes).toBe(2 + 20); // the 7:50
		// Three minutes at the door, then the 8:50: not the 7:50 plus three minutes.
		expect(economy.minutes).toBe(ECONOMY_WAIT + 59 + 20);
		expect(estimateMinutes(legs, 3, at, true)).toBe(economy.minutes);
		// Windows are built on standard timings, which don't change.
		expect(estimateMinutes(legs, 3, at)).toBe(standard.minutes);
		// On a frequent line it is still the wait at the door on top of the usual.
		const a = plan(net, buildGraph(net), 'a1', 'a5')!;
		const noon = wednesday('12:00');
		expect(makeOption(net, a, { at: noon, service: 'economy', handlingMinutes: 3 }).minutes).toBe(makeOption(net, a, { at: noon, handlingMinutes: 3 }).minutes + ECONOMY_WAIT * a.length);
	});

	it('falls back to typical times where there is no timetable', () => {
		const legs = plan(fixtureNet(), buildGraph(fixtureNet()), 'a1', 'a5')!;
		expect(waitFor(legs[0])).toBe(WAIT.subway);
	});

	it('knows each line’s real last train: a close call before it, a wait for the morning after it', () => {
		const net = { ...fixtureNet(), schedule };
		const legs = plan(net, buildGraph(net), 'a1', 'a5')!;
		expect(lastTrains(legs, 3, wednesday('21:00'))).toBeNull(); // hours in hand
		expect(lastTrains(legs, 3, Date.parse('2026-12-17T00:25:00-05:00'))).toMatchObject({ status: 'close' });
		expect(lastTrains(legs, 3, Date.parse('2026-12-17T00:45:00-05:00'))).toMatchObject({ status: 'miss' });
		// After the last train the wait runs to the first one at 5:00 am.
		const t = legTiming(legs[0], Date.parse('2026-12-17T00:45:00-05:00'));
		expect(Math.round(t.wait)).toBe(255 + Math.round(0.6 * 6));
	});

	it('gives a job taken on a Sunday the extra time its sparser timetable needs, and says so', () => {
		firstBalance();
		const net = { ...fixtureNet(), schedule };
		const graph = buildGraph(net);
		const sunday = Date.parse('2026-12-20T12:00:00-05:00');
		const ctx = { city: BOSTON, net, graph, now: sunday };
		const job: Contract = { id: 'd#1', day: '2026-12-20', kind: 'parcels', goods: 'parcels', crates: 4, from: 'a1', to: 'a5', km: 3, bestMin: 5, windowMin: 30, rate: 1.6 };
		const g0 = { ...newGame(sunday), cash: 500 };
		const opt = routeOptionsFor(g0, ctx, 'a1', 'a5').find((o) => o.service === 'standard')!;
		const s = settle(g0, { type: 'accept', contract: job, option: opt }, ctx);
		// Midday every 4 minutes, Sunday every 15: about 6.6 minutes more waiting.
		expect(s.shipments[0].allowance).toBe(7);
		expect(s.shipments[0].window).toBe(37);
		expect(s.log[0].text).toMatch(/7 extra minutes allowed for the Sunday timetable/);
	});
});
