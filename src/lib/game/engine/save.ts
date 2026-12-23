// A new company, and bringing an older save up to the current engine.
import { BOSTON } from '../city/boston.ts';
import type { CityPack } from '../city/pack.ts';
import { CITIES, DEFAULT_CITY, chartersTo, cityPack, heldIndex, stageHeld, tierIndex, tierReached } from '../meta.ts';
import { CITY_UPGRADES, levelsAllowed } from './levels.ts';
import { careerProfit, careerRank } from './career.ts';
import { progressOf } from './progress.ts';
import { backfill } from './standing.ts';
import { LOG_CODES, type LogCode } from './text.ts';
import { NO_UPGRADES } from './tuning.ts';

import type { GameState, LedgerEntry, LogEntry } from './types.ts';

export const ENGINE_VERSION = 17;

/** New York's ladder while saves still held a position on it (up to engine 11): Street routes joined it later. */
const NYC_LADDER_11 = ['cartage', 'heavy', 'perishables', 'trunk', 'harbor', 'mail', 'rules', 'rescue'];
/** A position on a city's ladder as engine 11 had it, as a position on the ladder now. */
function positionNow(city: CityPack, was: unknown): number {
	const n = Number.isInteger(was) ? Math.max(0, was as number) : 0;
	return city.id === 'nyc' ? tierIndex(city, NYC_LADDER_11[Math.min(n, NYC_LADDER_11.length - 1)]) : n;
}

const OPENING = 'Your express office opens for business. Take a contract from the board.';

export function newGame(now: number, city: string = DEFAULT_CITY): GameState {
	return {
		v: ENGINE_VERSION,
		cash: 60,
		rep: {},
		upgrades: { ...NO_UPGRADES },
		charterLine: null,
		city,
		charters: [cityPack(city).ladder[0].id],
		offices: {},
		rules: { reroute: false, liftOut: false, crowdLimit: null },
		clients: {},
		mail: [],
		objectivesDone: [],
		taken: [],
		shipments: [],
		ledger: [],
		totals: {},
		log: [{ id: 1, t: now, code: 'opened', kind: 'info', text: OPENING }],
		logSeq: 1,
		lastTick: now,
		seq: 0,
		branches: [],
		served: [],
		medals: [],
		milestones: [],
		upkeepDay: '',
		bestWeek: 0
	};
}

/** What a migration step can see besides the save: the time, and notes for the player. */
interface Step {
	now: number;
	notes: string[];
	/** The save predates the charter ladder: work its charter out from its record. */
	recount: boolean;
}

/**
 * One step per engine version: STEPS[n] takes a version-n save to version n + 1.
 * A new engine version adds one step here and touches nothing else; old steps never change.
 */
