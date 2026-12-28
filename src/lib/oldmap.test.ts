import { describe, expect, it } from 'vitest';
import { rgbOf, tone, toneTable } from './oldmap';

/** The CSS filters the sheets were toned with, by the spec's own matrices, then multiplied onto the paper. */
function byFilter([r, g, b]: number[], paper: number[]): number[] {
	const cap = (x: number) => Math.min(1, Math.max(0, x));
	const grey = (r * 0.2126 + g * 0.7152 + b * 0.0722) / 255;
	const s = 1 - 0.45;
	const rows = [
		[0.393 + 0.607 * s, 0.769 - 0.769 * s, 0.189 - 0.189 * s],
		[0.349 - 0.349 * s, 0.686 + 0.314 * s, 0.168 - 0.168 * s],
		[0.272 - 0.272 * s, 0.534 - 0.534 * s, 0.131 + 0.869 * s]
	];
	return rows.map((row, c) => cap((cap(row.reduce((t, k) => t + k * grey, 0)) * 0.85 + 0.075) * 1.04) * paper[c]);
}

describe('the old survey', () => {
	it('is toned as the filters it replaced did', () => {
		for (const paper of [rgbOf('rgb(235, 222, 190)'), rgbOf('#243034')]) {
			const table = toneTable(paper);
			const from = [0, 0, 0, 255, 255, 255, 255, 255, 200, 180, 140, 255, 90, 60, 30, 255, 40, 90, 160, 255];
			const px = new Uint8ClampedArray(from);
			tone(px, table);
			for (let i = 0; i < from.length; i += 4) {
				const want = byFilter(from.slice(i, i + 3), paper);
				want.forEach((w, c) => expect(Math.abs(px[i + c] - w)).toBeLessThanOrEqual(1.1));
				expect(px[i + 3]).toBe(255);
			}
		}
	});

	it('reads the paper as the browser gives it', () => {
		expect(rgbOf('rgb(1, 2, 3)')).toEqual([1, 2, 3]);
		expect(rgbOf('#0a0b0c')).toEqual([10, 11, 12]);
	});
});
