// A train that leaves the feed mid-ride, and catching up after time away: only evidence delivers cargo.
// Built from the engine audit's demonstrations (demo-bugs.ts: F1 and F2).
import { afterEach, describe, expect, it } from 'vitest';
import { clearSchedules, type Schedule } from '../schedule';
import { BOSTON } from './city/boston';
import { chartersTo } from './meta';
import { newGame, settle, type AlertView, type Contract, type Ctx, type GameState, type VehicleView } from './engine';
import { fixtureNet } from './fixtures';
import { buildGraph, options, rideFor } from './routing';
import { boardable, MISSED_TO_HOLD, skippingAhead } from './engine/movement';
import { packLive, unpackLive } from '../livewire';
import type { LiveSnapshot } from '../feed';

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

describe('catching up after time away (F2)', () => {
	it('follows a train still in the feed instead of finishing the ride by the clock', () => {
		let { s } = aboard();
		// Away 25 minutes; the train is still stalled at a2 when the app looks again.
		const back = T0 + 25 * MIN;
		s = settle(s, { type: 'tick', vehicles: [veh('T1', 'a2', 'STOPPED_AT', 'a1')], alerts: [] }, ctx(back));
		let lot = s.shipments[0].lots[0];
		expect(s.shipments[0].status).toBe('active');
		expect(lot.state).toBe('riding');
		expect(lot.vehicleId).toBe('T1');
		// It moves again and gets there: a delivery seen, not estimated.
		s = settle(s, { type: 'tick', vehicles: [veh('T1', 'a5', 'STOPPED_AT', 'a4')], alerts: [] }, ctx(back + 6 * MIN));
		lot = s.shipments[0].lots[0];
		expect(s.shipments[0].status).toBe('delivered');
		expect(lot.estimated).toBeUndefined();
		expect(s.shipments[0].deliveredAt).toBe(back + 6 * MIN);
	});

	it('counts a train seen past the stop on its run as having called there while no one looked', () => {
		let { s } = aboard();
		const leg = s.shipments[0].lots[0].legs[0];
		// a1 to a3 on the same train: it is at a5 when the app looks again.
		s.shipments[0].lots[0].legs = [{ ...leg, to: 'a3', stops: ['a1', 'a2', 'a3'], minutes: 4 }];
		s.shipments[0].contract.to = 'a3';
		const back = T0 + 20 * MIN;
		s = settle(s, { type: 'tick', vehicles: [veh('T1', 'a5', 'STOPPED_AT', 'a4')], alerts: [] }, ctx(back));
		expect(s.shipments[0].status).toBe('delivered');
		expect(s.shipments[0].lots[0].estimated).toBe(true);
		expect(s.shipments[0].deliveredAt).toBeLessThan(back);
	});

	it('does not ride cargo on a line suspended throughout the time away: it is held, and the log says why', () => {
		let s = newGame(T0, 'boston');
		s.cash = 1000;
		const o = options(net, graph, 'a1', 'a5', { handlingMinutes: 5 }).find((x) => x.service === 'standard' && x.legs.length === 1)!;
		s = settle(s, { type: 'accept', contract: job(), option: o }, ctx(T0));
		s = settle(s, { type: 'tick', vehicles: [], alerts: [suspended] }, ctx(T0 + 40 * MIN));
		const sh = s.shipments[0];
		expect(sh.status).toBe('active');
		expect(sh.lots[0].at).toBe('a1');
		expect(sh.stranded).toMatch(/Suspended/);
		expect(s.log.some((e) => e.code === 'held')).toBe(true);
	});

	it('puts cargo off at its last known stop when its train went missing on a line suspended now', () => {
		let { s } = aboard();
		s = settle(s, { type: 'tick', vehicles: [], alerts: [suspended] }, ctx(T0 + 40 * MIN));
		const sh = s.shipments[0];
		expect(sh.status).toBe('active');
		expect(sh.lots[0].at).toBe('a2');
		expect(s.log.some((e) => e.code === 'held' && /dispatcher’s estimate/.test(e.text))).toBe(true);
	});

	it('holds heavy freight at a change whose elevator is out, as a live tick would', () => {
		let s = newGame(T0, 'boston');
		s.cash = 1000;
		s.charters = chartersTo(BOSTON, 1);
		const o = options(net, graph, 'a1', 'b5', { handlingMinutes: 5 }).find((x) => x.service === 'standard' && x.legs.length === 2)!;
		expect(o.legs[0].to).toBe('a3');
		s = settle(s, { type: 'accept', contract: { ...job('2026-12-15#2', 'a1', 'b5'), kind: 'heavy', goods: 'machinery' }, option: o }, ctx(T0));
		const lift: AlertView = { id: 'l', effect: 'ELEVATOR_CLOSURE', severity: 3, routes: [], stops: ['a3'], short: 'Elevator out', lifecycle: 'NEW' };
		s = settle(s, { type: 'tick', vehicles: [], alerts: [lift] }, ctx(T0 + 90 * MIN));
		const sh = s.shipments[0];
		expect(sh.status).toBe('active');
		expect(sh.lots[0].at).toBe('a3');
		expect(sh.stranded).toMatch(/Elevator out/);
	});

	it('still settles everything on an estimate when the app has no feed to go by', () => {
		let { s } = aboard();
		s = settle(s, { type: 'catchup' }, ctx(T0 + 3 * 3600_000));
		expect(s.shipments[0].status).toBe('delivered');
		expect(s.shipments[0].lots[0].estimated).toBe(true);
		expect(s.log.some((e) => e.code.startsWith('delivered') && /dispatcher’s estimate/.test(e.text))).toBe(true);
	});

	it('takes the feed with the app’s catch-up, and settles the same as a tick would', () => {
		const { s } = aboard();
		const back = T0 + 25 * MIN;
		const feed = { vehicles: [veh('T1', 'a2', 'STOPPED_AT', 'a1')], alerts: [] };
		const viaCatchup = settle(s, { type: 'catchup', ...feed }, ctx(back));
		expect(viaCatchup.shipments[0].lots[0].state).toBe('riding');
		const viaTick = settle(s, { type: 'tick', ...feed }, ctx(back));
		const where = (x: typeof s) => x.shipments.map((sh) => [sh.status, sh.lots.map((l) => [l.state, l.at, l.vehicleId, l.leg])]);
		expect(where(viaTick)).toEqual(where(viaCatchup));
	});
});

