import { describe, expect, it } from 'vitest';
import { BOSTON } from './city/boston';
import { type Contract, type Ctx, type GameState, newGame, routeOptionsFor, settle } from './engine';
import { fixtureNet } from './fixtures';
import { chartersTo, tierIndex } from './meta';
import { buildGraph } from './routing';

const net = fixtureNet();
const graph = buildGraph(net);
const T0 = Date.parse('2026-12-17T15:00:00Z');
const ctx = (now: number): Ctx => ({ city: BOSTON, net, graph, now });
const rich = (): GameState => ({ ...newGame(T0), cash: 20_000, charters: chartersTo(BOSTON, tierIndex(BOSTON, 'mainline')), building: { stage: 2 } });
const job: Contract = { id: 'd#1', day: '2026-12-17', kind: 'parcels', goods: 'parcels', crates: 4, from: 'a1', to: 'a5', km: 3, bestMin: 20, windowMin: 30, rate: 1.6 };
const alert = { id: 'al', effect: 'SUSPENSION', severity: 7, routes: ['A'], stops: ['a2', 'a3', 'a4'], short: 'No A trains', lifecycle: 'NEW', active: [] } as never;
const standard = <T extends { service?: string }>(o: T[]): T => o.find((x) => x.service === 'standard') ?? o[0];

describe('extra time for trouble already on the lines', () => {
	it('stretches the window by what the closure adds, and says why', () => {
		const plain = settle(rich(), { type: 'accept', contract: job, option: standard(routeOptionsFor(rich(), ctx(T0), 'a1', 'a5')) }, ctx(T0));
		expect(plain.shipments[0].allowance).toBeUndefined();
		const today = routeOptionsFor(rich(), ctx(T0), 'a1', 'a5', [alert]);
		expect(today.length).toBeGreaterThan(0);
		const s = settle(rich(), { type: 'accept', contract: job, option: standard(today), alerts: [alert] }, ctx(T0));
		const sh = s.shipments[0];
		expect(sh.allowance).toBeGreaterThan(2);
		expect(sh.allowance).toBeLessThanOrEqual(job.windowMin);
		expect(sh.window).toBe(plain.shipments[0].window + sh.allowance!);
		expect(s.log[0].text).toMatch(/extra minutes allowed for trouble on the A Line/);
	});

	it('gives nothing for trouble that starts after the job is taken', () => {
		let s = settle(rich(), { type: 'accept', contract: job, option: standard(routeOptionsFor(rich(), ctx(T0), 'a1', 'a5')) }, ctx(T0));
		const w = s.shipments[0].window;
		s = settle(s, { type: 'tick', vehicles: [], alerts: [alert] }, ctx(T0 + 60_000));
		expect(s.shipments[0].window).toBe(w);
	});
});

import { quickTrip } from './engine';
describe('what a job clears a minute', () => {
	it('times the trip the way it would really go, longer when a closure forces a detour', () => {
		const plain = quickTrip(rich(), ctx(T0), job)!;
		const today = quickTrip(rich(), ctx(T0), job, [alert])!;
		expect(plain.minutes).toBeGreaterThan(0);
		expect(plain.tariff).toBeGreaterThan(0);
		expect(today.minutes).toBeGreaterThan(plain.minutes);
	});

	it('has no trip when every way there is shut, and says when the last trains go before it gets there', () => {
		const shut = { ...(alert as object), routes: net.routes.map((r) => r.id), stops: [] } as never;
		expect(quickTrip(rich(), ctx(T0), job, [shut])).toBeNull();
		expect(quickTrip(rich(), ctx(T0), job)!.late).toBeUndefined();
		// 12:28 am: service ends about 12:30.
		expect(quickTrip(rich(), ctx(Date.parse('2026-12-17T05:28:00Z')), job)!.late).toBe(true);
	});
});
