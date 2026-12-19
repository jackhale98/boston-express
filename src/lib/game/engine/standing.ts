// Standing with the Commission: the gates on the charter ladder that take real days without being timers.
//
// - Good days: service days (the city's own, turning at 4 am local) with at least one on-time delivery in that
//   city. Not in a row; a day away costs nothing. Each charter names how many it needs (Tier.days).
// - The logbook: entries only the real network supplies over time (a weekday rush, a weekend, a late evening,
//   on time through live trouble, lines known on different days). Each is met in person (hand deliveries the
//   player carried and checked in at both ends) or at the desk (ordinary deliveries). The numbers are in
//   LOGBOOK (tuning.ts); which charter asks for which entry is in the city pack (Tier.logbook).
// - Probation: a cargo kind a new charter brings opens at once, one job of it at a time, and holds a full
//   licence once it has run on time on PROBATION_DAYS different days.
//
// A delivery counts on its job's service day (Contract.day), as the ledger and the daily objectives count it.
// Mail runs never count: they run themselves. Everything here is recorded as deliveries happen, in a few
// small numbers per city (GameState.standing), so a save stays small and folding the ledger loses nothing.
import { type CargoKind, type CityPack, type Progress, bostonClock, cityPack, tierIn } from '../meta.ts';
import { WALK } from '../routing.ts';
import { isCommuterId } from '../../netbuild.ts';
import { CARGO, LOGBOOK, PROBATION_DAYS, type LogbookEntry } from './tuning.ts';
import type { GameState, LedgerEntry, Shipment, Standing, Tally } from './types.ts';

/** A service day ("2027-01-11") as a whole number of days since 1 January 1970. */
export const dayNumber = (day: string): number => Math.round(Date.parse(`${day}T00:00:00Z`) / 86_400_000);
/** The day of the week of a day number: 0 Sunday to 6 Saturday. */
export const weekdayOf = (n: number) => (((n + 4) % 7) + 7) % 7;
/** Monday-to-Sunday weeks, numbered: a Saturday and the Sunday after share one. */
export const weekOfNumber = (n: number) => Math.floor((n + 3) / 7);

/** How many lines a line-by-line entry follows before it is met; more are ignored (they can't matter). */
const MAX_LINES = 60;

/** The company's standing in a city, made if it has none yet. */
export function standingIn(s: GameState, city: string): Standing {
	s.standing ??= {};
	return (s.standing[city] ??= {});
}

/** Good days in a city so far. */
export const goodDays = (s: Pick<GameState, 'standing'>, city: string): number => s.standing?.[city]?.good?.[0] ?? 0;

/**
 * The charter a company's record earns in a city: each charter's counts (`need`), its good days and its
 * logbook entries, each charter needing the one before it. A company keeps every charter it holds whatever
 * this says (afterChange only ever moves a charter up).
 */
export function charterReached(city: CityPack, p: Progress, st: Standing | undefined): number {
	let t = 0;
	for (let i = 1; i < city.ladder.length; i++) {
		const tier = city.ladder[i];
		const counts = (Object.keys(tier.need) as (keyof Progress)[]).every((k) => p[k] >= (tier.need[k] ?? 0));
		const days = (st?.good?.[0] ?? 0) >= (tier.days ?? 0);
		const book = (tier.logbook ?? []).every((id) => st?.done?.includes(id));
		if (counts && days && book) t = i;
		else break;
	}
	return t;
}

/** Logbook entries on charters a company at `tier` doesn't hold yet in a city, not yet met. */
export function entriesAhead(city: CityPack, tier: number, st: Standing | undefined): string[] {
	return city.ladder.slice(Math.max(0, tier) + 1).flatMap((t) => t.logbook ?? []).filter((id) => LOGBOOK[id] && !st?.done?.includes(id));
}

// ---------- what a delivery was ----------

/** What the logbook needs to know about a delivery. Fields left out (the ledger keeps no clock times) match nothing that needs them. */
export interface Delivery {
	/** The job's service day, as a day number. */
	day: number;
	kind: CargoKind;
	onTime: boolean;
	/** Carried by the player, checked in at both ends. */
	hand: boolean;
	/** Lines ridden (porter's carts left out). */
	routes: string[];
	/** When it was loaded: minutes after local midnight and the local day of the week (0 Sunday). */
	minute?: number;
	weekday?: number;
	/** Through trouble (Shipment.trouble). */
	trouble?: boolean;
}

