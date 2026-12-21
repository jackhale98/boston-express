// Builds the New York network for the game from the MTA's static GTFS, in the same shape the Boston network
// is built in (src/lib/netbuild.ts): routes, parent stations, the usual stopping patterns of each line,
// simplified track shapes, and the passageways between linked stations. The subway always; the Long Island
// Rail Road and Metro-North when their feeds are given, as New York's Commuter Rail.
// Run by .github/workflows/cities.yml, where the MTA is reachable:
//   node scripts/cities/nyc-network.ts <subway GTFS dir> [LIRR GTFS dir] [Metro-North GTFS dir] > network.json
// Ids carry an "nyc:" prefix so they never collide with Boston's: subway "nyc:A", "nyc:127"; the railroads'
// lines "nyc:CR-LI1", "nyc:CR-MN2" (so the game reads them as Commuter Rail) and stations "nyc:LI237".
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { haversineKm, thin, type LngLat } from '../../src/lib/geo.ts';
import { NETWORK_VERSION, type Network, type Pattern, type Route, type Station } from '../../src/lib/netbuild.ts';

// Ferries come as flags so the railroads keep their places: --nycferry=<dir> --siferry=<dir>.
const flag = (name: string) => process.argv.find((a) => a.startsWith(`--${name}=`))?.slice(name.length + 3) || undefined;
const [SUBWAY, LIRR, MNR] = process.argv.slice(2).filter((a) => !a.startsWith('--'));
const NYC_FERRY = flag('nycferry');
const SI_FERRY = flag('siferry');
if (!SUBWAY) throw new Error('usage: nyc-network.ts <subway gtfs dir> [lirr dir] [mnr dir] [--nycferry=dir] [--siferry=dir]');

/** One system's feed: where it is, how its ids are prefixed, how its lines are named. */
interface System {
	dir: string;
	/** "" for the subway, "LI" and "MN" for the railroads, "NF" for NYC Ferry and "SF" for the Staten Island Ferry. */
	key: string;
	mode: 'subway' | 'commuter' | 'ferry';
}

/** A small CSV reader: GTFS quotes fields that hold commas. */
function csv(dir: string, file: string): Record<string, string>[] {
	const text = readFileSync(join(dir, file), 'utf8').replace(/^\uFEFF/, '');
	const rows: string[][] = [];
	let row: string[] = [];
	let field = '';
	let quoted = false;
	for (let i = 0; i < text.length; i++) {
		const c = text[i];
		if (quoted) {
			if (c === '"' && text[i + 1] === '"') {
				field += '"';
				i++;
			} else if (c === '"') quoted = false;
			else field += c;
		} else if (c === '"') quoted = true;
		else if (c === ',') {
			row.push(field);
			field = '';
		} else if (c === '\n' || c === '\r') {
			if (c === '\r' && text[i + 1] === '\n') i++;
			row.push(field);
			field = '';
			if (row.length > 1 || row[0] !== '') rows.push(row);
			row = [];
		} else field += c;
	}
	if (field || row.length) rows.push([...row, field]);
	const [head, ...body] = rows;
	return body.map((r) => Object.fromEntries(head.map((h, i) => [h.trim(), (r[i] ?? '').trim()])));
}

