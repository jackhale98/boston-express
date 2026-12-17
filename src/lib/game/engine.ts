// Boston Express Co. game engine. Pure and deterministic: settle(state, event, ctx) -> state.
// The browser runs it now; a Cloudflare Worker can run the same code later with recorded events.
import { haversineKm } from '../geo';
import type { Network } from '../network.svelte';
import { estimateMinutes, options, plan, tariffFor, WAIT, type Graph, type Leg, type RouteOption } from './routing';
export type { RouteOption, Leg };

export const ENGINE_VERSION = 2;

// ---------- types ----------

export type CargoKind = 'parcels' | 'perishables' | 'heavy' | 'bulk' | 'mainline';

export interface Contract {
	id: string; // deterministic: "<day>#<n>" or "rescue:<alert id>" (leaderboard hook)
	day: string;
	kind: CargoKind;
	goods: string;
	crates: number;
	from: string;
	to: string;
	km: number; // straight line, origin to destination
	bestMin: number; // best planned door-to-door minutes when the board was drawn
	windowMin: number; // full pay if delivered within this
	rate: number; // $ per crate-km
	rescue?: boolean;
}

export interface Lot {
	id: string;
	crates: number;
	legs: Leg[];
	leg: number;
	at: string; // station while waiting or handling
	state: 'waiting' | 'riding' | 'handling' | 'delivered';
	readyAt: number;
	vehicleId?: string;
	vehicleLabel?: string;
	boardedAt?: number;
	deliveredAt?: number;
	estimated?: boolean;
}

export interface Shipment {
	id: string;
	contract: Contract;
	acceptedAt: number;
	tariff: number;
	lots: Lot[];
	status: 'active' | 'delivered';
	stranded?: string; // reason, shown with a reroute button
	payout?: number;
	deliveredAt?: number;
	onTime?: boolean;
}

export interface LogEntry {
	t: number;
	kind: 'info' | 'good' | 'warn' | 'bad';
	text: string;
	shipment?: string;
}

export interface LedgerEntry {
	contractId: string;
	day: string;
	kind: CargoKind;
	payout: number;
	tariff: number;
	minutes: number;
	onTime: boolean;
	routes: string[];
}

export interface Upgrades {
	porters: number;
	depot: number;
	telegraph: number;
}

export interface GameState {
	v: number;
	cash: number;
	rep: Record<string, number>;
	upgrades: Upgrades;
	taken: string[]; // contract ids accepted (today's board and rescues)
	shipments: Shipment[];
	ledger: LedgerEntry[];
	log: LogEntry[];
	lastTick: number;
	seq: number;
}

export interface VehicleView {
	id: string;
	label: string;
	routeId: string;
	direction: number;
	status: string;
	stop: string | null;
	prevStop: string | null;
	headsign: string;
	carriages: { pct: number | null }[];
}
export interface AlertView {
	id: string;
	effect: string;
	severity: number;
	routes: string[];
	stops: string[];
	short: string;
	lifecycle: string;
}

export interface Ctx {
	net: Network;
	graph: Graph;
	now: number;
	/** Stations the player has stamped in their passport (local-agent bonus). */
	stamps?: Set<string>;
}

export type GameEvent =
	| { type: 'tick'; vehicles: VehicleView[]; alerts: AlertView[] }
	| { type: 'accept'; contract: Contract; option: RouteOption }
	| { type: 'reroute'; shipmentId: string; avoidRoutes: string[] }
	| { type: 'buy'; upgrade: keyof Upgrades }
	| { type: 'catchup' };

// ---------- tuning ----------

export const CARGO: Record<CargoKind, { rate: number; window: number; crates: [number, number]; goods: string[]; label: string }> = {
	parcels: { rate: 1.6, window: 1.5, crates: [3, 8], goods: ['parcels', 'mail sacks', 'hat boxes', 'printed handbills'], label: 'Parcels' },
	perishables: { rate: 2.4, window: 1.2, crates: [4, 8], goods: ['crates of cod', 'oysters on ice', 'cut flowers', 'fresh bread'], label: 'Perishables' },
	heavy: { rate: 2.0, window: 1.5, crates: [6, 10], goods: ['cast-iron stoves', 'typewriters', 'printing type', 'machine parts'], label: 'Heavy freight' },
	bulk: { rate: 0.9, window: 1.8, crates: [18, 30], goods: ['barrels of molasses', 'bolts of cloth', 'coal sacks', 'tea chests'], label: 'Bulk' },
	mainline: { rate: 1.3, window: 1.4, crates: [8, 14], goods: ['cranberries', 'shoe leather', 'granite blocks', 'woolens'], label: 'Mainline freight' }
};