/** A delivered shipment, as the logbook sees it. */
export function deliveryOf(sh: Shipment, city: CityPack): Delivery {
	// A hand delivery's clock starts at its pickup (messenger.ts resets acceptedAt there): that is when it was loaded.
	const c = bostonClock(sh.acceptedAt, city.timezone);
	return {
		day: dayNumber(sh.contract.day),
		kind: sh.contract.kind,
		onTime: !!sh.onTime,
		hand: !!sh.carry && sh.carry.startedAt !== undefined,
		routes: [...new Set(sh.lots.flatMap((l) => l.legs.map((g) => g.routeId)))].filter((r) => r !== WALK),
		minute: c.hour * 60 + c.minute,
		weekday: c.weekday,
		trouble: !!sh.trouble
	};
}

/** A ledger line, as the logbook sees it: no clock time and no record of trouble. */
export function deliveryOfLine(l: LedgerEntry): Delivery {
	return {
		day: dayNumber(l.day),
		kind: l.kind,
		onTime: l.onTime,
		hand: typeof l.contractId === 'string' && l.contractId.startsWith('carry:'),
		routes: [...new Set(l.routes ?? [])].filter((r) => r !== WALK)
	};
}

/** Whether a delivery is the kind an entry counts (for line-by-line entries: whether it rode any line that counts). */
function matches(e: LogbookEntry, d: Delivery): boolean {
	const m = e.match;
	switch (m.kind) {
		case 'hours': {
			if (d.minute === undefined || d.weekday === undefined) return false;
			if (m.weekdays && (d.weekday === 0 || d.weekday === 6)) return false;
			return m.from < m.to ? d.minute >= m.from && d.minute < m.to : d.minute >= m.from || d.minute < m.to;
		}
		case 'weekend':
			return weekdayOf(d.day) === 0 || weekdayOf(d.day) === 6;
		case 'trouble':
			return !!d.trouble;
		case 'line':
		case 'railroad':
			return linesOf(e, d).length > 0;
	}
}
const linesOf = (e: LogbookEntry, d: Delivery) => (e.match.kind === 'railroad' ? d.routes.filter((r) => isCommuterId(r)) : d.routes);

// ---------- counting ----------

/** Has a line-by-line entry's line been met? */
function lineMet(e: LogbookEntry, t: Tally, r: string): boolean {
	return (e.field !== undefined && (t.h?.[r] ?? 0) >= e.field) || (t.l?.[r]?.length ?? 0) >= e.desk.days;
}

/** The most lines that can each be given a day of their own (lines met by hand need none). */
function linesOnOwnDays(e: LogbookEntry, t: Tally): number {
	const byHand = Object.keys(t.h ?? {}).filter((r) => (t.h?.[r] ?? 0) >= (e.field ?? Infinity));
	const rest = Object.entries(t.l ?? {}).filter(([r, days]) => !byHand.includes(r) && days.length >= e.desk.days);
	// A small matching of lines to days (each list holds at most as many days as lines are needed).
	const owner = new Map<number, string>();
	const days = new Map(rest);
	const tryLine = (r: string, seen: Set<number>): boolean => {
		for (const d of days.get(r) ?? []) {
			if (seen.has(d)) continue;
			seen.add(d);
			const o = owner.get(d);
			if (o === undefined || tryLine(o, seen)) {
				owner.set(d, r);
				return true;
			}
		}
		return false;
	};
	let n = 0;
	for (const [r] of rest) if (tryLine(r, new Set())) n++;
	return byHand.length + n;
}

/** How many of a line-by-line entry's lines are met so far. */
export function linesMet(e: LogbookEntry, t: Tally | undefined): number {
	if (!t) return 0;
	if (e.ownDay) return linesOnOwnDays(e, t);
	const all = new Set([...Object.keys(t.l ?? {}), ...Object.keys(t.h ?? {})]);
	return [...all].filter((r) => lineMet(e, t, r)).length;
}

/** Whether an entry is met by what its tally holds. */
export function entryMet(e: LogbookEntry, t: Tally | undefined): boolean {
	if (!t) return false;
	if (e.lines) return linesMet(e, t) >= e.lines;
	if (e.field !== undefined && (t.f ?? 0) >= e.field) return true;
	const [counted = 0, , , , all = 0] = t.t ?? [];
	return counted >= e.desk.days && all >= (e.desk.total ?? 0);
}

