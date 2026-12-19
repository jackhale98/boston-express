// The job card, its gauge and the engine tell the same story: what a way is promised to take and pay is
// what the engine then does with it (audit 07, section 3).
import { describe, expect, it } from 'vitest';
import { BOSTON } from './city/boston';
import { type Contract, type Ctx, type VehicleView, newGame, routeOptionsFor, settle, trainSpace } from './engine';
import { fixtureNet } from './fixtures';
import { conditions, combine } from './meta';
import { buildGraph } from './routing';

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