/** One system's routes, stations, patterns, shapes and passages, with its ids prefixed. */
function build(sys: System) {
	// Stations and patterns: "nyc:" + key + id. Lines: the subway's "nyc:A"; the railroads' "nyc:CR-LI1".
	// Ferry lines are "nyc:NF-ER": never "CR-", which marks a line as a railroad.
	const ferry = sys.mode === 'ferry';
	const P = (id: string, what: 'stop' | 'route' | 'pattern' = 'stop') =>
		what === 'route' && sys.key
			? ferry
				? `nyc:${sys.key}-${id}`
				: `nyc:CR-${sys.key}${id}`
			: what === 'pattern' && sys.key
				? `nyc:${sys.key}${ferry ? 'p' : ''}-${id}`
				: `nyc:${sys.key}${id}`;
	const stops = csv(sys.dir, 'stops.txt');
	// NYC Ferry's feed also carries its free Rockaway shuttle buses (route_type 3): boats only.
	const routesTxt = csv(sys.dir, 'routes.txt').filter((r) => !ferry || !r.route_type || r.route_type === '4' || r.route_type.startsWith('12'));
	const kept = new Set(routesTxt.map((r) => r.route_id));
	const trips = csv(sys.dir, 'trips.txt').filter((t) => kept.has(t.route_id));
	const stopTimes = csv(sys.dir, 'stop_times.txt');
	// Shapes are optional (the ferries' feeds may have none): a line without them is drawn stop to stop.
	let shapesTxt: Record<string, string>[] = [];
	try {
		shapesTxt = csv(sys.dir, 'shapes.txt');
	} catch {
		/* no shapes */
	}
	let transfers: Record<string, string>[] = [];
	try {
		transfers = csv(sys.dir, 'transfers.txt');
	} catch {
		/* no transfers file */
	}

	// ---------- stations ----------
	const parentOf = new Map<string, string>();
	const parents = new Map<string, Record<string, string>>();
	for (const s of stops) {
		if (s.location_type === '1') parents.set(s.stop_id, s);
	}
	for (const s of stops) {
		if (s.location_type === '1') parentOf.set(s.stop_id, s.stop_id);
		else if (s.parent_station) parentOf.set(s.stop_id, s.parent_station);
		else {
			// A platform with no parent stands for its own station.
			parents.set(s.stop_id, s);
			parentOf.set(s.stop_id, s.stop_id);
		}
	}

	// ---------- patterns: the usual stopping orders of each line, each way ----------
	const tripsById = new Map(trips.map((t) => [t.trip_id, t]));
	const seqs = new Map<string, { seq: number; stop: string }[]>();
	for (const st of stopTimes) {
		const list = seqs.get(st.trip_id) ?? seqs.set(st.trip_id, []).get(st.trip_id)!;
		list.push({ seq: Number(st.stop_sequence), stop: st.stop_id });
	}
	type Group = { routeId: string; direction: number; stops: string[]; count: number; headsigns: Map<string, number>; shape: string };
	const groups = new Map<string, Group>();
	for (const [tripId, list] of seqs) {
		const t = tripsById.get(tripId);
		if (!t) continue;
		list.sort((a, b) => a.seq - b.seq);
		const stations: string[] = [];
		for (const { stop } of list) {
			const p = parentOf.get(stop) ?? stop;
			if (stations[stations.length - 1] !== p) stations.push(p);
		}
		if (stations.length < 2) continue;
		const direction = Number(t.direction_id || 0);
		const key = `${t.route_id}|${direction}|${stations.join('>')}`;
		const g = groups.get(key) ?? groups.set(key, { routeId: t.route_id, direction, stops: stations, count: 0, headsigns: new Map(), shape: t.shape_id }).get(key)!;
		g.count++;
		g.headsigns.set(t.trip_headsign, (g.headsigns.get(t.trip_headsign) ?? 0) + 1);
		if (!g.shape && t.shape_id) g.shape = t.shape_id;
	}
	const byRouteDir = new Map<string, Group[]>();
	for (const g of groups.values()) {
		const k = `${g.routeId}|${g.direction}`;
		(byRouteDir.get(k) ?? byRouteDir.set(k, []).get(k)!).push(g);
	}
	const top = (m: Map<string, number>) => [...m.entries()].sort((a, b) => b[1] - a[1])[0]?.[0] ?? '';
	const patterns: Pattern[] = [];
	const keptShapes = new Map<string, string[]>();
	for (const [k, list] of byRouteDir) {
		list.sort((a, b) => b.count - a.count);
		const total = list.reduce((a, g) => a + g.count, 0);
		// The patterns most trains run: at least one, then any carrying 4% of the line's trains, up to six.
		const kept = list.filter((g, i) => i === 0 || (g.count >= total * 0.04 && i < 6));
		kept.forEach((g, i) => {
			patterns.push({ id: P(`${k.replace('|', '-')}-${i}`, 'pattern'), routeId: P(g.routeId, 'route'), direction: g.direction, headsign: top(g.headsigns), stops: g.stops.map((x) => P(x)) });
			if (g.shape) (keptShapes.get(g.routeId) ?? keptShapes.set(g.routeId, []).get(g.routeId)!).push(g.shape);
		});
	}

	// ---------- routes ----------
	const routeIds = new Set(patterns.map((p) => p.routeId));
	const routes: Route[] = routesTxt
		.filter((r) => routeIds.has(P(r.route_id, 'route')))
		.map((r, i) => {
			const dirs = [0, 1].map((d) => {
				const ps = patterns.filter((p) => p.routeId === P(r.route_id, 'route') && p.direction === d);
				return ps[0]?.headsign ?? '';
			});
			if (sys.mode === 'commuter') {
				// "Babylon Branch" on the LIRR; "Hudson Line" on Metro-North. Short marks like Boston's: "BAB", "HUD".
				const long = r.route_long_name || r.route_short_name || r.route_id;
				const name = sys.key === 'MN' && !/line$/i.test(long) ? `${long} Line` : long;
				const words = long.replace(/\b(Branch|Line)\b/gi, '').trim().split(/\s+/);
				const short = (words.length > 1 ? words.map((w) => w[0]).join('') : words[0].slice(0, 3)).toUpperCase();
				// Inbound is the way that ends nearer Midtown, as riders mean it, whatever the line's far end.
				const endKm = (d: number) => {
					const last = patterns.find((p) => p.routeId === P(r.route_id, 'route') && p.direction === d)?.stops.at(-1);
					const s = last ? parents.get(last.slice(4 + sys.key.length)) : undefined;
					return s ? haversineKm(Number(s.stop_lat), Number(s.stop_lon), 40.752, -73.98) : Infinity;
				};
				const inDir = endKm(0) < endKm(1) ? 0 : 1;
				return {
					id: P(r.route_id, 'route'),
					name: `${sys.key === 'LI' ? 'LIRR ' : 'Metro-North '}${name}`,
					short,
					color: `#${r.route_color || (sys.key === 'LI' ? '0039A6' : '0039A6')}`,
					textColor: `#${r.route_text_color || 'FFFFFF'}`,
					type: 2,
					mode: 'commuter',
					directionNames: [0, 1].map((d) => (d === inDir ? 'Inbound' : 'Outbound')),
					directionDestinations: dirs,
					sort: 100 + (sys.key === 'LI' ? 0 : 50) + Number(r.route_sort_order || i),
					desc: name
				} satisfies Route;
			}
			if (ferry) {
				// "East River ferry", "Staten Island Ferry"; short marks from the feed or the name's initials.
				const long = (r.route_long_name || r.route_short_name || r.route_id).replace(/\s+route$/i, '').trim();
				const name = /ferry/i.test(long) ? long : `${long} ferry`;
				const words = long.split(/\s+/).filter((w) => /^[A-Za-z]/.test(w));
				const mark = sys.key === 'SF' ? 'SIF' : (r.route_short_name || words.map((w) => w[0]).join('')).toUpperCase().slice(0, 3);
				return {
					id: P(r.route_id, 'route'),
					name,
					short: mark,
					color: `#${r.route_color || (sys.key === 'SF' ? 'D86018' : '1F5F8B')}`,
					textColor: `#${r.route_text_color || 'FFFFFF'}`,
					type: 4,
					mode: 'ferry',
					directionNames: ['Outbound', 'Inbound'],
					directionDestinations: dirs,
					sort: 200 + (sys.key === 'SF' ? 0 : 10) + Number(r.route_sort_order || i),
					desc: name
				} satisfies Route;
			}
			const short = r.route_short_name || r.route_id;
			const shuttle = short === 'S';
			return {
				id: P(r.route_id, 'route'),
				// "A train", "7 train"; the shuttles go by their own names.
				// The diamond expresses (6X, 7X, FX) are the 6, 7 and F running express.
				name: shuttle ? r.route_long_name : r.route_id === 'SI' ? 'Staten Island Railway' : /^\wX$/.test(r.route_id) ? `${r.route_id[0]} express` : `${short} train`,
				short: r.route_id === 'SI' ? 'SIR' : short,
				color: `#${r.route_color || '808183'}`,
				textColor: `#${r.route_text_color || 'FFFFFF'}`,
				type: Number(r.route_type || 1),
				mode: 'subway',
				directionNames: ['Northbound', 'Southbound'],
				directionDestinations: dirs,
				sort: Number(r.route_sort_order || i),
				desc: r.route_long_name
			} satisfies Route;
		})
		.sort((a, b) => a.sort - b.sort);

	// ---------- stations, the lines through them ----------
	const stations: Record<string, Station> = {};
	for (const p of patterns) {
		for (const sid of p.stops) {
			const raw = sid.slice(4 + sys.key.length);
			const s = parents.get(raw);
			if (!s) continue;
			const st = (stations[sid] ??= { id: sid, name: s.stop_name, lat: Number(s.stop_lat), lon: Number(s.stop_lon), routes: [] });
			if (!st.routes.includes(p.routeId)) st.routes.push(p.routeId);
		}
	}
	const childToParent: Record<string, string> = {};
	for (const [child, parent] of parentOf) if (stations[P(parent)] && child !== parent) childToParent[P(child)] = P(parent);

	// ---------- shapes ----------
	const shapePts = new Map<string, { seq: number; pt: LngLat }[]>();
	for (const s of shapesTxt) {
		const list = shapePts.get(s.shape_id) ?? shapePts.set(s.shape_id, []).get(s.shape_id)!;
		list.push({ seq: Number(s.shape_pt_sequence), pt: [Number(s.shape_pt_lon), Number(s.shape_pt_lat)] });
	}
	const shapes: Record<string, LngLat[][]> = {};
	for (const [routeId, ids] of keptShapes) {
		const lines: LngLat[][] = [];
		for (const id of [...new Set(ids)]) {
			const pts = shapePts.get(id);
			if (!pts) continue;
			pts.sort((a, b) => a.seq - b.seq);
			lines.push(thin(pts.map((p) => [Number(p.pt[0].toFixed(5)), Number(p.pt[1].toFixed(5))] as LngLat)));
		}
		if (lines.length) shapes[P(routeId, 'route')] = lines;
	}
	// A line the feed draws no track for is drawn station to station, along its longest pattern.
	for (const r of routes) {
		if (shapes[r.id]) continue;
		const longest = patterns.filter((p) => p.routeId === r.id).sort((a, b) => b.stops.length - a.stops.length)[0];
		if (!longest) continue;
		shapes[r.id] = [longest.stops.flatMap((id) => (stations[id] ? [[stations[id].lon, stations[id].lat] as LngLat] : []))];
	}
	// A pattern that leaves its line's track (the E turned to 2 Av over the F during works, say) gets that run drawn
	// station to station, from the last stop on the track through the stops off it to the next one back on.
	const OFF_TRACK_KM = 0.5;
	const nearTrack = (lat: number, lon: number, lines: LngLat[][]) => {
		for (const pts of lines)
			for (let i = 0; i < pts.length; i++) {
				const [x, y] = pts[i];
				if (haversineKm(lat, lon, y, x) <= OFF_TRACK_KM) return true;
				if (i + 1 < pts.length) {
					const [x2, y2] = pts[i + 1];
					for (const t of [0.25, 0.5, 0.75]) if (haversineKm(lat, lon, y + (y2 - y) * t, x + (x2 - x) * t) <= OFF_TRACK_KM) return true;
				}
			}
		return false;
	};
	for (const p of patterns) {
		const lines = shapes[p.routeId];
		if (!lines) continue;
		const base = [...lines];
		const on = p.stops.map((id) => !stations[id] || nearTrack(stations[id].lat, stations[id].lon, base));
		for (let i = 0; i < p.stops.length; i++) {
			if (on[i]) continue;
			let j = i;
			while (j + 1 < p.stops.length && !on[j + 1]) j++;
			const run = p.stops.slice(Math.max(0, i - 1), Math.min(p.stops.length, j + 2));
			const pts = run.flatMap((id) => (stations[id] ? [[stations[id].lon, stations[id].lat] as LngLat] : []));
			if (pts.length > 1) lines.push(pts);
			i = j;
		}
	}

	// ---------- passages between linked stations (Times Sq, Fulton St and the rest) ----------
	const passages: [string, string, number, string][] = [];
	const seen = new Set<string>();
	for (const t of transfers) {
		const a = P(parentOf.get(t.from_stop_id) ?? t.from_stop_id);
		const b = P(parentOf.get(t.to_stop_id) ?? t.to_stop_id);
		if (a === b || !stations[a] || !stations[b]) continue;
		const key = [a, b].sort().join('|');
		if (seen.has(key)) continue;
		seen.add(key);
		const km = haversineKm(stations[a].lat, stations[a].lon, stations[b].lat, stations[b].lon);
		const minutes = Math.max(2, Math.round(Number(t.min_transfer_time || 180) / 60), Math.round(km * 15));
		passages.push([a, b, minutes, 'a passageway']);
	}


	return { routes, stations, patterns, childToParent, shapes, passages, issued: issuedOf(sys.dir) };
}

