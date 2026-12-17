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
	modesFor,
	OBJECTIVES,
	OLD_TIER_TO_NEW,
	T,
	TIERS,
	tierReached,
	trustBonus,
	upgradeTier,
	levelTier,
	weekOf,
	type CargoKind,
	type Condition,
	type Progress,
	type UpgradeKey
} from './meta.ts';
import {
	BRANCH_HANDLING_MIN,
	BRANCH_PAY,
	BRANCH_TIER,
	branchCost,
	medalLines,
	medalReward,
	MEDAL_PAY,
	MEDAL_PAY_CAP,
	MILESTONES,
	totalUpkeep,
	type Branch,
	type MilestoneStats
} from './company.ts';
import {
	buildGraph,
	CAPACITY_MUL,
	choose,
	estimateMinutes,
	isBoatRoute,
	isBusRoute,
	makeOption,
	options,
	plan,
	tariffFor,
	PRIORITY_HANDLING,
	SERVICE,
	WAIT,
	WALK,
	type Service,
	type Weather,
	type Graph,
	type Leg,
	type PlanOptions,
	type RouteOption
} from './routing.ts';
export type { RouteOption, Leg, CargoKind, UpgradeKey, Service };
export { SERVICE };

/** Minutes to change trains for this shipment: priority loading and your own branch are quickest. */
export function changeMinutes(s: GameState, sh: { service?: Service }, station?: string): number {
	let m = handlingMinutes(s.upgrades.porters);
	if (sh.service === 'priority') m = Math.min(m, PRIORITY_HANDLING);
	if (station && hasBranch(s, station)) m = Math.min(m, BRANCH_HANDLING_MIN);
	return m;
}

export const ENGINE_VERSION = 5;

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
	/** A job created by something happening on the network right now. */
	event?: LiveEvent;
	/** Pay multiplier for special jobs (live events). */
	bonus?: number;
	/** Equipment the job needs before it can be taken. */
	needs?: { upgrade: UpgradeKey; level: number };
	/** Posted by one of your branch offices. */
	branch?: string;
}

export type LiveEventType = 'elevator' | 'shuttle' | 'crowd' | 'snow' | 'match' | 'delay';
export interface LiveEvent {
	type: LiveEventType;
	/** Plain words, shown on the job: "Elevator out at Kendall/MIT". */
	reason: string;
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
	/** Economy, standard or priority loading, chosen when the job was taken. */
	service?: Service;
	track?: Track; // last on-track status, so a slip to late is announced once
	cracks?: number; // fragile goods: transfers survived
	/** Minutes to spare over the trip, one point a minute: [minutes since it was taken, minutes to spare]. */
	margin?: [number, number][];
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
	from?: string;
	crates?: number;
	event?: LiveEventType;
	branch?: boolean;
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
	/** Branch offices, oldest first. */
	branches: Branch[];
	/** Every station the company has picked up from or delivered to. */
	served: string[];
	medals: { routeId: string; t: number }[];
	milestones: { id: string; t: number }[];
	/** The service day whose upkeep was last paid. */
	upkeepDay: string;
	/** The last service day the company did business (took a job, bought, signed or opened something). Rent is due only for those days. */
	businessDay?: string;
	/** Best weekly profit so far, for the company history. */
	bestWeek: number;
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
	/** 'timetable' for a boat placed from the published sailings rather than a reported position. */
	source?: 'timetable';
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
	trips?: string[];
}

