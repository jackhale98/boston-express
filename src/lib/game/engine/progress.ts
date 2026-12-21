// The company over time: rent, medals, history, objectives and the weekly ledger.
import type { Network } from '../../network.svelte';
import { MEDAL_PAY, MILESTONES, type MilestoneStats, medalLines, medalReward } from '../company.ts';
import { type CityPack, DEFAULT_CITY, type Progress, chartersTo, homeOf, objectiveOpen, tierIn, weekOf } from '../meta.ts';
import { charterReached, onProbation } from './standing.ts';
import { PROBATION_DAYS } from './tuning.ts';
import { branchCity, totalRent } from './pay.ts';
import { WALK, isBoatRoute, isBusRoute } from '../routing.ts';
import { dayOf, hash } from './clock.ts';
import { log, name } from './text.ts';
import type { Ctx, GameState, LedgerEntry, Totals } from './types.ts';
import { isCommuterId } from '../../netbuild.ts';
import { CAREER, careerProfit, careerRank, perks } from './career.ts';
import { settleBookings } from './bookings.ts';
import { fittings, isHeadquarters, moveIn } from './building.ts';

/** How many service days of jobs the ledger keeps line by line. */
export const LEDGER_KEEP_DAYS = 60;

const NO_TOTALS = (): Totals => ({ profit: 0, deliveries: 0, onTime: 0, onTimeBoard: 0, mailRuns: 0, rescues: 0, events: 0, crates: 0, commuterRuns: 0, lines: [], stations: [] });
const isCommuter = (l: LedgerEntry) => l.routes.some((r) => isCommuterId(r));

/**
 * Fold ledger lines older than the kept window into the company's lifetime totals, so a save stays small
 * however long it is played. Every lifelong count reads the totals as well as the lines.
 */
export function foldLedger(s: GameState, now: number) {
	const cutoff = dayOf(now - LEDGER_KEEP_DAYS * 86_400_000, homeOf(s).timezone);
	if (s.ledger.every((l) => l.day >= cutoff)) return;
	s.totals ??= {};
	const keep: LedgerEntry[] = [];
	for (const l of s.ledger) {
		if (l.day >= cutoff) {
			keep.push(l);
			continue;
		}
		const t = (s.totals[l.city ?? s.city] ??= NO_TOTALS());
		const board = l.kind !== 'mail';
		t.profit = (t.profit ?? 0) + l.payout - l.tariff;
		if (board) t.deliveries++;
		else t.mailRuns++;
		if (l.onTime) {
			t.onTime++;
			if (board) t.onTimeBoard++;
		}
		if (l.rescue) t.rescues++;
		if (l.event) t.events++;
		if (isCommuter(l)) t.commuterRuns++;
		t.crates += l.crates ?? 6;
		for (const r of l.routes) if (r !== WALK && !t.lines.includes(r)) t.lines.push(r);
		if (l.to && !t.stations.includes(l.to)) t.stations.push(l.to);
	}
	s.ledger = keep;
}

/** The lifetime totals for a city, or for every city when none is named. */
export function totalsOf(s: GameState, city?: string): Totals {
	const all = s.totals ?? {};
	const parts = city ? (all[city] ? [all[city]] : []) : Object.values(all);
	const out = NO_TOTALS();
	for (const t of parts) {
		out.profit = (out.profit ?? 0) + (t.profit ?? 0);
		out.deliveries += t.deliveries;
		out.onTime += t.onTime;
		out.onTimeBoard += t.onTimeBoard;
		out.mailRuns += t.mailRuns;
		out.rescues += t.rescues;
		out.events += t.events;
		out.crates += t.crates;
		out.commuterRuns += t.commuterRuns;
		out.lines = [...new Set([...out.lines, ...t.lines])];
		out.stations = [...new Set([...out.stations, ...t.stations])];
	}
	return out;
}

/** The city a line belongs to, by its id: other cities' carry a prefix (`nyc:A`); Boston's MBTA ids have none. */
export const cityOfRoute = (routeId: string) => /^([a-z]+):/.exec(routeId)?.[1] ?? DEFAULT_CITY;

/** What the company has done in a city (every city when none is named): the charter ladder's measure. */
export function progressOf(s: GameState, city?: string): Progress {
	const ledger = city ? s.ledger.filter((l) => (l.city ?? s.city) === city) : s.ledger;
	const t = totalsOf(s, city);
	const lines = new Set([...t.lines, ...ledger.flatMap((l) => l.routes.filter((r) => r !== WALK))]);
	return {
		deliveries: t.deliveries + ledger.filter((l) => l.kind !== 'mail').length,
		onTime: t.onTime + ledger.filter((l) => l.onTime).length,
		// Reputation on that city's lines: Boston's standing doesn't open New York's charters.
		repTotal: Object.entries(s.rep).reduce((a, [r, n]) => a + (!city || cityOfRoute(r) === city ? n : 0), 0),
		lines: lines.size,
		mailRuns: t.mailRuns + ledger.filter((l) => l.kind === 'mail').length,
		rescues: t.rescues + ledger.filter((l) => l.rescue).length,
		medals: (s.medals ?? []).filter((m) => !city || cityOfRoute(m.routeId) === city).length
	};
}

