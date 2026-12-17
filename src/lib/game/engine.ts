// Boston Express Co. game engine. Pure and deterministic: settle(state, event, ctx) -> state.
// The browser runs it now; the Cloudflare Dispatcher and the balance simulator run the same code.
import { haversineKm } from '../geo.ts';
import type { Network } from '../network.svelte';
import {
	bostonClock,
	clientById,
	combine,
	conditions,
	kindTier,
	OBJECTIVES,
	TIERS,
	tierReached,
	trustBonus,
	upgradeTier,
	weekOf,
	type CargoKind,
	type Condition,
	type Progress,
	type UpgradeKey
} from './meta.ts';
import {
	buildGraph,
	choose,
	estimateMinutes,
	makeOption,
	options,
	plan,
	tariffFor,
	WAIT,
	WALK,
	type Graph,
	type Leg,
	type PlanOptions,
	type RouteOption
} from './routing.ts';
export type { RouteOption, Leg, CargoKind, UpgradeKey };

export const ENGINE_VERSION = 3;

// ---------- types ----------

export interface Contract {
	id: string; // deterministic: "<day>#<n>", "rescue:<alert id>" or "mail:<route>:<run>" (leaderboard hook)
	day: string;
	kind: CargoKind;
	goods: string;
	crates: number;
	from: string;
	to: string;
	via?: string; // multi-drop: must stop here on the way
	km: number;
	bestMin: number;
	windowMin: number;
	rate: number;
	client?: string;
	hours?: [number, number]; // Boston hours when it can be taken, e.g. [5, 10]
	rescue?: boolean;
}

export interface Lot {
	id: string;
	crates: number;
	legs: Leg[];
	leg: number;
	at: string;
	state: 'waiting' | 'riding' | 'handling' | 'delivered';
	readyAt: number;
	vehicleId?: string; // a train id, or 'cart' for a porter's cart or wagon
	vehicleLabel?: string;
	boardedAt?: number;
	rideMinutes?: number; // set for carts and wagons, which run on the clock
	deliveredAt?: number;
	estimated?: boolean;
}

export interface Shipment {
	id: string;
	contract: Contract;
	acceptedAt: number;
	tariff: number;
	window: number; // full-pay window after upgrades and conditions
	payMul: number; // conditions when accepted (rush hour, snow, late night)
	lots: Lot[];
	status: 'active' | 'delivered';
	stranded?: string;
	track?: Track; // last on-track status, so a slip to late is announced once
	cracks?: number; // fragile goods: transfers survived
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
	to?: string;
	transfers?: number;
	client?: string;
	rescue?: boolean;
}

export type Upgrades = Record<UpgradeKey, number>;

export interface Rules {
	reroute: boolean; // reroute around suspensions and shuttle gaps
	liftOut: boolean; // heavy freight avoids stations with an elevator out
	crowdLimit: number | null; // skip trains fuller than this percentage
}

export interface MailRoute {
	id: string;
	from: string;
	to: string;
	crates: number;
	everyMin: number;
	rate: number;
	nextAt: number;
	runs: number;
}

export interface GameState {
	v: number;
	cash: number;
	rep: Record<string, number>;
	upgrades: Upgrades;
	charterLine: string | null;
	tier: number;
	rules: Rules;
	clients: Record<string, { trust: number; delivered: number }>;
	mail: MailRoute[];
	objectivesDone: string[]; // "<day>:<objective id>"
	taken: string[];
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
	header?: string;
}

export interface Ctx {
	net: Network;
	graph: Graph;
	now: number;
	stamps?: Set<string>;
}

export type GameEvent =
	| { type: 'tick'; vehicles: VehicleView[]; alerts: AlertView[] }
	| { type: 'accept'; contract: Contract; option: RouteOption; alerts?: AlertView[] }
	| { type: 'reroute'; shipmentId: string; avoidRoutes: string[] }
	| { type: 'buy'; upgrade: UpgradeKey }
	| { type: 'catchup' }
	| { type: 'charter'; routeId: string }
	| { type: 'rules'; rules: Rules }
	| { type: 'sign-mail'; offer: MailRoute }
	| { type: 'drop-mail'; id: string };

// ---------- tuning ----------

export const CARGO: Record<
	CargoKind,
	{ rate: number; window: number; crates: [number, number]; goods: string[]; label: string; decay: number }
> = {
	parcels: { rate: 1.6, window: 1.15, crates: [3, 8], goods: ['parcels', 'hat boxes', 'bolts of lace', 'printed handbills'], label: 'Parcels', decay: 2 },
	newspapers: { rate: 2.1, window: 1.1, crates: [4, 8], goods: ['bundles of morning papers', 'early editions'], label: 'Morning newspapers', decay: 1 },
	programmes: { rate: 2.0, window: 1.1, crates: [3, 6], goods: ['theatre programmes', 'opera librettos'], label: 'Evening programmes', decay: 1 },
	fragile: { rate: 2.3, window: 1.2, crates: [3, 6], goods: ['crates of glassware', 'apothecary bottles', 'lamp chimneys'], label: 'Fragile', decay: 2 },
	heavy: { rate: 2.0, window: 1.15, crates: [6, 10], goods: ['cast-iron stoves', 'typewriters', 'printing type', 'machine parts'], label: 'Heavy freight', decay: 2 },
	bulk: { rate: 0.9, window: 1.3, crates: [16, 28], goods: ['barrels of molasses', 'bolts of cloth', 'coal sacks', 'tea chests'], label: 'Bulk', decay: 2 },
	perishables: { rate: 2.4, window: 1.0, crates: [4, 8], goods: ['crates of cod', 'oysters on ice', 'cut flowers', 'fresh bread'], label: 'Perishables', decay: 1 },
	vip: { rate: 3.4, window: 0.9, crates: [1, 3], goods: ['a diamond brooch', 'signed contracts', 'a surgeon’s instruments'], label: 'VIP express', decay: 0.5 },
	multidrop: { rate: 2.0, window: 1.2, crates: [4, 8], goods: ['millinery orders', 'prescriptions', 'wedding invitations'], label: 'Two-stop parcels', decay: 2 },
	mainline: { rate: 1.3, window: 1.15, crates: [8, 14], goods: ['cranberries', 'shoe leather', 'granite blocks', 'woolens'], label: 'Mainline freight', decay: 2 },
	mail: { rate: 1.0, window: 1.3, crates: [4, 8], goods: ['mail sacks'], label: 'Mail route', decay: 2 }
};

