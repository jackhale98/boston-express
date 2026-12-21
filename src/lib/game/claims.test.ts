// What the game tells players about trouble on the network and the rules of pay, checked against the engine
// itself: each claim in docs/GAME.md ("Trouble on the network", service levels, upgrades) plays out here
// through settle(), on a toy network, with the trains and alerts placed by hand.
import { describe, expect, it } from 'vitest';
import { firstBalance } from './firstBalance';
import type { Network } from '../network.svelte';
import { BOSTON } from './city/boston';
import {
	basePay,
	capacity,
	changeMinutes,
	ECONOMY_WAIT,
	newGame,
	optionsForContract,
	payAt,
	settle,
	noRoute,
	whyNoRoute,
	type AlertView,
	type Contract,
	type Ctx,
	type GameState,
	type VehicleView
} from './engine';
import { hoistMinutes, payFloor, PRIORITY_MIN, PRIORITY_SHARE, refundShare } from './engine/tuning';
import { forCompany, maybeComplete } from './engine/movement';
import { chartersTo, tierIn, tierIndex, trustBonus } from './meta';
import { buildGraph, type RouteOption } from './routing';

// Line A runs s1-s2-s3-s4; line B runs s3-s5-s6. A job from s1 to s6 rides A, changes at s3, rides B.
function toyNet(): Network {
	const st = (id: string, lat: number, lon: number, routes: string[]) => ({ id, name: id.toUpperCase(), lat, lon, routes });
	return {
		version: 3,
		fetchedAt: 0,
		routes: [
			{ id: 'A', name: 'A Line', short: 'A', color: '#f00', textColor: '#fff', type: 1, mode: 'subway', directionNames: ['S', 'N'], directionDestinations: ['s4', 's1'], sort: 1 },
			{ id: 'B', name: 'B Line', short: 'B', color: '#00f', textColor: '#fff', type: 1, mode: 'subway', directionNames: ['E', 'W'], directionDestinations: ['s6', 's3'], sort: 2 }
		],
		stations: {
			s1: st('s1', 42.36, -71.1, ['A']),
			s2: st('s2', 42.36, -71.08, ['A']),
			s3: st('s3', 42.36, -71.06, ['A', 'B']),
			s4: st('s4', 42.36, -71.04, ['A']),
			s5: st('s5', 42.34, -71.06, ['B']),
			s6: st('s6', 42.32, -71.06, ['B'])
		},
		patterns: [
			{ id: 'A0', routeId: 'A', direction: 0, headsign: 'S4', stops: ['s1', 's2', 's3', 's4'] },
			{ id: 'A1', routeId: 'A', direction: 1, headsign: 'S1', stops: ['s4', 's3', 's2', 's1'] },
			{ id: 'B0', routeId: 'B', direction: 0, headsign: 'S6', stops: ['s3', 's5', 's6'] },
			{ id: 'B1', routeId: 'B', direction: 1, headsign: 'S3', stops: ['s6', 's5', 's3'] }
		],
		childToParent: {},
		shapes: {}
	};
}

const net = toyNet();
const graph = buildGraph(net);
// A Thursday at 10 am in Boston: no rush hour, no late-night extra.
const T0 = Date.parse('2026-12-17T15:00:00Z');
const MIN = 60_000;
const ctx = (now = T0): Ctx => ({ city: BOSTON, net, graph, now });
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
const alert = (effect: string, stops: string[], routes: string[] = [], short = effect): AlertView => ({ id: `${effect}:${stops.join()}`, effect, severity: 5, routes, stops, short, lifecycle: 'NEW' });
const job = (kind: Contract['kind'], extra: Partial<Contract> = {}): Contract => ({
	id: `d#${kind}`,
	day: '2026-12-17',
	kind,
	goods: kind,
	crates: 6,
	from: 's1',
	to: 's6',
	km: 4,
	bestMin: 25,
	windowMin: 40,
	rate: 1.6,
	...extra
});

