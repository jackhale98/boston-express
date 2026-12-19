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
import { kindTier, tierIndex, } from './meta';
import { buildGraph, choose, makeOption, plan, riskFor } from './routing';

const net = fixtureNetModes();
const graph = buildGraph(net);
const T0 = Date.parse('2026-12-15T16:00:00Z'); // a Tuesday, 11:00 in Boston
const min = (m: number) => T0 + m * 60_000;
const ctx = (now = T0, extra: Partial<Ctx> = {}): Ctx => ({ city: BOSTON, net, graph, now, ...extra });
const game = (tier: number): GameState => ({ ...newGame(T0), cash: 5000, tier });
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
		expect(s.tier).toBe(tierIndex(BOSTON, 'perishables'));
		expect(s.cash).toBe(900);
		expect(s.log[0].text).toMatch(/Street routes/);
		expect(s.log[0].text).not.toMatch(/Harbor/);
		const late = migrate({ ...newGame(T0), v: 4, tier: 6 } as any, T0);
		expect(late.tier).toBe(tierIndex(BOSTON, 'rescue'));
		expect(late.log[0].text).toMatch(/Street routes and Harbor/);
		const fresh = migrate({ ...newGame(T0), v: 4, tier: 0 } as any, T0);
		expect(fresh.tier).toBe(0);
		expect(fresh.log[0].text).not.toMatch(/New charters/);
	});

	it('settle a version 4 save straight into the new ladder', () => {
		const old = { ...newGame(T0), v: 4, tier: 4 } as any; // Mail routes, in the old ladder
		const s = settle(old, { type: 'catchup' }, ctx());
		expect(s.tier).toBe(tierIndex(BOSTON, 'mail'));
	});
});
