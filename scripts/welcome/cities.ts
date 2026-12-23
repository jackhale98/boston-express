// The cities on the front page (drawn in by scripts/welcome/art.mjs), written before every build (npm's prebuild) from the city packs and
// their network data, so a new city shows up on the front page by itself:
//   node scripts/welcome/cities.ts (writes static/welcome/cities.json and nyc.json)
// Boston's network is built live from the MBTA's API, so its lines come from scripts/welcome/lines.json
// (the front page map's job) and its stations from static/welcome/stations.json; other cities' come from
// the network files CI builds.
import { readFileSync, writeFileSync } from 'node:fs';
import { CITIES } from '../../src/lib/game/meta.ts';
import type { CityPack } from '../../src/lib/game/city/pack.ts';

interface Mark {
	short: string;
	color: string;
	text: string;
}
interface CityCard {
	id: string;
	name: string;
	marks: Mark[];
	allNight: boolean;
	stations: number;
}

const read = (path: string) => JSON.parse(readFileSync(new URL(`../../${path}`, import.meta.url), 'utf8'));

/** Boston's short line marks, as the app shows them (src/lib/netbuild.ts). */
const BOSTON_SHORT: Record<string, string> = { Red: 'RL', Orange: 'OL', Blue: 'BL', Mattapan: 'M' };

function marksOf(pack: CityPack): { marks: Mark[]; stations: number } {
	if (pack.feeds.kind === 'mbta') {
		const lines = read('scripts/welcome/lines.json') as { routes: { id: string; name: string; mode: string; color: string }[] };
		const marks = lines.routes
			.filter((r) => r.mode === 'subway' || r.mode === 'light')
			.map((r) => ({ short: BOSTON_SHORT[r.id] ?? r.name, color: r.color, text: '#FFFFFF' }));
		return { marks, stations: Object.keys(read('static/welcome/stations.json')).length };
	}
	const net = read(`static/${pack.feeds.network}`) as {
		routes: { id: string; name: string; short: string; color: string; textColor: string; mode: string }[];
		stations: Record<string, { routes: string[] }>;
	};
	const rail = new Set(net.routes.filter((r) => r.mode !== 'bus' && r.mode !== 'ferry').map((r) => r.id));
	const seen = new Set<string>();
	const marks: Mark[] = [];
	// One mark per line: the expresses (6X, 7X) are their line running fast, and the shuttles share one S.
	for (const r of net.routes) {
		if ((r.mode !== 'subway' && r.mode !== 'light') || / express$/i.test(r.name) || seen.has(r.short)) continue;
		seen.add(r.short);
		marks.push({ short: r.short, color: r.color, text: r.textColor });
	}
	const stations = Object.values(net.stations).filter((s) => s.routes.some((r) => rail.has(r)));
	return { marks, stations: stations.length };
}

const cards: CityCard[] = Object.values(CITIES).map((pack) => ({
	id: pack.id,
	name: pack.name,
	...marksOf(pack),
	allNight: !!pack.allNight
}));
const write = (name: string, data: unknown) => writeFileSync(new URL(`../../static/welcome/${name}`, import.meta.url), JSON.stringify(data));
write('cities.json', { cities: cards });

// New York's subway for the way-bill while Boston's trains are asleep: its lines (mark, name, colour, and the
// lettering's where it isn't white) and its stations' names.
const nyc = read('static/data/cities/nyc/network.json') as {
	routes: { id: string; name: string; short: string; color: string; textColor: string; mode: string }[];
	stations: Record<string, { name: string; routes: string[] }>;
};
const lines = nyc.routes.filter((r) => r.mode === 'subway' || r.mode === 'light');
const ids = new Set(lines.map((r) => r.id));
write('nyc.json', {
	routes: Object.fromEntries(lines.map((r) => [r.id, [r.short, r.name, r.color, ...(/^#fff/i.test(r.textColor) ? [] : [r.textColor])]])),
	stations: Object.fromEntries(
		Object.entries(nyc.stations)
			.filter(([, s]) => s.routes.some((r) => ids.has(r)))
			.map(([id, s]) => [id, s.name])
	)
});