/** Count a delivery toward one entry's tally. */
function tallyOne(e: LogbookEntry, t: Tally, d: Delivery) {
	if (!matches(e, d)) return;
	const desk = d.onTime || !e.desk.onTime;
	if (e.lines) {
		const keep = Math.max(e.desk.days, e.ownDay ? e.lines : 0);
		for (const r of linesOf(e, d)) {
			if (d.hand && e.field !== undefined) {
				t.h ??= {};
				if (t.h[r] !== undefined || Object.keys(t.h).length < MAX_LINES) t.h[r] = (t.h[r] ?? 0) + 1;
			}
			if (!desk) continue;
			t.l ??= {};
			const days = t.l[r] ?? (Object.keys(t.l).length < MAX_LINES ? (t.l[r] = []) : null);
			if (days && days.length < keep && !days.includes(d.day)) days.push(d.day);
		}
		return;
	}
	if (d.hand && e.field !== undefined) t.f = (t.f ?? 0) + 1;
	if (!desk) return;
	let [counted, day, today, key, all] = t.t ?? [0, -1, 0, -1, 0];
	// A delivery for a day before the last one counted (it can happen across 4 am) adds nothing.
	if (d.day < day) return;
	all++;
	if (d.day !== day) (day = d.day), (today = 0);
	today++;
	const k = e.desk.apart === 'weekend' ? weekOfNumber(d.day) : d.day;
	if (today >= e.desk.perDay && k !== key) counted++, (key = k);
	t.t = [counted, day, today, key, all];
}

/**
 * Count a delivery toward a city's standing: its good day, its cargo's probation and the logbook entries
 * still ahead (`ids`). `parts` leaves some out (the backfill counts the ledger and the kept shipments for
 * different things, so nothing counts twice). Returns what it settled, for the company log.
 */
export function credit(
	st: Standing,
	ids: string[],
	d: Delivery,
	parts: { good?: boolean; probation?: boolean; entries?: (e: LogbookEntry) => boolean } = {}
): { met: string[]; licensed: CargoKind[] } {
	const out = { met: [] as string[], licensed: [] as CargoKind[] };
	if (d.kind === 'mail') return out;
	if (d.onTime && parts.good !== false) {
		const [n, last] = st.good ?? [0, -1];
		if (d.day > last) st.good = [n + 1, d.day];
	}
	const p = st.prob?.[d.kind];
	if (p && d.onTime && parts.probation !== false && d.day > p[1]) {
		p[0]++;
		p[1] = d.day;
		if (p[0] >= PROBATION_DAYS) {
			delete st.prob![d.kind];
			if (!Object.keys(st.prob!).length) delete st.prob;
			out.licensed.push(d.kind);
		}
	}
	for (const id of ids) {
		const e = LOGBOOK[id];
		if (!e || st.done?.includes(id) || (parts.entries && !parts.entries(e))) continue;
		st.log ??= {};
		const t = (st.log[id] ??= {});
		tallyOne(e, t, d);
		if (entryMet(e, t)) {
			(st.done ??= []).push(id);
			delete st.log[id];
			out.met.push(id);
		} else if (!t.t && !t.l && !t.h && !t.f) delete st.log[id];
	}
	if (st.log && !Object.keys(st.log).length) delete st.log;
	return out;
}

/** A delivered shipment counts toward its city's standing. Returns what it settled. */
export function recordDelivery(s: GameState, sh: Shipment) {
	const city = cityPack(sh.city ?? s.city);
	const tier = tierIn(s, city);
	if (tier < 0) return { met: [], licensed: [] };
	const st = standingIn(s, city.id);
	return credit(st, entriesAhead(city, tier, st), deliveryOf(sh, city));
}

// ---------- probation ----------

/** A kind's probation in a city: [on-time days so far, the last], or undefined when it holds a full licence. */
export const probationOf = (s: Pick<GameState, 'standing'>, city: string, kind: CargoKind) => s.standing?.[city]?.prob?.[kind];

/** The kinds a newly reached charter brings go on probation (mail runs itself, and is never on it). */
export function onProbation(s: GameState, city: CityPack, kinds: CargoKind[]): CargoKind[] {
	const put = kinds.filter((k) => k !== 'mail');
	if (!put.length) return [];
	const st = standingIn(s, city.id);
	st.prob ??= {};
	for (const k of put) st.prob[k] ??= [0, -1];
	return put;
}

