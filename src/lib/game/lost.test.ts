// A train that leaves the feed mid-ride, and catching up after time away: only evidence delivers cargo.
// Built from the engine audit's demonstrations (demo-bugs.ts: F1 and F2).
import { describe, expect, it } from 'vitest';
import { BOSTON } from './city/boston';
import { newGame, settle, type AlertView, type Contract, type Ctx, type GameState, type VehicleView } from './engine';
import { fixtureNet } from './fixtures';
import { buildGraph, options, rideFor } from './routing';

const net = fixtureNet();
const graph = buildGraph(net);
const T0 = Date.parse('2026-12-15T17:00:00Z'); // a Tuesday, noon in Boston
const MIN = 60_000;
const ctx = (now: number): Ctx => ({ city: BOSTON, net, graph, now });
const job = (id = '2026-12-15#1', from = 'a1', to = 'a5'): Contract => ({ id, day: '2026-12-15', kind: 'parcels', goods: 'parcels', crates: 4, from, to, km: 3, bestMin: 12, windowMin: 18, rate: 1.6 });
const veh = (id: string, stop: string, status = 'STOPPED_AT', prevStop: string | null = null, extra: Partial<VehicleView> = {}): VehicleView => ({
	id,
	label: id,
	routeId: 'A',
	direction: 0,
	status,
	stop,
	prevStop,
	headsign: 'A5',
	carriages: [],
	tripId: `trip-${id}`,
	...extra
});
const suspended: AlertView = { id: 'x', effect: 'SUSPENSION', severity: 7, routes: ['A'], stops: [], short: 'Suspended', lifecycle: 'NEW' };

/** A 4-crate job from a1 to a5 on line A, boarded on train T1 at a1 and seen at a2. */
function aboard(): { s: GameState; t: number; legMin: number } {
	let s = newGame(T0, 'boston');
	s.cash = 1000;
	const opts = options(net, graph, 'a1', 'a5', { handlingMinutes: 5 });
	const o = opts.find((x) => x.service === 'standard' && x.legs.length === 1)!;
	s = settle(s, { type: 'accept', contract: job(), option: o }, ctx(T0));
	s = settle(s, { type: 'tick', vehicles: [veh('T1', 'a1')], alerts: [] }, ctx(T0 + 10_000));
	expect(s.shipments[0].lots[0].vehicleId).toBe('T1');
	s = settle(s, { type: 'tick', vehicles: [veh('T1', 'a2', 'STOPPED_AT', 'a1')], alerts: [] }, ctx(T0 + 60_000));
	return { s, t: T0 + 60_000, legMin: o.legs[0].minutes };
}

/** Tick every 30 s from `t` for `minutes`, with the same feed each time. */
function run(s: GameState, t: number, minutes: number, vehicles: VehicleView[], alerts: AlertView[] = []): { s: GameState; t: number } {
	const end = t + minutes * MIN;
	while (t < end) {
		t += 30_000;
		s = settle(s, { type: 'tick', vehicles, alerts }, ctx(t));
	}
	return { s, t };
}

