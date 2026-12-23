import { BOSTON } from './city/boston';
import { describe, expect, it } from 'vitest';
import type { Network } from '../network.svelte';
import { dailyBoard, serviceDay } from './contracts';
import {
	capacity,
	handlingMinutes,
	newGame,
	settle,
	timeFactor,
	vehicleServes,
	type Contract,
	type Ctx,
	type VehicleView
} from './engine';
import { buildGraph, options } from './routing';

/** The standard-service option, so these tests aren't about economy or priority loading. */
const standard = <T extends { service?: string }>(o: T[]): T => o.find((x) => x.service === 'standard') ?? o[0];

// A toy network: line A runs s1-s2-s3-s4, line B runs s3-s5-s6, and line R branches after s2.
function toyNet(): Network {
	const st = (id: string, lat: number, lon: number, routes: string[]) => ({ id, name: id.toUpperCase(), lat, lon, routes });
	return {
		version: 3,
		fetchedAt: 0,
		routes: [
			{ id: 'A', name: 'A Line', short: 'A', color: '#f00', textColor: '#fff', type: 1, mode: 'subway', directionNames: ['S', 'N'], directionDestinations: ['s4', 's1'], sort: 1 },
			{ id: 'B', name: 'B Line', short: 'B', color: '#00f', textColor: '#fff', type: 1, mode: 'subway', directionNames: ['E', 'W'], directionDestinations: ['s6', 's3'], sort: 2 },
			{ id: 'R', name: 'R Line', short: 'R', color: '#0f0', textColor: '#fff', type: 1, mode: 'subway', directionNames: ['S', 'N'], directionDestinations: ['x', 'y'], sort: 3 }
		],
		stations: {
			s1: st('s1', 42.36, -71.1, ['A']),
			s2: st('s2', 42.36, -71.08, ['A']),
			s3: st('s3', 42.36, -71.06, ['A', 'B']),
			s4: st('s4', 42.36, -71.04, ['A']),
			s5: st('s5', 42.34, -71.06, ['B']),
			s6: st('s6', 42.32, -71.06, ['B']),
			r1: st('r1', 42.4, -71.0, ['R']),
			r2: st('r2', 42.39, -71.0, ['R']),
			rx: st('rx', 42.38, -70.99, ['R']),
			ry: st('ry', 42.38, -71.01, ['R'])
		},
		patterns: [
			{ id: 'A0', routeId: 'A', direction: 0, headsign: 'S4', stops: ['s1', 's2', 's3', 's4'] },
			{ id: 'A1', routeId: 'A', direction: 1, headsign: 'S1', stops: ['s4', 's3', 's2', 's1'] },
			{ id: 'B0', routeId: 'B', direction: 0, headsign: 'S6', stops: ['s3', 's5', 's6'] },
			{ id: 'B1', routeId: 'B', direction: 1, headsign: 'S3', stops: ['s6', 's5', 's3'] },
			{ id: 'RX', routeId: 'R', direction: 0, headsign: 'X', stops: ['r1', 'r2', 'rx'] },
			{ id: 'RY', routeId: 'R', direction: 0, headsign: 'Y', stops: ['r1', 'r2', 'ry'] }
		],
		childToParent: {},
		shapes: {}
	};
}

const net = toyNet();
const graph = buildGraph(net);
const T0 = Date.parse('2026-12-17T15:00:00Z');
const ctx = (now: number): Ctx => ({ city: BOSTON, net, graph, now });
const veh = (id: string, routeId: string, stop: string, extra: Partial<VehicleView> = {}): VehicleView => ({
	id,
	label: id,
	routeId,
	direction: 0,
	status: 'STOPPED_AT',
	stop,
	prevStop: null,
	headsign: '',
	carriages: [],
	...extra
});
const contract = (crates = 6): Contract => ({ id: 'd#1', day: '2026-12-17', kind: 'parcels', goods: 'parcels', crates, from: 's1', to: 's6', km: 4, bestMin: 25, windowMin: 40, rate: 1.6 });

