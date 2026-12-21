// The long game and route trade-offs: service levels, branches, medals, milestones, live jobs.
import { BOSTON } from './city/boston';
import { describe, expect, it } from 'vitest';
import { firstBalance } from './firstBalance';
import { cityNet } from '../../../scripts/sim/city';
import { haversineKm } from '../geo';
import { branchTier, branchCost, branchUpkeep, MILESTONES, RENT_PER_CHARTER } from './company';
import { totalRent } from './engine/pay';
import { branchContracts, liveContracts } from './contracts';
import {
	ENGINE_VERSION,
	migrate,
	milestoneStats,
	newGame,
	objectiveMet,
	optionsForContract,
	progressOf,
	settle,
	type AlertView,
	type Contract,
	type Ctx,
	type GameState,
	type VehicleView
} from './engine';
import { fixtureNet } from './fixtures';
import { chartersTo, tierIndex } from './meta';
import { buildGraph, options, tradeoffWords, type RouteOption } from './routing';

const net = fixtureNet();
const graph = buildGraph(net);
// A Tuesday at 11:00 in Boston: no rush hour, no night pause.
const T0 = Date.parse('2026-12-15T16:00:00Z');
const ctx = (now: number): Ctx => ({ city: BOSTON, net, graph, now });
const min = (m: number) => T0 + m * 60_000;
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
const contract = (over: Partial<Contract> = {}): Contract => ({
	id: 'd#1',
	day: '2026-12-15',
	kind: 'parcels',
	goods: 'parcels',
	crates: 6,
	from: 'a1',
	to: 'a5',
	km: 3.3,
	bestMin: 20,
	windowMin: 34,
	rate: 1.6,
	...over
});
const rich = (tier = tierIndex(BOSTON, 'mainline')): GameState => ({ ...newGame(T0), cash: 20_000, charters: chartersTo(BOSTON, tier) });
const dominated = (a: RouteOption, b: RouteOption) =>
	b.minutes <= a.minutes && b.tariff <= a.tariff && b.risk <= a.risk + 0.005 && (b.minutes < a.minutes || b.tariff < a.tariff || b.risk < a.risk - 0.005);

describe('route options are real trade-offs', () => {
	const city = cityNet();
	const g = buildGraph(city);
	const ids = Object.keys(city.stations);
	const samples: RouteOption[][] = [];
	for (let i = 0; i < ids.length; i += 3) {
		for (let j = 1; j < ids.length; j += 7) {
			const a = city.stations[ids[i]],
				b = city.stations[ids[j]];
			const km = haversineKm(a.lat, a.lon, b.lat, b.lon);
			if (a.id === b.id || km < 2 || km > 12) continue;
			const o = options(city, g, a.id, b.id, { handlingMinutes: 4 });
			if (o.length) samples.push(o);
		}
	}

	it('never offers an option that another beats on time, cost and risk at once', () => {
		expect(samples.length).toBeGreaterThan(50);
		for (const o of samples) for (const a of o) expect(o.some((b) => b !== a && dominated(a, b))).toBe(false);
	});

	it('nearly always offers a choice, and the cheapest is rarely the fastest', () => {
		const multi = samples.filter((o) => o.length > 1);
		expect(multi.length / samples.length).toBeGreaterThan(0.9);
		const cheapFast = multi.filter((o) => {
			const cheap = [...o].sort((x, y) => x.tariff - y.tariff || x.minutes - y.minutes)[0];
			return cheap.minutes === Math.min(...o.map((x) => x.minutes));
		});
		expect(cheapFast.length / multi.length).toBeLessThan(0.1);
	});

	it('says only what the minutes and tariff don’t', () => {
		const o = samples.find((x) => x.length > 2)!;
		const slow = [...o].sort((x, y) => y.minutes - x.minutes)[0];
		const fast = [...o].sort((x, y) => x.minutes - y.minutes)[0];
		expect(tradeoffWords(slow, fast.minutes + 1)).toBe('Too slow for full pay');
		expect(tradeoffWords(fast, fast.minutes * 4)).toBe('Early enough for the bonus');
		expect(tradeoffWords(fast, fast.minutes + 1)).toBe('');
	});
});