export const UPGRADES: Record<keyof Upgrades, { name: string; base: number; max: number; blurb: (lvl: number) => string }> = {
	porters: {
		name: 'Porters',
		base: 70,
		max: 6,
		blurb: (l) => `Load ${capacity(l)} crates per train; ${handlingMinutes(l)} min to change trains`
	},
	depot: { name: 'Depot', base: 90, max: 5, blurb: (l) => `${slots(l)} shipments in flight at once` },
	telegraph: {
		name: 'Telegraph office',
		base: 80,
		max: 5,
		blurb: (l) => `On-time bonus ${Math.round(onTimeBonus(l) * 100)}%${l > 0 ? '; live ETAs' : ''}`
	}
};

export const capacity = (porters: number) => 8 + 4 * porters;
export const handlingMinutes = (porters: number) => Math.max(1, 5 - porters);
export const slots = (depot: number) => 2 + depot;
export const onTimeBonus = (telegraph: number) => 0.2 + 0.05 * telegraph;
export const upgradeCost = (k: keyof Upgrades, lvl: number) => Math.round(UPGRADES[k].base * 1.15 ** lvl * (1 + lvl * 0.35));

export function newGame(now: number): GameState {
	return {
		v: ENGINE_VERSION,
		cash: 60,
		rep: {},
		upgrades: { porters: 0, depot: 0, telegraph: 0 },
		taken: [],
		shipments: [],
		ledger: [],
		log: [{ t: now, kind: 'info', text: 'Boston Express Co. opens for business. Take a contract from the board.' }],
		lastTick: now,
		seq: 0
	};
}

// ---------- pay ----------

/** Full pay (plus on-time bonus) inside the window, then a straight decline to 25% at three windows. */
export function timeFactor(elapsedMin: number, windowMin: number, bonus: number): number {
	if (elapsedMin <= windowMin) return 1 + bonus;
	const over = (elapsedMin - windowMin) / (2 * windowMin);
	return Math.max(0.25, 1 - 0.75 * over);
}

/** Pay grows with how much rail work the job really takes (planned minutes), not just distance. */
export function basePay(c: Contract): number {
	return (c.rate * c.crates * Math.max(10, c.bestMin)) / 6 * (c.rescue ? 1.8 : 1);
}

export function repBonus(state: GameState, routes: string[]): number {
	const pts = routes.reduce((s, r) => s + (state.rep[r] ?? 0), 0) / Math.max(1, routes.length);
	return Math.min(0.2, pts * 0.02);
}

// ---------- helpers ----------

function log(s: GameState, ctx: Ctx, kind: LogEntry['kind'], text: string, shipment?: string) {
	s.log.unshift({ t: ctx.now, kind, text, shipment });
	if (s.log.length > 60) s.log.length = 60;
}
const name = (ctx: Ctx, id: string) => ctx.net.stations[id]?.name ?? id;
const routeName = (ctx: Ctx, id: string) => {
	const r = ctx.net.routes.find((x) => x.id === id);
	return r ? (r.mode === 'commuter' ? `${r.name} train` : r.name) : id;
};

/** Does this vehicle run the leg, and if it is on a branch, the right branch? */
export function vehicleServes(v: VehicleView, leg: Leg): Leg['accept'][number] | null {
	const cands = leg.accept.filter((a) => a.routeId === v.routeId && a.direction === v.direction);
	if (!cands.length) return null;
	if (v.headsign && leg.reject?.includes(v.headsign)) return null;
	if (v.headsign) {
		const exact = cands.find((a) => a.headsign === v.headsign);
		if (exact) return exact;
	}
	// Headsign unknown or not canonical (short turns, added trips): every candidate already visits the leg's
	// stops in order, so take the first. On a branching line this can occasionally misjudge a short turn.
	return cands[0];
}

function legBlocked(leg: Leg, alerts: AlertView[]): AlertView | null {
	for (const a of alerts) {
		if (a.lifecycle === 'UPCOMING') continue;
		if (!a.routes.some((r) => leg.accept.some((x) => x.routeId === r))) continue;
		if (a.effect === 'SUSPENSION' || a.effect === 'SHUTTLE') {
			if (!a.stops.length || a.stops.some((s) => leg.stops.includes(s))) return a;
		} else if (a.effect === 'STATION_CLOSURE' || a.effect === 'STOP_CLOSURE') {
			// Trains run through a closed station; you just can't load or unload there.
			if (a.stops.includes(leg.from) || a.stops.includes(leg.to)) return a;
		}
	}
	return null;
}

