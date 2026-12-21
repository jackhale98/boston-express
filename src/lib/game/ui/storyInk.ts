// The colours of a trip's story on screen: trouble red, a wait or a slip brown, a good end green, the rest plain.
import type { StoryCode, StoryLine, StoryTone } from '../engine';

export const TONE_INK: Record<StoryTone, string> = {
	info: 'var(--ink-2)',
	good: 'var(--signal)',
	warn: 'var(--caution)',
	bad: 'var(--oxblood)'
};

/** Which beat stands for a station when several happened there: trouble first, the plain run of things last. */
const RANK: Record<StoryCode | 'k', number> = { h: 0, p: 0, e: 0, o: 1, u: 1, n: 2, l: 3, m: 4, s: 5, f: 5, r: 6, d: 7, a: 8, c: 9, x: 10, v: 11, b: 12, k: 13 };
export const headline = (lines: StoryLine[]) => [...lines].sort((a, b) => RANK[a.code] - RANK[b.code])[0];