describe('service levels', () => {
	const pick = (service: string) => options(net, graph, 'a1', 'a5').find((o) => o.service === service && o.legs.length === 1 && o.legs[0].routeId === 'A')!;

	it('economy costs less but waits its turn at the freight door', () => {
		firstBalance();
		const eco = pick('economy');
		const std = pick('standard');
		expect(eco.tariff).toBeLessThan(std.tariff);
		expect(eco.minutes).toBeGreaterThan(std.minutes);
		let s = settle(rich(0), { type: 'accept', contract: contract(), option: eco }, ctx(T0));
		expect(s.shipments[0].lots[0].state).toBe('handling');
		s = settle(s, { type: 'tick', vehicles: [veh('t1', 'A', 'a1')], alerts: [] }, ctx(min(1)));
		expect(s.shipments[0].lots[0].state).toBe('handling');
		s = settle(s, { type: 'tick', vehicles: [veh('t2', 'A', 'a1')], alerts: [] }, ctx(min(5)));
		expect(s.shipments[0].lots[0].vehicleId).toBe('t2');
	});

	it('priority loading boards a packed train and changes trains in a minute', () => {
		firstBalance();
		const pri = options(net, graph, 'a1', 'b5').find((o) => o.service === 'priority' && o.legs.length === 2)!;
		const std = options(net, graph, 'a1', 'b5').find((o) => o.service === 'standard' && o.legs.length === 2);
		if (std) expect(pri.tariff).toBeGreaterThan(std.tariff);
		let s = settle(rich(0), { type: 'accept', contract: contract({ to: 'b5', crates: 8 }), option: pri }, ctx(T0));
		const packed = veh('t1', 'A', 'a1', { carriages: [{ pct: 95 }] });
		s = settle(s, { type: 'tick', vehicles: [packed], alerts: [] }, ctx(min(1)));
		expect(s.shipments[0].lots).toHaveLength(1);
		expect(s.shipments[0].lots[0].crates).toBe(8);
		s = settle(s, { type: 'tick', vehicles: [veh('t1', 'A', 'a3')], alerts: [] }, ctx(min(4)));
		expect(s.shipments[0].lots[0].readyAt).toBe(min(5));
	});
});

