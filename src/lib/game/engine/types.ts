// Shapes of the game: state, shipments, contracts, events and the live feed.
import type { Network } from '../../network.svelte';
import type { ShuttleRun } from '../../feed.ts';
import type { Branch, BranchRoom } from '../company.ts';
import type { CargoKind, CityPack, UpgradeKey } from '../meta.ts';
import type { Graph, Leg, RouteOption, Service } from '../routing.ts';
import type { LogCode } from './text.ts';
import type { Authority } from './verify.ts';
import type { Track } from './track.ts';
import type { Beat } from './story.ts';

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
	/** Second balance: the reference company's middle time for the trip when the job was posted; the spare cold storage and trust widen is the window over this. */
	refMin?: number;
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
	/** A rush job: it can only be taken between these two times (epoch ms). */
	open?: [number, number];
	/** A big consignment: several trainloads, on a window with room for them, at a little less a crate. */
	consignment?: boolean;
	/** A job against the clock: more pay on a deadline set from the company's own way, and little of it if late (CLOCK). */
	clock?: true;
	/** One load of a long contract: the booking's id. */
	booking?: string;
	/** A messenger job: the player carries it on their own trip, checking in at both ends (messenger.ts). */
	carry?: true;
}

/**
 * A long contract on offer: a client books a run of loads between two stations, to be finished within so
 * many days, with a bonus on top of each load's pay once the last is delivered. Offered weekly, the same for
 * every company in a city.
 */
export interface BookingOffer {
	id: string; // "<city>:<week>#book<k>.<what it is>" (older ones without the last part)
	city: string;
	week: string;
	client?: string;
	kind: CargoKind;
	goods: string;
	/** What the loads are for, in a few words: "for a new bank on State Street". */
	purpose: string;
	from: string;
	to: string;
	km: number;
	loads: number;
	crates: number;
	bestMin: number;
	windowMin: number;
	/** Second balance: the reference company's middle time for a load (Contract.refMin). */
	refMin?: number;
	rate: number;
	/** Days from signing to deliver every load. */
	days: number;
	/** Paid on top when the last load is delivered (half of it if fewer than three in four were on time). */
	bonus: number;
}

export interface Booking {
	offer: BookingOffer;
	/** The service day it was signed, and the last day to finish. */
	signed: string;
	due: string;
	taken: number;
	done: number;
	onTime: number;
}

export type LiveEventType = 'elevator' | 'shuttle' | 'crowd' | 'snow' | 'match' | 'delay' | 'season';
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
	/** The train boarded: which way it was running, and its trip, so a train that turns back short is noticed. */
	boardedDir?: number;
	boardedTrip?: string;
	/** Stations this ride's train was seen at or heading for, so a stop it ran through isn't counted as reached. */
	seen?: string[];
	/**
	 * Waiting on a subway or light rail platform: trains of its leg seen running past without calling (their last
	 * stop before this station, their next after it). Two of them and the station is taken as not served that way
	 * (a platform closed with no alert to say so): the cargo is held, like a closure. Cleared by a train that calls.
	 */
	passed?: string[];
	/**
	 * The same, for trains whose own list of stops leaves out an end of the leg (`misses`): where they don't call, and
	 * which they were. An express or two is ordinary, so it takes more of them, with none that calls on its way.
	 */
	missed?: { at: string; trains: string[] };
	/**
	 * When its train was last seen in the feed (refreshed about once a minute while it is, so a tick doesn't
	 * rewrite the save), and the first tick it was missing. Together they say whether the train was watched
	 * leaving the feed or went while nobody looked. Absent in saves from before this rule: boarding time.
	 */
	seenAt?: number;
	goneAt?: number;
	/**
	 * Its line has no live data (its feed is down or frozen): when that began. The lot stays as it was, and once the
	 * line is heard from again it is caught up from here, as after time away.
	 */
	silent?: number;
	deliveredAt?: number;
	estimated?: boolean;
}