function elevatorOut(station: string, alerts: AlertView[]): boolean {
	return alerts.some((a) => a.effect === 'ELEVATOR_CLOSURE' && a.stops.includes(station));
}

function crowdFactor(v: VehicleView): number {
	const pcts = v.carriages.map((c) => c.pct).filter((p): p is number => p !== null);
	if (!pcts.length) return 1;
	const avg = pcts.reduce((a, b) => a + b, 0) / pcts.length;
	return avg > 60 ? 0.5 : avg > 35 ? 0.75 : 1;
}

/** Has vehicle `v` reached or passed station `to` on its pattern? */
function reached(v: VehicleView, leg: Leg, to: string): boolean {
	if (v.stop === to) return true;
	const pat = vehicleServes(v, leg);
	if (!pat || !v.stop) return false;
	const iTo = pat.stops.indexOf(to);
	const iNow = pat.stops.indexOf(v.stop);
	return iTo >= 0 && iNow > iTo;
}

function boardable(v: VehicleView, leg: Leg, at: string): boolean {
	if (!vehicleServes(v, leg)) return false;
	if (v.stop === at && v.status === 'STOPPED_AT') return true;
	// We may have missed the dwell between polls: it was at our station last time and has now moved on.
	if (v.prevStop === at && v.stop !== at) {
		const pat = vehicleServes(v, leg)!;
		const i = pat.stops.indexOf(at);
		return i >= 0 && pat.stops[i + 1] === v.stop;
	}
	return false;
}

function finishLeg(s: GameState, ctx: Ctx, sh: Shipment, lot: Lot, when: number, estimated = false) {
	const leg = lot.legs[lot.leg];
	lot.vehicleId = undefined;
	lot.vehicleLabel = undefined;
	lot.at = leg.to;
	if (estimated) lot.estimated = true;
	if (lot.leg === lot.legs.length - 1) {
		lot.state = 'delivered';
		lot.deliveredAt = when;
	} else {
		lot.leg++;
		lot.state = 'handling';
		lot.readyAt = when + handlingMinutes(s.upgrades.porters) * 60_000;
	}
	void sh;
}

function maybeComplete(s: GameState, ctx: Ctx, sh: Shipment) {
	if (sh.status !== 'active' || !sh.lots.every((l) => l.state === 'delivered')) return;
	const when = Math.max(...sh.lots.map((l) => l.deliveredAt ?? ctx.now));
	const minutes = (when - sh.acceptedAt) / 60_000;
	const routes = [...new Set(sh.lots.flatMap((l) => l.legs.map((g) => g.routeId)))];
	const tf = timeFactor(minutes, sh.contract.windowMin, onTimeBonus(s.upgrades.telegraph));
	const local = ctx.stamps && (ctx.stamps.has(sh.contract.from) || ctx.stamps.has(sh.contract.to)) ? 0.1 : 0;
	const payout = Math.round(basePay(sh.contract) * tf * (1 + repBonus(s, routes) + local));
	const onTime = minutes <= sh.contract.windowMin;
	sh.status = 'delivered';
	sh.payout = payout;
	sh.deliveredAt = when;
	sh.onTime = onTime;
	s.cash += payout;
	for (const r of routes) s.rep[r] = Math.max(0, (s.rep[r] ?? 0) + (onTime ? 1 : minutes > 2 * sh.contract.windowMin ? -1 : 0));
	s.ledger.push({
		contractId: sh.contract.id,
		day: sh.contract.day,
		kind: sh.contract.kind,
		payout,
		tariff: sh.tariff,
		minutes: Math.round(minutes),
		onTime,
		routes
	});
	const est = sh.lots.some((l) => l.estimated) ? ' (dispatcher’s estimate)' : '';
	log(
		s,
		ctx,
		onTime ? 'good' : 'warn',
		`${sh.contract.goods} delivered to ${name(ctx, sh.contract.to)} in ${Math.round(minutes)} min${est}. Paid $${payout}${onTime ? ', on time' : ', late'}.`,
		sh.id
	);
}

// ---------- the reducer ----------