/** A company holding the Rescue division (every kind and service open), with plenty of cash. */
function company(over: Partial<GameState['upgrades']> = {}): GameState {
	const s = newGame(T0);
	s.charters = chartersTo(BOSTON, tierIndex(BOSTON, 'rescue'));
	s.cash = 10_000;
	s.upgrades = { ...s.upgrades, ...over };
	return s;
}
function take(s: GameState, c: Contract, opts: { now?: number; alerts?: AlertView[]; service?: string } = {}) {
	const now = opts.now ?? T0;
	const svc = (x: RouteOption) => (x.service ?? 'standard') === (opts.service ?? 'standard');
	// The card leaves off a way all but sure to miss full pay; these claims are about the engine, so any way will do.
	const o = optionsForContract(s, ctx(now), c, opts.alerts ?? []).find(svc) ?? optionsForContract(s, ctx(now), c, opts.alerts ?? [], true).find(svc)!;
	expect(o, `an option for ${c.kind}`).toBeTruthy();
	return settle(s, { type: 'accept', contract: c, option: o, alerts: opts.alerts ?? [] }, ctx(now));
}
const tick = (s: GameState, now: number, vehicles: VehicleView[], alerts: AlertView[] = []) => settle(s, { type: 'tick', vehicles, alerts }, ctx(now));

/** A new company's porters take 5 minutes a change against the windows' 3: the one change on A then B is given back. */
const SLOW_PORTERS = 2;

describe('elevator outages', () => {
	const out = [alert('ELEVATOR_CLOSURE', ['s1'])];

	it('hold heavy freight where it is loaded, saying why', () => {
		let s = take(company(), job('heavy'));
		s = tick(s, T0 + MIN, [veh('a1', 'A', 's1')], out);
		expect(s.shipments[0].lots[0].state).toBe('waiting');
		expect(s.shipments[0].stranded).toMatch(/Elevator out at S1/);
	});

	it('don’t stop other cargo', () => {
		let s = take(company(), job('parcels'));
		s = tick(s, T0 + MIN, [veh('a1', 'A', 's1')], out);
		expect(s.shipments[0].lots[0].state).toBe('riding');
	});

	it('are no bar to a company with a freight hoist, which takes extra minutes to load', () => {
		let s = take(company({ hoist: 1 }), job('heavy'), { alerts: out });
		expect(s.shipments[0].lots[0]).toMatchObject({ state: 'handling', readyAt: T0 + hoistMinutes(1) * MIN });
		s = tick(s, T0 + MIN, [veh('a1', 'A', 's1')], out);
		expect(s.shipments[0].lots[0].state).toBe('handling');
		s = tick(s, T0 + (hoistMinutes(1) + 1) * MIN, [veh('a2', 'A', 's1')], out);
		expect(s.shipments[0].lots[0].state).toBe('riding');
	});

	it('are no bar where the company has a branch office', () => {
		const s0 = company();
		s0.branches = [{ station: 's1', openedAt: T0, day: '2026-12-17' }];
		let s = take(s0, job('heavy'));
		s = tick(s, T0 + MIN, [veh('a1', 'A', 's1')], out);
		expect(s.shipments[0].lots[0].state).toBe('riding');
	});

	it('cost the hoist’s minutes at a change of train', () => {
		const run = (alerts: AlertView[]) => {
			let s = take(company({ hoist: 1 }), job('heavy'));
			s = tick(s, T0 + MIN, [veh('a1', 'A', 's1')], alerts);
			s = tick(s, T0 + 5 * MIN, [veh('a1', 'A', 's3')], alerts);
			return s.shipments[0].lots[0];
		};
		const plain = run([]),
			hoisted = run([alert('ELEVATOR_CLOSURE', ['s3'])]);
		expect(plain.state).toBe('handling');
		expect(hoisted.readyAt - plain.readyAt).toBe(hoistMinutes(1) * MIN);
	});

	it('keep heavy routes off a station whose elevator is already out, unless the company has a hoist', () => {
		expect(optionsForContract(company(), ctx(), job('heavy'), out)).toEqual([]);
		expect(optionsForContract(company({ hoist: 1 }), ctx(), job('heavy'), out).length).toBeGreaterThan(0);
	});
});

