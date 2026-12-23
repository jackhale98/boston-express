// The long game: branch offices at real stations, line medals for serving every station on a line,
// and a company history of named milestones. Pure data and functions; the engine applies them.
import type { Network } from '../network.svelte';
import { isRail } from '../netbuild.ts';
import { featureTier, type CityPack } from './meta.ts';

// ---------- branch offices ----------

/** Branches open with the Perishables charter, once the company has a little capital. */
/** The charter that opens branch offices in a city (Perishables in Boston), or -1 if it never does. */
export const branchTier = (city: CityPack) => featureTier(city, 'branches');
/** Each branch costs more than the last: a long ladder, steep enough to space them out but never a wall. */
/**
 * Opening an office in another city: a lease, a sign painter and a clerk who knows the streets. $50,000 for the
 * first, $80,000 for the next: a goal worth saving toward, where the old $2,500 was under a day's income by
 * then. Provisional: to be tuned in the simulator (scripts/sim) against what the archetypes earn there.
 */
export const officeCost = (owned: number) => 50_000 + 30_000 * owned;
export const branchCost = (owned: number) => Math.round(((400 + 250 * owned) * 1.12 ** owned) / 10) * 10;
/**
 * A branch's rent rises this much a day for each charter the company holds in its city: the business a branch
 * brings grows with them. It was 15 for a day (21 Dec), set against everything three branches took in; but most of
 * that work only takes the place of other work. In the simulator (audit/12) a branch adds $35 to $60 a day for a
 * casual or regular player, so at 15 every branch after the first lost money; at 3 a few pay for anyone and a big
 * network pays for a heavy player.
 */
export const RENT_PER_CHARTER = 3;
/** Daily upkeep of the n-th branch (0-based) in a city where the company holds `charters` charters: rent, a clerk and a stove. */
export const branchUpkeep = (index: number, charters = 0) => 12 + 4 * index + RENT_PER_CHARTER * Math.max(0, charters);
/** Deliveries that start or end at one of your branches pay this much more. */
export const BRANCH_PAY = 0.15;
/**
 * A branch can be made an agency: a third job a day, and one room of the owner's choosing. In the simulator
 * (audit/12) it pays back in two to four weeks. The room can be changed later for part of the price.
 */
export const AGENCY = { price: 2500, rent: 20, change: 1000 };
/** A freight desk: the loads its branch posts are half as big again, and priced by the crate. */
export const DESK_LOADS = 1.5;
export type BranchRoom = 'desk' | 'baggage';
export const BRANCH_ROOMS: Record<BranchRoom, { name: string; does: string }> = {
	desk: { name: 'Freight desk', does: 'Its jobs carry 50% more crates, so they pay more' },
	baggage: { name: 'Baggage room', does: 'One job here takes no depot place' }
};
export const isBranchRoom = (x: unknown): x is BranchRoom => typeof x === 'string' && Object.hasOwn(BRANCH_ROOMS, x);
/** Handling at your own branch: a clerk is waiting with a hand truck. */
export const BRANCH_HANDLING_MIN = 1;

export interface Branch {
	station: string;
	openedAt: number;
	day: string; // service day it opened
	/** The city it stands in; the company's home city when absent (engine 11 on). */
	city?: string;
	/** An agency, by the room it has; a plain branch office when absent. */
	room?: BranchRoom;
	/** The old rented room, kept on as the first branch when the company moved into its own building: it cost nothing (engine 16). */
	old?: boolean;
}

// ---------- line medals ----------

/**
 * Lines that carry a medal: every subway and streetcar line, and every Commuter Rail line. Boats and
 * buses have too few stops on the network to be worth one.
 */
export function medalLines(net: Network): { id: string; name: string; stations: string[]; commuter: boolean }[] {
	return net.routes
		.filter((r) => r.id !== 'CR-Foxboro' && isRail(r.mode))
		.map((r) => ({
			id: r.id,
			name: r.name,
			commuter: r.mode === 'commuter',
			stations: Object.values(net.stations)
				.filter((s) => s.routes.includes(r.id))
				.map((s) => s.id)
		}))
		.filter((l) => l.stations.length > 1);
}

