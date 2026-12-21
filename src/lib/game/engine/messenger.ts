// Messenger jobs: the player rides the trains themselves and carries the goods. They name the trip they
// are about to make, take one of the jobs offered for it, check in at the first station to start the clock
// and check in at the last to deliver. Offers are worked out from the day and the two stations alone, so
// the server builds the same ones and checks what the app sends against them.
import type { Network } from '../../network.svelte';
import { type Graph, type Leg, estimateMinutes, plan, relayLegs } from '../routing.ts';
import { haversineKm } from '../../geo.ts';
import { GameError } from './errors.ts';
import { graphFor, maybeComplete } from './movement.ts';
import { beat } from './story.ts';
import { log, name } from './text.ts';
import type { CargoKind } from '../meta.ts';
import type { Contract, Ctx, GameState, Shipment } from './types.ts';

/** Messenger work pays this much more than the same goods sent by train: the company's own messenger rides with them. */
export const MESSENGER_PAY = 1.4;
/** Rate times crates for every messenger job (a full load of parcels is 1.6 x 8). */
export const MESSENGER_RATE = 18;
/** Minutes to check in at the first station after taking the job. */
export const START_WITHIN_MIN = 60;
/** A trip that took less than this share of the best train time can't have been made by train. */
export const FASTEST_SHARE = 0.6;
/** After starting, the job is dropped once this many windows have passed without a check-in at the end. */
export const GIVE_UP_WINDOWS = 3;

// One packet each, named whole ("a sealed bank draft"): shown without a crate count (see cargoTitle).
const KINDS: { kind: CargoKind; goods: string[] }[] = [
	{ kind: 'vip', goods: ['a sealed bank draft', 'a diamond brooch', 'signed contracts', 'a surgeon’s instruments', 'railway bonds'] },
	{ kind: 'fragile', goods: ['a pocket chronometer', 'a case of lenses', 'a christening gown in tissue', 'a telegraph relay'] },
	{ kind: 'parcels', goods: ['a satchel of letters', 'proofs for the printer', 'a milliner’s hatbox', 'theatre tickets'] }
];

/** How a job's goods read as a title: "8 wrapped parcels", or for a messenger's packet just "A sealed bank draft". */
export const cargoTitle = (c: { carry?: true; crates: number; goods: string }) =>
	c.carry ? c.goods.replace(/^./, (x) => x.toUpperCase()) : `${c.crates} ${c.goods}`;

function seeded(str: string) {
	let h = 2166136261;
	for (let i = 0; i < str.length; i++) h = Math.imul(h ^ str.charCodeAt(i), 16777619);
	let t = h >>> 0;
	return () => {
		t = (t + 0x6d2b79f5) >>> 0;
		let x = Math.imul(t ^ (t >>> 15), 1 | t);
		x = (x + Math.imul(x ^ (x >>> 7), 61 | x)) ^ x;
		return ((x ^ (x >>> 14)) >>> 0) / 4294967296;
	};
}

export const isMessengerId = (id: string) => id.startsWith('carry:');

/** The jobs on offer for a trip between two stations on a service day: two, different goods each. */
export function messengerJobs(net: Network, g: Graph, day: string, from: string, to: string): Contract[] {
	if (from === to || !net.stations[from] || !net.stations[to]) return [];
	const legs = plan(net, g, from, to);
	if (!legs) return [];
	const best = estimateMinutes(legs, 3);
	const km = haversineKm(net.stations[from].lat, net.stations[from].lon, net.stations[to].lat, net.stations[to].lon);
	const r = seeded(`${net.city}|${day}|${from}|${to}`);
	const order = [...KINDS].sort(() => r() - 0.5).slice(0, 2);
	return order.map((k, i) => {
		const crates = 1;
		// Whatever is carried, the job pays about twice a full load of parcels over the same trip: the
		// player gave up their own time for it.
		const rate = MESSENGER_RATE;
		return {
			id: `carry:${day}:${from}:${to}:${i}`,
			day,
			kind: k.kind,
			goods: k.goods[Math.floor(r() * k.goods.length)],
			crates,
			from,
			to,
			km: Math.round(km * 10) / 10,
			bestMin: best,
			// Tight: a messenger who goes straight there makes it with a few minutes to spare.
			windowMin: Math.round(best * 1.3 + 6),
			rate,
			bonus: MESSENGER_PAY,
			carry: true
		};
	});
}