describe('catching up by the planner’s ride times (F2)', () => {
	// Line A runs a1 to a5 in 8 minutes by the timetable, a quarter slower at the morning rush.
	const zeros = Array.from({ length: 10 }, () => 1);
	const schedule: Schedule = {
		v: 1,
		city: 'test',
		dates: {},
		bands: [],
		r: {
			A: {
				pace: zeros.map((x, i) => (i === 1 ? 1.25 : x)),
				d: {
					'0': {
						c: [{ s: ['a1', 'a2', 'a3', 'a4', 'a5'], t: [0, 120, 240, 360, 480] }],
						h: Object.fromEntries(['a1', 'a2', 'a3', 'a4'].map((x) => [x, [6, 3, 4, 3, 6, 10, 8, 12, 15, 20]])),
						e: Object.fromEntries(['a1', 'a2', 'a3', 'a4'].map((x) => [x, [300, 1470, 360, 1500, 420, 1410]]))
					}
				}
			}
		}
	};
	afterEach(() => clearSchedules());

	it('finishes a ride at the rush hour’s pace, not the midday timetable minutes', () => {
		const tnet = { ...fixtureNet(), schedule };
		const tgraph = buildGraph(tnet);
		const tctx = (now: number): Ctx => ({ city: BOSTON, net: tnet, graph: tgraph, now });
		const rush = Date.parse('2026-12-16T08:00:00-05:00');
		let s = newGame(rush, 'boston');
		s.cash = 1000;
		const o = options(tnet, tgraph, 'a1', 'a5', { handlingMinutes: 5 }).find((x) => x.service === 'standard' && x.legs.length === 1)!;
		expect(o.legs[0].minutes).toBe(8);
		s = settle(s, { type: 'accept', contract: { ...job(), day: '2026-12-16', id: '2026-12-16#1' }, option: o }, tctx(rush));
		s = settle(s, { type: 'tick', vehicles: [veh('T1', 'a1')], alerts: [] }, tctx(rush + 10_000));
		const boarded = s.shipments[0].lots[0].boardedAt!;
		s = settle(s, { type: 'tick', vehicles: [veh('T9', 'a2')], alerts: [] }, tctx(rush + 40 * MIN));
		expect(s.shipments[0].status).toBe('delivered');
		expect(s.shipments[0].deliveredAt).toBe(boarded + 10 * MIN);
	});
});