describe('routing', () => {
	it('finds a route with one transfer', () => {
		const opts = options(net, graph, 's1', 's6');
		expect(opts[0].legs.map((l) => [l.routeId, l.from, l.to])).toEqual([
			['A', 's1', 's3'],
			['B', 's3', 's6']
		]);
		expect(opts[0].transfers).toBe(1);
		expect(opts[0].tariff).toBeGreaterThan(0);
	});

	it('rejects trains bound for the other branch', () => {
		const opt = standard(options(net, graph, 'r1', 'ry'));
		const leg = opt.legs[0];
		expect(vehicleServes(veh('v', 'R', 'r1', { headsign: 'X' }), leg)).toBeNull();
		expect(vehicleServes(veh('v', 'R', 'r1', { headsign: 'Y' }), leg)).not.toBeNull();
	});
});

describe('a delivery on real-looking vehicles', () => {
	it('loads, transfers, delivers and pays', () => {
		let s = newGame(T0);
		s.cash = 100;
		const opt = standard(options(net, graph, 's1', 's6'));
		s = settle(s, { type: 'accept', contract: contract(), option: opt }, ctx(T0));
		expect(s.cash).toBe(100 - opt.tariff);

		s = settle(s, { type: 'tick', vehicles: [veh('a1', 'A', 's1')], alerts: [] }, ctx(T0 + 60_000));
		expect(s.shipments[0].lots[0].state).toBe('riding');

		s = settle(s, { type: 'tick', vehicles: [veh('a1', 'A', 's3')], alerts: [] }, ctx(T0 + 6 * 60_000));
		expect(s.shipments[0].lots[0].state).toBe('handling');

		// A B train before handling finishes is missed...
		s = settle(s, { type: 'tick', vehicles: [veh('b1', 'B', 's3')], alerts: [] }, ctx(T0 + 7 * 60_000));
		expect(s.shipments[0].lots[0].state).toBe('handling');
		// ...the next one is caught.
		const after = T0 + (6 + handlingMinutes(0) + 1) * 60_000;
		s = settle(s, { type: 'tick', vehicles: [veh('b2', 'B', 's3')], alerts: [] }, ctx(after));
		expect(s.shipments[0].lots[0].vehicleId).toBe('b2');

		s = settle(s, { type: 'tick', vehicles: [veh('b2', 'B', 's6')], alerts: [] }, ctx(after + 5 * 60_000));
		const sh = s.shipments[0];
		expect(sh.status).toBe('delivered');
		expect(sh.onTime).toBe(true);
		expect(s.cash).toBeGreaterThan(100 - opt.tariff);
		expect(s.ledger[0].contractId).toBe('d#1');
		expect(s.rep.A).toBe(1);
	});

	it('boards a train it only saw leaving', () => {
		let s = newGame(T0);
		const opt = standard(options(net, graph, 's1', 's6'));
		s = settle(s, { type: 'accept', contract: contract(), option: opt }, ctx(T0));
		s = settle(s, { type: 'tick', vehicles: [veh('a1', 'A', 's2', { prevStop: 's1', status: 'IN_TRANSIT_TO' })], alerts: [] }, ctx(T0 + 30_000));
		expect(s.shipments[0].lots[0].state).toBe('riding');
	});

	it('splits cargo that does not fit one train', () => {
		let s = newGame(T0);
		s.cash = 500;
		const opt = standard(options(net, graph, 's1', 's6'));
		const crates = capacity(0) + 5;
		s = settle(s, { type: 'accept', contract: contract(crates), option: opt }, ctx(T0));
		s = settle(s, { type: 'tick', vehicles: [veh('a1', 'A', 's1')], alerts: [] }, ctx(T0 + 60_000));
		const lots = s.shipments[0].lots;
		expect(lots).toHaveLength(2);
		expect(lots[0].crates).toBe(capacity(0));
		expect(lots[1].state).toBe('waiting');
	});

	it('counts crates already aboard when another job boards the same train later', () => {
		let s = newGame(T0);
		s.cash = 500;
		const opt = standard(options(net, graph, 's1', 's6'));
		s = settle(s, { type: 'accept', contract: contract(capacity(0)), option: opt }, ctx(T0));
		s = settle(s, { type: 'tick', vehicles: [veh('a1', 'A', 's1')], alerts: [] }, ctx(T0 + 60_000));
		expect(s.shipments[0].lots[0].state).toBe('riding');
		s = settle(s, { type: 'accept', contract: { ...contract(4), id: 'd#2' }, option: opt }, ctx(T0 + 90_000));
		s = settle(s, { type: 'tick', vehicles: [veh('a1', 'A', 's1')], alerts: [] }, ctx(T0 + 6 * 60_000));
		const second = s.shipments.find((x) => x.contract.id === 'd#2')!;
		expect(second.lots.every((l) => l.state !== 'riding')).toBe(true);
	});

	it('can miss a train that pulled out before the cargo was ready, but not one that left after', () => {
		let s = newGame(T0);
		s.cash = 500;
		s = settle(s, { type: 'accept', contract: contract(4), option: standard(options(net, graph, 's1', 's6')) }, ctx(T0));
		const lot = s.shipments[0].lots[0];
		const ready = lot.readyAt;
		// Just past s1 toward s2, having left s1 before the porters were done: gone.
		const early = veh('a1', 'A', 's2', { status: 'IN_TRANSIT_TO', prevStop: 's1', leftAt: ready - 20_000 });
		const t1 = settle(structuredClone(s), { type: 'tick', vehicles: [early], alerts: [] }, ctx(ready + 5_000));
		expect(t1.shipments[0].lots[0].state).not.toBe('riding');
		// The same train, gone a few seconds after the cargo was ready: caught.
		const late = veh('a1', 'A', 's2', { status: 'IN_TRANSIT_TO', prevStop: 's1', leftAt: ready + 3_000 });
		const t2 = settle(structuredClone(s), { type: 'tick', vehicles: [late], alerts: [] }, ctx(ready + 10_000));
		expect(t2.shipments[0].lots[0].state).toBe('riding');
	});

	it('takes cargo off a train that turns back short, and never counts a stop a train ran through', () => {
		let s = newGame(T0);
		s.cash = 500;
		s = settle(s, { type: 'accept', contract: contract(4), option: standard(options(net, graph, 's1', 's6')) }, ctx(T0));
		const ready = s.shipments[0].lots[0].readyAt;
		// Boards an A train at s1 (the first leg runs s1 to s3).
		s = settle(s, { type: 'tick', vehicles: [veh('a1', 'A', 's1', { tripId: 't1' })], alerts: [] }, ctx(ready + 1000));
		expect(s.shipments[0].lots[0].state).toBe('riding');
		// It turns back at s2 (now running the other way): the cargo comes off there and goes on by the next train.
		const back = settle(structuredClone(s), { type: 'tick', vehicles: [veh('a1', 'A', 's2', { direction: 1, tripId: 't2' })], alerts: [] }, ctx(ready + 3 * 60_000));
		const off = back.shipments[0].lots[0];
		expect(off.state).toBe('handling');
		expect(off.at).toBe('s2');
		expect(off.legs[off.leg].from).toBe('s2');
		expect(off.legs.at(-1)!.to).toBe('s6');
		// Given another trip's number on its way (Green Line trains often are): the cargo stays aboard.
		const same = settle(structuredClone(s), { type: 'tick', vehicles: [veh('a1', 'A', 's2', { tripId: 't2' })], alerts: [] }, ctx(ready + 3 * 60_000));
		expect(same.shipments[0].lots[0]).toMatchObject({ state: 'riding', vehicleId: 'a1' });
		// Renumbered and back where it began, though: another run.
		const again = settle(same, { type: 'tick', vehicles: [veh('a1', 'A', 's1', { tripId: 't3' })], alerts: [] }, ctx(ready + 6 * 60_000));
		expect(again.shipments[0].lots[0].state).not.toBe('riding');
		// An express seen heading for s2 then straight for s4: it ran through s3, the change.
		let x = settle(structuredClone(s), { type: 'tick', vehicles: [veh('a1', 'A', 's2', { status: 'IN_TRANSIT_TO', tripId: 't1' })], alerts: [] }, ctx(ready + 2 * 60_000));
		x = settle(x, { type: 'tick', vehicles: [veh('a1', 'A', 's4', { status: 'STOPPED_AT', prevStop: 's2', tripId: 't1' })], alerts: [] }, ctx(ready + 5 * 60_000));
		const lot = x.shipments[0].lots[0];
		expect(lot.at).toBe('s4');
		expect(lot.state).toBe('handling');
		expect(lot.legs[lot.leg].from).toBe('s4');
	});

	it('strands cargo on a suspended line and reroutes around it', () => {
		let s = newGame(T0);
		s.cash = 500;
		const opt = standard(options(net, graph, 's1', 's6'));
		s = settle(s, { type: 'accept', contract: contract(), option: opt }, ctx(T0));
		const alert = { id: 'al1', effect: 'SUSPENSION', severity: 7, routes: ['A'], stops: [], short: 'No A trains', lifecycle: 'NEW' };
		s = settle(s, { type: 'tick', vehicles: [veh('a1', 'A', 's1')], alerts: [alert] }, ctx(T0 + 60_000));
		expect(s.shipments[0].stranded).toMatch(/No A trains/);
		expect(() => settle(s, { type: 'reroute', shipmentId: s.shipments[0].id, avoidRoutes: ['A'] }, ctx(T0 + 2 * 60_000))).toThrow();
	});

	it('settles on an estimate after time away', () => {
		let s = newGame(T0);
		const opt = standard(options(net, graph, 's1', 's6'));
		s = settle(s, { type: 'accept', contract: contract(), option: opt }, ctx(T0));
		s = settle(s, { type: 'catchup' }, ctx(T0 + 3 * 3600_000));
		expect(s.shipments[0].status).toBe('delivered');
		expect(s.shipments[0].lots[0].estimated).toBe(true);
	});
});

