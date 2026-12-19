// Boats and buses: the Street routes and Harbor charters.
import { BOSTON } from './city/boston';
import { describe, expect, it } from 'vitest';
import { dailyBoard } from './contracts';
import {
	capacity,
	CARGO,
	ENGINE_VERSION,
	graphFor,
	migrate,
	newGame,
	routeOptionsFor,
	settle,
	type Contract,
	type Ctx,
	type GameState,
	type VehicleView
} from './engine';
import { fixtureNetModes } from './fixtures';
import { legBlocked } from './engine/movement';
import { normalizeAlerts, normalizeShuttles, shuttlesOf } from '../feed';
import { chartersTo, kindTier, tierIn, tierIndex, } from './meta';
import { buildGraph, choose, makeOption, plan, riskFor } from './routing';

const net = fixtureNetModes();
const graph = buildGraph(net);
const T0 = Date.parse('2026-12-15T16:00:00Z'); // a Tuesday, 11:00 in Boston
const min = (m: number) => T0 + m * 60_000;
const ctx = (now = T0, extra: Partial<Ctx> = {}): Ctx => ({ city: BOSTON, net, graph, now, ...extra });
const game = (tier: number): GameState => ({ ...newGame(T0), cash: 5000, charters: chartersTo(BOSTON, tier) });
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
const job = (over: Partial<Contract>): Contract => ({
	id: 'j1',
	day: '2026-12-15',
	kind: 'parcels',
	goods: 'parcels',
	crates: 4,
	from: 'nub',
	to: 'a3',
	km: 4,
	bestMin: 30,
	windowMin: 45,
	rate: 1.6,
	...over
});
const standard = <O extends { service?: string }>(os: O[]) => os.find((o) => o.service === 'standard') ?? os[0];

describe('charters for boats and buses', () => {
	it('sit in the ladder between the old charters', () => {
		expect(BOSTON.ladder.map((t) => t.id)).toEqual(['cartage', 'heavy', 'street', 'perishables', 'mainline', 'harbor', 'mail', 'rules', 'rescue']);
		expect(kindTier(BOSTON, 'street')).toBe(tierIndex(BOSTON, 'street'));
		expect(kindTier(BOSTON, 'harbor')).toBe(tierIndex(BOSTON, 'harbor'));
		// Each tier asks for more deliveries than the last.
		const need = BOSTON.ladder.map((t) => t.need.deliveries ?? 0);
		expect([...need].sort((a, b) => a - b)).toEqual(need);
	});

	it('keep buses and boats off the plan until the company holds them', () => {
		expect(routeOptionsFor(game(0), ctx(), 'nub', 'a3')).toHaveLength(0);
		const opts = routeOptionsFor(game(tierIndex(BOSTON, 'street')), ctx(), 'nub', 'a3');
		expect(opts.length).toBeGreaterThan(0);
		expect(opts.every((o) => o.legs[0].mode === 'bus')).toBe(true);
		expect(routeOptionsFor(game(tierIndex(BOSTON, 'street')), ctx(), 'hing', 'a5')).toHaveLength(0);
		expect(routeOptionsFor(game(tierIndex(BOSTON, 'harbor')), ctx(), 'hing', 'a5').length).toBeGreaterThan(0);
	});

	it('refuse a bus route from a company without the charter', () => {
		const opt = standard(routeOptionsFor(game(tierIndex(BOSTON, 'street')), ctx(), 'nub', 'a3'));
		expect(() => settle(game(0), { type: 'accept', contract: job({}), option: opt }, ctx())).toThrow(/Street routes/);
	});

	it('plan only on boats still sailing today', () => {
		const s = game(tierIndex(BOSTON, 'harbor'));
		expect(routeOptionsFor(s, ctx(T0, { offRoutes: ['Boat-F1'] }), 'hing', 'a5')).toHaveLength(0);
		expect(graphFor(s, ctx(T0, { offRoutes: ['Boat-F1'] }))['hing']).toBeUndefined();
		expect(graphFor(s, ctx())['hing']?.some((e) => e.routeId === 'Boat-F1')).toBe(true);
	});
});