describe('trains running past a platform without calling', () => {
	/** A 4-crate job from a2 to a5 on line A, waiting on the platform at a2. */
	function waiting(): { s: GameState; t: number } {
		let s = newGame(T0, 'boston');
		s.cash = 1000;
		const o = options(net, graph, 'a2', 'a5', { handlingMinutes: 5 }).find((x) => x.service === 'standard' && x.legs.length === 1)!;
		s = settle(s, { type: 'accept', contract: job('2026-12-15#2', 'a2', 'a5'), option: o }, ctx(T0));
		const t = T0 + 10 * MIN;
		s = settle(s, { type: 'tick', vehicles: [], alerts: [] }, ctx(t));
		expect(s.shipments[0].lots[0].state).toBe('waiting');
		return { s, t };
	}
	// Last seen at a1, now heading for a3: it never called at a2.
	const past = (id: string) => veh(id, 'a3', 'IN_TRANSIT_TO', 'a1');

	it('holds the cargo once two trains have gone by, with no alert to say the platform is shut', () => {
		let { s, t } = waiting();
		s = settle(s, { type: 'tick', vehicles: [past('T1')], alerts: [] }, ctx((t += 30_000)));
		expect(s.shipments[0].stranded).toBeUndefined();
		s = settle(s, { type: 'tick', vehicles: [past('T1')], alerts: [] }, ctx((t += 30_000)));
		expect(s.shipments[0].stranded).toBeUndefined(); // the same train, seen again
		s = settle(s, { type: 'tick', vehicles: [past('T2')], alerts: [] }, ctx((t += 30_000)));
		expect(s.shipments[0].stranded).toMatch(/running past A2 without stopping/i);
		expect(s.log.some((e) => e.code === 'held')).toBe(true);
	});

	it('forgets them when a train calls, and boards it', () => {
		let { s, t } = waiting();
		s = settle(s, { type: 'tick', vehicles: [past('T1')], alerts: [] }, ctx((t += 30_000)));
		s = settle(s, { type: 'tick', vehicles: [veh('T3', 'a2', 'STOPPED_AT', 'a1')], alerts: [] }, ctx((t += 30_000)));
		const lot = s.shipments[0].lots[0];
		expect(lot.state).toBe('riding');
		expect(lot.passed).toBeUndefined();
		s = settle(s, { type: 'tick', vehicles: [past('T2')], alerts: [] }, ctx((t += 30_000)));
		expect(s.shipments[0].stranded).toBeUndefined();
	});
});

describe('trains predicted to run past a platform', () => {
	function waiting(): { s: GameState; t: number } {
		let s = newGame(T0, 'boston');
		s.cash = 1000;
		const o = options(net, graph, 'a2', 'a5', { handlingMinutes: 5 }).find((x) => x.service === 'standard' && x.legs.length === 1)!;
		s = settle(s, { type: 'accept', contract: job('2026-12-15#3', 'a2', 'a5'), option: o }, ctx(T0));
		const t = T0 + 10 * MIN;
		s = settle(s, { type: 'tick', vehicles: [], alerts: [] }, ctx(t));
		return { s, t };
	}
	// On their way to a2 from a1, each with the stations its trip skips.
	const coming = (id: string, skips?: string[], stop = 'a1', status = 'IN_TRANSIT_TO') => veh(id, stop, status, null, skips ? { skips } : {});

	it('holds the cargo at once when the next two trains both skip its station, before either goes by', () => {
		let { s, t } = waiting();
		s = settle(s, { type: 'tick', vehicles: [coming('T1', ['a2'], 'a2'), coming('T2', ['a2'])], alerts: [] }, ctx((t += 15_000)));
		expect(s.shipments[0].stranded).toMatch(/running past A2 without stopping/i);
		expect(s.shipments[0].lots[0].state).toBe('waiting');
	});

	it('holds nothing while the nearest train still calls, or only one is coming', () => {
		let { s, t } = waiting();
		// The nearer calls, the one behind it skips: a short turn, say.
		s = settle(s, { type: 'tick', vehicles: [coming('T1', undefined, 'a2'), coming('T2', ['a2'])], alerts: [] }, ctx((t += 15_000)));
		expect(s.shipments[0].stranded).toBeUndefined();
		s = settle(s, { type: 'tick', vehicles: [coming('T3', ['a2'], 'a2')], alerts: [] }, ctx((t += 15_000)));
		expect(s.shipments[0].stranded).toBeUndefined();
		// Skipping another station says nothing about this one.
		s = settle(s, { type: 'tick', vehicles: [coming('T4', ['a4'], 'a2'), coming('T5', ['a4'])], alerts: [] }, ctx((t += 15_000)));
		expect(s.shipments[0].stranded).toBeUndefined();
	});

	it('lets a train that calls after all take it, as with trains seen going by', () => {
		let { s, t } = waiting();
		s = settle(s, { type: 'tick', vehicles: [coming('T1', ['a2'], 'a2'), coming('T2', ['a2'])], alerts: [] }, ctx((t += 15_000)));
		expect(s.shipments[0].stranded).toBeTruthy();
		s = settle(s, { type: 'tick', vehicles: [veh('T6', 'a2', 'STOPPED_AT', 'a1')], alerts: [] }, ctx((t += 15_000)));
		expect(s.shipments[0].lots[0].state).toBe('riding');
		expect(s.shipments[0].stranded).toBeUndefined();
	});

	it('reads the same on the phone as on the server: the stations skipped come through /live unchanged', () => {
		const vehicles = [coming('T1', ['a2'], 'a2'), coming('T2', ['a2'])];
		const snap = { at: T0, alertsAt: T0, alerts: [], vehicles: vehicles.map((v) => ({ ...v, lat: 42.36, lon: -71.1, bearing: 0, updatedAt: T0, occupancy: null, tripId: v.tripId ?? null, carriages: [] })) };
		const phone = unpackLive(JSON.parse(JSON.stringify(packLive(snap as LiveSnapshot)))).vehicles;
		const run = (vs: VehicleView[]) => {
			let { s, t } = waiting();
			s = settle(s, { type: 'tick', vehicles: vs, alerts: [] }, ctx((t += 15_000)));
			return s;
		};
		expect(run(phone)).toEqual(run(snap.vehicles as VehicleView[]));
	});

	it('is for the subway and light rail only', () => {
		const leg = { ...options(net, graph, 'a2', 'a5', { handlingMinutes: 5 }).find((x) => x.legs.length === 1)!.legs[0] };
		const vs = [coming('T1', ['a2'], 'a2'), coming('T2', ['a2'])];
		expect(skippingAhead(vs, leg, 'a2')).toEqual(['T1', 'T2']);
		expect(skippingAhead(vs, { ...leg, mode: 'commuter' }, 'a2')).toEqual([]);
	});
});

