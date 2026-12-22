// The typed log, save migration, and the server's check on what the app sends.
import { BOSTON } from './city/boston';
import { describe, expect, it } from 'vitest';
import { cityNet } from '../../../scripts/sim/city';
import { dailyBoard, mailOffers, serviceDay } from './contracts';
import {
	checkUpload,
	ENGINE_VERSION,
	GameError,
	logHead,
	logSince,
	migrate,
	newGame,
	notifies,
	optionKey,
	optionsForContract,
	settle,
	type Contract,
	type Ctx,
	type GameState
} from './engine';
import { chartersTo, kindTier, tierIn, weekOf } from './meta';
import { replanOption } from './engine/planning';
import { OfferBook } from './offers';
import { buildGraph, relayLegs } from './routing';

const net = cityNet();
const graph = buildGraph(net);
// A Tuesday at 11:00 in Boston.
const T0 = Date.parse('2026-12-15T16:00:00Z');
const day = serviceDay(T0);
const plain: Ctx = { city: BOSTON, net, graph, now: T0 };
const book = new OfferBook();
const strict = (s: GameState, now = T0): Ctx => ({ ...plain, now, authority: book.authority(net, graph, now, s, []) });

/** A job a new company can take, with a planned route it can afford. */
function firstJob(s: GameState) {
	for (const c of dailyBoard(net, graph, day)) {
		if (kindTier(BOSTON, c.kind) > tierIn(s, BOSTON) || c.hours || c.needs || c.branch) continue;
		const o = optionsForContract(s, plain, c).find((x) => x.tariff <= s.cash && x.legs.every((l) => l.mode === 'subway' || l.mode === 'light'));
		if (o) return { c, o };
	}
	throw new Error('no job on the board');
}

describe('the company log', () => {
	it('numbers each entry and gives it a code', () => {
		let s = newGame(T0);
		expect(s.log[0]).toMatchObject({ id: 1, code: 'opened' });
		const head = logHead(s);
		const { c, o } = firstJob(s);
		s = settle(s, { type: 'accept', contract: c, option: o }, plain);
		const fresh = logSince(s, head);
		expect(fresh.map((e) => e.code)).toEqual(['took']);
		expect(fresh[0].id).toBe(2);
		expect(s.logSeq).toBe(2);
	});

	it('notifies for news from away, never for the player’s own actions', () => {
		const e = (code: any) => ({ id: 1, t: 0, code, kind: 'info' as const, text: '' });
		for (const code of ['delivered', 'delivered-late', 'held', 'running-late', 'last-call', 'night', 'branch-lost', 'new-charter', 'medal']) expect(notifies(e(code))).toBe(true);
		for (const code of ['took', 'upgraded', 'branch-opened', 'mail-signed', 'loaded', 'legacy', 'edition']) expect(notifies(e(code))).toBe(false);
	});
});

describe('saves move up one version at a time', () => {
	it('gives a version 5 log ids and codes, newest highest', () => {
		const old: any = { ...newGame(T0), v: 5 };
		delete old.logSeq;
		old.log = [
			{ t: 3, kind: 'good', text: 'c' },
			{ t: 2, kind: 'info', text: 'b' },
			{ t: 1, kind: 'info', text: 'a' }
		];
		const s = migrate(old, T0);
		expect(s.v).toBe(ENGINE_VERSION);
		expect(s.log.map((e) => [e.id, e.code])).toEqual([
			[4, 'edition'],
			[3, 'legacy'],
			[2, 'legacy'],
			[1, 'legacy']
		]);
		expect(s.log[1].kind).toBe('good');
		expect(s.logSeq).toBe(4);
		expect(old.log[0].id).toBeUndefined(); // the original is untouched
	});

	it('runs every step from the first editions', () => {
		const s = migrate({ v: 1, cash: 321, ledger: [], log: [{ t: 1, kind: 'info', text: 'old' }] }, T0);
		expect(s.v).toBe(ENGINE_VERSION);
		expect(s.cash).toBe(321);
		expect(s.branches).toEqual([]);
		expect(s.log.every((e, i, all) => i === 0 || e.id < all[i - 1].id)).toBe(true);
	});

	it('leaves a save from a newer engine alone', () => {
		const future = { ...newGame(T0), v: ENGINE_VERSION + 1 };
		expect(migrate(future, T0)).toBe(future);
	});
});

