import { BOSTON } from './city/boston';
import { describe, expect, it } from 'vitest';
import { firstBalance } from './firstBalance';
import { dailyBoard, mailOffers } from './contracts';
import {
	capacity,
	CARGO,
	ENGINE_VERSION,
	migrate,
	newGame,
	objectivesFor,
	optionsForContract,
	projection,
	routeOptionsFor,
	settle,
	trackWords,
	whereIs,
	type Contract,
	type Ctx,
	type GameState,
	mailSlots,
	type LedgerEntry,
	type VehicleView
} from './engine';
import { fixtureNet } from './fixtures';
import { TARIFF_CRATES } from './engine/tuning';
import { chartersTo, levelTier, tierIn, tierIndex, tierReached, } from './meta';
import { buildGraph, options, WALK } from './routing';

/** The standard-service option, so these tests aren't about economy or priority loading. */
const standard = <T extends { service?: string }>(o: T[]): T => o.find((x) => x.service === 'standard') ?? o[0];

const net = fixtureNet();
const graph = buildGraph(net);
// A Tuesday at 11:00 in Boston (16:00 UTC): no rush hour, no late-night premium.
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
function contract(over: Partial<Contract> = {}): Contract {
	return { id: 'd#1', day: '2026-12-15', kind: 'parcels', goods: 'parcels', crates: 6, from: 'a1', to: 'a5', km: 3.3, bestMin: 20, windowMin: 34, rate: 1.6, ...over };
}
function richGame(tier = 0): GameState {
	const s = newGame(T0);
	s.cash = 5000;
	s.charters = chartersTo(BOSTON, tier);
	return s;
}
function ledger(n: number, extra: Partial<LedgerEntry> = {}): LedgerEntry[] {
	return Array.from({ length: n }, (_, i) => ({
		contractId: `x${i}`,
		day: '2026-12-01',
		kind: 'parcels',
		payout: 50,
		tariff: 10,
		minutes: 20,
		onTime: true,
		routes: ['A', 'B', 'D', 'CR-C', 'X'].slice(0, 1 + (i % 5)),
		...extra
	}));
}

describe('route options are real alternatives', () => {
	it('never offers an option that is worse on every count, and options differ in two ways', () => {
		const opts = options(net, graph, 'f2', 'a3');
		expect(opts.length).toBeGreaterThan(1);
		for (const a of opts)
			for (const b of opts) {
				if (a === b) continue;
				const worse = a.minutes >= b.minutes && a.tariff >= b.tariff && a.risk >= b.risk;
				expect(worse && (a.minutes > b.minutes || a.tariff > b.tariff || a.risk > b.risk)).toBe(false);
				const diffs = Number(Math.abs(a.minutes - b.minutes) >= 3) + Number(Math.abs(a.tariff - b.tariff) >= 2) + Number(Math.abs(a.risk - b.risk) >= 0.03);
				expect(diffs).toBeGreaterThanOrEqual(2);
			}
		// Commuter Rail is the fast, dear choice; the streetcar the slow, cheap one.
		const cr = opts.find((o) => o.legs.some((l) => l.mode === 'commuter'))!;
		const sub = opts.find((o) => o.legs.every((l) => l.mode !== 'commuter'))!;
		expect(cr.tariff).toBeGreaterThan(sub.tariff);
	});

	it('links nearby stations by cart once the company owns wagons', () => {
		const s = richGame(1);
		expect(routeOptionsFor(s, ctx(T0), 'b5', 'd3').length).toBe(0);
		s.upgrades.wagons = 1;
		const opts = routeOptionsFor(s, ctx(T0), 'b5', 'd3');
		expect(opts[0].legs.some((l) => l.routeId === WALK)).toBe(true);
	});
});