describe('a train that leaves the feed mid-ride (F1)', () => {
	it('does not deliver cargo whose train vanished on a suspended line: it is put off at its last stop and held', () => {
		let { s, t } = aboard();
		({ s, t } = run(s, t, 20, [], [suspended]));
		const sh = s.shipments[0];
		expect(sh.status).toBe('active');
		expect(sh.lots[0].at).toBe('a2');
		expect(sh.lots[0].state).not.toBe('riding');
		expect(sh.stranded).toMatch(/Suspended/);
		expect(s.log.some((e) => e.code === 'held' && /left service short of A5/.test(e.text))).toBe(true);
		expect(s.cash).toBeLessThan(1000);
	});

	it('puts cargo off where its train was last seen when the train leaves service and others keep running', () => {
		let { s, t } = aboard();
		// Another A train runs on; T1 is gone.
		({ s, t } = run(s, t, 5, [veh('T9', 'a4', 'STOPPED_AT', 'a3')]));
		const lot = s.shipments[0].lots[0];
		expect(s.shipments[0].status).toBe('active');
		expect(lot.at).toBe('a2');
		expect(['handling', 'waiting']).toContain(lot.state);
		expect(lot.legs[lot.leg].from).toBe('a2');
		expect(lot.legs.at(-1)!.to).toBe('a5');
	});

	it('rides out a brief gap in the feed', () => {
		let { s, t } = aboard();
		({ s, t } = run(s, t, 2, [veh('T9', 'a4')]));
		expect(s.shipments[0].lots[0].state).toBe('riding');
		expect(s.shipments[0].lots[0].vehicleId).toBe('T1');
		s = settle(s, { type: 'tick', vehicles: [veh('T1', 'a5', 'STOPPED_AT', 'a4')], alerts: [] }, ctx(t + 30_000));
		expect(s.shipments[0].status).toBe('delivered');
		expect(s.shipments[0].lots[0].estimated).toBeUndefined();
	});

	it('delivers cargo whose train was last seen pulling into the end of the leg, no later than it went', () => {
		let { s, t } = aboard();
		s = settle(s, { type: 'tick', vehicles: [veh('T1', 'a5', 'IN_TRANSIT_TO', 'a4')], alerts: [] }, ctx((t += 4 * MIN)));
		const goneAt = t + 30_000;
		({ s, t } = run(s, t, 5, [veh('T9', 'a2')]));
		const sh = s.shipments[0];
		expect(sh.status).toBe('delivered');
		expect(sh.lots[0].estimated).toBe(true);
		expect(sh.deliveredAt!).toBeLessThanOrEqual(goneAt);
		expect(sh.deliveredAt!).toBeGreaterThanOrEqual(t - 5 * MIN);
	});

	it('delivers cargo on a trip that ends at its stop once the train left the stop before it', () => {
		let { s, t } = aboard();
		s = settle(s, { type: 'tick', vehicles: [veh('T1', 'a4', 'STOPPED_AT', 'a3')], alerts: [] }, ctx((t += 3 * MIN)));
		({ s, t } = run(s, t, 5, [veh('T9', 'a2')]));
		expect(s.shipments[0].status).toBe('delivered');
	});

	it('waits while the whole line is missing from the feed and nothing says it is in trouble', () => {
		let { s, t } = aboard();
		({ s, t } = run(s, t, 20, [veh('B1', 'b2', 'STOPPED_AT', null, { routeId: 'B', headsign: 'B5' })]));
		expect(s.shipments[0].lots[0].state).toBe('riding');
		// The line comes back without T1: it was taken out of service.
		({ s, t } = run(s, t, 1, [veh('T9', 'a3')]));
		expect(s.shipments[0].lots[0].at).toBe('a2');
		expect(s.shipments[0].lots[0].state).not.toBe('riding');
	});

	it('takes a train that went while no one watched as arrived by the planner’s own ride time, unless its line is suspended', () => {
		const { s, t } = aboard();
		const lot = s.shipments[0].lots[0];
		const due = lot.boardedAt! + rideFor(lot.legs[0], lot.boardedAt) * MIN;
		// The app was in the background for three and a half minutes (too short to catch up): T1 had gone when it looked again.
		const later = t + 3.5 * MIN;
		let calm = settle(s, { type: 'tick', vehicles: [veh('T9', 'a2')], alerts: [] }, ctx(later));
		expect(calm.shipments[0].lots[0].state).toBe('riding');
		calm = run(calm, later, (due - later) / MIN + 1, [veh('T9', 'a2')]).s;
		expect(calm.shipments[0].status).toBe('delivered');
		expect(calm.shipments[0].deliveredAt).toBe(due);
		expect(calm.shipments[0].lots[0].estimated).toBe(true);
		const rough = settle(s, { type: 'tick', vehicles: [], alerts: [suspended] }, ctx(later));
		expect(rough.shipments[0].status).toBe('active');
		expect(rough.shipments[0].lots[0].at).toBe('a2');
		expect(rough.log.some((e) => e.code === 'held' && /wasn’t seen again/.test(e.text))).toBe(true);
	});

	it('gives the same answer however often it is ticked (phone every 10 s, server every 15 s, overnight every 2 min)', () => {
		const out = [10_000, 15_000, 120_000].map((step) => {
			let { s, t } = aboard();
			const end = t + 20 * MIN;
			while (t < end) s = settle(s, { type: 'tick', vehicles: [veh('T9', 'a4')], alerts: [] }, ctx((t += step)));
			return [s.shipments[0].status, s.shipments[0].lots[0].at];
		});
		expect(out).toEqual([
			['active', 'a2'],
			['active', 'a2'],
			['active', 'a2']
		]);
	});
});
