// New York for the Dispatcher: the network built by CI (served with the site), and the trains and
// alerts from the MTA's GTFS-realtime feeds, which need no key. Boston's feed lives in dispatcher.ts;
// this is the same job for the second city, kept apart so each city's failures stay its own.
import type { Alert, LiveSnapshot, Vehicle } from '../../src/lib/feed';
import {
	decodeFeed,
	elevatorStations,
	feedOfLine,
	ferryIds,
	NYC_ALERTS_URL,
	NYC_BUS_ALERTS_URL,
	NYC_BUS_FEED,
	NYC_EQUIPMENT_URL,
	NYC_FEEDS,
	NYC_FERRY_FEEDS,
	NYC_OUTAGES_URL,
	NYC_RAIL_ALERTS,
	NYC_RAIL_FEEDS,
	nycAlerts,
	nycBusAlerts,
	nycBuses,
	nycDepartures,
	nycElevators,
	nycFeedUrl,
	nycRailAlerts,
	nycVehicles,
	railIds,
	stillMoving,
	timetableEntities,
	type BusStops,
	type Departure,
	type Elevator,
	type NycEquipment,
	type NycOutage,
	type RtEntity,
	type Timetable
} from '../../src/lib/gtfsrt';
import { type Network } from '../../src/lib/netbuild';
import { buildGraph, type Graph } from '../../src/lib/game/routing';
import { OfferBook } from '../../src/lib/game/offers';
import { bostonClock, cityPack } from '../../src/lib/game/meta';
import { DATA_EVERY, loadCity } from './citydata';
import { fetchWithin } from './deadline';
import { SILENT_MS, type DataPrint } from '../../src/lib/feed';

/** Metro-North's train numbers -> the timetable's route id (scripts/cities/train-numbers.ts). */
const MNR_TRAINS_URL = 'https://standclear.org/data/cities/nyc/mnr-trains.json';
/** Ferry timetables (scripts/cities/timetable.ts): the Staten Island Ferry's only source, NYC Ferry's fallback. */
/** How full each subway line usually is, hour by hour, from turnstile counts (scripts/etl/nyc_history.py). */
const CROWDING_URL = 'https://standclear.org/data/cities/nyc/history/crowding.json';
/** Where each bus stop is on the network (scripts/cities/nyc-buses.ts): what the live bus feed is read through. */
const BUS_STOPS_URL = 'https://standclear.org/data/cities/nyc/bus-stops.json';
interface Crowding {
	weekendFactor: number;
	routes: Record<string, number[]>;
}
const TIMETABLE_URL = (key: string) => `https://standclear.org/data/cities/nyc/${key.toLowerCase()}-timetable.json`;
/** Crowding, ferry timetables and train numbers change with the timetable, not by the minute. */
const EXTRAS_EVERY = 12 * 3600_000;
/** The feeds update about every 30 seconds; asking more often only repeats them. */
export const VEHICLE_EVERY = 30_000;
const ALERT_EVERY = 60_000;
/** Elevator outages change a few times an hour. */
const OUTAGES_EVERY = 5 * 60_000;
/** Outages this old are dropped rather than trusted, if the MTA's list can't be read. */
const OUTAGES_KEEP = 6 * 3600_000;
/** How long the buses' and railroads' alerts stand when their feeds stop answering. */
const ALERTS_KEEP = 30 * 60_000;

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
	return fetchWithin(15_000, url, { headers: { accept: 'application/x-protobuf' } }, async (res) => {
		if (!res.ok) throw new Error(`${res.status} from ${url}`);
		return new Uint8Array(await res.arrayBuffer());
	});
}

