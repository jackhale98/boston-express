// Checks every line the app can draw, in every city: that it has track to draw, that its track runs past its
// stations (not off to one side, or swapped, or missing a stretch), that its stations sit inside the city's map,
// and that it has stopping patterns both ways for the line page and the route planner.
// Boston's network comes from the MBTA (MBTA_API_KEY), as the app builds it; New York's from the built file.
// Run: MBTA_API_KEY=... node scripts/audit/maps.ts   (exits 1 on any problem)
// BUILT=1 reads Boston's from its built file too: the check on the night's files before they are committed (cities.yml).
import { readFileSync } from 'node:fs';
import { buildNetwork, isRail, patternParams, ROUTE_PARAMS, routesFrom, stampStations, type Network } from '../../src/lib/netbuild.ts';

const km = (aLat: number, aLon: number, bLat: number, bLon: number) => {
	const dLat = ((bLat - aLat) * Math.PI) / 180,
		dLon = ((bLon - aLon) * Math.PI) / 180;
	const s = Math.sin(dLat / 2) ** 2 + Math.cos((aLat * Math.PI) / 180) * Math.cos((bLat * Math.PI) / 180) * Math.sin(dLon / 2) ** 2;
	return 2 * 6371 * Math.asin(Math.sqrt(s));
};
/** Distance from a point to the nearest piece of a polyline, roughly (points and segment midpoints). */
function toLine(lat: number, lon: number, lines: [number, number][][]): number {
	let best = Infinity;
	for (const pts of lines) {
		for (let i = 0; i < pts.length; i++) {
			const [x, y] = pts[i];
			best = Math.min(best, km(lat, lon, y, x));
			if (i + 1 < pts.length) {
				const [x2, y2] = pts[i + 1];
				// A few points along the segment, so a long straight stretch isn't judged by its ends only.
				for (const t of [0.25, 0.5, 0.75]) best = Math.min(best, km(lat, lon, y + (y2 - y) * t, x + (x2 - x) * t));
			}
		}
	}
	return best;
}

async function boston(): Promise<Network | null> {
	if (process.env.BUILT === '1') return JSON.parse(readFileSync('static/data/cities/boston/network.json', 'utf8')) as Network;
	const key = process.env.MBTA_API_KEY ?? '';
	const get = async (path: string, params: Record<string, string>) => {
		const url = new URL(`https://api-v3.mbta.com${path}`);
		for (const [k, v] of Object.entries(params)) url.searchParams.set(k, v);
		if (key) url.searchParams.set('api_key', key);
		const res = await fetch(url, { headers: { accept: 'application/vnd.api+json' } });
		if (!res.ok) throw new Error(`MBTA ${res.status} for ${path}`);
		return res.json();
	};
	try {
		const routes = routesFrom(await get('/routes', ROUTE_PARAMS));
		const rail = routes.filter((r) => isRail(r.mode)).map((r) => r.id);
		const other = routes.filter((r) => !isRail(r.mode)).map((r) => r.id);
		const [railDoc, otherDoc] = await Promise.all([get('/route_patterns', patternParams(rail, 'rail', true)), get('/route_patterns', patternParams(other, 'other', true))]);
		return { ...buildNetwork(routes, railDoc, otherDoc, { shapes: true, now: Date.now() }), city: 'boston' };
	} catch (e) {
		console.log(`Boston: could not fetch the network (${(e as Error).message})`);
		return null;
	}
}

/** The area each city's map can show at its widest (RailMap's MAX_W): a station outside it is misplaced. */
const BOUNDS: Record<string, { lat: [number, number]; lon: [number, number] }> = {
	boston: { lat: [41.3, 43.2], lon: [-72.6, -69.5] },
	nyc: { lat: [40.3, 42.0], lon: [-75.0, -71.5] }
};

