// The network: rail lines, ferries and the key buses, with stop patterns and line shapes, and the real
// timetable. Every city's comes from files built in CI and served with the site, the same ones the Dispatcher
// plans with; kept in IndexedDB per city so the app starts offline.
import { get as idbGet, set as idbSet } from 'idb-keyval';
import { city } from './city.svelte';
import { haversineKm } from './geo';
import { NETWORK_VERSION, type Network } from './netbuild';
import type { DataPrint } from './feed';
import type { Schedule } from './schedule';

export type { Mode, Route, Station, Pattern, Network } from './netbuild';
export { legMinutes, modeOf, isRail, isCityRail, NETWORK_VERSION } from './netbuild';

export interface Strip {
	main: string[];
	branches: { after: string; stops: string[]; label: string }[];
}

const VERSION = NETWORK_VERSION;
/** How often an open app looks for newer files itself; /live also says when the Dispatcher has moved on. */
const CHECK_EVERY = 30 * 60_000;
const cacheKey = (cityId: string) => (cityId === 'boston' ? 'bx.network' : `bx.network.${cityId}`);

/** The network as kept on the device: with the versions of the files it came from, and when they were last checked. */
type Kept = Network & { print?: DataPrint; checkedAt?: number };

const baseURI = () => (globalThis as unknown as { document: { baseURI: string } }).document.baseURI;
async function siteFile(path: string): Promise<Response> {
	const res = await fetch(new URL(path, baseURI()), { cache: 'no-cache' });
	if (!res.ok) throw new Error(`the ${path.split('/').pop()} file answered ${res.status}`);
	return res;
}

/** Which versions of the city's files the site serves (data.json, written at deploy). */
async function sitePrint(cityId: string): Promise<DataPrint | null> {
	try {
		const p = (await (await siteFile(`data/cities/${cityId}/data.json`)).json()) as Partial<DataPrint>;
		return { network: String(p.network ?? ''), schedule: String(p.schedule ?? '') };
	} catch {
		return null;
	}
}

const samePrint = (a?: DataPrint | null, b?: DataPrint | null) => !!a && !!b && a.network === b.network && a.schedule === b.schedule;

class NetworkStore {
	/**
	 * Replaced whole, never changed in place: held raw, not as deep state, so the planner and the maps read plain
	 * objects (a proxy on every station, pattern and shape read made planning several times slower on a phone).
	 */
	net = $state.raw<Kept | null>(null);
	error = $state('');
	loading = $state(false);
	/** The city whose network is loading or loaded. */
	private for = '';
	/** The last versions the Dispatcher named that this device went to fetch, so a mismatch is chased once. */
	private chased = '';

	/**
	 * Load the network and timetable of the city on screen: the device's copy at once, then the site's files
	 * whenever they are newer (the very files the Dispatcher plans with: static/data/cities/<city>/).
	 */
	async load(force = false) {
		const id = city.id;
		if (this.loading && this.for === id) return;
		if (this.for !== id) {
			// Another city: nothing of the last one may stay on screen.
			this.for = id;
			this.net = null;
			this.error = '';
		}
		this.loading = true;
		try {
			const cached = (await idbGet(cacheKey(id)).catch(() => null)) as Kept | null;
			if (this.for !== id) return;
			const usable = cached && cached.version === VERSION && cached.city === id ? cached : null;
			if (usable) this.net = usable;
			if (usable && !force && Date.now() - (usable.checkedAt ?? 0) < CHECK_EVERY) return;
			const print = await sitePrint(id);
			if (this.for !== id) return;
			if (usable && print && samePrint(usable.print, print)) {
				usable.checkedAt = Date.now();
				await idbSet(cacheKey(id), $state.snapshot(usable)).catch(() => {});
				return;
			}
			// Fetch what changed: each file asked for by its version, so no cache along the way serves an older one.
			const v = (h?: string) => (h ? `?v=${h}` : `?t=${Date.now()}`);
			const netChanged = !usable || !print || usable.print?.network !== print.network;
			const schedChanged = !usable?.schedule || !print || usable.print?.schedule !== print.schedule;
			const [built, schedule] = await Promise.all([
				netChanged ? siteFile(`data/cities/${id}/network.json${v(print?.network)}`).then((r) => r.json() as Promise<Network>) : Promise.resolve(usable!),
				schedChanged
					? siteFile(`data/cities/${id}/schedule.json${v(print?.schedule)}`)
							.then((r) => r.json() as Promise<Schedule>)
							.then((x) => (x?.r ? x : undefined))
							.catch(() => usable?.schedule)
					: Promise.resolve(usable!.schedule)
			]);
			if (this.for !== id) return;
			if (built.version !== VERSION) throw new Error('This app is older than its network: reload to update it');
			const fresh: Kept = { ...built, city: id, fetchedAt: netChanged ? Date.now() : usable!.fetchedAt, schedule, print: print ?? undefined, checkedAt: Date.now() };
			this.net = fresh;
			await idbSet(cacheKey(id), $state.snapshot(fresh)).catch(() => {});
			this.error = '';
		} catch (e) {
			if (this.for === id && !this.net) this.error = (e as Error).message;
		} finally {
			if (this.for === id) this.loading = false;
		}
	}

	/** The Dispatcher plans with these versions: if they aren't the ones here, fetch the site's (once per version). */
	follow(print: DataPrint) {
		if (!this.net || samePrint(this.net.print, print)) return;
		const key = `${this.for}|${print.network}|${print.schedule}`;
		if (this.chased === key) return;
		this.chased = key;
		this.load(true);
	}
}
export const network = new NetworkStore();

// ---------- helpers that work on a loaded network ----------

export function routeById(net: Network, id: string) {
	return net.routes.find((r) => r.id === id);
}

export function parentOf(net: Network, stopId: string | null | undefined): string | null {
	if (!stopId) return null;
	return net.childToParent[stopId] ?? (net.stations[stopId] ? stopId : null);
}

/** Nearest station on a given route to a point; used when a vehicle reports an unknown platform id. */
export function nearestStation(net: Network, lat: number, lon: number, routeId?: string): string | null {
	let best: string | null = null;
	let bestD = Infinity;
	for (const s of Object.values(net.stations)) {
		if (routeId && !s.routes.includes(routeId)) continue;
		const d = haversineKm(lat, lon, s.lat, s.lon);
		if (d < bestD) {
			bestD = d;
			best = s.id;
		}
	}
	return best;
}

/** One vertical "timetable" strip per route: the longest pattern plus branches that leave it. */
export function stripFor(net: Network, routeId: string): Strip {
	let pats = net.patterns.filter((p) => p.routeId === routeId && p.direction === 0);
	// A route listed only inbound (a seasonal boat out of season): its stops read the other way round.
	if (!pats.length) pats = net.patterns.filter((p) => p.routeId === routeId).map((p) => ({ ...p, stops: [...p.stops].reverse() }));
	if (!pats.length) return { main: [], branches: [] };
	const sorted = [...pats].sort((a, b) => b.stops.length - a.stops.length);
	const main = sorted[0].stops;
	const inMain = new Set(main);
	const branches: Strip['branches'] = [];
	const seen = new Set<string>();
	for (const p of sorted.slice(1)) {
		let after = p.stops[0];
		let run: string[] = [];
		for (const s of p.stops) {
			if (inMain.has(s)) {
				if (run.length) break;
				after = s;
			} else if (!seen.has(s)) {
				run.push(s);
			}
		}
		if (run.length) {
			run.forEach((s) => seen.add(s));
			branches.push({ after, stops: run, label: net.stations[run[run.length - 1]]?.name ?? p.headsign });
		}
	}
	return { main, branches };
}