describe('pay and board', () => {
	it('pays a bonus inside the window, a little more well inside it, and decays after', () => {
		expect(timeFactor(35, 40, 0.2)).toBeCloseTo(1.2);
		expect(timeFactor(30, 40, 0.2)).toBeCloseTo(1.3); // a quarter of the window to spare
		expect(timeFactor(40, 40, 0.2)).toBeCloseTo(1.2);
		expect(timeFactor(40.01, 40, 0.2)).toBeCloseTo(0.85, 2); // just late loses the bonus and a share at once
		expect(timeFactor(80, 40, 0.2)).toBeCloseTo(0.55);
		expect(timeFactor(500, 40, 0.2)).toBe(0.25);
	});

	it('generates the same board for everyone on a given day', () => {
		const a = dailyBoard(net, graph, '2026-12-17');
		const b = dailyBoard(net, graph, '2026-12-17');
		expect(a).toEqual(b);
	});

	it('uses the Boston service day', () => {
		expect(serviceDay(Date.parse('2026-12-17T06:30:00Z'))).toBe('2026-12-16'); // 1:30 am Boston
		expect(serviceDay(Date.parse('2026-12-17T15:00:00Z'))).toBe('2026-12-17');
	});
});

describe('planning around disruptions', () => {
	it('will not plan through a suspended stretch', async () => {
		const { routeOptionsFor } = await import('./engine');
		const s = newGame(T0);
		const alert = { id: 'x', effect: 'SHUTTLE', severity: 7, routes: ['B'], stops: ['s5'], short: 'Shuttles', lifecycle: 'NEW' };
		expect(routeOptionsFor(s, ctx(T0), 's1', 's6', [alert])).toHaveLength(0);
		expect(routeOptionsFor(s, ctx(T0), 's1', 's4', [alert]).length).toBeGreaterThan(0);
	});
});

