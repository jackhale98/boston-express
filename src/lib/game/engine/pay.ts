// What a delivery pays.
import { BRANCH_PAY, type Branch, MEDAL_PAY, MEDAL_PAY_CAP } from '../company.ts';
import { perks } from './career.ts';
import { type CityPack, type Condition, cityPack, combine, conditions, tierIn, trustBonus, unlocked } from '../meta.ts';
import { type Leg, plan, WALK } from '../routing.ts';
import { forCompany, graphFor } from './movement.ts';
import { CARGO, crackShare, EARLY, LATE, onTimeBonus, payFloor, refundShare } from './tuning.ts';
import type { AlertView, Contract, Ctx, GameState, Shipment } from './types.ts';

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

/** The hour's pay a job is taken on (rush hour, snow, late night); the railroad and the mail never more than 1.2. */
export function payMulFor(c: Pick<Contract, 'kind'>, conds: Condition[]): number {
	const m = combine(conds).payMul;
	return c.kind === 'mainline' || c.kind === 'mail' ? Math.min(m, 1.2) : m;
}

/**
 * What a job pays if taken now and delivered on time (inside its window, short of the early bonus), worked out by
 * payAt itself: the company's own quicker way where it has one (forCompany), reputation and medals on the lines
 * its quickest way rides (or `legs`), the client's trust, the Telegraph's on-time bonus, branches, stamps, a rush
 * job's bonus and the hour's pay. What the board shows, and its $ a minute.
 */
export function quotedPay(s: GameState, ctx: Ctx, c: Contract, o: { legs?: Leg[]; alerts?: AlertView[] } = {}): number {
	const job = forCompany(s, ctx, c);
	let legs = o.legs;
	if (!legs) {
		const g = graphFor(s, ctx);
		const a = plan(ctx.net, g, job.from, job.via ?? job.to);
		const b = job.via ? plan(ctx.net, g, job.via, job.to) : [];
		legs = [...(a ?? []), ...(b ?? [])];
	}
	const window = Math.max(1, job.windowMin);
	const sh: Shipment = {
		id: 'quote',
		...(ctx.city.id !== s.city ? { city: ctx.city.id } : {}),
		contract: job,
		acceptedAt: ctx.now,
		tariff: 0,
		window,
		payMul: payMulFor(job, conditions(ctx.now, o.alerts ?? [], ctx.city.timezone)),
		service: 'standard',
		status: 'active',
		lots: [{ id: 'quote.1', crates: job.crates, legs, leg: 0, at: job.from, state: 'waiting', readyAt: ctx.now }]
	};
	return payAt(s, sh, window, ctx.stamps).pay;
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
