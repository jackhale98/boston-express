// What a delivery pays.
import { BRANCH_PAY, type Branch, MEDAL_PAY, MEDAL_PAY_CAP } from '../company.ts';
import { perks } from './career.ts';
import { type CityPack, cityPack, tierIn, trustBonus, unlocked } from '../meta.ts';
import { WALK } from '../routing.ts';
import { CARGO, crackShare, EARLY, LATE, onTimeBonus, payFloor, refundShare } from './tuning.ts';
import type { Contract, GameState, Shipment } from './types.ts';

// ---------- pay ----------

/** Full pay (plus on-time bonus, and a little more well inside the window) inside it, then a straight decline to the floor. */
export function timeFactor(elapsedMin: number, windowMin: number, bonus: number, floor = 0.25, decay = 2): number {
	if (elapsedMin <= windowMin * EARLY.within) return 1 + bonus + EARLY.bonus;
	if (elapsedMin <= windowMin) return 1 + bonus;
	const over = (elapsedMin - windowMin) / (decay * windowMin);
	const start = Math.max(floor, 1 - LATE.drop);
	return Math.max(floor, start - (start - floor) * over);
}

/** What a job pays at full speed. A company with the city's rescue division gets more for rescues. */
export function basePay(c: Contract, city?: CityPack, tier = 0): number {
	const rescue = c.rescue ? (city && unlocked(city, tier, 'rescue') ? 2.2 : 1.8) : 1;
	const drop = c.via ? 1.25 : 1;
	return ((c.rate * c.crates * Math.max(10, c.bestMin)) / 9) * rescue * drop * (c.bonus ?? 1);
}

export function repBonus(state: GameState, routes: string[]): number {
	const rail = routes.filter((r) => r !== WALK);
	const pts = rail.reduce((s, r) => s + (state.rep[r] ?? 0), 0) / Math.max(1, rail.length);
	return Math.min(0.2, pts * 0.02);
}


export function payAt(s: GameState, sh: Shipment, minutes: number, stamps?: Set<string>) {
	const routes = [...new Set(sh.lots.flatMap((l) => l.legs.map((g) => g.routeId)))];
	const spec = CARGO[sh.contract.kind];
	const floor = payFloor(s.upgrades.insurance);
	const tf = timeFactor(minutes, sh.window, onTimeBonus(s.upgrades.telegraph), floor, spec.decay);
	const local = stamps && (stamps.has(sh.contract.from) || stamps.has(sh.contract.to)) ? 0.1 : 0;
	const trust = sh.contract.client ? trustBonus(s.clients[sh.contract.client]?.trust ?? 0) : 0;
	const cracks = (1 - crackShare(s.upgrades.porters)) ** (sh.cracks ?? 0) * Math.max(0, 1 - (sh.cracked ?? 0) / Math.max(1, sh.contract.crates));
	const onTime = minutes <= sh.window;
	const branch = (s.branches ?? []).some((b) => b.station === sh.contract.from || b.station === sh.contract.to) ? BRANCH_PAY : 0;
	const medals = medalBonus(s, routes);
	const rush = /#rush\d+$/.test(sh.contract.id) ? perks(s).rush : 0;
	const city = cityPack(sh.city ?? s.city);
	let pay = basePay(sh.contract, city, tierIn(s, city)) * tf * (1 + repBonus(s, routes) + local + trust + branch + medals + rush) * sh.payMul * cracks;
	// Insurance covers the tariff priority's guarantee doesn't already pay back.
	if (!onTime && s.upgrades.insurance) pay += (sh.tariff - (sh.guarantee ?? 0)) * refundShare(s.upgrades.insurance) * (minutes > 2 * sh.window ? 1 : 0);
	return { pay: Math.round(pay), minutes, routes, onTime };
}

/** Line medals pay a little extra on every job that rides those lines. */
export function medalBonus(s: GameState, routes: string[]): number {
	const won = new Set((s.medals ?? []).map((m) => m.routeId));
	return Math.min(won.size ? perks(s).medalCap : MEDAL_PAY_CAP, routes.filter((r) => won.has(r)).length * MEDAL_PAY);
}

/** The city a branch stands in. */
export const branchCity = (s: Pick<GameState, 'city'>, b: Branch) => b.city ?? s.city;
/** The company's branches in one city: each city prices its own, so a new city's first branch costs a first branch's price. */
export const branchesIn = (s: Pick<GameState, 'city' | 'branches'>, city: string) => (s.branches ?? []).filter((b) => branchCity(s, b) === city);
export const hasBranch = (s: GameState, station: string) => (s.branches ?? []).some((b) => b.station === station);