/** A medal adds this much to pay on any job that rides its line (more for a President, `perks`); a job counts four medal lines at most. */
export const MEDAL_PAY = 0.05;
export const MEDAL_PAY_LINES = 4;
export const medalReward = (stations: number) => 150 + 25 * stations;

// ---------- milestones ----------

export interface MilestoneStats {
	deliveries: number;
	crates: number;
	onTime: number;
	mailRuns: number;
	rescues: number;
	events: number;
	branches: number;
	medals: number;
	cityMedals: number;
	cityLines: number;
	/** Medals won on this city's lines (`medals` counts every city's). */
	allMedals: number;
	allLines: number;
	linesUsed: number;
	commuterRuns: number;
	bestWeek: number;
	stationsServed: number;
}

export interface Milestone {
	id: string;
	text: string;
	reward: number;
	met: (x: MilestoneStats) => boolean;
	/** For the progress line: current and target. */
	progress?: (x: MilestoneStats) => [number, number];
}

const count = (id: string, text: string, key: keyof MilestoneStats, n: number, reward: number): Milestone => ({
	id,
	text,
	reward,
	met: (x) => x[key] >= n,
	progress: (x) => [Math.min(x[key], n), n]
});

/** The company history, in roughly the order a company reaches them. */
export const MILESTONES: Milestone[] = [
	count('first', 'First delivery', 'deliveries', 1, 0),
	count('d50', 'Fifty deliveries', 'deliveries', 50, 100),
	count('c500', 'Five hundred crates moved', 'crates', 500, 120),
	count('l5', 'Five lines used', 'linesUsed', 5, 80),
	count('cr1', 'First railroad consignment', 'commuterRuns', 1, 60),
	count('b1', 'First branch office', 'branches', 1, 0),
	count('ev5', 'Five live jobs seized', 'events', 5, 150),
	count('w1000', 'A thousand-dollar week', 'bestWeek', 1000, 200),
	count('d250', 'Two hundred and fifty deliveries', 'deliveries', 250, 300),
	count('m1', 'First line medal', 'medals', 1, 0),
	count('s100', 'A hundred stations served', 'stationsServed', 100, 400),
	count('c2500', 'Two and a half thousand crates moved', 'crates', 2500, 400),
	count('b5', 'Five branch offices', 'branches', 5, 500),
	count('mail100', 'A hundred mail runs', 'mailRuns', 100, 400),
	count('ev25', 'Twenty-five live jobs seized', 'events', 25, 500),
	count('w5000', 'A five-thousand-dollar week', 'bestWeek', 5000, 800),
	count('d1000', 'A thousand deliveries', 'deliveries', 1000, 1000),
	count('b8', 'Eight branch offices', 'branches', 8, 900),
	count('d500', 'Five hundred deliveries', 'deliveries', 500, 600),
	count('m5', 'Five line medals', 'medals', 5, 1000),
	count('s200', 'Two hundred stations served', 'stationsServed', 200, 800),
	count('c5000', 'Five thousand crates moved', 'crates', 5000, 800),
	count('ev50', 'Fifty live jobs seized', 'events', 50, 800),
	count('w10000', 'A ten-thousand-dollar week', 'bestWeek', 10000, 1200),
	count('b12', 'Twelve branch offices', 'branches', 12, 1500),
	count('mail500', 'Five hundred mail runs', 'mailRuns', 500, 800),
	count('c10000', 'Ten thousand crates moved', 'crates', 10000, 1500),
	count('d2000', 'Two thousand deliveries', 'deliveries', 2000, 2000),
	count('b16', 'Sixteen branch offices', 'branches', 16, 2500),
	count('w20000', 'A twenty-thousand-dollar week', 'bestWeek', 20000, 2500),
	count('c25000', 'Twenty-five thousand crates moved', 'crates', 25000, 3000),
	count('b20', 'Twenty branch offices', 'branches', 20, 4000),
	{
		id: 'city',
		text: 'Every subway station served: the whole city',
		reward: 5000,
		met: (x) => x.cityLines > 0 && x.cityMedals >= x.cityLines,
		progress: (x) => [x.cityMedals, x.cityLines]
	},
	{
		id: 'network',
		text: 'Every station on the network served, railroads included',
		reward: 15000,
		met: (x) => x.allLines > 0 && x.allMedals >= x.allLines,
		progress: (x) => [x.allMedals, x.allLines]
	}
];