describe('the server checks what the app sends', () => {
	it('takes a real job with its planned route', () => {
		const s0 = newGame(T0);
		const { c, o } = firstJob(s0);
		const s = settle(s0, { type: 'accept', contract: c, option: o }, strict(s0));
		expect(s.shipments).toHaveLength(1);
		expect(s.cash).toBe(s0.cash - o.tariff);
	});

	it('pays by its own copy of the job, whatever the app says', () => {
		const s0 = newGame(T0);
		const { c, o } = firstJob(s0);
		const doctored: Contract = { ...c, crates: c.crates * 50, windowMin: c.windowMin * 10, bestMin: 1 };
		const s = settle(s0, { type: 'accept', contract: doctored, option: { ...o, tariff: 0 } }, strict(s0));
		expect(s.shipments[0].contract).toEqual(c);
		expect(s.cash).toBe(s0.cash - o.tariff);
	});

	it('refuses a job that was never offered', () => {
		const s0 = newGame(T0);
		const { c, o } = firstJob(s0);
		expect(() => settle(s0, { type: 'accept', contract: { ...c, id: 'made-up' }, option: o }, strict(s0))).toThrow(/no longer on the board/);
	});

	it('refuses a route that wasn’t planned', () => {
		const s0 = newGame(T0);
		const { c, o } = firstJob(s0);
		const legs = o.legs.map((l) => ({ ...l, to: l.to === c.to ? 'place-nowhere' : l.to }));
		expect(() => settle(s0, { type: 'accept', contract: c, option: { ...o, legs } }, strict(s0))).toThrow(GameError);
		expect(optionKey({ ...o, legs })).not.toBe(optionKey(o));
	});

	it('takes a real way that has just dropped off the shortlist', () => {
		// The app plans a moment before the server checks: a train due or gone in between can reshuffle the
		// shortlist. A way the server's own search still finds is taken, at the server's own price.
		const s0: GameState = { ...newGame(T0), charters: chartersTo(BOSTON, 9), cash: 500 };
		for (const c of dailyBoard(net, graph, day)) {
			if (kindTier(BOSTON, c.kind) > tierIn(s0, BOSTON) || c.hours || c.needs || c.branch) continue;
			const short = new Set(optionsForContract(s0, plain, c).map(optionKey));
			const off = optionsForContract(s0, plain, c, [], true).find((o) => !short.has(optionKey(o)) && o.tariff <= s0.cash);
			if (!off) continue;
			const s = settle(s0, { type: 'accept', contract: c, option: { ...off, tariff: 0 } }, strict(s0));
			expect(s.shipments).toHaveLength(1);
			expect(s.cash).toBe(s0.cash - off.tariff);
			return;
		}
		throw new Error('no job with a way off the shortlist');
	});

	it('takes a real way its own search didn’t list, at its own price, and nothing that can’t run', () => {
		// The app and the server can each find a different one of two equal ways (or plan on network copies
		// fetched at different times): a way the company can really run is laid on the server's map again.
		const s0: GameState = { ...newGame(T0), charters: chartersTo(BOSTON, 9), cash: 500 };
		const { c, o } = firstJob(s0);
		const listed = new Set(optionsForContract(s0, plain, c, [], true).map(optionKey));
		// The same way with its last leg ending one stop short, then the rest of the way on the same line,
		// isn't a key the server lists: it is still the same real trip.
		const last = o.legs[o.legs.length - 1];
		expect(last.stops.length).toBeGreaterThanOrEqual(3);
		{
			const mid = last.stops[last.stops.length - 2];
			const split = { ...o, tariff: 0, legs: [...o.legs.slice(0, -1), { ...last, to: mid }, { ...last, from: mid }] };
			expect(listed.has(optionKey(split))).toBe(false);
			const s = settle(s0, { type: 'accept', contract: c, option: split }, strict(s0));
			expect(s.shipments).toHaveLength(1);
			expect(s.cash).toBeLessThan(s0.cash);
		}
		// A line that doesn't run between those stations is refused.
		const bogus = { ...o, legs: o.legs.map((l, i) => (i === 0 ? { ...l, routeId: 'Imaginary' } : l)) };
		expect(() => settle(s0, { type: 'accept', contract: c, option: bogus }, strict(s0))).toThrow(/can’t be run right now/);
	});

	it('takes every way it offers for a two-stop job, the same line on from the first drop included', () => {
		// The drop ends a ride even where the next one is on the same line: joined into one, the stop was lost and
		// the job refused.
		const s0: GameState = { ...newGame(T0), charters: chartersTo(BOSTON, 9), cash: 5000 };
		let onward = 0;
		for (let d = 15; d < 22; d++)
			for (const c of dailyBoard(net, graph, `2026-12-${d}`))
				for (const o of c.via ? optionsForContract(s0, plain, c) : []) {
					const again = replanOption(s0, plain, c, o);
					expect(again && optionKey(again), `${c.from} by ${c.via} to ${c.to}`).toBe(optionKey(o));
					expect(again!.tariff).toBe(o.tariff);
					if (o.legs.some((l, i) => i > 0 && l.from === c.via && l.routeId === o.legs[i - 1].routeId)) onward++;
				}
		expect(onward).toBeGreaterThan(5);
	});

	it('trusts the device when it plays alone', () => {
		const s0 = newGame(T0);
		const { c, o } = firstJob(s0);
		const s = settle(s0, { type: 'accept', contract: { ...c, id: 'local-only' }, option: o }, plain);
		expect(s.shipments).toHaveLength(1);
	});

	it('signs only mail routes it offered', () => {
		const s0: GameState = { ...newGame(T0), charters: chartersTo(BOSTON, 9), cash: 5000 };
		const real = mailOffers(net, graph, weekOf(day))[0];
		expect(() => settle(s0, { type: 'sign-mail', offer: { ...real, id: 'fake' } }, strict(s0))).toThrow(/no longer offered/);
	});

	it('cleans what the player sets', () => {
		let s: GameState = { ...newGame(T0), charters: chartersTo(BOSTON, 9), cash: 10_000 };
		expect(() => settle(s, { type: 'buy', upgrade: 'gold' as any }, plain)).toThrow(/No such improvement/);
		s = settle(s, { type: 'rules', rules: { reroute: 'yes' as any, liftOut: true, crowdLimit: 500 } }, plain);
		expect(s.rules).toEqual({ reroute: false, liftOut: true, crowdLimit: 100 });
		s.upgrades.charters = 1;
		expect(() => settle(s, { type: 'charter', routeId: 'Imaginary' }, plain)).toThrow(/No such line/);
	});

	it('starts over as an event, so the server starts over too', () => {
		let s = newGame(T0);
		const { c, o } = firstJob(s);
		s = settle(s, { type: 'accept', contract: c, option: o }, plain);
		const r = settle(s, { type: 'reset' }, plain);
		expect(r.shipments).toEqual([]);
		expect(r.cash).toBe(newGame(T0).cash);
		expect(r.log[0].id).toBeGreaterThan(s.logSeq);
	});
});