describe('suspensions, shuttle buses and closed stations', () => {
	it('a suspension holds cargo waiting for that line until it is rerouted', () => {
		let s = take(company(), job('parcels'));
		s = tick(s, T0 + MIN, [veh('a1', 'A', 's1')], [alert('SUSPENSION', ['s2'], ['A'], 'Suspended')]);
		expect(s.shipments[0].lots[0].state).toBe('waiting');
		expect(s.shipments[0].stranded).toMatch(/A Line: Suspended/);
	});

	it('an upcoming suspension doesn’t hold anything yet', () => {
		let s = take(company(), job('parcels'));
		s = tick(s, T0 + MIN, [veh('a1', 'A', 's1')], [{ ...alert('SUSPENSION', ['s2'], ['A']), lifecycle: 'UPCOMING' }]);
		expect(s.shipments[0].lots[0].state).toBe('riding');
	});

	it('shuttle buses hold cargo without wagons, and wagons carry it past the gap', () => {
		const gap = [alert('SHUTTLE', ['s2'], ['A'], 'Shuttle buses')];
		const held = tick(take(company(), job('parcels')), T0 + MIN, [], gap);
		// The Street routes charter lets cargo ride the shuttle buses themselves.
		expect(held.shipments[0].lots[0]).toMatchObject({ state: 'riding', vehicleLabel: 'shuttle bus' });
		const s0 = company();
		s0.charters = chartersTo(BOSTON, tierIndex(BOSTON, 'heavy'));
		const noBus = tick(take(s0, job('parcels')), T0 + MIN, [], gap);
		expect(noBus.shipments[0].lots[0].state).toBe('waiting');
		expect(noBus.shipments[0].stranded).toMatch(/Shuttle buses/);
		const s1 = company({ wagons: 1 });
		s1.charters = chartersTo(BOSTON, tierIndex(BOSTON, 'heavy'));
		const wagon = tick(take(s1, job('parcels')), T0 + MIN, [], gap);
		expect(wagon.shipments[0].lots[0]).toMatchObject({ state: 'riding', vehicleLabel: 'wagon' });
	});

	it('a closed station offers no route from it', () => {
		expect(optionsForContract(company(), ctx(), job('parcels'), [alert('STATION_CLOSURE', ['s1'], ['A'])])).toEqual([]);
	});

	it('a closed station stops loading there, and nowhere else', () => {
		const shut = tick(take(company(), job('parcels')), T0 + MIN, [veh('a1', 'A', 's1')], [alert('STATION_CLOSURE', ['s1'], ['A'], 'Station closed')]);
		expect(shut.shipments[0].lots[0].state).toBe('waiting');
		const elsewhere = tick(take(company(), job('parcels')), T0 + MIN, [veh('a1', 'A', 's1')], [alert('STATION_CLOSURE', ['s4'], ['A'], 'Station closed')]);
		expect(elsewhere.shipments[0].lots[0].state).toBe('riding');
	});
});

describe('packed trains and service levels', () => {
	const packed = (id: string) => veh(id, 'A', 's1', { carriages: [{ pct: 70 }] as VehicleView['carriages'] });

	it('a packed train takes half a load; the rest waits for the next', () => {
		let s = take(company(), job('parcels', { crates: capacity(0) }));
		s = tick(s, T0 + MIN, [packed('a1')]);
		const lots = s.shipments[0].lots;
		expect(lots).toHaveLength(2);
		expect(lots[0]).toMatchObject({ state: 'riding', crates: capacity(0) / 2 });
		expect(lots[1].state).toBe('waiting');
	});

	it('priority loading puts the whole load on a packed train', () => {
		let s = take(company(), job('parcels', { crates: capacity(0) }), { service: 'priority' });
		s = tick(s, T0 + MIN, [packed('a1')]);
		expect(s.shipments[0].lots).toHaveLength(1);
		expect(s.shipments[0].lots[0].state).toBe('riding');
	});

	it('economy costs 0.55 of the tariff and waits at the freight door first; priority adds a tenth of the pay, paid back if late', () => {
		firstBalance();
		const opts = optionsForContract(company(), ctx(), job('parcels'));
		const of = (svc: string) => opts.find((o) => o.service === svc && o.legs.map((l) => l.routeId).join() === 'A,B')!;
		const std = of('standard');
		expect(of('economy').tariff).toBe(Math.round(std.tariff * 0.55));
		const surcharge = Math.max(PRIORITY_MIN, Math.round(basePay(job('parcels')) * PRIORITY_SHARE));
		expect(of('priority')).toMatchObject({ tariff: std.tariff + surcharge, surcharge });
		const s = take(company(), job('parcels'), { service: 'economy' });
		// It waits its turn however quick the porters are.
		expect(s.shipments[0].lots[0]).toMatchObject({ state: 'handling', readyAt: T0 + ECONOMY_WAIT * MIN });
	});
});

