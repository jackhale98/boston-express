import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { ICONS, stampFor } from './stamps.ts';
import { STATION_ART_NYC, STATION_GROUPS_NYC } from './stationArtNyc.ts';
import { loadNycArt, stationInfo } from './stationArt.ts';

const entries = Object.entries(STATION_ART_NYC);
const network = JSON.parse(readFileSync(new URL('../../static/data/cities/nyc/network.json', import.meta.url), 'utf8')) as {
	stations: Record<string, { name: string }>;
};

describe('New York station art table', () => {
	it('covers the stations and ferry landings on the New York network, by the names it gives them', () => {
		// Bus terminals take no stamp, so they have no card. The network is rebuilt every night and these tests hold it
		// back, so a station or two the MTA has just added, closed or renamed may wait for its card (scripts/audit/maps.ts
		// lists them; the name rules draw one meanwhile).
		const stations = Object.keys(network.stations).filter((id) => !id.startsWith('nyc:BT-'));
		expect(stations.filter((id) => !STATION_ART_NYC[id]).length).toBeLessThanOrEqual(5);
		expect(entries.filter(([id]) => !network.stations[id]).length).toBeLessThanOrEqual(5);
		expect(entries.filter(([id, info]) => network.stations[id] && info.name !== network.stations[id].name).length).toBeLessThanOrEqual(5);
		expect(entries.length).toBe(755);
	});

	it('groups every station exactly once', () => {
		const grouped = STATION_GROUPS_NYC.flatMap(([, ids]) => ids);
		expect(new Set(grouped).size).toBe(grouped.length);
		expect([...grouped].sort()).toEqual(Object.keys(STATION_ART_NYC).sort());
	});

	it.each(entries)('%s has a drawn icon, a note, facts and a source', (id, info) => {
		expect(ICONS[info.icon], `${id} icon ${info.icon}`).toBeTruthy();
		expect(info.note.trim().length).toBeGreaterThan(10);
		expect(info.facts.length).toBeGreaterThanOrEqual(1);
		expect(info.facts.length).toBeLessThanOrEqual(3);
		for (const f of info.facts) expect(f.trim()).toMatch(/^[A-Z0-9].*\.$/);
		// English Wikipedia, or NYC Parks for the few small waterfront parks Wikipedia doesn't cover.
		expect(info.source).toMatch(/^https:\/\/(en\.wikipedia\.org\/wiki|www\.nycgovparks\.org\/parks)\//);
		if (info.seeAlso) expect(info.seeAlso).toMatch(/^https:\/\/(en\.wikipedia\.org\/wiki|www\.nycgovparks\.org\/parks)\//);
		if (info.opened !== undefined) expect(info.opened).toMatch(/\d{4}/);
		// Plain sentence case: no middle dots, no shouted words, no dash-spaced fragments.
		for (const t of [info.note, ...info.facts]) {
			expect(t).not.toMatch(/[·•]/);
			expect(t).not.toMatch(/\b[A-Z]{6,}\b/);
			expect(t).not.toMatch(/\s[—–]\s/);
		}
	});

	it('uses a wide range of pictures', () => {
		const used = new Set(entries.map(([, info]) => info.icon));
		expect(used.size).toBeGreaterThanOrEqual(200);
		// No single picture stands in for a large share of the city.
		const counts = new Map<string, number>();
		for (const [, info] of entries) counts.set(info.icon, (counts.get(info.icon) ?? 0) + 1);
		expect(Math.max(...counts.values())).toBeLessThanOrEqual(15);
	});

	it('is loaded on demand, then drives the stamps and card backs', async () => {
		const [id, info] = entries[0];
		await loadNycArt();
		expect(stationInfo(id)).toBe(info);
		for (const [sid, sinfo] of entries) {
			const d = stampFor(sid, 'Zzz unmatched name');
			expect(d.icon, sid).toBe(sinfo.icon);
			expect(d.note, sid).toBe(sinfo.note);
		}
	});
});