describe('tiers and locks', () => {
	it('climbs tiers from the ledger and announces each one', () => {
		const s = richGame();
		s.ledger = ledger(8);
		const next = settle(s, { type: 'catchup' }, ctx(T0));
		expect(tierIn(next, BOSTON)).toBe(1);
		expect(next.log[0].text).toMatch(BOSTON.ladder[1].name);
		const top = { deliveries: 500, onTime: 400, repTotal: 80, lines: 10, mailRuns: 60, rescues: 3, medals: 3 };
		expect(tierReached(BOSTON, top)).toBe(tierIndex(BOSTON, 'rescue'));
		// Volume alone isn't enough for the last charters: they want line medals too.
		expect(tierReached(BOSTON, { ...top, deliveries: 900, medals: 0 })).toBe(tierIndex(BOSTON, 'mail'));
	});

	it('opens upgrade levels with the charters, two at a time, never waiting on rescues', () => {
		expect(levelTier(BOSTON, 'porters', 0)).toBe(0);
		expect(levelTier(BOSTON, 'porters', 1)).toBe(0);
		expect(levelTier(BOSTON, 'porters', 2)).toBe(2);
		expect(levelTier(BOSTON, 'porters', 5)).toBe(4);
		expect(levelTier(BOSTON, 'charters', 4)).toBeLessThanOrEqual(tierIndex(BOSTON, 'rules'));
		const s = { ...richGame(0), upgrades: { ...richGame(0).upgrades, porters: 2 } };
		expect(() => settle(s, { type: 'buy', upgrade: 'porters' }, ctx(T0))).toThrow(/Level 3 of Porters/);
	});

	it('refuses cargo the company is not chartered for', () => {
		const s = richGame(0);
		const opt = standard(options(net, graph, 'a1', 'a5'));
		expect(() => settle(s, { type: 'accept', contract: contract({ kind: 'heavy' }), option: opt }, ctx(T0))).toThrow(/Heavy freight/);
	});

	it('only takes morning papers in the morning', () => {
		const s = richGame(0);
		const opt = standard(options(net, graph, 'a1', 'a5'));
		expect(() => settle(s, { type: 'accept', contract: contract({ kind: 'newspapers', hours: [5, 10] }), option: opt }, ctx(T0))).toThrow(/between/);
	});
});

describe('where is my cargo and is it on time', () => {
	function riding() {
		let s = richGame();
		const opt = options(net, graph, 'a1', 'a5').find((o) => o.service === 'standard' && o.legs.every((l) => l.routeId === 'A'))!;
		s = settle(s, { type: 'accept', contract: contract(), option: opt }, ctx(T0));
		s = settle(s, { type: 'tick', vehicles: [veh('t1', 'A', 'a1')], alerts: [] }, ctx(min(1)));
		return s;
	}

	it('describes a lot aboard a train between two stations', () => {
		const s = riding();
		const sh = s.shipments[0];
		const v = veh('t1', 'A', 'a3', { status: 'IN_TRANSIT_TO' });
		const w = whereIs(net, sh, sh.lots[0], { t1: v }, min(4));
		expect(w.text).toMatch(/Aboard A Line t1, between A2 and A3/);
		expect(w.follow.vehicle).toBe('t1');
		expect(w.stations).toEqual(['a1', 'a2', 'a3', 'a4', 'a5']);
		expect(w.index).toBe(1.5);
	});

	it('projects on track, then late, and says so once', () => {
		let s = riding();
		const p1 = projection(s, s.shipments[0], min(2), { t1: veh('t1', 'A', 'a2') });
		expect(p1.status).toBe('ontrack');
		expect(trackWords(p1)).toMatch(/On track, about \d+ min to spare/);
		expect(p1.lowMin).toBeLessThanOrEqual(p1.etaMin);
		expect(p1.highMin).toBeGreaterThanOrEqual(p1.etaMin);

		// The train stalls at a2 until well past the window.
		for (let m = 3; m <= 36; m += 3) s = settle(s, { type: 'tick', vehicles: [veh('t1', 'A', 'a2')], alerts: [] }, ctx(min(m)));
		expect(s.shipments[0].track).toBe('late');
		const lateMsgs = s.log.filter((m) => /running late/.test(m.text));
		expect(lateMsgs).toHaveLength(1);
		expect(lateMsgs[0].kind).toBe('warn');
		s = settle(s, { type: 'tick', vehicles: [veh('t1', 'A', 'a2')], alerts: [] }, ctx(min(37)));
		expect(s.log.filter((m) => /running late/.test(m.text))).toHaveLength(1);
		const p2 = projection(s, s.shipments[0], min(37), { t1: veh('t1', 'A', 'a2') });
		expect(trackWords(p2)).toMatch(/Running late, about \d+ min over: pay drops to about \$\d+/);
		expect(p2.pay).toBeLessThan(p2.fullPay);
	});

	it('tightens the estimate band with the telegraph and uses live predictions', () => {
		const s = riding();
		const loose = projection(s, s.shipments[0], min(2), { t1: veh('t1', 'A', 'a2') });
		s.upgrades.telegraph = 3;
		const lot = s.shipments[0].lots[0].id;
		const tight = projection(s, s.shipments[0], min(2), { t1: veh('t1', 'A', 'a2') }, { [lot]: min(9) });
		expect(tight.live).toBe(true);
		expect(tight.etaMin).toBe(7);
		expect(tight.highMin - tight.lowMin).toBeLessThan(loose.highMin - loose.lowMin + 1);
	});
});

