// Rush jobs: posted on the clock through the day, the same for everyone, and only takeable while open.
import { describe, expect, it } from 'vitest';
import { cityNet } from '../../../scripts/sim/city';
import { BOSTON } from './city/boston';
import { rushJob, rushJobs, rushPostedAt, serviceDay } from './contracts';
import { newGame, optionsForContract, RUSH, RUSH_GRACE_MS, settle, type Ctx } from './engine';
import { bostonClock } from './meta';
import { OfferBook } from './offers';
import { buildGraph } from './routing';

const net = cityNet();
const graph = buildGraph(net);
// A Tuesday at 11:00 in Boston.
const T0 = Date.parse('2026-12-15T16:00:00Z');
const day = serviceDay(T0);
const book = new OfferBook();
const strict = (now: number): Ctx => ({ city: BOSTON, net, graph, now, authority: book.authority(net, graph, now, newGame(T0), []) });

describe('rush jobs', () => {
	it('are posted from 6 am, every 45 minutes or so, in winter and summer alike', () => {
		for (const d of [day, '2026-07-14']) {
			const first = bostonClock(rushPostedAt(d, 0));
			expect(first.hour).toBe(6);
			expect(first.minute).toBeLessThan(10);
			const gap = (rushPostedAt(d, 5) - rushPostedAt(d, 4)) / 60_000;
			expect(gap).toBeGreaterThan(RUSH.everyMin - 10);
			expect(gap).toBeLessThan(RUSH.everyMin + 10);
		}
	});

	it('always have one or two open during the day, and none before 6', () => {
		for (let h = 7; h <= 22; h++) {
			const at = Date.parse(`${day}T12:17:00Z`) + (h - 7) * 3600_000;
			const open = rushJobs(net, graph, day, at);
			expect(open.length, `${h}:17`).toBeGreaterThanOrEqual(1);
			expect(open.length).toBeLessThanOrEqual(2);
		}
		expect(rushJobs(net, graph, day, Date.parse(`${day}T10:30:00Z`))).toEqual([]);
	});

	it('are short parcel jobs on a tight window, paying more, the same for every company', () => {
		const c = rushJob(net, graph, day, 6)!;
		expect(c.kind).toBe('parcels');
		expect(c.bonus).toBe(RUSH.pay);
		expect(c.windowMin).toBeLessThanOrEqual(Math.round(c.bestMin * 1.1 + 4));
		expect(c.km).toBeGreaterThanOrEqual(RUSH.km[0]);
		expect(rushJob(net, graph, day, 6)).toEqual(c);
	});

	it('can be taken while open, through the server too, and not once closed', () => {
		const c = rushJob(net, graph, day, 6)!;
		const s0 = newGame(c.open![0]);
		const o = optionsForContract(s0, strict(c.open![0]), c).find((x) => x.tariff <= s0.cash)!;
		const s = settle(s0, { type: 'accept', contract: c, option: o }, strict(c.open![0] + 10 * 60_000));
		expect(s.shipments).toHaveLength(1);
		expect(() => settle(s0, { type: 'accept', contract: c, option: o }, strict(c.open![1] + RUSH_GRACE_MS + 60_000))).toThrow(/closed/);
		expect(() => settle(s0, { type: 'accept', contract: c, option: o }, strict(c.open![0] - 60_000))).toThrow(/closed/);
	});
});
