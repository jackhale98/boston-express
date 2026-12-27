// A new company's trial job on the real networks and timetables: whenever it is taken, day or night, the first
// delivery can be on time, and pays enough for the first porters.
import { readFileSync } from 'node:fs';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { Network } from '../network.svelte';
import { clearSchedules } from '../schedule';
import { BOSTON } from './city/boston';
import { NEW_YORK } from './city/nyc';
import { serviceDay, starterContract } from './contracts';
import { atCity, disruptionAllowance, forCompany, missChanceOf, newGame, optionsForContract, quotedPay, settle, shopFor, windowFor, type Contract, type Ctx } from './engine';
import type { CityPack } from './meta';
import { buildGraph, serviceNow } from './routing';

const read = (city: string, f: string) => JSON.parse(readFileSync(new URL(`../../../static/data/cities/${city}/${f}`, import.meta.url), 'utf8'));

for (const [id, pack] of [['boston', BOSTON], ['nyc', NEW_YORK]] as [string, CityPack][]) {
	describe(`the trial job in ${pack.name}`, () => {
		let net: Network;
		let graph: ReturnType<typeof buildGraph>;
		beforeAll(() => {
			net = { ...read(id, 'network.json'), schedule: read(id, 'schedule.json') } as Network;
			graph = buildGraph(net);
		});
		afterAll(() => clearSchedules());
		/** The job as a company founded at that moment would find it. */
		const at = (when: string) => {
			const now = Date.parse(when);
			const s = newGame(now, id);
			const ctx = { city: pack, net, graph, now, stamps: new Set<string>() } as Ctx;
			const c = starterContract(net, graph, serviceDay(now, pack.timezone))!;
			return { s, ctx, c, extra: disruptionAllowance(s, ctx, c, []) };
		};
		const DAYS = ['2026-12-28', '2026-12-29', '2026-12-30', '2027-01-02', '2027-01-03'];

		it('can be on time at any hour', { timeout: 60_000 }, () => {
			for (const day of DAYS)
				for (const hour of ['00:20', '01:30', '03:00', '04:45', '08:10', '12:00', '18:00', '22:30']) {
					const { s, ctx, c, extra } = at(`${day}T${hour}:00-05:00`);
					const o = optionsForContract(s, ctx, c, [])[0];
					const window = windowFor(s, forCompany(s, ctx, c), o, [], id) + (extra?.minutes ?? 0);
					expect(window - o.minutes, `${day} ${hour}: ${Math.round(o.minutes)} min on the way, ${window} allowed`).toBeGreaterThan(0);
					// The gauge says so too: the job's own card, with the night in its deadline.
					expect(missChanceOf(atCity(s, pack), ctx.now, o, window - o.minutes, [], c.crates, pack.timezone), `${day} ${hour}`).toBeLessThan(0.5);
					// On time, it pays for the first porters.
					const left = s.cash - o.tariff + quotedPay(s, ctx, c, { alerts: [] });
					expect(left, `${day} ${hour}`).toBeGreaterThanOrEqual(shopFor(s, pack, 'porters').cost);
				}
		});

		it('is the only kind of night the gauge forgives: minutes that leave it out are still all but sure to be late', () => {
			const { s, ctx, c } = at('2026-12-28T12:00:00-05:00');
			const o = optionsForContract(s, ctx, c, [])[0];
			const gauge = (hours: number) =>
				missChanceOf(atCity(s, pack), ctx.now, { ...o, lastCall: { status: 'miss', minutesLeft: 0, resumes: ctx.now + hours * 3_600_000 } }, 60, [], c.crates, pack.timezone);
			expect(gauge(5)).toBeGreaterThanOrEqual(0.95);
			expect(gauge(0)).toBeLessThan(0.5);
		});

		it('goes where trains stop, every day for two months', () => {
			for (let i = 0; i < 60; i++) {
				const day = new Date(Date.parse('2026-12-20T17:00:00Z') + i * 86_400_000).toISOString().slice(0, 10);
				const { s, ctx, c } = at(`${day}T12:00:00-05:00`);
				const leg = optionsForContract(s, ctx, c, [])[0].legs[0];
				expect(serviceNow(leg, ctx.now), `${day}: ${net.stations[c.from].name} to ${net.stations[c.to].name}`).not.toBe(null);
			}
		});

		it('gets the night, and only the night, as extra time', () => {
			for (const day of DAYS) expect(at(`${day}T12:00:00-05:00`).extra).toBe(null);
			const { s, ctx, c, extra } = at('2026-12-29T03:00:00-05:00');
			if (pack.allNight) return expect(extra).toBe(null);
			expect(extra!.night).toBeGreaterThan(60);
			expect(extra!.minutes).toBe(extra!.night);
			// Nobody else's: a company that has delivered, or any other job on the board.
			const old = { ...s, ledger: [{ contractId: 'x', day: '2026-12-28', kind: 'parcels', payout: 30, tariff: 5, minutes: 9, onTime: true, routes: [] }] } as typeof s;
			expect(disruptionAllowance(old, ctx, c, [])).toBe(null);
			expect(disruptionAllowance(s, ctx, { ...c, id: '2026-12-29#4' } as Contract, [])).toBe(null);
			// Taking it writes the same time down.
			const o = optionsForContract(s, ctx, c, [])[0];
			const next = settle(s, { type: 'accept', contract: c, option: o, alerts: [] }, ctx);
			expect(next.shipments[0].allowance).toBe(extra!.minutes);
			expect(next.log[0].text).toMatch(/extra minutes allowed for the night\.$/);
		});
	});
}