export const UPGRADES: Record<UpgradeKey, { name: string; base: number; max: number; blurb: (lvl: number) => string }> = {
	porters: {
		name: 'Porters',
		base: 60,
		max: 6,
		blurb: (l) => `Load ${capacity(l)} crates per train and change trains in ${handlingMinutes(l)} min; fragile goods crack less`
	},
	depot: { name: 'Depot', base: 110, max: 5, blurb: (l) => `${slots(l)} shipments in flight at once` },
	telegraph: {
		name: 'Telegraph office',
		base: 80,
		max: 5,
		blurb: (l) => `On-time bonus ${Math.round(onTimeBonus(l) * 100)}%${l >= 1 ? '; live arrival estimates' : ''}${l >= 2 ? '; planned closures count in route risk' : ''}`
	},
	insurance: {
		name: 'Insurance',
		base: 90,
		max: 3,
		blurb: (l) => (l ? `Late deliveries never pay less than ${Math.round(payFloor(l) * 100)}%, and ${Math.round(refundShare(l) * 100)}% of the tariff comes back` : 'No cover: very late work pays a quarter')
	},
	wagons: {
		name: 'Wagons',
		base: 150,
		max: 4,
		blurb: (l) => (l ? `Carts link stations within ${walkRadius(l)} m, and wagons carry cargo past shuttle-bus gaps` : 'No wagons: shuttle gaps strand cargo')
	},
	hoist: {
		name: 'Freight hoist',
		base: 130,
		max: 3,
		blurb: (l) => (l ? `Heavy freight can be handled where an elevator is out, taking ${hoistMinutes(l)} extra minutes` : 'Heavy freight needs working elevators')
	},
	cold: { name: 'Cold storage', base: 110, max: 4, blurb: (l) => `Perishable and VIP windows ${Math.round(l * 20)}% longer` },
	charters: {
		name: 'Charters',
		base: 180,
		max: 5,
		blurb: (l) => (l ? `${3 * l} extra crates per train and ${6 * l}% off the tariff on your chartered line` : 'Charter a line for extra space and a lower tariff')
	}
};

export const capacity = (porters: number) => 8 + 4 * porters;
export const handlingMinutes = (porters: number) => Math.max(1, 5 - porters);
export const slots = (depot: number) => 2 + depot;
export const onTimeBonus = (telegraph: number) => 0.2 + 0.05 * telegraph;
export const payFloor = (insurance: number) => 0.25 + 0.15 * insurance;
export const refundShare = (insurance: number) => Math.min(0.9, 0.3 * insurance);
export const walkRadius = (wagons: number) => (wagons ? 250 + 100 * wagons : 0);
export const hoistMinutes = (hoist: number) => Math.max(2, 11 - 3 * hoist);
export const crackShare = (porters: number) => Math.max(0.04, 0.12 - 0.015 * porters);
/** Each level compounds 15% on the last, times the level number, so late levels are a real goal. */
export const upgradeCost = (k: UpgradeKey, lvl: number) => Math.round(UPGRADES[k].base * 1.15 ** lvl * (1 + lvl));
export const mailSlots = (s: GameState) => (s.tier >= 4 ? 1 + Math.floor(s.upgrades.depot / 2) : 0);
export const MAIL_SIGNING_FEE = 120;

const NO_UPGRADES: Upgrades = { porters: 0, depot: 0, telegraph: 0, insurance: 0, wagons: 0, hoist: 0, cold: 0, charters: 0 };

export function newGame(now: number): GameState {
	return {
		v: ENGINE_VERSION,
		cash: 60,
		rep: {},
		upgrades: { ...NO_UPGRADES },
		charterLine: null,
		tier: 0,
		rules: { reroute: false, liftOut: false, crowdLimit: null },
		clients: {},
		mail: [],
		objectivesDone: [],
		taken: [],
		shipments: [],
		ledger: [],
		log: [{ t: now, kind: 'info', text: 'Boston Express Co. opens for business. Take a contract from the board.' }],
		lastTick: now,
		seq: 0
	};
}

/** Bring an older save up to date without losing anything the player earned. */
export function migrate(old: any, now: number): GameState {
	if (!old || typeof old !== 'object') return newGame(now);
	if (old.v === ENGINE_VERSION) return old as GameState;
	const s = newGame(now);
	s.cash = old.cash ?? s.cash;
	s.rep = old.rep ?? {};
	s.upgrades = { ...NO_UPGRADES, ...(old.upgrades ?? {}) };
	s.taken = old.taken ?? [];
	s.ledger = (old.ledger ?? []).map((l: LedgerEntry) => ({ ...l }));
	s.log = old.log ?? s.log;
	s.seq = old.seq ?? 0;
	s.lastTick = old.lastTick ?? now;
	s.shipments = (old.shipments ?? []).map((sh: any) => ({
		...sh,
		window: sh.window ?? sh.contract?.windowMin ?? 60,
		payMul: sh.payMul ?? 1,
		contract: { ...sh.contract, bestMin: sh.contract?.bestMin ?? Math.round((sh.contract?.windowMin ?? 60) / 1.5) }
	}));
	s.tier = tierReached(progressOf(s));
	s.log.unshift({ t: now, kind: 'info', text: 'The company ledger was brought up to the new edition. Nothing was lost.' });
	return s;
}

// ---------- pay ----------

/** Full pay (plus on-time bonus) inside the window, then a straight decline to the floor. */
export function timeFactor(elapsedMin: number, windowMin: number, bonus: number, floor = 0.25, decay = 2): number {
	if (elapsedMin <= windowMin) return 1 + bonus;
	const over = (elapsedMin - windowMin) / (decay * windowMin);
	return Math.max(floor, 1 - (1 - floor) * over);
}

export function basePay(c: Contract, tier = 0): number {
	const rescue = c.rescue ? (tier >= 6 ? 2.2 : 1.8) : 1;
	const drop = c.via ? 1.25 : 1;
	return ((c.rate * c.crates * Math.max(10, c.bestMin)) / 9) * rescue * drop;
}

export function repBonus(state: GameState, routes: string[]): number {
	const rail = routes.filter((r) => r !== WALK);
	const pts = rail.reduce((s, r) => s + (state.rep[r] ?? 0), 0) / Math.max(1, rail.length);
	return Math.min(0.2, pts * 0.02);
}

// ---------- helpers ----------

function log(s: GameState, ctx: Ctx, kind: LogEntry['kind'], text: string, shipment?: string) {
	s.log.unshift({ t: ctx.now, kind, text, shipment });
	if (s.log.length > 80) s.log.length = 80;
}
const name = (ctx: Ctx, id: string) => ctx.net.stations[id]?.name ?? id;
export const routeName = (net: Network, id: string) => {
	if (id === WALK) return 'porter’s cart';
	const r = net.routes.find((x) => x.id === id);
	return r ? (r.mode === 'commuter' ? `${r.name} train` : r.name) : id;
};

export function progressOf(s: GameState): Progress {
	const lines = new Set(s.ledger.flatMap((l) => l.routes.filter((r) => r !== WALK)));
	return {
		deliveries: s.ledger.filter((l) => l.kind !== 'mail').length,
		onTime: s.ledger.filter((l) => l.onTime).length,
		repTotal: Object.values(s.rep).reduce((a, b) => a + b, 0),
		lines: lines.size,
		mailRuns: s.ledger.filter((l) => l.kind === 'mail').length,
		rescues: s.ledger.filter((l) => l.rescue).length
	};
}

