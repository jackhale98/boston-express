import { describe, expect, it } from 'vitest';
import { flatten, hatch, matrix, nib } from './ink.ts';

const ends = (d: string) => flatten(d).map(({ pts, closed }) => [pts[0], pts.at(-1), closed]);
const near = ([x, y]: [number, number], [u, v]: [number, number]) => Math.hypot(x - u, y - v) < 1e-6;

describe('reading path data', () => {
	it('follows straight lines, there and back, from the place each command leaves', () => {
		expect(flatten('M1 2h3v4H1Z')).toEqual([{ closed: true, pts: [[1, 2], [4, 2], [4, 6], [1, 6]] }]);
		expect(flatten('M0 0 2 1 3-1')[0].pts).toEqual([[0, 0], [2, 1], [3, -1]]);
		expect(flatten('m1 1 2 0m0 3l-.5.5')).toEqual([
			{ closed: false, pts: [[1, 1], [3, 1]] },
			{ closed: false, pts: [[3, 4], [2.5, 4.5]] }
		]);
	});
	it('goes on from the start of a closed shape', () => {
		expect(ends('M1 1h2v2Zl5 5')).toEqual([[[1, 1], [3, 3], true], [[1, 1], [6, 6], false]]);
	});
	it('bends curves through their middle and ends where they say', () => {
		const q = flatten('M0 0Q1 2 2 0T4 0')[0].pts;
		expect(q.some((p) => near(p, [1, 1]))).toBe(true);
		expect(q.some((p) => near(p, [3, -1]))).toBe(true);
		expect(near(q.at(-1)!, [4, 0])).toBe(true);
		expect(near(flatten('M0 0C0 1 1 1 1 0S2-1 2 0')[0].pts.at(-1)!, [2, 0])).toBe(true);
	});
	it('sweeps arcs the way their flags say, even with the flags run together', () => {
		for (const d of ['M-4 0a4 4 0 0 1 8 0', 'M-4 0a4 4 0 018 0']) {
			const pts = flatten(d)[0].pts;
			expect(near(pts.at(-1)!, [4, 0])).toBe(true);
			for (const [x, y] of pts) expect(Math.hypot(x, y)).toBeCloseTo(4, 6);
			expect(Math.min(...pts.map((p) => p[1]))).toBeLessThan(-3.9);
		}
		expect(Math.max(...flatten('M-4 0a4 4 0 0 0 8 0')[0].pts.map((p) => p[1]))).toBeGreaterThan(3.9);
	});
	it('applies transforms from the right', () => {
		const [a, b, c, d, e, f] = matrix('translate(3 4) scale(-2 2)');
		expect([a, b, c, d, e, f]).toEqual([-2, 0, 0, 2, 3, 4]);
		const r = matrix('rotate(90 1 1)');
		expect([r[0] * 2 + r[2] * 1 + r[4], r[1] * 2 + r[3] * 1 + r[5]].map((n) => +n.toFixed(6))).toEqual([1, 2]);
	});
});

describe('the nib', () => {
	it('is fine in an opened room and broader the smaller a drawing is shown, up to three times', () => {
		expect([12, 5.4, 2.9, 1.7, 0.4].map(nib)).toEqual([1, 1, 1.75, 3, 3]);
		expect(nib(0)).toBe(1); // Not laid out yet.
	});
	it('leaves fewer lines in the same shape', () => {
		const box: [number, number][] = [[0, 0], [10, 0], [10, 10], [0, 10]];
		expect(hatch([box], -0.55, 0.5 * 3, 0.58, false).length).toBeLessThan(hatch([box], -0.55, 0.5, 0.58, false).length / 2);
	});
});

describe('hatching', () => {
	const box: [number, number][] = [[0, 0], [10, 0], [10, 10], [0, 10]];
	const lines = hatch([box], -0.55, 0.5, 0.58, false);
	it('stays inside the shape', () => {
		expect(lines.length).toBeGreaterThan(5);
		for (const p of lines.flat()) {
			expect(p[0]).toBeGreaterThan(-0.1);
			expect(p[0]).toBeLessThan(10.1);
			expect(p[1]).toBeGreaterThanOrEqual(0);
			expect(p[1]).toBeLessThanOrEqual(10);
		}
	});
	it('falls on the side away from the light, and the same way each time', () => {
		const left = lines.flat().filter((p) => p[0] < 5).length;
		expect(left).toBeGreaterThan(lines.flat().length * 0.7);
		expect(hatch([box], -0.55, 0.5, 0.58, false)).toEqual(lines);
	});
	it('leaves a hole clear', () => {
		const hole: [number, number][] = [[1, 4], [4, 4], [4, 9], [1, 9]];
		for (const [a, b] of hatch([box, hole], -0.55, 0.5, 0.3, false)) {
			const [x, y] = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
			expect(x > 1.2 && x < 3.8 && y > 4.2 && y < 8.8).toBe(false);
		}
	});
});
