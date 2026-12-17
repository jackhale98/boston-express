import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { PLAYER_EVENTS } from './engine';

describe('player actions', () => {
	it('every action the engine handles, other than the clock, reaches the server', () => {
		const reducer = readFileSync(new URL('./engine/reducer.ts', import.meta.url), 'utf8');
		const handled = [...reducer.matchAll(/case '([a-z-]+)':/g)].map((m) => m[1]).filter((t) => t !== 'tick' && t !== 'catchup');
		expect(handled.length).toBeGreaterThan(8);
		for (const t of handled) expect(PLAYER_EVENTS.has(t as never), t).toBe(true);
	});
});
