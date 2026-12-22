import { describe, expect, it } from 'vitest';
import type { Vehicle } from '#lib/feed.ts';
import { carAt, crowd, dueAt, IN, OUT, STAND, Street, type Due, type Outside } from './street.ts';

const T0 = 1_000_000;
const train = (id: string, at: number, over: Partial<Due> = {}): Due => ({ id, at, route: 'Red', color: '#DA291C', line: 'RL', sign: 'Alewife', dir: 1, load: 1, ...over });
const quiet: Omit<Outside, 'now'> = { night: false, crowd: 4, due: [], wagon: false };
/** Runs a street for some seconds, eight ticks a second. */
function run(s: Street, from: number, seconds: number, o: Partial<Outside>, look: (now: number) => void = () => {}) {
	for (let i = 0; i < seconds * 8; i++) {
		const now = from + i * 125;
		s.tick(125, { ...quiet, ...o, now });
		look(now);
	}
	return from + seconds * 1000;
}

describe('the trains due at the stop', () => {
	const v = (id: string, over: Partial<Vehicle>) => ({ id, routeId: 'Red', direction: 0, headsign: 'Ashmont', occupancy: null, ...over }) as Vehicle;
	const routes = [
		{ id: 'Red', mode: 'subway' as const, color: '#DA291C', short: 'RL' },
		{ id: '39', mode: 'bus' as const, color: '#FFC72C', short: '39' }
	];
	it('are those predicted there, soonest first, and no buses', () => {
		const list = dueAt(
			[
				v('late', { arrivals: [['x', 1], ['here', 900]] }),
				v('soon', { arrivals: [['here', 300]], direction: 1, occupancy: 'FULL' }),
				v('elsewhere', { arrivals: [['x', 100]] }),
				v('silent', {}),
				v('bus', { routeId: '39', arrivals: [['here', 100]] })
			],
			'here',
			routes
		);
		expect(list.map((d) => d.id)).toEqual(['soon', 'late']);
		expect(list[0]).toMatchObject({ at: 300, line: 'RL', sign: 'Ashmont', dir: -1, load: 3 });
		expect(list[1]).toMatchObject({ dir: 1, load: 1 });
	});
});

describe('a streetcar', () => {
	it('comes along the street, stands at the stop at the predicted time, and goes on the way it was going', () => {
		for (const dir of [1, -1] as const) {
			const xs = [-IN, -IN / 2, 0, STAND, STAND + OUT / 2, STAND + OUT].map((t) => carAt(t, 110, 380, dir) * dir);
			expect([...xs].sort((a, b) => a - b)).toEqual(xs);
			expect(carAt(0, 110, 380, dir)).toBe(110);
			expect(carAt(STAND, 110, 380, dir)).toBe(110);
			// Off the street altogether at both ends.
			for (const t of [-IN, STAND + OUT]) expect(Math.abs(carAt(t, 110, 380, dir) - 190)).toBeGreaterThan(190 + 40);
		}
	});

	it('takes those who came to wait, and never two at once', () => {
		const s = new Street(380, quiet);
		const due = [train('a', T0 + 80_000), train('b', T0 + 90_000), train('c', T0 + 130_000)];
		let most = 0;
		const seen: string[] = [];
		run(s, T0, 200, { due }, (now) => {
			expect(new Set(s.people.map((p) => p.act)).size, 'nobody in two places').toBe(s.people.length);
			const there = s.people.filter((p) => p.still).length;
			most = Math.max(most, there);
			if (s.car && Math.abs(now - s.car.at) < 70 && seen.at(-1) !== s.car.id) seen.push(s.car.id);
			// Taken aboard: nobody left standing as it leaves.
			if (s.car?.id === 'a' && now - s.car.at > STAND) expect(there).toBe(0);
		});
		expect(most).toBeGreaterThan(1);
		// The second is due while the first still stands there, so it isn't shown.
		expect(seen).toEqual(['a', 'c']);
	});

	it('keeps to the latest prediction until it is in sight, and goes if its train does', () => {
		const s = new Street(380, quiet);
		run(s, T0, 1, { due: [train('a', T0 + 60_000)] });
		run(s, T0 + 1000, 1, { due: [train('a', T0 + 90_000)] });
		expect(s.car!.at).toBe(T0 + 90_000);
		run(s, T0 + 2000, 1, { due: [] });
		expect(s.car).toBeNull();
		// In sight, it runs its course whatever the feed says next.
		run(s, T0 + 82_000, 1, { due: [train('a', T0 + 90_000)] });
		run(s, T0 + 83_000, 1, { due: [] });
		expect(s.car!.id).toBe('a');
	});
});

describe('those who pass by', () => {
	it('keep to the number the hour calls for, all of them somebody different', () => {
		const s = new Street(380, quiet);
		run(s, T0, 300, {}, () => {
			expect(s.people.length).toBeLessThanOrEqual(quiet.crowd);
			expect(new Set(s.people.map((p) => p.act)).size).toBe(s.people.length);
		});
		expect(s.people.length).toBeGreaterThan(1);
		expect(crowd(8)).toBeGreaterThan(crowd(13));
		expect(crowd(3)).toBe(1);
	});
	it('see the company’s wagon out and home again while there is work, and not otherwise', () => {
		const idle = new Street(380, quiet);
		run(idle, T0, 120, {}, () => expect(idle.wagon).toBeNull());
		const busy = new Street(380, quiet);
		const ways: number[] = [];
		run(busy, T0, 120, { wagon: true }, () => busy.wagon && ways.at(-1) !== busy.wagon.dir && ways.push(busy.wagon.dir));
		expect(ways.slice(0, 3)).toEqual([1, -1, 1]);
	});
});
