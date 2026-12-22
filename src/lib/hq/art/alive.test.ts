import { describe, expect, it } from 'vitest';
import { awake } from './alive.ts';

describe('the rooms awake', () => {
	it('are a few at a time, and every room gets its turn', () => {
		const rooms = Array.from({ length: 11 }, (_, i) => i);
		const seen = new Set<number>();
		for (let turn = 0; turn < 4; turn++) {
			const now = awake(rooms, turn, 3);
			expect(new Set(now).size).toBe(3);
			now.forEach((r) => seen.add(r));
		}
		expect(seen.size).toBe(11);
	});
	it('are all of them where there are no more than a few', () => {
		expect(awake(['a', 'b'], 5, 3)).toEqual(['a', 'b']);
	});
});
