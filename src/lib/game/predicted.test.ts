// Predicted arrivals for cargo on the move (predicted.ts) and the card's projection with them: the next real train
// for cargo on the platform, the train's own arrival for cargo aboard, only with the telegraph.
import { describe, expect, it } from 'vitest';
import { BOSTON } from './city/boston';
import { newGame, projection, settle, type Contract, type Ctx, type GameState } from './engine';
import { fixtureNet } from './fixtures';
import { arrivalAt, predictedArrivals, type PredictingVehicle } from './predicted';
import { buildGraph, legTiming, options } from './routing';

const net = fixtureNet();
const graph = buildGraph(net);
const T0 = Date.parse('2026-12-15T17:00:00Z'); // a Tuesday, noon in Boston
const MIN = 60_000;
const ctx = (now: number): Ctx => ({ city: BOSTON, net, graph, now });
const job: Contract = { id: '2026-12-15#2', day: '2026-12-15', kind: 'parcels', goods: 'parcels', crates: 4, from: 'a2', to: 'a5', km: 3, bestMin: 12, windowMin: 30, rate: 1.6 };
const train = (id: string, stop: string, arrivals: [string, number][], extra: Partial<PredictingVehicle> = {}): PredictingVehicle => ({
	id,
	label: id,
	routeId: 'A',
	direction: 0,
	status: 'IN_TRANSIT_TO',
	stop,
	prevStop: null,
	headsign: 'A5',
	carriages: [],
	tripId: `trip-${id}`,
	arrivals,
	...extra
});

/** A 4-crate job from a2 to a5 on line A, waiting on the platform at a2 ten minutes after it was taken. */
function waiting(telegraph = 1): { s: GameState; t: number } {
	let s = newGame(T0, 'boston');
	s.cash = 1000;
	s.upgrades.telegraph = telegraph;
	const o = options(net, graph, 'a2', 'a5', { handlingMinutes: 5 }).find((x) => x.service === 'standard' && x.legs.length === 1)!;
	s = settle(s, { type: 'accept', contract: job, option: o }, ctx(T0));
	const t = T0 + 10 * MIN;
	s = settle(s, { type: 'tick', vehicles: [], alerts: [] }, ctx(t));
	expect(s.shipments[0].lots[0].state).toBe('waiting');
	return { s, t };
}

describe('the next train for cargo on the platform', () => {
	it('is the soonest train predicted there that can take it', () => {
		const { s, t } = waiting();
		const lot = s.shipments[0].lots[0].id;
		const vehicles = {
			near: train('near', 'a1', [['a1', t + 60_000], ['a2', t + 4 * MIN]]),
			later: train('later', 'a1', [['a1', t + 5 * MIN], ['a2', t + 8 * MIN]]),
			// The other way, and one predicted to run through: neither takes it.
			back: train('back', 'a3', [['a3', t + 30_000], ['a2', t + 2 * MIN]], { direction: 1, headsign: 'A1' }),
			express: train('express', 'a1', [['a1', t + 20_000], ['a3', t + 3 * MIN]], { skips: ['a2'] })
		};
		expect(predictedArrivals(s, vehicles, t)).toEqual({ [lot]: t + 4 * MIN });
	});

	it('is the one standing at the platform now', () => {
		const { s, t } = waiting();
		const lot = s.shipments[0].lots[0].id;
		const here = train('here', 'a2', [], { status: 'STOPPED_AT' });
		delete here.arrivals;
		expect(predictedArrivals(s, { here }, t)).toEqual({ [lot]: t });
	});

	it('sets the wait in the projection, with the telegraph only', () => {
		const { s, t } = waiting(1);
		const sh = s.shipments[0];
		const lot = sh.lots[0];
		const predicted = { [lot.id]: t + 9 * MIN };
		const p = projection(s, sh, t, {}, predicted);
		const ride = legTiming(lot.legs[0], t).ride;
		expect(p.live).toBe(true);
		expect(p.etaMin).toBe(Math.round(9 + ride));
		const none = projection(s, sh, t, {});
		expect(none.live).toBe(false);
		expect(none.etaMin).not.toBe(p.etaMin);
		const { s: s0, t: t0 } = waiting(0);
		const without = projection(s0, s0.shipments[0], t0, {}, { [s0.shipments[0].lots[0].id]: t0 + 9 * MIN });
		expect(without.live).toBe(false);
		expect(without.etaMin).toBe(none.etaMin);
	});

	it('is not one that comes before the cargo is ready to load', () => {
		const { s, t } = waiting();
		const lot = s.shipments[0].lots[0];
		lot.state = 'handling';
		lot.readyAt = t + 5 * MIN;
		const vehicles = { soon: train('soon', 'a1', [['a2', t + 2 * MIN]]), after: train('after', 'a1', [['a2', t + 7 * MIN]], { stop: 'a1' }) };
		expect(predictedArrivals(s, vehicles, t)).toEqual({ [lot.id]: t + 7 * MIN });
	});
});

describe('the train’s arrival for cargo aboard', () => {
	function aboard(): { s: GameState; t: number } {
		const { s: s0, t } = waiting();
		const s = settle(s0, { type: 'tick', vehicles: [train('T1', 'a2', [], { status: 'STOPPED_AT' })], alerts: [] }, ctx(t + 30_000));
		expect(s.shipments[0].lots[0]).toMatchObject({ state: 'riding', vehicleId: 'T1' });
		return { s, t: t + 30_000 };
	}

	it('is its predicted arrival at the end of the leg', () => {
		const { s, t } = aboard();
		const lot = s.shipments[0].lots[0].id;
		expect(predictedArrivals(s, { T1: train('T1', 'a3', [['a3', t + MIN], ['a4', t + 3 * MIN], ['a5', t + 5 * MIN]]) }, t)).toEqual({ [lot]: t + 5 * MIN });
	});

	it('runs on by the timetable from the last station predicted, when the end of the leg is further', () => {
		const leg = ['a2', 'a3', 'a4', 'a5'];
		// Ride of 9 minutes over 3 hops: 3 a hop, so a5 is 3 minutes after a4.
		expect(arrivalAt([['a3', 1000], ['a4', 2000]], leg, 'a5', 9)).toBe(2000 + 3 * MIN);
		expect(arrivalAt([['b1', 1000]], leg, 'a5', 9)).toBeNull();
	});

	it('is none once the train has turned back, but stands when the train is only renumbered', () => {
		const { s, t } = aboard();
		const lot = s.shipments[0].lots[0].id;
		expect(predictedArrivals(s, { T1: train('T1', 'a3', [['a5', t + 5 * MIN]], { tripId: 'another', direction: 1 }) }, t)).toEqual({});
		expect(predictedArrivals(s, { T1: train('T1', 'a3', [['a5', t + 5 * MIN]], { tripId: 'another' }) }, t)).toEqual({ [lot]: t + 5 * MIN });
	});
});
