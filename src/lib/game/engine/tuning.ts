// The numbers: cargo kinds, upgrades and what each level does. Balance changes live here.
import { type CargoKind, type UpgradeKey, homeOf, homeTier, unlocked } from '../meta.ts';
import type { GameState, Upgrades } from './types.ts';

// ---------- which balance ----------

/**
 * The balance the game plays.
 * - 1: the rules as first shipped. Tariffs by distance and mode, windows from the timetable's best time and
 *   each company's porters, priority's surcharge paid back on any miss, the first upgrade prices.
 * - 2: the class rate and what comes with it (audit/07, and the owner's decisions in audit/00 section 3):
 *   - a tariff is a share of what the job pays on time, by the way it goes and the hour (CLASS_RATE);
 *   - priority sells certainty: quicker changes, a railroad or boat held for it, room on packed trains, and its
 *     surcharge back only for trouble that began after the job was taken;
 *   - economy skips packed trains and has a cut-off for railroads and boats;
 *   - deadlines are set from the timetable when a job is posted, the same for every company (WINDOW_Q);
 *   - the upgrade prices that go with them (UPGRADE_PRICES).
 *
 * The phone, the Dispatcher and the simulator all read this one value, so the new balance ships by changing it
 * here. It is mutable only so the simulator and the balance test can play both from the same code: nothing in
 * the game writes it.
 */
export const BALANCE = { rules: 2 as 1 | 2 };
/** Is the second balance in play: the class rate, the service rules and deadlines set when a job is posted? */
export const classRates = () => BALANCE.rules >= 2;

/**
 * The class rate (BALANCE 2): what a way costs, as a share of the job's value. Freight was classed by its value
 * in the 1890s ("what the traffic will bear"), so dearer goods pay more to ship.
 *
 * tariff = share × value × route index × service, where the value is the job's base pay on time before any
 * company's own bonuses (jobValue in pay.ts). The route index prices the way the freight goes: for each leg a
 * charge to board and one per km of track ridden (a little more on a dependable line), more on the trains at
 * rush hour, plus a charge per change; all over what a direct trip of the job's own distance is reckoned at
 * (1 + `perJobKm` × its km). A direct subway trip scores about 1, the bus about half that, Commuter Rail about
 * 1.1 on a mainline haul and 1.5 to 2 in town. Charters take 6% a level off their line; a reroute pays
 * `reroute` of the class rate of the new legs.
 */
export const CLASS_RATE = {
	share: 0.25,
	service: { economy: 0.5, standard: 1, priority: 1.2 } as Record<string, number>,
	/** Per mode: to board, per km, and at rush hour. New York's railroads and ferries price as Boston's; the Staten Island Ferry is free in life, so cheapest of all. */
	modes: {
		subway: { board: 0.8, perKm: 1.0, peak: 1.2 },
		light: { board: 0.5, perKm: 0.7, peak: 1.2 },
		mattapan: { board: 0.4, perKm: 0.45, peak: 1 },
		commuter: { board: 3.0, perKm: 1.1, peak: 1.2 },
		ferry: { board: 1.5, perKm: 0.35, peak: 1 },
		islandFerry: { board: 0.5, perKm: 0.2, peak: 1 },
		bus: { board: 0.3, perKm: 0.45, peak: 1 },
		cart: { board: 0.6, perKm: 1.5, peak: 1 }
	} as Record<string, { board: number; perKm: number; peak: number }>,
	change: 0.3,
	perJobKm: 1.15,
	reroute: 0.5,
	/** The most a standard class rate takes of the job's value, however roundabout the way. */
	maxShare: 0.45
};

/** BALANCE 2: economy won't board a train fuller than `pct` where its cars say; where they don't, it passes up this share of the trains (by a fixed draw per train), at rush and off-peak. Railroads and boats go by the cut-off instead. */
export const ECONOMY_CROWD = { pct: 60, rush: 0.5, offPeak: 0.1 };
/** BALANCE 2: economy freight for a railroad or a boat must be on the platform this many minutes before it leaves. */
export const ECONOMY_CUTOFF = 12;
/** BALANCE 2: a railroad or boat is held this many minutes for priority freight. */
export const PRIORITY_HOLD = 3;
/** BALANCE 2: priority's change of trains takes half the porters' time, never under half a minute. */
export const priorityChange = (handling: number) => Math.max(0.5, handling / 2);