describe('new mechanics', () => {
	it('wagons carry cargo past a shuttle-bus gap', () => {
		let s = richGame(1);
		s.upgrades.wagons = 1;
		const opt = options(net, graph, 'a1', 'a5').find((o) => o.service === 'standard' && o.legs.every((l) => l.routeId === 'A'))!;
		s = settle(s, { type: 'accept', contract: contract(), option: opt }, ctx(T0));
		const shuttle = { id: 'sh', effect: 'SHUTTLE', severity: 7, routes: ['A'], stops: ['a3'], short: 'Shuttle buses', lifecycle: 'NEW' };
		s = settle(s, { type: 'tick', vehicles: [], alerts: [shuttle] }, ctx(min(1)));
		const lot = s.shipments[0].lots[0];
		expect(lot.vehicleLabel).toBe('wagon');
		s = settle(s, { type: 'tick', vehicles: [], alerts: [shuttle] }, ctx(min(1 + (lot.rideMinutes ?? 0) + 1)));
		expect(s.shipments[0].status).toBe('delivered');
	});

	it('fragile goods may crack at a change of train, by a fixed chance', () => {
		const run = (kind: 'fragile' | 'parcels', id: string, service?: 'priority') => {
			let s = richGame(1);
			let opt = standard(options(net, graph, 'a1', 'b5', { transferPenalty: 0 }));
			if (service) opt = options(net, graph, 'a1', 'b5', { transferPenalty: 0 }).find((o) => o.service === service && o.transfers === 1)!;
			expect(opt.transfers).toBe(1);
			s = settle(s, { type: 'accept', contract: contract({ kind, to: 'b5', id, crates: 4 }), option: opt }, ctx(T0));
			s = settle(s, { type: 'tick', vehicles: [veh('t1', 'A', 'a1')], alerts: [] }, ctx(min(1)));
			s = settle(s, { type: 'tick', vehicles: [veh('t1', 'A', 'a3')], alerts: [] }, ctx(min(5)));
			s = settle(s, { type: 'tick', vehicles: [veh('t2', 'B', 'a3')], alerts: [] }, ctx(min(11)));
			s = settle(s, { type: 'tick', vehicles: [veh('t2', 'B', 'b5')], alerts: [] }, ctx(min(15)));
			return s;
		};
		const ids = Array.from({ length: 120 }, (_, i) => `job${i}`);
		const standardRuns = ids.map((id) => run('fragile', id));
		const cracked = standardRuns.filter((s) => (s.shipments[0].cracked ?? 0) > 0);
		// About three in ten at one change with no porters, and never the same answer twice for the same job.
		expect(cracked.length / ids.length).toBeGreaterThan(0.18);
		expect(cracked.length / ids.length).toBeLessThan(0.42);
		expect(run('fragile', cracked[0].shipments[0].contract.id).shipments[0].cracked).toBe(1);
		expect(cracked[0].log.some((m) => /cracked/.test(m.text))).toBe(true);
		// A cracked crate of four costs a quarter of the pay.
		const whole = standardRuns.find((s) => !s.shipments[0].cracked)!;
		expect(cracked[0].shipments[0].payout! / whole.shipments[0].payout!).toBeCloseTo(0.75, 1);
		// Priority loading's careful hands crack fewer.
		const careful = ids.map((id) => run('fragile', id, 'priority')).filter((s) => (s.shipments[0].cracked ?? 0) > 0);
		expect(careful.length).toBeLessThan(cracked.length);
		expect(ids.some((id) => (run('parcels', id).shipments[0].cracked ?? 0) > 0)).toBe(false);
	});

	it('the crowding rule waits for an emptier train', () => {
		let s = richGame(tierIndex(BOSTON, 'rules'));
		s.rules = { reroute: false, liftOut: false, crowdLimit: 50 };
		const opt = options(net, graph, 'a1', 'a5').find((o) => o.service === 'standard' && o.legs.every((l) => l.routeId === 'A'))!;
		s = settle(s, { type: 'accept', contract: contract(), option: opt }, ctx(T0));
		s = settle(s, { type: 'tick', vehicles: [veh('t1', 'A', 'a1', { carriages: [{ pct: 80 }] })], alerts: [] }, ctx(min(1)));
		expect(s.shipments[0].lots[0].state).toBe('waiting');
		s = settle(s, { type: 'tick', vehicles: [veh('t2', 'A', 'a1', { carriages: [{ pct: 20 }] })], alerts: [] }, ctx(min(6)));
		expect(s.shipments[0].lots[0].vehicleId).toBe('t2');
	});

	it('the reroute rule steers around a suspension by itself', () => {
		let s = richGame(tierIndex(BOSTON, 'rules'));
		s.rules = { reroute: true, liftOut: false, crowdLimit: null };
		const opt = options(net, graph, 'a1', 'a5').find((o) => o.service === 'standard' && o.legs.every((l) => l.routeId === 'A'))!;
		s = settle(s, { type: 'accept', contract: contract(), option: opt }, ctx(T0));
		const susp = { id: 'su', effect: 'SUSPENSION', severity: 8, routes: ['A'], stops: [], short: 'No A trains', lifecycle: 'NEW' };
		s = settle(s, { type: 'tick', vehicles: [], alerts: [susp] }, ctx(min(1)));
		const lot = s.shipments[0].lots[0];
		expect(lot.legs.every((l) => l.routeId !== 'A')).toBe(true);
		expect(s.log.some((m) => /Dispatcher rerouted/.test(m.text))).toBe(true);
	});

	it('mail routes start runs on their own and pay on delivery', () => {
		let s = richGame(tierIndex(BOSTON, 'mail'));
		const offer = mailOffers(net, graph, '2026-12-14')[0];
		expect(offer).toBeTruthy();
		s = settle(s, { type: 'sign-mail', offer }, ctx(T0));
		s = settle(s, { type: 'tick', vehicles: [], alerts: [] }, ctx(min(1)));
		const mail = s.shipments.filter((x) => x.contract.kind === 'mail');
		expect(mail).toHaveLength(1);
		expect(s.mail[0].runs).toBe(1);
		s = settle(s, { type: 'catchup' }, ctx(min(170)));
		expect(s.ledger.some((l) => l.kind === 'mail')).toBe(true);
		// The next run waits for its interval.
		expect(s.mail[0].runs).toBe(1);
	});

	it('one small mail route comes with the street routes, and full ones with the mail charter', () => {
		const offers = mailOffers(net, graph, '2026-12-14');
		const big = { ...offers[0], crates: 8, everyMin: 240 };
		expect(() => settle(richGame(tierIndex(BOSTON, 'heavy')), { type: 'sign-mail', offer: big }, ctx(T0))).toThrow(/Street routes/);
		const young = richGame(tierIndex(BOSTON, 'street'));
		young.upgrades.depot = 4;
		const s = settle(young, { type: 'sign-mail', offer: big }, ctx(T0));
		expect(s.mail[0]).toMatchObject({ crates: 4, everyMin: 360 });
		expect(() => settle(s, { type: 'sign-mail', offer: { ...big, id: 'another' } }, ctx(T0))).toThrow(/Mail routes charter|Mail routes/);
		const old = richGame(tierIndex(BOSTON, 'mail'));
		old.upgrades.depot = 5;
		expect([mailSlots(young), mailSlots(old)]).toEqual([1, 4]);
		expect(settle(old, { type: 'sign-mail', offer: big }, ctx(T0)).mail[0]).toMatchObject({ crates: 8, everyMin: 240 });
	});

	it('charters add room on one line', () => {
		const s = richGame(tierIndex(BOSTON, 'mainline'));
		s.upgrades.charters = 2;
		const next = settle(s, { type: 'charter', routeId: 'A' }, ctx(T0));
		expect(next.charterLine).toBe('A');
		let g = next;
		const opt = options(net, graph, 'a1', 'a5').find((o) => o.service === 'standard' && o.legs.every((l) => l.routeId === 'A'))!;
		g = settle(g, { type: 'accept', contract: contract({ crates: capacity(0) + 6 }), option: opt }, ctx(T0));
		g = settle(g, { type: 'tick', vehicles: [veh('t1', 'A', 'a1')], alerts: [] }, ctx(min(1)));
		expect(g.shipments[0].lots[0].crates).toBe(capacity(0) + 6);
	});

	it('objectives pay a bonus once met', () => {
		const day = '2026-12-15';
		const objs = objectivesFor(BOSTON, day, 0);
		expect(objs).toHaveLength(3);
		expect(objectivesFor(BOSTON, day, 0)).toEqual(objs);
		const s = richGame();
		s.ledger = ledger(2, { day, routes: ['A', 'B', 'D'], transfers: 0, to: 'a5' }).map((l, i) => ({ ...l, payout: 120 + i, to: i ? 'b5' : 'a5' }));
		const cash = s.cash;
		const next = settle(s, { type: 'catchup' }, ctx(T0));
		expect(next.cash).toBeGreaterThan(cash);
		expect(next.objectivesDone.filter((k) => k.startsWith(day)).length).toBeGreaterThan(0);
	});
});