export function settle(prev: GameState, ev: GameEvent, ctx: Ctx): GameState {
	const s: GameState = structuredClone(prev);
	switch (ev.type) {
		case 'accept': {
			const active = s.shipments.filter((x) => x.status === 'active').length;
			if (active >= slots(s.upgrades.depot)) throw new GameError('Your depot is full. Deliver something or expand the depot.');
			if (s.taken.includes(ev.contract.id)) throw new GameError('That contract is already taken.');
			const tariff = ev.option.tariff;
			if (s.cash < tariff) throw new GameError(`You need $${tariff} for the freight tariff.`);
			s.cash -= tariff;
			s.taken.push(ev.contract.id);
			const id = `S${++s.seq}`;
			s.shipments.unshift({
				id,
				contract: ev.contract,
				acceptedAt: ctx.now,
				tariff,
				status: 'active',
				lots: [
					{ id: `${id}.1`, crates: ev.contract.crates, legs: ev.option.legs, leg: 0, at: ev.contract.from, state: 'waiting', readyAt: ctx.now }
				]
			});
			log(s, ctx, 'info', `Took ${ev.contract.crates} ${ev.contract.goods}: ${name(ctx, ev.contract.from)} to ${name(ctx, ev.contract.to)}. Tariff $${tariff}.`, id);
			break;
		}
		case 'reroute': {
			const sh = s.shipments.find((x) => x.id === ev.shipmentId);
			if (!sh || sh.status !== 'active') break;
			const avoid = new Set(ev.avoidRoutes);
			let extra = 0;
			let changed = 0;
			for (const lot of sh.lots) {
				if (lot.state !== 'waiting' && lot.state !== 'handling') continue;
				const legs = plan(ctx.net, ctx.graph, lot.at, sh.contract.to, {
					avoidRoutes: avoid,
					handlingMinutes: handlingMinutes(s.upgrades.porters)
				});
				if (!legs) continue;
				extra += Math.round(tariffFor(ctx.net, legs) * 0.5);
				lot.legs = legs;
				lot.leg = 0;
				changed++;
			}
			if (!changed) throw new GameError('No other way round right now. Wait it out.');
			s.cash -= extra;
			sh.tariff += extra;
			sh.stranded = undefined;
			log(s, ctx, 'info', `Rerouted ${sh.contract.goods}. Extra tariff $${extra}.`, sh.id);
			break;
		}
		case 'buy': {
			const lvl = s.upgrades[ev.upgrade];
			if (lvl >= UPGRADES[ev.upgrade].max) throw new GameError('Already at the top level.');
			const cost = upgradeCost(ev.upgrade, lvl);
			if (s.cash < cost) throw new GameError(`You need $${cost}.`);
			s.cash -= cost;
			s.upgrades[ev.upgrade] = lvl + 1;
			log(s, ctx, 'good', `${UPGRADES[ev.upgrade].name} upgraded to level ${lvl + 1}.`);
			break;
		}
		case 'catchup':
			catchUp(s, ctx);
			break;
		case 'tick':
			tick(s, ev.vehicles, ev.alerts, ctx);
			break;
	}
	return s;
}

export class GameError extends Error {}

function tick(s: GameState, vehicles: VehicleView[], alerts: AlertView[], ctx: Ctx) {
	if (ctx.now - s.lastTick > 4 * 60_000) catchUp(s, ctx);
	const byId = new Map(vehicles.map((v) => [v.id, v]));
	const loadedThisTick = new Map<string, number>(); // vehicle id -> crates loaded by us
	const cap = capacity(s.upgrades.porters);

	for (const sh of s.shipments) {
		if (sh.status !== 'active') continue;
		let strandedBy: string | undefined;
		const heavy = sh.contract.kind === 'heavy';
		for (const lot of [...sh.lots]) {
			if (lot.state === 'handling' && ctx.now >= lot.readyAt) lot.state = 'waiting';
			if (lot.state === 'waiting') {
				const leg = lot.legs[lot.leg];
				const block = legBlocked(leg, alerts);
				if (block) {
					strandedBy = `${routeName(ctx, leg.routeId)}: ${block.short}`;
					continue;
				}
				if (heavy && elevatorOut(lot.at, alerts)) {
					strandedBy = `Elevator out at ${name(ctx, lot.at)}; heavy freight can’t be loaded there`;
					continue;
				}
				const v = vehicles.find((x) => boardable(x, leg, lot.at) && (loadedThisTick.get(x.id) ?? 0) < Math.floor(cap * crowdFactor(x)));
				if (!v) continue;
				const room = Math.floor(cap * crowdFactor(v)) - (loadedThisTick.get(v.id) ?? 0);
				if (lot.crates > room) {
					// Split: what fits rides now, the rest waits for the next train.
					const rest: Lot = { ...structuredClone(lot), id: `${lot.id}.${sh.lots.length + 1}`, crates: lot.crates - room };
					lot.crates = room;
					sh.lots.push(rest);
				}
				loadedThisTick.set(v.id, (loadedThisTick.get(v.id) ?? 0) + lot.crates);
				lot.state = 'riding';
				lot.vehicleId = v.id;
				lot.vehicleLabel = v.label;
				lot.boardedAt = ctx.now;
				log(s, ctx, 'info', `${lot.crates} crates loaded on ${routeName(ctx, v.routeId)} ${v.label} at ${name(ctx, lot.at)}.`, sh.id);
			} else if (lot.state === 'riding') {
				const leg = lot.legs[lot.leg];
				const v = lot.vehicleId ? byId.get(lot.vehicleId) : undefined;
				if (v && reached(v, leg, leg.to)) {
					finishLeg(s, ctx, sh, lot, ctx.now);
				} else if (!v && lot.boardedAt && ctx.now - lot.boardedAt > (leg.minutes + 3) * 60_000) {
					// Lost the vehicle (trip ended or a data gap): settle on the estimate.
					finishLeg(s, ctx, sh, lot, lot.boardedAt + leg.minutes * 60_000, true);
				}
			}
		}
		if (strandedBy && sh.stranded !== strandedBy) {
			log(s, ctx, 'bad', `${sh.contract.goods} held: ${strandedBy}. Reroute or wait.`, sh.id);
		}
		sh.stranded = strandedBy;
		maybeComplete(s, ctx, sh);
	}
	s.lastTick = ctx.now;
}

