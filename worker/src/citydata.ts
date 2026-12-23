// A city's network and timetable, as the site serves them (static/data/cities/<city>/, built in CI). The app
// loads the very same files, so the Dispatcher and every phone plan on one map. The site's data.json names
// the version of each file (a short hash, written at deploy); the Dispatcher looks at it every few minutes
// and reloads only what changed, and tells the apps in /live which version it has.
import type { DataPrint } from '../../src/lib/feed';
import { NETWORK_VERSION, type Network } from '../../src/lib/netbuild';
import type { Schedule } from '../../src/lib/schedule';
import { fetchWithin } from './deadline';

export const SITE = 'https://standclear.org';
/** How often to look at data.json. */
export const DATA_EVERY = 5 * 60_000;

async function text(url: string): Promise<string> {
	return fetchWithin(20_000, url, { cf: { cacheTtl: 60 } } as RequestInit, (res) => {
		if (!res.ok) throw new Error(`${res.status} for ${url}`);
		return res.text();
	});
}

/** The versions the site serves now. */
export async function sitePrint(city: string): Promise<DataPrint> {
	const p = JSON.parse(await text(`${SITE}/data/cities/${city}/data.json?t=${Math.floor(Date.now() / 60_000)}`)) as Partial<DataPrint>;
	return { network: String(p.network ?? ''), schedule: String(p.schedule ?? '') };
}

/** The network as the server keeps it: no line drawings, which only the app's maps need. */
function lean(net: Network): Network {
	return { ...net, shapes: {} } as Network;
}

export interface Loaded {
	print: DataPrint;
	/** The network without its timetable or drawings, as text: what the server stores. */
	netText: string;
	schedText: string;
	net: Network;
}

/**
 * Load what changed since `have`; null when nothing did. Throws when the site's network can't be used
 * (missing, or built by another version of the network code), so the caller keeps what it has.
 */
export async function loadCity(city: string, have: DataPrint | null, kept: { netText: string; schedText: string } | null): Promise<Loaded | null> {
	const print = await sitePrint(city);
	if (!print.network) throw new Error(`the site has no ${city} network yet`);
	if (have && have.network === print.network && have.schedule === print.schedule) return null;
	let netText = kept?.netText ?? '';
	if (!have || have.network !== print.network || !netText) {
		const net = JSON.parse(await text(`${SITE}/data/cities/${city}/network.json?v=${print.network}`)) as Network;
		if (net.version !== NETWORK_VERSION) throw new Error(`the ${city} network on the site is version ${net.version}, not ${NETWORK_VERSION}`);
		netText = JSON.stringify(lean({ ...net, city }));
	}
	let schedText = kept?.schedText ?? '';
	if (print.schedule && (!have || have.schedule !== print.schedule || !schedText)) schedText = await text(`${SITE}/data/cities/${city}/schedule.json?v=${print.schedule}`);
	const schedule = schedText ? (JSON.parse(schedText) as Schedule) : undefined;
	const net = { ...(JSON.parse(netText) as Network), fetchedAt: Date.now(), ...(schedule?.r ? { schedule } : {}) };
	return { print, netText, schedText, net };
}