function audit(city: string, net: Network): string[] {
	const problems: string[] = [];
	const b = BOUNDS[city];
	const counts: Record<string, number> = {};
	for (const r of net.routes) {
		counts[r.mode] = (counts[r.mode] ?? 0) + 1;
		const label = `${city} ${r.mode} ${r.name} (${r.id})`;
		const lines = (net.shapes[r.id] ?? []) as [number, number][][];
		const pts = lines.reduce((a, l) => a + l.length, 0);
		if (!lines.length || pts < 2) {
			problems.push(`${label}: no track to draw`);
			continue;
		}
		for (const l of lines) for (const [lon, lat] of l) if (!(lat >= b.lat[0] && lat <= b.lat[1] && lon >= b.lon[0] && lon <= b.lon[1])) {
			problems.push(`${label}: track point off the map at ${lat.toFixed(3)}, ${lon.toFixed(3)}`);
			break;
		}
		const pats = net.patterns.filter((p) => p.routeId === r.id);
		const dirs = new Set(pats.map((p) => p.direction));
		// Boats and buses may list one way only (a loop, or a seasonal boat out of season); trains run both ways.
		if (!pats.length) problems.push(`${label}: no stopping patterns`);
		else if ((!dirs.has(0) || !dirs.has(1)) && r.mode !== 'ferry' && r.mode !== 'bus') problems.push(`${label}: stopping patterns only one way (${[...dirs].join(',')})`);
		const stops = [...new Set(pats.flatMap((p) => p.stops))];
		// Boats sail open water and buses wind along streets, so their stops sit further from the drawn line.
		const limit = r.mode === 'ferry' ? 2.5 : r.mode === 'bus' ? 1.5 : r.mode === 'commuter' ? 1.2 : 0.8;
		const far: string[] = [];
		for (const id of stops) {
			const s = net.stations[id];
			if (!s) {
				problems.push(`${label}: pattern names a missing station ${id}`);
				continue;
			}
			if (!(s.lat >= b.lat[0] && s.lat <= b.lat[1] && s.lon >= b.lon[0] && s.lon <= b.lon[1])) problems.push(`${label}: station ${s.name} off the map`);
			const d = toLine(s.lat, s.lon, lines);
			if (d > limit) far.push(`${s.name} ${d.toFixed(1)} km`);
		}
		if (far.length) problems.push(`${label}: ${far.length} of ${stops.length} stations away from the drawn track (${far.slice(0, 4).join('; ')})`);
	}
	console.log(`${city}: ${net.routes.length} lines (${Object.entries(counts).map(([m, n]) => `${n} ${m}`).join(', ')}), ${Object.keys(net.stations).length} stations; ${problems.length} problems`);
	return problems;
}

const all: string[] = [];
const ny = JSON.parse(readFileSync('static/data/cities/nyc/network.json', 'utf8')) as Network;
all.push(...audit('nyc', ny));
// Passport cards: stations with no written card fall back to the name rules. Listed, not a failure. Bus stops take no stamp.
const { STATION_ART } = await import('../../src/lib/stationArt.ts');
const { STATION_ART_NYC } = await import('../../src/lib/stationArtNyc.ts');
function cards(city: string, net: Network, art: Record<string, unknown>) {
	const takes = stampStations(net);
	const stamped = Object.values(net.stations).filter((st) => takes.has(st.id));
	const missing = stamped.filter((st) => !art[st.id]);
	console.log(`${city} passport: ${stamped.length - missing.length} of ${stamped.length} stations have a card`);
	for (const st of missing) console.log(`  no card: ${st.id} | ${st.name} | ${st.lat.toFixed(4)},${st.lon.toFixed(4)} | ${st.routes.join(',')}`);
}
cards('nyc', ny, STATION_ART_NYC);
const bos = await boston();
if (bos) {
	all.push(...audit('boston', bos));
	cards('boston', bos, STATION_ART);
}
for (const p of all) console.log(`  ${p}`);
process.exit(all.length ? 1 : 0);
