import { render } from 'svelte/server';
import { describe, expect, it } from 'vitest';
import { UPGRADES } from '#lib/game/engine/tuning.ts';
import { FRAMES, roomsOf, spansOf, type Theme } from '#lib/game/hq/frames.ts';
import { ROOMS, type RoomId } from '#lib/game/hq/rooms.ts';
import { SHOWPIECES } from '#lib/game/hq/showpieces.ts';
import RoomArt from './RoomArt.svelte';
import { CUSTOMERS, line, queueOn } from './Cast.svelte';
import { dayCount, STAGED, type Scene } from './scene.ts';

/** The spans a room's own sheet and its showpiece's picture draw it at (RoomSheet.svelte, PieceCard.svelte). */
const sheets = (id: RoomId) => (STAGED.includes(id) ? [2, 4] : [2]);
const TOP = Object.fromEntries(Object.entries(UPGRADES).map(([k, u]) => [k, u.max])) as Scene['levels'];

const scene = (over: Partial<Scene> = {}): Scene => ({
	queue: 2,
	crates: [false, true, false],
	loading: false,
	levels: TOP,
	depot: [3, 7],
	wire: true,
	line: '#3C6E96',
	branches: 2,
	medals: 4,
	records: 5,
	rules: [true, false, true],
	mail: 2,
	waiting: true,
	tier: 8,
	pieces: [],
	day: 0,
	cat: null,
	...over
});
const draw = (id: RoomId, span: number, theme: Theme, sc: Scene) => render(RoomArt, { props: { id, span, theme, sc } }).body;

/** Every bay a room really has, by city, and its sheet's: at headquarters only, or at any stage. */
function bays(id: RoomId, stages: (1 | 2 | 3)[]) {
	const out = new Map<string, { theme: Theme; span: number }>();
	for (const [city, frames] of Object.entries(FRAMES)) {
		const theme: Theme = city === 'nyc' ? 'nyc' : 'boston';
		for (const span of sheets(id)) out.set(`${theme}, span ${span}`, { theme, span });
		for (const st of stages) {
			for (const f of frames[st].floors) {
				const k = f.rooms.indexOf(id);
				if (k < 0) continue;
				const span = spansOf(frames[st], f)[k];
				out.set(`${theme}, span ${span}`, { theme, span });
			}
		}
	}
	return out;
}

// The rooms with levels, and what each level is: insurance is kept in the counting house.
const LEVELS: [RoomId, keyof Scene['levels']][] = [...ROOMS.flatMap((r): [RoomId, keyof Scene['levels']][] => (r.upgrade ? [[r.id, r.upgrade]] : [])), ['counting', 'insurance']];

describe('the rooms', () => {
	it('show every improvement there is', () => {
		expect(LEVELS.map(([, k]) => k).sort()).toEqual(Object.keys(UPGRADES).sort());
	});

	it.each(LEVELS)('%s looks different at every level of %s, in every bay it has', (id, k) => {
		for (const [where, { theme, span }] of bays(id, [1, 2, 3])) {
			// With work under way and without, and with the depot empty: a level must show whatever the day is like.
			for (const live of [{}, { wire: false, line: null, depot: [0, 7] as [number, number] }, { loading: true }]) {
				const drawn = Array.from({ length: UPGRADES[k].max + 1 }, (_, l) => draw(id, span, theme, scene({ ...live, levels: { ...TOP, [k]: l } })));
				expect(new Set(drawn).size, `${id} (${where}) at levels 0 to ${UPGRADES[k].max}`).toBe(drawn.length);
			}
		}
	});

	it.each(Object.keys(SHOWPIECES) as RoomId[])('%s has its showpiece, and only its own, in every headquarters', (id) => {
		for (const [where, { theme, span }] of bays(id, [3])) {
			const bare = draw(id, span, theme, scene());
			expect(draw(id, span, theme, scene({ pieces: [id] })), `${id} (${where})`).not.toBe(bare);
			expect(draw(id, span, theme, scene({ pieces: ROOMS.map((r) => r.id).filter((x) => x !== id) })), `${id} (${where}) without its own`).toBe(bare);
		}
	});

	// A showpiece may move the room's news about, but never hide it.
	const NEWS: [RoomId, Partial<Scene>, Partial<Scene>][] = [
		['counter', { queue: 0 }, { queue: 2 }],
		['dock', { crates: [false] }, { crates: [true] }],
		['dock', { loading: false }, { loading: true }],
		['counting', { tier: 1 }, { tier: 2 }],
		['porters', { loading: false }, { loading: true }],
		['depot', { depot: [1, 7] }, { depot: [6, 7] }],
		['telegraph', { wire: false }, { wire: true }],
		['wagons', { wire: false }, { wire: true }],
		['hoist', { loading: false }, { loading: true }],
		['line', { line: '#3C6E96' }, { line: '#D49A2A' }],
		['line', { wire: false }, { wire: true }],
		['maproom', { branches: 1 }, { branches: 2 }],
		['trophy', { medals: 1 }, { medals: 2 }],
		['dispatcher', { rules: [true, false, false] }, { rules: [true, true, false] }],
		['mail', { mail: 1 }, { mail: 2 }],
		['parlour', { waiting: false }, { waiting: true }]
	];
	it.each(NEWS)('%s still tells its news with the showpiece in: %o or %o', (id, a, b) => {
		for (const { theme, span } of bays(id, [3]).values()) {
			expect(draw(id, span, theme, scene({ ...a, pieces: [id] }))).not.toBe(draw(id, span, theme, scene({ ...b, pieces: [id] })));
		}
	});

	it.each(STAGED)('%s has a bed for the cat, with its showpiece and without', (id) => {
		for (const { theme, span } of bays(id, [3]).values())
			for (const pieces of [[], [id]]) expect(draw(id, span, theme, scene({ pieces, cat: id }))).not.toBe(draw(id, span, theme, scene({ pieces })));
	});

	it('bring every customer round, never two alike in a line', () => {
		const seen = new Set<string>();
		for (let day = 0; day < CUSTOMERS.length; day++) {
			const queue = queueOn(day, 3);
			expect(new Set(queue).size).toBe(3);
			queue.forEach((c) => seen.add(c));
			// Each behind the one before, and all of them in the picture.
			const xs = line(queue).map((c) => c.x);
			expect([...xs].sort((a, b) => b - a)).toEqual(xs);
			expect(Math.min(...xs)).toBeGreaterThan(-33);
		}
		expect(seen.size).toBe(CUSTOMERS.length);
		expect(dayCount('2026-12-23') - dayCount('2026-12-22')).toBe(1);
	});

	it('are drawn without a number gone wrong', () => {
		for (const id of roomsOf(FRAMES.boston[3]))
			for (const { theme, span } of bays(id, [1, 2, 3]).values())
				for (const pieces of [[], [id]]) expect(draw(id, span, theme, scene({ pieces }))).not.toMatch(/NaN|undefined|Infinity/);
	});
});
