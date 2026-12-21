// The building's frame for each city pack and stage: its floors, top to bottom, and the rooms in each floor's bays.
// A frame says only where each room sits and what its walls are; the drawing (src/lib/hq/art/) draws each room
// once, in any bay. Bays are equal across a frame, so a room keeps its shape however the screen is sized. A new
// city brings frames, not code.
//
// No feature is ever hidden by the stage: every room a company can have finished at a stage has a place in that
// stage's frame (the test walks both cities' ladders). Where a building has no room to spare, two share one: the
// rented room is one open room with a desk in each corner, and the small building puts the dispatcher's and the
// mail clerk's desks side by side. Boston is brownstone and New York cast iron and brick, so the two never blur.
import type { CityPack } from '../city/pack.ts';
import type { Stage } from '../engine/types.ts';
import type { RoomId } from './rooms.ts';

/**
 * What a room's walls are. Boston: wallpaper and panelling downtown, paint in the small building, old paper in the
 * rented room. New York: painted plaster under a pressed-tin ceiling downtown (`tin`), painted brick under the
 * joists in the loft building (`loftbrick`), a tenement's trellis paper in the walk-up (`tenement`) over a shop
 * lined in pressed tin (`tinshop`).
 */
export type Finish = 'paper' | 'paint' | 'rented' | 'shop' | 'brick' | 'cellar' | 'yard' | 'tin' | 'loftbrick' | 'tenement' | 'tinshop';

/**
 * A city's building at a stage, as drawn (src/lib/hq/art/). Boston: the rented room over a shop, the small brick
 * building, the brownstone. New York: the room in a tenement walk-up, the brick loft building, the cast-iron front.
 */
export type Art = 'rented' | 'small' | 'hq' | 'walkup' | 'loft' | 'castiron';

/** The city's accents on shared rooms: Boston's square sash windows, New York's arched ones. */
export type Theme = 'boston' | 'nyc';

export interface Floor {
	id: string;
	name: string;
	rooms: RoomId[];
	/** Bays each room spans, in order (equal shares when absent). */
	spans?: number[];
	/** The street floor, with the counter and the dock: drawn taller. */
	street?: boolean;
	/** Below the street: drawn darker. */
	below?: boolean;
	/** Under the roof: the slopes cut its corners. */
	attic?: boolean;
	/** One open room: no partition walls between its rooms. */
	open?: boolean;
	finish: Finish;
	/** A room's own walls where they differ from the floor's (the dock's brick, the yard's stone). */
	finishes?: Partial<Record<RoomId, Finish>>;
}

export interface Frame {
	stage: Stage;
	/** Bays across every floor: a floor's rooms share them by their spans. */
	bays: number;
	floors: Floor[];
	/** The drawing for this frame: a city's building at this stage. None: grey boxes. */
	art?: Art;
	/** The city's accents on the rooms it shares with every city. */
	theme?: Theme;
}

const STREET_FINISH: Partial<Record<RoomId, Finish>> = { dock: 'brick', hoist: 'brick', wagons: 'yard' };

/**
 * Headquarters downtown, the third stage, in full: every room has its place, finished or not. The Boston
 * brownstone: a mansard attic, three floors, the street floor and the cellar.
 */
const HQ: Frame = {
	stage: 3,
	bays: 6,
	art: 'hq',
	theme: 'boston',
	floors: [
		{ id: 'attic', name: 'Attic', rooms: ['trophy', 'maproom'], attic: true, finish: 'paper' },
		{ id: 'third', name: 'Third floor', rooms: ['parlour', 'dispatcher', 'mail'], finish: 'paper' },
		{ id: 'second', name: 'Second floor', rooms: ['counting', 'telegraph', 'line'], finish: 'paper' },
		{ id: 'first', name: 'First floor', rooms: ['porters', 'hoist', 'cold'], finish: 'paper', finishes: { hoist: 'brick' } },
		{ id: 'street', name: 'Street floor', rooms: ['counter', 'dock'], spans: [2, 4], street: true, finish: 'paper', finishes: STREET_FINISH },
		{ id: 'cellar', name: 'Cellar and yard', rooms: ['depot', 'wagons'], below: true, finish: 'cellar', finishes: STREET_FINISH }
	]
};

/**
 * The company's own small building, the second stage: three floors and a cellar, every room in it. The
 * dispatcher and the mail clerk share an office, the parlour has the trophy cabinet, the hoist runs up beside
 * the dock and the cold room is in the cellar.
 */