/** The schedule's own date, not the build time, so an unchanged feed builds an identical file. */
function issuedOf(dir: string): number {
	let issued = 0;
	for (const file of ['feed_info.txt', 'calendar.txt']) {
		try {
			for (const r of csv(dir, file)) {
				const d = r.feed_start_date || r.start_date;
				if (d) issued = Math.max(issued, Date.UTC(+d.slice(0, 4), +d.slice(4, 6) - 1, +d.slice(6, 8)));
			}
		} catch {
			/* not in this feed */
		}
	}
	return issued;
}

const parts = [
	build({ dir: SUBWAY, key: '', mode: 'subway' }),
	...(LIRR ? [build({ dir: LIRR, key: 'LI', mode: 'commuter' })] : []),
	...(MNR ? [build({ dir: MNR, key: 'MN', mode: 'commuter' })] : []),
	...(SI_FERRY ? [build({ dir: SI_FERRY, key: 'SF', mode: 'ferry' })] : []),
	...(NYC_FERRY ? [build({ dir: NYC_FERRY, key: 'NF', mode: 'ferry' })] : [])
];
const stations = Object.assign({}, ...parts.map((p) => p.stations)) as Record<string, Station>;
const passages = parts.flatMap((p) => p.passages);

// Where a railroad station stands by a subway station (Penn Station, Grand Central, Jamaica, Atlantic Av),
// a walk through the concourse links them, as the subway's own transfers link its stations.
const linked = new Set(passages.map(([a, b]) => [a, b].sort().join('|')));
const rail = Object.values(stations).filter((s) => /^nyc:(LI|MN)/.test(s.id));
for (const r of rail) {
	for (const s of Object.values(stations)) {
		if (s.id === r.id || (/^nyc:(LI|MN)/.test(s.id) && s.id.slice(4, 6) === r.id.slice(4, 6))) continue;
		const km = haversineKm(r.lat, r.lon, s.lat, s.lon);
		if (km > 0.35) continue;
		const key = [r.id, s.id].sort().join('|');
		if (linked.has(key)) continue;
		linked.add(key);
		passages.push([r.id, s.id, Math.max(4, Math.round(3 + km * 15)), 'the concourse']);
	}
}