export interface Ctx {
	net: Network;
	/** The rail graph every company starts with; graphFor() adds buses, boats and carts. */
	graph: Graph;
	now: number;
	stamps?: Set<string>;
	/** Routes not to plan on right now: ferries with no sailing left today (see feed.ferriesOff). */
	offRoutes?: string[];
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
	| { type: 'drop-mail'; id: string }
	| { type: 'open-branch'; station: string }
	| { type: 'close-branch'; station: string };

// ---------- tuning ----------

export const CARGO: Record<
	CargoKind,
	{ rate: number; window: number; crates: [number, number]; goods: string[]; label: string; decay: number }
> = {
	parcels: { rate: 1.6, window: 1.1, crates: [3, 8], goods: ['parcels', 'hat boxes', 'bolts of lace', 'printed handbills'], label: 'Parcels', decay: 2 },
	newspapers: { rate: 2.1, window: 1.05, crates: [4, 8], goods: ['bundles of morning papers', 'early editions'], label: 'Morning newspapers', decay: 1 },
	programmes: { rate: 2.0, window: 1.05, crates: [3, 6], goods: ['theatre programmes', 'opera librettos'], label: 'Evening programmes', decay: 1 },
	fragile: { rate: 2.3, window: 1.15, crates: [3, 6], goods: ['crates of glassware', 'apothecary bottles', 'lamp chimneys'], label: 'Fragile', decay: 2 },
	heavy: { rate: 2.0, window: 1.1, crates: [6, 10], goods: ['cast-iron stoves', 'typewriters', 'printing type', 'machine parts'], label: 'Heavy freight', decay: 2 },
	bulk: { rate: 0.9, window: 1.25, crates: [16, 28], goods: ['barrels of molasses', 'bolts of cloth', 'coal sacks', 'tea chests'], label: 'Bulk', decay: 2 },
	perishables: { rate: 2.4, window: 0.95, crates: [4, 8], goods: ['crates of cod', 'oysters on ice', 'cut flowers', 'fresh bread'], label: 'Perishables', decay: 1 },
	vip: { rate: 3.4, window: 0.85, crates: [1, 3], goods: ['a diamond brooch', 'signed contracts', 'a surgeon’s instruments'], label: 'VIP express', decay: 0.5 },
	multidrop: { rate: 2.0, window: 1.15, crates: [4, 8], goods: ['millinery orders', 'prescriptions', 'wedding invitations'], label: 'Two-stop parcels', decay: 2 },
	mainline: { rate: 1.3, window: 1.1, crates: [8, 14], goods: ['cranberries', 'shoe leather', 'granite blocks', 'woolens'], label: 'Mainline freight', decay: 2 },
	// Buses: a few small things in a hurry, and they keep a little value even when late.
	street: { rate: 2.2, window: 1.1, crates: [2, 4], goods: ['small parcels', 'bundles of newspapers', 'spools of thread', 'boxed spectacles'], label: 'Street parcels', decay: 1.5 },
	// Boats: big, slow loads on generous windows.
	harbor: {
		rate: 0.5,
		window: 1.15,
		crates: [16, 30],
		goods: ['barrels of salt cod', 'granite blocks', 'South Shore cranberries', 'coal sacks', 'oyster barrels'],
		label: 'Harbor freight',
		decay: 2.5
	},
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
/** Each level compounds 25% on the last, times the level number, so late levels are a real goal. */
export const upgradeCost = (k: UpgradeKey, lvl: number) => Math.round(UPGRADES[k].base * 1.25 ** lvl * (1 + lvl));
export const mailSlots = (s: GameState) => (s.tier >= T.mail ? 1 + Math.floor(s.upgrades.depot / 2) : 0);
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
		seq: 0,
		branches: [],
		served: [],
		medals: [],
		milestones: [],
		upkeepDay: '',
		bestWeek: 0
	};
}

/** Bring an older save up to date without losing anything the player earned. */
export function migrate(old: any, now: number): GameState {
	if (!old || typeof old !== 'object') return newGame(now);
	if (old.v === ENGINE_VERSION) return old as GameState;
	const fresh = newGame(now);
	let s: GameState;
	const notes: string[] = [];
	if ((old.v ?? 0) >= 3) {
		// Version 3 already had charters, rules, clients and mail: keep everything, add the long game.
		s = { ...fresh, ...old, v: ENGINE_VERSION, upgrades: { ...NO_UPGRADES, ...(old.upgrades ?? {}) } };
		if ((old.v ?? 0) < 5) {
			// Engine 5 slotted Street routes and Harbor into the charter ladder: keep every charter held,
			// and hand over the new ones it passes.
			const was = Math.max(0, Math.min(OLD_TIER_TO_NEW.length - 1, old.tier ?? 0));
			s.tier = OLD_TIER_TO_NEW[was];
			const gained = TIERS.filter((t, i) => i <= s.tier && (t.id === 'street' || t.id === 'harbor')).map((t) => t.name);
			if (gained.length) notes.push(`New charters come with it: ${gained.join(' and ')}.`);
		}
	} else {
		s = fresh;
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
	}
	s.branches = old.branches ?? [];
	s.medals = old.medals ?? [];
	s.milestones = old.milestones ?? [];
	s.upkeepDay = old.upkeepDay ?? '';
	s.bestWeek = old.bestWeek ?? 0;
	// Stations already served count toward line medals.
	s.served = old.served ?? [...new Set(s.ledger.flatMap((l) => [l.from, l.to].filter((x): x is string => !!x)))];
	s.log = [
		{ t: now, kind: 'info', text: ['The company ledger was brought up to the new edition. Nothing was lost.', ...notes].join(' ') },
		...(s.log ?? [])
	];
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
	const rescue = c.rescue ? (tier >= T.rescue ? 2.2 : 1.8) : 1;
	const drop = c.via ? 1.25 : 1;
	return ((c.rate * c.crates * Math.max(10, c.bestMin)) / 9) * rescue * drop * (c.bonus ?? 1);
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
	if (!r) return id;
	return r.mode === 'commuter' ? `${r.name} train` : r.mode === 'bus' ? `${r.name} bus` : r.name;
};
/** "Red Line 1854", "Route 28 bus 1702", "the 7:40 am Hingham/Hull Ferry". */
function vehicleWords(net: Network, v: VehicleView): string {
	if (v.source === 'timetable') return `the ${v.label} ${routeName(net, v.routeId)}`;
	return `${routeName(net, v.routeId)} ${v.label}`;
}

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

const graphCache = new WeakMap<Network, Map<string, Graph>>();
/**
 * The planning graph for this company: buses and boats once it holds their charters (only the boats
 * still sailing today), and cart links once it owns wagons.
 */