const SMALL: Frame = {
	stage: 2,
	bays: 6,
	art: 'small',
	theme: 'boston',
	floors: [
		{ id: 'second', name: 'Second floor', rooms: ['maproom', 'dispatcher', 'mail', 'parlour', 'trophy'], spans: [2, 1, 1, 1, 1], finish: 'paint' },
		{ id: 'first', name: 'First floor', rooms: ['counting', 'telegraph', 'line', 'porters'], spans: [2, 1, 1, 2], finish: 'paint' },
		{ id: 'street', name: 'Street floor', rooms: ['counter', 'hoist', 'dock'], spans: [2, 1, 3], street: true, finish: 'paint', finishes: STREET_FINISH },
		{ id: 'cellar', name: 'Cellar and yard', rooms: ['depot', 'cold', 'wagons'], below: true, finish: 'cellar', finishes: STREET_FINISH }
	]
};

/**
 * The rented room above a shop, the first stage: one room upstairs with a desk in each corner, a counter in the
 * shop below with a chair by its window, the side door for the dock, and a corner of the shop's cellar and yard.
 * Every room a company can finish before it moves has a place: the dispatcher's chart and the mail rack too (a
 * company whose home city has those charters, opening an office here, keeps them).
 */
const RENTED: Frame = {
	stage: 1,
	bays: 6,
	art: 'rented',
	theme: 'boston',
	floors: [
		{ id: 'upstairs', name: 'The rented room', rooms: ['counting', 'telegraph', 'mail', 'dispatcher', 'trophy'], spans: [2, 1, 1, 1, 1], open: true, finish: 'rented' },
		{ id: 'street', name: 'The shop', rooms: ['counter', 'parlour', 'dock', 'hoist'], spans: [2, 1, 2, 1], street: true, finish: 'shop', finishes: STREET_FINISH },
		{ id: 'cellar', name: 'Cellar and yard', rooms: ['depot', 'porters', 'wagons'], spans: [3, 1, 2], below: true, finish: 'cellar', finishes: STREET_FINISH }
	]
};

// New York's three buildings: the same rooms and the same rule (the counter and the dock on the street floor, at the
// foot), in its own architecture and its own order.
const NY_STREET: Partial<Record<RoomId, Finish>> = { dock: 'brick', hoist: 'brick', wagons: 'yard' };

/**
 * New York headquarters downtown: a cast-iron front of four floors over the street floor, its cellar running out
 * in vaults under the sidewalk. The map room and the trophy case have the top floor under the skylights; the
 * front office (counting house, parlour) the third; the hoist rises by the dock.
 */
const NY_HQ: Frame = {
	stage: 3,
	bays: 6,
	art: 'castiron',
	theme: 'nyc',
	floors: [
		{ id: 'fifth', name: 'Fifth floor', rooms: ['maproom', 'trophy'], spans: [4, 2], finish: 'tin' },
		{ id: 'fourth', name: 'Fourth floor', rooms: ['dispatcher', 'mail', 'line'], finish: 'tin' },
		{ id: 'third', name: 'Third floor', rooms: ['parlour', 'counting', 'telegraph'], finish: 'tin' },
		{ id: 'second', name: 'Second floor', rooms: ['cold', 'porters'], spans: [2, 4], finish: 'tin' },
		{ id: 'street', name: 'Street floor', rooms: ['counter', 'dock', 'hoist'], spans: [2, 3, 1], street: true, finish: 'tin', finishes: NY_STREET },
		{ id: 'cellar', name: 'Cellar and vaults', rooms: ['depot', 'wagons'], spans: [3, 3], below: true, finish: 'cellar', finishes: NY_STREET }
	]
};

/**
 * New York's own small building, the second stage: a narrow brick loft of three floors and a cellar. The map room
 * and the parlour share the top floor with the desks; the counting house and the wire are on the first; the
 * cold room is in the cellar beside the depot.
 */