/** One of the extras as JSON, or null when it isn't there. */
const extra = <T>(url: string, init: RequestInit = { cf: { cacheTtl: 300 } } as RequestInit): Promise<T | null> =>
	fetchWithin(20_000, url, init, async (res) => (res.ok ? ((await res.json()) as T) : null));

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
	/** When each feed of trains last had news (feedOfLine's names), and the lines whose feed has had none for a while. */
	private heard: Record<string, number> = {};
	silent: string[] = [];
	private silentSince = 0;
	/** What each railroad feed gave last time, for /health. */
	railFeeds: Record<string, { entities: number; trains: number; error?: string; vehicles?: number; skips?: Record<string, number>; sample?: string[] }> = {};
	private netCheckedAt = 0;
	private schedText = '';
	/** The versions of the site's files loaded now, told to the apps in /live. */
	print: DataPrint | null = null;

	constructor(
		private store: { get(k: string): string | undefined; put(k: string, v: string): void },
		/** The MTA's Bus Time key, if one is set (secret MTA_BUS_KEY). The feed answers without one today. */
		private busKey?: string
	) {
		const saved = store.get('network:nyc');
		const savedSched = store.get('schedule:nyc');
		if (saved) this.setNetwork({ ...JSON.parse(saved), ...(savedSched ? { schedule: JSON.parse(savedSched) } : {}) });
		if (savedSched) this.schedText = savedSched;
		const print = store.get('data:nyc');
		if (print) this.print = JSON.parse(print) as DataPrint;
		this.offers.load(store.get('offers:nyc'), Date.now());
		const snap = store.get('snapshot:nyc');
		if (snap) {
			const s = JSON.parse(snap) as LiveSnapshot;
			this.at = s.at;
			this.alertsAt = s.alertsAt;
			this.alerts = s.alerts;
			this.vehicles = Object.fromEntries(s.vehicles.map((v) => [v.id, v]));
			this.silent = s.silent ?? [];
			// Still silent until heard from: a restart is no news.
			for (const id of this.silent) this.heard[feedOfLine(id) ?? ''] = 0;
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
				const [feeds, rails, buses] = await Promise.all([
					Promise.allSettled(NYC_FEEDS.map((f) => bytes(nycFeedUrl(f)).then((b) => stillMoving(decodeFeed(b), now, f)))),
					// The railroads only once the network has their lines.
					Promise.allSettled(
						NYC_RAIL_FEEDS.filter((f) => this.net!.routes.some((r) => r.id.startsWith(`nyc:CR-${f.key}`))).map((f) =>
							bytes(f.url).then((b) => ({ key: f.key, feed: stillMoving(decodeFeed(b), now, f.key) }))
						)
					),
					this.liveBuses(now)
				]);
				const ok = feeds.filter((f): f is PromiseFulfilledResult<ReturnType<typeof decodeFeed>> => f.status === 'fulfilled').map((f) => f.value);
				this.railFeeds = {};
				const asked = NYC_RAIL_FEEDS.filter((f) => this.net!.routes.some((r) => r.id.startsWith(`nyc:CR-${f.key}`)));
				rails.forEach((r, i) => {
					const key = asked[i]?.key ?? String(i);
					this.railFeeds[key] = r.status === 'fulfilled' ? { entities: r.value.feed.entities.length, trains: 0 } : { entities: 0, trains: 0, error: String(r.reason?.message ?? r.reason).slice(0, 120) };
				});
				const railOk = rails.filter((f): f is PromiseFulfilledResult<{ key: 'LI' | 'MN'; feed: ReturnType<typeof decodeFeed> }> => f.status === 'fulfilled').map((f) => f.value);
				NYC_FEEDS.forEach((f, i) => feeds[i].status === 'fulfilled' && (this.heard[f] = now));
				for (const r of railOk) this.heard[r.key] = now;
				if (ok.length || railOk.length) {
					// A feed that failed this time, or has frozen, keeps its trains from last time rather than losing them. After a
					// couple of minutes they say nothing any more: its lines have no live data until it is back.
					const feedFailed = (routeId: string) => (this.heard[feedOfLine(routeId) ?? ''] ?? now) < now;
					for (const r of this.net.routes) {
						const f = feedOfLine(r.id);
						// Not heard from since this object started: from the last snapshot before it.
						if (f) this.heard[f] ??= this.at || now;
					}
					this.silent = this.net.routes.filter((r) => now - (this.heard[feedOfLine(r.id) ?? ''] ?? now) > SILENT_MS).map((r) => r.id);
					const silent = new Set(this.silent);
					this.silentSince = silent.size ? this.silentSince || now : 0;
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
					Object.assign(fresh, buses);
					this.estimateCrowding(fresh, now);
					const kept = Object.entries(this.vehicles).filter(([id, v]) => !fresh[id] && feedFailed(v.routeId));
					this.vehicles = Object.fromEntries([...kept, ...Object.entries(fresh)].filter(([, v]) => !silent.has(v.routeId)));
					const deps = nycDepartures(ok, this.net, now);
					for (const [st, list] of Object.entries(boats.deps)) deps[st] = [...(deps[st] ?? []), ...list].sort((a, b) => a.at - b.at).slice(0, 40);
					for (const r of railOk) {
						for (const [st, list] of Object.entries(nycDepartures([r.feed], this.net, now, undefined, undefined, railIds(r.key))))
							deps[st] = [...(deps[st] ?? []), ...list].sort((a, b) => a.at - b.at).slice(0, 40);
					}
					// A feed that failed keeps its lines' departures out until it answers again; the rest are fresh.
					this.departures = failedRoutes ? { ...this.departures, ...deps } : deps;
					if (silent.size) for (const [st, list] of Object.entries(this.departures)) if (list.some((d) => silent.has(d.routeId))) this.departures[st] = list.filter((d) => !silent.has(d.routeId));
					this.departuresAt = now;
					this.at = now;
					changed = true;
				}
				const bad = [...feeds, ...rails].find((f) => f.status === 'rejected') as PromiseRejectedResult | undefined;
				this.lastError = bad ? String(bad.reason?.message ?? bad.reason).slice(0, 200) : '';
			}
			if (now - this.alertsAt >= ALERT_EVERY - 1000) {
				try {
					const alerts = nycAlerts(decodeFeed(await bytes(NYC_ALERTS_URL)), this.net, now);
					await this.refreshOutages(now);
					// The buses' and the railroads' own.
					const net = this.net;
					await Promise.all([
						...(this.hasBuses() ? [this.moreAlerts('buses', NYC_BUS_ALERTS_URL, now, (f) => nycBusAlerts(f, net, now))] : []),
						...NYC_RAIL_ALERTS.filter((f) => net.routes.some((r) => r.id.startsWith(`nyc:CR-${f.key}`))).map((f) => this.moreAlerts(f.key, f.url, now, (x) => nycRailAlerts(x, net, now, f.key)))
					]);
					this.alerts = [...alerts, ...[...this.others.values()].flatMap((x) => x.alerts), ...this.outages];
					this.alertsAt = now;
					changed = true;
				} catch (e) {
					console.warn('nyc alerts refresh failed', e);
				}
			}
			// The jobs on offer, worked out from the same trains and alerts every app is shown.
			if (this.graph && this.offers.observe(this.net, this.graph, now, this.alerts, Object.values(this.vehicles))) {
				this.store.put('offers:nyc', this.offers.save());
				changed = true;
			}
			if (changed) {
				const snap: LiveSnapshot = {
					at: this.at,
					alertsAt: this.alertsAt,
					vehicles: Object.values(this.vehicles),
					alerts: this.alerts,
					offers: this.offers.onOffer(),
					...(this.print ? { data: this.print } : {}),
					...(this.silent.length ? { silent: this.silent } : {})
				};
				this.liveJson = JSON.stringify(snap);
				this.store.put('snapshot:nyc', this.liveJson);
			}
		} catch (e) {
			console.error('nyc refresh failed', e);
			this.lastError = String((e as Error)?.message ?? e).slice(0, 200);
		}
	}

	/** Each elevator's stations, fetched with the network's extras; empty until it arrives. */
	private elevators: Record<string, Elevator> = {};
	/** The elevators out, as alerts, and when the MTA's list was last read. */
	private outages: Alert[] = [];
	private outagesAt = 0;
	private outagesTriedAt = 0;
	private async refreshOutages(now: number) {
		if (now - this.outagesTriedAt < OUTAGES_EVERY - 1000 || !Object.keys(this.elevators).length) return;
		this.outagesTriedAt = now;
		try {
			const list = await fetchWithin(15_000, NYC_OUTAGES_URL, {}, (res) => {
				if (!res.ok) throw new Error(`${res.status} from the elevator list`);
				return res.json() as Promise<NycOutage[]>;
			});
			this.outages = nycElevators(list, this.elevators, this.net!, now);
			this.outagesAt = now;
		} catch (e) {
			console.warn('nyc elevators refresh failed', e);
			if (now - this.outagesAt > OUTAGES_KEEP) this.outages = [];
		}
	}

	/** Metro-North's train number -> route id, fetched with the network (empty until it arrives). */
	private mnrTrains: Record<string, string> = {};
	/** The subway's usual crowding by hour, fetched with the network: the MTA's feeds report none. */
	private crowding: Crowding | null = null;

	/**
	 * Give each subway train the crowding its line usually has at this hour, marked as an estimate, so packed
	 * trains, the "skip packed trains" rule and packed-train jobs work in New York as they do on Boston's
	 * reporting lines. Railroads, ferries and buses are left alone.
	 */
	private estimateCrowding(vehicles: Record<string, Vehicle>, now: number) {
		if (!this.crowding) return;
		const { hour, weekday } = bostonClock(now, cityPack('nyc').timezone);
		const factor = weekday === 0 || weekday === 6 ? this.crowding.weekendFactor : 1;
		for (const v of Object.values(vehicles)) {
			if (/^nyc:(CR-|NF-|SF-|B-)/.test(v.routeId) || v.carriages.length) continue;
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
				const got = await Promise.allSettled(NYC_FERRY_FEEDS.map((u) => bytes(u).then((b) => stillMoving(decodeFeed(b), now, 'ferry'))));
				entities = got.flatMap((g) => (g.status === 'fulfilled' ? g.value.entities : []));
				const bad = got.find((g) => g.status === 'rejected') as PromiseRejectedResult | undefined;
				if (bad) error = String(bad.reason?.message ?? bad.reason).slice(0, 120);
				if (entities.length) source = 'live';
			}
			let boats = entities.length ? nycVehicles([{ entities }], this.net!, this.vehicles, now, ids) : {};
			if (!Object.keys(boats).length && this.timetables[key]) {
				entities = timetableEntities(this.timetables[key]!, now);
				boats = nycVehicles([{ entities }], this.net!, this.vehicles, now, ids);
				// Placed from the timetable: its times are the timetable's, not predictions.
				for (const v of Object.values(boats)) {
					v.source = 'timetable';
					delete v.arrivals;
					delete v.skips;
				}
				source = 'timetable';
			}
			Object.assign(vehicles, boats);
			for (const [st, list] of Object.entries(nycDepartures([{ entities }], this.net!, now, undefined, undefined, ids))) deps[st] = [...(deps[st] ?? []), ...list];
			this.ferries[key] = { source, boats: Object.keys(boats).length, ...(error ? { error } : {}) };
		}
		return { vehicles, deps };
	}
	private hasBuses = () => !!this.net?.routes.some((r) => r.mode === 'bus');
	/** Where each bus stop is on the network, fetched with it. */
	private busStops: BusStops | null = null;
	/** The buses' and railroads' alerts, by feed: when each last answered, and what it said. */
	private others = new Map<string, { at: number; alerts: Alert[]; error?: string }>();
	/** Read one of those. If it can't be had, last time's stand for a while: the subway's are what matter most. */
	private async moreAlerts(key: string, url: string, now: number, read: (feed: ReturnType<typeof decodeFeed>) => Alert[]) {
		const had = this.others.get(key);
		try {
			this.others.set(key, { at: now, alerts: read(decodeFeed(await bytes(url))) });
		} catch (e) {
			const error = String((e as Error)?.message ?? e).slice(0, 120);
			this.others.set(key, { at: had?.at ?? 0, alerts: had && now - had.at < ALERTS_KEEP ? had.alerts : [], error });
		}
	}
	/** What the bus feed gave last time, for /health. */
	buses: { asked: boolean; buses: number; error?: string } = { asked: false, buses: 0 };
	/** The buses on the road now. If the feed fails, none: refresh() keeps the last ones for a couple of minutes. */
	private async liveBuses(now: number): Promise<Record<string, Vehicle>> {
		if (!this.hasBuses() || !this.busStops) {
			this.buses = { asked: false, buses: 0 };
			return {};
		}
		try {
			const feed = stillMoving(decodeFeed(await bytes(this.busKey ? `${NYC_BUS_FEED}?key=${encodeURIComponent(this.busKey)}` : NYC_BUS_FEED)), now, 'bus');
			const got = nycBuses(feed, this.net!, this.busStops, this.vehicles, now);
			this.buses = { asked: true, buses: Object.keys(got).length };
			this.heard.buses = now;
			return got;
		} catch (e) {
			// The address can carry the key: say what went wrong without it.
			this.buses = { asked: true, buses: 0, error: String((e as Error)?.message ?? e).replace(/\?key=\S*/g, '').slice(0, 120) };
			return {};
		}
	}
	private idsFor(key: 'LI' | 'MN') {
		const ids = railIds(key);
		return key === 'MN' ? { ...ids, routeOfTrain: (train: string) => this.mnrTrains[train] } : ids;
	}

	/**
	 * The network and timetable from the site's files, reloaded when data.json names new ones (looked at
	 * every few minutes); the extras that come with them (crowding, ferry timetables, train numbers, bus stops) twice a day.
	 */
	private async ensureNetwork(now: number) {
		if (this.net && now - this.netCheckedAt < DATA_EVERY) return;
		this.netCheckedAt = now;
		try {
			const got = await loadCity('nyc', this.net ? this.print : null, this.net ? { netText: this.store.get('network:nyc') ?? '', schedText: this.schedText } : null);
			if (got) {
				this.store.put('network:nyc', got.netText);
				if (got.schedText) this.store.put('schedule:nyc', got.schedText);
				this.store.put('data:nyc', JSON.stringify(got.print));
				this.schedText = got.schedText;
				this.print = got.print;
				this.setNetwork(got.net);
				// Its bus stops were built with it: read them again too.
				this.busStops = null;
			}
		} catch (e) {
			console.warn('nyc network refresh failed', e);
			if (!this.net) throw e;
		}
		if (now - this.extrasAt < EXTRAS_EVERY && !this.extrasMissing()) return;
		this.extrasAt = now;
		const net = this.net!;
		try {
			this.crowding = (await extra<Crowding>(CROWDING_URL)) ?? this.crowding;
		} catch (e) {
			console.warn('crowding estimates unavailable', e);
		}
		for (const key of ['NF', 'SF'] as const) {
			if (!net.routes.some((r) => r.id.startsWith(`nyc:${key}-`))) continue;
			try {
				this.timetables[key] = (await extra<Timetable>(TIMETABLE_URL(key))) ?? this.timetables[key];
			} catch (e) {
				console.warn(`${key} timetable unavailable`, e);
			}
		}
		if (this.hasBuses()) {
			try {
				this.busStops = (await extra<BusStops>(BUS_STOPS_URL)) ?? this.busStops;
			} catch (e) {
				console.warn('bus stops unavailable', e);
			}
		}
		try {
			const list = await extra<NycEquipment[]>(NYC_EQUIPMENT_URL, {});
			if (list) this.elevators = elevatorStations(list, net);
		} catch (e) {
			console.warn('the elevator list is unavailable', e);
		}
		try {
			this.mnrTrains = (await extra<Record<string, string>>(MNR_TRAINS_URL)) ?? this.mnrTrains;
		} catch (e) {
			console.warn('Metro-North train numbers unavailable', e);
		}
	}
	private extrasAt = 0;
	private extrasMissing() {
		return !this.crowding || !Object.keys(this.mnrTrains).length || !Object.keys(this.elevators).length || (this.hasBuses() && !this.busStops);
	}

	status() {
		return {
			at: this.at,
			alertsAt: this.alertsAt,
			vehicles: Object.keys(this.vehicles).length,
			lines: this.net?.routes.length ?? 0,
			railFeeds: this.railFeeds,
			alertFeeds: Object.fromEntries([...this.others].map(([k, x]) => [k, { alerts: x.alerts.length, at: x.at, ...(x.error ? { error: x.error } : {}) }])),
			mnrTrainNumbers: Object.keys(this.mnrTrains).length,
			ferries: this.ferries,
			buses: this.buses,
			railroads: { lirr: Object.keys(this.vehicles).filter((k) => k.startsWith('nyc:LI')).length, metroNorth: Object.keys(this.vehicles).filter((k) => k.startsWith('nyc:MN')).length },
			alerts: this.alerts.length,
			silent: this.silent,
			silentSince: this.silentSince,
			elevators: { known: Object.keys(this.elevators).length, out: this.outages.length, at: this.outagesAt },
			network: this.net?.fetchedAt ?? 0,
			data: this.print,
			lastError: this.lastError
		};
	}
}
