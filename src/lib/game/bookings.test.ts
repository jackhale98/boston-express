import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import type { Network } from '../network.svelte';
import { NEW_YORK as NYC } from './city/nyc';
import { chartersTo } from './meta';
import { bookingJobs, bookingOffers, bookingUsed } from './contracts';
import { newGame, settle, type Ctx, type GameState, type Shipment } from './engine';
import { loadDelivered, loadFromState, settleBookings } from './engine/bookings';
import { buildGraph } from './routing';

const net = JSON.parse(readFileSync(new URL('../../../static/data/cities/nyc/network.json', import.meta.url), 'utf8')) as Network;
const graph = buildGraph(net);
const T0 = Date.parse('2026-12-17T15:00:00Z');
const ctx = (now = T0): Ctx => ({ city: NYC, net, graph, now });
const offers = bookingOffers(net, graph, '2026-12-14');

function company(): GameState {
	const s = newGame(T0, 'nyc');
	s.charters = chartersTo(NYC, NYC.ladder.length - 1);
	s.cash = 10_000;
	return s;
}

describe('long contracts', () => {
	it('are offered weekly, the same for everyone, with loads, days and a bonus', () => {
		expect(offers.length).toBe(2);
		expect(bookingOffers(net, graph, '2026-12-14')).toEqual(offers);
		expect(bookingOffers(net, graph, '2026-12-21')).not.toEqual(offers);
		for (const o of offers) {
			expect(o.id).toMatch(/^nyc:2026-12-14#book[12]\.[0-9a-z]+$/);
			expect(o.loads).toBeGreaterThanOrEqual(5);
			expect(o.loads).toBeLessThanOrEqual(8);
			expect(o.bonus).toBeGreaterThan(0);
			expect(net.stations[o.from] && net.stations[o.to]).toBeTruthy();
		}
	});

	it('are signed, post their loads one at a time, and pay the bonus when the last is in', () => {
		const o = offers[0];
		let s = settle(company(), { type: 'sign-booking', offer: o }, ctx());
		expect(s.bookings).toHaveLength(1);
		// A company with Dispatcher rules may hold two; one without, only one.
		expect(settle(s, { type: 'sign-booking', offer: offers[1] }, ctx()).bookings).toHaveLength(2);
		const small = company();
		small.charters = chartersTo(NYC, NYC.ladder.findIndex((t) => t.id === 'rules') - 1);
		const one = settle(small, { type: 'sign-booking', offer: offers[0] }, ctx());
		expect(() => settle(one, { type: 'sign-booking', offer: offers[1] }, ctx())).toThrow(/Finish your long contract/);
		const jobs = bookingJobs(s, 'nyc', '2026-12-17');
		expect(jobs.map((c) => c.id)).toEqual([`${o.id}#${s.bookings![0].signed}#load1`]);
		// While a load rides, the next isn't posted.
		s.bookings![0].taken = 1;
		expect(bookingJobs(s, 'nyc', '2026-12-17')).toEqual([]);
		s.bookings![0].taken = 0;
		// Take and deliver every load (delivery is counted the way movement.ts does on arrival).
		const b = s.bookings![0];
		b.taken = o.loads;
		for (let i = 0; i < o.loads; i++) loadDelivered(s, { contract: { booking: o.id } } as Shipment, i > 0);
		const cash = s.cash;
		settleBookings(s, ctx());
		expect(s.bookings).toHaveLength(0);
		expect(s.cash - cash).toBe(o.bonus);
		expect(s.log[0].code).toBe('booking-done');
	});

	it("can't be signed again once run, since the loads' job numbers are spent", () => {
		const o = offers[0];
		const s = settle(company(), { type: 'sign-booking', offer: o }, ctx());
		s.taken.push(`${o.id}#${s.bookings![0].signed}#load1`);
		s.bookings = []; // finished (or lapsed) and settled
		expect(bookingUsed(s, o.id)).toBe(true);
		expect(bookingUsed(s, offers[1].id)).toBe(false);
		expect(() => settle(s, { type: 'sign-booking', offer: o }, ctx())).toThrow(/already run that long contract/);
	});

	it('lapse after their last day once nothing is riding, with no bonus and a little less trust', () => {
		const o = offers[0];
		const s = settle(company(), { type: 'sign-booking', offer: o }, ctx());
		const b = s.bookings![0];
		b.taken = 2;
		b.done = 2;
		const later = ctx(T0 + (o.days + 1) * 86_400_000);
		const cash = s.cash;
		settleBookings(s, later);
		expect(s.bookings).toHaveLength(0);
		expect(s.cash).toBe(cash);
		expect(s.log[0].code).toBe('booking-lapsed');
	});

	it('only let a company take the next load of a contract it holds', () => {
		const o = offers[0];
		const s = settle(company(), { type: 'sign-booking', offer: o }, ctx());
		expect(bookingJobs(s, 'nyc', '2026-12-17')[0].id).toBe(`${o.id}#${s.bookings![0].signed}#load1`);
		expect(bookingJobs(company(), 'nyc', '2026-12-17')).toEqual([]);
	});

	it("posts the loads of a contract whose name an older run used: each signing's loads are its own", () => {
		const o = offers[0];
		const s = settle(company(), { type: 'sign-booking', offer: o }, ctx());
		// An earlier run of a contract by the same name, from before loads were numbered by signing.
		s.taken.push(...Array.from({ length: 10 }, (_, i) => `${o.id}#load${i + 1}`));
		const jobs = bookingJobs(s, 'nyc', '2026-12-17').filter((c) => !s.taken.includes(c.id));
		expect(jobs).toHaveLength(1);
		// And the server's copy finds the load it lists.
		expect(loadFromState(s, jobs[0].id, '2026-12-17')?.id).toBe(jobs[0].id);
	});

	it('names each long contract by what it is, so a week made again on a new map gives a different one a different name', () => {
		expect(new Set(offers.map((o) => o.id)).size).toBe(offers.length);
		for (const o of offers) expect(o.id).toMatch(/#book\d+\.[0-9a-z]+$/);
	});
});
