// The last thing a room is given: one costly showpiece each, at headquarters downtown, once the room's own
// improvement is at its top level. They are the company's goals after the shop runs out (day 26 or so in the
// simulator). Like the move downtown, a showpiece brings no pay, perks or speed: its price is a goal, not power.
// Each stands in one building, so a second city's headquarters is fitted out on its own.
import type { CityPack } from '../city/pack.ts';
import { UPGRADES } from '../engine/tuning.ts';
import { shopFor } from '../engine/levels.ts';
import { buildingIn, setBuilding, stageIn } from '../engine/building.ts';
import { log } from '../engine/text.ts';
import type { Ctx, GameState } from '../engine/types.ts';
import { finished, ROOM, ROOMS, isRoomId, type RoomId } from './rooms.ts';

export interface Showpiece {
	name: string;
	price: number;
}

export const SHOWPIECES: Record<RoomId, Showpiece> = {
	counter: { name: 'Marble counter', price: 9_000 },
	dock: { name: 'Traveling crane', price: 12_000 },
	counting: { name: 'Walk-in vault', price: 15_000 },
	porters: { name: 'Billiard table', price: 8_000 },
	depot: { name: 'Parcel conveyor', price: 11_000 },
	telegraph: { name: 'Wireless set', price: 12_000 },
	wagons: { name: 'Parade horses', price: 12_000 },
	hoist: { name: 'Birdcage elevator', price: 11_000 },
	cold: { name: 'Ice plant', price: 11_000 },
	line: { name: 'Model railroad', price: 10_000 },
	maproom: { name: 'Great globe', price: 10_000 },
	trophy: { name: 'Founder’s statue', price: 8_000 },
	dispatcher: { name: 'Wall of clocks', price: 9_000 },
	mail: { name: 'Pneumatic tubes', price: 13_000 },
	parlour: { name: 'Grand piano', price: 8_000 }
};

/** The rooms of a city's building that have their showpiece. */
export const piecesIn = (s: Pick<GameState, 'city' | 'building' | 'offices'>, city: string): RoomId[] => (buildingIn(s, city).pieces ?? []).filter(isRoomId);

/**
 * Where a room's showpiece stands: bought; open to buy; waiting for the room to be finished or for its
 * improvement's top level (`level`, the one it needs); or not offered (before headquarters).
 */
export type PieceState = { is: 'none' } | { is: 'bought' } | { is: 'open' } | { is: 'unfinished' } | { is: 'level'; level: number };

export function pieceState(s: GameState, city: CityPack, id: RoomId): PieceState {
	if (stageIn(s, city.id) < 3) return { is: 'none' };
	if (piecesIn(s, city.id).includes(id)) return { is: 'bought' };
	const room = ROOM[id];
	if (!finished(room, s, city)) return { is: 'unfinished' };
	if (room.upgrade && shopFor(s, city, room.upgrade).lvl < UPGRADES[room.upgrade].max) return { is: 'level', level: UPGRADES[room.upgrade].max };
	return { is: 'open' };
}

/** Buys a room's showpiece for the building in the city being played, or says why not. */
export function fitOut(s: GameState, ctx: Ctx, id: unknown): string | null {
	if (!isRoomId(id)) return 'No such room.';
	const { name, price } = SHOWPIECES[id];
	const st = pieceState(s, ctx.city, id);
	if (st.is === 'none') return 'Showpieces are for headquarters downtown.';
	if (st.is === 'bought') return 'That room already has its showpiece.';
	if (st.is === 'unfinished') return 'That room isn’t finished yet.';
	if (st.is === 'level') return `That comes after level ${st.level} of ${UPGRADES[ROOM[id].upgrade!].name}.`;
	if (s.cash < price) return `You need $${price.toLocaleString('en-US')}.`;
	s.cash -= price;
	const b = buildingIn(s, ctx.city.id);
	setBuilding(s, ctx.city.id, { ...b, pieces: [...(b.pieces ?? []), id] });
	log(s, ctx, 'fitted', `${name}. ${ROOM[id].name}, ${ctx.city.name}: ${piecesIn(s, ctx.city.id).length} of ${ROOMS.length} showpieces.`);
	return null;
}