/** "Heavy freight is on probation: one job at a time until it has run on time on 3 different days (1 so far)." */
export function probationWords(kind: CargoKind, p: [number, number]): string {
	return `${CARGO[kind].label} is on probation: one job at a time until it has run on time on ${PROBATION_DAYS} different days (${p[0]} so far).`;
}

// ---------- the backfill, for saves from before engine 12 ----------

/**
 * Credit a company with what its save still records, city by city: good days and day-by-day entries from the
 * ledger's kept lines (no clock times there), and the clock-time and trouble entries from the finished
 * shipments it keeps (about the last 40), which know when they were loaded. A shipment counts as through
 * trouble if it was held by an alert (a 'held' entry in the kept log). No probation: every kind a company can
 * carry now holds a full licence.
 */
export function backfill(s: GameState) {
	const kept = new Set(s.log.filter((e) => e.code === 'held' && e.shipment).map((e) => e.shipment!));
	for (const city of citiesOf(s)) {
		const tier = tierIn(s, city);
		if (tier < 0) continue;
		const st: Standing = {};
		const ids = entriesAhead(city, tier, st);
		const lines = s.ledger.filter((l) => (l.city ?? s.city) === city.id && typeof l.day === 'string').sort((a, b) => (a.day < b.day ? -1 : a.day > b.day ? 1 : 0));
		const timed = (e: LogbookEntry) => e.match.kind === 'hours' || e.match.kind === 'trouble';
		for (const l of lines) {
			const d = deliveryOfLine(l);
			if (Number.isFinite(d.day)) credit(st, ids, d, { probation: false, entries: (e) => !timed(e) });
		}
		const done = s.shipments
			.filter((sh) => sh.status === 'delivered' && (sh.payout ?? 0) > 0 && sh.contract.kind !== 'mail' && (sh.city ?? s.city) === city.id)
			.sort((a, b) => a.acceptedAt - b.acceptedAt);
		for (const sh of done) {
			if (typeof sh.contract.day !== 'string' || !Array.isArray(sh.lots)) continue;
			const d = deliveryOf(sh, city);
			if (kept.has(sh.id)) d.trouble = true;
			credit(st, ids, d, { good: false, probation: false, entries: timed });
		}
		if (Object.keys(st).length) (s.standing ??= {})[city.id] = st;
	}
}

const citiesOf = (s: GameState): CityPack[] => [s.city, ...Object.keys(s.offices ?? {})].map((c) => cityPack(c));

// ---------- for the screens ----------

/** One logbook entry as the Office shows it. */
export interface LogbookLine {
	id: string;
	name: string;
	done: boolean;
	/** Line-by-line entries: what each of the ways is for ("For each of any 3 lines"). */
	each?: string;
	/** The field way in words, if it has one. */
	field?: string;
	/** The desk way in words. */
	desk: string;
	/** Progress on the desk way (or lines met, for line-by-line entries): have of need, and what is counted. */
	have: number;
	need: number;
	unit: string;
	/** Line-by-line entries: the line furthest along, and its days. */
	best?: { route: string; days: number; of: number };
}

/** An entry's two ways, in words. */
export function entryWords(e: LogbookEntry, city: CityPack): { each?: string; field?: string; desk: string } {
	const m = e.match;
	const per = e.desk.perDay > 1 ? `${e.desk.perDay} on time` : e.desk.onTime ? 'on time' : 'deliveries';
	const rail = city.commuterName ?? 'Commuter Rail';
	switch (m.kind) {
		case 'hours':
			return {
				field: `carry something yourself, picked up ${m.words}`,
				desk: `${per}, loaded ${m.words}, on ${e.desk.perDay > 1 ? 'each of ' : ''}${e.desk.days} different ${m.weekdays ? 'weekdays' : 'days'}`
			};
		case 'weekend':
			return {
				field: 'carry something yourself on a Saturday or Sunday',
				desk: `${per} on each of ${e.desk.days} weekend days, in ${e.desk.days} different weekends`
			};
		case 'trouble':
			return {
				...(e.field ? { field: 'carry something yourself on a line with an alert in force' } : {}),
				desk: e.desk.total
					? `${e.desk.total} on time through live alerts, across ${e.desk.days} different days`
					: `on time through live trouble on ${e.desk.days} different days`
			};
		case 'line':
			return {
				each: `For each of any ${e.lines} lines`,
				...(e.field ? { field: 'carry something yourself on it' } : {}),
				desk: `deliveries on it on ${e.desk.days} different days`
			};
		case 'railroad':
			return { desk: `deliveries by ${rail} on ${e.lines} different lines, each on a different day` };
	}
}