describe('bus legs', () => {
	it('run hub to hub on the folded street distance, slower and cheaper than a train', () => {
		const legs = plan(net, graphFor(game(tierIndex(BOSTON, 'street')), ctx()), 'nub', 'a3', { modeWeight: { subway: 5 } })!;
		expect(legs).toHaveLength(1);
		expect(legs[0].stops).toEqual(['nub', 'b5', 'a3']);
		// 1.6 + 3.6 km of street at bus speed: well over the straight line by train.
		expect(legs[0].minutes).toBeGreaterThan(20);
	});

	it('take only a few crates per bus', () => {
		let s = game(tierIndex(BOSTON, 'street'));
		// Standard loading: priority's extra hands would put twice as much aboard.
		const opt = { ...standard(routeOptionsFor(s, ctx(), 'nub', 'a3')), service: 'standard' as const };
		s = settle(s, { type: 'accept', contract: job({ kind: 'street', crates: 8 }), option: opt }, ctx());
		s = settle(s, { type: 'tick', vehicles: [veh('y1', '28', 'nub')], alerts: [] }, ctx(min(1)));
		const lots = s.shipments[0].lots;
		expect(lots[0].state).toBe('riding');
		expect(lots[0].crates).toBe(Math.floor(capacity(0) * 0.4));
		expect(lots.length).toBeGreaterThan(1);
	});

	it('skip the stops on a detour', () => {
		let s = game(tierIndex(BOSTON, 'street'));
		const opt = standard(routeOptionsFor(s, ctx(), 'nub', 'a3'));
		s = settle(s, { type: 'accept', contract: job({}), option: opt }, ctx());
		const detour = { id: 'dt', effect: 'DETOUR', severity: 3, routes: ['28'], stops: ['nub'], short: 'Route 28 detoured', lifecycle: 'NEW' };
		s = settle(s, { type: 'tick', vehicles: [veh('y1', '28', 'nub')], alerts: [detour] }, ctx(min(1)));
		expect(s.shipments[0].lots[0].state).toBe('waiting');
		expect(s.shipments[0].stranded).toMatch(/detoured/);
		// And the planner routes round it.
		expect(routeOptionsFor(s, ctx(), 'nub', 'a3', [detour])).toHaveLength(0);
	});

	it('suffer most in snow', () => {
		const g = graphFor(game(tierIndex(BOSTON, 'harbor')), ctx());
		const bus = plan(net, g, 'nub', 'a3', { modeWeight: { subway: 5 } })!;
		const train = plan(net, g, 'a1', 'a5')!;
		const hit = (legs: typeof bus) => riskFor(legs, [], { snow: true }) - riskFor(legs, []);
		expect(hit(bus)).toBeGreaterThan(2 * hit(train));
		const dry = makeOption(net, bus, {});
		const snowy = makeOption(net, bus, { weather: { snow: true } });
		expect(snowy.minutes).toBeGreaterThan(dry.minutes);
	});

	it('let the Street routes charter put cargo on the shuttle buses', () => {
		let s = game(tierIndex(BOSTON, 'street'));
		const opt = routeOptionsFor(s, ctx(), 'a1', 'a5').find((o) => o.service === 'standard' && o.legs.every((l) => l.routeId === 'A'))!;
		s = settle(s, { type: 'accept', contract: job({ from: 'a1', to: 'a5' }), option: opt }, ctx());
		const shuttle = { id: 'sh', effect: 'SHUTTLE', severity: 7, routes: ['A'], stops: ['a3'], short: 'Shuttle buses', lifecycle: 'NEW' };
		s = settle(s, { type: 'tick', vehicles: [], alerts: [shuttle] }, ctx(min(1)));
		expect(s.shipments[0].lots[0].vehicleLabel).toBe('shuttle bus');
	});
});