const graphCache = new WeakMap<Network, Map<number, Graph>>();
/** The planning graph for this company: includes cart links once it owns wagons. */
export function graphFor(s: GameState, ctx: Ctx): Graph {
	const r = walkRadius(s.upgrades.wagons);
	if (!r) return ctx.graph;
	let m = graphCache.get(ctx.net);
	if (!m) graphCache.set(ctx.net, (m = new Map()));
	if (!m.has(r)) m.set(r, buildGraph(ctx.net, { walkRadiusM: r }));
	return m.get(r)!;
}

/** Does this vehicle run the leg, and if it is on a branch, the right branch? */
export function vehicleServes(v: VehicleView, leg: Leg): Leg['accept'][number] | null {
	const cands = leg.accept.filter((a) => a.routeId === v.routeId && a.direction === v.direction);
	if (!cands.length) return null;
	if (v.headsign && leg.reject?.includes(v.headsign)) return null;
	if (v.headsign) {
		const exact = cands.find((a) => a.headsign === v.headsign);
		if (exact) return exact;
	}
	return cands[0];
}

function legBlocked(leg: Leg, alerts: AlertView[]): AlertView | null {
	if (leg.routeId === WALK) return null;
	for (const a of alerts) {
		if (a.lifecycle === 'UPCOMING') continue;
		if (!a.routes.some((r) => leg.accept.some((x) => x.routeId === r))) continue;
		if (a.effect === 'SUSPENSION' || a.effect === 'SHUTTLE') {
			if (!a.stops.length || a.stops.some((s) => leg.stops.includes(s))) return a;
		} else if (a.effect === 'STATION_CLOSURE' || a.effect === 'STOP_CLOSURE') {
			if (a.stops.includes(leg.from) || a.stops.includes(leg.to)) return a;
		}
	}
	return null;
}

function elevatorOut(station: string, alerts: AlertView[]): boolean {
	return alerts.some((a) => a.effect === 'ELEVATOR_CLOSURE' && a.stops.includes(station));
}

export function crowdPct(v: VehicleView): number | null {
	const pcts = v.carriages.map((c) => c.pct).filter((p): p is number => p !== null);
	if (!pcts.length) return null;
	return pcts.reduce((a, b) => a + b, 0) / pcts.length;
}
function crowdFactor(v: VehicleView): number {
	const p = crowdPct(v);
	if (p === null) return 1;
	return p > 60 ? 0.5 : p > 35 ? 0.75 : 1;
}

/** Has vehicle `v` reached or passed station `to` on its pattern? */
function reached(v: VehicleView, leg: Leg, to: string): boolean {
	// Heading for the station isn't arriving: wait until it stops there or has gone past.
	if (v.stop === to) return v.status === 'STOPPED_AT';
	const pat = vehicleServes(v, leg);
	if (!pat || !v.stop) return false;
	const iTo = pat.stops.indexOf(to);
	const iNow = pat.stops.indexOf(v.stop);
	return iTo >= 0 && iNow > iTo;
}

function boardable(v: VehicleView, leg: Leg, at: string): boolean {
	if (!vehicleServes(v, leg)) return false;
	if (v.stop === at && v.status === 'STOPPED_AT') return true;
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
	lot.rideMinutes = undefined;
	lot.at = leg.to;
	if (estimated) lot.estimated = true;
	if (lot.leg === lot.legs.length - 1) {
		lot.state = 'delivered';
		lot.deliveredAt = when;
		return;
	}
	lot.leg++;
	lot.state = 'handling';
	let handling = handlingMinutes(s.upgrades.porters);
	if (sh.contract.kind === 'heavy' && elevatorOutCache.has(lot.at)) handling += hoistMinutes(s.upgrades.hoist);
	lot.readyAt = when + handling * 60_000;
	if (sh.contract.kind === 'fragile' && lot.legs[lot.leg].routeId !== WALK) {
		sh.cracks = (sh.cracks ?? 0) + 1;
		log(s, ctx, 'warn', `A crate of ${sh.contract.goods} cracked changing trains at ${name(ctx, lot.at)}.`, sh.id);
	}
	if (sh.contract.via && leg.to === sh.contract.via) log(s, ctx, 'info', `First drop made at ${name(ctx, leg.to)}.`, sh.id);
}
let elevatorOutCache = new Set<string>();

function payout(s: GameState, ctx: Ctx, sh: Shipment, when: number) {
	return payAt(s, sh, activeMinutes(sh, when), ctx.stamps);
}

// ---------- the trains' night off ----------
// The subway and Commuter Rail stop for a few hours each night. The delivery clock stops with them,
// so a job taken late is never ruined by the timetable, and goods don't move until morning.
export const NIGHT_START = 60; // 1:00 am Boston, minutes after midnight
export const NIGHT_END = 330; // 5:30 am
/** The last trains may already be gone before the clock pauses. */
export const LAST_TRAINS = 15; // 12:15 am

const bostonMinute = (t: number) => {
	const c = bostonClock(t);
	return c.hour * 60 + c.minute + (t % 60_000) / 60_000;
};

/** Is the network shut for the night at `t`? */
export const isNight = (t: number) => {
	const m = bostonMinute(t);
	return m >= NIGHT_START && m < NIGHT_END;
};

/** When the clock restarts, if `t` falls in the night; otherwise `t`. */
export function afterNight(t: number): number {
	const m = bostonMinute(t);
	return m >= NIGHT_START && m < NIGHT_END ? t + (NIGHT_END - m) * 60_000 : t;
}

/** Minutes of the night pause between two times. */
export function nightMinutes(a: number, b: number): number {
	let paused = 0;
	let t = a;
	for (let guard = 0; t < b && guard < 400; guard++) {
		const m = bostonMinute(t);
		if (m >= NIGHT_START && m < NIGHT_END) {
			const end = Math.min(b, t + (NIGHT_END - m) * 60_000);
			paused += (end - t) / 60_000;
			t = end;
		} else {
			t += (((NIGHT_START - m + 1440) % 1440) || 1440) * 60_000;
		}
	}
	return paused;
}

/** Minutes of the delivery window a shipment has used by `when`: the night pause doesn't count. */
export function activeMinutes(sh: { acceptedAt: number }, when: number): number {
	return Math.max(0, (when - sh.acceptedAt) / 60_000 - nightMinutes(sh.acceptedAt, when));
}

/** What a shipment pays if it is delivered `minutes` after it was accepted. */
export function payAt(s: GameState, sh: Shipment, minutes: number, stamps?: Set<string>) {
	const routes = [...new Set(sh.lots.flatMap((l) => l.legs.map((g) => g.routeId)))];
	const spec = CARGO[sh.contract.kind];
	const floor = payFloor(s.upgrades.insurance);
	const tf = timeFactor(minutes, sh.window, onTimeBonus(s.upgrades.telegraph), floor, spec.decay);
	const local = stamps && (stamps.has(sh.contract.from) || stamps.has(sh.contract.to)) ? 0.1 : 0;
	const trust = sh.contract.client ? trustBonus(s.clients[sh.contract.client]?.trust ?? 0) : 0;
	const cracks = (1 - crackShare(s.upgrades.porters)) ** (sh.cracks ?? 0);
	const onTime = minutes <= sh.window;
	let pay = basePay(sh.contract, s.tier) * tf * (1 + repBonus(s, routes) + local + trust) * sh.payMul * cracks;
	if (!onTime && s.upgrades.insurance) pay += sh.tariff * refundShare(s.upgrades.insurance) * (minutes > 2 * sh.window ? 1 : 0);
	return { pay: Math.round(pay), minutes, routes, onTime };
}