describe('uploads', () => {
	it('takes a well-formed company, migrating it', () => {
		const old: any = { ...newGame(T0), v: 5, cash: 900 };
		delete old.logSeq;
		const s = checkUpload(old, T0);
		expect(s.v).toBe(ENGINE_VERSION);
		expect(s.cash).toBe(900);
	});

	it('refuses broken ones with a reason', () => {
		expect(() => checkUpload(null, T0)).toThrow(/no company/);
		expect(() => checkUpload({ ...newGame(T0), cash: Infinity }, T0)).toThrow(/cash/);
		expect(() => checkUpload({ ...newGame(T0), upgrades: { ...newGame(T0).upgrades, porters: 99 } }, T0)).toThrow(/impossible level/);
		expect(() => checkUpload({ ...newGame(T0), shipments: 'x' }, T0)).toThrow(/shipments/);
		expect(() => checkUpload({ ...newGame(T0), v: ENGINE_VERSION + 1 }, T0)).toThrow(/newer version/);
	});

	it('starts a clock from the future at now', () => {
		expect(checkUpload({ ...newGame(T0), lastTick: T0 + 1e9 }, T0).lastTick).toBe(T0);
	});
});

describe('the offer book', () => {
	it('remembers live jobs for a while after they leave the board', () => {
		const b = new OfferBook();
		const alerts = [
			{ id: 'a1', effect: 'SUSPENSION', lifecycle: 'NEW', routes: ['Orange'], stops: [], short: 'Suspended', header: '', severity: 7 } as any
		];
		b.observe(net, graph, T0, alerts, [], true);
		const s = newGame(T0);
		const ids = [...(b as any).recent.keys()] as string[];
		expect(ids.length).toBeGreaterThan(0);
		const later = b.authority(net, graph, T0 + 20 * 60_000, s, []);
		for (const id of ids) expect(later.contract(id)?.id).toBe(id);
		b.observe(net, graph, T0 + 60 * 60_000, [], [], true);
		const gone = b.authority(net, graph, T0 + 60 * 60_000, s, []);
		for (const id of ids) expect(gone.contract(id)).toBeUndefined();
	});

	it('publishes what it saw last, and keeps it through a restart', () => {
		const b = new OfferBook();
		const alerts = [
			{ id: 'a1', effect: 'SUSPENSION', lifecycle: 'NEW', routes: ['Orange'], stops: [], short: 'Suspended', header: '', severity: 7 } as any
		];
		expect(b.observe(net, graph, T0, alerts, [], true)).toBe(true);
		expect(b.observe(net, graph, T0 + 1000, alerts, [])).toBe(false); // once a minute
		const shown = b.onOffer();
		expect(shown.rescues.length + shown.live.length).toBeGreaterThan(0);
		// A new copy of the server (every deploy) still honours and shows them.
		const again = new OfferBook();
		again.load(b.save(), T0 + 5 * 60_000);
		expect(again.onOffer()).toEqual(shown);
		const s = newGame(T0);
		for (const c of [...shown.rescues, ...shown.live]) expect(again.authority(net, graph, T0 + 5 * 60_000, s, []).contract(c.id)?.id).toBe(c.id);
		// Long gone: forgotten.
		const stale = new OfferBook();
		stale.load(b.save(), T0 + 3 * 3600_000);
		expect(stale.onOffer()).toEqual({ live: [], rescues: [] });
	});
});

describe('laying a chosen way on the map again', () => {
	it('joins two legs on one line, and refuses loading at a closed station', () => {
		const s0: GameState = { ...newGame(T0), charters: chartersTo(BOSTON, 9), cash: 500 };
		const { o } = firstJob(s0);
		const last = o.legs[o.legs.length - 1];
		const mid = last.stops[1];
		const split = [...o.legs.slice(0, -1), { ...last, to: mid }, { ...last, from: mid }];
		const laid = relayLegs(net, graph, split)!;
		expect(laid.map((l) => [l.routeId, l.from, l.to])).toEqual(o.legs.map((l) => [l.routeId, l.from, l.to]));
		expect(relayLegs(net, graph, o.legs, { noHandling: new Set([o.legs[0].from]) })).toBeNull();
		if (o.legs.length > 1) expect(relayLegs(net, graph, o.legs, { noHandling: new Set([o.legs[1].from]) })).toBeNull();
	});
});
