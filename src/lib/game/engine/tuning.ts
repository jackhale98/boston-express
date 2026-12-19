// The numbers: cargo kinds, upgrades and what each level does. Balance changes live here.
import { type CargoKind, type UpgradeKey, homeOf, homeTier, unlocked } from '../meta.ts';
import type { GameState, Upgrades } from './types.ts';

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
		blurb: (l) =>
			l
				? `Late deliveries never pay less than ${Math.round(payFloor(l) * 100)}%, and ${Math.round(refundShare(l) * 100)}% of the tariff comes back when one takes more than twice its window`
				: 'No cover: very late work pays a quarter'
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
/** Pay lost per change under the old rule (every change cracked a little): only shipments taken before chance came in. */
export const crackShare = (porters: number) => Math.max(0.04, 0.12 - 0.015 * porters);
/**
 * The chance a crate of fragile goods cracks at a change of train: better porters handle it more gently,
 * priority loading has their first and steadiest hands, and economy waits about the platform among the crowd.
 * A cracked crate is lost from the pay, one crate's share of it.
 */
export const crackChance = (porters: number, service?: string) =>
	Math.min(0.6, Math.max(0.06, 0.3 - 0.04 * porters) * (service === 'priority' ? 0.5 : service === 'economy' ? 1.3 : 1));
/** Each level compounds 25% on the last, times the level number, so late levels are a real goal. */
export const upgradeCost = (k: UpgradeKey, lvl: number) => Math.round(UPGRADES[k].base * UPGRADE_PRICE * 1.25 ** lvl * (1 + lvl));
/** All improvements, scaled together: raised by a fifth when rush jobs added about that much to a day’s earnings. */
export const UPGRADE_PRICE = 1.2;
export const mailSlots = (s: GameState) => (unlocked(homeOf(s), homeTier(s), 'mail') ? 1 + Math.floor(s.upgrades.depot / 2) : 0);
export const MAIL_SIGNING_FEE = 120;

/**
 * Rush jobs: a short parcel job posted every 45 minutes from 6 am, open for an hour, so there is
 * something to take whenever the office is opened. Tighter than a board job, and better paid.
 */
export const RUSH = { firstHour: 6, everyMin: 45, slots: 22, openMin: 60, pay: 1.5, window: 1, km: [2, 7] as [number, number] };
/** A rush job taken in its last moments still counts if the tap reaches the server this late. */
export const RUSH_GRACE_MS = 5 * 60_000;

export const NO_UPGRADES: Upgrades = { porters: 0, depot: 0, telegraph: 0, insurance: 0, wagons: 0, hoist: 0, cold: 0, charters: 0 };


/** How sure the estimate is: a wide band without a telegraph office, tighter with each level. */
export const etaSpread = (telegraph: number) => [0.35, 0.2, 0.15, 0.12, 0.1, 0.08][Math.min(5, telegraph)];

// ---------- how tight the windows are ----------
/**
 * A job's full-pay window: its best time by the real timetable (weekday midday, 3-minute changes) times its
 * cargo's allowance, times `mul`, plus `add` minutes. Tuned in the simulator so that taking the quickest
 * standard route without a thought lands on time about four times in five, and choosing well (a sure line,
 * priority at a tight change) nearly always. Mutable only so the simulator can try settings.
 */
export const WINDOW = { mul: 1, add: 3 };
/** Changes the company's own porters make quicker than the 3 minutes windows assume: this share of the time saved is taken off the window, the rest kept as spare time. */
export const PORTER_SHARE = { share: 0.5 };
/** Delivered with at least this share of the window unused: a bonus on top of on-time pay. */
export const EARLY = { within: 0.75, bonus: 0.1 };
/** Missing the window costs this share of the pay at once, before the slide toward the floor. */
export const LATE = { drop: 0.15 };
/** The 3-minute change the windows are built on. */
export const BASE_HANDLING = 3;
/** Economy cargo waits its turn at the freight door this long before it first boards and at every change, however quick the porters. */
export const ECONOMY_WAIT = 3;
/** Priority loading brings extra hands: this many times the porters' load goes aboard each train. */
export const PRIORITY_LOAD = 2;
/** Priority loading costs this share of the job's full pay on top of the standard tariff, refunded if the delivery misses full pay. */
export const PRIORITY_SHARE = 0.1;
/** The least priority loading adds to the tariff. */
export const PRIORITY_MIN = 3;
/** Tariffs are for this many crates; a bigger load pays in proportion. */
export const TARIFF_CRATES = 10;
/**
 * Big consignments on the daily board: how many a day, how much bigger than the kind's largest order, the
 * crates one ordinary trainload is reckoned at for their windows, the minutes allowed for each further
 * trainload, and the share of the usual rate a crate pays.
 */