function maybeComplete(s: GameState, ctx: Ctx, sh: Shipment) {
	if (sh.status !== 'active' || !sh.lots.every((l) => l.state === 'delivered')) return;
	const when = Math.max(...sh.lots.map((l) => l.deliveredAt ?? ctx.now));
	const { pay, minutes, routes, onTime } = payout(s, ctx, sh, when);
	sh.status = 'delivered';
	sh.payout = pay;
	sh.deliveredAt = when;
	sh.onTime = onTime;
	s.cash += pay;
	for (const r of routes) {
		if (r === WALK) continue;
		s.rep[r] = Math.max(0, (s.rep[r] ?? 0) + (onTime ? 1 : minutes > 2 * sh.window ? -1 : 0));
	}
	const c = sh.contract.client;
	if (c) {
		const rec = (s.clients[c] ??= { trust: 0, delivered: 0 });
		rec.delivered++;
		rec.trust = Math.max(0, Math.min(10, rec.trust + (onTime ? 1 : minutes > 2 * sh.window ? -2 : -1)));
	}
	s.ledger.push({
		contractId: sh.contract.id,
		day: sh.contract.day,
		kind: sh.contract.kind,
		payout: pay,
		tariff: sh.tariff,
		minutes: Math.round(minutes),
		onTime,
		routes,
		to: sh.contract.to,
		transfers: Math.max(...sh.lots.map((l) => l.legs.length - 1)),
		client: c,
		rescue: sh.contract.rescue
	});
	const est = sh.lots.some((l) => l.estimated) ? ' (dispatcher’s estimate)' : '';
	const who = c ? ` for ${clientById(c)?.name}` : '';
	log(
		s,
		ctx,
		onTime ? 'good' : 'warn',
		`${cap(sh.contract.goods)} delivered to ${name(ctx, sh.contract.to)}${who} in ${Math.round(minutes)} min${est}. Paid $${pay}${onTime ? ', on time' : ', late'}.`,
		sh.id
	);
}
const cap = (t: string) => t.charAt(0).toUpperCase() + t.slice(1);

function afterChange(s: GameState, ctx: Ctx) {
	// Tiers only ever go up.
	const reached = tierReached(progressOf(s));
	while (s.tier < reached) {
		s.tier++;
		log(s, ctx, 'good', `New charter: ${TIERS[s.tier].name}. ${TIERS[s.tier].rule}`);
	}
	// Daily objectives pay out as soon as they are met.
	const day = dayOf(ctx.now);
	for (const o of objectivesFor(day, s.tier)) {
		const key = `${day}:${o.id}`;
		if (s.objectivesDone.includes(key) || !objectiveMet(s, o.id, day)) continue;
		s.objectivesDone.push(key);
		s.cash += o.reward;
		log(s, ctx, 'good', `Objective met: ${o.text}. Bonus $${o.reward}.`);
	}
	if (s.objectivesDone.length > 60) s.objectivesDone = s.objectivesDone.slice(-60);
}

// ---------- service day, objectives, weekly ledger ----------

/** Boston service day: trains after midnight still belong to yesterday until 3 am. */
export function dayOf(now: number): string {
	const d = new Date(now - 3 * 3600_000);
	const parts = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/New_York', year: 'numeric', month: '2-digit', day: '2-digit' }).format(d);
	return parts; // en-CA formats as YYYY-MM-DD
}

function hash(str: string): number {
	let h = 2166136261;
	for (let i = 0; i < str.length; i++) h = Math.imul(h ^ str.charCodeAt(i), 16777619);
	return h >>> 0;
}

/** Three objectives a day, the same for every company at the same tier. */
export function objectivesFor(day: string, tier: number) {
	const pool = OBJECTIVES.filter((o) => o.minTier <= tier);
	const out: typeof OBJECTIVES = [];
	let h = hash(`obj|${day}`);
	while (out.length < 3 && out.length < pool.length) {
		const o = pool[h % pool.length];
		if (!out.includes(o)) out.push(o);
		h = Math.imul(h ^ (h >>> 13), 2654435761) >>> 0;
	}
	return out;
}

export function objectiveMet(s: GameState, id: string, day: string): boolean {
	const today = s.ledger.filter((l) => l.day === day);
	switch (id) {
		case 'ontime2':
			return today.filter((l) => l.onTime && l.kind !== 'mail').length >= 2;
		case 'nochange':
			return today.some((l) => l.transfers === 0 && l.kind !== 'mail');
		case 'lines3':
			return new Set(today.flatMap((l) => l.routes.filter((r) => r !== WALK))).size >= 3;
		case 'profit150':
			return today.reduce((a, l) => a + l.payout - l.tariff, 0) >= 150;
		case 'newstation': {
			const before = new Set(s.ledger.filter((l) => l.day < day).map((l) => l.to));
			return today.some((l) => l.to && !before.has(l.to));
		}
		case 'heavy':
			return today.some((l) => l.kind === 'heavy');
		case 'fresh':
			return today.some((l) => l.kind === 'perishables' && l.onTime);
		case 'commuter':
			return today.some((l) => l.routes.some((r) => r.startsWith('CR-')));
		case 'rescue':
			return today.some((l) => l.rescue);
	}
	return false;
}

export function weekProfit(s: GameState, day: string): number {
	const w = weekOf(day);
	return s.ledger.filter((l) => weekOf(l.day) === w).reduce((a, l) => a + l.payout - l.tariff, 0);
}

// ---------- the reducer ----------

export class GameError extends Error {}

