// New York for the Dispatcher: the network built by CI (served with the site), and the trains and
// alerts from the MTA's GTFS-realtime feeds, which need no key. Boston's feed lives in dispatcher.ts;
// this is the same job for the second city, kept apart so each city's failures stay its own.
import type { Alert, LiveSnapshot, Vehicle } from '../../src/lib/feed';
import {
	decodeFeed,
	ferryIds,
	NYC_ALERTS_URL,
	NYC_FEEDS,
	NYC_FERRY_FEEDS,
	NYC_RAIL_FEEDS,
	nycAlerts,
	nycDepartures,
	nycFeedUrl,
	nycVehicles,
	railIds,
	timetableEntities,
	type Departure,
	type RtEntity,
	type Timetable
} from '../../src/lib/gtfsrt';
import { NETWORK_VERSION, type Network } from '../../src/lib/netbuild';
import { buildGraph, type Graph } from '../../src/lib/game/routing';
import { OfferBook } from '../../src/lib/game/offers';
import { bostonClock } from '../../src/lib/game/meta';
import { fetchSchedule } from './network';

/** Where the site serves the network CI builds (scripts/cities/nyc-network.ts). */
const NETWORK_URL = 'https://standclear.org/data/cities/nyc/network.json';
/** Metro-North's train numbers -> the timetable's route id (scripts/cities/train-numbers.ts). */
const MNR_TRAINS_URL = 'https://standclear.org/data/cities/nyc/mnr-trains.json';
/** Ferry timetables (scripts/cities/timetable.ts): the Staten Island Ferry's only source, NYC Ferry's fallback. */
/** How full each subway line usually is, hour by hour, from turnstile counts (scripts/etl/nyc_history.py). */
const CROWDING_URL = 'https://standclear.org/data/cities/nyc/history/crowding.json';
interface Crowding {
	weekendFactor: number;
	routes: Record<string, number[]>;
}
const TIMETABLE_URL = (key: string) => `https://standclear.org/data/cities/nyc/${key.toLowerCase()}-timetable.json`;
const NETWORK_MAX_AGE = 12 * 3600_000;
/** The feeds update about every 30 seconds; asking more often only repeats them. */
const VEHICLE_EVERY = 30_000;
const ALERT_EVERY = 60_000;

export interface CityLive {
	id: string;
	net: Network | null;
	graph: Graph | null;
	vehicles: Record<string, Vehicle>;
	alerts: Alert[];
	at: number;
	alertsAt: number;
	liveJson: string;
	offers: OfferBook;
	lastError: string;
}

async function bytes(url: string): Promise<Uint8Array> {
	const res = await fetch(url, { signal: AbortSignal.timeout(15_000), headers: { accept: 'application/x-protobuf' } });
	if (!res.ok) throw new Error(`${res.status} from ${url}`);
	return new Uint8Array(await res.arrayBuffer());
}

export class NewYork implements CityLive {
	id = 'nyc';
	net: Network | null = null;
	graph: Graph | null = null;
	vehicles: Record<string, Vehicle> = {};
	alerts: Alert[] = [];
	at = 0;
	alertsAt = 0;
	liveJson = '';
	offers = new OfferBook();
	lastError = '';
	/** The next departures from each station, from the last round of trip updates; kept in memory only. */
	departures: Record<string, Departure[]> = {};
	departuresAt = 0;
	/** What each railroad feed gave last time, for /health. */
	railFeeds: Record<string, { entities: number; trains: number; error?: string; vehicles?: number; skips?: Record<string, number>; sample?: string[] }> = {};
	private netCheckedAt = 0;
	private schedText = '';

	constructor(private store: { get(k: string): string | undefined; put(k: string, v: string): void }) {
		const saved = store.get('network:nyc');
		const savedSched = store.get('schedule:nyc');
		if (saved) this.setNetwork({ ...JSON.parse(saved), ...(savedSched ? { schedule: JSON.parse(savedSched) } : {}) });
		if (savedSched) this.schedText = savedSched;
		const snap = store.get('snapshot:nyc');
		if (snap) {
			const s = JSON.parse(snap) as LiveSnapshot;
			this.at = s.at;
			this.alertsAt = s.alertsAt;
			this.alerts = s.alerts;
			this.vehicles = Object.fromEntries(s.vehicles.map((v) => [v.id, v]));
			this.liveJson = snap;
		}
	}

