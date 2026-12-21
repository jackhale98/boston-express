// The building's frame for each city pack and stage: its floors, top to bottom, and the rooms in each floor's bays.
// A frame says only where each room sits and what its walls are; the drawing (src/lib/hq/art/) draws each room
// once, in any bay. Bays are equal across a frame, so a room keeps its shape however the screen is sized. A new
// city brings frames, not code.
//
// No feature is ever hidden by the stage: every room a company can have finished at a stage has a place in that
// stage's frame (the test walks both cities' ladders). Where a building has no room to spare, two share one: the
// rented room is one open room with a desk in each corner, and the small building puts the dispatcher's and the
// mail clerk's desks side by side.
import type { CityPack } from '../city/pack.ts';
import type { Stage } from '../engine/types.ts';
import type { RoomId } from './rooms.ts';

/** What a room's walls are: wallpaper and panelling downtown, paint in the small building, old paper in the rented room. */
export type Finish = 'paper' | 'paint' | 'rented' | 'shop' | 'brick' | 'cellar' | 'yard';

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
	/** The drawing for this frame: a city's building at this stage. None: grey boxes (New York, until step 4). */
	art?: 'rented' | 'small' | 'hq';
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
	floors: [
		{ id: 'upstairs', name: 'The rented room', rooms: ['counting', 'telegraph', 'mail', 'dispatcher', 'trophy'], spans: [2, 1, 1, 1, 1], open: true, finish: 'rented' },
		{ id: 'street', name: 'The shop', rooms: ['counter', 'parlour', 'dock', 'hoist'], spans: [2, 1, 2, 1], street: true, finish: 'shop', finishes: STREET_FINISH },
		{ id: 'cellar', name: 'Cellar and yard', rooms: ['depot', 'porters', 'wagons'], spans: [3, 1, 2], below: true, finish: 'cellar', finishes: STREET_FINISH }
	]
};

/** New York's single frame from step 1 (its own stages come with its drawing): grey boxes, every room in it. */
const GREY: Frame = { ...HQ, art: undefined };

/** Each city's frames, by stage. */
export const FRAMES: Record<string, Record<Stage, Frame>> = {
	boston: { 1: RENTED, 2: SMALL, 3: HQ },
	nyc: { 1: { ...GREY, stage: 1 }, 2: { ...GREY, stage: 2 }, 3: GREY }
};

export const frameFor = (city: Pick<CityPack, 'id'>, stage: Stage = 3): Frame => (FRAMES[city.id] ?? FRAMES.nyc)[stage];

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