describe('trains whose own stops leave out an end of the leg', () => {
	/** A job from a2 to a5, waiting on the platform at a2. */
	function waiting(): { s: GameState; t: number } {
		let s = newGame(T0, 'boston');
		s.cash = 1000;
		const o = options(net, graph, 'a2', 'a5', { handlingMinutes: 5 }).find((x) => x.service === 'standard' && x.legs.length === 1)!;
		s = settle(s, { type: 'accept', contract: job('2026-12-15#4', 'a2', 'a5'), option: o }, ctx(T0));
		const t = T0 + 10 * MIN;
		s = settle(s, { type: 'tick', vehicles: [], alerts: [] }, ctx(t));
		expect(s.shipments[0].lots[0].state).toBe('waiting');
		return { s, t };
	}
	const at = (id: string, misses?: string[]) => veh(id, 'a2', 'STOPPED_AT', 'a1', misses ? { misses } : {});
	const step = (s: GameState, t: number, vehicles: VehicleView[]) => settle(s, { type: 'tick', vehicles, alerts: [] }, ctx(t));

	it('leaves the express and takes the next train that calls', () => {
		let { s, t } = waiting();
		s = step(s, (t += 30_000), [at('X1', ['a4', 'a5'])]);
		expect(s.shipments[0].lots[0].state).toBe('waiting');
		s = step(s, (t += 30_000), [at('L1', [])]);
		expect(s.shipments[0].lots[0]).toMatchObject({ state: 'riding', vehicleId: 'L1' });
	});

	it('takes an express that misses only stations in between, and a train that says nothing of its stops', () => {
		for (const v of [at('X1', ['a3', 'a4']), at('T1')]) {
			const { s, t } = waiting();
			expect(step(s, t + 30_000, [v]).shipments[0].lots[0].vehicleId).toBe(v.id);
		}
	});

	it('does not board a train whose trip is marked to skip the station it is bound for', () => {
		const { s, t } = waiting();
		expect(boardable({ ...at('T1'), skips: ['a5'] }, s.shipments[0].lots[0].legs[0], 'a2')).toBe(false);
		expect(step(s, t + 30_000, [{ ...at('T1'), skips: ['a5'] }]).shipments[0].lots[0].state).toBe('waiting');
	});

	it('is held, with the station named, once enough go by and none that calls is on its way', () => {
		let { s, t } = waiting();
		for (let i = 1; i < MISSED_TO_HOLD; i++) s = step(s, (t += MIN), [at(`X${i}`, ['a5'])]);
		expect(s.shipments[0].stranded).toBeUndefined();
		s = step(s, (t += MIN), [at('X9', ['a5'])]);
		expect(s.shipments[0].stranded).toMatch(/running past A5 without stopping/i);
		// One that calls comes into view: the hold ends before it gets there.
		s = step(s, (t += MIN), [veh('L1', 'a1', 'IN_TRANSIT_TO', null, { misses: [] })]);
		expect(s.shipments[0].stranded).toBeUndefined();
		expect(s.shipments[0].lots[0].missed).toBeUndefined();
	});

	it('never counts expresses against a station while a local is on its way', () => {
		let { s, t } = waiting();
		const local = veh('L1', 'a1', 'IN_TRANSIT_TO', null, { misses: [] });
		for (let i = 1; i <= 6; i++) s = step(s, (t += MIN), [veh(`X${i}`, 'a3', 'IN_TRANSIT_TO', 'a1', { misses: ['a2'] }), at(`Y${i}`, ['a5']), local]);
		expect(s.shipments[0].stranded).toBeUndefined();
	});
});