const NY_LOFT: Frame = {
	stage: 2,
	bays: 6,
	art: 'loft',
	theme: 'nyc',
	floors: [
		{ id: 'second', name: 'Second floor', rooms: ['parlour', 'trophy', 'dispatcher', 'mail', 'maproom'], spans: [1, 1, 1, 1, 2], finish: 'loftbrick' },
		{ id: 'first', name: 'First floor', rooms: ['porters', 'line', 'telegraph', 'counting'], spans: [2, 1, 1, 2], finish: 'loftbrick' },
		{ id: 'street', name: 'Street floor', rooms: ['counter', 'dock', 'hoist'], spans: [2, 3, 1], street: true, finish: 'loftbrick', finishes: NY_STREET },
		{ id: 'cellar', name: 'Cellar and vault', rooms: ['wagons', 'depot', 'cold'], spans: [2, 3, 1], below: true, finish: 'cellar', finishes: NY_STREET }
	]
};

/**
 * New York's first stage: a rented room on the first floor of a tenement walk-up, over a shop. One open room with
 * the desks around it, the shop's counter and a chair by its window below, the dock through the side hall, and a
 * corner of the cellar.
 */
const NY_WALKUP: Frame = {
	stage: 1,
	bays: 6,
	art: 'walkup',
	theme: 'nyc',
	floors: [
		{ id: 'upstairs', name: 'The rented room', rooms: ['trophy', 'mail', 'counting', 'dispatcher', 'telegraph'], spans: [1, 1, 2, 1, 1], open: true, finish: 'tenement' },
		{ id: 'street', name: 'The shop', rooms: ['counter', 'parlour', 'hoist', 'dock'], spans: [2, 1, 1, 2], street: true, finish: 'tinshop', finishes: NY_STREET },
		{ id: 'cellar', name: 'Cellar and yard', rooms: ['wagons', 'porters', 'depot'], spans: [2, 1, 3], below: true, finish: 'cellar', finishes: NY_STREET }
	]
};

/** Each city's frames, by stage. */
export const FRAMES: Record<string, Record<Stage, Frame>> = {
	boston: { 1: RENTED, 2: SMALL, 3: HQ },
	nyc: { 1: NY_WALKUP, 2: NY_LOFT, 3: NY_HQ }
};

export const frameFor = (city: Pick<CityPack, 'id'>, stage: Stage = 3): Frame => (FRAMES[city.id] ?? FRAMES.nyc)[stage];

/** The drawing of a city's building at a stage (moving day's fronts, the neighbours along the street). */
export const artFor = (city: Pick<CityPack, 'id'>, stage: Stage): Art => frameFor(city, stage).art ?? 'hq';

/** Every room in a frame, top to bottom and left to right: the keyboard's order. */
export const roomsOf = (f: Frame): RoomId[] => f.floors.flatMap((x) => x.rooms);

/** The bays each room on a floor spans, in order. */
export const spansOf = (f: Frame, floor: Floor): number[] => floor.spans ?? floor.rooms.map(() => f.bays / floor.rooms.length);

/** Where a room sits: its floor, its place on the floor, and the bays it spans (from, to). */
export function placeOf(f: Frame, id: RoomId): { floor: number; index: number; from: number; to: number } | null {
	for (let i = 0; i < f.floors.length; i++) {
		const k = f.floors[i].rooms.indexOf(id);
		if (k < 0) continue;
		const spans = spansOf(f, f.floors[i]);
		const from = spans.slice(0, k).reduce((a, b) => a + b, 0);
		return { floor: i, index: k, from, to: from + spans[k] };
	}
	return null;
}

/** A room's walls in a frame. */
export function finishOf(floor: Floor, id: RoomId): Finish {
	return floor.finishes?.[id] ?? floor.finish;
}

/**
 * The room an arrow key moves to: along the floor for left and right, and for up and down the room on the next
 * floor that holds this one's centre. Stops at the edges.
 */
export function step(f: Frame, id: RoomId, key: 'ArrowLeft' | 'ArrowRight' | 'ArrowUp' | 'ArrowDown'): RoomId {
	const at = placeOf(f, id);
	if (!at) return id;
	const floor = f.floors[at.floor];
	if (key === 'ArrowLeft') return floor.rooms[Math.max(0, at.index - 1)];
	if (key === 'ArrowRight') return floor.rooms[Math.min(floor.rooms.length - 1, at.index + 1)];
	const next = f.floors[at.floor + (key === 'ArrowUp' ? -1 : 1)];
	if (!next) return id;
	const mid = (at.from + at.to) / 2;
	let from = 0;
	const spans = spansOf(f, next);
	for (let k = 0; k < next.rooms.length; k++) {
		if (mid < from + spans[k]) return next.rooms[k];
		from += spans[k];
	}
	return next.rooms[next.rooms.length - 1];
}
