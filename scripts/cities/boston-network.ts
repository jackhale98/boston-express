// A snapshot of Boston's network for the balance simulator, built the way the app and the Dispatcher build
// it live (src/lib/netbuild.ts) from the MBTA's V3 API, without line shapes. The game itself never reads
// this file; it only lets the simulator play on Boston's real lines.
//
//   MBTA_API_KEY=... node scripts/cities/boston-network.ts > scripts/sim/data/boston-network.json
import { buildNetwork, isRail, patternParams, ROUTE_PARAMS, routesFrom } from '../../src/lib/netbuild.ts';

const KEY = process.env.MBTA_API_KEY ?? '';
async function get(path: string, params: Record<string, string>) {
	const url = new URL(`https://api-v3.mbta.com${path}`);
	for (const [k, v] of Object.entries(params)) url.searchParams.set(k, v);
	if (KEY) url.searchParams.set('api_key', KEY);
	const res = await fetch(url, { headers: { accept: 'application/vnd.api+json' } });
	if (!res.ok) throw new Error(`MBTA ${res.status} for ${path}`);
	return res.json();
}
const routes = routesFrom(await get('/routes', ROUTE_PARAMS));
const rail = routes.filter((r) => isRail(r.mode)).map((r) => r.id);
const other = routes.filter((r) => !isRail(r.mode)).map((r) => r.id);
const railDoc = await get('/route_patterns', patternParams(rail, 'rail', false));
const otherDoc = other.length ? await get('/route_patterns', patternParams(other, 'other', false)) : null;
// A fixed date, so an unchanged network builds an identical file.
const net = buildNetwork(routes, railDoc, otherDoc, { shapes: false, now: 0 });
process.stdout.write(JSON.stringify({ ...net, city: 'boston' }));