	private setNetwork(net: Network) {
		this.net = net;
		this.graph = buildGraph(net);
	}

	/** Called every tick; does work only when something is due. */
	async refresh(now: number): Promise<void> {
		try {
			await this.ensureNetwork(now);
			if (!this.net) return;
			let changed = false;
			if (now - this.at >= VEHICLE_EVERY - 1000) {
				const [feeds, rails] = await Promise.all([
					Promise.allSettled(NYC_FEEDS.map((f) => bytes(nycFeedUrl(f)).then(decodeFeed))),
					// The railroads only once the network has their lines.
					Promise.allSettled(
						NYC_RAIL_FEEDS.filter((f) => this.net!.routes.some((r) => r.id.startsWith(`nyc:CR-${f.key}`))).map((f) =>
							bytes(f.url).then((b) => ({ key: f.key, feed: decodeFeed(b) }))
						)
					)
				]);
				const ok = feeds.filter((f): f is PromiseFulfilledResult<ReturnType<typeof decodeFeed>> => f.status === 'fulfilled').map((f) => f.value);
				this.railFeeds = {};
				const asked = NYC_RAIL_FEEDS.filter((f) => this.net!.routes.some((r) => r.id.startsWith(`nyc:CR-${f.key}`)));
				rails.forEach((r, i) => {
					const key = asked[i]?.key ?? String(i);
					this.railFeeds[key] = r.status === 'fulfilled' ? { entities: r.value.feed.entities.length, trains: 0 } : { entities: 0, trains: 0, error: String(r.reason?.message ?? r.reason).slice(0, 120) };
				});
				const railOk = rails.filter((f): f is PromiseFulfilledResult<{ key: 'LI' | 'MN'; feed: ReturnType<typeof decodeFeed> }> => f.status === 'fulfilled').map((f) => f.value);
				if (ok.length || railOk.length) {
					// A feed that failed this time keeps its trains from last time rather than losing them.
					const failedRoutes = feeds.length - ok.length + rails.length - railOk.length;
					const fresh = { ...nycVehicles(ok, this.net, this.vehicles, now) };
					for (const r of railOk) {
						const diag = { skips: {}, sample: [] as string[] };
						const got = nycVehicles([r.feed], this.net, this.vehicles, now, this.idsFor(r.key), diag);
						if (this.railFeeds[r.key])
							Object.assign(this.railFeeds[r.key], {
								trains: Object.keys(got).length,
								vehicles: r.feed.entities.filter((e) => e.vehicle).length,
								skips: diag.skips,
								sample: diag.sample
							});
						Object.assign(fresh, got);
					}
					const boats = await this.ferryBoats(now).catch((e) => {
						console.warn('ferries failed', e);
						return { vehicles: {}, deps: {} as Record<string, Departure[]> };
					});
					Object.assign(fresh, boats.vehicles);
					this.estimateCrowding(fresh, now);
					this.vehicles = failedRoutes ? { ...this.keepOthers(fresh), ...fresh } : fresh;
					const deps = nycDepartures(ok, this.net, now);
					for (const [st, list] of Object.entries(boats.deps)) deps[st] = [...(deps[st] ?? []), ...list].sort((a, b) => a.at - b.at).slice(0, 40);
					for (const r of railOk) {
						for (const [st, list] of Object.entries(nycDepartures([r.feed], this.net, now, undefined, undefined, railIds(r.key))))
							deps[st] = [...(deps[st] ?? []), ...list].sort((a, b) => a.at - b.at).slice(0, 40);
					}
					// A feed that failed keeps its lines' departures out until it answers again; the rest are fresh.
					this.departures = failedRoutes ? { ...this.departures, ...deps } : deps;
					this.departuresAt = now;
					this.at = now;
					changed = true;
				}
				const bad = [...feeds, ...rails].find((f) => f.status === 'rejected') as PromiseRejectedResult | undefined;
				this.lastError = bad ? String(bad.reason?.message ?? bad.reason).slice(0, 200) : '';
			}
			if (now - this.alertsAt >= ALERT_EVERY - 1000) {
				try {
					this.alerts = nycAlerts(decodeFeed(await bytes(NYC_ALERTS_URL)), this.net, now);
					this.alertsAt = now;
					changed = true;
				} catch (e) {
					console.warn('nyc alerts refresh failed', e);
				}
			}
			if (changed) {
				const snap: LiveSnapshot = { at: this.at, alertsAt: this.alertsAt, vehicles: Object.values(this.vehicles), alerts: this.alerts };
				this.liveJson = JSON.stringify(snap);
				this.store.put('snapshot:nyc', this.liveJson);
			}
		} catch (e) {
			console.error('nyc refresh failed', e);
			this.lastError = String((e as Error)?.message ?? e).slice(0, 200);
		}
	}

