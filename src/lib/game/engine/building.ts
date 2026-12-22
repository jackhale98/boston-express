// The company's building in each city (audit/09-headquarters.md): a rented room above a shop on the first day, a
// small building of its own with the charter that opens branch offices (free and automatic; the old room stays on
// as the first branch), and headquarters downtown, bought with the charter after it (Mainline in Boston, Railroads
// in New York). The city pack says which charters: `branches` moves the company into its own building,
// `headquarters` offers the move downtown. A city whose pack has no `headquarters` charter stops at the second
// stage. Nothing here hides or blocks a feature: the stage only says which building is drawn.
import { type CityPack, cityPack, featureTier, stageFor, stageHeld, tierIn, unlocked } from '../meta.ts';
import { AGENCY, branchCost } from '../company.ts';
import { dayOf } from './clock.ts';
import { branchCity, branchesIn, totalRent } from './pay.ts';
import { log, name } from './text.ts';
import type { Branch } from '../company.ts';
import type { Building, Ctx, GameState, Stage } from './types.ts';

export type { Building, Stage };

/**
 * The move downtown: about a week of a company's income when the charter that offers it arrives (Boston's
 * Mainline, New York's Railroads), from the simulator (scripts/sim/run.ts, its "at the move" line, run for each
 * city): see audit/09-headquarters.md.
 */
export const HQ_PRICE = 14_000;

/** Switches for the simulator (scripts/sim): the old room kept as the first branch on the move. */
export const HQ = { oldRoom: true };

const FIRST: Building = { stage: 1 };

/** The company's building in a city: the home city's on the company, another city's in its office. */
export function buildingIn(s: Pick<GameState, 'city' | 'building' | 'offices'>, city: string): Building {
	if (city === s.city) return s.building ?? FIRST;
	return s.offices?.[city]?.building ?? FIRST;
}

export const stageIn = (s: Pick<GameState, 'city' | 'building' | 'offices'>, city: string): Stage => buildingIn(s, city).stage;

export function setBuilding(s: GameState, city: string, b: Building) {
	if (city === s.city) s.building = b;
	else if (s.offices[city]) s.offices[city].building = b;
}

export { stageFor, stageHeld };

/** The charter that offers the move downtown in a city, or -1 where it isn't offered yet. */
export const moveTier = (city: CityPack) => featureTier(city, 'headquarters');

/** What the move downtown costs in a city (the same everywhere for now). */
export const moveCost = (_city: CityPack) => HQ_PRICE;

/** The move downtown can be bought here now: the charter is held and the company is in its own building. */
export function moveOpen(s: GameState, city: CityPack): boolean {
	return stageIn(s, city.id) === 2 && unlocked(city, tierIn(s, city), 'headquarters');
}

/**
 * How near the next move is, from 0 to 1: the scaffolding over the roof. In the rented room, the deliveries
 * toward the charter that brings the company's own building; in that building, the deliveries toward the
 * charter that offers headquarters, then the cash toward its price. At headquarters, none.
 */
export function nearness(s: GameState, city: CityPack, deliveries: number): number {
	const stage = stageIn(s, city.id);
	const toward = (f: 'branches' | 'headquarters') => {
		const at = featureTier(city, f);
		if (at < 0) return 0;
		const need = Math.max(...city.ladder.slice(0, at + 1).map((t) => t.need.deliveries ?? 0), 1);
		return Math.max(0, Math.min(1, deliveries / need));
	};
	if (stage === 1) return toward('branches');
	if (stage === 2) {
		if (moveTier(city) < 0) return 0;
		if (!moveOpen(s, city)) return 0.6 * toward('headquarters');
		return 0.6 + 0.4 * Math.max(0, Math.min(1, s.cash / moveCost(city)));
	}
	return 0;
}

/** The station the company has used most in a city (picked up from or delivered to), from the kept ledger. */
export function busiestStation(s: GameState, city: string, known: (id: string) => boolean): string | null {
	const n = new Map<string, number>();
	for (const l of s.ledger) {
		if ((l.city ?? s.city) !== city || l.kind === 'mail') continue;
		for (const x of [l.from, l.to]) if (x && known(x)) n.set(x, (n.get(x) ?? 0) + 1);
	}
	let best: string | null = null;
	for (const [id, k] of n) if (!best || k > n.get(best)! || (k === n.get(best)! && id < best)) best = id;
	return best;
}

/**
 * The free move into the company's own building, as soon as the charter that brings it is held in the city
 * being played. The old room becomes the first branch, at the station the company has used most there, with no
 * fitting-out to pay (it carries rent like any branch). A company that already has a branch in the city keeps
 * what it has: no second free one.
 */
export function moveIn(s: GameState, ctx: Ctx) {
	const city = ctx.city;
	const tier = tierIn(s, city);
	if (tier < 0) return;
	const b = buildingIn(s, city.id);
	if (b.stage >= stageFor(city, tier)) return;
	setBuilding(s, city.id, { ...b, stage: stageFor(city, tier) });
	const at = HQ.oldRoom && !branchesIn(s, city.id).length ? busiestStation(s, city.id, (id) => !!ctx.net.stations[id]) : null;
	if (at) {
		if (!s.branches.length) s.upkeepDay = dayOf(ctx.now, cityPack(s.city).timezone);
		s.branches.push({ station: at, openedAt: ctx.now, day: dayOf(ctx.now, city.timezone), ...(city.id !== s.city ? { city: city.id } : {}), old: true });
	}
	log(
		s,
		ctx,
		'moved',
		at
			? `The company moves into a building of its own in ${city.name}. The old room at ${name(ctx, at)} stays on as your first branch, at no cost: rent $${totalRent(s)} a day.`
			: `The company moves into a building of its own in ${city.name}.`
	);
}

/** The move downtown, bought: headquarters in a branch the company runs there (the old room, unless it names another). */
export function moveDowntown(s: GameState, ctx: Ctx, station?: string): string | null {
	const city = ctx.city;
	const branches = branchesIn(s, city.id);
	const at = station ? branches.find((b) => b.station === station)?.station : branches[0]?.station;
	if (station && !at) return 'Headquarters goes into one of your branches.';
	const cost = moveCost(city);
	if (s.cash < cost) return `The move downtown costs $${cost.toLocaleString('en-US')}.`;
	s.cash -= cost;
	setBuilding(s, city.id, { ...buildingIn(s, city.id), stage: 3, ...(at ? { station: at } : {}) });
	log(s, ctx, 'moved', `Headquarters moves downtown${at ? `, into the ${name(ctx, at)} branch` : ''}, for $${cost.toLocaleString('en-US')}.`);
	return null;
}

/**
 * What a branch's fittings fetch when it closes: 40% of the price of the newest (the old room cost nothing), and
 * 40% of an agency's. Asked once it's off the company's list.
 */
export const fittings = (s: GameState, b: Pick<Branch, 'old' | 'room'>, city: string) =>
	Math.round(((b.old ? 0 : branchCost(branchesIn(s, city).length)) + (b.room ? AGENCY.price : 0)) * 0.4);

/** Headquarters downtown stands at this branch: it can't be closed, by the player or for unpaid rent. */
export function isHeadquarters(s: Pick<GameState, 'city' | 'building' | 'offices'>, b: Branch): boolean {
	const at = buildingIn(s, branchCity(s, b));
	return at.stage === 3 && at.station === b.station;
}
