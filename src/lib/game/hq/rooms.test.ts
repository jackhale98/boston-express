import { describe, expect, it } from 'vitest';
import { newGame, type GameState } from '../engine';
import { CITIES, withTier, featureTier, stageFor, cityPack } from '../meta.ts';
import { ROOMS, ROOM, gateTier, ladderOf, finished, needs, roomView, isRoomId, type RoomLive } from './rooms.ts';
import { FRAMES, artFor, frameFor, roomsOf, spansOf, step, placeOf } from './frames.ts';
import type { Stage } from '../engine/types.ts';

const NOW = Date.parse('2026-12-21T15:00:00Z');
const live = (over: Partial<RoomLive> = {}): RoomLive => ({
	now: NOW,
	jobs: 0,
	rush: null,
	rescues: 0,
	objectives: [0, 0],
	active: [],
	depot: [0, 2],
	week: 0,
	waiting: 0,
	mailOffers: 0,
	routeName: (id) => id,
	...over
});
const company = (city: string, cash = 0): GameState => ({ ...newGame(NOW, city), cash });

describe('the rooms registry', () => {
	for (const city of Object.values(CITIES)) {
		it(`opens every gated room from a charter on ${city.name}'s ladder`, () => {
			const s = company(city.id);
			for (const room of ROOMS) {
				const at = gateTier(room, ladderOf(room, s, city));
				if ('always' in room.opens) expect(at).toBe(-1);
				else expect(at, room.id).toBeGreaterThanOrEqual(0);
			}
		});

		it(`finishes each room in ${city.name} once its charter is held, and not before`, () => {
			const s = company(city.id);
			for (const room of ROOMS) {
				if ('always' in room.opens) {
					expect(finished(room, s, city)).toBe(true);
					continue;
				}
				const at = gateTier(room, ladderOf(room, s, city));
				expect(finished(room, withTier(s, city, at), city), room.id).toBe(true);
				if (at > 0) expect(finished(room, withTier(s, city, at - 1), city), room.id).toBe(false);
			}
		});

		it(`says what an unfinished room in ${city.name} needs`, () => {
			const s = withTier(company(city.id), city, 0);
			for (const room of ROOMS.filter((r) => !finished(r, s, city))) {
				const n = needs(room, s, city);
				expect(n.charter, room.id).not.toBe('');
				expect(n.office).toBe(true);
				expect(roomView(room, s, city, live())).toMatchObject({ finished: false, lines: [], flag: null });
			}
		});

		it(`has frames for ${city.name} that hold each room at most once, every room from the second stage`, () => {
			for (const stage of [1, 2, 3] as Stage[]) {
				const frame = frameFor(city, stage);
				const ids = roomsOf(frame);
				expect(new Set(ids).size, `stage ${stage}`).toBe(ids.length);
				if (stage > 1) expect([...ids].sort()).toEqual(ROOMS.map((r) => r.id).sort());
				for (const f of frame.floors) {
					expect(spansOf(frame, f).reduce((a, b) => a + b, 0), `${stage} ${f.id}`).toBe(frame.bays);
					expect(spansOf(frame, f).every((n) => Number.isInteger(n) && n > 0)).toBe(true);
				}
				// The counter and the dock stay at the foot: on the street floor, the last above ground.
				const street = frame.floors.findIndex((f) => f.street);
				expect(frame.floors[street].rooms).toEqual(expect.arrayContaining(['counter', 'dock']));
				expect(frame.floors.slice(street + 1).every((f) => f.below)).toBe(true);
			}
		});

		// The owner's rule: no feature is ever hidden or blocked by the stage. Walk the ladder, as the home city and
		// as an office of a company whose home holds every charter, at every stage the charters allow (a company that
		// never buys the move downtown stays in the second): every room that is finished has a place to tap.
		it(`keeps every finished room in ${city.name} reachable at every stage`, () => {
			const other = Object.values(CITIES).find((c) => c.id !== city.id)!;
			for (let tier = 0; tier < city.ladder.length; tier++) {
				const home = withTier(company(city.id), city, tier);
				const abroad = withTier(withTier(company(other.id), other, other.ladder.length - 1), city, tier);
				for (const s of [home, abroad])
					for (const stage of [1, 2, 3] as Stage[]) {
						if (stage < stageFor(city, tier)) continue;
						const frame = frameFor(city, stage);
						for (const room of ROOMS.filter((r) => finished(r, s, city)))
							expect(placeOf(frame, room.id), `${city.name} tier ${tier} stage ${stage} ${s.city === city.id ? 'home' : 'office'}: ${room.id}`).not.toBeNull();
					}
			}
			expect(cityPack(city.id)).toBe(city);
		});
	}

	it('draws each city’s three buildings in its own architecture', () => {
		const arts = Object.values(CITIES).flatMap((c) => ([1, 2, 3] as Stage[]).map((st) => artFor(c, st)));
		expect(new Set(arts).size).toBe(arts.length);
		for (const c of Object.values(CITIES))
			for (const st of [1, 2, 3] as Stage[]) expect(frameFor(c, st).theme, `${c.id} ${st}`).toBe(c.id === 'nyc' ? 'nyc' : 'boston');
		const ny = FRAMES.nyc[3];
		expect(step(ny, 'counter', 'ArrowUp')).toBe('cold');
		expect(step(ny, 'dock', 'ArrowUp')).toBe('porters');
		expect(step(ny, 'hoist', 'ArrowDown')).toBe('wagons');
		expect(step(FRAMES.nyc[1], 'counter', 'ArrowUp')).toBe('mail');
	});

	it('opens the map room before the office in a second city', () => {
		for (const city of Object.values(CITIES)) expect(featureTier(city, 'branches')).toBeLessThanOrEqual(featureTier(city, 'offices'));
	});

	it('knows its own ids and nothing else', () => {
		expect(isRoomId('porters')).toBe(true);
		expect(isRoomId('toString')).toBe(false);
		expect(isRoomId(null)).toBe(false);
	});

	it('raises the flags the building shows', () => {
		const city = CITIES.boston;
		const s = company('boston');
		expect(ROOM.counter.attention(s, city, live())).toBeNull();
		expect(ROOM.counter.attention(s, city, live({ rush: NOW + 60_000 }))?.text).toBe('Rush');
		expect(ROOM.counter.attention(s, city, live({ rush: NOW + 60_000, rescues: 1 }))?.text).toBe('Rescue');
		expect(ROOM.depot.attention(s, city, live({ depot: [2, 2] }))?.text).toBe('Full');
		expect(ROOM.depot.attention(s, city, live({ depot: [1, 2] }))).toBeNull();
		expect(ROOM.porters.attention(s, city, live())).toBeNull();
		expect(ROOM.porters.attention({ ...s, cash: 1_000_000 }, city, live())?.text).toBe('Buy');
		expect(ROOM.parlour.attention(s, city, live({ waiting: 2 }))?.text).toBe('2 from regulars');
		const stuck = { stranded: true, lots: [] } as unknown as RoomLive['active'][number];
		expect(ROOM.dock.attention(s, city, live({ active: [stuck] }))?.text).toBe('1 held');
		expect(ROOM.dock.summary(s, city, live())).toEqual(['Nothing on the way']);
		expect(ROOM.counter.summary(s, city, live({ jobs: 1, objectives: [1, 3] }))).toEqual(['1 job', 'Objectives 1 of 3']);
	});

	it('moves between rooms with the arrow keys', () => {
		const f = FRAMES.boston[3];
		expect(step(f, 'counter', 'ArrowRight')).toBe('dock');
		expect(step(f, 'dock', 'ArrowRight')).toBe('dock');
		expect(step(f, 'counter', 'ArrowUp')).toBe('porters');
		expect(step(f, 'dock', 'ArrowUp')).toBe('cold');
		expect(step(f, 'counter', 'ArrowDown')).toBe('depot');
		expect(step(f, 'trophy', 'ArrowUp')).toBe('trophy');
		expect(step(f, 'wagons', 'ArrowDown')).toBe('wagons');
		expect(step(f, 'hoist', 'ArrowUp')).toBe('telegraph');
		// Rooms of different widths: the room above that holds this one's centre.
		const small = FRAMES.boston[2];
		expect(step(small, 'counter', 'ArrowUp')).toBe('counting');
		expect(step(small, 'hoist', 'ArrowUp')).toBe('telegraph');
		expect(step(small, 'dock', 'ArrowUp')).toBe('porters');
		expect(step(small, 'line', 'ArrowUp')).toBe('mail');
		const rented = FRAMES.boston[1];
		expect(step(rented, 'counter', 'ArrowUp')).toBe('counting');
		expect(step(rented, 'hoist', 'ArrowDown')).toBe('wagons');
		expect(step(rented, 'parlour', 'ArrowDown')).toBe('depot');
	});
});