export const CONSIGNMENT = { perDay: 2, size: [2, 3] as [number, number], cap: 48, load: 8, perLoad: 9, rate: 0.55, kinds: ['parcels', 'heavy', 'bulk'] as const };

// ---------- the charter ladder's slow gates (standing.ts) ----------

/** A new kind of cargo is on probation (one job of it at a time) until it has run on time on this many different days. */
export const PROBATION_DAYS = 3;

/** Which deliveries a logbook entry counts. */
export type LogbookMatch =
	/** Loaded inside the hours `from` to `to` (minutes after local midnight; `to` past midnight wraps), on weekdays only if `weekdays`. */
	| { kind: 'hours'; from: number; to: number; weekdays?: boolean; words: string }
	/** On a Saturday or Sunday (the job's service day). */
	| { kind: 'weekend' }
	/** Through trouble: an alert in force touched its way while it was under way (Shipment.trouble). */
	| { kind: 'trouble' }
	/** Line by line: each line it rode. */
	| { kind: 'line' }
	/** Line by line: each Commuter Rail line it rode (in New York, the LIRR and Metro-North). */
	| { kind: 'railroad' };

/**
 * An entry in the Commission's logbook: proof of something only the real network supplies over time. Each has
 * a field way (in person: hand deliveries the player carried and checked in at both ends) and a desk way
 * (ordinary deliveries), unless `field` is absent, when the desk way is the only one.
 */
export interface LogbookEntry {
	name: string;
	match: LogbookMatch;
	/** In person: this many hand deliveries that match (per line, for line-by-line entries). None: desk way only. */
	field?: number;
	/**
	 * At the desk: deliveries that match (on time, if `onTime`), at least `perDay` of them on a day for the day
	 * to count, on `days` different days (each in a different weekend, if `apart` is 'weekend'), and at least
	 * `total` of them in all. Line-by-line entries count `days` per line.
	 */
	desk: { onTime: boolean; perDay: number; days: number; total?: number; apart?: 'weekend' };
	/** Line-by-line entries: this many lines, each met by its own field or desk way. */
	lines?: number;
	/** Line-by-line entries: each line's day must be a different day from the others'. */
	ownDay?: boolean;
}

/**
 * The Commission's logbook: every entry's numbers in one place. City packs name which charter asks for which
 * entry (`Tier.logbook`) and the good days each needs (`Tier.days`). Changing a number here applies at once
 * to entries not yet met; an entry already met stays met.
 */
export const LOGBOOK: Record<string, LogbookEntry> = {
	rush: {
		name: 'The morning rush',
		match: { kind: 'hours', from: 7 * 60, to: 9 * 60 + 30, weekdays: true, words: 'in the weekday morning rush, 7 to 9:30 am' },
		field: 1,
		desk: { onTime: true, perDay: 3, days: 3 }
	},
	weekend: {
		name: 'A weekend on the network',
		match: { kind: 'weekend' },
		field: 1,
		desk: { onTime: true, perDay: 3, days: 2, apart: 'weekend' }
	},
	late: {
		name: 'The late shift',
		// Until the service day turns at 4 am.
		match: { kind: 'hours', from: 21 * 60, to: 4 * 60, words: 'after 9 pm' },
		field: 1,
		desk: { onTime: true, perDay: 1, days: 4 }
	},
	trouble: {
		name: 'Through trouble',
		match: { kind: 'trouble' },
		field: 1,
		desk: { onTime: true, perDay: 1, days: 3, total: 5 }
	},
	lines: {
		name: 'Know three lines',
		match: { kind: 'line' },
		lines: 3,
		field: 1,
		desk: { onTime: false, perDay: 1, days: 5 }
	},
	railroads: {
		name: 'The railroads',
		match: { kind: 'railroad' },
		lines: 4,
		ownDay: true,
		desk: { onTime: false, perDay: 1, days: 1 }
	},
	'trouble-again': {
		name: 'Through trouble, again',
		match: { kind: 'trouble' },
		desk: { onTime: true, perDay: 1, days: 5 }
	}
};