describe('branch offices', () => {
	it('costs more for each branch and charges daily upkeep', () => {
		let s = rich(branchTier(BOSTON));
		s = settle(s, { type: 'open-branch', station: 'a3' }, ctx(T0));
		s = settle(s, { type: 'open-branch', station: 'a1' }, ctx(T0));
		expect(s.cash).toBe(20_000 - branchCost(0) - branchCost(1));
		const before = s.cash;
		s = settle(s, { type: 'catchup' }, ctx(T0 + 86_400_000));
		const held = branchTier(BOSTON) + 1;
		expect(before - s.cash).toBe(branchUpkeep(0, held) + branchUpkeep(1, held));
		expect(totalRent(s)).toBe(12 + 16 + 2 * RENT_PER_CHARTER * held);
	});

	it('raises each branch’s rent with the charters held in its city', () => {
		const s = settle(rich(branchTier(BOSTON)), { type: 'open-branch', station: 'a3' }, ctx(T0));
		const more = rich(branchTier(BOSTON) + 2);
		more.branches = s.branches;
		expect(totalRent(more) - totalRent(s)).toBe(2 * RENT_PER_CHARTER);
		expect(totalRent(s, BOSTON.id) - totalRent(s)).toBe(branchUpkeep(1, branchTier(BOSTON) + 1));
	});

	it('charges rent only for days the company did business, so a week away costs nothing', () => {
		let s = rich(branchTier(BOSTON));
		s = settle(s, { type: 'open-branch', station: 'a3' }, ctx(T0));
		const opened = s.cash;
		// The first day away pays for the day the branch opened; the rest of the week is free.
		for (let d = 1; d <= 7; d++) s = settle(s, { type: 'catchup' }, ctx(T0 + d * 86_400_000));
		expect(opened - s.cash).toBe(totalRent(s));
		expect(s.branches).toHaveLength(1);
		// Back at work: that day's rent comes due the next morning.
		s = settle(s, { type: 'buy', upgrade: 'porters' }, ctx(T0 + 7 * 86_400_000 + 3_600_000));
		const back = s.cash;
		s = settle(s, { type: 'catchup' }, ctx(T0 + 8 * 86_400_000 + 3_600_000));
		expect(back - s.cash).toBe(totalRent(s));
	});

	it('needs the charter and closes the newest branch when the rent can’t be paid', () => {
		expect(() => settle(rich(0), { type: 'open-branch', station: 'a3' }, ctx(T0))).toThrow(/charter/);
		let s = settle({ ...rich(branchTier(BOSTON)), cash: branchCost(0) + branchCost(1) }, { type: 'open-branch', station: 'a3' }, ctx(T0));
		s = settle(s, { type: 'open-branch', station: 'a1' }, ctx(T0));
		expect(s.cash).toBe(0);
		s = settle(s, { type: 'catchup' }, ctx(T0 + 86_400_000));
		expect(s.branches.map((b) => b.station)).toEqual(['a3']);
		expect(s.cash).toBeGreaterThanOrEqual(0);
		expect(s.log.some((l) => /closed: the rent/.test(l.text))).toBe(true);
	});

	it('posts a local job and a canvassing run to an unserved station on its lines', () => {
		const jobs = branchContracts(net, graph, '2026-12-15', { branches: [{ station: 'a3' }], served: ['a3', 'a2'], charters: chartersTo(BOSTON, 1) });
		expect(jobs.some((c) => c.id.startsWith('branch:a3:2026-12-15:1'))).toBe(true);
		const canvass = jobs.find((c) => c.id.includes(':canvass:'));
		expect(canvass?.from).toBe('a3');
		expect(['a2', 'a3']).not.toContain(canvass?.to);
		// The same branch on the same day posts the same jobs.
		expect(branchContracts(net, graph, '2026-12-15', { branches: [{ station: 'a3' }], served: ['a3', 'a2'], charters: chartersTo(BOSTON, 1) })).toEqual(jobs);
	});

	it('pays more for deliveries from a branch, and its clerks change trains in a minute', () => {
		const opt = options(net, graph, 'a1', 'a5').find((o) => o.service === 'standard' && o.legs.length === 1)!;
		const run = (s: GameState) => {
			s = settle(s, { type: 'accept', contract: contract(), option: opt }, ctx(T0));
			s = settle(s, { type: 'tick', vehicles: [veh('t1', 'A', 'a1')], alerts: [] }, ctx(min(1)));
			s = settle(s, { type: 'tick', vehicles: [veh('t1', 'A', 'a5')], alerts: [] }, ctx(min(10)));
			return s.shipments[0].payout!;
		};
		const plain = run(rich(branchTier(BOSTON)));
		const withBranch = run(settle(rich(branchTier(BOSTON)), { type: 'open-branch', station: 'a1' }, ctx(T0)));
		expect(withBranch).toBeGreaterThan(plain);
	});
});

describe('medals and milestones', () => {
	it('awards a line medal once every station on the line is served', () => {
		let s = rich(0);
		s.served = ['a1', 'a2', 'a3', 'a4'];
		s = settle(s, { type: 'catchup' }, ctx(T0));
		expect(s.medals).toHaveLength(0);
		s.served.push('a5');
		const cash = s.cash;
		s = settle(s, { type: 'catchup' }, ctx(T0));
		expect(s.medals.map((m) => m.routeId)).toEqual(['A']);
		expect(s.cash).toBeGreaterThan(cash);
	});

	it('records milestones once, with the date, in the company history', () => {
		let s = rich(0);
		s.ledger = Array.from({ length: 50 }, (_, i) => ({
			contractId: `x${i}`,
			day: '2026-12-01',
			kind: 'parcels' as const,
			payout: 40,
			tariff: 5,
			minutes: 20,
			onTime: true,
			routes: ['A'],
			crates: 6
		}));
		s = settle(s, { type: 'catchup' }, ctx(T0));
		const ids = s.milestones.map((m) => m.id);
		expect(ids).toContain('first');
		expect(ids).toContain('d50');
		s = settle(s, { type: 'catchup' }, ctx(T0 + 60_000));
		expect(s.milestones.filter((m) => m.id === 'd50')).toHaveLength(1);
		expect(MILESTONES.length).toBeGreaterThan(15);
	});
});