describe('board and saves', () => {
	it('offers new companies a short, well-paid first job', async () => {
		const { starterContract } = await import('./contracts');
		const c = starterContract(net, graph, '2026-12-15')!;
		expect(c.id).toBe('2026-12-15#starter');
		expect(c.bestMin).toBeLessThan(25);
	});

	it('the board has every kind of job and is the same for everyone', () => {
		const a = dailyBoard(net, graph, '2026-12-15');
		expect(a).toEqual(dailyBoard(net, graph, '2026-12-15'));
		expect(a.length).toBeGreaterThan(5);
		for (const c of a) expect(CARGO[c.kind]).toBeTruthy();
	});

	it('posts big consignments: several trainloads, a window with room for them, a tariff that grows with the load', () => {
		firstBalance();
		const big = dailyBoard(net, graph, '2026-12-15').filter((c) => c.consignment);
		expect(big.length).toBeGreaterThan(0);
		for (const c of big) {
			expect(c.crates).toBeGreaterThan(CARGO[c.kind].crates[1]);
			expect(c.crates).toBeGreaterThan(capacity(0));
			// More time than an ordinary job of the kind on the same run.
			expect(c.windowMin).toBeGreaterThan(Math.round(c.bestMin * CARGO[c.kind].window) + 3);
		}
		const c = big[0];
		const s = newGame(T0);
		s.charters = chartersTo(BOSTON, 9);
		const opts = (crates: number) => optionsForContract(s, ctx(T0), { ...c, crates }).find((o) => o.service === 'standard')!;
		expect(opts(4 * TARIFF_CRATES).tariff).toBeGreaterThan(opts(TARIFF_CRATES).tariff * 3);
	});

	it('brings an old save forward without losing cash or ledger', () => {
		const old = { v: 2, cash: 321, rep: { A: 2 }, upgrades: { porters: 1, depot: 0, telegraph: 1 }, taken: ['x'], shipments: [], ledger: ledger(8), log: [], lastTick: T0, seq: 5 };
		const s = migrate(old, T0);
		expect(s.v).toBe(ENGINE_VERSION);
		expect(s.cash).toBe(321);
		expect(s.upgrades.porters).toBe(1);
		expect(s.upgrades.wagons).toBe(0);
		expect(s.ledger).toHaveLength(8);
		expect(tierIn(s, BOSTON)).toBe(1);
	});
});

describe('the Commuter Rail trade-off', () => {
	it('is faster but dearer than the streetcar on a long haul', () => {
		const opts = options(net, graph, 'f2', 'a3');
		const cr = opts.find((o) => o.legs.some((l) => l.mode === 'commuter'))!;
		const car = opts.find((o) => o.legs.every((l) => l.mode !== 'commuter'))!;
		expect(cr.minutes).toBeLessThan(car.minutes);
		expect(cr.tariff).toBeGreaterThan(car.tariff);
	});
});