/** Rebuild a messenger job from its id, for the server's check. */
export function messengerJob(net: Network, g: Graph, id: string): Contract | undefined {
	const m = /^carry:([^:]+):(.+):(.+):(\d)$/.exec(id);
	if (!m) return undefined;
	// Station ids can hold colons (New York's "nyc:..."): split from both ends instead.
	const [day, rest] = [m[1], id.slice(`carry:${m[1]}:`.length, id.lastIndexOf(':'))];
	const k = Number(id.slice(id.lastIndexOf(':') + 1));
	for (const st of Object.keys(net.stations)) {
		if (!rest.startsWith(`${st}:`)) continue;
		const to = rest.slice(st.length + 1);
		if (!net.stations[to]) continue;
		const job = messengerJobs(net, g, day, st, to)[k];
		if (job?.id === id) return job;
	}
	return undefined;
}

/** The player's check-in at a station, for a messenger job: at the first station it starts the clock, at the last it delivers. */
export function checkIn(s: GameState, ctx: Ctx, shipmentId: string, station: string) {
	const sh = s.shipments.find((x) => x.id === shipmentId);
	if (!sh || sh.status !== 'active' || !sh.carry) throw new GameError('That job isn’t waiting for you.');
	const c = sh.contract;
	if (sh.carry.stage === 'pickup') {
		if (station !== c.from) throw new GameError(`Pick it up at ${name(ctx, c.from)} first.`);
		sh.carry = { stage: 'riding', startedAt: ctx.now, deadline: sh.carry.deadline };
		// The clock runs from the pickup.
		sh.acceptedAt = ctx.now;
		for (const lot of sh.lots) {
			lot.state = 'riding';
			lot.vehicleId = 'messenger';
			lot.vehicleLabel = 'your own hands';
			lot.boardedAt = ctx.now;
		}
		log(s, ctx, 'carry-started', `Picked up ${c.goods} at ${name(ctx, c.from)}. The clock is running: ${sh.window} min to ${name(ctx, c.to)}.`, sh.id);
		return;
	}
	if (station !== c.to) throw new GameError(`This goes to ${name(ctx, c.to)}.`);
	const minutes = (ctx.now - (sh.carry.startedAt ?? sh.acceptedAt)) / 60_000;
	if (minutes < c.bestMin * FASTEST_SHARE)
		throw new GameError(`That’s quicker than any train could make it. Check in once you’re really at ${name(ctx, c.to)}.`);
	for (const lot of sh.lots) {
		lot.state = 'delivered';
		lot.at = c.to;
		lot.leg = lot.legs.length - 1;
		lot.deliveredAt = ctx.now;
		lot.vehicleId = undefined;
	}
	maybeComplete(s, ctx, sh);
}

/**
 * The player says which train they are on, so the job can be followed like any other: its position, minutes
 * to go and the spare time. It only steers the estimate; the check-in at the end still delivers. A train on a
 * line further along the planned route moves the job on to that leg (the player has changed trains). Any other
 * train at the station they're at (`at`) is taken as their own way: the rest of the trip is laid from it.
 */