describe('the last trains', () => {
	// 2026-12-17 is a Thursday; Boston is UTC-5.
	const at = (h: number, m = 0) => Date.UTC(2026, 11, 17, h + 5, m);
	it('keeps the delivery clock running overnight, but knows when cargo can move', async () => {
		const { activeMinutes, serviceOver, afterNight, serviceEnd, lastCall } = await import('./engine');
		expect(activeMinutes({ acceptedAt: at(0, 0) }, at(6))).toBe(360);
		expect(serviceOver(at(1, 27))).toBe(true);
		expect(serviceOver(at(0, 20))).toBe(false); // Thursday night's last trains run to about 12:30
		expect(serviceOver(at(0, 40))).toBe(true);
		expect(serviceOver(at(5, 31))).toBe(false);
		expect(afterNight(at(2))).toBe(at(5, 30));
		expect(serviceEnd(at(23, 50))).toBe(at(24, 30));
		// Friday and Saturday nights run later.
		expect(serviceEnd(Date.UTC(2026, 11, 18, 23 + 5, 50))).toBe(Date.UTC(2026, 11, 19, 1 + 5, 30));
		expect(lastCall(at(23, 50), 20)).toBeNull();
		expect(lastCall(at(23, 50), 35)?.status).toBe('close');
		expect(lastCall(at(23, 50), 60)?.status).toBe('miss');
		expect(lastCall(at(15), 60)).toBeNull();
	});
});

