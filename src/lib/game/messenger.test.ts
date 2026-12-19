import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import type { Network } from '../network.svelte';
import { NEW_YORK as NYC } from './city/nyc';
import { newGame, settle, type Ctx, type GameState } from './engine';
import { optionsForContract } from './engine/planning';
import { messengerJob, messengerJobs, START_WITHIN_MIN } from './engine/messenger';
import { dayOf } from './engine/clock';
import { buildGraph } from './routing';

const net = JSON.parse(readFileSync(new URL('../../../static/data/cities/nyc/network.json', import.meta.url), 'utf8')) as Network;
const graph = buildGraph(net);
const T0 = Date.parse('2026-12-17T15:00:00Z');
const day = dayOf(T0);
const ctx = (now = T0, authority = false): Ctx => ({
	city: NYC,
	net,
	graph,
	now,
	...(authority ? { authority: { contract: () => undefined, mail: () => undefined, alerts: [] } } : {})
});
const FROM = 'nyc:127'; // Times Sq-42 St
const TO = 'nyc:235'; // Atlantic Av-Barclays Ctr

function company(): GameState {
	const s = newGame(T0, 'nyc');
	s.cash = 500;
	return s;
}

function take(s: GameState, k = 0, authority = false) {
	const c = messengerJobs(net, graph, day, FROM, TO)[k];
	const option = optionsForContract(s, ctx(), c)[0];
	return { c, s: settle(s, { type: 'accept', contract: c, option }, ctx(T0, authority)) };
}

