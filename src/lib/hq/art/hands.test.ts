// Whatever is held stays in the hand that holds it. An arm and what is in it move as one (Folk.svelte, `swing`), so
// nothing held has a movement of its own; a lever somebody heaves on goes as far as their hand does.
import { readFileSync } from 'node:fs';
import { render } from 'svelte/server';
import { describe, expect, it } from 'vitest';
import { ARMS, type Pose } from './Folk.svelte';
import RoomArt from './RoomArt.svelte';
import type { Scene } from './scene.ts';

const css = readFileSync(new URL('./motion.css', import.meta.url), 'utf8');
const files = import.meta.glob<string>('./*.svelte', { query: '?raw', import: 'default', eager: true });
/** What may move in a hand: what is alive or loose in it, or hangs from it. */
const LOOSE = ['mv-goose', 'mv-steam', 'mv-hang', 'mv-sway'];
/** Half as wide again as a hand (Folk.svelte): further off than this, and it has let go. */
const GRIP = 1.2;
/** Where the near and the far hand are, in the figure's own units. */
const hands = (pose: Pose) => ARMS[pose].map((d) => d.match(/-?\d*\.?\d+/g)!.slice(-2).map(Number) as [number, number]);
/** The turns a movement goes through, in degrees. */
const turns = (name: string) => [...css.match(new RegExp(`@keyframes ${name} \\{[\\s\\S]*?\\n\\}`))![0].matchAll(/(-?[\d.]+)deg/g)].map((m) => +m[1]);
const turned = ([x, y]: [number, number], deg: number, [ox, oy]: [number, number]): [number, number] => {
	const [c, s] = [Math.cos((deg * Math.PI) / 180), Math.sin((deg * Math.PI) / 180)];
	return [ox + (x - ox) * c - (y - oy) * s, oy + (x - ox) * s + (y - oy) * c];
};

describe('what is held', () => {
	it('never moves by itself', () => {
		const held = new Set<string>();
		for (const src of Object.values(files)) for (const m of src.matchAll(/holding=\{[^}]*?(\w+)(?: : undefined)?\}/g)) held.add(m[1]);
		expect(held.size).toBeGreaterThan(20);
		for (const [file, src] of Object.entries(files))
			for (const name of held) {
				const body = src.match(new RegExp(`\\{#snippet ${name}\\(\\)\\}([\\s\\S]*?)\\{/snippet\\}`))?.[1] ?? '';
				// The strong porter's load is on their head.
				if (name === 'stack') continue;
				expect([...body.matchAll(/mv-[\w-]+/g)].map((m) => m[0]).filter((c) => !LOOSE.includes(c)), `${name} in ${file}`).toEqual([]);
			}
	});

	it('is still in the far hand when a broom swings from the near shoulder', () => {
		const [near, far] = hands('sweep');
		const shoulder: [number, number] = [0.2, 4.6];
		expect(near[0]).toBeCloseTo(far[0]); // Both on the shaft, upright.
		for (const deg of turns('mv-sweep')) {
			// The shaft turned: a line through two of its points. How far the far hand is from it.
			const [a, b] = [turned([far[0], 0], deg, shoulder), turned([far[0], 12], deg, shoulder)];
			const off = Math.abs((b[0] - a[0]) * (a[1] - far[1]) - (a[0] - far[0]) * (b[1] - a[1])) / 12;
			expect(off).toBeLessThan(0.3);
		}
	});
});

describe('a lever', () => {
	const levels = { porters: 0, depot: 0, telegraph: 0, wagons: 0, hoist: 2, cold: 0, charters: 3, insurance: 0 };
	const sc: Scene = { queue: 0, crates: [], loading: true, levels, depot: [0, 1], wire: true, line: null, branches: 0, medals: 0, records: 0, rules: [false, false, false], mail: 0, waiting: false, tier: 0, pieces: [], day: 0, cat: null };
	it.each([
		['hoist', 'lean'],
		['line', 'reach']
	] as const)('goes with the hand on it: %s', (id, pose) => {
		const art = render(RoomArt, { props: { id, span: 4, theme: 'boston', sc } }).body;
		const [, lx, ly, by] = art.match(/translate\((\S+) (\S+)\)"><g class="mv-lever" style="--by: ?([\d.]+)/)!.map(Number);
		const [, x, y] = art.match(/translate\((\S+) (\S+)\) scale\(1 1\)"><g class="mv-heave"/)!.map(Number);
		const [hand] = hands(pose);
		for (const deg of turns('mv-heave')) {
			const h = turned([x + hand[0], y + hand[1]], deg, [x, y + 16.6]);
			// The lever's shaft at the height of the hand.
			const lean = id === 'hoist' ? 1 / 5 : 0;
			const up = ly - h[1];
			const [tx, ty] = turned([lx + lean * up, ly - up], by * deg, [lx, ly]);
			expect(Math.abs(tx + ((ty - h[1]) * (lx - tx)) / (ly - ty) - h[0]), `${deg} degrees`).toBeLessThan(GRIP);
		}
	});
});
