// The company over time: rent, medals, history, objectives and the weekly ledger.
import type { Network } from '../../network.svelte';
import { MEDAL_PAY, MILESTONES, type MilestoneStats, branchCost, medalLines, medalReward, totalUpkeep } from '../company.ts';
import { type CityPack, type Progress, objectiveOpen, tierIn, tierReached, weekOf } from '../meta.ts';
import { WALK, isBoatRoute, isBusRoute } from '../routing.ts';
import { dayOf, hash } from './clock.ts';
import { log, name } from './text.ts';
import type { Ctx, GameState } from './types.ts';

/** What the company has done in a city (every city when none is named): the charter ladder's measure. */
export function progressOf(s: GameState, city?: string): Progress {
	const ledger = city ? s.ledger.filter((l) => (l.city ?? s.city) === city) : s.ledger;
	const lines = new Set(ledger.flatMap((l) => l.routes.filter((r) => r !== WALK)));
	return {
		deliveries: ledger.filter((l) => l.kind !== 'mail').length,
		onTime: ledger.filter((l) => l.onTime).length,
		repTotal: Object.values(s.rep).reduce((a, b) => a + b, 0),
		lines: lines.size,
		mailRuns: ledger.filter((l) => l.kind === 'mail').length,
		rescues: ledger.filter((l) => l.rescue).length
	};
}

/** Set the company's charter in a city: its own in the home city, the office's elsewhere. */
function setTierIn(s: GameState, city: CityPack, tier: number) {
	if (city.id === s.city) s.tier = tier;
	else if (s.offices[city.id]) s.offices[city.id].tier = tier;
}


export function afterChange(s: GameState, ctx: Ctx, changed = true) {
	payUpkeep(s, ctx);
	if (changed) {
		awardMedals(s, ctx);
		const wk = weekProfit(s, dayOf(ctx.now));
		if (wk > (s.bestWeek ?? 0)) s.bestWeek = wk;
		awardMilestones(s, ctx);
	}
	// Charters only ever go up, city by city, on what the company has done there.
	const city = ctx.city;
	let tier = tierIn(s, city);
	if (tier < 0) return; // no office here: nothing to earn
	const reachedHere = tierReached(city, progressOf(s, city.id));
	while (tier < reachedHere) {
		tier++;
		setTierIn(s, city, tier);
		log(s, ctx, 'new-charter', `New charter: ${city.ladder[tier].name}. ${city.ladder[tier].rule}`);
	}
	// Daily objectives pay out as soon as they are met.
	const day = dayOf(ctx.now);
	for (const o of objectivesFor(city, day, tier)) {
		const key = city.id === s.city ? `${day}:${o.id}` : `${day}:${city.id}:${o.id}`;
		if (s.objectivesDone.includes(key) || !objectiveMet(s, o.id, day, city.id)) continue;
		s.objectivesDone.push(key);
		s.cash += o.reward;
		log(s, ctx, 'objective', `Objective met: ${o.text}. Bonus $${o.reward}.`);
	}
	if (s.objectivesDone.length > 60) s.objectivesDone = s.objectivesDone.slice(-60);
}

/**
 * Branch rent is due for each service day the company did business; days away cost nothing, so a week off
 * never closes an office. A company that can't pay closes its newest branch.
 */
export function payUpkeep(s: GameState, ctx: Ctx) {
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
	log(s, ctx, 'rent-paid', `Branch rent paid: $${due} for ${s.branches.length} office${s.branches.length === 1 ? '' : 's'}.`);
	while (s.cash < 0 && s.branches.length) {
		const b = s.branches.pop()!;
		const back = Math.round(branchCost(s.branches.length) * 0.4);
		s.cash += back;
		log(s, ctx, 'branch-lost', `The ${name(ctx, b.station)} branch closed: the rent couldn’t be paid. Its fittings sold for $${back}.`);
	}
}

export const linesCache = new WeakMap<Network, ReturnType<typeof medalLines>>();
export function linesFor(net: Network) {
	let l = linesCache.get(net);
	if (!l) linesCache.set(net, (l = medalLines(net)));
	return l;
}

/** A line medal for serving every station on a line. */
export function awardMedals(s: GameState, ctx: Ctx) {
	const served = new Set(s.served);
	const won = new Set(s.medals.map((m) => m.routeId));
	for (const l of linesFor(ctx.net)) {
		if (won.has(l.id) || !l.stations.every((x) => served.has(x))) continue;
		const reward = medalReward(l.stations.length);
		s.medals.push({ routeId: l.id, t: ctx.now });
		s.cash += reward;
		log(s, ctx, 'medal', `Line medal: every station on the ${l.name} served. Bonus $${reward}, and jobs on the line pay ${Math.round(MEDAL_PAY * 100)}% more.`);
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

export function awardMilestones(s: GameState, ctx: Ctx) {
	const have = new Set(s.milestones.map((m) => m.id));
	if (have.size === MILESTONES.length) return;
	const x = milestoneStats(s, ctx.net);
	for (const m of MILESTONES) {
		if (have.has(m.id) || !m.met(x)) continue;
		s.milestones.push({ id: m.id, t: ctx.now });
		s.cash += m.reward;
		log(s, ctx, 'history', `Company history: ${m.text}.${m.reward ? ` Bonus $${m.reward}.` : ''}`);
	}
}


/** Three objectives a day, the same for every company at the same tier. */
export function objectivesFor(city: CityPack, day: string, tier: number) {
	const pool = city.objectives.filter((o) => objectiveOpen(city, o, tier));
	const out: typeof pool = [];
	let h = hash(`obj|${day}`);
	while (out.length < 3 && out.length < pool.length) {
		const o = pool[h % pool.length];
		if (!out.includes(o)) out.push(o);
		h = Math.imul(h ^ (h >>> 13), 2654435761) >>> 0;
	}
	return out;
}

export function objectiveMet(s: GameState, id: string, day: string, city?: string): boolean {
	const mine = city ? s.ledger.filter((l) => (l.city ?? s.city) === city) : s.ledger;
	const today = mine.filter((l) => l.day === day);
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
			const before = new Set(mine.filter((l) => l.day < day).map((l) => l.to));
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