export function graphFor(s: GameState, ctx: Ctx): Graph {
	const r = walkRadius(s.upgrades.wagons);
	const modes = modesFor(s.tier);
	const off = modes.includes('ferry') ? [...(ctx.offRoutes ?? [])].sort() : [];
	if (!r && modes.length === 3) return ctx.graph;
	const key = `${r}|${modes.join()}|${off.join()}`;
	let m = graphCache.get(ctx.net);
	if (!m) graphCache.set(ctx.net, (m = new Map()));
	if (!m.has(key)) {
		if (m.size > 24) m.clear();
		m.set(key, buildGraph(ctx.net, { walkRadiusM: r, modes, offRoutes: off }));
	}
	return m.get(key)!;
}

/** Can this company book cargo on this mode? */
export function modeAllowed(s: GameState, mode: string): boolean {
	return mode === 'walk' || (modesFor(s.tier) as string[]).includes(mode);
}

/** Is it snowing on the network? Snow hits buses hardest. */
export function weatherOf(now: number, alerts: AlertView[]): Weather {
	return { snow: conditions(now, alerts).some((c) => c.id === 'snow') };
}

/** The kind of service a route id belongs to: rapid transit, Commuter Rail, ferry or bus. */
export function routeFamily(routeId: string): 'rapid' | 'commuter' | 'ferry' | 'bus' | null {
	if (routeId.startsWith('Boat-')) return 'ferry';
	if (routeId.startsWith('CR-')) return 'commuter';
	if (/^(Red|Orange|Blue|Mattapan|Green)/.test(routeId)) return 'rapid';
	if (/^\d+$/.test(routeId)) return 'bus'; // MBTA bus ids, the Silver Line's (741...) included
	return null;
}
const legFamily = (leg: Leg) => (leg.mode === 'subway' || leg.mode === 'light' ? 'rapid' : leg.mode);
/** The routes that may carry a leg: never a bus for a train leg (or the reverse), even in a save made before this rule. */
export function legAccepts(leg: Leg): Leg['accept'] {
	return leg.accept.filter((a) => {
		const f = routeFamily(a.routeId);
		return f === null || f === legFamily(leg);
	});
}

/** Does this vehicle run the leg, and if it is on a branch, the right branch? */
export function vehicleServes(v: VehicleView, leg: Leg): Leg['accept'][number] | null {
	const cands = legAccepts(leg).filter((a) => a.routeId === v.routeId && a.direction === v.direction);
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
		if (!a.routes.some((r) => legAccepts(leg).some((x) => x.routeId === r))) continue;
		if (a.effect === 'SUSPENSION' || a.effect === 'SHUTTLE') {
			if (!a.stops.length || a.stops.some((s) => leg.stops.includes(s))) return a;
		} else if (a.effect === 'STATION_CLOSURE' || a.effect === 'STOP_CLOSURE') {
			if (a.stops.includes(leg.from) || a.stops.includes(leg.to)) return a;
		} else if (a.effect === 'CANCELLATION' && leg.mode === 'ferry' && !a.trips?.length && !a.stops.length) {
			// Sailings cancelled for the day (wind, fog): the boat isn't coming.
			return a;
		} else if (a.effect === 'DETOUR' && leg.mode === 'bus') {
			// A detoured bus skips the stops on the detour: no loading or unloading there.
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
	let handling = changeMinutes(s, sh, lot.at);
	if (sh.service === 'economy') handling *= 2; // waits its turn at the freight door
	if (!hasBranch(s, lot.at) && sh.contract.kind === 'heavy' && elevatorOutCache.has(lot.at)) handling += hoistMinutes(s.upgrades.hoist);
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
// The subway and Commuter Rail stop for a few hours each night. Cargo can't move then, but the
// delivery clock keeps running: a job taken late is a gamble on making the last trains.
export const NIGHT_START = 60; // 1:00 am Boston: every line has stopped by now
export const NIGHT_END = 330; // 5:30 am: the first trains are running again
/** The last trains may already be gone before 1 am. */
export const LAST_TRAINS = 15; // 12:15 am

const bostonMinute = (t: number) => {
	const c = bostonClock(t);
	return c.hour * 60 + c.minute + (t % 60_000) / 60_000;
};

/**
 * When the night's service ends, in minutes after midnight: about 12:30 am, and about 1 am after
 * Friday and Saturday. An approximation: the network data doesn't carry each line's last train.
 */
export function endOfServiceMinute(t: number): number {
	const { weekday } = bostonClock(t);
	const m = bostonMinute(t);
	// After midnight the night belongs to the day before.
	const night = m < NIGHT_END ? (weekday + 6) % 7 : weekday;
	return night === 5 || night === 6 ? 60 : 30;
}

/** Has tonight's service ended (and not yet restarted) at `t`? */
export const serviceOver = (t: number) => {
	const m = bostonMinute(t);
	return m < NIGHT_END && m >= endOfServiceMinute(t);
};
/** Kept for callers that ask whether it's the dead of night. */
export const isNight = serviceOver;

/** The moment tonight's service ends, or `t` itself if it already has. */
export function serviceEnd(t: number): number {
	if (serviceOver(t)) return t;
	const m = bostonMinute(t);
	const end = endOfServiceMinute(t);
	return m < NIGHT_END ? t + (end - m) * 60_000 : t + (1440 - m + end) * 60_000;
}

/** When cargo can move again, if `t` falls after the last trains; otherwise `t`. */
export function afterNight(t: number): number {
	const m = bostonMinute(t);
	return serviceOver(t) ? t + (NIGHT_END - m) * 60_000 : t;
}

/** No longer subtracted from anything: the clock runs overnight. Kept for older callers. */
export function nightMinutes(_a: number, _b: number): number {
	return 0;
}

/** Minutes of the delivery window a shipment has used by `when`. The clock runs overnight. */
export function activeMinutes(sh: { acceptedAt: number }, when: number): number {
	return Math.max(0, (when - sh.acceptedAt) / 60_000);
}

/**
 * Last call: will a trip of `minutes`, starting now, finish before tonight's service ends?
 * Null when the end of service is more than three hours away.
 */
export function lastCall(now: number, minutes: number): { status: 'close' | 'miss'; minutesLeft: number } | null {
	const left = Math.round((serviceEnd(now) - now) / 60_000);
	if (left > 180) return null;
	if (minutes > left) return { status: 'miss', minutesLeft: left };
	if (minutes > left - 10) return { status: 'close', minutesLeft: left };
	return null;
}

/** "12:30 am" or "1 am": tonight's end of service, for messages. */
export function endOfServiceWords(t: number): string {
	return endOfServiceMinute(t) === 60 ? '1 am' : '12:30 am';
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
	const branch = (s.branches ?? []).some((b) => b.station === sh.contract.from || b.station === sh.contract.to) ? BRANCH_PAY : 0;
	const medals = medalBonus(s, routes);
	let pay = basePay(sh.contract, s.tier) * tf * (1 + repBonus(s, routes) + local + trust + branch + medals) * sh.payMul * cracks;
	if (!onTime && s.upgrades.insurance) pay += sh.tariff * refundShare(s.upgrades.insurance) * (minutes > 2 * sh.window ? 1 : 0);
	return { pay: Math.round(pay), minutes, routes, onTime };
}

/** Line medals pay a little extra on every job that rides those lines. */
export function medalBonus(s: GameState, routes: string[]): number {
	const won = new Set((s.medals ?? []).map((m) => m.routeId));
	return Math.min(MEDAL_PAY_CAP, routes.filter((r) => won.has(r)).length * MEDAL_PAY);
}

export const hasBranch = (s: GameState, station: string) => (s.branches ?? []).some((b) => b.station === station);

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
		rescue: sh.contract.rescue,
		from: sh.contract.from,
		crates: sh.contract.crates,
		event: sh.contract.event?.type,
		branch: sh.contract.branch ? true : undefined
	});
	const served = new Set(s.served);
	for (const x of [sh.contract.from, sh.contract.to, sh.contract.via]) if (x && !served.has(x)) s.served.push(x);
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

