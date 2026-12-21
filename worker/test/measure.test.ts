// A measurement, not a check: a day of play through the real Dispatcher tick on Boston's network and the
// simulator's trains, counting the D1 rows written for companies (saves and players). Run it with
//   MEASURE=1 npx vitest run test/measure.test.ts
// Three companies take daily-board jobs in two sessions (8:00-8:40 and 18:00-18:45, as scripts/sim does), a
// device pulling every 15 s while the app is open. The figure reported is rows written per hour that a company
// has cargo moving ("active"), the figure audit/03-backend.md section 6 costs.
import { readFileSync } from 'node:fs';
import { afterAll, describe, expect, it, vi } from 'vitest';
import { makeDispatcher } from './support/harness';
import { scheduleDay, useNetwork, vehiclesAt } from '../../scripts/sim/trains';
import { buildGraph } from '../../src/lib/game/routing';
import { dailyBoard, starterContract } from '../../src/lib/game/contracts';
import { newGame, optionsForContract, perks, slots, type Contract, type GameState } from '../../src/lib/game/engine';
import { BOSTON } from '../../src/lib/game/city/boston';
import { kindTier, tierIn } from '../../src/lib/game/meta';

const root = new URL('../../', import.meta.url).pathname;
const START = Date.parse('2026-12-14T10:00:00Z'); // Monday 05:00 Boston
const TICK = 15_000;

function rng(seed: number) {
	let a = seed;
	return () => {
		a = (a + 0x6d2b79f5) | 0;
		let t = Math.imul(a ^ (a >>> 15), 1 | a);
		t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
		return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
	};
}

describe.skipIf(!process.env.MEASURE)('D1 writes per active company', () => {
	afterAll(() => vi.useRealTimers());
	it('a day of play', async () => {
		vi.spyOn(console, 'warn').mockImplementation(() => {});
		vi.useFakeTimers({ toFake: ['Date'] });
		vi.setSystemTime(START);
		const net = { ...JSON.parse(readFileSync(`${root}static/data/cities/boston/network.json`, 'utf8')), schedule: JSON.parse(readFileSync(`${root}static/data/cities/boston/schedule.json`, 'utf8')) };
		useNetwork(net);
		const graph = buildGraph(net);
		const { d, priv, db } = makeDispatcher();
		priv.net = net;
		priv.graph = graph;
		// Count every row-writing statement, by table, and whether it came from the tick or a request.
		const counts = { tick: { saves: 0, players: 0 }, request: { saves: 0, players: 0 } };
		let inTick = false;
		const prepare = db.prepare.bind(db);
		(db as any).prepare = (sql: string) => {
			const wrap = (st: any): any => ({
				...st,
				bind: (...a: unknown[]) => wrap(st.bind(...a)),
				run: async () => {
					const m = /^\s*(?:INSERT|UPDATE)\s+(?:OR \w+\s+)?(?:INTO\s+)?(saves|players)\b/i.exec(sql);
					if (m) counts[inTick ? 'tick' : 'request'][m[1] as 'saves' | 'players']++;
					return st.run();
				}
			});
			return wrap(prepare(sql));
		};
		const runs = scheduleDay(START, rng(7));
		priv.refresh = async (now: number) => {
			priv.vehicles = Object.fromEntries(vehiclesAt(runs, now, new Set()).map((v) => [v.id, v]));
			priv.at = now;
		};
		priv.nyc.refresh = async () => {};
		priv.recordNycTrips = async () => {};
		priv.sweep = async () => {};
		priv.foldStats = async () => {};

		const players: { auth: string; device: string; seq: number }[] = [];
		for (let i = 0; i < 3; i++) {
			const p = await d.createPlayer();
			const auth = `Bearer ${p.id}.${p.secret}`;
			await d.putSave(auth, { state: newGame(START, 'boston'), baseRev: null });
			players.push({ auth, device: `device-${i}-abcdef`, seq: 0 });
		}
		const day = '2026-12-14';
		const board = [starterContract(net, graph, day), ...dailyBoard(net, graph, day)].filter((c): c is Contract => !!c);
		const sessions = [
			[START + 3 * 3600_000, START + 3.67 * 3600_000],
			[START + 13 * 3600_000, START + 13.75 * 3600_000]
		];
		let activeTicks = 0;
		for (let now = START; now < START + 20 * 3600_000; now += TICK) {
			vi.setSystemTime(now);
			const open = sessions.some(([a, b]) => now >= a && now < b);
			for (const [i, p] of players.entries()) {
				if (!open) continue;
				const got = await d.getSave(p.auth);
				// Every five minutes the player takes what work there is room for.
				if ((now - START) % (5 * 60_000) !== i * TICK) continue;
				let s = got.state as GameState;
				const ctx = { city: BOSTON, net, graph, now, stamps: new Set<string>() };
				const moving = () => s.shipments.filter((x) => x.status === 'active' && x.contract.kind !== 'mail').length;
				for (const c of board) {
					if (moving() >= slots(s.upgrades.depot) + perks(s).depot) break;
					if (s.taken.includes(c.id) || kindTier(BOSTON, c.kind) > tierIn(s, BOSTON)) continue;
					const o = optionsForContract(s, ctx as any, c, [])[0];
					if (!o || o.tariff > s.cash) continue;
					const r = await d.events(p.auth, { device: p.device, events: [{ type: 'accept', contract: c, option: o, alerts: [] }], seqs: [++p.seq] });
					s = r.state as GameState;
				}
			}
			inTick = true;
			await d.alarm();
			inTick = false;
			for (const doc of priv.players.values()) if (doc.state.shipments.some((x: { status: string }) => x.status === 'active')) activeTicks++;
		}
		const activeHours = (activeTicks * TICK) / 3600_000;
		const tickRows = counts.tick.saves + counts.tick.players;
		const allRows = tickRows + counts.request.saves + counts.request.players;
		const delivered = [...priv.players.values()].reduce((n, doc) => n + doc.state.ledger.length, 0);
		if (process.env.MEASURE === 'log') {
			const codes: Record<string, number> = {};
			for (const doc of priv.players.values()) for (const e of doc.state.log) codes[e.code] = (codes[e.code] ?? 0) + 1;
			console.log(codes);
		}
		console.log(
			JSON.stringify({ counts, activeHours: +activeHours.toFixed(2), delivered, tickRowsPerActiveHour: +(tickRows / activeHours).toFixed(1), rowsPerActiveHour: +(allRows / activeHours).toFixed(1) }, null, 1)
		);
		expect(activeHours).toBeGreaterThan(0);
	}, 600_000);
});