export interface Shipment {
	id: string;
	/** The city it moves in; the company's home city when absent. */
	city?: string;
	contract: Contract;
	acceptedAt: number;
	tariff: number;
	/** Priority loading's surcharge, paid back if the delivery misses full pay (priorityBack: for shipments with `known`, only through fresh trouble). */
	guarantee?: number;
	/**
	 * Second balance, priority loading: the alerts in force on its way when it was taken (their ids). Trouble from
	 * any other alert that touches its way later marks it `fresh`, and only then does a late delivery get the
	 * surcharge back. Absent on shipments taken under the first balance, which keep its rule: back on any miss.
	 */
	known?: string[];
	/** Trouble that began after it was taken touched its way (see `known`). */
	fresh?: true;
	window: number; // full-pay window after upgrades and conditions
	/** Minutes added to the window for trouble already on the lines when it was taken. */
	allowance?: number;
	payMul: number; // conditions when accepted (rush hour, snow, late night)
	lots: Lot[];
	status: 'active' | 'delivered';
	stranded?: string;
	/** Economy, standard or priority loading, chosen when the job was taken. */
	service?: Service;
	track?: Track; // last on-track status, so a slip to late is announced once
	cracks?: number; // fragile goods under the old rule: changes made, each costing a little
	/** Fragile goods: crates that cracked at changes, each by chance (tuning.crackChance). */
	cracked?: number;
	/** A messenger job: waiting for the player at the first station, or riding with them. */
	carry?: { stage: 'pickup' | 'riding'; startedAt?: number; deadline: number };
	/** Minutes to spare over the trip, one point a minute: [minutes since it was taken, minutes to spare]. */
	margin?: [number, number][];
	/**
	 * Through trouble: an alert in force touched the way it was going while it was under way (standing.ts says
	 * which). Set once, never cleared; the logbook's "through trouble" entries count it.
	 */
	trouble?: true;
	/**
	 * The trip's story (engine 15, story.ts): what happened on the way, each beat at its station and minute since
	 * it was taken. Absent on shipments from before it was kept.
	 */
	story?: Beat[];
	payout?: number;
	deliveredAt?: number;
	onTime?: boolean;
}

export interface LogEntry {
	/** Counts up for each company: newer entries have higher ids. */
	id: number;
	t: number;
	/** What happened; the kind and the words follow from it. */
	code: LogCode;
	kind: 'info' | 'good' | 'warn' | 'bad';
	text: string;
	shipment?: string;
}