import { legAccepts, routeFamily } from './engine';
describe('boarding the right kind of vehicle', () => {
	it('never puts a train leg on a bus that stops at both ends', () => {
		expect(routeFamily('Green-B')).toBe('rapid');
		expect(routeFamily('57')).toBe('bus');
		expect(routeFamily('741')).toBe('bus');
		expect(routeFamily('Boat-F1')).toBe('ferry');
		expect(routeFamily('CR-Worcester')).toBe('commuter');
		const leg = {
			routeId: 'Green-B', mode: 'light' as const, from: 'k', to: 'b', stops: ['k', 'b'], minutes: 3, reject: [],
			accept: [
				{ routeId: 'Green-B', direction: 0, headsign: 'Boston College', stops: ['k', 'b'] },
				{ routeId: '57', direction: 0, headsign: 'Watertown Yard', stops: ['k', 'b'] }
			]
		};
		expect(legAccepts(leg).map((a) => a.routeId)).toEqual(['Green-B']);
	});
});

import { recordMargin } from './engine';
describe('the margin over a trip', () => {
	it('notes minutes to spare once a minute and stays small', () => {
		const sh = { acceptedAt: 0 } as any;
		recordMargin(sh, 10_000, { status: 'ontrack', spareMin: 20 });
		recordMargin(sh, 30_000, { status: 'ontrack', spareMin: 19 }); // same minute: skipped
		recordMargin(sh, 60_000, { status: 'close', spareMin: 4.4 });
		recordMargin(sh, 120_000, { status: 'night', spareMin: -50 }); // trains stopped: skipped
		expect(sh.margin).toEqual([[0, 20], [1, 4]]);
		for (let i = 2; i < 400; i++) recordMargin(sh, i * 60_000, { status: 'ontrack', spareMin: i });
		expect(sh.margin.length).toBeLessThanOrEqual(121);
		expect(sh.margin.at(-1)).toEqual([399, 399]);
	});
});

import { buildGraph as bg, plan as planRoute } from './routing';
describe('the Winter Street Concourse', () => {
	it('walks between Downtown Crossing and Park Street instead of riding one stop', () => {
		const net: any = {
			routes: [
				{ id: 'Orange', mode: 'subway' },
				{ id: 'Red', mode: 'subway' },
				{ id: 'Green-B', mode: 'light' }
			],
			stations: {
				'place-rcmnl': { id: 'place-rcmnl', lat: 42.331, lon: -71.095, routes: ['Orange'] },
				'place-dwnxg': { id: 'place-dwnxg', lat: 42.3555, lon: -71.0602, routes: ['Orange', 'Red'] },
				'place-pktrm': { id: 'place-pktrm', lat: 42.3564, lon: -71.0624, routes: ['Red', 'Green-B'] },
				'place-chswk': { id: 'place-chswk', lat: 42.3405, lon: -71.1513, routes: ['Green-B'] }
			},
			patterns: [
				{ id: 'o', routeId: 'Orange', direction: 1, headsign: 'Oak Grove', stops: ['place-rcmnl', 'place-dwnxg'] },
				{ id: 'r', routeId: 'Red', direction: 1, headsign: 'Alewife', stops: ['place-dwnxg', 'place-pktrm'] },
				{ id: 'g', routeId: 'Green-B', direction: 0, headsign: 'Boston College', stops: ['place-pktrm', 'place-chswk'] }
			]
		};
		const legs = planRoute(net, bg(net), 'place-rcmnl', 'place-chswk')!;
		expect(legs.map((l) => l.routeId)).toEqual(['Orange', 'WALK', 'Green-B']);
	});
});
