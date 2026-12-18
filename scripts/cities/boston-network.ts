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
if (Object.keys(net.stations).length < 100) throw new Error(`only ${Object.keys(net.stations).length} stations: refusing to publish a broken network`);
process.stdout.write(JSON.stringify({ ...net, city: 'boston' }));