/** After time away, advance anything we could not watch using typical waits and run times. */
function catchUp(s: GameState, ctx: Ctx) {
	const handling = handlingMinutes(s.upgrades.porters);
	for (const sh of s.shipments) {
		if (sh.status !== 'active' || sh.stranded) continue;
		for (const lot of sh.lots) {
			let t = Math.max(s.lastTick, lot.state === 'handling' ? lot.readyAt : s.lastTick);
			let guard = 0;
			while (lot.state !== 'delivered' && guard++ < 20) {
				const leg = lot.legs[lot.leg];
				let done: number;
				if (lot.state === 'riding') done = (lot.boardedAt ?? t) + leg.minutes * 60_000;
				else done = t + (WAIT[leg.mode] + leg.minutes) * 60_000;
				if (done > ctx.now) break;
				finishLeg(s, ctx, sh, lot, done, true);
				t = done + (lot.state === 'handling' ? handling * 60_000 : 0);
				if (lot.state === 'handling') lot.state = 'waiting';
			}
		}
		maybeComplete(s, ctx, sh);
	}
	s.lastTick = ctx.now;
}

// ---------- planning helpers used by the UI ----------

export function routeOptionsFor(s: GameState, ctx: Ctx, from: string, to: string, alerts: AlertView[] = [], kind?: CargoKind): RouteOption[] {
	const avoidRoutes = new Set<string>();
	const avoidStops = new Map<string, Set<string>>();
	for (const a of alerts) {
		if (a.lifecycle === 'UPCOMING' || !['SUSPENSION', 'SHUTTLE'].includes(a.effect)) continue;
		if (!a.stops.length) a.routes.forEach((r) => avoidRoutes.add(r));
		else for (const r of a.routes) a.stops.forEach((s) => (avoidStops.get(r) ?? avoidStops.set(r, new Set()).get(r)!).add(s));
	}
	const noHandling = new Set<string>();
	for (const a of alerts) {
		if (a.lifecycle === 'UPCOMING') continue;
		if (a.effect === 'STATION_CLOSURE' || a.effect === 'STOP_CLOSURE') a.stops.forEach((x) => noHandling.add(x));
		if (kind === 'heavy' && a.effect === 'ELEVATOR_CLOSURE') a.stops.forEach((x) => noHandling.add(x));
	}
	noHandling.delete(from);
	return options(ctx.net, ctx.graph, from, to, { avoidRoutes, avoidStops, noHandling, handlingMinutes: handlingMinutes(s.upgrades.porters) });
}

export function etaMinutes(s: GameState, sh: Shipment, now: number): number {
	const handling = handlingMinutes(s.upgrades.porters);
	let worst = 0;
	for (const lot of sh.lots) {
		if (lot.state === 'delivered') continue;
		const remaining = lot.legs.slice(lot.leg);
		let m = estimateMinutes(remaining, handling);
		if (lot.state === 'riding' && lot.boardedAt) m -= WAIT[remaining[0].mode] + Math.min(remaining[0].minutes, (now - lot.boardedAt) / 60_000);
		worst = Math.max(worst, m);
	}
	return Math.max(0, Math.round(worst));
}

export function kmBetween(net: Network, a: string, b: string) {
	const x = net.stations[a],
		y = net.stations[b];
	return haversineKm(x.lat, x.lon, y.lat, y.lon);
}

export { tariffFor };
