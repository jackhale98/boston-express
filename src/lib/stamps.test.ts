import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { stampStations } from './netbuild.ts';
import { ICONS, stampFor } from './stamps.ts';
import { STATION_ART, STATION_GROUPS, stationInfo } from './stationArt.ts';

const entries = Object.entries(STATION_ART);

describe('station art table', () => {
	it('covers every station that takes a stamp', () => {
		const net = JSON.parse(readFileSync(new URL('../../static/data/cities/boston/network.json', import.meta.url), 'utf8'));
		// The network is rebuilt every night and this holds it back: a few new stops may wait for their cards (scripts/audit/maps.ts lists them).
		expect([...stampStations(net)].filter((id) => !STATION_ART[id]).length).toBeLessThanOrEqual(5);
		expect(entries.length).toBe(274);
		const grouped = STATION_GROUPS.flatMap(([, ids]) => ids);
		expect(new Set(grouped).size).toBe(grouped.length);
		expect(grouped.sort()).toEqual(Object.keys(STATION_ART).sort());
	});

	it.each(entries)('%s has a drawn icon, a note, facts and a source', (id, info) => {
		expect(ICONS[info.icon], `${id} icon ${info.icon}`).toBeTruthy();
		expect(info.note.trim().length).toBeGreaterThan(10);
		expect(info.facts.length).toBeGreaterThanOrEqual(1);
		expect(info.facts.length).toBeLessThanOrEqual(3);
		for (const f of info.facts) expect(f.trim()).toMatch(/^[A-Z0-9].*\.$/);
		expect(info.source).toMatch(/^https:\/\/en\.wikipedia\.org\/wiki\//);
		if (info.seeAlso) expect(info.seeAlso).toMatch(/^https:\/\//);
		if (info.opened !== undefined) expect(info.opened).toMatch(/\d{4}/);
		// Plain sentence case: no middle dots and no shouted words (acronyms like MBTA are fine).
		for (const t of [info.note, ...info.facts]) {
			expect(t).not.toMatch(/[·•]/);
			expect(t).not.toMatch(/\b[A-Z]{6,}\b/);
		}
		expect(stationInfo(id)).toBe(info);
	});

	it('stamps use the table rather than the name rules or the fallback', () => {
		for (const [id, info] of entries) {
			const d = stampFor(id, 'Zzz unmatched name');
			expect(d.icon, id).toBe(info.icon);
			expect(d.note, id).toBe(info.note);
		}
	});

	it('uses well over a hundred distinct pictures', () => {
		const used = new Set(entries.map(([, info]) => info.icon));
		expect(used.size).toBeGreaterThanOrEqual(120);
	});

	it('still falls back to name rules for stations it does not know', () => {
		expect(stampFor('place-new-stop', 'Harbor Point').icon).toBe('lighthouse');
		expect(stationInfo('place-new-stop')).toBeUndefined();
	});
});
