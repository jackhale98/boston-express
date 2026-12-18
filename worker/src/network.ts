// The network, built by the same code as the app (src/lib/netbuild.ts) but without line shapes:
// the Dispatcher needs stations and stop patterns, not geometry.
import { buildNetwork, isRail, NETWORK_VERSION, patternParams, ROUTE_PARAMS, routesFrom, type Network } from '../../src/lib/netbuild';
import type { Schedule } from '../../src/lib/schedule';
export { NETWORK_VERSION };

export const MBTA = 'https://api-v3.mbta.com';

interface Res {
	id: string;
	type: string;
	attributes: Record<string, any>;
	relationships?: Record<string, { data: any }>;
}
interface Doc {
	data: Res[];
	included?: Res[];
}

let base = MBTA;
/** Point the Dispatcher at another V3-compatible server (local testing with a fake feed). */
export function setMbtaBase(url: string | undefined) {
	base = (url || MBTA).replace(/\/$/, '');
}

export async function mbtaGet(path: string, params: Record<string, string>, key: string): Promise<Doc> {
	const url = new URL(base + path);
	for (const [k, v] of Object.entries(params)) url.searchParams.set(k, v);
	if (key) url.searchParams.set('api_key', key);
	const res = await fetch(url, { headers: { accept: 'application/vnd.api+json' }, signal: AbortSignal.timeout(25_000) });
	if (!res.ok) throw new Error(`MBTA ${res.status} for ${path}`);
	return res.json();
}

export async function fetchNetwork(key: string): Promise<Network> {
	const routes = routesFrom(await mbtaGet('/routes', ROUTE_PARAMS, key));
	const rail = routes.filter((r) => isRail(r.mode)).map((r) => r.id);
	const other = routes.filter((r) => !isRail(r.mode)).map((r) => r.id);
	const railDoc = await mbtaGet('/route_patterns', patternParams(rail, 'rail', false), key);
	const otherDoc = other.length ? await mbtaGet('/route_patterns', patternParams(other, 'other', false), key) : null;
	return buildNetwork(routes, railDoc, otherDoc, { shapes: false, now: Date.now() });
}

/**
 * A city's real timetable, built weekly in CI and served with the site: the same file the app loads, so
 * both time trips alike. Null when it can't be had (the network then times trips by rule of thumb).
 */
export async function fetchSchedule(city: string): Promise<{ text: string; schedule: Schedule } | null> {
	try {
		const res = await fetch(`https://standclear.org/data/cities/${city}/schedule.json`, { signal: AbortSignal.timeout(20_000), cf: { cacheTtl: 300 } } as RequestInit);
		if (!res.ok) return null;
		const text = await res.text();
		const schedule = JSON.parse(text) as Schedule;
		return schedule?.r ? { text, schedule } : null;
	} catch (e) {
		console.warn(`${city} timetable unavailable`, e);
		return null;
	}
}
