// The job card, its gauge and the engine tell the same story: what a way is promised to take and pay is
// what the engine then does with it (audit 07, section 3).
import { afterEach, describe, expect, it } from 'vitest';
import { clearSchedules, type Schedule } from '../schedule';
import { BOSTON } from './city/boston';
import { type Contract, type Ctx, type VehicleView, basePay, missChanceOf, newGame, optionsForContract, payAt, quotedPay, routeOptionsFor, settle, trainSpace } from './engine';
import { fixtureNet } from './fixtures';
import { conditions, combine, trustBonus } from './meta';
import { buildGraph, plan } from './routing';

const net = fixtureNet();
const graph = buildGraph(net);
const ctx = (now: number): Ctx => ({ city: BOSTON, net, graph, now });
const wednesday = (hhmm: string) => Date.parse(`2026-12-16T${hhmm}:00-05:00`);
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
// The made-up network with a timetable: line A every 3 minutes at the morning rush and 4 at midday, A1 to A5
// in 8 minutes; the Commuter Rail A5 to F2 at 7:50 and 8:50 on weekdays, 20 minutes to A1.
const zeros = (n: number) => Array.from({ length: 10 }, () => n);
const schedule: Schedule = {
	v: 1,
	city: 'test',
	dates: {},
	bands: [],
	r: {
		A: {
			pace: zeros(1),
			d: {
				'0': {
					c: [{ s: ['a1', 'a2', 'a3', 'a4', 'a5'], t: [0, 120, 240, 360, 480] }],
					h: Object.fromEntries(['a1', 'a2', 'a3', 'a4'].map((s) => [s, [6, 3, 4, 3, 6, 10, 8, 12, 15, 20]])),
					e: Object.fromEntries(['a1', 'a2', 'a3', 'a4'].map((s) => [s, [300, 1470, 360, 1500, 420, 1410]]))
				}
			}
		},
		'CR-C': {
			pace: zeros(1),
			d: { '0': { c: [{ s: ['a5', 'a1', 'f1', 'f2'], t: [0, 1200, 1800, 2400], x: [[470, 530], [], []] }], h: { a5: [0, 60, 60, 0, 0, 0, 0, 0, 0, 0] }, e: {} } }
		}
	}
};
const timed = () => {
	const n = { ...fixtureNet(), schedule };
	return { net: n, graph: buildGraph(n) };
};
afterEach(() => clearSchedules());

const job = (crates: number, day = '2026-12-16'): Contract => ({ id: 'd#1', day, kind: 'parcels', goods: 'parcels', crates, from: 'a1', to: 'a5', km: 3, bestMin: 10, windowMin: 30, rate: 1.6 });

describe('a load bigger than one train', () => {
	it('at rush hour, the card counts the trains the engine splits it across', () => {
		const rush = wednesday('08:00');
		expect(combine(conditions(rush)).capacityMul).toBeLessThan(1);
		const s0 = { ...newGame(rush), cash: 500 };
		const leg = { routeId: 'A', mode: 'subway' as const };
		// One more crate than fits a packed train, fewer than fit an empty one.
		const crates = trainSpace(s0, leg, 'standard', 0.75) + 1;
		expect(crates).toBeLessThanOrEqual(trainSpace(s0, leg, 'standard'));
		for (const [at, want] of [
			[rush, 2],
			[wednesday('12:00'), 1]
		] as const) {
			const opt = routeOptionsFor(s0, ctx(at), 'a1', 'a5', [], 'parcels', undefined, false, undefined, crates).find((o) => o.service === 'standard')!;
			expect(opt.trainloads ?? 1).toBe(want);
			let s = settle(s0, { type: 'accept', contract: job(crates), option: opt }, ctx(at));
			s = settle(s, { type: 'tick', vehicles: [veh('a', 'A', 'a1')], alerts: [] }, ctx(at + 60_000));
			expect(s.shipments[0].lots).toHaveLength(want);
		}
	});

	it('priority loading is spared the crowding, in the engine and on the card', () => {
		const s0 = { ...newGame(0), cash: 500 };
		const leg = { routeId: 'A', mode: 'subway' as const };
		expect(trainSpace(s0, leg, 'priority', 0.5)).toBe(trainSpace(s0, leg, 'priority', 1));
		expect(trainSpace(s0, leg, 'standard', 0.5)).toBeLessThan(trainSpace(s0, leg, 'standard', 1));
	});
});

describe('the gauge', () => {
	it('never leaves a load that fits behind at rush hour, as the engine never does', () => {
		const { net, graph } = timed();
		const legs = plan(net, graph, 'a1', 'a5')!;
		const rush = wednesday('08:00');
		// One leg, a load that fits: priority loading's quicker changes and bigger space buy nothing here, so it
		// misses full pay no less often than standard.
		const s = newGame(rush);
		for (const spare of [0, 1, 2, 4]) {
			const std = missChanceOf(s, rush, { legs, minutes: 10, service: 'standard' }, spare, [], 4);
			const pri = missChanceOf(s, rush, { legs, minutes: 10, service: 'priority' }, spare, [], 4);
			expect(std).toBe(pri);
		}
	});
});

describe('the board’s pay', () => {
	it('is what payAt pays on time, with reputation, trust, the Telegraph, stamps and rush hour', () => {
		const rush = wednesday('08:00');
		const s0 = { ...newGame(rush), cash: 500 };
		s0.rep = { A: 10 };
		s0.clients = { transcript: { trust: 7, delivered: 9 } };
		s0.upgrades = { ...s0.upgrades, telegraph: 3 };
		const c: Contract = { ...job(4), client: 'transcript' };
		const x: Ctx = { ...ctx(rush), stamps: new Set(['a5']) };
		const quoted = quotedPay(s0, x, c);
		const opt = optionsForContract(s0, x, c).find((o) => o.service === 'standard')!;
		const s = settle(s0, { type: 'accept', contract: c, option: opt }, x);
		const sh = s.shipments[0];
		expect(sh.payMul).toBeCloseTo(1.15);
		expect(quoted).toBe(payAt(s, sh, sh.window, x.stamps).pay);
		// The old board figure (base pay, the plain on-time bonus and trust) showed about a quarter less.
		const old = Math.round(basePay(c) * 1.2 * (1 + trustBonus(7)));
		expect(quoted / old).toBeGreaterThan(1.2);
	});
});