export function settle(prev: GameState, ev: GameEvent, ctx: Ctx): GameState {
	const s: GameState = prev.v === ENGINE_VERSION ? structuredClone(prev) : migrate(structuredClone(prev), ctx.now);
	switch (ev.type) {
		case 'accept': {
			const c = ev.contract;
			const active = s.shipments.filter((x) => x.status === 'active' && x.contract.kind !== 'mail').length;
			if (kindTier(c.kind) > s.tier) throw new GameError(`${CARGO[c.kind].label} needs the ${TIERS[kindTier(c.kind)].name} charter.`);
			if (active >= slots(s.upgrades.depot)) throw new GameError('Your depot is full. Deliver something or expand the depot.');
			if (s.taken.includes(c.id)) throw new GameError('That contract is already taken.');
			if (c.hours) {
				const { hour } = bostonClock(ctx.now);
				if (hour < c.hours[0] || hour >= c.hours[1]) throw new GameError(`This job can only start between ${fmtHour(c.hours[0])} and ${fmtHour(c.hours[1])}.`);
			}
			const tariff = ev.option.tariff;
			if (s.cash < tariff) throw new GameError(`You need $${tariff} for the freight tariff.`);
			s.cash -= tariff;
			s.taken.push(c.id);
			if (s.taken.length > 200) s.taken = s.taken.slice(-200);
			startShipment(s, ctx, c, ev.option, tariff, conditions(ctx.now, ev.alerts ?? []));
			log(s, ctx, 'info', `Took ${c.crates} ${c.goods}: ${name(ctx, c.from)} to ${name(ctx, c.to)}. Tariff $${tariff}.`, `S${s.seq}`);
			break;
		}
		case 'reroute': {
			const sh = s.shipments.find((x) => x.id === ev.shipmentId);
			if (!sh || sh.status !== 'active') break;
			if (!reroute(s, ctx, sh, new Set(ev.avoidRoutes), new Set())) throw new GameError('No other way round right now. Wait it out.');
			break;
		}
		case 'buy': {
			const k = ev.upgrade;
			const lvl = s.upgrades[k];
			if (upgradeTier(k) > s.tier) throw new GameError(`${UPGRADES[k].name} come with the ${TIERS[upgradeTier(k)].name} charter.`);
			if (lvl >= UPGRADES[k].max) throw new GameError('Already at the top level.');
			const cost = upgradeCost(k, lvl);
			if (s.cash < cost) throw new GameError(`You need $${cost}.`);
			s.cash -= cost;
			s.upgrades[k] = lvl + 1;
			log(s, ctx, 'good', `${UPGRADES[k].name} upgraded to level ${lvl + 1}.`);
			break;
		}
		case 'charter':
			if (!s.upgrades.charters) throw new GameError('Buy a charter first.');
			s.charterLine = ev.routeId;
			log(s, ctx, 'info', `Chartered space on the ${routeName(ctx.net, ev.routeId)}.`);
			break;
		case 'rules':
			if (s.tier < 5) throw new GameError('Dispatcher rules come with the Dispatcher rules charter.');
			s.rules = { ...ev.rules };
			log(s, ctx, 'info', 'Dispatcher rules updated.');
			break;
		case 'sign-mail': {
			if (s.mail.length >= mailSlots(s)) throw new GameError(s.tier < 4 ? 'Mail routes come with the Mail routes charter.' : 'Expand the depot to run more mail routes.');
			if (s.mail.some((m) => m.id === ev.offer.id)) throw new GameError('You already run that route.');
			if (s.cash < MAIL_SIGNING_FEE) throw new GameError(`Signing costs $${MAIL_SIGNING_FEE}.`);
			s.cash -= MAIL_SIGNING_FEE;
			s.mail.push({ ...ev.offer, nextAt: ctx.now, runs: 0 });
			log(s, ctx, 'good', `Signed the mail route ${name(ctx, ev.offer.from)} to ${name(ctx, ev.offer.to)}, every ${Math.round(ev.offer.everyMin / 60)} hours.`);
			break;
		}
		case 'drop-mail':
			s.mail = s.mail.filter((m) => m.id !== ev.id);
			break;
		case 'catchup':
			catchUp(s, ctx);
			break;
		case 'tick':
			tick(s, ev.vehicles, ev.alerts, ctx);
			break;
	}
	afterChange(s, ctx);
	return s;
}

function fmtHour(h: number) {
	return h === 0 ? 'midnight' : h < 12 ? `${h} am` : h === 12 ? 'noon' : `${h - 12} pm`;
}

function startShipment(s: GameState, ctx: Ctx, c: Contract, option: RouteOption, tariff: number, conds: Condition[]) {
	const m = combine(conds);
	let window = c.windowMin * m.windowMul;
	if (c.kind === 'perishables' || c.kind === 'vip') window *= 1 + 0.2 * s.upgrades.cold;
	if (c.client && (s.clients[c.client]?.trust ?? 0) >= 6) window *= 1.1;
	const id = `S${++s.seq}`;
	s.shipments.unshift({
		id,
		contract: c,
		acceptedAt: ctx.now,
		tariff,
		window: Math.round(window),
		payMul: c.kind === 'mainline' || c.kind === 'mail' ? Math.min(m.payMul, 1.2) : m.payMul,
		status: 'active',
		lots: [{ id: `${id}.1`, crates: c.crates, legs: option.legs, leg: 0, at: c.from, state: 'waiting', readyAt: ctx.now }]
	});
	if (s.shipments.length > 60) {
		// Keep every active shipment and the 40 most recent finished ones.
		const act = s.shipments.filter((x) => x.status === 'active');
		const done = s.shipments.filter((x) => x.status !== 'active').slice(0, 40);
		s.shipments = [...act, ...done].sort((a, b) => b.acceptedAt - a.acceptedAt);
	}
	return id;
}

function reroute(s: GameState, ctx: Ctx, sh: Shipment, avoidRoutes: Set<string>, noHandling: Set<string>, auto = false): boolean {
	let extra = 0;
	let changed = 0;
	for (const lot of sh.lots) {
		if (lot.state !== 'waiting' && lot.state !== 'handling') continue;
		const target = sh.contract.via && !lot.legs.slice(0, lot.leg).some((l) => l.to === sh.contract.via) && lot.at !== sh.contract.via ? sh.contract.via : sh.contract.to;
		const nh = new Set(noHandling);
		nh.delete(lot.at);
		let legs = plan(ctx.net, graphFor(s, ctx), lot.at, target, { avoidRoutes, noHandling: nh, handlingMinutes: handlingMinutes(s.upgrades.porters) });
		if (legs && target !== sh.contract.to) {
			const rest = plan(ctx.net, graphFor(s, ctx), target, sh.contract.to, { avoidRoutes, noHandling: nh });
			legs = rest ? [...legs, ...rest] : null;
		}
		if (!legs) continue;
		extra += Math.round(tariffFor(ctx.net, legs, { charterLine: s.charterLine, charterLevel: s.upgrades.charters }) * 0.5);
		lot.legs = legs;
		lot.leg = 0;
		changed++;
	}
	if (!changed) return false;
	s.cash -= extra;
	sh.tariff += extra;
	sh.stranded = undefined;
	log(s, ctx, 'info', `${auto ? 'Dispatcher rerouted' : 'Rerouted'} ${sh.contract.goods}. Extra tariff $${extra}.`, sh.id);
	return true;
}