describe('priority loading', () => {
	it('puts twice the porters\' load aboard one train', () => {
		const big = job('parcels', { crates: 2 * capacity(0) });
		const std = tick(take(company(), big), T0 + MIN, [veh('a1', 'A', 's1')]);
		expect(std.shipments[0].lots.length).toBe(2);
		const pri = tick(take(company(), big, { service: 'priority' }), T0 + MIN, [veh('a1', 'A', 's1')]);
		expect(pri.shipments[0].lots.length).toBe(1);
		expect(pri.shipments[0].lots[0]).toMatchObject({ state: 'riding', crates: 2 * capacity(0) });
	});

	it('counts the trains a big load needs into each way\'s time, fewer for priority', () => {
		const opts = optionsForContract(company(), ctx(), job('parcels', { crates: 3 * capacity(0) }));
		const of = (svc: string) => opts.find((o) => o.service === svc && o.legs.map((l) => l.routeId).join() === 'A,B')!;
		expect(of('standard').trainloads).toBe(3);
		expect(of('priority').trainloads).toBe(2);
		expect(of('standard').minutes).toBeGreaterThan(of('priority').minutes);
		// A load that fits one train: no extra trains, and no mention of them.
		expect(optionsForContract(company(), ctx(), job('parcels', { crates: 4 }))[0].trainloads).toBeUndefined();
	});

	it('pays its surcharge back when the delivery misses full pay, and not when it makes it', () => {
		firstBalance();
		for (const late of [false, true]) {
			const s = take(company(), job('parcels'), { service: 'priority' });
			const sh = s.shipments[0];
			expect(sh.guarantee).toBeGreaterThan(0);
			for (const l of sh.lots) Object.assign(l, { state: 'delivered', deliveredAt: sh.acceptedAt + (late ? sh.window * 3 : sh.window / 2) * MIN });
			const cash = s.cash;
			maybeComplete(s, ctx(), sh);
			expect(s.cash - cash - sh.payout!).toBe(late ? sh.guarantee : 0);
		}
	});
});

describe('a job as the company sees it', () => {
	it('goes by the company\'s own quickest way where that beats the board\'s: window and pay shrink, never grow', () => {
		firstBalance();
		const slow = job('parcels', { bestMin: 200, windowMin: 230 });
		const seen = forCompany(company(), ctx(), slow);
		expect(seen.bestMin).toBeLessThan(200);
		expect(seen.windowMin).toBeLessThan(230);
		expect(seen.windowMin).toBeGreaterThan(seen.bestMin);
		expect(basePay(seen)).toBeLessThan(basePay(slow));
		const quick = job('parcels', { bestMin: 2, windowMin: 6 });
		expect(forCompany(company(), ctx(), quick)).toBe(quick);
	});
});

describe('another way', () => {
	it('is only taken for cargo running late if it gets there sooner, and never as a detour by cart', () => {
		const s = take(company(), job('parcels'));
		const sh = s.shipments[0];
		const lines = [...new Set(sh.lots[0].legs.map((l) => l.routeId))];
		const cash = s.cash;
		// The way it's on is already the quickest: no other way, no charge.
		expect(() => settle(s, { type: 'reroute', shipmentId: sh.id, avoidRoutes: lines }, ctx())).toThrow(/No quicker way/);
		expect(s.cash).toBe(cash);
	});
});