/** The logbook a charter asks for, entry by entry, as far as the company has got. */
export function logbookFor(s: Pick<GameState, 'standing'>, city: CityPack, tierIndex: number): LogbookLine[] {
	const st = s.standing?.[city.id];
	return (city.ladder[tierIndex]?.logbook ?? [])
		.filter((id) => LOGBOOK[id])
		.map((id) => {
			const e = LOGBOOK[id];
			const t = st?.log?.[id];
			const done = !!st?.done?.includes(id);
			const words = entryWords(e, city);
			if (e.lines) {
				// The line furthest along of those not yet met.
				const best = Object.entries(t?.l ?? {})
					.filter(([r]) => !lineMet(e, t!, r))
					.sort((a, b) => b[1].length - a[1].length)[0];
				return {
					id,
					name: e.name,
					done,
					...words,
					have: done ? e.lines : Math.min(e.lines, linesMet(e, t)),
					need: e.lines,
					unit: 'lines',
					...(best && !done && e.desk.days > 1 ? { best: { route: best[0], days: best[1].length, of: e.desk.days } } : {})
				};
			}
			const counted = t?.t?.[0] ?? 0;
			const unit = e.desk.apart === 'weekend' ? 'weekends' : e.match.kind === 'hours' && e.match.weekdays ? 'weekdays' : 'days';
			return { id, name: e.name, done, ...words, have: done ? e.desk.days : Math.min(e.desk.days, counted), need: e.desk.days, unit };
		});
}


// ---------- an uploaded save ----------

const isInt = (x: unknown): x is number => Number.isInteger(x) && Math.abs(x as number) < 1e7;
const isPair = (x: unknown): x is [number, number] => Array.isArray(x) && x.length === 2 && x.every(isInt);

/**
 * A save's standing as a device sent it, kept only where it is well formed (cities, entries and kinds the
 * game knows, small whole numbers, a few lines), so a damaged or hand-made one can't upset the server's tick.
 */
export function cleanStanding(raw: unknown, cities: string[]): Record<string, Standing> | undefined {
	if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return undefined;
	const out: Record<string, Standing> = {};
	for (const [city, v] of Object.entries(raw as Record<string, unknown>)) {
		if (!cities.includes(city) || !v || typeof v !== 'object') continue;
		const r = v as Standing;
		const st: Standing = {};
		if (isPair(r.good) && r.good[0] >= 0) st.good = [r.good[0], r.good[1]];
		if (Array.isArray(r.done)) st.done = [...new Set(r.done.filter((id) => typeof id === 'string' && Object.hasOwn(LOGBOOK, id)))];
		if (r.prob && typeof r.prob === 'object')
			for (const [k, p] of Object.entries(r.prob)) if (Object.hasOwn(CARGO, k) && isPair(p)) (st.prob ??= {})[k as CargoKind] = [p[0], p[1]];
		if (r.log && typeof r.log === 'object')
			for (const [id, t] of Object.entries(r.log)) {
				if (!Object.hasOwn(LOGBOOK, id) || !t || typeof t !== 'object') continue;
				const c: Tally = {};
				if (Array.isArray(t.t) && t.t.length === 5 && t.t.every(isInt)) c.t = [t.t[0], t.t[1], t.t[2], t.t[3], t.t[4]];
				if (isInt(t.f)) c.f = t.f;
				const lines = (x: unknown) => (x && typeof x === 'object' && !Array.isArray(x) ? Object.entries(x as Record<string, unknown>).slice(0, MAX_LINES) : []);
				for (const [r2, days] of lines(t.l)) if (Array.isArray(days) && days.length <= 10 && days.every(isInt)) (c.l ??= {})[r2.slice(0, 64)] = [...days];
				for (const [r2, n] of lines(t.h)) if (isInt(n)) (c.h ??= {})[r2.slice(0, 64)] = n;
				if (Object.keys(c).length) (st.log ??= {})[id] = c;
			}
		if (Object.keys(st).length) out[city] = st;
	}
	return Object.keys(out).length ? out : undefined;
}
