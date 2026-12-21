import { describe, expect, it } from 'vitest';
import { newGame, type GameState } from '../engine';
import { CITIES, withTier, featureTier } from '../meta.ts';
import { ROOMS, ROOM, gateTier, ladderOf, finished, needs, roomView, isRoomId, type RoomLive } from './rooms.ts';
import { FRAMES, frameFor, roomsOf, step } from './frames.ts';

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

		it(`has a frame for ${city.name} that holds every room exactly once`, () => {
			const ids = roomsOf(frameFor(city));
			expect([...ids].sort()).toEqual(ROOMS.map((r) => r.id).sort());
			for (const f of frameFor(city).floors) expect(frameFor(city).bays % f.rooms.length).toBe(0);
		});
	}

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
		expect(ROOM.parlour.attention(s, city, live({ waiting: 2 }))?.text).toBe('2 waiting');
		const stuck = { stranded: true, lots: [] } as unknown as RoomLive['active'][number];
		expect(ROOM.dock.attention(s, city, live({ active: [stuck] }))?.text).toBe('1 held');
		expect(ROOM.dock.summary(s, city, live())).toEqual(['Nothing on the way']);
		expect(ROOM.counter.summary(s, city, live({ jobs: 1, objectives: [1, 3] }))).toEqual(['1 job', 'Objectives 1 of 3']);
	});

	it('moves between rooms with the arrow keys', () => {
		const f = FRAMES.boston;
		expect(step(f, 'counter', 'ArrowRight')).toBe('dock');
		expect(step(f, 'dock', 'ArrowRight')).toBe('dock');
		expect(step(f, 'counter', 'ArrowUp')).toBe('porters');
		expect(step(f, 'dock', 'ArrowUp')).toBe('cold');
		expect(step(f, 'counter', 'ArrowDown')).toBe('depot');
		expect(step(f, 'trophy', 'ArrowUp')).toBe('trophy');
		expect(step(f, 'wagons', 'ArrowDown')).toBe('wagons');
		expect(step(f, 'hoist', 'ArrowUp')).toBe('telegraph');
	});
});