function tick(s: GameState, vehicles: VehicleView[], alerts: AlertView[], ctx: Ctx) {
	if (ctx.now - s.lastTick > 4 * 60_000) catchUp(s, ctx);
	elevatorOutCache = new Set(alerts.filter((a) => a.effect === 'ELEVATOR_CLOSURE').flatMap((a) => a.stops));
	spawnMail(s, ctx, alerts);
	const byId = new Map(vehicles.map((v) => [v.id, v]));
	const byIdRecord = Object.fromEntries(byId);
	const loaded = new Map<string, number>();
	const conds = combine(conditions(ctx.now, alerts));
	const rulesOn = s.tier >= 5;

	for (const sh of s.shipments) {
		if (sh.status !== 'active') continue;
		let strandedBy: string | undefined;
		const heavy = sh.contract.kind === 'heavy';
		for (const lot of [...sh.lots]) {
			if (lot.state === 'handling' && ctx.now >= lot.readyAt) lot.state = 'waiting';
			if (lot.state === 'waiting') {
				const leg = lot.legs[lot.leg];
				if (leg.routeId === WALK) {
					lot.state = 'riding';
					lot.vehicleId = 'cart';
					lot.vehicleLabel = 'cart';
					lot.boardedAt = ctx.now;
					lot.rideMinutes = leg.minutes;
					log(s, ctx, 'info', `Porters wheel ${lot.crates} crates from ${name(ctx, lot.at)} to ${name(ctx, leg.to)}.`, sh.id);
					continue;
				}
				const block = legBlocked(leg, alerts);
				if (block) {
					if (block.effect === 'SHUTTLE' && s.upgrades.wagons > 0) {
						lot.state = 'riding';
						lot.vehicleId = 'cart';
						lot.vehicleLabel = 'wagon';
						lot.boardedAt = ctx.now;
						lot.rideMinutes = Math.round(leg.minutes * 1.6 + 5);
						log(s, ctx, 'info', `A wagon takes ${lot.crates} crates past the shuttle gap toward ${name(ctx, leg.to)}.`, sh.id);
						continue;
					}
					if (rulesOn && s.rules.reroute && reroute(s, ctx, sh, new Set(block.routes), new Set(), true)) continue;
					strandedBy = `${routeName(ctx.net, leg.routeId)}: ${block.short}`;
					continue;
				}
				if (heavy && !s.upgrades.hoist) {
					if (elevatorOut(lot.at, alerts)) {
						strandedBy = `Elevator out at ${name(ctx, lot.at)}; heavy freight can’t be loaded there`;
						continue;
					}
					// Rule: before leaving, steer clear of changes at stations whose elevator has since failed.
					if (rulesOn && s.rules.liftOut) {
						const changes = lot.legs.slice(lot.leg, -1).map((l) => l.to);
						const bad = changes.filter((x) => elevatorOut(x, alerts));
						if (bad.length && reroute(s, ctx, sh, new Set(), new Set(bad), true)) continue;
					}
				}
				const cap = Math.floor(
					(capacity(s.upgrades.porters) + (s.charterLine === leg.routeId ? 3 * s.upgrades.charters : 0)) * conds.capacityMul
				);
				const v = vehicles.find((x) => {
					if (!boardable(x, leg, lot.at)) return false;
					if (rulesOn && s.rules.crowdLimit !== null) {
						const p = crowdPct(x);
						if (p !== null && p > s.rules.crowdLimit) return false;
					}
					return (loaded.get(x.id) ?? 0) < Math.max(1, Math.floor(cap * crowdFactor(x)));
				});
				if (!v) continue;
				const room = Math.max(1, Math.floor(cap * crowdFactor(v))) - (loaded.get(v.id) ?? 0);
				if (lot.crates > room) {
					const rest: Lot = { ...structuredClone(lot), id: `${lot.id}.${sh.lots.length + 1}`, crates: lot.crates - room };
					lot.crates = room;
					sh.lots.push(rest);
				}
				loaded.set(v.id, (loaded.get(v.id) ?? 0) + lot.crates);
				lot.state = 'riding';
				lot.vehicleId = v.id;
				lot.vehicleLabel = v.label;
				lot.boardedAt = ctx.now;
				log(s, ctx, 'info', `${lot.crates} crates loaded on ${routeName(ctx.net, v.routeId)} ${v.label} at ${name(ctx, lot.at)}.`, sh.id);
			} else if (lot.state === 'riding') {
				const leg = lot.legs[lot.leg];
				if (lot.vehicleId === 'cart') {
					if (ctx.now >= (lot.boardedAt ?? 0) + (lot.rideMinutes ?? leg.minutes) * 60_000) finishLeg(s, ctx, sh, lot, ctx.now);
					continue;
				}
				const v = lot.vehicleId ? byId.get(lot.vehicleId) : undefined;
				if (v && reached(v, leg, leg.to)) finishLeg(s, ctx, sh, lot, ctx.now);
				else if (!v && lot.boardedAt && ctx.now - lot.boardedAt > (leg.minutes + 3) * 60_000) {
					finishLeg(s, ctx, sh, lot, lot.boardedAt + leg.minutes * 60_000, true);
				}
			}
		}
		if (strandedBy && sh.stranded !== strandedBy) log(s, ctx, 'bad', `${cap(sh.contract.goods)} held: ${strandedBy}. Reroute or wait.`, sh.id);
		sh.stranded = strandedBy;
		maybeComplete(s, ctx, sh);
		checkTrack(s, ctx, sh, byIdRecord, alerts);
	}
	s.lastTick = ctx.now;
}

/** Mail routes start a run every few hours during service, even while you are away. */
function spawnMail(s: GameState, ctx: Ctx, alerts: AlertView[] = []) {
	for (const m of s.mail) {
		let guard = 0;
		while (m.nextAt <= ctx.now && guard++ < 4) {
			const at = m.nextAt;
			m.nextAt += m.everyMin * 60_000;
			const { hour } = bostonClock(at);
			if (hour >= 1 && hour < 6) continue; // no mail while the subway sleeps
			if (ctx.now - at > 12 * 3600_000) continue; // don't invent a day's worth of runs
			const legs = plan(ctx.net, graphFor(s, ctx), m.from, m.to, { handlingMinutes: handlingMinutes(s.upgrades.porters) });
			if (!legs) continue;
			const opt = makeOption(ctx.net, legs, { charterLine: s.charterLine, charterLevel: s.upgrades.charters, alerts });
			const best = estimateMinutes(legs, 4);
			const run = ++m.runs;
			const c: Contract = {
				id: `mail:${m.id}:${run}`,
				day: dayOf(at),
				kind: 'mail',
				goods: 'mail sacks',
				crates: m.crates,
				from: m.from,
				to: m.to,
				km: kmBetween(ctx.net, m.from, m.to),
				bestMin: best,
				windowMin: Math.round(best * CARGO.mail.window + 4),
				rate: m.rate,
				client: 'post'
			};
			s.cash -= opt.tariff;
			const id = startShipment(s, { ...ctx, now: at }, c, opt, opt.tariff, []);
			log(s, ctx, 'info', `Mail run ${run} leaves ${name(ctx, m.from)} for ${name(ctx, m.to)}.`, id);
		}
	}
}