describe('live jobs', () => {
	const lift: AlertView = { id: 'e1', effect: 'ELEVATOR_CLOSURE', severity: 3, routes: ['A'], stops: ['a3'], short: 'Elevator out', lifecycle: 'ONGOING' };
	const shuttle: AlertView = { id: 's1', effect: 'SHUTTLE', severity: 7, routes: ['A'], stops: ['a2', 'a3', 'a4'], short: 'Shuttle buses', lifecycle: 'ONGOING' };

	it('turns a broken elevator and a bus bridge into well-paid jobs that need equipment', () => {
		const jobs = liveContracts(net, graph, '2026-12-15', [lift, shuttle], [], T0);
		const e = jobs.find((c) => c.event?.type === 'elevator')!;
		expect(e.from).toBe('a3');
		expect(e.needs).toEqual({ upgrade: 'hoist', level: 1 });
		expect(e.event!.reason).toMatch(/Elevator out at A3/);
		const b = jobs.find((c) => c.event?.type === 'shuttle')!;
		expect(b.needs?.upgrade).toBe('wagons');
		// Everyone sees the same job for the same alert on the same day.
		expect(liveContracts(net, graph, '2026-12-15', [lift, shuttle], [], T0)).toEqual(jobs);
		// And it can't be taken without the equipment.
		const s = rich(1);
		// No route at all without a hoist (it couldn't be loaded); a route planned with one still needs the hoist.
		expect(optionsForContract(s, ctx(T0), e, [lift])).toEqual([]);
		const hoisted = { ...s, upgrades: { ...s.upgrades, hoist: 1 } };
		const opt = optionsForContract(hoisted, ctx(T0), e, [lift])[0];
		expect(() => settle(s, { type: 'accept', contract: e, option: opt, alerts: [lift] }, ctx(T0))).toThrow(/hoist/i);
	});

	it('packed trains post an overflow job on that line', () => {
		const full = (id: string, stop: string) => veh(id, 'A', stop, { carriages: [{ pct: 85 }] });
		const jobs = liveContracts(net, graph, '2026-12-15', [], [full('x', 'a1'), full('y', 'a4')], T0);
		const c = jobs.find((x) => x.event?.type === 'crowd')!;
		expect(net.stations[c.from].routes).toContain('A');
		expect(c.bonus).toBeGreaterThan(1);
	});
});

describe('the last trains', () => {
	// Tuesday night into Wednesday: service ends around 12:30 am.
	const late = Date.parse('2026-12-16T05:15:00Z'); // 12:15 am Boston
	it('warns before taking a route that runs past the last trains', () => {
		const s = rich(0);
		const opts = optionsForContract(s, ctx(late), contract({ to: 'b5' }));
		expect(opts.some((o) => o.lastCall)).toBe(true);
		for (const o of opts.filter((x) => x.lastCall?.status === 'miss')) expect(o.risk).toBeGreaterThanOrEqual(0.9);
	});

	it('races the last trains, then waits for morning with the clock still running', () => {
		const opt = options(net, graph, 'a1', 'a5').find((o) => o.service === 'standard' && o.legs.length === 1)!;
		let s = settle(rich(0), { type: 'accept', contract: contract(), option: opt }, ctx(late));
		// An A train is still out on the line, heading away.
		s = settle(s, { type: 'tick', vehicles: [veh('y', 'A', 'a4')], alerts: [] }, ctx(late + 60_000));
		expect(s.shipments[0].track).toBe('lastcall');
		expect(s.log.some((l) => /Racing the last trains/.test(l.text))).toBe(true);
		// A few minutes later the last A train has gone.
		s = settle(s, { type: 'tick', vehicles: [veh('z', 'B', 'b1')], alerts: [] }, ctx(late + 3 * 60_000));
		expect(s.shipments[0].track).toBe('night');
		expect(s.log[0].text).toMatch(/trains have stopped/);
		expect(s.log[0].text).toMatch(/late, paying about \$/);
	});
});

