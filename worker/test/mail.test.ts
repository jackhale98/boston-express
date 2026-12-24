// Mail routes run themselves: with nobody by, nothing else moving, and the company out of memory, through a
// restart too. A run's comings and goings aren't sent to the phone.
import { readFileSync } from 'node:fs';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { scheduleDay, useNetwork, vehiclesAt } from '../../scripts/sim/trains';
import { BOSTON } from '../../src/lib/game/city/boston';
import { mailOffers } from '../../src/lib/game/contracts';
import { newGame, settle, type GameState, type LogEntry } from '../../src/lib/game/engine';
import { chartersTo, weekOf } from '../../src/lib/game/meta';
import { buildGraph, type Graph } from '../../src/lib/game/routing';
import type { Network } from '../../src/lib/network.svelte';
import { fakeD1, makeDispatcher } from './support/harness';

const T0 = Date.parse('2026-12-14T15:00:00Z'); // Monday, 10 am
const MIN = 60_000;
const HOURS = 9;
const read = (f: string) => JSON.parse(readFileSync(new URL(`../../static/data/cities/boston/${f}.json`, import.meta.url).pathname, 'utf8'));

let net: Network;
let graph: Graph;
let runs: ReturnType<typeof scheduleDay>;
beforeAll(() => {
	net = { ...read('network'), city: 'boston', schedule: read('schedule') };
	useNetwork(net);
	graph = buildGraph(net);
	let seed = 1;
	runs = scheduleDay(T0, () => (seed = (seed * 16807) % 2147483647) / 2147483647);
});
afterEach(() => {
	vi.useRealTimers();
	vi.restoreAllMocks();
});

const company = (): GameState => ({
	...newGame(T0),
	cash: 2000,
	charters: chartersTo(BOSTON, BOSTON.ladder.length - 1),
	mail: mailOffers(net, graph, weekOf('2026-12-14'))
		.slice(0, 2)
		.map((o) => ({ ...o, nextAt: T0, runs: 0 }))
});
const trainsAt = (now: number) => Object.fromEntries(vehiclesAt(runs, now, new Set()).map((v) => [v.id, v]));

/** A Dispatcher on the timetable's trains, with the rest of its tick left out. */
function dispatcher(db?: ReturnType<typeof fakeD1>) {
	const made = makeDispatcher(db ? { DB: db } : {});
	Object.assign(made.priv, { net, graph });
	made.priv.refresh = async (now: number) => Object.assign(made.priv, { vehicles: trainsAt(now), at: now });
	for (const f of ['recordNycTrips', 'sweep', 'foldStats']) made.priv[f] = async () => {};
	made.priv.nyc.refresh = async () => {};
	const tick = async (now: number) => {
		vi.setSystemTime(now);
		made.priv.nextTick = 0;
		await made.d.alarm();
		expect(made.priv.lastError).toBe('');
	};
	return { ...made, tick };
}

describe('mail with nobody by', () => {
	it('runs and pays as it does watched, leaves memory between runs, and carries on after a restart', async () => {
		vi.useFakeTimers({ toFake: ['Date'] });
		vi.setSystemTime(T0);
		let on = dispatcher();
		const { db } = on;
		const { id, secret } = await on.d.createPlayer();
		await on.d.putSave(`Bearer ${id}.${secret}`, { state: company(), baseRev: null });
		let watched = company();
		let away = 0;
		for (let now = T0; now <= T0 + HOURS * 60 * MIN; now += MIN) {
			// Half way, a deploy: a new Dispatcher that knows only what D1 holds.
			if (now === T0 + (HOURS / 2) * 60 * MIN) on = dispatcher(db as ReturnType<typeof fakeD1>);
			await on.tick(now);
			if (!on.priv.players.has(id)) away++;
			watched = settle(watched, { type: 'tick', vehicles: Object.values(trainsAt(now)), alerts: [] }, { city: BOSTON, net, graph, now, stamps: new Set() });
		}
		expect(on.priv.writes.failed).toBe(0);
		const { state } = (await on.d.getSave(`Bearer ${id}.${secret}`)) as { state: GameState };
		expect(watched.mail.map((m) => m.runs).every((n) => n >= 2)).toBe(true);
		expect(state.mail.map((m) => m.runs)).toEqual(watched.mail.map((m) => m.runs));
		expect(state.ledger.length).toBeGreaterThanOrEqual(3);
		expect(state.cash).toBeGreaterThan(2000);
		// It was out of memory for a good part of the time between runs.
		expect(away).toBeGreaterThan(60);
	});

	it('sends no news of a run, but does of a job, and of mail that is held', async () => {
		vi.useFakeTimers({ toFake: ['Date'] });
		vi.setSystemTime(T0);
		const { d, priv } = dispatcher();
		const { id, secret } = await d.createPlayer();
		await d.putSave(`Bearer ${id}.${secret}`, { state: company(), baseRev: null });
		const doc = priv.players.get(id);
		doc.touchedAt = 0;
		doc.state = { ...doc.state, shipments: [{ id: 'S1', contract: { kind: 'mail' } }, { id: 'S2', contract: { kind: 'parcels' } }] };
		const sent: string[] = [];
		priv.pushTo = async (_: string, news: { body: string }[]) => void sent.push(...news.map((n) => n.body));
		const news = (code: string, shipment: string) => ({ id: 1, t: T0, code, kind: 'good', text: `${code} ${shipment}`, shipment }) as LogEntry;
		await priv.notify(id, [news('delivered', 'S1'), news('delivered-late', 'S1'), news('running-late', 'S1'), news('held', 'S1'), news('delivered', 'S2')]);
		expect(sent).toEqual(['held S1', 'delivered S2']);
	});
});