describe('boat legs', () => {
	const harborJob = job({ kind: 'harbor', crates: 20, from: 'hing', to: 'a5', bestMin: 75, windowMin: 100, rate: CARGO.harbor.rate });

	it('carry a big load in one sailing, caught from the timetable', () => {
		let s = game(tierIndex(BOSTON, 'harbor'));
		const opt = standard(routeOptionsFor(s, ctx(), 'hing', 'a5'));
		expect(opt.legs[0].mode).toBe('ferry');
		s = settle(s, { type: 'accept', contract: harborJob, option: opt }, ctx());
		const boat = veh('tt:s1', 'Boat-F1', 'hing', { label: '11:05 am', source: 'timetable', headsign: 'A5' });
		s = settle(s, { type: 'tick', vehicles: [boat], alerts: [] }, ctx(min(2)));
		expect(s.shipments[0].lots).toHaveLength(1);
		expect(s.shipments[0].lots[0].state).toBe('riding');
		expect(s.log.some((l) => /the 11:05 am Boat-F1 ferry/.test(l.text))).toBe(true);
		s = settle(s, { type: 'tick', vehicles: [{ ...boat, stop: 'a5', prevStop: 'hing' }], alerts: [] }, ctx(min(40)));
		expect(s.shipments[0].status).toBe('delivered');
	});

	it('wait out a day of cancelled sailings', () => {
		let s = game(tierIndex(BOSTON, 'harbor'));
		const opt = standard(routeOptionsFor(s, ctx(), 'hing', 'a5'));
		s = settle(s, { type: 'accept', contract: harborJob, option: opt }, ctx());
		const wind = { id: 'w', effect: 'CANCELLATION', severity: 6, routes: ['Boat-F1'], stops: [], short: 'Sailings cancelled: high winds', lifecycle: 'NEW' };
		s = settle(s, { type: 'tick', vehicles: [], alerts: [wind] }, ctx(min(2)));
		expect(s.shipments[0].stranded).toMatch(/high winds/);
		// A single cancelled sailing just costs risk.
		const one = { ...wind, trips: ['s1'] };
		const calm = routeOptionsFor(s, ctx(), 'hing', 'a5');
		const rough = routeOptionsFor(s, ctx(), 'hing', 'a5', [one]);
		expect(Math.min(...rough.map((o) => o.risk))).toBeGreaterThan(Math.min(...calm.map((o) => o.risk)));
	});
});

describe('route options with boats and buses', () => {
	const s = game(tierIndex(BOSTON, 'harbor'));
	const pairs: [string, string][] = [
		['nub', 'a5'],
		['nub', 'd3'],
		['hing', 'a3'],
		['b1', 'a5'],
		['a1', 'b5'],
		['w', 'a5']
	];
	it('stay real trade-offs: nothing beaten on time, tariff and risk at once', () => {
		for (const [a, b] of pairs) {
			const opts = routeOptionsFor(s, ctx(), a, b);
			expect(opts.length).toBeGreaterThan(0);
			expect(choose(opts).length).toBe(opts.length);
			for (const x of opts)
				for (const y of opts)
					if (x !== y) expect(y.minutes <= x.minutes && y.tariff <= x.tariff && y.risk <= x.risk + 0.005 && (y.minutes < x.minutes || y.tariff < x.tariff || y.risk < x.risk - 0.005)).toBe(false);
		}
	});

	it('rarely make the cheapest the fastest', () => {
		let same = 0,
			many = 0;
		for (const [a, b] of pairs) {
			const opts = routeOptionsFor(s, ctx(), a, b);
			if (opts.length < 2) continue;
			many++;
			const fast = opts.reduce((x, y) => (y.minutes < x.minutes ? y : x));
			const cheap = opts.reduce((x, y) => (y.tariff < x.tariff ? y : x));
			if (fast === cheap) same++;
		}
		expect(many).toBeGreaterThan(2);
		expect(same / many).toBeLessThanOrEqual(0.34);
	});
});

describe('the board with boats and buses', () => {
	it('posts a street job from a bus terminal and a harbor job from a landing', () => {
		const board = dailyBoard(net, graph, '2026-12-15');
		const street = board.find((c) => c.kind === 'street')!;
		const harbor = board.find((c) => c.kind === 'harbor')!;
		expect(street).toBeTruthy();
		expect([street.from, street.to]).toContain('nub');
		expect(harbor).toBeTruthy();
		// The seasonal boat isn't sailing (no timetable says it is), so its landing gets no work.
		expect([harbor.from, harbor.to]).toContain('hing');
		expect(board).toEqual(dailyBoard(net, graph, '2026-12-15'));
	});

	it('posts no harbor work on a day no boat sails, and leaves the other jobs alone', () => {
		const usual = dailyBoard(net, graph, '2026-12-15');
		const idle = dailyBoard(net, graph, '2026-12-15', { ferriesIdle: ['Boat-F1', 'Boat-F6'] });
		expect(idle.some((c) => c.kind === 'harbor')).toBe(false);
		expect(idle).toEqual(usual.filter((c) => c.kind !== 'harbor'));
	});

	it('posts the seasonal landing when the timetable says it sails', () => {
		const days = ['2026-07-01', '2026-07-02', '2026-07-03', '2026-07-04', '2026-07-05', '2026-07-06'];
		const landings = days.map((d) => dailyBoard(net, graph, d, { ferriesIdle: [] }).find((c) => c.kind === 'harbor')).flatMap((c) => (c ? [c.from, c.to] : []));
		expect(landings).toContain('win');
	});
});

