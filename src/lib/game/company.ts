// The long game: branch offices at real stations, line medals for serving every station on a line,
// and a company history of named milestones. Pure data and functions; the engine applies them.
import type { Network } from '../network.svelte';

// ---------- branch offices ----------

/** Branches open with the Perishables charter, once the company has a little capital. */
export const BRANCH_TIER = 2;
/** Each branch costs more than the last: a long ladder to climb. */
export const branchCost = (owned: number) => Math.round((400 * 1.4 ** owned) / 10) * 10;
/** Daily upkeep of the n-th branch (0-based): rent, a clerk and a stove. */
export const branchUpkeep = (index: number) => 12 + 4 * index;
export const totalUpkeep = (owned: number) => Array.from({ length: owned }, (_, i) => branchUpkeep(i)).reduce((a, b) => a + b, 0);
/** Deliveries that start or end at one of your branches pay this much more. */
export const BRANCH_PAY = 0.15;
/** Handling at your own branch: a clerk is waiting with a hand truck. */
export const BRANCH_HANDLING_MIN = 1;

export interface Branch {
	station: string;
	openedAt: number;
	day: string; // service day it opened
}

// ---------- line medals ----------

/** Lines that carry a medal: every subway and streetcar line, and every Commuter Rail line. */
export function medalLines(net: Network): { id: string; name: string; stations: string[]; commuter: boolean }[] {
	return net.routes
		.filter((r) => r.id !== 'CR-Foxboro')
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

/** A medal adds this much to pay on any job that rides its line; several medals stack to a cap. */
export const MEDAL_PAY = 0.05;
export const MEDAL_PAY_CAP = 0.2;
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
	count('cr1', 'First Commuter Rail consignment', 'commuterRuns', 1, 60),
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
	count('m5', 'Five line medals', 'medals', 5, 1000),
	count('b12', 'Twelve branch offices', 'branches', 12, 1500),
	count('c10000', 'Ten thousand crates moved', 'crates', 10000, 1500),
	{
		id: 'city',
		text: 'Every subway and streetcar station served: the whole city',
		reward: 5000,
		met: (x) => x.cityLines > 0 && x.cityMedals >= x.cityLines,
		progress: (x) => [x.cityMedals, x.cityLines]
	}
];
