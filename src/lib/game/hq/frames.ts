// The building's frame for each city pack: its floors, top to bottom, and the rooms in each floor's bays.
// Grey boxes for now (the drawing comes later): a frame says only where each room sits. Bays are equal across
// the frame, so a room keeps its shape however the screen is sized. A new city brings a frame, not code.
import type { CityPack } from '../city/pack.ts';
import type { RoomId } from './rooms.ts';

export interface Floor {
	id: string;
	name: string;
	rooms: RoomId[];
	/** The street floor, with the counter and the dock: drawn taller, with room for more on each face. */
	street?: boolean;
	/** Below the street: drawn darker. */
	below?: boolean;
}

export interface Frame {
	/** Bays across every floor: a floor's rooms share them equally. */
	bays: number;
	floors: Floor[];
}

/**
 * Headquarters, the third stage, in full: every room has its place, finished or not. Rooms finish as their
 * charters arrive. The first two stages (a rented room, a small building) come with the building's save field.
 */
const STANDARD: Frame = {
	bays: 6,
	floors: [
		{ id: 'attic', name: 'Attic', rooms: ['trophy', 'maproom'] },
		{ id: 'third', name: 'Third floor', rooms: ['parlour', 'dispatcher', 'mail'] },
		{ id: 'second', name: 'Second floor', rooms: ['counting', 'telegraph', 'line'] },
		{ id: 'first', name: 'First floor', rooms: ['porters', 'hoist', 'cold'] },
		{ id: 'street', name: 'Street floor', rooms: ['counter', 'dock'], street: true },
		{ id: 'cellar', name: 'Cellar and yard', rooms: ['depot', 'wagons'], below: true }
	]
};

/** Boston and New York share a frame; their architecture differs only in the drawing, which comes later. */
export const FRAMES: Record<string, Frame> = { boston: STANDARD, nyc: STANDARD };

export const frameFor = (city: Pick<CityPack, 'id'>): Frame => FRAMES[city.id] ?? STANDARD;

/** Every room in a frame, top to bottom and left to right: the plain list's order and the keyboard's. */
export const roomsOf = (f: Frame): RoomId[] => f.floors.flatMap((x) => x.rooms);

/** Where a room sits: its floor, its place on the floor, and the bays it spans (from, to). */
export function placeOf(f: Frame, id: RoomId): { floor: number; index: number; from: number; to: number } | null {
	for (let i = 0; i < f.floors.length; i++) {
		const k = f.floors[i].rooms.indexOf(id);
		if (k < 0) continue;
		const w = f.bays / f.floors[i].rooms.length;
		return { floor: i, index: k, from: k * w, to: (k + 1) * w };
	}
	return null;
}

/**
 * The room an arrow key moves to: along the floor for left and right, and for up and down the room on the next
 * floor whose bays overlap most with this one's centre. Stops at the edges.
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
	const w = f.bays / next.rooms.length;
	return next.rooms[Math.min(next.rooms.length - 1, Math.floor(mid / w))];
}