describe('saves from before boats and buses', () => {
	it('keep every charter held and hand over the new ones passed', () => {
		const old = { ...newGame(T0), v: 4, tier: 2, cash: 900 } as any; // Perishables, in the old ladder
		const s = migrate(old, T0);
		expect(s.v).toBe(ENGINE_VERSION);
		expect(tierIn(s, BOSTON)).toBe(tierIndex(BOSTON, 'perishables'));
		expect(s.cash).toBe(900);
		expect(s.log[0].text).toMatch(/Street routes/);
		expect(s.log[0].text).not.toMatch(/Harbor/);
		const late = migrate({ ...newGame(T0), v: 4, tier: 6 } as any, T0);
		expect(tierIn(late, BOSTON)).toBe(tierIndex(BOSTON, 'rescue'));
		expect(late.log[0].text).toMatch(/Street routes and Harbor/);
		const fresh = migrate({ ...newGame(T0), v: 4, tier: 0 } as any, T0);
		expect(tierIn(fresh, BOSTON)).toBe(0);
		expect(fresh.log[0].text).not.toMatch(/New charters/);
	});

	it('settle a version 4 save straight into the new ladder', () => {
		const old = { ...newGame(T0), v: 4, tier: 4 } as any; // Mail routes, in the old ladder
		const s = settle(old, { type: 'catchup' }, ctx());
		expect(tierIn(s, BOSTON)).toBe(tierIndex(BOSTON, 'mail'));
	});
});

describe('replacement buses', () => {
	// Trains stopped between A2 and A4; the MBTA's shuttle timetable has buses A2, A4, A5 (passing A3 by).
	const run = { stops: ['a2', 'a4', 'a5'], hops: [6, 4], headway: 6 };
	const alert = { id: 'sus', effect: 'SUSPENSION', severity: 7, routes: ['A'], stops: ['a2', 'a3', 'a4'], short: 'No trains', lifecycle: 'NEW', shuttle: [run] };
	const c = (now = T0) => ctx(now, { shuttles: shuttlesOf([alert]) });
	const job: Contract = { id: 'j#1', day: '2026-12-15', kind: 'parcels', goods: 'parcels', crates: 4, from: 'a2', to: 'a4', km: 1, bestMin: 6, windowMin: 30, rate: 1.6 };

	it('carry cargo for companies on the street, at the timetable’s pace', () => {
		const s = game(tierIndex(BOSTON, 'street'));
		const opts = routeOptionsFor(s, c(), 'a2', 'a4', [alert]);
		const bus = opts.find((o) => o.legs.length === 1 && o.legs[0].shuttle);
		expect(bus).toBeTruthy();
		expect(bus!.legs[0].minutes).toBe(Math.round(6 + 0.6 * 6));
		// Not to A3: no bus calls there.
		expect(routeOptionsFor(s, c(), 'a2', 'a3', [alert]).some((o) => o.legs.some((l) => l.shuttle))).toBe(false);
	});

	it('are not open to a company without the Street routes charter or wagons', () => {
		const s = game(0);
		expect(routeOptionsFor(s, c(), 'a2', 'a4', [alert]).some((o) => o.legs.some((l) => l.shuttle))).toBe(false);
	});

	it('take the cargo there and log it as a bus ride', () => {
		let s = game(tierIndex(BOSTON, 'street'));
		const opt = routeOptionsFor(s, c(), 'a2', 'a4', [alert]).find((o) => o.service === 'standard' && o.legs[0].shuttle)!;
		s = settle(s, { type: 'accept', contract: job, option: opt, alerts: [alert] }, c());
		s = settle(s, { type: 'tick', vehicles: [], alerts: [alert] }, c(min(5)));
		const lot = s.shipments[0].lots[0];
		expect(lot.vehicleLabel).toBe('shuttle bus');
		expect(s.log.some((m) => /replacement buses/.test(m.text))).toBe(true);
		s = settle(s, { type: 'tick', vehicles: [], alerts: [alert] }, c(min(5 + (lot.rideMinutes ?? 0) + 1)));
		expect(s.shipments[0].status).toBe('delivered');
	});

	it('carry a train leg the suspension caught, where they call at both ends', () => {
		let s = game(tierIndex(BOSTON, 'street'));
		const opt = routeOptionsFor(s, ctx(), 'a2', 'a4').find((o) => o.service === 'standard' && o.legs[0].routeId === 'A')!;
		s = settle(s, { type: 'accept', contract: job, option: opt }, ctx());
		s = settle(s, { type: 'tick', vehicles: [], alerts: [alert] }, c(min(5)));
		expect(s.shipments[0].lots[0].vehicleLabel).toBe('shuttle bus');
		expect(s.shipments[0].lots[0].rideMinutes).toBe(Math.round(6 + 0.6 * 6));
	});
});