export function boardTrain(s: GameState, ctx: Ctx, shipmentId: string, vehicleId: string, label: string, routeId: string, at?: string) {
	const sh = s.shipments.find((x) => x.id === shipmentId);
	if (!sh || sh.status !== 'active' || sh.carry?.stage !== 'riding') throw new GameError('Pick it up first.');
	for (const lot of sh.lots) {
		let j = lot.legs.findIndex((l, i) => i >= lot.leg && l.routeId === routeId);
		if (j < 0) {
			const from = typeof at === 'string' && ctx.net.stations[at] ? at : lot.at;
			const legs = from === sh.contract.to ? null : wayAboard(s, ctx, from, sh.contract.to, routeId);
			if (!legs) throw new GameError(`That train doesn’t go toward ${name(ctx, sh.contract.to)}.`);
			lot.legs = legs;
			j = 0;
		}
		lot.leg = j;
		lot.at = lot.legs[j].from;
		lot.state = 'riding';
		lot.vehicleId = vehicleId.slice(0, 60);
		lot.vehicleLabel = label.slice(0, 40);
		lot.boardedAt = ctx.now;
	}
	const lot = sh.lots[0];
	if (lot) beat(sh, ctx.now, 'b', lot.at, routeId.slice(0, 40), label.slice(0, 40), lot.crates);
}

/**
 * The quickest way on from a station that starts aboard a train of this route: ridden to whichever of its
 * stops leaves the shortest trip to the end, then planned on from there.
 */
function wayAboard(s: GameState, ctx: Ctx, from: string, to: string, routeId: string): Leg[] | null {
	const g = graphFor(s, ctx);
	let best: { legs: Leg[]; m: number } | null = null;
	const tried = new Set<string>();
	for (const p of ctx.net.patterns) {
		if (p.routeId !== routeId) continue;
		const i = p.stops.indexOf(from);
		if (i < 0) continue;
		for (const y of p.stops.slice(i + 1)) {
			if (tried.has(y)) continue;
			tried.add(y);
			const first = relayLegs(ctx.net, g, [{ routeId, from, to: y }]);
			if (!first) continue;
			const rest = y === to ? [] : plan(ctx.net, g, y, to);
			if (!rest) continue;
			const legs = [...first, ...rest];
			const m = estimateMinutes(legs, 4);
			if (!best || m < best.m) best = { legs, m };
		}
	}
	return best?.legs ?? null;
}

/** The player gives up a messenger job: it goes back to the client, unpaid. */
export function giveUp(s: GameState, ctx: Ctx, shipmentId: string) {
	const sh = s.shipments.find((x) => x.id === shipmentId);
	if (!sh || sh.status !== 'active' || !sh.carry) throw new GameError('That job isn’t yours to give up.');
	sh.status = 'delivered';
	sh.payout = 0;
	sh.onTime = false;
	sh.deliveredAt = ctx.now;
	beat(sh, ctx.now, 'u', sh.lots[0]?.at ?? sh.contract.from);
	log(s, ctx, 'carry-dropped', `You handed ${sh.contract.goods} back to the client, unpaid.`, sh.id);
}

/** A messenger job not picked up in time, or never checked in at the end, is dropped without pay. */
export function dropStaleCarries(s: GameState, ctx: Ctx) {
	for (const sh of s.shipments) {
		if (sh.status !== 'active' || !sh.carry) continue;
		const late =
			sh.carry.stage === 'pickup' ? ctx.now > sh.carry.deadline : ctx.now > (sh.carry.startedAt ?? sh.acceptedAt) + GIVE_UP_WINDOWS * sh.window * 60_000;
		if (!late) continue;
		sh.status = 'delivered';
		sh.payout = 0;
		sh.onTime = false;
		sh.deliveredAt = ctx.now;
		if (sh.carry.stage === 'riding') beat(sh, ctx.now, 'u', sh.lots[0]?.at ?? sh.contract.from);
		log(
			s,
			ctx,
			'carry-dropped',
			sh.carry.stage === 'pickup'
				? `No one came for ${sh.contract.goods} at ${name(ctx, sh.contract.from)}; the client sent it another way.`
				: `${sh.contract.goods.replace(/^./, (x) => x.toUpperCase())} never reached ${name(ctx, sh.contract.to)}; the job is off.`,
			sh.id
		);
	}
}

/** One messenger job at a time: the company has one messenger, the player. */
export const carrying = (s: GameState): Shipment | undefined => s.shipments.find((x) => x.status === 'active' && !!x.carry);