// A ferry landing a short walk along the wharf from a station (or another ferry's landing) is linked to it:
// the landing stays its own place, so the boats still have landings no train reaches.
const landings = Object.values(stations).filter((s) => /^nyc:(NF|SF)/.test(s.id));
for (const f of landings) {
	for (const s of Object.values(stations)) {
		if (s.id === f.id || s.id.slice(0, 6) === f.id.slice(0, 6)) continue;
		const km = haversineKm(f.lat, f.lon, s.lat, s.lon);
		if (km > 0.45) continue;
		const key = [f.id, s.id].sort().join('|');
		if (linked.has(key)) continue;
		linked.add(key);
		passages.push([f.id, s.id, Math.max(4, Math.round(3 + km * 15)), 'the wharf']);
	}
}

// The railroads' great terminals and junctions, where long-haul work starts.
const HUBS = /^(Penn Station|Grand Central|Jamaica|Atlantic Terminal|Harlem-125 St|Woodside|Long Island City)/;
const hubs = rail.filter((s) => HUBS.test(s.name)).map((s) => s.id);

const net: Network & { passages: typeof passages } = {
	city: 'nyc',
	version: NETWORK_VERSION,
	fetchedAt: Math.max(...parts.map((p) => p.issued)) || Date.now(),
	routes: parts.flatMap((p) => p.routes),
	stations,
	patterns: parts.flatMap((p) => p.patterns),
	childToParent: Object.assign({}, ...parts.map((p) => p.childToParent)),
	shapes: Object.assign({}, ...parts.map((p) => p.shapes)),
	passages,
	...(hubs.length ? { places: { hubs } } : {})
};
process.stdout.write(JSON.stringify(net));
process.stderr.write(`${net.routes.length} lines, ${Object.keys(stations).length} stations, ${net.patterns.length} patterns, ${passages.length} passages, ${hubs.length} railroad hubs\n`);