	/** Trains from feeds that failed this round: kept if they reported in the last few minutes. */
	private keepOthers(fresh: Record<string, Vehicle>): Record<string, Vehicle> {
		const now = Date.now();
		return Object.fromEntries(Object.entries(this.vehicles).filter(([id, v]) => !fresh[id] && now - v.updatedAt < 3 * 60_000));
	}

	/** Metro-North's train number -> route id, fetched with the network (empty until it arrives). */
	private mnrTrains: Record<string, string> = {};
	/** The subway's usual crowding by hour, fetched with the network: the MTA's feeds report none. */
	private crowding: Crowding | null = null;

	/**
	 * Give each subway train the crowding its line usually has at this hour, marked as an estimate, so packed
	 * trains, the "skip packed trains" rule and packed-train jobs work in New York as they do on Boston's
	 * reporting lines. Railroads and ferries are left alone.
	 */
	private estimateCrowding(vehicles: Record<string, Vehicle>, now: number) {
		if (!this.crowding) return;
		const { hour, weekday } = bostonClock(now);
		const factor = weekday === 0 || weekday === 6 ? this.crowding.weekendFactor : 1;
		for (const v of Object.values(vehicles)) {
			if (/^nyc:(CR-|NF-|SF-)/.test(v.routeId) || v.carriages.length) continue;
			const table = this.crowding.routes[v.routeId] ?? this.crowding.routes[v.routeId.replace(/X$/, '')];
			if (!table) continue;
			v.carriages = [{ label: 'Usual', occupancy: 'ESTIMATE', pct: Math.round(table[hour] * factor) }];
		}
	}

	/** Ferry timetables by key, fetched with the network. */
	private timetables: Partial<Record<'NF' | 'SF', Timetable>> = {};
	/** What each ferry gave last time, for /health. */
	ferries: Record<string, { source: 'live' | 'timetable' | 'none'; boats: number; error?: string }> = {};

	/** The boats on the water now: NYC Ferry from its live feeds (its timetable if they fail), the Staten Island Ferry from its timetable. */
	private async ferryBoats(now: number): Promise<{ vehicles: Record<string, Vehicle>; deps: Record<string, Departure[]> }> {
		const vehicles: Record<string, Vehicle> = {};
		const deps: Record<string, Departure[]> = {};
		this.ferries = {};
		for (const key of ['NF', 'SF'] as const) {
			if (!this.net!.routes.some((r) => r.id.startsWith(`nyc:${key}-`))) continue;
			const ids = ferryIds(key);
			let entities: RtEntity[] = [];
			let source: 'live' | 'timetable' | 'none' = 'none';
			let error: string | undefined;
			if (key === 'NF') {
				const got = await Promise.allSettled(NYC_FERRY_FEEDS.map((u) => bytes(u).then(decodeFeed)));
				entities = got.flatMap((g) => (g.status === 'fulfilled' ? g.value.entities : []));
				const bad = got.find((g) => g.status === 'rejected') as PromiseRejectedResult | undefined;
				if (bad) error = String(bad.reason?.message ?? bad.reason).slice(0, 120);
				if (entities.length) source = 'live';
			}
			let boats = entities.length ? nycVehicles([{ entities }], this.net!, this.vehicles, now, ids) : {};
			if (!Object.keys(boats).length && this.timetables[key]) {
				entities = timetableEntities(this.timetables[key]!, now);
				boats = nycVehicles([{ entities }], this.net!, this.vehicles, now, ids);
				for (const v of Object.values(boats)) v.source = 'timetable';
				source = 'timetable';
			}
			Object.assign(vehicles, boats);
			for (const [st, list] of Object.entries(nycDepartures([{ entities }], this.net!, now, undefined, undefined, ids))) deps[st] = [...(deps[st] ?? []), ...list];
			this.ferries[key] = { source, boats: Object.keys(boats).length, ...(error ? { error } : {}) };
		}
		return { vehicles, deps };
	}
	private idsFor(key: 'LI' | 'MN') {
		const ids = railIds(key);
		return key === 'MN' ? { ...ids, routeOfTrain: (train: string) => this.mnrTrains[train] } : ids;
	}