function afterChange(s: GameState, ctx: Ctx, changed = true) {
	payUpkeep(s, ctx);
	if (changed) {
		awardMedals(s, ctx);
		const wk = weekProfit(s, dayOf(ctx.now));
		if (wk > (s.bestWeek ?? 0)) s.bestWeek = wk;
		awardMilestones(s, ctx);
	}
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

/**
 * Branch rent is due for each service day the company did business; days away cost nothing, so a week off
 * never closes an office. A company that can't pay closes its newest branch.
 */
function payUpkeep(s: GameState, ctx: Ctx) {
	const day = dayOf(ctx.now);
	if (!s.branches.length) {
		s.upkeepDay = day;
		return;
	}
	if (!s.upkeepDay) s.upkeepDay = day;
	if (day <= s.upkeepDay) return;
	const ended = s.upkeepDay;
	s.upkeepDay = day;
	// Only the day that just ended can be owed: any days before it since the last rent were days away.
	if (!s.businessDay || s.businessDay < ended) return;
	const due = totalUpkeep(s.branches.length);
	s.cash -= due;
	log(s, ctx, 'info', `Branch rent paid: $${due} for ${s.branches.length} office${s.branches.length === 1 ? '' : 's'}.`);
	while (s.cash < 0 && s.branches.length) {
		const b = s.branches.pop()!;
		const back = Math.round(branchCost(s.branches.length) * 0.4);
		s.cash += back;
		log(s, ctx, 'bad', `The ${name(ctx, b.station)} branch closed: the rent couldn’t be paid. Its fittings sold for $${back}.`);
	}
}

const linesCache = new WeakMap<Network, ReturnType<typeof medalLines>>();
export function linesFor(net: Network) {
	let l = linesCache.get(net);
	if (!l) linesCache.set(net, (l = medalLines(net)));
	return l;
}

/** A line medal for serving every station on a line. */
function awardMedals(s: GameState, ctx: Ctx) {
	const served = new Set(s.served);
	const won = new Set(s.medals.map((m) => m.routeId));
	for (const l of linesFor(ctx.net)) {
		if (won.has(l.id) || !l.stations.every((x) => served.has(x))) continue;
		const reward = medalReward(l.stations.length);
		s.medals.push({ routeId: l.id, t: ctx.now });
		s.cash += reward;
		log(s, ctx, 'good', `Line medal: every station on the ${l.name} served. Bonus $${reward}, and jobs on the line pay ${Math.round(MEDAL_PAY * 100)}% more.`);
	}
}

export function milestoneStats(s: GameState, net: Network): MilestoneStats {
	const board = s.ledger.filter((l) => l.kind !== 'mail');
	const lines = linesFor(net);
	const city = lines.filter((l) => !l.commuter);
	const won = new Set(s.medals.map((m) => m.routeId));
	return {
		deliveries: board.length,
		crates: s.ledger.reduce((a, l) => a + (l.crates ?? 6), 0),
		onTime: board.filter((l) => l.onTime).length,
		mailRuns: s.ledger.length - board.length,
		rescues: s.ledger.filter((l) => l.rescue).length,
		events: s.ledger.filter((l) => l.event).length,
		branches: s.branches.length,
		medals: s.medals.length,
		cityMedals: city.filter((l) => won.has(l.id)).length,
		cityLines: city.length,
		allLines: lines.length,
		linesUsed: new Set(s.ledger.flatMap((l) => l.routes.filter((r) => r !== WALK))).size,
		commuterRuns: s.ledger.filter((l) => l.routes.some((r) => r.startsWith('CR-'))).length,
		bestWeek: s.bestWeek ?? 0,
		stationsServed: s.served.length
	};
}

function awardMilestones(s: GameState, ctx: Ctx) {
	const have = new Set(s.milestones.map((m) => m.id));
	if (have.size === MILESTONES.length) return;
	const x = milestoneStats(s, ctx.net);
	for (const m of MILESTONES) {
		if (have.has(m.id) || !m.met(x)) continue;
		s.milestones.push({ id: m.id, t: ctx.now });
		s.cash += m.reward;
		log(s, ctx, 'good', `Company history: ${m.text}.${m.reward ? ` Bonus $${m.reward}.` : ''}`);
	}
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
		case 'event':
			return today.some((l) => l.event);
		case 'branch':
			return today.some((l) => l.branch);
		case 'bus':
			return today.some((l) => l.routes.some(isBusRoute));
		case 'boat':
			return today.some((l) => l.routes.some(isBoatRoute));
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
	const before = `${s.ledger.length}|${s.served.length}|${s.branches.length}|${s.medals.length}`;
	if (ev.type !== 'tick' && ev.type !== 'catchup') s.businessDay = dayOf(ctx.now);
	switch (ev.type) {
		case 'accept': {
			const c = ev.contract;
			const active = s.shipments.filter((x) => x.status === 'active' && x.contract.kind !== 'mail').length;
			if (kindTier(c.kind) > s.tier) throw new GameError(`${CARGO[c.kind].label} needs the ${TIERS[kindTier(c.kind)].name} charter.`);
			const locked = ev.option.legs.find((l) => !modeAllowed(s, l.mode));
			if (locked) {
				const t = locked.mode === 'bus' ? TIERS[T.street] : TIERS[T.harbor];
				throw new GameError(`${locked.mode === 'bus' ? 'Buses' : 'Boats'} come with the ${t.name} charter.`);
			}
			if (active >= slots(s.upgrades.depot)) throw new GameError('Your depot is full. Deliver something or expand the depot.');
			if (s.taken.includes(c.id)) throw new GameError('That contract is already taken.');
			if (c.hours) {
				const { hour } = bostonClock(ctx.now);
				if (hour < c.hours[0] || hour >= c.hours[1]) throw new GameError(`This job can only start between ${fmtHour(c.hours[0])} and ${fmtHour(c.hours[1])}.`);
			}
			if (c.needs && s.upgrades[c.needs.upgrade] < c.needs.level)
				throw new GameError(`This job needs ${UPGRADES[c.needs.upgrade].name.toLowerCase()} at level ${c.needs.level}.`);
			if (c.branch && !hasBranch(s, c.branch)) throw new GameError('That job belongs to a branch you no longer run.');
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
			if (levelTier(k, lvl) > s.tier) throw new GameError(`Level ${lvl + 1} of ${UPGRADES[k].name} comes with the ${TIERS[levelTier(k, lvl)].name} charter.`);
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
			if (s.tier < T.rules) throw new GameError('Dispatcher rules come with the Dispatcher rules charter.');
			s.rules = { ...ev.rules };
			log(s, ctx, 'info', 'Dispatcher rules updated.');
			break;
		case 'sign-mail': {
			if (s.mail.length >= mailSlots(s)) throw new GameError(s.tier < T.mail ? 'Mail routes come with the Mail routes charter.' : 'Expand the depot to run more mail routes.');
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
		case 'open-branch': {
			const st = ctx.net.stations[ev.station];
			if (!st) throw new GameError('No such station.');
			if (s.tier < BRANCH_TIER) throw new GameError(`Branch offices come with the ${TIERS[BRANCH_TIER].name} charter.`);
			if (hasBranch(s, ev.station)) throw new GameError(`You already have a branch at ${st.name}.`);
			const cost = branchCost(s.branches.length);
			if (s.cash < cost) throw new GameError(`A branch costs $${cost}.`);
			s.cash -= cost;
			if (!s.branches.length) s.upkeepDay = dayOf(ctx.now);
			s.branches.push({ station: ev.station, openedAt: ctx.now, day: dayOf(ctx.now) });
			log(s, ctx, 'good', `Opened a branch office at ${st.name} for $${cost}. Upkeep is now $${totalUpkeep(s.branches.length)} a day.`);
			break;
		}
		case 'close-branch': {
			const i = s.branches.findIndex((b) => b.station === ev.station);
			if (i < 0) break;
			s.branches.splice(i, 1);
			log(s, ctx, 'info', `Closed the branch office at ${name(ctx, ev.station)}.`);
			break;
		}
		case 'catchup':
			catchUp(s, ctx);
			break;
		case 'tick':
			tick(s, ev.vehicles, ev.alerts, ctx);
			break;
	}
	// Medals, milestones and the best week only move when the ledger or the company does.
	const changed = ev.type !== 'tick' || before !== `${s.ledger.length}|${s.served.length}|${s.branches.length}|${s.medals.length}`;
	afterChange(s, ctx, changed);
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
		service: option.service ?? 'standard',
		status: 'active',
		// Economy cargo waits its turn at the freight door before it first boards.
		lots: [
			option.service === 'economy'
				? { id: `${id}.1`, crates: c.crates, legs: option.legs, leg: 0, at: c.from, state: 'handling', readyAt: ctx.now + changeMinutes(s, {}, c.from) * 60_000 }
				: { id: `${id}.1`, crates: c.crates, legs: option.legs, leg: 0, at: c.from, state: 'waiting', readyAt: ctx.now }
		]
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
	const rulesOn = s.tier >= T.rules;
	const shuttles = s.upgrades.wagons > 0 || s.tier >= T.street;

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
					if (block.effect === 'SHUTTLE' && shuttles) {
						// Wagons take the street; with the Street routes charter the shuttle buses carry it.
						const bus = s.upgrades.wagons === 0;
						lot.state = 'riding';
						lot.vehicleId = 'cart';
						lot.vehicleLabel = bus ? 'shuttle bus' : 'wagon';
						lot.boardedAt = ctx.now;
						lot.rideMinutes = Math.round(leg.minutes * (bus ? 1.8 : 1.6) + (bus ? 8 : 5));
						log(
							s,
							ctx,
							'info',
							bus
								? `${lot.crates} crates ride the shuttle buses past the closed track toward ${name(ctx, leg.to)}.`
								: `A wagon takes ${lot.crates} crates past the shuttle gap toward ${name(ctx, leg.to)}.`,
							sh.id
						);
						continue;
					}
					if (rulesOn && s.rules.reroute && reroute(s, ctx, sh, new Set(block.routes), new Set(), true)) continue;
					strandedBy = `${routeName(ctx.net, leg.routeId)}: ${block.short}`;
					continue;
				}
				if (heavy && !s.upgrades.hoist) {
					if (elevatorOut(lot.at, alerts) && !hasBranch(s, lot.at)) {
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
				// Priority loading gets the porters' first call: crowds and rush hour don't shrink its space.
				const priority = sh.service === 'priority';
				const cap = Math.max(
					1,
					Math.floor(
						(capacity(s.upgrades.porters) + (s.charterLine === leg.routeId ? 3 * s.upgrades.charters : 0)) *
							CAPACITY_MUL[leg.mode] *
							(priority ? 1 : conds.capacityMul)
					)
				);
				const space = (x: VehicleView) => Math.max(1, Math.floor(cap * (priority ? 1 : crowdFactor(x))));
				const v = vehicles.find((x) => {
					if (!boardable(x, leg, lot.at)) return false;
					if (!priority && rulesOn && s.rules.crowdLimit !== null) {
						const p = crowdPct(x);
						if (p !== null && p > s.rules.crowdLimit) return false;
					}
					return (loaded.get(x.id) ?? 0) < space(x);
				});
				if (!v) continue;
				const room = space(v) - (loaded.get(v.id) ?? 0);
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
				log(s, ctx, 'info', `${lot.crates} crates loaded on ${vehicleWords(ctx.net, v)} at ${name(ctx, lot.at)}.`, sh.id);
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
	spawnMail(s, ctx);
	for (const sh of s.shipments) {
		if (sh.status !== 'active' || sh.stranded) continue;
		const handling = changeMinutes(s, sh) * (sh.service === 'economy' ? 2 : 1);
		for (const lot of sh.lots) {
			let t = Math.max(s.lastTick, sh.acceptedAt, lot.state === 'handling' ? lot.readyAt : 0);
			let guard = 0;
			while (lot.state !== 'delivered' && guard++ < 20) {
				const leg = lot.legs[lot.leg];
				let done: number;
				if (lot.state === 'riding') done = (lot.boardedAt ?? t) + (lot.rideMinutes ?? leg.minutes) * 60_000;
				else {
					// The next train comes after a typical wait, unless the last one has already gone.
					const board = afterNight(afterNight(t) + WAIT[leg.mode] * 60_000);
					done = board + leg.minutes * 60_000;
				}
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
		if (!['SUSPENSION', 'SHUTTLE', 'DETOUR'].includes(a.effect)) continue;
		if (a.effect === 'SHUTTLE' && (s.upgrades.wagons > 0 || s.tier >= T.street)) continue; // wagons or shuttle buses bridge the gap
		if (a.effect === 'DETOUR') {
			// Detoured buses skip some stops; other lines run as usual.
			for (const r of a.routes) if (ctx.net.routes.find((x) => x.id === r)?.mode === 'bus') a.stops.forEach((x) => (avoidStops.get(r) ?? avoidStops.set(r, new Set()).get(r)!).add(x));
			continue;
		}
		if (!a.stops.length) a.routes.forEach((r) => avoidRoutes.add(r));
		else for (const r of a.routes) a.stops.forEach((x) => (avoidStops.get(r) ?? avoidStops.set(r, new Set()).get(r)!).add(x));
	}
	const noHandling = new Set<string>();
	for (const a of alerts) {
		if (a.lifecycle === 'UPCOMING') continue;
		if (a.effect === 'STATION_CLOSURE' || a.effect === 'STOP_CLOSURE') a.stops.forEach((x) => noHandling.add(x));
		if (kind === 'heavy' && !s.upgrades.hoist && a.effect === 'ELEVATOR_CLOSURE') a.stops.forEach((x) => noHandling.add(x));
	}
	for (const b of s.branches ?? []) noHandling.delete(b.station); // your own clerks carry it up the stairs
	noHandling.delete(from);
	const riskAlerts = alerts.filter((a) => a.lifecycle !== 'UPCOMING' || s.upgrades.telegraph >= 2);
	const o: PlanOptions & { charterLine: string | null; charterLevel: number; alerts: AlertView[]; weather: Weather } = {
		avoidRoutes,
		avoidStops,
		noHandling,
		handlingMinutes: handlingMinutes(s.upgrades.porters),
		charterLine: s.charterLine,
		charterLevel: s.upgrades.charters,
		alerts: riskAlerts,
		weather: weatherOf(ctx.now, alerts)
	};
	const g = graphFor(s, ctx);
	if (!via) return withLastCall(options(ctx.net, g, from, to, o), ctx.now);
	// Two-stop jobs: combine the ways to the first drop with the ways on from it.
	const first = options(ctx.net, g, from, via, o);
	const second = options(ctx.net, g, via, to, { ...o, noHandling: new Set([...noHandling].filter((x) => x !== via)) });
	const combos = first.flatMap((a) => second.map((b) => makeOption(ctx.net, [...a.legs, ...b.legs], { ...o })));
	return withLastCall(choose(combos), ctx.now);
}

export function optionsForContract(s: GameState, ctx: Ctx, c: Contract, alerts: AlertView[] = []) {
	return routeOptionsFor(s, ctx, c.from, c.to, alerts, c.kind, c.via);
}

/** Late in the evening, a route that runs past the last trains carries that risk, plainly. */
function withLastCall(opts: RouteOption[], now: number): RouteOption[] {
	for (const o of opts) {
		const call = lastCall(now, o.minutes);
		if (!call) continue;
		o.lastCall = call;
		o.risk = call.status === 'miss' ? Math.max(o.risk, 0.9) : Math.min(0.95, o.risk + 0.25);
	}
	return opts;
}

export function etaMinutes(s: GameState, sh: Shipment, now: number): number {
	const handling = changeMinutes(s, sh);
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

export type Track = 'ontrack' | 'close' | 'late' | 'stranded' | 'night' | 'lastcall';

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
	/** Racing the last trains: minutes to spare before service ends (negative: it won't make it). */
	endSpareMin?: number;
	/** Tonight's end of service, in words. */
	endWords?: string;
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
	const handling = changeMinutes(s, sh) * (sh.service === 'economy' ? 2 : 1);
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
	let spare = sh.window - (elapsed + eta);
	let pay = payAt(s, sh, elapsed + eta).pay;
	// The trains have stopped, or the cargo's next train has stopped running for the night.
	const m = bostonMinute(now);
	const waiting = sh.lots.filter((l) => l.state === 'waiting' || l.state === 'handling');
	const waitingOn = new Set(waiting.map((l) => l.legs[l.leg].routeId));
	const anyVehicles = Object.keys(vehicles).length > 0;
	const lastGone =
		m >= LAST_TRAINS &&
		m < NIGHT_END &&
		anyVehicles &&
		waitingOn.size > 0 &&
		[...waitingOn].every((r) => r !== WALK && !Object.values(vehicles).some((v) => v.routeId === r));
	const night = waiting.length > 0 && (serviceOver(now) || lastGone);
	let resumesAt: number | undefined;
	let endSpareMin: number | undefined;
	if (night) {
		// It moves again with the first trains; the clock keeps running until then.
		resumesAt = now + Math.max(0, NIGHT_END - m) * 60_000;
		const total = activeMinutes(sh, resumesAt) + eta;
		spare = sh.window - total;
		pay = payAt(s, sh, total).pay;
	} else if (!sh.stranded && waiting.length) {
		const call = lastCall(now, eta);
		if (call) endSpareMin = Math.round(call.minutesLeft - eta);
	}
	const status: Track = sh.stranded
		? 'stranded'
		: night
			? 'night'
			: endSpareMin !== undefined
				? 'lastcall'
				: spare < 0
					? 'late'
					: spare < 0.1 * sh.window
						? 'close'
						: 'ontrack';
	return {
		status,
		etaMin: Math.round(eta),
		lowMin: Math.max(0, Math.round(eta * (1 - spread))),
		highMin: Math.round(eta * (1 + spread) + 0.5),
		spareMin: Math.round(spare),
		pay,
		fullPay: payAt(s, sh, Math.min(elapsed, sh.window)).pay,
		live,
		...(resumesAt ? { resumesAt } : {}),
		...(endSpareMin !== undefined ? { endSpareMin, endWords: endOfServiceWords(now) } : {})
	};
}

/** One sentence for the card and the map label. Colour is added by the page, never alone. */
export function trackWords(p: Projection): string {
	switch (p.status) {
		case 'stranded':
			return 'Held up: it will be late unless it moves soon';
		case 'night': {
			const then = p.spareMin >= 0 ? `should still make full pay` : `will be about ${Math.abs(p.spareMin)} min late, paying about $${p.pay}`;
			return `The trains have stopped for the night. It moves again when service starts around 5:30 am and ${then}`;
		}
		case 'lastcall':
			return (p.endSpareMin ?? 0) >= 0
				? `Racing the last trains: about ${p.endSpareMin} min to spare before service ends around ${p.endWords}`
				: `Racing the last trains: at this pace it misses them by about ${Math.abs(p.endSpareMin ?? 0)} min and waits until morning`;
		case 'late':
			return `Running late, about ${Math.abs(p.spareMin)} min over: pay drops to about $${p.pay}`;
		case 'close':
			return `Cutting it close, about ${Math.max(0, p.spareMin)} min to spare`;
		default:
			return `On track, about ${p.spareMin} min to spare`;
	}
}

/** Note the minutes to spare once a minute, so the waybill can chart whether the trip ran ahead or behind. */
export function recordMargin(sh: Shipment, now: number, p: Pick<Projection, 'status' | 'spareMin'>) {
	if (p.status === 'night') return; // the trains are stopped; nothing is gained or lost but the clock
	const at = Math.max(0, Math.floor((now - sh.acceptedAt) / 60_000));
	const m = (sh.margin ??= []);
	const last = m.at(-1);
	if (last && at - last[0] < 1) return;
	m.push([at, Math.round(p.spareMin)]);
	// Keep it small: past 120 points, every other older point goes.
	if (m.length > 120) sh.margin = m.filter((_, i) => i % 2 === 0 || i >= m.length - 20);
}

function checkTrack(s: GameState, ctx: Ctx, sh: Shipment, vehicles: Record<string, VehicleView>, alerts: AlertView[]) {
	if (sh.status !== 'active') return;
	const p = projection(s, sh, ctx.now, vehicles);
	const was = sh.track;
	sh.track = p.status;
	recordMargin(sh, ctx.now, p);
	if (p.status === 'night' && was !== 'night') {
		const how = p.spareMin >= 0 ? 'and should still make full pay' : `about ${Math.abs(p.spareMin)} min late, paying about $${p.pay}`;
		log(s, ctx, 'warn', `The trains have stopped with the ${sh.contract.goods} for ${name(ctx, sh.contract.to)} still on the way. It moves again around 5:30 am, ${how}.`, sh.id);
		return;
	}
	if (p.status === 'lastcall' && was !== 'lastcall') {
		const how =
			(p.endSpareMin ?? 0) >= 0
				? `about ${p.endSpareMin} min to spare before service ends around ${p.endWords}`
				: `at this pace it misses the last trains by about ${Math.abs(p.endSpareMin ?? 0)} min`;
		log(s, ctx, 'warn', `Racing the last trains with the ${sh.contract.goods} for ${name(ctx, sh.contract.to)}: ${how}.`, sh.id);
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
		const what = lot.state === 'handling' ? `Changing trains at ${nm(lot.at)}, ready in ${Math.max(0, Math.ceil((lot.readyAt - now) / 60_000))} min` : `${leg.mode === 'ferry' ? 'On the wharf' : leg.mode === 'bus' ? 'At the bus stop' : 'On the platform'} at ${nm(lot.at)}, waiting for the next ${routeName(net, leg.routeId)} toward ${nm(leg.to)}`;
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
	// A boat placed from the timetable is "the 7:40 am Hingham/Hull Ferry".
	const train = lot.vehicleId?.startsWith('tt:')
		? `the ${lot.vehicleLabel ?? ''} ${routeName(net, leg.routeId)}`
		: `${routeName(net, leg.routeId)} ${lot.vehicleLabel ?? ''}`.trim();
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