describe('weather and the hour', () => {
	it('rush hour pays 15% more and fits a quarter less aboard', () => {
		const rush = Date.parse('2026-12-17T13:00:00Z'); // 8 am Thursday
		let s = take(company(), job('parcels', { crates: capacity(0) }), { now: rush });
		expect(s.shipments[0].payMul).toBeCloseTo(1.15);
		const quiet = tick(structuredClone(s), rush + MIN, [veh('a1', 'A', 's1')]);
		expect(quiet.shipments[0].lots[0].crates).toBe(Math.floor(capacity(0) * 0.75));
		// A train whose cars say how full they are goes by that instead: a near-empty one has room for all.
		const told = tick(structuredClone(s), rush + MIN, [veh('a1', 'A', 's1', { carriages: [{ pct: 20 }, { pct: 25 }] })]);
		expect(told.shipments[0].lots[0].crates).toBe(capacity(0));
	});

	it('snow pays 20% more and gives a quarter longer', () => {
		firstBalance();
		const snow = [alert('OTHER_EFFECT', [], [], 'Snow emergency in effect')];
		const s = take(company(), job('parcels'), { alerts: snow });
		expect(s.shipments[0].payMul).toBeCloseTo(1.2);
		expect(s.shipments[0].window).toBe(Math.round(40 * 1.25 + SLOW_PORTERS));
	});

	it('late at night pays 10% more; the extra time comes from the timetable, not a flat tenth', () => {
		firstBalance();
		const late = Date.parse('2026-12-18T03:30:00Z'); // 10:30 pm Thursday
		const s = take(company(), job('parcels'), { now: late });
		expect(s.shipments[0].payMul).toBeCloseTo(1.1);
		expect(s.shipments[0].window).toBe(40 + SLOW_PORTERS); // no timetable in this made-up city, so nothing added
	});
});

describe('pay', () => {
	it('insurance sets a floor on late pay, and refunds part of the tariff only past twice the window', () => {
		const s = company({ insurance: 2 });
		const sh = take(s, job('parcels')).shipments[0];
		const late = payAt(s, sh, sh.window * 1.5).pay;
		const veryLate = payAt(s, sh, sh.window * 3).pay;
		const full = basePay(sh.contract, BOSTON, tierIn(s, BOSTON)) * sh.payMul;
		expect(late).toBeGreaterThanOrEqual(Math.round(full * payFloor(2)) - 1);
		expect(veryLate).toBe(Math.round(full * payFloor(2) + sh.tariff * refundShare(2)));
	});

	it('a trusted client pays 10%, then 20% more and gives a tenth longer', () => {
		firstBalance();
		expect([trustBonus(2), trustBonus(3), trustBonus(6)]).toEqual([0, 0.1, 0.2]);
		const s = company();
		s.clients = { ...s.clients, test: { trust: 6, delivered: 12 } };
		const sh = take(s, job('parcels', { client: 'test' })).shipments[0];
		expect(sh.window).toBe(Math.round(40 * 1.1 + SLOW_PORTERS));
	});

	it('a station in the ticket book adds 10% to a job starting or ending there', () => {
		const s = company();
		const sh = take(s, job('parcels')).shipments[0];
		expect(payAt(s, sh, 10, new Set(['s6'])).pay / payAt(s, sh, 10).pay).toBeCloseTo(1.1, 1);
	});

	it('rescue jobs pay 1.8 times the rate, and 2.2 with the Rescue division', () => {
		const c = job('parcels', { rescue: true });
		const plain = basePay(job('parcels'), BOSTON, 0);
		expect(basePay(c, BOSTON, 0) / plain).toBeCloseTo(1.8);
		expect(basePay(c, BOSTON, tierIndex(BOSTON, 'rescue')) / plain).toBeCloseTo(2.2);
	});

	it('cold storage gives perishables a fifth longer per level', () => {
		firstBalance();
		const sh = take(company({ cold: 2 }), job('perishables')).shipments[0];
		expect(sh.window).toBe(Math.round(40 * 1.4 + SLOW_PORTERS));
	});
});