	private async ensureNetwork(now: number) {
		if (this.net && this.net.version === NETWORK_VERSION && now - this.netCheckedAt < NETWORK_MAX_AGE) return;
		if (now - this.netCheckedAt < 10 * 60_000 && this.net) return;
		this.netCheckedAt = now;
		try {
			const res = await fetch(NETWORK_URL, { signal: AbortSignal.timeout(20_000), cf: { cacheTtl: 300 } } as RequestInit);
			if (!res.ok) throw new Error(`${res.status} for the New York network`);
			const text = await res.text();
			const net = JSON.parse(text) as Network;
			if (net.version !== NETWORK_VERSION || net.city !== 'nyc') throw new Error('New York network has the wrong version');
			// Any change counts: a rebuild can add lines (the railroads) without a new timetable date.
			// The real timetable, kept apart from the network; the last one stays if this fetch fails.
			const sched = await fetchSchedule('nyc');
			const newSchedule = !!sched && sched.text !== this.schedText;
			if (newSchedule) {
				this.store.put('schedule:nyc', sched!.text);
				this.schedText = sched!.text;
			}
			if (!this.net || text !== this.store.get('network:nyc') || newSchedule) {
				const schedule = newSchedule ? sched!.schedule : this.net?.schedule;
				this.setNetwork(schedule ? { ...net, schedule } : net);
				this.store.put('network:nyc', text);
			}
			try {
				const c = await fetch(CROWDING_URL, { signal: AbortSignal.timeout(20_000), cf: { cacheTtl: 300 } } as RequestInit);
				if (c.ok) this.crowding = (await c.json()) as Crowding;
			} catch (e) {
				console.warn('crowding estimates unavailable', e);
			}
			for (const key of ['NF', 'SF'] as const) {
				if (!net.routes.some((r) => r.id.startsWith(`nyc:${key}-`))) continue;
				try {
					const t = await fetch(TIMETABLE_URL(key), { signal: AbortSignal.timeout(20_000), cf: { cacheTtl: 300 } } as RequestInit);
					if (t.ok) this.timetables[key] = (await t.json()) as Timetable;
				} catch (e) {
					console.warn(`${key} timetable unavailable`, e);
				}
			}
			try {
				const t = await fetch(MNR_TRAINS_URL, { signal: AbortSignal.timeout(20_000), cf: { cacheTtl: 300 } } as RequestInit);
				if (t.ok) this.mnrTrains = (await t.json()) as Record<string, string>;
			} catch (e) {
				console.warn('Metro-North train numbers unavailable', e);
			}
		} catch (e) {
			console.warn('nyc network refresh failed', e);
			if (!this.net) throw e;
		}
	}

	status() {
		return {
			at: this.at,
			alertsAt: this.alertsAt,
			vehicles: Object.keys(this.vehicles).length,
			lines: this.net?.routes.length ?? 0,
			railFeeds: this.railFeeds,
			mnrTrainNumbers: Object.keys(this.mnrTrains).length,
			ferries: this.ferries,
			railroads: { lirr: Object.keys(this.vehicles).filter((k) => k.startsWith('nyc:LI')).length, metroNorth: Object.keys(this.vehicles).filter((k) => k.startsWith('nyc:MN')).length },
			alerts: this.alerts.length,
			network: this.net?.fetchedAt ?? 0,
			lastError: this.lastError
		};
	}
}
