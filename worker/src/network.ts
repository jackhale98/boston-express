// The MBTA's V3 API, with the server's key: live vehicles, alerts and the ferry timetable. The network
// itself comes from the site's files (citydata.ts), the same ones every app loads.

import { fetchWithin } from './deadline';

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

/** The longest one MBTA request may take: the tick (every 15 s) waits for it. */
export const MBTA_TIMEOUT_MS = 10_000;

let base = MBTA;
/** Point the Dispatcher at another V3-compatible server (local testing with a fake feed). */
export function setMbtaBase(url: string | undefined) {
	base = (url || MBTA).replace(/\/$/, '');
}

export async function mbtaGet(path: string, params: Record<string, string>, key: string): Promise<Doc> {
	const url = new URL(base + path);
	for (const [k, v] of Object.entries(params)) url.searchParams.set(k, v);
	if (key) url.searchParams.set('api_key', key);
	return fetchWithin(MBTA_TIMEOUT_MS, url, { headers: { accept: 'application/vnd.api+json' } }, (res) => {
		if (!res.ok) throw new Error(`MBTA ${res.status} for ${path}`);
		return res.json() as Promise<Doc>;
	});
}