describe('saves', () => {
	it('brings a version 3 save forward keeping mail, clients and rules', () => {
		const old = { ...newGame(T0), v: 3, cash: 777, mail: [{ id: 'm', from: 'a1', to: 'a5', crates: 4, everyMin: 240, rate: 1, nextAt: 0, runs: 3 }], clients: { beacon: { trust: 4, delivered: 9 } }, rules: { reroute: true, liftOut: false, crowdLimit: 70 } } as any;
		delete old.branches;
		delete old.served;
		old.ledger = [{ contractId: 'x', day: '2026-12-01', kind: 'parcels', payout: 1, tariff: 1, minutes: 1, onTime: true, routes: ['A'], to: 'a5' }];
		const s = migrate(old, T0);
		expect(s.v).toBe(ENGINE_VERSION);
		expect(s.cash).toBe(777);
		expect(s.mail).toHaveLength(1);
		expect(s.clients.beacon.trust).toBe(4);
		expect(s.rules.reroute).toBe(true);
		expect(s.branches).toEqual([]);
		expect(s.served).toContain('a5');
	});
});

describe('the ledger keeps recent lines and lifetime totals', () => {
	const line = (i: number, day: string, extra: Record<string, unknown> = {}) => ({
		contractId: `x${i}`,
		day,
		kind: 'parcels' as const,
		payout: 40,
		tariff: 5,
		minutes: 20,
		onTime: i % 2 === 0,
		routes: ['A'],
		to: `a${(i % 5) + 1}`,
		crates: 6,
		...extra
	});

	it('folds lines older than the window into totals without losing any count', () => {
		let s = rich(0);
		s.ledger = [
			...Array.from({ length: 30 }, (_, i) => line(i, '2026-08-01')),
			line(30, '2026-08-02', { kind: 'mail', rescue: true, routes: ['CR-X', 'B'] }),
			...Array.from({ length: 5 }, (_, i) => line(40 + i, '2026-12-14'))
		];
		const before = { p: progressOf(structuredClone(s)), m: milestoneStats(structuredClone(s), net) };
		s = settle(s, { type: 'catchup' }, ctx(T0));
		expect(s.ledger.every((l) => l.day >= '2026-10-16')).toBe(true);
		expect(s.ledger).toHaveLength(5);
		expect(s.totals.boston.deliveries).toBe(30);
		expect(s.totals.boston.mailRuns).toBe(1);
		expect(s.totals.boston.lines.sort()).toEqual(['A', 'B', 'CR-X']);
		expect(progressOf(s)).toEqual(before.p);
		expect(milestoneStats(s, net)).toEqual({ ...before.m, branches: s.branches.length, medals: s.medals.length, bestWeek: s.bestWeek });
		// Folding twice changes nothing.
		const again = settle(s, { type: 'catchup' }, ctx(T0 + 60_000));
		expect(again.totals).toEqual(s.totals);
	});

	it('remembers stations delivered to long ago, so they are not new again', () => {
		let s = rich(0);
		s.ledger = [line(0, '2026-08-01', { to: 'a5' })];
		s = settle(s, { type: 'catchup' }, ctx(T0));
		expect(s.ledger).toHaveLength(0);
		s.ledger.push(line(1, '2026-12-15', { to: 'a5' }));
		expect(objectiveMet(s, 'newstation', '2026-12-15')).toBe(false);
	});

	it('brings a version 7 save forward with empty totals', () => {
		const old: any = { ...newGame(T0), v: 7 };
		delete old.totals;
		expect(migrate(old, T0).totals).toEqual({});
	});
});