/**
 * BALANCE 2: a job's deadline, set when it is posted and the same for every company: this quantile of its
 * door-to-door minutes by the timetable (and the lines' published records) for a reference company (porters at
 * level 2, so 3-minute changes and 16 crates a train; standard service). Tight kinds get less, bulky ones more.
 * The company's own spare over the reference's middle time is then widened by cold storage (perishables and VIP,
 * a quarter a level) and a client's trust (a fifth, at 6 or more).
 */
export const WINDOW_Q = {
	tight: 0.65,
	normal: 0.75,
	generous: 0.85,
	tightKinds: ['vip', 'perishables', 'newspapers', 'programmes'],
	generousKinds: ['bulk', 'mainline', 'harbor', 'mail'],
	/**
	 * Loads that need several trains: big consignments (their own quantile) and bulk are timed for a company with one
	 * level of porters. Timed for one with none, they were never late and nearly always early (audit 07 follow-up,
	 * 24 Dec): the cheapest way always did, so there was nothing to choose.
	 */
	big: 0.8,
	loadPorters: 1,
	coldSpare: 0.25,
	trustSpare: 1.2,
	/** The reference company's porters. */
	porters: 2,
	/**
	 * The first two charters' cargo is timed for a company with no porters yet, so a new company can make them: in
	 * the balance harness the fastest standard way then makes 51% of early deadlines (44% at porters 2).
	 */
	earlyKinds: ['parcels', 'newspapers', 'programmes', 'heavy', 'fragile'] as CargoKind[],
	earlyPorters: 0,
	/**
	 * The spare over the middle time is stretched this much: the published records the deadline is drawn from run
	 * tighter than the measured trains. In the balance harness, on the measured trains, the reference company made
	 * 55% of its jobs in time at 1 and about 70% at 2.25.
	 */
	stretch: 2.25
};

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
	vip: { rate: 9, window: 0.85, crates: [1, 3], goods: ['a diamond brooch', 'signed contracts', 'a surgeon’s instruments'], label: 'VIP express', decay: 0.5 },
	multidrop: { rate: 2.0, window: 1.15, crates: [4, 8], goods: ['millinery orders', 'prescriptions', 'wedding invitations'], label: 'Two-stop parcels', decay: 2 },
	mainline: { rate: 1.3, window: 1.1, crates: [8, 14], goods: ['cranberries', 'shoe leather', 'granite blocks', 'woolens'], label: 'Mainline freight', decay: 2 },
	// Buses: a few small things in a hurry, and they keep a little value even when late.
	street: { rate: 3, window: 1.1, crates: [2, 4], goods: ['small parcels', 'bundles of newspapers', 'spools of thread', 'boxed spectacles'], label: 'Street parcels', decay: 1.5 },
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
	cold: {
		name: 'Cold storage',
		base: 110,
		max: 4,
		blurb: (l) =>
			classRates() ? `Perishable and VIP deadlines leave ${Math.round(l * WINDOW_Q.coldSpare * 100)}% more time to spare` : `Perishable and VIP windows ${Math.round(l * 20)}% longer`
	},
	charters: {
		name: 'Leased line',
		base: 180,
		max: 5,
		blurb: (l) => (l ? `${3 * l} extra crates per train and ${6 * l}% off the tariff on your leased line` : 'Lease a line for extra space and a lower tariff')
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
/**
 * What the next level of an improvement costs. The first balance: each level compounds 25% on the last, times the
 * level number, so late levels are a real goal. The second: the price table (UPGRADE_PRICES). `away`: a level of a
 * city's own improvement bought in an office city, not the home city, costs OFFICE_PRICE times as much.
 */
export const upgradeCost = (k: UpgradeKey, lvl: number, away = false) =>
	Math.round(
		(classRates() ? UPGRADE_PRICES[k][Math.min(lvl, UPGRADE_PRICES[k].length - 1)] : Math.round(UPGRADES[k].base * UPGRADE_PRICE * 1.25 ** lvl * (1 + lvl))) *
			(away && !COMPANY_WIDE.includes(k) ? OFFICE_PRICE : 1)
	);
/**
 * Improvements that belong to the whole company, wherever it works: they are bought once, on the home city's ladder,
 * at the home price. Every other improvement (porters, depot, wagons, hoist, cold storage, charters and the chartered
 * line) is a city's own: each city's levels are bought there, opened by the charters held there (engine 14, levels.ts).
 */
export const COMPANY_WIDE: readonly UpgradeKey[] = ['telegraph', 'insurance'];
/**
 * A city's own improvements cost this many times the home price in any city but the home one (any office, in any
 * city: home against away, never one city against another). Cash is shared, so the first city's profits pay for the
 * next; the premium keeps a company far along at home from buying a new city to the top in its first days there.
 * A city's own levels come to about $67k at home and $167k away; the levels further up still wait on that city's own
 * charters. Sized in the player simulation with a second city's own income counted (company-wide levels held, $25k
 * in hand): a heavy player's shop there finishes a few days after its ladder (day 24 at 2x, still $35k short on day
 * 30 at 3x), so savings larger than that make it end with the ladder; a casual one's takes two months.
 */
export const OFFICE_PRICE = 2.5;
/** All improvements, scaled together: raised by a fifth when rush jobs added about that much to a day’s earnings. */
export const UPGRADE_PRICE = 1.2;
/**
 * BALANCE 2: each level's price, level 1 first. A level costs about (1 + 0.1 x the charter's place on the ladder)
 * days of what a company earns at the charter that opens it, with class-rate tariffs (averaged over a casual, a
 * commuting and a heavy player in the balance harness), the first of a pair a little less and the second a little
 * more. The levels that come with the first charter keep the first balance's prices, so the first upgrade still
 * lands in the first sitting. The later levels are then taken down to three quarters, so a casual player finishes
 * the shop about when the ladder ends (day 50) and a heavy one in about two weeks: their late game is the building.
 */
export const UPGRADE_PRICES: Record<UpgradeKey, number[]> = {
	porters: [72, 180, 1200, 1450, 3700, 4550],
	depot: [132, 330, 1200, 1450, 4100],
	telegraph: [96, 240, 1200, 1450, 4100],
	insurance: [108, 270, 1350],
	wagons: [650, 750, 2300, 2850],
	hoist: [650, 750, 2600],
	cold: [2300, 2850, 3450, 4250],
	charters: [3700, 4550, 4950, 6050, 5800]
};
/**
 * Mail routes run in the home city: one from the charter that opens the mail room, so there is something earning while
 * the player is away in the first week, then with the Mail routes charter another and one more for every two levels of
 * the depot (`s.upgrades`, the home city's levels).
 */
export const mailSlots = (s: GameState) => {
	const opens = (f: 'mail' | 'mailroutes') => unlocked(homeOf(s), homeTier(s), f);
	return opens('mail') ? 1 + (opens('mailroutes') ? 1 + Math.floor(s.upgrades.depot / 2) : 0) : 0;
};
/** The most a route signed before the Mail routes charter carries, and how often at most: about a tenth of what a busy company earns then. */
export const FIRST_MAIL = { crates: 4, everyMin: 360 };
/** This week's offer as this company would sign it: the first charter with mail runs a small route. A route keeps the terms it was signed on. */
export const mailTerms = <T extends { crates: number; everyMin: number }>(s: GameState, o: T): T =>
	unlocked(homeOf(s), homeTier(s), 'mailroutes') ? o : { ...o, crates: Math.min(o.crates, FIRST_MAIL.crates), everyMin: Math.max(o.everyMin, FIRST_MAIL.everyMin) };
export const MAIL_SIGNING_FEE = 120;

/**
 * Rush jobs: a short parcel job posted every 45 minutes from 6 am, open for an hour, so there is
 * something to take whenever the office is opened. Tighter than a board job, and better paid: a quarter more (it
 * was half: in the owner's ledger rush runs made $2.53 a minute to ordinary parcels' $1.60, on time as often).
 */
export const RUSH = { firstHour: 6, everyMin: 45, slots: 22, openMin: 60, pay: 1.4, window: 1, km: [2, 7] as [number, number] };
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
export const LATE = { drop: 0.25 };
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

/**
 * Jobs against the clock, from the charter that brings them (the feature 'clock'): how many a day, what they pay
 * on time as a multiple of the same job's ordinary pay, the share of that left the minute they're late (Insurance
 * doesn't cover them), and the quantile of the company's own trips, on its own quickest way, their deadline is
 * set at. So a grown company's porters and wagons never make them safe.
 */
export const CLOCK = { perDay: 4, pay: 1.5, late: 0.25, quantile: 0.55, km: [3, 11] as [number, number], kinds: ['parcels', 'fragile', 'heavy', 'perishables', 'vip'] as const };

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