describe('rerouting from a closed station', () => {
	// Line C: c1 - c2 - c3, c1 a few hundred metres from c2. c2 closes for good with crates waiting there.
	const base = toyNet();
	const cnet: Network = {
		...base,
		routes: [...base.routes, { id: 'C', name: 'C Line', short: 'C', color: '#0a0', textColor: '#fff', type: 0, mode: 'light', directionNames: ['Out', 'In'], directionDestinations: ['c3', 'c1'], sort: 3 }],
		stations: {
			...base.stations,
			c1: { id: 'c1', name: 'C1', lat: 42.37, lon: -71.2, routes: ['C'] },
			c2: { id: 'c2', name: 'C2', lat: 42.373, lon: -71.2, routes: ['C'] },
			c3: { id: 'c3', name: 'C3', lat: 42.39, lon: -71.2, routes: ['C'] }
		},
		patterns: [
			...base.patterns,
			{ id: 'C0', routeId: 'C', direction: 0, headsign: 'C3', stops: ['c1', 'c2', 'c3'] },
			{ id: 'C1', routeId: 'C', direction: 1, headsign: 'C1', stops: ['c3', 'c2', 'c1'] }
		]
	};
	const cctx = (now = T0): Ctx => ({ city: BOSTON, net: cnet, graph: buildGraph(cnet), now });

	it('carts the crates to a station nearby, and they go on from there', () => {
		const c = job('parcels', { from: 'c2', to: 'c3' });
		const s0 = company();
		const o = optionsForContract(s0, cctx(), c)[0];
		let s = settle(s0, { type: 'accept', contract: c, option: o, alerts: [] }, cctx());
		const shut = [alert('STATION_CLOSURE', ['c2'], ['C'], 'C2 station has closed permanently')];
		s = settle(s, { type: 'tick', vehicles: [], alerts: shut }, cctx(T0 + MIN));
		expect(s.shipments[0].stranded).toMatch(/closed/);
		// The card asks to avoid the line it was waiting for; the only way is that line, from the next station.
		s = settle(s, { type: 'reroute', shipmentId: s.shipments[0].id, avoidRoutes: ['C'] }, cctx(T0 + 2 * MIN));
		const legs = s.shipments[0].lots[0].legs;
		expect(legs[0]).toMatchObject({ routeId: 'WALK', from: 'c2', to: 'c1' });
		expect(legs[1]).toMatchObject({ routeId: 'C', from: 'c1', to: 'c3' });
		expect(s.shipments[0].stranded).toBeUndefined();
	});
});

describe('a job with no route says why', () => {
	// Line C starts a short cart ride from s6 (about 170 m) and runs on to s8.
	const far: Network = {
		...toyNet(),
		routes: [
			...toyNet().routes,
			{ id: 'C', name: 'C Line', short: 'C', color: '#0a0', textColor: '#fff', type: 1, mode: 'subway', directionNames: ['E', 'W'], directionDestinations: ['s8', 's7'], sort: 3 }
		],
		stations: {
			...toyNet().stations,
			s7: { id: 's7', name: 'S7', lat: 42.3185, lon: -71.0592, routes: ['C'] },
			s8: { id: 's8', name: 'S8', lat: 42.3, lon: -71.02, routes: ['C'] }
		},
		patterns: [
			...toyNet().patterns,
			{ id: 'C0', routeId: 'C', direction: 0, headsign: 'S8', stops: ['s7', 's8'] },
			{ id: 'C1', routeId: 'C', direction: 1, headsign: 'S7', stops: ['s8', 's7'] }
		]
	};
	const farCtx: Ctx = { city: BOSTON, net: far, graph: buildGraph(far), now: T0 };

	it('names Wagons when the only way is a porter\'s cart', () => {
		const s = company();
		const c = job('parcels', { to: 's8' });
		expect(optionsForContract(s, farCtx, c)).toEqual([]);
		expect(whyNoRoute(s, farCtx, c)).toMatch(/porter's cart from S6 to S7.*Wagons/);
		expect(optionsForContract(company({ wagons: 1 }), farCtx, c).length).toBeGreaterThan(0);
		// The way it would go comes back, with the cart marked as the part that stops it.
		const n = noRoute(s, farCtx, c);
		const cart = n.option!.legs.findIndex((l) => l.mode === 'walk');
		expect(n.option!.legs[cart]).toMatchObject({ from: 's6', to: 's7' });
		expect(n.blocked).toEqual({ legs: [cart], stations: [], tag: 'Needs Wagons' });
	});

	it('names a suspension, and a closed station at either end', () => {
		const s = company();
		const c = job('parcels');
		expect(whyNoRoute(s, ctx(), c, [alert('SUSPENSION', [], ['B'])])).toMatch(/B Line is suspended/);
		expect(whyNoRoute(s, ctx(), c, [alert('STATION_CLOSURE', ['s6'])])).toMatch(/S6 is closed/);
		const sus = noRoute(s, ctx(), c, [alert('SUSPENSION', [], ['B'])]);
		expect(sus.blocked?.legs.map((i) => sus.option!.legs[i].routeId)).toEqual(['B']);
		expect(noRoute(s, ctx(), c, [alert('STATION_CLOSURE', ['s6'])]).blocked?.stations).toEqual(['s6']);
	});
});