describe('shuttle timetables from the MBTA', () => {
	it('match kerbside stops to the stations they serve and time the runs', () => {
		const at = (h: number, m: number) => `2026-12-18T${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}:00-05:00`;
		const row = (trip: string, seq: number, stop: string, t: string) => ({
			id: `${trip}-${seq}`,
			type: 'schedule',
			attributes: { departure_time: t, stop_sequence: seq },
			relationships: { trip: { data: { id: trip, type: 'trip' } }, stop: { data: { id: stop, type: 'stop' } } }
		});
		const trips = [0, 4, 8].flatMap((k, i) => [
			row(`t${i}`, 1, 'kerb-a2', at(22, 30 + k)),
			row(`t${i}`, 2, 'kerb-far', at(22, 33 + k)),
			row(`t${i}`, 3, 'kerb-a4', at(22, 36 + k)),
			row(`t${i}`, 4, 'kerb-a5', at(22, 40 + k))
		]);
		const stop = (id: string, lat: number, lon: number) => ({ id, type: 'stop', attributes: { latitude: lat, longitude: lon } });
		const doc = { data: trips, included: [stop('kerb-a2', 42.3601, -71.0901), stop('kerb-far', 42.4, -71.2), stop('kerb-a4', 42.3598, -71.0702), stop('kerb-a5', 42.3602, -71.0598)] };
		expect(normalizeShuttles(doc, net)).toEqual([{ stops: ['a2', 'a4', 'a5'], hops: [6, 4], headway: 4 }]);
	});
});

describe('the ends of a stopped stretch', () => {
	const alert = { id: 'sus', effect: 'SUSPENSION', severity: 7, routes: ['A'], stops: ['a2', 'a3', 'a4'], ends: ['a2', 'a4'], short: 'No trains', lifecycle: 'NEW' };
	it('are still reached by trains from the open side', () => {
		const s = game(0);
		const to = (b: string) => routeOptionsFor(s, ctx(), 'a1', b, [alert]).filter((o) => o.legs.every((l) => l.routeId === 'A'));
		expect(to('a2').length).toBeGreaterThan(0);
		expect(to('a3')).toHaveLength(0);
		expect(legBlocked(to('a2')[0].legs[0], [alert])).toBeNull();
		expect(legBlocked({ ...to('a2')[0].legs[0], to: 'a3', stops: ['a1', 'a2', 'a3'] }, [alert])).toBe(alert);
	});

	it('are read from what the alert stops at each station', () => {
		const ent = (stop: string, activities: string[]) => ({ route: 'A', stop, activities });
		const doc = {
			data: [
				{
					id: '1',
					type: 'alert',
					attributes: {
						effect: 'SUSPENSION',
						header: 'No trains',
						lifecycle: 'NEW',
						updated_at: '2026-12-18T00:00:00Z',
						informed_entity: [ent('a2', ['BOARD', 'RIDE']), ent('a3', ['BOARD', 'EXIT', 'RIDE']), ent('a4', ['EXIT', 'RIDE'])]
					}
				}
			]
		};
		expect(normalizeAlerts(doc, net)[0].ends).toEqual(['a2', 'a4']);
	});
});
