import { afterEach, describe, expect, it } from 'vitest';
import { clearSchedules, type Schedule } from '#lib/schedule.ts';
import { fixtureNet } from '#lib/game/fixtures.ts';
import { buildGraph, plan, serviceHandling, doorMinutes } from '#lib/game/routing.ts';
import type { PredictingVehicle } from '#lib/game/predicted.ts';
import { firstTrain, lastCallFor, shutWords } from './departure.ts';

// Line A every few minutes, its last train at 12:30 am; the railroad A5 to A1 at 7:50 and 8:50 on weekdays.
const zeros = (n: number) => Array.from({ length: 10 }, () => n);
const each = <T>(v: T) => Object.fromEntries(['a1', 'a2', 'a3', 'a4'].map((s) => [s, v]));
const schedule: Schedule = {
	v: 1,
	city: 'test',
	dates: {},
	bands: [],
	r: {
		A: { pace: zeros(1), d: { '0': { c: [{ s: ['a1', 'a2', 'a3', 'a4', 'a5'], t: [0, 120, 240, 360, 480] }], h: each([6, 3, 4, 3, 6, 10, 8, 12, 15, 20]), e: each([300, 1470, 360, 1500, 420, 1410]) } } },
		'CR-C': { pace: zeros(1), d: { '0': { c: [{ s: ['a5', 'a1', 'f1', 'f2'], t: [0, 1200, 1800, 2400], x: [[470, 530], [], []] }], h: { a5: [0, 60, 60, 0, 0, 0, 0, 0, 0, 0] }, e: {} } } }
	}
};
const at = (day: string, hhmm: string) => Date.parse(`2026-12-${day}T${hhmm}:00-05:00`);
const net = () => ({ ...fixtureNet(), schedule });
const railroad = () => {
	const n = net();
	return plan(n, buildGraph(n, { modes: ['subway', 'commuter'] }), 'a5', 'a1', { modeWeight: { subway: 10 } })!;
};
const subway = () => {
	const n = net();
	return plan(n, buildGraph(n), 'a1', 'a5')!;
};
afterEach(() => clearSchedules());

describe('the train a job would catch', () => {
	it('is the railroad’s next one, to be taken by the minute it leaves', () => {
		const legs = railroad();
		expect(firstTrain({ legs, service: 'standard' }, 3, at('16', '07:40'), {})).toEqual({ routeId: 'CR-C', from: 'a5', dep: at('16', '07:50'), takeBy: at('16', '07:50') });
		expect(firstTrain({ legs, service: 'standard' }, 3, at('16', '07:51'), {})!.dep).toBe(at('16', '08:50'));
	});
	it('counts economy’s wait at the freight door, and taking it at the last moment still catches that train', () => {
		const legs = railroad();
		const o = { legs, service: 'economy' as const };
		const c = firstTrain(o, 3, at('16', '07:20'), {})!;
		expect(c.dep - c.takeBy!).toBe(doorMinutes(legs[0], 'economy') * 60_000);
		expect(firstTrain(o, 3, c.takeBy!, {})!.dep).toBe(c.dep);
		expect(firstTrain(o, 3, c.takeBy! + 60_000, {})!.dep).toBeGreaterThan(c.dep);
	});
	it('is a subway line’s next predicted train there, never one that skips it or runs the other way', () => {
		const legs = subway();
		const now = at('16', '12:00');
		const a = legs[0].accept[0];
		const v = (id: string, min: number, more: object = {}) => ({ id, routeId: a.routeId, direction: a.direction, arrivals: [['a1', now + min * 60_000]], ...more }) as unknown as PredictingVehicle;
		const o = { legs, service: 'standard' as const };
		// None predicted there yet: about when one comes, by how often the line does.
		const about = firstTrain(o, 3, now, {})!;
		expect(about).toMatchObject({ routeId: 'A', from: 'a1', about: true });
		expect((about.dep - now) / 60_000).toBeCloseTo(0.6 * 4);
		const cars = { late: v('late', 9), next: v('next', 4), gone: v('gone', -1), skips: v('skips', 1, { skips: ['a1'] }), back: v('back', 2, { direction: 1 - a.direction }) };
		expect(firstTrain(o, 3, now, cars)).toEqual({ routeId: a.routeId, from: 'a1', dep: now + 4 * 60_000});
	});
});

describe('tonight’s last call', () => {
	it('is the last minute that still makes the last train, and is only named when it is near', () => {
		const o = { legs: subway(), service: 'standard' as const };
		expect(lastCallFor(o, serviceHandling(3), at('16', '21:00'))).toBeNull();
		const call = lastCallFor(o, 3, at('16', '23:45'))!;
		expect(call).toBeGreaterThan(at('17', '00:00'));
		expect(call).toBeLessThan(at('17', '00:30'));
		// The same answer as the clock comes nearer; none once it has passed.
		expect(lastCallFor(o, 3, at('17', '00:05'))).toBe(call);
		expect(lastCallFor(o, 3, call + 60_000)).toBeNull();
	});
});

describe('a railroad’s last train', () => {
	it('is still caught with nothing in hand: its last call is the minute that catches it', () => {
		const n = { ...net(), schedule: { ...schedule, r: { ...schedule.r, 'CR-C': { ...schedule.r['CR-C'], d: { '0': { ...schedule.r['CR-C'].d['0'], e: { a5: [470, 530, 0, 0, 0, 0] } } } } } } } as ReturnType<typeof net>;
		const legs = plan(n, buildGraph(n, { modes: ['subway', 'commuter'] }), 'a5', 'a1', { modeWeight: { subway: 10 } })!;
		const o = { legs, service: 'standard' as const };
		expect(lastCallFor(o, 3, at('16', '08:10'))).toBe(at('16', '08:50'));
		expect(firstTrain(o, 3, at('16', '08:50'), {})!.dep).toBe(at('16', '08:50'));
	});
});

describe('a job outside its hours', () => {
	const clock = (t: number) => `t${t}`;
	it('says when it opens, or that it has closed', () => {
		expect(shutWords({ hours: [6, 9] }, 5, 0, clock)).toBe('Opens at 6 am');
		expect(shutWords({ hours: [6, 9] }, 6, 0, clock)).toBeNull();
		expect(shutWords({ hours: [17, 24] }, 9, 0, clock)).toBe('Opens at 5 pm');
		expect(shutWords({ hours: [6, 12] }, 12, 0, clock)).toBe('Closed at noon');
		expect(shutWords({ open: [10, 20] }, 12, 5, clock)).toBe('Opens at t10');
		expect(shutWords({ open: [10, 20] }, 12, 21, clock)).toBe('Closed at t20');
		expect(shutWords({}, 3, 0, clock)).toBeNull();
	});
});
