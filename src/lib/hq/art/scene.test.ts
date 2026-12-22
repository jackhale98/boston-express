import { describe, expect, it } from 'vitest';
import { FRAMES } from '#lib/game/hq/frames.ts';
import { FRONT_HEIGHT } from './scene.ts';

describe('the closed fronts', () => {
	it('stand well above the last at every stage of every city, so a move never looks like a step down', () => {
		for (const [city, stages] of Object.entries(FRAMES)) {
			const [one, two, three] = ([1, 2, 3] as const).map((st) => FRONT_HEIGHT[stages[st].art!]);
			expect(two / one, `${city} into its own building`).toBeGreaterThan(1.25);
			expect(three / two, `${city} downtown`).toBeGreaterThan(1.25);
		}
	});
});
