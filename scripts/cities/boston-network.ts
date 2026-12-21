// Boston's network, built in CI from the MBTA's V3 API by the same code the app used to run on every
// phone (src/lib/netbuild.ts), into static/data/cities/boston/network.json. The app and the Dispatcher
// both load that one file, the way they load New York's, so they plan on exactly the same map.
//
//   MBTA_API_KEY=... node scripts/cities/boston-network.ts > static/data/cities/boston/network.json
//
// With --no-shapes it leaves out the line drawings (the simulator needs only stations and stop patterns).
import { buildNetwork, isRail, patternParams, ROUTE_PARAMS, routesFrom } from '../../src/lib/netbuild.ts';

const KEY = process.env.MBTA_API_KEY ?? '';
const SHAPES = !process.argv.includes('--no-shapes');
async function get(path: string, params: Record<string, string>) {
	const url = new URL(`https://api-v3.mbta.com${path}`);
	for (const [k, v] of Object.entries(params)) url.searchParams.set(k, v);
	if (KEY) url.searchParams.set('api_key', KEY);
	for (let attempt = 1; ; attempt++) {
		const res = await fetch(url, { headers: { accept: 'application/vnd.api+json' } });
		if (res.ok) return res.json();
		if (attempt >= 3) throw new Error(`MBTA ${res.status} for ${path}`);
		await new Promise((r) => setTimeout(r, 5000 * attempt));
	}
}
const routes = routesFrom(await get('/routes', ROUTE_PARAMS));
const rail = routes.filter((r) => isRail(r.mode)).map((r) => r.id);
const other = routes.filter((r) => !isRail(r.mode)).map((r) => r.id);
const railDoc = await get('/route_patterns', patternParams(rail, 'rail', SHAPES));
const otherDoc = other.length ? await get('/route_patterns', patternParams(other, 'other', SHAPES)) : null;
// A fixed date, so an unchanged network builds an identical file (and the same fingerprint).
const net = buildNetwork(routes, railDoc, otherDoc, { shapes: SHAPES, now: 0 });
// Every platform and track of the map's stations, not only those its typical trips stop at: a train standing at
// Alewife's track 2 or South Station's track 3 reports that track as its stop, and a track the map doesn't know
// reads as a train gone from the station.
const ids = Object.keys(net.stations).filter((id) => id.startsWith('place-'));
const kids = await get('/stops', { 'filter[id]': ids.join(','), include: 'child_stops', 'fields[stop]': 'location_type' });
const platform = new Set<string>((kids.included ?? []).filter((x: any) => x.attributes.location_type === 0).map((x: any) => x.id));
for (const st of kids.data) for (const c of st.relationships?.child_stops?.data ?? []) if (platform.has(c.id)) net.childToParent[c.id] ??= st.id;
if (Object.keys(net.stations).length < 100) throw new Error(`only ${Object.keys(net.stations).length} stations: refusing to publish a broken network`);
process.stdout.write(JSON.stringify({ ...net, city: 'boston' }));
