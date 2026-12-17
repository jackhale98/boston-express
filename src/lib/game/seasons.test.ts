import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { SEASONS, nextSeason, seasonsOn } from './seasons';

const nyc = JSON.parse(readFileSync(new URL('../../../static/data/cities/nyc/network.json', import.meta.url), 'utf8')) as { stations: Record<string, unknown> };

describe('seasonal events', () => {
	it('fall on the right days', () => {
		expect(seasonsOn('boston', '2026-12-17').map((s) => s.id)).toEqual(['holiday']);
		expect(seasonsOn('boston', '2026-12-25')).toEqual([]);
		// Patriots' Day 2027 is Monday, April 19; Thanksgiving 2026 is Thursday, November 26.
		expect(seasonsOn('boston', '2027-04-19').map((s) => s.id)).toContain('marathon');
		expect(seasonsOn('nyc', '2027-04-19').map((s) => s.id)).not.toContain('marathon');
		expect(seasonsOn('nyc', '2026-11-26').map((s) => s.id).sort()).toEqual(['parade', 'thanksgiving']);
		expect(seasonsOn('boston', '2026-11-23').map((s) => s.id)).toEqual(['thanksgiving']);
		// The New York Marathon on the first Sunday of November: November 1, 2026.
		expect(seasonsOn('nyc', '2026-11-01').map((s) => s.id)).toContain('nyc-marathon');
		expect(nextSeason('boston', '2026-12-26')).toMatchObject({ season: { id: 'newyear' }, from: '2026-12-31' });
	});

	it('name New York places that are on the network', () => {
		for (const s of SEASONS) for (const id of s.jobs?.places?.nyc ?? []) expect(nyc.stations[id], `${s.id} ${id}`).toBeTruthy();
	});

	it('read in sentence case, without middle dots', () => {
		for (const s of SEASONS) for (const t of [s.name, s.blurb]) expect(t).not.toMatch(/[·•]|\b[A-Z]{5,}\b/);
	});
});
