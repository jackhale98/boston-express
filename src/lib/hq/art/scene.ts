// What each room's drawing shows of the company this minute: porters on the bench by their level, crates on
// the dock for the work under way, a lamp lit in the telegraph room while the wire is busy, a client waiting in
// the parlour. Read from what the screen already knows (RoomLive) and the save; never an invented movement.
import type { Art } from '#lib/game/hq/frames.ts';
import type { CityPack } from '#lib/game/city/pack.ts';
import type { GameState } from '#lib/game/engine/types.ts';
import { levelsIn, lineIn } from '#lib/game/engine/levels.ts';
import { branchesIn } from '#lib/game/engine/pay.ts';
import { dayOf } from '#lib/game/engine/clock.ts';
import { finished, ROOM, type RoomId, type RoomLive } from '#lib/game/hq/rooms.ts';
import { piecesIn } from '#lib/game/hq/showpieces.ts';

export interface Scene {
	/** Customers at the counter: jobs on offer, a few at most. */
	queue: number;
	/** The dock's crates, one a shipment under way (true where it is held up). */
	crates: boolean[];
	/** A porter carrying, while something is being loaded. */
	loading: boolean;
	levels: { porters: number; depot: number; telegraph: number; wagons: number; hoist: number; cold: number; charters: number; insurance: number };
	/** Depot places in use, of those it has. */
	depot: [number, number];
	/** The wire is busy: work under way. */
	wire: boolean;
	/** The chartered line's colour, if one is chosen. */
	line: string | null;
	branches: number;
	medals: number;
	records: number;
	/** Dispatcher rules on: rerouting, lifts, skipping crowded trains. */
	rules: [boolean, boolean, boolean];
	mail: number;
	/** A regular client has work on the board. */
	waiting: boolean;
	/** The charter held here, by its place on the ladder. */
	tier: number;
	/** The rooms with their showpiece in (headquarters only; hq/showpieces.ts). */
	pieces: RoomId[];
	/** The city's day, counted: who is in line at the counter comes round with it. */
	day: number;
	/** The room the office cat is asleep in today. */
	cat: RoomId | null;
}

/** The rooms drawn as a stage 72 units wide in their own sheet, and inked there (the rest are drawn at two bays). */
export const STAGED: readonly RoomId[] = ['counter', 'porters', 'telegraph', 'dock', 'hoist', 'cold', 'depot'];

/** A day of the calendar, counted from 1970. */
export const dayCount = (iso: string) => Math.round(Date.parse(`${iso}T00:00:00Z`) / 86_400_000);

export function sceneOf(s: GameState, city: CityPack, live: RoomLive, tier: number, lineColor: (id: string) => string | null): Scene {
	const lv = levelsIn(s, city);
	const lots = live.active.flatMap((sh) => sh.lots);
	const id = lineIn(s, city);
	const day = dayCount(dayOf(live.now, city.timezone));
	// The cat keeps to finished rooms, and never two days in the same one while it has a choice.
	const beds = STAGED.filter((r) => finished(ROOM[r], s, city));
	return {
		queue: Math.min(3, live.jobs ? 1 + Math.floor(live.jobs / 6) : 0),
		crates: live.active.slice(0, 8).map((sh) => !!sh.stranded),
		loading: lots.some((l) => l.state === 'handling'),
		levels: { porters: lv.porters, depot: lv.depot, telegraph: lv.telegraph, wagons: lv.wagons, hoist: lv.hoist, cold: lv.cold, charters: lv.charters, insurance: lv.insurance },
		depot: live.depot,
		wire: live.active.length > 0,
		line: id ? lineColor(id) : null,
		branches: branchesIn(s, city.id).length,
		medals: s.medals.length,
		records: s.milestones.length,
		rules: [s.rules.reroute, s.rules.liftOut, s.rules.crowdLimit !== null],
		mail: s.city === city.id ? s.mail.length : 0,
		waiting: live.waiting > 0,
		tier,
		pieces: piecesIn(s, city.id),
		day,
		cat: beds.length ? beds[day % beds.length] : null
	};
}

/**
 * Each closed front's height in its own units (all are 60 wide), so two can be shown side by side to scale. In
 * every city each stage stands well above the last, or a move would look like a step down (scene.test.ts).
 */
export const FRONT_HEIGHT: Record<Art, number> = { rented: 50, small: 74, hq: 104, walkup: 60, loft: 86, castiron: 124 };
/** The same in floors of the building beside it, for the neighbours along the street. */
export const frontFloors = (kind: Art) => FRONT_HEIGHT[kind] / 18;