/** After time away, advance anything we could not watch using typical waits and run times. */
function catchUp(s: GameState, ctx: Ctx) {
	const handling = handlingMinutes(s.upgrades.porters);
	spawnMail(s, ctx);
	for (const sh of s.shipments) {
		if (sh.status !== 'active' || sh.stranded) continue;
		for (const lot of sh.lots) {
			let t = Math.max(s.lastTick, sh.acceptedAt, lot.state === 'handling' ? lot.readyAt : 0);
			let guard = 0;
			while (lot.state !== 'delivered' && guard++ < 20) {
				const leg = lot.legs[lot.leg];
				let done: number;
				if (lot.state === 'riding') done = (lot.boardedAt ?? t) + (lot.rideMinutes ?? leg.minutes) * 60_000;
				else done = afterNight(t) + (WAIT[leg.mode] + leg.minutes) * 60_000;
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

export function routeOptionsFor(
	s: GameState,
	ctx: Ctx,
	from: string,
	to: string,
	alerts: AlertView[] = [],
	kind?: CargoKind,
	via?: string
): RouteOption[] {
	const avoidRoutes = new Set<string>();
	const avoidStops = new Map<string, Set<string>>();
	for (const a of alerts) {
		if (a.lifecycle === 'UPCOMING' && s.upgrades.telegraph < 2) continue;
		if (!['SUSPENSION', 'SHUTTLE'].includes(a.effect)) continue;
		if (a.effect === 'SHUTTLE' && s.upgrades.wagons > 0) continue; // wagons bridge shuttle gaps
		if (!a.stops.length) a.routes.forEach((r) => avoidRoutes.add(r));
		else for (const r of a.routes) a.stops.forEach((x) => (avoidStops.get(r) ?? avoidStops.set(r, new Set()).get(r)!).add(x));
	}
	const noHandling = new Set<string>();
	for (const a of alerts) {
		if (a.lifecycle === 'UPCOMING') continue;
		if (a.effect === 'STATION_CLOSURE' || a.effect === 'STOP_CLOSURE') a.stops.forEach((x) => noHandling.add(x));
		if (kind === 'heavy' && !s.upgrades.hoist && a.effect === 'ELEVATOR_CLOSURE') a.stops.forEach((x) => noHandling.add(x));
	}
	noHandling.delete(from);
	const riskAlerts = alerts.filter((a) => a.lifecycle !== 'UPCOMING' || s.upgrades.telegraph >= 2);
	const o: PlanOptions & { charterLine: string | null; charterLevel: number; alerts: AlertView[] } = {
		avoidRoutes,
		avoidStops,
		noHandling,
		handlingMinutes: handlingMinutes(s.upgrades.porters),
		charterLine: s.charterLine,
		charterLevel: s.upgrades.charters,
		alerts: riskAlerts
	};
	const g = graphFor(s, ctx);
	if (!via) return options(ctx.net, g, from, to, o);
	// Two-stop jobs: combine the ways to the first drop with the ways on from it.
	const first = options(ctx.net, g, from, via, o);
	const second = options(ctx.net, g, via, to, { ...o, noHandling: new Set([...noHandling].filter((x) => x !== via)) });
	const combos = first.flatMap((a) => second.map((b) => makeOption(ctx.net, [...a.legs, ...b.legs], { ...o })));
	return choose(combos);
}

export function optionsForContract(s: GameState, ctx: Ctx, c: Contract, alerts: AlertView[] = []) {
	return routeOptionsFor(s, ctx, c.from, c.to, alerts, c.kind, c.via);
}

export function etaMinutes(s: GameState, sh: Shipment, now: number): number {
	const handling = handlingMinutes(s.upgrades.porters);
	let worst = 0;
	for (const lot of sh.lots) {
		if (lot.state === 'delivered') continue;
		const remaining = lot.legs.slice(lot.leg);
		let m = estimateMinutes(remaining, handling);
		if (lot.state === 'riding' && lot.boardedAt)
			m -= WAIT[remaining[0].mode] + Math.min(lot.rideMinutes ?? remaining[0].minutes, (now - lot.boardedAt) / 60_000);
		if (lot.state === 'handling') m += Math.max(0, (lot.readyAt - now) / 60_000);
		worst = Math.max(worst, m);
	}
	return Math.max(0, Math.round(worst));
}

export function kmBetween(net: Network, a: string, b: string) {
	const x = net.stations[a],
		y = net.stations[b];
	return +haversineKm(x.lat, x.lon, y.lat, y.lon).toFixed(1);
}

// ---------- on track or not ----------

export type Track = 'ontrack' | 'close' | 'late' | 'stranded' | 'night';

export interface Projection {
	status: Track;
	etaMin: number; // central estimate, minutes from now until the last crate arrives
	lowMin: number; // the range the telegraph can vouch for
	highMin: number;
	spareMin: number; // window minus projected total; negative means over
	pay: number; // projected payout at the central estimate
	fullPay: number; // what it would pay on time
	live: boolean; // live train predictions were used
	/** Set while the trains are stopped for the night: the projection is from the morning restart. */
	resumesAt?: number;
}

/** How sure the estimate is: a wide band without a telegraph office, tighter with each level. */
export const etaSpread = (telegraph: number) => [0.35, 0.2, 0.15, 0.12, 0.1, 0.08][Math.min(5, telegraph)];

/**
 * Project the delivery from the live state: where each lot is, how much of its current leg is left,
 * the legs after it, handling at each change, and live arrival predictions when the telegraph has them.
 * `predicted` maps a lot id to the predicted arrival time (ms) of its train at the end of its current leg.
 */
export function projection(
	s: GameState,
	sh: Shipment,
	now: number,
	vehicles: Record<string, VehicleView> = {},
	predicted: Record<string, number> = {}
): Projection {
	const handling = handlingMinutes(s.upgrades.porters);
	let eta = 0;
	let live = false;
	for (const lot of sh.lots) {
		if (lot.state === 'delivered') continue;
		const legs = lot.legs.slice(lot.leg);
		const cur = legs[0];
		let m = 0;
		if (lot.state === 'riding') {
			const p = s.upgrades.telegraph >= 1 ? predicted[lot.id] : undefined;
			if (p) {
				m += Math.max(0, (p - now) / 60_000);
				live = true;
			} else if (lot.vehicleId === 'cart') {
				m += Math.max(0, (lot.rideMinutes ?? cur.minutes) - (now - (lot.boardedAt ?? now)) / 60_000);
			} else {
				const v = lot.vehicleId ? vehicles[lot.vehicleId] : undefined;
				const i = v?.stop ? cur.stops.indexOf(v.stop) : -1;
				const hops = cur.stops.length - 1;
				if (i >= 0 && hops > 0) m += (cur.minutes * (hops - i + (v!.status === 'STOPPED_AT' ? 0 : 0.5))) / hops;
				else m += Math.max(0, cur.minutes - (now - (lot.boardedAt ?? now)) / 60_000);
			}
		} else {
			if (lot.state === 'handling') m += Math.max(0, (lot.readyAt - now) / 60_000);
			m += WAIT[cur.mode] + cur.minutes;
		}
		legs.slice(1).forEach((l) => (m += handling + WAIT[l.mode] + l.minutes));
		eta = Math.max(eta, m);
	}
	const elapsed = activeMinutes(sh, now);
	const spread = etaSpread(s.upgrades.telegraph) * (live ? 0.6 : 1);
	const spare = sh.window - (elapsed + eta);
	// Night: the clock is paused, or about to be and the cargo's next train has stopped running.
	const m = bostonMinute(now);
	const waitingOn = new Set(sh.lots.filter((l) => l.state === 'waiting' || l.state === 'handling').map((l) => l.legs[l.leg].routeId));
	const anyVehicles = Object.keys(vehicles).length > 0;
	const lastGone =
		m >= LAST_TRAINS &&
		m < NIGHT_START &&
		anyVehicles &&
		waitingOn.size > 0 &&
		[...waitingOn].every((r) => r !== WALK && !Object.values(vehicles).some((v) => v.routeId === r));
	const night = isNight(now) || lastGone;
	const status: Track = sh.stranded ? 'stranded' : night ? 'night' : spare < 0 ? 'late' : spare < 0.1 * sh.window ? 'close' : 'ontrack';
	return {
		status,
		etaMin: Math.round(eta),
		lowMin: Math.max(0, Math.round(eta * (1 - spread))),
		highMin: Math.round(eta * (1 + spread) + 0.5),
		spareMin: Math.round(spare),
		pay: payAt(s, sh, elapsed + eta).pay,
		fullPay: payAt(s, sh, Math.min(elapsed, sh.window)).pay,
		live,
		...(night ? { resumesAt: afterNight(isNight(now) ? now : now + (NIGHT_START - m) * 60_000) } : {})
	};
}

/** One sentence for the card and the map label. Colour is added by the page, never alone. */
export function trackWords(p: Projection): string {
	switch (p.status) {
		case 'stranded':
			return 'Held up: it will be late unless it moves soon';
		case 'night': {
			const then = p.spareMin >= 0 ? `then about ${p.spareMin} min to spare` : `then it runs about ${Math.abs(p.spareMin)} min over, for about $${p.pay}`;
			return `The trains have stopped for the night. The delivery clock is paused until 5:30 am; ${then}`;
		}
		case 'late':
			return `Running late, about ${Math.abs(p.spareMin)} min over: pay drops to about $${p.pay}`;
		case 'close':
			return `Cutting it close, about ${Math.max(0, p.spareMin)} min to spare`;
		default:
			return `On track, about ${p.spareMin} min to spare`;
	}
}

function checkTrack(s: GameState, ctx: Ctx, sh: Shipment, vehicles: Record<string, VehicleView>, alerts: AlertView[]) {
	if (sh.status !== 'active') return;
	const p = projection(s, sh, ctx.now, vehicles);
	const was = sh.track;
	sh.track = p.status;
	if (p.status === 'night' && was !== 'night') {
		log(s, ctx, 'info', `${cap(sh.contract.goods)} for ${name(ctx, sh.contract.to)} is held overnight. The delivery clock pauses until 5:30 am.`, sh.id);
		return;
	}
	if (p.status !== 'late' || was === 'late') return;
	let tip = '';
	const lot = sh.lots.find((l) => l.state === 'waiting' || l.state === 'handling');
	if (lot) {
		const opts = routeOptionsFor(s, ctx, lot.at, sh.contract.to, alerts, sh.contract.kind);
		const best = opts.length ? Math.min(...opts.map((o) => o.minutes)) : Infinity;
		const current = estimateMinutes(lot.legs.slice(lot.leg), handlingMinutes(s.upgrades.porters));
		if (best < current - 3) tip = ` A different way from ${name(ctx, lot.at)} saves about ${Math.round(current - best)} min: consider a reroute.`;
	}
	log(s, ctx, 'warn', `${cap(sh.contract.goods)} for ${name(ctx, sh.contract.to)} is running late, about ${Math.abs(p.spareMin)} min over. Pay drops to about $${p.pay}.${tip}`, sh.id);
}

// ---------- where is my cargo ----------

export interface LotWhere {
	text: string; // plain words: "Aboard Orange Line train 1468, between Jackson Square and Stony Brook"
	next: string | null; // next stop name while riding
	stopsLeft: number; // stops until this lot leaves its train
	stations: string[]; // the whole route, station ids in order
	index: number; // position along `stations`; .5 means between two
	follow: { vehicle?: string; station?: string };
}

/** Describe where one lot is, using live vehicle positions when it rides a train. */
export function whereIs(net: Network, sh: Shipment, lot: Lot, vehicles: Record<string, VehicleView>, now: number): LotWhere {
	const stations: string[] = [];
	for (const l of lot.legs) for (const st of l.stops) if (stations[stations.length - 1] !== st) stations.push(st);
	const nm = (id: string | null | undefined) => (id ? net.stations[id]?.name ?? id : 'an unknown stop');
	const leg = lot.legs[Math.min(lot.leg, lot.legs.length - 1)];
	const base = lot.legs.slice(0, lot.leg).reduce((n, l) => n + l.stops.length - 1, 0);
	if (lot.state === 'delivered') {
		return { text: `Delivered to ${nm(sh.contract.to)}${lot.estimated ? ' (estimated)' : ''}`, next: null, stopsLeft: 0, stations, index: stations.length - 1, follow: { station: sh.contract.to } };
	}
	if (lot.state === 'waiting' || lot.state === 'handling') {
		const what = lot.state === 'handling' ? `Changing trains at ${nm(lot.at)}, ready in ${Math.max(0, Math.ceil((lot.readyAt - now) / 60_000))} min` : `On the platform at ${nm(lot.at)}, waiting for the next ${routeName(net, leg.routeId)} toward ${nm(leg.to)}`;
		return { text: what, next: null, stopsLeft: leg.stops.length - 1, stations, index: base, follow: { station: lot.at } };
	}
	// Riding.
	if (lot.vehicleId === 'cart') {
		const frac = Math.min(1, (now - (lot.boardedAt ?? now)) / 60_000 / Math.max(1, lot.rideMinutes ?? leg.minutes));
		return {
			text: `On a ${lot.vehicleLabel ?? 'cart'} from ${nm(leg.from)} to ${nm(leg.to)}, about ${Math.round(frac * 100)}% of the way`,
			next: nm(leg.to),
			stopsLeft: 1,
			stations,
			index: base + Math.min(0.9, frac) * (leg.stops.length - 1),
			follow: { station: leg.to }
		};
	}
	const v = lot.vehicleId ? vehicles[lot.vehicleId] : undefined;
	const train = `${routeName(net, leg.routeId)} ${lot.vehicleLabel ?? ''}`.trim();
	if (!v || !v.stop) {
		return { text: `Aboard ${train}, which has stopped reporting its position`, next: nm(leg.to), stopsLeft: 0, stations, index: base + 0.5, follow: { vehicle: lot.vehicleId } };
	}
	const i = leg.stops.indexOf(v.stop);
	const pos = i < 0 ? 0 : i;
	let text: string;
	let index: number;
	if (v.status === 'STOPPED_AT') {
		text = `Aboard ${train}, stopped at ${nm(v.stop)}`;
		index = base + pos;
	} else {
		const prev = pos > 0 ? leg.stops[pos - 1] : v.prevStop;
		text = `Aboard ${train}, between ${nm(prev)} and ${nm(v.stop)}`;
		index = base + Math.max(0, pos - 0.5);
	}
	const left = Math.max(0, leg.stops.length - 1 - pos);
	return { text, next: nm(v.status === 'STOPPED_AT' ? leg.stops[pos + 1] ?? leg.to : v.stop), stopsLeft: left, stations, index, follow: { vehicle: v.id } };
}

export { tariffFor, TIERS };