/** Set the company's charter in a city: its own in the home city, the office's elsewhere. */
function setTierIn(s: GameState, city: CityPack, tier: number) {
	if (city.id === s.city) s.charters = chartersTo(city, tier, s.charters);
	else if (s.offices[city.id]) s.offices[city.id].charters = chartersTo(city, tier, s.offices[city.id].charters);
}


export function afterChange(s: GameState, ctx: Ctx, changed = true) {
	foldLedger(s, ctx.now);
	payUpkeep(s, ctx);
	settleBookings(s, ctx);
	if (changed) {
		awardMedals(s, ctx);
		const wk = weekProfit(s, dayOf(ctx.now, homeOf(s).timezone));
		if (wk > (s.bestWeek ?? 0)) s.bestWeek = wk;
		awardMilestones(s, ctx);
		promote(s, ctx);
	}
	// Charters only ever go up, city by city, on what the company has done there.
	const city = ctx.city;
	let tier = tierIn(s, city);
	if (tier < 0) return; // no office here: nothing to earn
	// Counts, good days and the Commission's logbook (standing.ts).
	const reachedHere = charterReached(city, progressOf(s, city.id), s.standing?.[city.id]);
	while (tier < reachedHere) {
		tier++;
		setTierIn(s, city, tier);
		// What it brings opens at once, each new kind of cargo on probation: one job of it at a time for now.
		const kinds = onProbation(s, city, city.ladder[tier].kinds);
		const prob = kinds.length
			? ` New cargo is on probation: one job of each kind at a time, until it has run on time on ${PROBATION_DAYS} different days.`
			: '';
		log(s, ctx, 'new-charter', `New charter: ${city.ladder[tier].name}. ${city.ladder[tier].rule}${prob}`);
	}
	// The charter that opens branch offices moves the company out of its rented room (building.ts).
	moveIn(s, ctx);
	// Daily objectives pay out as soon as they are met.
	const day = dayOf(ctx.now, city.timezone);
	for (const o of objectivesFor(city, day, tier)) {
		const key = city.id === s.city ? `${day}:${o.id}` : `${day}:${city.id}:${o.id}`;
		if (s.objectivesDone.includes(key) || !objectiveMet(s, o.id, day, city.id)) continue;
		s.objectivesDone.push(key);
		s.cash += o.reward;
		log(s, ctx, 'objective', `Objective met: ${o.text}. Bonus $${o.reward}.`);
	}
	if (s.objectivesDone.length > 60) s.objectivesDone = s.objectivesDone.slice(-60);
}

/** A career rank reached: logged once, and never taken back. */
export function promote(s: GameState, ctx: Ctx) {
	const { index } = careerRank(careerProfit(s));
	if (index <= (s.rank ?? 0)) return;
	for (let i = (s.rank ?? 0) + 1; i <= index; i++) {
		const r = CAREER[i];
		log(s, ctx, 'promoted', `Promoted to ${r.name}.${r.perk ? ` ${r.perk}.` : ''}`);
	}
	s.rank = index;
}

/**
 * Branch rent is due for each service day the company did business; days away cost nothing, so a week off
 * never closes an office. A company that can't pay closes its newest branch.
 */
export function payUpkeep(s: GameState, ctx: Ctx) {
	const day = dayOf(ctx.now, homeOf(s).timezone);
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
	const due = Math.round(totalRent(s) * (1 - perks(s).rent));
	s.cash -= due;
	log(s, ctx, 'rent-paid', `Branch rent paid: $${due} for ${s.branches.length} office${s.branches.length === 1 ? '' : 's'}.`);
	// The newest branch goes first; never the one headquarters stands at.
	while (s.cash < 0) {
		const i = s.branches.findLastIndex((b) => !isHeadquarters(s, b));
		if (i < 0) break;
		const [b] = s.branches.splice(i, 1);
		const back = fittings(s, b, branchCity(s, b));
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
	const t = totalsOf(s);
	const lines = linesFor(net);
	const city = lines.filter((l) => !l.commuter);
	const won = new Set(s.medals.map((m) => m.routeId));
	return {
		deliveries: t.deliveries + board.length,
		crates: t.crates + s.ledger.reduce((a, l) => a + (l.crates ?? 6), 0),
		onTime: t.onTimeBoard + board.filter((l) => l.onTime).length,
		mailRuns: t.mailRuns + s.ledger.length - board.length,
		rescues: t.rescues + s.ledger.filter((l) => l.rescue).length,
		events: t.events + s.ledger.filter((l) => l.event).length,
		branches: s.branches.length,
		medals: s.medals.length,
		cityMedals: city.filter((l) => won.has(l.id)).length,
		cityLines: city.length,
		allMedals: lines.filter((l) => won.has(l.id)).length,
		allLines: lines.length,
		linesUsed: new Set([...t.lines, ...s.ledger.flatMap((l) => l.routes.filter((r) => r !== WALK))]).size,
		commuterRuns: t.commuterRuns + s.ledger.filter(isCommuter).length,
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
			const before = new Set([...totalsOf(s, city).stations, ...mine.filter((l) => l.day < day).map((l) => l.to)]);
			return today.some((l) => l.to && !before.has(l.to));
		}
		case 'heavy':
			return today.some((l) => l.kind === 'heavy');
		case 'fresh':
			return today.some((l) => l.kind === 'perishables' && l.onTime);
		case 'commuter':
			return today.some((l) => l.routes.some((r) => isCommuterId(r)));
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