const STEPS: Record<number, (s: any, st: Step) => any> = {
	// Versions 0 to 2: the first editions. Keep the money and record; the rest starts fresh.
	0: (old, st) => {
		const s: any = newGame(st.now);
		delete s.charters;
		s.tier = 0;
		delete s.logSeq;
		delete s.city;
		delete s.offices;
		delete s.totals;
		s.cash = old.cash ?? s.cash;
		s.rep = old.rep ?? {};
		s.upgrades = { ...NO_UPGRADES, ...(old.upgrades ?? {}) };
		s.taken = old.taken ?? [];
		s.ledger = (old.ledger ?? []).map((l: LedgerEntry) => ({ ...l }));
		s.log = (old.log ?? s.log).map(({ id: _i, code: _c, ...e }: any) => e);
		s.seq = old.seq ?? 0;
		s.lastTick = old.lastTick ?? st.now;
		s.shipments = (old.shipments ?? []).map((sh: any) => ({
			...sh,
			window: sh.window ?? sh.contract?.windowMin ?? 60,
			payMul: sh.payMul ?? 1,
			contract: { ...sh.contract, bestMin: sh.contract?.bestMin ?? Math.round((sh.contract?.windowMin ?? 60) / 1.5) }
		}));
		st.recount = true;
		return s;
	},
	1: (s, st) => STEPS[0](s, st),
	2: (s, st) => STEPS[0](s, st),
	// Version 4: the long game (branches, medals, company history, rent).
	3: (old, st) => {
		const s = { ...newGame(st.now), ...old, upgrades: { ...NO_UPGRADES, ...(old.upgrades ?? {}) } };
		delete s.charters;
		s.tier = old.tier ?? 0;
		delete s.logSeq;
		delete s.city;
		delete s.offices;
		delete s.totals;
		s.branches = old.branches ?? [];
		s.medals = old.medals ?? [];
		s.milestones = old.milestones ?? [];
		s.upkeepDay = old.upkeepDay ?? '';
		s.bestWeek = old.bestWeek ?? 0;
		// Stations already served count toward line medals.
		s.served = old.served ?? [...new Set(s.ledger.flatMap((l: LedgerEntry) => [l.from, l.to].filter((x): x is string => !!x)))];
		return s;
	},
	// Version 5: Street routes and Harbor joined Boston's charter ladder. Keep every charter held and hand over
	// the new ones it passes.
	4: (s, st) => {
		if (st.recount) {
			s.tier = tierReached(BOSTON, progressOf(s));
			return s;
		}
		// Boston's ladder before engine 5, mapped to where each charter sits now.
		const OLD = ['cartage', 'heavy', 'perishables', 'mainline', 'mail', 'rules', 'rescue'].map((id) => tierIndex(BOSTON, id));
		const was = Math.max(0, Math.min(OLD.length - 1, s.tier ?? 0));
		s.tier = OLD[was];
		const gained = BOSTON.ladder.filter((t, i) => i <= s.tier && (t.id === 'street' || t.id === 'harbor')).map((t) => t.name);
		if (gained.length) st.notes.push(`New charters come with it: ${gained.join(' and ')}.`);
		return s;
	},
	// Version 6: log entries carry an id and a code.
	5: (s) => {
		const log: any[] = s.log ?? [];
		s.log = log.map((e, i) => ({ ...e, id: log.length - i, code: 'legacy' as LogCode }));
		s.logSeq = log.length;
		return s;
	},
	// Version 7: companies have a home city (every company so far is Boston's) and may open offices elsewhere.
	6: (s) => {
		s.city = 'boston';
		s.offices = {};
		return s;
	},
	// Version 8: the ledger keeps its recent lines; older ones are folded into lifetime totals as play goes on.
	7: (s) => {
		s.totals = {};
		return s;
	},
	// Version 9: New York gained a Harbor charter after Railroads (its fifth rung). A New York charter at or
	// past Mail routes moves up one, so it keeps the same charter by name.
	8: (s) => {
		const HARBOR = 4;
		if (s.city === 'nyc' && s.tier >= HARBOR) s.tier++;
		if (s.offices?.nyc && s.offices.nyc.tier >= HARBOR) s.offices.nyc.tier++;
		return s;
	},
	// Version 10: career ranks by lifetime profit. A company starts at the rank its profit has already earned,
	// without a fanfare for each one it passed; the totals start counting profit from here.
	9: (s) => {
		s.rank = careerRank(careerProfit(s)).index;
		return s;
	},
	// Version 11: each city prices its own branches, so a branch names its city when it isn't the home city's.
	// Until now the station said: other cities' ids carry a prefix (`nyc:`), Boston's MBTA ids none.
	10: (s) => {
		for (const b of s.branches ?? []) {
			const p = /^([a-z]+):/.exec(b.station)?.[1];
			const city = p && Object.hasOwn(CITIES, p) ? p : DEFAULT_CITY;
			if (city !== s.city) b.city = city;
		}
		return s;
	},
	// Version 12: the charter ladder's slow gates: good days, the Commission's logbook and probation on new
	// cargo. Every charter held is kept and every kind the company carries now holds a full licence; only the
	// charters ahead ask for the new things. What the save still records counts toward them (backfill).
	// Charters are stored by id, not position, so a city pack can insert or reorder charters without a
	// migration. A position past the end of the ladder keeps the last charter.
	11: (s, st) => {
		const home = CITIES[s.city] ? cityPack(s.city) : cityPack(DEFAULT_CITY);
		if (!Array.isArray(s.charters) || typeof s.tier === 'number') s.charters = chartersTo(home, positionNow(home, s.tier));
		delete s.tier;
		for (const [id, o] of Object.entries<any>(s.offices ?? {})) {
			if (!o || !CITIES[id]) continue;
			if (!Array.isArray(o.charters) || typeof o.tier === 'number') o.charters = chartersTo(cityPack(id), positionNow(cityPack(id), o.tier));
			delete o.tier;
		}
		backfill(s);
		if (s.standing) st.notes.push('Your good days and logbook so far are credited from the ledger.');
		return s;
	},
	// Version 13: the second balance (class rates, posted deadlines, Priority's refund only for new trouble). Its
	// fields are all optional and nothing is rewritten: a shipment on the move keeps its tariff, deadline and
	// guarantee, and with no record of the trouble known at acceptance (Shipment.known) its Priority refund
	// stays the old one, on any late delivery. A contract or booking without the reference company's middle
	// time (refMin) measures its spare from the best time.
	12: (s) => s,
	// Version 14: improvements city by city (levels.ts). The Telegraph office and Insurance stay the company's, in
	// `upgrades`; porters, depot, wagons, hoist, cold storage and charters become each city's own, opened by the
	// charters held there. Until now every office used the company's levels, so:
	// - the home city keeps every level it had (`upgrades` is now the home city's, plus the company-wide two);
	// - each office keeps those same levels as far as the charters it holds there allow (levelsAllowed: what that
	//   city's ladder would have let it buy); any level above that stays with the home city alone, and the office
	//   buys it again, there, when its charters open it;
	// - a line chartered in an office's city (a route id with that city's prefix, as for branches in version 11)
	//   becomes that office's chartered line, and the home city's is cleared: it did nothing there.
	// Nothing is charged and no cash moves.
	13: (s, st) => {
		const kept: string[] = [];
		for (const [id, o] of Object.entries<any>(s.offices ?? {})) {
			if (!o || !CITIES[id] || id === s.city) continue;
			const city = cityPack(id);
			const tier = heldIndex(city, o.charters);
			const ups: Record<string, number> = {};
			for (const k of CITY_UPGRADES) {
				const n = Math.min(s.upgrades?.[k] ?? 0, levelsAllowed(city, k, tier));
				if (n > 0) ups[k] = n;
			}
			if (Object.keys(ups).length) o.upgrades = ups;
			kept.push(city.name);
		}
		if (typeof s.charterLine === 'string') {
			const p = /^([a-z]+):/.exec(s.charterLine)?.[1];
			const at = p && Object.hasOwn(CITIES, p) ? p : DEFAULT_CITY;
			if (at !== s.city && s.offices?.[at]) {
				s.offices[at].charterLine = s.charterLine;
				s.charterLine = null;
			}
		}
		if (kept.length)
			st.notes.push(
				`Porters, the depot, wagons, the freight hoist, cold storage and charters are now held city by city: ${cityPack(s.city).name} keeps every level it had, and the office in ${kept.join(' and ')} keeps the levels its charters there allow. The Telegraph office and Insurance serve the whole company.`
			);
		return s;
	},
	// Version 15: the trip's story (Shipment.story, story.ts). Optional: shipments from before it have no story,
	// and nothing is rewritten.
	14: (s) => s,
	// Version 16: the company's building in each city (building.ts). A company starts at the stage its charters
	// there already hold: its own building with the charter that opens branches, headquarters downtown, without
	// paying, with the charter that offers the move (it never had the offer). Headquarters goes into its oldest
	// branch there, if it has one. No branch is opened for anyone: a company already holding that charter moved
	// in its own time, and its branches (or none) are its own choice.
	15: (s) => {
		const set = (city: string, charters: unknown, branches: { station: string; city?: string }[]) => {
			if (!CITIES[city] || !Array.isArray(charters)) return undefined;
			const stage = stageHeld(cityPack(city), heldIndex(cityPack(city), charters as string[]));
			if (stage < 2) return undefined;
			const at = stage === 3 ? branches.find((b) => (b.city ?? s.city) === city)?.station : undefined;
			return { stage, ...(at ? { station: at } : {}) };
		};
		const branches = Array.isArray(s.branches) ? s.branches : [];
		const home = set(s.city, s.charters, branches);
		if (home) s.building = home;
		for (const [id, o] of Object.entries<any>(s.offices ?? {})) {
			if (!o || id === s.city) continue;
			const b = set(id, o.charters, branches);
			if (b) o.building = b;
		}
		return s;
	},
	// Version 17: New York offers the move downtown too (its Railroads charter; headquarters step 4). A company
	// already holding that charter there never had the offer, so it takes headquarters as version 16 gave Boston's:
	// free, in its oldest branch in New York if it has one. No branch is opened, and nothing else changes.
	16: (s) => {
		const city = 'nyc';
		const pack = CITIES[city];
		if (!pack) return s;
		const raise = (b: any, charters: unknown) => {
			if (!Array.isArray(charters) || stageHeld(pack, heldIndex(pack, charters as string[])) < 3 || (b?.stage ?? 1) >= 3) return undefined;
			const at = (Array.isArray(s.branches) ? s.branches : []).find((x: { city?: string }) => (x.city ?? s.city) === city)?.station;
			return { ...b, stage: 3, ...(at ? { station: at } : {}) };
		};
		if (s.city === city) {
			const b = raise(s.building, s.charters);
			if (b) s.building = b;
		} else if (s.offices?.[city]) {
			const b = raise(s.offices[city].building, s.offices[city].charters);
			if (b) s.offices[city].building = b;
		}
		return s;
	}
};

/** Bring an older save up to date without losing anything the player earned. */
export function migrate(old: any, now: number): GameState {
	if (!old || typeof old !== 'object') return newGame(now);
	if (old.v === ENGINE_VERSION) return old as GameState;
	// A save from a newer engine (an app that hasn't updated yet, holding the server's copy): leave it
	// alone rather than strip what this version doesn't know. The server's copy wins at the next sync.
	if ((old.v ?? 0) > ENGINE_VERSION) return old as GameState;
	const st: Step = { now, notes: [], recount: false };
	let s = structuredClone(old);
	for (let v = old.v ?? 0; v < ENGINE_VERSION; v++) s = STEPS[v](s, st);
	s.v = ENGINE_VERSION;
	const entry: LogEntry = {
		id: (s.logSeq ?? 0) + 1,
		t: now,
		code: 'edition',
		kind: LOG_CODES.edition,
		text: ['The company ledger was brought up to the new edition. Nothing was lost.', ...st.notes].join(' ')
	};
	s.logSeq = entry.id;
	s.log = [entry, ...(s.log ?? [])];
	return s as GameState;
}
