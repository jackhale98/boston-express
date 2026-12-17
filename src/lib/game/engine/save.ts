// A new company, and bringing an older save up to the current engine.
import { OLD_TIER_TO_NEW, TIERS, tierReached } from '../meta.ts';
import { progressOf } from './progress.ts';
import { NO_UPGRADES } from './tuning.ts';
import type { GameState, LedgerEntry } from './types.ts';

export const ENGINE_VERSION = 5;

export function newGame(now: number): GameState {
	return {
		v: ENGINE_VERSION,
		cash: 60,
		rep: {},
		upgrades: { ...NO_UPGRADES },
		charterLine: null,
		tier: 0,
		rules: { reroute: false, liftOut: false, crowdLimit: null },
		clients: {},
		mail: [],
		objectivesDone: [],
		taken: [],
		shipments: [],
		ledger: [],
		log: [{ t: now, kind: 'info', text: 'Boston Express Co. opens for business. Take a contract from the board.' }],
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

/** Bring an older save up to date without losing anything the player earned. */
export function migrate(old: any, now: number): GameState {
	if (!old || typeof old !== 'object') return newGame(now);
	if (old.v === ENGINE_VERSION) return old as GameState;
	const fresh = newGame(now);
	let s: GameState;
	const notes: string[] = [];
	if ((old.v ?? 0) >= 3) {
		// Version 3 already had charters, rules, clients and mail: keep everything, add the long game.
		s = { ...fresh, ...old, v: ENGINE_VERSION, upgrades: { ...NO_UPGRADES, ...(old.upgrades ?? {}) } };
		if ((old.v ?? 0) < 5) {
			// Engine 5 slotted Street routes and Harbor into the charter ladder: keep every charter held,
			// and hand over the new ones it passes.
			const was = Math.max(0, Math.min(OLD_TIER_TO_NEW.length - 1, old.tier ?? 0));
			s.tier = OLD_TIER_TO_NEW[was];
			const gained = TIERS.filter((t, i) => i <= s.tier && (t.id === 'street' || t.id === 'harbor')).map((t) => t.name);
			if (gained.length) notes.push(`New charters come with it: ${gained.join(' and ')}.`);
		}
	} else {
		s = fresh;
		s.cash = old.cash ?? s.cash;
		s.rep = old.rep ?? {};
		s.upgrades = { ...NO_UPGRADES, ...(old.upgrades ?? {}) };
		s.taken = old.taken ?? [];
		s.ledger = (old.ledger ?? []).map((l: LedgerEntry) => ({ ...l }));
		s.log = old.log ?? s.log;
		s.seq = old.seq ?? 0;
		s.lastTick = old.lastTick ?? now;
		s.shipments = (old.shipments ?? []).map((sh: any) => ({
			...sh,
			window: sh.window ?? sh.contract?.windowMin ?? 60,
			payMul: sh.payMul ?? 1,
			contract: { ...sh.contract, bestMin: sh.contract?.bestMin ?? Math.round((sh.contract?.windowMin ?? 60) / 1.5) }
		}));
		s.tier = tierReached(progressOf(s));
	}
	s.branches = old.branches ?? [];
	s.medals = old.medals ?? [];
	s.milestones = old.milestones ?? [];
	s.upkeepDay = old.upkeepDay ?? '';
	s.bestWeek = old.bestWeek ?? 0;
	// Stations already served count toward line medals.
	s.served = old.served ?? [...new Set(s.ledger.flatMap((l) => [l.from, l.to].filter((x): x is string => !!x)))];
	s.log = [
		{ t: now, kind: 'info', text: ['The company ledger was brought up to the new edition. Nothing was lost.', ...notes].join(' ') },
		...(s.log ?? [])
	];
	return s;
}