describe('messenger jobs', () => {
	it('are offered for any trip, the same for everyone that day, and rebuilt from their id', () => {
		const jobs = messengerJobs(net, graph, day, FROM, TO);
		expect(jobs).toHaveLength(2);
		expect(messengerJobs(net, graph, day, FROM, TO)).toEqual(jobs);
		expect(new Set(jobs.map((j) => j.kind)).size).toBe(2);
		for (const j of jobs) {
			expect(j.carry).toBe(true);
			expect(j.windowMin).toBeGreaterThan(j.bestMin);
			// Station ids with colons in them still come back from the id.
			expect(messengerJob(net, graph, j.id)).toEqual(j);
		}
		expect(messengerJobs(net, graph, day, FROM, FROM)).toEqual([]);
	});

	it('cost no tariff or depot place, and wait at the first station for the player', () => {
		const { s } = take(company());
		const sh = s.shipments[0];
		expect(s.cash).toBe(500);
		expect(sh.carry?.stage).toBe('pickup');
		expect(sh.tariff).toBe(0);
		// One at a time.
		const again = messengerJobs(net, graph, day, FROM, TO)[1];
		expect(() => settle(s, { type: 'accept', contract: again, option: optionsForContract(s, ctx(), again)[0] }, ctx())).toThrow(/already carrying/);
		// Trains don't move it.
		const ticked = settle(s, { type: 'tick', vehicles: [], alerts: [] }, ctx(T0 + 10 * 60_000));
		expect(ticked.shipments[0].carry?.stage).toBe('pickup');
		expect(ticked.shipments[0].status).toBe('active');
	});

	it('pass the server’s check, which rebuilds them from the id', () => {
		const { s } = take(company(), 0, true);
		expect(s.shipments[0].carry?.stage).toBe('pickup');
	});

	it('start at a check-in at the first station and pay at a check-in at the last', () => {
		let { s, c } = take(company());
		const id = s.shipments[0].id;
		expect(() => settle(s, { type: 'check-in', shipmentId: id, station: TO }, ctx(T0 + 60_000))).toThrow(/Pick it up/);
		const start = T0 + 5 * 60_000;
		s = settle(s, { type: 'check-in', shipmentId: id, station: FROM }, ctx(start));
		expect(s.shipments[0].carry?.stage).toBe('riding');
		expect(s.log[0].code).toBe('carry-started');
		// Too quick for any train.
		expect(() => settle(s, { type: 'check-in', shipmentId: id, station: TO }, ctx(start + 2 * 60_000))).toThrow(/quicker than any train/);
		const end = start + c.bestMin * 60_000;
		const done = settle(s, { type: 'check-in', shipmentId: id, station: TO }, ctx(end));
		const sh = done.shipments.find((x) => x.id === id)!;
		expect(sh.status).toBe('delivered');
		expect(sh.onTime).toBe(true);
		expect(sh.payout).toBeGreaterThan(0);
		// The pay, and anything the delivery earned besides (a first-delivery milestone, say).
		expect(done.cash).toBeGreaterThanOrEqual(500 + sh.payout!);
		expect(sh.payout).toBeGreaterThan(100);
		expect(done.ledger.at(-1)?.contractId).toBe(c.id);
	});

	it('are dropped without pay if never picked up', () => {
		const { s } = take(company());
		const later = settle(s, { type: 'tick', vehicles: [], alerts: [] }, ctx(T0 + (START_WITHIN_MIN + 1) * 60_000));
		expect(later.shipments[0].status).toBe('delivered');
		expect(later.shipments[0].payout).toBe(0);
		expect(later.log.some((e) => e.code === 'carry-dropped')).toBe(true);
		expect(later.cash).toBe(500);
	});

	it('can be given up, unpaid, freeing the player for another', () => {
		const { s } = take(company());
		const id = s.shipments[0].id;
		const after = settle(s, { type: 'give-up', shipmentId: id }, ctx(T0 + 60_000));
		expect(after.shipments[0].status).toBe('delivered');
		expect(after.shipments[0].payout).toBe(0);
		expect(after.cash).toBe(500);
		const next = messengerJobs(net, graph, day, FROM, TO)[1];
		expect(() => settle(after, { type: 'accept', contract: next, option: optionsForContract(after, ctx(), next)[0] }, ctx(T0 + 2 * 60_000))).not.toThrow();
	});

	it('follow the train the player says they are on, and refuse one off the route', () => {
		let { s } = take(company());
		const id = s.shipments[0].id;
		const route = s.shipments[0].lots[0].legs[0].routeId;
		expect(() => settle(s, { type: 'board', shipmentId: id, vehicleId: 'v1', label: '1', routeId: route }, ctx(T0 + 60_000))).toThrow(/Pick it up/);
		s = settle(s, { type: 'check-in', shipmentId: id, station: FROM }, ctx(T0 + 2 * 60_000));
		expect(() => settle(s, { type: 'board', shipmentId: id, vehicleId: 'v1', label: '1', routeId: 'nowhere' }, ctx(T0 + 3 * 60_000))).toThrow(/doesn’t go toward/);
		s = settle(s, { type: 'board', shipmentId: id, vehicleId: 'v1', label: '1234', routeId: route }, ctx(T0 + 3 * 60_000));
		const lot = s.shipments[0].lots[0];
		expect(lot.vehicleId).toBe('v1');
		expect(lot.vehicleLabel).toBe('1234');
		expect(s.shipments[0].status).toBe('active');
	});

	it('take another train at the station as the rider’s own way, and lay the rest from it', () => {
		let { s } = take(company());
		const id = s.shipments[0].id;
		s = settle(s, { type: 'check-in', shipmentId: id, station: FROM }, ctx(T0 + 2 * 60_000));
		const planned = s.shipments[0].lots[0].legs.map((l) => l.routeId);
		const other = ['nyc:1', 'nyc:2', 'nyc:3'].find((r) => !planned.includes(r))!;
		s = settle(s, { type: 'board', shipmentId: id, vehicleId: 'v9', label: '9', routeId: other, at: FROM }, ctx(T0 + 3 * 60_000));
		const lot = s.shipments[0].lots[0];
		expect(lot.legs[0].routeId).toBe(other);
		expect(lot.legs[0].from).toBe(FROM);
		expect(lot.legs[lot.legs.length - 1].to).toBe(TO);
		expect(lot.vehicleId).toBe('v9');
	});
});