export interface LedgerEntry {
	contractId: string;
	/** The city of the job; the company's home city when absent. */
	city?: string;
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

/** The company's office in a city other than its home. */
export interface Office {
	/** The charters held in that city, by id, as for the home city (GameState.charters). */
	charters: string[];
	openedAt: number;
	/**
	 * The office's own improvement levels (engine 14; see levels.ts): porters, depot, wagons, hoist, cold storage and
	 * charters, each bought there on that city's ladder. Levels at 0 are left out; the Telegraph office and
	 * Insurance are the company's, in GameState.upgrades.
	 */
	upgrades?: Partial<Upgrades>;
	/** The line chartered in that city, as GameState.charterLine is the home city's. */
	charterLine?: string;
	/** The company's building in that city (engine 16); a rented room when absent. */
	building?: Building;
}

/** A building's stage: a rented room above a shop, the company's own small building, headquarters downtown. */
export type Stage = 1 | 2 | 3;

/** The company's building in a city (engine 16; engine/building.ts). */
export interface Building {
	stage: Stage;
	/** Headquarters' station: the branch it moved into (stage 3). */
	station?: string;
	/** The rooms given their showpiece, in the order they were bought (stage 3; hq/showpieces.ts). */
	pieces?: string[];
}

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

/**
 * A company's standing with the Commission in one city (engine 12; see standing.ts): its good days, the
 * logbook entries met and under way, and cargo kinds still on probation. Day numbers count days since
 * 1 January 1970 (dayNumber). Everything is optional, so a company that hasn't worked there holds nothing.
 */
export interface Standing {
	/** Good days (service days with an on-time delivery here): how many, and the last one. */
	good?: [count: number, last: number];
	/** Logbook entries met, by id (LOGBOOK in tuning.ts). */
	done?: string[];
	/** Logbook entries under way, by id; an entry met is dropped from here. */
	log?: Record<string, Tally>;
	/** Cargo kinds on probation: on-time days so far and the last. A kind not listed holds a full licence. */
	prob?: Partial<Record<CargoKind, [days: number, last: number]>>;
}

/** How far a logbook entry has got by the desk way. */
export interface Tally {
	/** Day by day: days (or weekends) that counted, the last day seen, matching deliveries that day, the last day or weekend counted, all matching deliveries. */
	t?: [counted: number, day: number, today: number, key: number, all: number];
	/** Line by line: the days each line was used (only as many as the entry needs). */
	l?: Record<string, number[]>;
	/** Hand deliveries that matched (the field way). */
	f?: number;
	/** Line by line: hand deliveries on each line. */
	h?: Record<string, number>;
}

/** What a company did in a city before the ledger's kept window: enough to keep every count that is lifelong. */
export interface Totals {
	/** Pay less tariffs over the folded jobs (missing before engine 10). */
	profit?: number;
	/** Board jobs delivered (mail runs not counted). */
	deliveries: number;
	/** Jobs delivered on time, mail runs included. */
	onTime: number;
	/** Board jobs delivered on time. */
	onTimeBoard: number;
	mailRuns: number;
	rescues: number;
	events: number;
	crates: number;
	commuterRuns: number;
	/** Every line ridden. */
	lines: string[];
	/** Every station delivered to. */
	stations: string[];
}

export interface GameState {
	v: number;
	cash: number;
	rep: Record<string, number>;
	/** Improvement levels: the company-wide ones (Telegraph office, Insurance) and the home city's own (levels.ts). */
	upgrades: Upgrades;
	/** The line chartered in the home city. */
	charterLine: string | null;
	/** The company's home city, where it was founded (a city pack id). */
	city: string;
	/**
	 * The charters held in the home city, by id (engine 12; before that a position, `tier`). The charter
	 * itself, as a position on the ladder now, is tierIn(s, city): the highest of these still on the ladder.
	 */
	charters: string[];
	/** Offices in other cities, each with its own charter on that city's ladder. */
	offices: Record<string, Office>;
	rules: Rules;
	clients: Record<string, { trust: number; delivered: number }>;
	mail: MailRoute[];
	objectivesDone: string[]; // "<day>:<objective id>"
	taken: string[];
	shipments: Shipment[];
	/** The last LEDGER_KEEP_DAYS service days of jobs, line by line. Older lines are folded into totals. */
	ledger: LedgerEntry[];
	/** Lifetime counts, city by city, for ledger lines older than the kept window. */
	totals: Record<string, Totals>;
	log: LogEntry[];
	/** The id of the last log entry written. */
	logSeq: number;
	/** When the company was last ticked, in whichever city. */
	lastTick: number;
	/**
	 * Cities with work moving that were last ticked before `lastTick`, and when: one whose trains can't be read just now,
	 * or (played on the device alone) one not on screen. Each is caught up from its own time (tickedAt).
	 */
	ticks?: Record<string, number>;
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
	/** Long contracts signed and not yet finished or lapsed. */
	bookings?: Booking[];
	/** The career rank last reached (index into CAREER in career.ts): ranks only go up, and each is logged once. */
	rank?: number;
	/** Standing with the Commission, city by city: good days, the logbook and probation (engine 12). */
	standing?: Record<string, Standing>;
	/** The company's building in its home city (engine 16; engine/building.ts); a rented room when absent. */
	building?: Building;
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
	/** When it was first seen past prevStop (ms): it left there no later than this. */
	leftAt?: number;
	/** The trip it is running: a new one (turned back short, say) means it isn't the train the cargo boarded. */
	tripId?: string | null;
	/**
	 * Stations its trip is predicted to run through without calling (the agency's SKIPPED), served with it in /live so
	 * the phone and the server read the same list. Its predicted times are served too but are not part of this view:
	 * the engine never reads them.
	 */
	skips?: string[];
	/** Stations ahead its own list of stops leaves out: an express's (feed.Vehicle.misses). Absent when its stops aren't known. */
	misses?: string[];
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
	/** Only particular trains are affected (`trips`, where they are known), not their line (feed.Alert.trains). */
	trains?: boolean;
	/** Stations at the ends of a stopped stretch, still served from outside it (feed.Alert.ends). */
	ends?: string[];
	/** The replacement buses running in place of the trains (feed.Alert.shuttle). */
	shuttle?: ShuttleRun[];
}

export interface Ctx {
	/** The city being played: its charter ladder, clients and clock. `net` and `graph` are this city's. */
	city: CityPack;
	net: Network;
	/** The rail graph every company starts with; graphFor() adds buses, boats and carts. */
	graph: Graph;
	now: number;
	stamps?: Set<string>;
	/** Routes not to plan on right now: ferries with no sailing left today (see feed.ferriesOff). */
	offRoutes?: string[];
	/** Replacement buses running where alerts stop the trains, from the MBTA's shuttle timetable (feed.shuttlesOf). */
	shuttles?: ShuttleRun[];
	/** The server's record of what was on offer. When set, jobs and routes the app sends are checked against it. */
	authority?: Authority;
}

/**
 * Everything that changes a company. `city` names where a player's action happens when that isn't the
 * company's home (a job in New York, say); settle() itself plays the city in its context, and the app and
 * server use `city` to build that context.
 */
export type GameEvent = (
	/** `silent`: lines with no live data just now, so no train of theirs in `vehicles` means nothing. */
	| { type: 'tick'; vehicles: VehicleView[]; alerts: AlertView[]; silent?: string[] }
	| { type: 'accept'; contract: Contract; option: RouteOption; alerts?: AlertView[] }
	| { type: 'reroute'; shipmentId: string; avoidRoutes: string[] }
	| { type: 'buy'; upgrade: UpgradeKey }
	/** After time away: with the trains and alerts the app has now, if any, so a train still running is followed and today's trouble holds cargo. */
	| { type: 'catchup'; vehicles?: VehicleView[]; alerts?: AlertView[]; silent?: string[] }
	| { type: 'charter'; routeId: string }
	| { type: 'rules'; rules: Rules }
	| { type: 'sign-mail'; offer: MailRoute }
	| { type: 'drop-mail'; id: string }
	/** Sign one of this week's long contracts in the city being played. */
	| { type: 'sign-booking'; offer: BookingOffer }
	/** The player checked in at a station for a messenger job: picking it up, or handing it over. */
	| { type: 'check-in'; shipmentId: string; station: string }
	/** The player says which train they are riding with a messenger job. */
	| { type: 'board'; shipmentId: string; vehicleId: string; label: string; routeId: string; at?: string }
	/** The player gives up a messenger job. */
	| { type: 'give-up'; shipmentId: string }
	| { type: 'open-branch'; station: string }
	| { type: 'close-branch'; station: string }
	/** Make a branch an agency with this room, or change the room an agency has. */
	| { type: 'branch-room'; station: string; room: BranchRoom }
	/** Open an office in another city, where the company starts on that city's first charter. */
	| { type: 'open-office'; at: string }
	/** Buy the move downtown in the city being played: headquarters in one of the company's branches there (the oldest, unless named). */
	| { type: 'move'; station?: string }
	/** Buy a room's showpiece at headquarters in the city being played (hq/showpieces.ts). */
	| { type: 'fit-out'; room: string }
	/** Start over: erase the company and open a new one. */
	| { type: 'reset'; home?: string }
) & { city?: string };
