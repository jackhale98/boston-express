// The front page's list of cities, written before every build (npm's prebuild) from the city packs and
// their network data, so a new city shows up on the front page by itself:
//   node scripts/welcome/cities.ts > static/welcome/cities.json
// Boston's network is built live from the MBTA's API, so its lines come from scripts/welcome/lines.json
// (the front page map's job) and its stations from static/welcome/stations.json; other cities' come from
// the network files CI builds.
import { readFileSync } from 'node:fs';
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
	trains: string;
	allNight: boolean;
	stations: number;
	byArea: boolean;
}

const read = (path: string) => JSON.parse(readFileSync(new URL(`../../${path}`, import.meta.url), 'utf8'));

/** Boston's short line marks, as the app shows them (src/lib/netbuild.ts). */
const BOSTON_SHORT: Record<string, string> = { Red: 'RL', Orange: 'OL', Blue: 'BL', Mattapan: 'M' };

function marksOf(pack: CityPack): { marks: Mark[]; stations: number; byArea: boolean } {
	if (pack.feeds.kind === 'mbta') {
		const lines = read('scripts/welcome/lines.json') as { routes: { id: string; name: string; mode: string; color: string }[] };
		const marks = lines.routes
			.filter((r) => r.mode === 'subway' || r.mode === 'light')
			.map((r) => ({ short: BOSTON_SHORT[r.id] ?? r.name, color: r.color, text: '#FFFFFF' }));
		return { marks, stations: Object.keys(read('static/welcome/stations.json')).length, byArea: false };
	}
	const net = read(`static/${pack.feeds.network}`) as {
		routes: { id: string; name: string; short: string; color: string; textColor: string; mode: string }[];
		stations: Record<string, { routes: string[]; area?: string }>;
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
	return { marks, stations: stations.length, byArea: stations.some((s) => s.area) };
}

/** "The subway, plus light rail, buses, Commuter Rail and ferries." */
function trainsOf(pack: CityPack): string {
	const modes = new Set([...pack.baseModes, ...pack.ladder.flatMap((t) => t.modes ?? [])]);
	const words: string[] = [];
	if (modes.has('subway')) words.push('the subway');
	if (modes.has('light')) words.push('light rail');
	if (modes.has('bus')) words.push('the big bus routes');
	if (modes.has('commuter')) words.push(pack.commuterName ?? 'Commuter Rail');
	if (modes.has('ferry')) words.push('the harbor ferries');
	const [first, ...rest] = words;
	const list = rest.length > 1 ? `${rest.slice(0, -1).join(', ')} and ${rest.at(-1)}` : (rest[0] ?? '');
	const s = rest.length ? `${first}, plus ${list}` : first;
	return `${s[0].toUpperCase()}${s.slice(1)}.`;
}

const cards: CityCard[] = Object.values(CITIES).map((pack) => ({
	id: pack.id,
	name: pack.name,
	...marksOf(pack),
	trains: trainsOf(pack),
	allNight: !!pack.allNight
}));
process.stdout.write(JSON.stringify({ cities: cards }));
