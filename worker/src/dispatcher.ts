// The Dispatcher: one Durable Object that watches the MBTA for every player.
// Its alarm fetches vehicles (every TICK_SECONDS) and alerts (every minute), records finished trips
// to D1, and runs the shared game engine for every player with cargo moving, sending Web Push when
// something happens. All player reads and writes go through it, so they never race the alarm.
import './shim';
import { DurableObject } from 'cloudflare:workers';
import {
	ALERT_PARAMS,
	attachPredictions,
	ferriesOff,
	ferryService,
	keepPredictions,
	normalizeAlerts,
	normalizeShuttles,
	normalizeTimetable,
	normalizeVehicles,
	predictionParams,
	serviceDayOf,
	silentLines,
	shuttledRoutes,
	stopParents,
	shuttleParams,
	shuttlesOf,
	timetabledRoutes,
	timetableParams,
	timetableVehicles,
	vehicleParams,
	type Alert,
	type LiveSnapshot,
	type ShuttleRun,
	type Timetable,
	type Vehicle
} from '../../src/lib/feed';
import { checkUpload, ENGINE_VERSION, GameError, logHead, logSince, nextMail, notifies, PLAYER_EVENTS, settle, type Ctx, type GameEvent, type GameState, type LogEntry } from '../../src/lib/game/engine';
import { buildGraph, type Graph } from '../../src/lib/game/routing';
import { OfferBook } from '../../src/lib/game/offers';
import { CITIES, cityPack } from '../../src/lib/game/meta';

const cityKnown = (id: string) => Object.hasOwn(CITIES, id);
import { NewYork, VEHICLE_EVERY as NYC_VEHICLE_EVERY } from './nyc';
import { buildBodies, type LiveBodies, type LivePart } from './livebody';
import type { Book } from '../../src/lib/book';
import { mergeStamps, stampableStations } from './stamps';
import { datesOnly } from '../../src/lib/book';
import type { Network } from '../../src/lib/network.svelte';
import { AccountError, Accounts, type Pending } from './accounts';
import { blobBytes, gunzipJson, gzipJson, hashText, randomHex, sha256Hex } from './codec';
import type { Env } from './env';
import { mbtaGet, setMbtaBase } from './network';
import { emptyStats, foldDay, STATS_VERSION, type DelayStats, type RecordedTrip } from '../../src/lib/game/delays';
import { DATA_EVERY, loadCity } from './citydata';
import type { DataPrint } from '../../src/lib/feed';
import { pushEndpointOk, sendPush, type PushTarget } from './push';
import { advanceTrips, bostonMinutes, tripsCutoff, type FinishedTrip, type OpenTrip } from './trips';
import { nextRev, saveDue, seenDue, weightKey } from './saving';
import { backUpSaves, companyRows, dateSaves, deleteCompany, readBackups, signOutOthers, sweepKept, wasDeleted } from './keep';

const NIGHT_START = 150; // 2:30 am, minutes after midnight, Boston: slow polling starts (Friday and Saturday trains run to about 2)
const NIGHT_END = 285; // 4:45 am
const CHECKPOINT_MS = 5 * 60_000;
/**
 * Between ticks the alarm also comes this often and does nothing. Cloudflare drops an object from memory after ten
 * idle seconds, and with it who has the app open (their news would come as notifications too), the companies loaded
 * and progress waiting for its checkpoint. A waiting timer would keep it too, but is billed for every second.
 */
const AWAKE_MS = 7_500;
const SNAPSHOT_PERSIST_MS = 60_000;
/** Settle a city's companies only on trains seen this recently (see feedFresh). */
const FEED_STALE_MS = 2 * 60_000;
const PLAYER_EVENT_TYPES: ReadonlySet<string> = PLAYER_EVENTS;
/** A company one of whose devices asked within this long is looking at the app: its log shows the news, no notification. */
const OPEN_MS = 30_000;
/** Actions taken in one request; a device with more sends the rest next time. */
const MAX_EVENTS = 100;
/** The most statements in one D1 batch (a batch is one transaction): a tick's writes go in one, or a few at scale. */
const MAX_BATCH = 100;
/** Devices of one company that get notifications, at most: past it, the oldest go. */
const MAX_PUSH_DEVICES = 10;
/** One test notification a company in this long. */
const PUSH_TEST_MS = 10_000;
/** Trip rows kept for the next tick when a batch fails, at most. */
const MAX_QUEUED = 5000;
/** A company with no cargo moving and no device by for this long leaves memory; the next request reads it from D1. */
const IDLE_MS = 10 * 60_000;
/** The most companies kept in memory: past it, the least recently seen without cargo leave first. Cargo never leaves mid-trip. */
const MAX_PLAYERS = 1000;
/** Companies out of memory woken for their mail in one tick, at most: the rest wait for the next. */
const WAKES_PER_TICK = 25;
const MIN_MS = 60_000;

interface PlayerDoc {
	rev: number;
	state: GameState;
	stamps: string[];
	/** The ticket book (full stamps), shared by the company's devices. */
	book: Book;
	/** Hash of the state with lastTick blanked, when rev last moved: a change to anything but the clock moves it again. */
	key: string;
	/** The revision D1 holds. One past it is news only memory has, written at the next checkpoint (saving.ts). */
	savedRev: number;
	/** weightKey (saving.ts) of the state D1 holds. */
	savedWeight: string;
	/** The state's lastTick as D1 holds it. */
	savedTick: number;
	/** The last request from one of the company's devices: a pull, an action or an upload. */
	touchedAt: number;
	/** players.last_seen as D1 holds it. */
	seenAt: number;
	/**
	 * From this time on, every change to the company went through the server: before it, the company was
	 * played on a device and uploaded. Leaderboards count only what came after.
	 */
	checkedSince?: number;
	/** Per device, the number of the last action applied: an action sent again (a lost answer) is skipped. */
	seqs?: Record<string, number>;
	savedAt: number;
}

export class HttpError extends Error {
	constructor(
		public status: number,
		message: string,
		public body?: unknown
	) {
		super(message);
	}
}

/** A hash of the state with the clock left out: what changed, without keeping a second copy of the save as text. */
const stableKey = (s: GameState) => hashText(JSON.stringify({ ...s, lastTick: 0 }));
const hasCargo = (s: GameState) => s.shipments.some((x) => x.status === 'active');
const isDevice = (x: unknown): x is string => typeof x === 'string' && /^[\w-]{8,64}$/.test(x);
/** Something for the tick to do: cargo on its way, or a mail run due (mail runs itself, with nobody by and nothing else moving). */
const hasWork = (s: GameState, now: number) => hasCargo(s) || (nextMail(s) ?? Infinity) <= now;
/** saves.active: cargo moving, else mail routes that will wake it, else nothing. */
const activeOf = (s: GameState) => (hasCargo(s) ? 1 : nextMail(s) !== null ? 2 : 0);
/** News of a mail run the player isn't sent: it runs itself, several times a day and through the night. Trouble (held) is. */
const MAIL_QUIET: ReadonlySet<string> = new Set(['delivered', 'delivered-late', 'running-late', 'last-call', 'night']);

/** New companies an hour from one place, and in all. */
const SIGNUPS_PER_PLACE = 10;
const SIGNUPS_PER_HOUR = 300;
/** How many companies a tick settles before it answers whatever requests came meanwhile. */
const SETTLE_RUN = 5;
/** A company tried for under a day is cleared after this long untouched; any without a passkey after IDLE_KEEP_MS. */
/** A daily job that failed is tried again after this, then twice as long each time, up to the most. */
const RETRY_MS = 10 * 60_000;
const RETRY_MOST_MS = 6 * 3600_000;
const TRIED_KEEP_MS = 14 * 86_400_000;
const IDLE_KEEP_MS = 180 * 86_400_000;

/** Where a notification opens the app: the shipment it's about on On the way, or the wire (src/lib/hq/nav.ts jobHref, TELEGRAPH). */
export const newsUrl = (e: Pick<LogEntry, 'shipment'>) => (e.shipment ? `#/on-the-way?job=${encodeURIComponent(e.shipment)}` : '#/?room=telegraph');

export class Dispatcher extends DurableObject<Env> {
	private net: Network | null = null;
	private graph: Graph | null = null;
	private vehicles: Record<string, Vehicle> = {};
	/** What was on offer, so jobs the app sends can be checked. */
	private offers = new OfferBook();
	/** The versions of the site's network and timetable files loaded now, told to the apps in /live. */
	private print: DataPrint | null = null;
	private dataCheckedAt = 0;
	private dataError = '';
	/** How the trains really ran, measured from the recorded trips, per city (see src/lib/game/delays.ts). */
	private stats: Record<'boston' | 'nyc', DelayStats> = { boston: emptyStats(), nyc: emptyStats() };
	/** Service days already folded into the stats. */
	private statsDays: string[] = [];
	private statsLookedAt = 0;
	private statsError = '';
	/** Today's ferry sailings, fetched once a service day; boats without live positions run from it. */
	private timetable: Timetable | null = null;
	private timetableTriedAt = 0;
	/** Each line's replacement-bus routes (looked up once a service day), and the buses' runs per stopped rail route. */
	private shuttleRoutes = new Map<string, string[]>();
	private shuttleRuns = new Map<string, { at: number; runs: ShuttleRun[] }>();
	private shuttleDay = '';
	private alerts: Alert[] = [];
	private at = 0;
	private alertsAt = 0;
	/** When the MBTA's predictions last came in (they ride on the vehicles). */
	private predictionsAt = 0;
	/** Platforms the network doesn't map, learned from the MBTA (child stop id -> station), and those already asked about. */
	private platforms: Record<string, string> = {};
	private stopsLooked = new Set<string>();
	private stopsRetryAt = 0;
	private liveJson = '';
	/** Each city's /live answers, packed once per snapshot. */
	private bodies = new Map<string, LiveBodies>();
	/** Lines whose reports have stopped (silentLines). */
	private frozen: string[] = [];
	/** Those of them with no live data (boats have their timetable), and since when there have been any. */
	private silent: string[] = [];
	private silentSince = 0;
	private trips = new Map<string, OpenTrip>();
	/** New York's trips in progress, kept apart so each city's checkpoint stays small. */
	private nycTrips = new Map<string, OpenTrip>();
	private nycTripsSavedAt = 0;
	private tripsSavedAt = 0;
	/** The day's upkeep (sweep): the service day each job was last done for, and those tried since without success. */
	private upkeep: { done: Record<string, string>; failing: Record<string, { tries: number; since: number; next: number; error: string }> } = { done: {}, failing: {} };
	private signups = { reset: 0, all: 0, by: new Map<string, number>() };
	private swept: { day: string; trips?: number; companies?: number; backups?: number } | null = null;
	private snapshotSavedAt = 0;
	private players = new Map<string, PlayerDoc>();
	private maxPlayers = MAX_PLAYERS;
	/** Companies dropped from memory since this object started (idle, or past the cap), for /health. */
	private evicted = 0;
	/** Damaged saves replaced by their latest daily copy since this object started, for /health. */
	private restored = 0;
	/** When each company last asked for a test notification. */
	private pushTests = new Map<string, number>();
	/** Companies being read from D1 now, so two requests at once share one read and one copy. */
	private loading = new Map<string, Promise<PlayerDoc | null>>();
	/** Recorded trips waiting for the tick's batch. */
	private tripRows: D1PreparedStatement[] = [];
	/** What the companies' settling said this tick, sent once the tick's writes are done. */
	private news: [string, LogEntry[]][] = [];
	/** D1 writes since this object started, for /health. */
	private writes = { batches: 0, statements: 0, saves: 0, seen: 0, failed: 0, failedAt: 0, lastError: '' };
	private activeLoaded = false;
	/** Companies out of memory with mail routes, and when each next has a run due (0: not known yet, after a restart). */
	private wakes = new Map<string, number>();
	private secrets = new Map<string, Set<string>>(); // player id -> secret hashes known good
	private accounts!: Accounts;
	/** New York's network, trains and alerts; Boston's are the fields above. */
	private nyc!: NewYork;

	constructor(ctx: DurableObjectState, env: Env) {
		super(ctx, env);
		setMbtaBase(env.MBTA_BASE);
		ctx.blockConcurrencyWhile(async () => {
			this.sql('CREATE TABLE IF NOT EXISTS kv (k TEXT PRIMARY KEY, v TEXT NOT NULL)');
			this.sql('CREATE TABLE IF NOT EXISTS pending (k TEXT PRIMARY KEY, v TEXT NOT NULL, exp INTEGER NOT NULL)');
			const pending: Pending = {
				put: (k, v, ttl) => {
					this.sql('DELETE FROM pending WHERE exp < ?', Date.now());
					this.sql('INSERT OR REPLACE INTO pending (k, v, exp) VALUES (?, ?, ?)', k, v, Date.now() + ttl);
				},
				take: (k) => {
					const row = this.sql('SELECT v, exp FROM pending WHERE k = ?', k).toArray()[0] as { v: string; exp: number } | undefined;
					if (!row) return null;
					this.sql('DELETE FROM pending WHERE k = ?', k);
					return row.exp >= Date.now() ? row.v : null;
				},
				drop: (id) => void this.sql('DELETE FROM pending WHERE v = ? OR k = ?', id, `reg:${id}`)
			};
			this.accounts = new Accounts(env.DB, pending, env.ALLOWED_ORIGINS.split(',').map((x) => x.trim()));
			const get = (k: string) => this.ctx.storage.sql.exec<{ v: string }>('SELECT v FROM kv WHERE k = ?', k).toArray()[0]?.v;
			const net = get('network');
			const sched = get('schedule:boston');
			if (net) this.setNetwork({ ...JSON.parse(net), ...(sched ? { schedule: JSON.parse(sched) } : {}) });
			const print = get('data:boston');
			if (print) this.print = JSON.parse(print) as DataPrint;
			this.offers.load(get('offers:boston'), Date.now());
			// Tables folded an older way start again: the trips are still in the records to fold anew.
			const tables = (['boston', 'nyc'] as const).map((c) => [c, get(`stats:${c}`)] as const);
			const current = tables.every(([, st]) => !st || (JSON.parse(st) as DelayStats).v === STATS_VERSION);
			if (current) {
				for (const [c, st] of tables) if (st) this.stats[c] = JSON.parse(st) as DelayStats;
				this.statsDays = JSON.parse(get('stats:days') ?? '[]') as string[];
			}
			const snap = get('snapshot');
			if (snap) {
				const s = JSON.parse(snap) as LiveSnapshot;
				this.at = s.at;
				this.alertsAt = s.alertsAt;
				this.alerts = s.alerts;
				this.vehicles = Object.fromEntries(s.vehicles.map((v) => [v.id, v]));
				this.frozen = this.silent = s.silent ?? [];
				this.liveJson = snap;
			}
			this.nyc = new NewYork({ get, put: (k, v) => this.put(k, v) }, env.MTA_BUS_KEY);
			const parents = get('stopParents:boston');
			if (parents) this.platforms = JSON.parse(parents) as Record<string, string>;
			const tt = get('timetable');
			if (tt) this.timetable = JSON.parse(tt) as Timetable;
			const trips = get('trips');
			if (trips) this.trips = new Map((JSON.parse(trips) as OpenTrip[]).map((t) => [t.tripId, t]));
			const nycTrips = get('trips:nyc');
			if (nycTrips) this.nycTrips = new Map((JSON.parse(nycTrips) as OpenTrip[]).map((t) => [t.tripId, t]));
			const upkeep = get('upkeep');
			// One mark for all of it, from before each job had its own.
			const swept = get('swept');
			if (upkeep) this.upkeep = JSON.parse(upkeep);
			else if (swept) this.upkeep.done = { trips: swept, companies: swept, backups: swept };
		});
	}

	private kv(k: string): string | undefined {
		return this.ctx.storage.sql.exec<{ v: string }>('SELECT v FROM kv WHERE k = ?', k).toArray()[0]?.v;
	}
	private sql(query: string, ...args: unknown[]) {
		return this.ctx.storage.sql.exec(query, ...args);
	}
	private put(k: string, v: string) {
		this.sql('INSERT INTO kv (k, v) VALUES (?, ?) ON CONFLICT(k) DO UPDATE SET v = excluded.v', k, v);
	}
	private setNetwork(net: Network) {
		this.net = net;
		this.graph = buildGraph(net);
	}
	private lastRun = 0;
	/** When the next tick is due: an alarm before it only keeps this object in memory. 0 at the start, so the first alarm ticks. */
	private nextTick = 0;
	/** When this object was loaded into memory, for /health. */
	private since = Date.now();
	private lastError = '';

	private tickMs() {
		return Math.max(10, Number(this.env.TICK_SECONDS || 15)) * 1000;
	}

	// ---------- schedule ----------

	/**
	 * Keep the loop running. Besides a missing alarm, this replaces one set further ahead than the
	 * schedule allows (left by an older deploy's timing) and restarts a loop that has gone quiet.
	 */
	async ensureAlarm(): Promise<void> {
		const now = Date.now();
		const alarm = await this.ctx.storage.getAlarm();
		const tooFar = alarm !== null && alarm > this.nextAlarm(now) + 30_000;
		const quiet = this.at > 0 && now - this.at > 10 * 60_000 && (alarm === null || alarm < now - 60_000);
		if (alarm === null || tooFar || quiet) await this.ctx.storage.setAlarm(now + 1000);
	}

	/** The next alarm: the tick, or a moment awake on the way to it (never one just before the tick). */
	private nextWake(now: number): number {
		return this.nextTick - now <= AWAKE_MS + 1000 ? this.nextTick : now + AWAKE_MS;
	}

	/** When the tick after one at `now` is due. */
	private nextAlarm(now: number): number {
		const m = bostonMinutes(now);
		// Overnight the few trains still finishing their runs change slowly: look every two minutes.
		if (m >= NIGHT_START && m < NIGHT_END) return now + 120_000;
		return now + this.tickMs();
	}

	/**
	 * One tick. Each stage runs on its own: Boston failing to refresh (the MBTA down, a 429) mustn't stop New York,
	 * settlement, the sweep or the stats, and none of those may stop the next alarm. lastError names the stages
	 * that failed this tick ("boston: MBTA 429 for /vehicles"), empty when all went well.
	 */
	async alarm(): Promise<void> {
		const now = Date.now();
		if (now < this.nextTick) return this.ctx.storage.setAlarm(this.nextWake(now));
		this.lastRun = now;
		const failed: string[] = [];
		const stage = async (name: string, run: () => Promise<unknown>) => {
			try {
				await run();
			} catch (e) {
				console.error(`dispatcher tick: ${name} failed`, e);
				failed.push(`${name}: ${String((e as Error)?.message ?? e).slice(0, 80)}`);
			}
		};
		try {
			await stage('boston', () => this.refresh(now));
			await stage('nyc', () => this.nyc.refresh(now));
			await stage('nyc trips', () => this.recordNycTrips(now));
			await stage('settle', () => this.settlePlayers(now));
			await stage('write', () => this.flushWrites(now));
			await stage('push', () => this.sendNews());
			await stage('sweep', () => this.sweep(now));
			await stage('stats', () => this.foldStats(now));
		} finally {
			this.lastError = failed.join('; ').slice(0, 200);
			this.nextTick = this.nextAlarm(now);
			await this.ctx.storage.setAlarm(this.nextWake(now));
		}
	}

	/**
	 * Whether a city's trains are recent enough to settle companies on. A tick whose refresh failed leaves the last
	 * snapshot in place; settling on it for a minute or two is harmless (trains report every few seconds to half a
	 * minute anyway, and settlement catches up from lastTick). Beyond FEED_STALE_MS, cargo would be judged against
	 * trains that may have long since moved or vanished, so that city waits: its companies' clocks stay where they
	 * were and the next good tick settles the whole gap. Overnight the alarm comes every two minutes, so a single
	 * failed night tick skips too, which is the safe side. Only that city waits; the others settle as usual.
	 */
	private feedFresh(city: string, now: number): boolean {
		const at = city === 'nyc' ? this.nyc.at : this.at;
		return at > 0 && now - at <= FEED_STALE_MS;
	}

	// ---------- MBTA ----------

	/**
	 * Boston's network and timetable: the site's files (built in CI), the same ones every app loads. Looked at
	 * every few minutes and reloaded only when data.json names new ones; if the site can't be read, the copy
	 * kept in storage carries on.
	 */
	private async ensureData(now: number) {
		if (this.net && now - this.dataCheckedAt < DATA_EVERY) return;
		this.dataCheckedAt = now;
		try {
			const kept = this.net && this.print ? { netText: this.kv('network') ?? '', schedText: this.kv('schedule:boston') ?? '' } : null;
			const got = await loadCity('boston', kept ? this.print : null, kept);
			this.dataError = '';
			if (!got) return;
			this.put('network', got.netText);
			if (got.schedText) this.put('schedule:boston', got.schedText);
			this.put('data:boston', JSON.stringify(got.print));
			this.print = got.print;
			this.setNetwork(got.net);
		} catch (e) {
			this.dataError = String((e as Error)?.message ?? e).slice(0, 200);
			console.warn('boston network refresh failed', e);
		}
	}

	private async refresh(now: number) {
		const key = this.env.MBTA_API_KEY ?? '';
		await this.ensureData(now);
		if (!this.net) throw new Error(`no Boston network yet: ${this.dataError}`);
		const net = this.net;
		// The predictions alongside the trains, for everyone at once: a failure there keeps the trains (and each train's
		// last predictions, on the same trip) rather than failing the tick.
		const pparams = predictionParams(net);
		const [vdoc, pdoc] = await Promise.all([
			mbtaGet('/vehicles', vehicleParams(net), key),
			pparams
				? mbtaGet('/predictions', pparams, key).catch((e) => {
						console.warn('predictions refresh failed', e);
						return null;
					})
				: null
		]);
		// Only reported vehicles carry over: boats placed from the timetable are worked out afresh each time.
		const reported = Object.fromEntries(Object.entries(this.vehicles).filter(([, v]) => !v.source));
		this.vehicles = normalizeVehicles(vdoc, net, reported);
		// In the small hours trains stand about with nothing to report as a matter of course.
		const minute = bostonMinutes(now);
		this.frozen = minute >= 60 && minute < 5 * 60 ? [] : silentLines(Object.values(this.vehicles), net.routes, now, this.frozen);
		if (this.frozen.length) this.vehicles = Object.fromEntries(Object.entries(this.vehicles).filter(([, v]) => !this.frozen.includes(v.routeId)));
		// Boats go by their timetable instead.
		this.silent = this.frozen.filter((id) => net.routes.find((r) => r.id === id)?.mode !== 'ferry');
		this.silentSince = this.silent.length ? this.silentSince || now : 0;
		if (pdoc) {
			const unknown = attachPredictions(this.vehicles, pdoc, net, now, this.platforms).filter((id) => !this.stopsLooked.has(id) && now >= this.stopsRetryAt);
			// Platforms the network has no station for (terminal and railroad tracks): asked about once, then known.
			if (unknown.length && (await this.lookUpStops(unknown.slice(0, 50), net, key))) attachPredictions(this.vehicles, pdoc, net, now, this.platforms);
			this.predictionsAt = now;
		} else keepPredictions(this.vehicles, reported, now);
		this.at = now;
		if (now - this.alertsAt >= 55_000) {
			try {
				this.alerts = normalizeAlerts(await mbtaGet('/alerts', ALERT_PARAMS, key), net);
				this.alertsAt = now;
			} catch (e) {
				console.warn('alerts refresh failed', e);
			}
		}
		await this.ensureTimetable(net, now, key);
		await this.ensureShuttles(net, now, key);
		const live = Object.values(this.vehicles);
		const boats = timetableVehicles(this.timetable, net, now, live, this.alerts);
		for (const b of boats) this.vehicles[b.id] = b;
		// The jobs on offer, worked out from the same trains and alerts every app is shown, and kept across restarts.
		if (this.graph && this.offers.observe(net, this.graph, now, this.alerts, Object.values(this.vehicles))) this.put('offers:boston', this.offers.save());
		const snap: LiveSnapshot = {
			at: this.at,
			alertsAt: this.alertsAt,
			vehicles: Object.values(this.vehicles),
			alerts: this.alerts,
			ferries: ferryService(this.timetable),
			offers: this.offers.onOffer(),
			...(this.print ? { data: this.print } : {}),
			...(this.silent.length ? { silent: this.silent } : {})
		};
		this.liveJson = JSON.stringify(snap);
		if (now - this.snapshotSavedAt > SNAPSHOT_PERSIST_MS) {
			this.put('snapshot', this.liveJson);
			this.snapshotSavedAt = now;
		}

		// Recorded trips need real positions: boats placed from the timetable are left out.
		const finished = advanceTrips(this.trips, live, now);
		if (finished.length) await this.writeTrips(finished);
		if (now - this.tripsSavedAt > CHECKPOINT_MS) {
			this.put('trips', JSON.stringify([...this.trips.values()]));
			this.tripsSavedAt = now;
		}
	}

	/** New York's finished trips go into the same table as Boston's (their ids carry "nyc:"), swept on the same schedule. */
	private async recordNycTrips(now: number) {
		if (!this.nyc.net) return;
		const finished = advanceTrips(this.nycTrips, Object.values(this.nyc.vehicles), now);
		if (finished.length) await this.writeTrips(finished);
		if (now - this.nycTripsSavedAt > CHECKPOINT_MS) {
			this.put('trips:nyc', JSON.stringify([...this.nycTrips.values()]));
			this.nycTripsSavedAt = now;
		}
	}

	/** Learn the stations of platforms the predictions name but the network doesn't map; true if any were found. */
	private async lookUpStops(ids: string[], net: Network, key: string): Promise<boolean> {
		for (const id of ids) this.stopsLooked.add(id);
		try {
			const found = stopParents(await mbtaGet('/stops', { 'filter[id]': ids.join(','), 'fields[stop]': 'location_type' }, key), net);
			if (!Object.keys(found).length) return false;
			Object.assign(this.platforms, found);
			this.put('stopParents:boston', JSON.stringify(this.platforms));
			return true;
		} catch (e) {
			// Asked again in a while, not every tick.
			for (const id of ids) this.stopsLooked.delete(id);
			this.stopsRetryAt = Date.now() + 10 * 60_000;
			console.warn('stop lookup failed', e);
			return false;
		}
	}

	private async ensureTimetable(net: Network, now: number, key: string) {
		const routes = timetabledRoutes(net);
		const day = serviceDayOf(now);
		if (!routes.length || (this.timetable?.day === day && this.timetable.routes.join() === routes.join())) return;
		if (now - this.timetableTriedAt < 10 * 60_000) return;
		this.timetableTriedAt = now;
		try {
			this.timetable = normalizeTimetable(await mbtaGet('/schedules', timetableParams(routes, day), key), net, day, routes, now);
			this.put('timetable', JSON.stringify(this.timetable));
		} catch (e) {
			console.warn('ferry timetable refresh failed', e);
		}
	}

	/**
	 * Where an alert stops a rail line, the MBTA usually runs replacement buses and schedules them as their own
	 * routes ("Shuttle-..."), tied to the line. Look those up and fetch their next hour and a half, every quarter
	 * hour while the alert lasts, and hang the runs on the alert: the app and the engine then know which stations
	 * the buses really serve and how long they take. The MBTA doesn't report these buses' positions, so the
	 * timetable is what there is.
	 */
	private async ensureShuttles(net: Network, now: number, key: string) {
		const stopped = shuttledRoutes(this.alerts, net);
		const day = serviceDayOf(now);
		if (this.shuttleDay !== day) {
			this.shuttleDay = day;
			this.shuttleRoutes.clear();
		}
		for (const r of [...this.shuttleRuns.keys()]) if (!stopped.includes(r)) this.shuttleRuns.delete(r);
		for (const r of stopped.slice(0, 8)) {
			const had = this.shuttleRuns.get(r);
			if (had && now - had.at < 15 * 60_000) continue;
			// Tried now, whatever happens: a failing lookup waits its quarter hour like a good one.
			this.shuttleRuns.set(r, { at: now, runs: had?.runs ?? [] });
			try {
				let buses = this.shuttleRoutes.get(r);
				if (!buses) {
					const route = (await mbtaGet(`/routes/${encodeURIComponent(r)}`, { include: 'line', 'fields[route]': 'type' }, key)) as unknown as {
						data: { relationships?: { line?: { data?: { id: string } | null } } };
					};
					const line = route.data?.relationships?.line?.data?.id;
					buses = [];
					if (line) {
						const doc = await mbtaGet(`/lines/${encodeURIComponent(line)}`, { include: 'routes', 'fields[route]': 'description' }, key);
						buses = (doc.included ?? []).filter((x) => x.type === 'route' && /replacement/i.test(x.attributes?.description ?? '')).map((x) => x.id);
					}
					this.shuttleRoutes.set(r, buses);
				}
				const runs = buses.length ? normalizeShuttles(await mbtaGet('/schedules', shuttleParams(buses, now), key), net) : [];
				this.shuttleRuns.set(r, { at: now, runs });
			} catch (e) {
				console.warn('shuttle timetable refresh failed', r, e);
			}
		}
		// Each stopping alert carries the runs that serve its stations.
		for (const a of this.alerts) {
			delete a.shuttle;
			if (a.lifecycle === 'UPCOMING' || (a.effect !== 'SUSPENSION' && a.effect !== 'SHUTTLE')) continue;
			const runs = a.routes.flatMap((r) => this.shuttleRuns.get(r)?.runs ?? []).filter((x) => !a.stops.length || x.stops.some((st) => a.stops.includes(st)));
			const one = shuttlesOf([{ lifecycle: 'NEW', shuttle: runs }]);
			if (one.length) a.shuttle = one;
		}
	}

	/** The day's upkeep, once a service day: each job by itself, so one that fails is tried again until it is done. */
	private async sweep(now: number) {
		const day = serviceDayOf(now);
		// Nothing reads old trips yet, and at several thousand a day they are the one table that grows without end.
		await this.daily('trips', day, now, async () => {
			const r = await this.env.DB.prepare('DELETE FROM trips WHERE service_day < ?').bind(tripsCutoff(now)).run();
			return r.meta?.changes ?? 0;
		});
		await this.daily('companies', day, now, () => this.sweepCompanies(now));
		await this.daily('backups', day, now, async () => {
			// Before the first copies are made, so none of them holds a time of day either.
			if (!this.kv('dated')) {
				await dateSaves(this.env.DB);
				this.put('dated', '1');
			}
			// Only what has changed since its last copy, so a second go picks up where a failed one stopped.
			const n = await backUpSaves(this.env.DB, day);
			await sweepKept(this.env.DB, now);
			return n;
		});
	}

	/**
	 * One of the day's jobs, if it isn't done yet. A failed one waits ten minutes, then twenty, and so on up to six hours.
	 * The try is noted before it starts: a job that brings the whole object down waits its turn too, not run at every restart.
	 */
	private async daily(name: 'trips' | 'companies' | 'backups', day: string, now: number, run: () => Promise<number>) {
		const { done, failing } = this.upkeep;
		const before = failing[name];
		if (done[name] === day || (before && now < before.next)) return;
		const tries = (before?.tries ?? 0) + 1;
		failing[name] = { tries, since: before?.since ?? now, next: now + Math.min(RETRY_MOST_MS, RETRY_MS * 2 ** (tries - 1)), error: 'did not finish' };
		this.put('upkeep', JSON.stringify(this.upkeep));
		try {
			const n = await run();
			done[name] = day;
			delete failing[name];
			this.swept = { ...(this.swept?.day === day ? this.swept : { day }), [name]: n };
		} catch (e) {
			failing[name].error = String((e as Error)?.message ?? e).slice(0, 120);
			console.warn(`daily ${name} failed, try ${tries}`, e);
		}
		this.put('upkeep', JSON.stringify(this.upkeep));
	}

	/**
	 * Companies nobody will come back for: tried for less than a day and left for a fortnight, or left for half
	 * a year with no passkey to sign in elsewhere. One with a passkey is kept. A device that does come back
	 * finds itself forgotten and puts its own copy up again as a new company (sync.svelte.ts), so nothing a
	 * player has is lost.
	 */
	private async sweepCompanies(now: number): Promise<number> {
		const rows = await this.env.DB.prepare(
			`SELECT id FROM players p WHERE NOT EXISTS (SELECT 1 FROM passkeys k WHERE k.player_id = p.id)
			   AND ((p.last_seen < ? AND p.last_seen - p.created_at < ?) OR p.last_seen < ?) LIMIT 500`
		)
			.bind(now - TRIED_KEEP_MS, 86_400_000, now - IDLE_KEEP_MS)
			.all<{ id: string }>();
		const ids = (rows.results ?? []).map((r) => r.id).filter((id) => !this.players.has(id));
		for (let i = 0; i < ids.length; i += 50) {
			const chunk = ids.slice(i, i + 50);
			const marks = chunk.map(() => '?').join(',');
			await this.env.DB.batch(
				companyRows.map((t) => this.env.DB.prepare(`DELETE FROM ${t} WHERE player_id IN (${marks})`).bind(...chunk)).concat(this.env.DB.prepare(`DELETE FROM players WHERE id IN (${marks})`).bind(...chunk))
			);
			for (const id of chunk) this.secrets.delete(id);
		}
		return ids.length;
	}

	/**
	 * Fold one finished service day of recorded trips into each city's measured delays, oldest first, one day
	 * per alarm (a day is tens of thousands of trips). Looks for a day to fold every ten minutes.
	 */
	private async foldStats(now: number) {
		if (now - this.statsLookedAt < 10 * 60_000) return;
		this.statsLookedAt = now;
		try {
			const today = serviceDayOf(now);
			const { results } = await this.env.DB.prepare('SELECT DISTINCT service_day AS d FROM trips WHERE service_day < ? ORDER BY service_day').bind(today).all<{ d: string }>();
			const day = (results ?? []).map((r) => r.d).find((d) => !this.statsDays.includes(d) && d > (this.statsDays.at(-1) ?? ''));
			if (!day || !this.net || !this.nyc.net) return;
			const trips: RecordedTrip[] = [];
			let after = '';
			for (let page = 0; page < 40; page++) {
				const { results: rows } = await this.env.DB.prepare('SELECT trip_id, route_id, direction, stops FROM trips WHERE service_day = ? AND trip_id > ? ORDER BY trip_id LIMIT 2500')
					.bind(day, after)
					.all<{ trip_id: string; route_id: string; direction: number; stops: string }>();
				if (!rows?.length) break;
				for (const r of rows) {
					try {
						trips.push({ route_id: r.route_id, direction: r.direction, stops: JSON.parse(r.stops) });
					} catch {
						/* a damaged row */
					}
				}
				after = rows[rows.length - 1].trip_id;
				if (rows.length < 2500) break;
			}
			this.stats.boston = foldDay(this.stats.boston, day, trips.filter((t) => !t.route_id.startsWith('nyc:')));
			this.stats.nyc = foldDay(this.stats.nyc, day, trips.filter((t) => t.route_id.startsWith('nyc:')));
			this.put('stats:boston', JSON.stringify(this.stats.boston));
			this.put('stats:nyc', JSON.stringify(this.stats.nyc));
			this.statsDays = [...this.statsDays, day].slice(-90);
			this.put('stats:days', JSON.stringify(this.statsDays));
			this.statsError = '';
			// Another day may be waiting: look again at the next alarm.
			this.statsLookedAt = 0;
		} catch (e) {
			this.statsError = String((e as Error)?.message ?? e).slice(0, 200);
			console.warn('stats fold failed', e);
		}
	}

	/** A city's measured delays, for the apps (GET /stats). */
	statsOf(city: string): string {
		return JSON.stringify(this.stats[city === 'nyc' ? 'nyc' : 'boston']);
	}

	/** Finished trips go into the tick's one batch (flushWrites). */
	private async writeTrips(trips: FinishedTrip[]) {
		const stmt = this.env.DB.prepare(
			'INSERT OR REPLACE INTO trips (service_day, trip_id, route_id, direction, vehicle, stops) VALUES (?, ?, ?, ?, ?, ?)'
		);
		for (const t of trips) this.tripRows.push(stmt.bind(t.serviceDay, t.tripId, t.routeId, t.direction, t.vehicle, JSON.stringify(t.stops)));
	}

	/**
	 * One of a city's /live answers (livebody.ts), packed once per snapshot. With `have`, the ETag the asker
	 * holds, the body is left out when it is still current.
	 */
	async liveBody(city: string, part: LivePart, have?: string): Promise<{ etag: string; next: number; body?: string }> {
		const source = await this.live(city);
		let b = this.bodies.get(city);
		if (b?.source !== source) {
			b = buildBodies(source, (at) => this.nextLook(city, at));
			this.bodies.set(city, b);
		}
		const p = b.parts[part];
		return p.etag === have ? { etag: p.etag, next: p.next } : p;
	}

	/** When a city's trains are next looked at, after a snapshot taken at `at`. New York's come every other tick. */
	private nextLook(city: string, at: number): number {
		if (!at) return 0;
		return city === 'nyc' ? Math.max(at + NYC_VEHICLE_EVERY, this.nextAlarm(at)) : this.nextAlarm(at);
	}

	async live(city = 'boston'): Promise<string> {
		await this.ensureAlarm();
		if (city === 'nyc') {
			if (!this.nyc.liveJson) await this.nyc.refresh(Date.now());
			return this.nyc.liveJson || JSON.stringify({ at: 0, alertsAt: 0, vehicles: [], alerts: [] });
		}
		if (!this.liveJson) await this.refresh(Date.now());
		return this.liveJson;
	}

	/** The next departures from a station, for the station page in cities whose own API we don't call. */
	async departures(city: string, stop: string): Promise<string> {
		await this.ensureAlarm();
		if (city !== 'nyc') return JSON.stringify({ at: 0, departures: [] });
		if (!this.nyc.departuresAt) await this.nyc.refresh(Date.now());
		const now = Date.now();
		const list = (this.nyc.departures[stop] ?? []).filter((d) => d.at > now - 60_000);
		return JSON.stringify({ at: this.nyc.departuresAt, departures: list });
	}

	async status() {
		await this.ensureAlarm();
		return {
			build: (this.env.BUILD ?? '').slice(0, 7),
			nextAlarm: this.nextTick || (await this.ctx.storage.getAlarm()),
			push: { configured: this.pushConfigured(), ...this.push },
			since: this.since,
			lastRun: this.lastRun,
			lastError: this.lastError,
			at: this.at,
			alertsAt: this.alertsAt,
			vehicles: Object.keys(this.vehicles).length,
			predictions: { at: this.predictionsAt, vehicles: Object.values(this.vehicles).filter((v) => v.arrivals || v.skips).length },
			alerts: this.alerts.length,
			openTrips: this.trips.size,
			activePlayers: [...this.players.values()].filter((p) => hasCargo(p.state)).length,
			players: { loaded: this.players.size, unsaved: [...this.players.values()].filter((p) => p.rev !== p.savedRev).length, evicted: this.evicted, restored: this.restored, mailWaiting: this.wakes.size },
			writes: this.writes,
			network: this.net ? this.net.fetchedAt : 0,
			data: this.print,
			dataError: this.dataError,
			stats: { days: this.statsDays.slice(-5), error: this.statsError },
			swept: this.swept,
			upkeep: this.upkeep,
			silent: this.silent,
			silentSince: this.silentSince,
			nyc: { ...this.nyc.status(), openTrips: this.nycTrips.size }
		};
	}

	// ---------- RPC entry for player requests (errors become status codes, not thrown across RPC) ----------

	async handle(
		op:
			| 'players'
			| 'getSave'
			| 'putSave'
			| 'events'
			| 'subscribe'
			| 'unsubscribe'
			| 'account'
			| 'deleteAccount'
			| 'signOutOthers'
			| 'passkeyRegisterOptions'
			| 'passkeyRegisterVerify'
			| 'passkeyLoginOptions'
			| 'passkeyLoginVerify'
			| 'linkCode'
			| 'linkRedeem'
			| 'pushTest',
		auth: string | null,
		body?: any,
		origin: string | null = null
	): Promise<{ status: number; json: string }> {
		const out = (status: number, b: unknown) => ({ status, json: JSON.stringify(b) });
		try {
			switch (op) {
				case 'players': {
					// A brake on throwaway companies: so many an hour from one place, and so many an hour in all.
					const now = Date.now();
					if (now > this.signups.reset) this.signups = { reset: now + 3600_000, all: 0, by: new Map() };
					const who = typeof body?.who === 'string' ? body.who : 'unknown';
					const mine = this.signups.by.get(who) ?? 0;
					if (mine >= SIGNUPS_PER_PLACE || this.signups.all >= SIGNUPS_PER_HOUR) return out(429, { error: 'Too many new companies just now; try again later.' });
					this.signups.by.set(who, mine + 1);
					this.signups.all++;
					return out(201, await this.createPlayer());
				}
				case 'pushTest':
					return out(200, await this.pushTest(auth));
				case 'getSave':
					return out(200, await this.getSave(auth, Number.isInteger(body?.since) ? body.since : undefined));
				case 'putSave':
					return out(200, await this.putSave(auth, body));
				case 'events':
					return out(200, await this.events(auth, body));
				case 'subscribe':
					return out(201, await this.subscribe(auth, body));
				case 'unsubscribe':
					return out(200, await this.unsubscribe(auth, body));
				case 'account':
					return out(200, await this.accounts.summary(await this.auth(auth)));
				case 'deleteAccount':
					return out(200, await this.deleteAccount(auth));
				case 'signOutOthers':
					return out(200, await this.signOutOthers(auth, body));
				case 'passkeyRegisterOptions':
					return out(200, await this.accounts.registerOptions(await this.auth(auth), origin));
				case 'passkeyRegisterVerify':
					return out(200, await this.accounts.registerVerify(await this.auth(auth), origin, body?.response));
				case 'passkeyLoginOptions':
					return out(200, await this.accounts.loginOptions(origin));
				case 'passkeyLoginVerify':
					return out(200, await this.accounts.loginVerify(origin, body?.response));
				case 'linkCode':
					return out(200, await this.accounts.linkCode(await this.auth(auth)));
				case 'linkRedeem':
					return out(200, await this.accounts.redeem(body?.code));
			}
		} catch (e) {
			if (e instanceof HttpError) return out(e.status, e.body ?? { error: e.message });
			if (e instanceof AccountError) return out(e.status, { error: e.message });
			console.error(op, e);
			return out(500, { error: 'Dispatcher error' });
		}
	}

	// ---------- players ----------

	async createPlayer(): Promise<{ id: string; secret: string }> {
		const id = randomHex(16);
		const secret = randomHex(24);
		const hash = await sha256Hex(secret);
		const now = Date.now();
		await this.env.DB.prepare('INSERT INTO players (id, secret_hash, created_at, last_seen) VALUES (?, ?, ?, ?)').bind(id, hash, now, now).run();
		this.secrets.set(id, new Set([hash]));
		return { id, secret };
	}

	private async auth(header: string | null): Promise<string> {
		const m = /^Bearer ([0-9a-f]{32})\.([0-9a-f]{48})$/.exec(header ?? '');
		if (!m) throw new HttpError(401, 'Missing or malformed credentials');
		const [, id, secret] = m;
		const hash = await sha256Hex(secret);
		let known = this.secrets.get(id);
		if (known?.has(hash)) return id;
		// First device's secret lives on the player row; devices joined later have a session each.
		const row = await this.env.DB.prepare('SELECT secret_hash FROM players WHERE id = ?').bind(id).first<{ secret_hash: string }>();
		if (!row) {
			// Deleted by its player, on this device or another: not one to put up again (sync.svelte.ts).
			if (await wasDeleted(this.env.DB, id)) throw new HttpError(410, 'Company deleted', { error: 'This company was deleted.', code: 'deleted' });
			throw new HttpError(401, 'Unknown player');
		}
		if (row.secret_hash !== hash && !(await this.accounts.hasSession(id, secret)))
			throw new HttpError(401, 'Signed out', { error: 'This device was signed out of the company.', code: 'signed-out' });
		if (!known) this.secrets.set(id, (known = new Set()));
		known.add(hash);
		return id;
	}

	private locks = new Map<string, Promise<unknown>>();
	/**
	 * One change at a time per company. Reads and writes to D1 let other requests run in between, so without
	 * this a tick and a player's action could each save their own copy and the later write would undo the other.
	 */
	private withPlayer<T>(id: string, fn: () => Promise<T>): Promise<T> {
		const prev = this.locks.get(id) ?? Promise.resolve();
		const run = prev.catch(() => {}).then(fn);
		const tail = run.catch(() => {});
		this.locks.set(id, tail);
		tail.then(() => {
			if (this.locks.get(id) === tail) this.locks.delete(id);
		});
		return run;
	}

	private loadPlayer(id: string): Promise<PlayerDoc | null> {
		const cached = this.players.get(id);
		if (cached) return Promise.resolve(cached);
		let p = this.loading.get(id);
		if (!p) {
			p = this.readPlayer(id).finally(() => this.loading.delete(id));
			this.loading.set(id, p);
		}
		return p;
	}

	private async readPlayer(id: string): Promise<PlayerDoc | null> {
		const row = await this.env.DB.prepare('SELECT s.rev, s.state, p.last_seen FROM saves s LEFT JOIN players p ON p.id = s.player_id WHERE s.player_id = ?')
			.bind(id)
			.first<{ rev: number; state: unknown; last_seen: number | null }>();
		if (!row) return null;
		type Kept = { state: GameState; stamps: string[]; book?: Book; checkedSince?: number; seqs?: Record<string, number> };
		const open = async (blob: unknown) => {
			const kept = await gunzipJson<Kept>(blobBytes(blob));
			if (!kept?.state || !Array.isArray(kept.state.shipments) || !Array.isArray(kept.state.log)) throw new Error('not a save');
			return kept;
		};
		const now = Date.now();
		let rev = row.rev;
		let kept: Kept;
		try {
			kept = await open(row.state);
		} catch (e) {
			// A damaged save: the newest daily copy that reads takes its place, as a newer revision, so devices take it.
			console.error('damaged save', id, e);
			const back = await readBackups(this.env.DB, id, open);
			if (!back) throw e;
			kept = back;
			rev = nextRev(row.rev, now);
			this.restored++;
		}
		const { state, stamps, book, checkedSince, seqs } = kept;
		const doc: PlayerDoc = {
			rev,
			state,
			stamps: stamps ?? [],
			// One kept before the time of day was dropped is dated as it is read.
			book: datesOnly(book),
			key: stableKey(state),
			// Behind `rev` for a copy put back, so the next tick writes it over the damaged one.
			savedRev: row.rev,
			savedWeight: weightKey(state),
			savedTick: state.lastTick,
			savedAt: now,
			touchedAt: 0,
			seenAt: row.last_seen ?? 0,
			checkedSince,
			seqs: seqs ?? {}
		};
		this.wakes.delete(id);
		this.players.set(id, doc);
		return doc;
	}

	/** One company's save, as a statement for a batch: nothing at all for a company deleted meanwhile. Only a newer revision replaces what D1 holds (or the same one, with a later clock). */
	private async saveStatement(id: string, doc: PlayerDoc, now: number): Promise<{ stmt: D1PreparedStatement; marks: Pick<PlayerDoc, 'savedRev' | 'savedWeight' | 'savedTick'> }> {
		// Taken before the await: an action answered meanwhile has its own write.
		const { rev, state } = doc;
		const blob = await gzipJson({ state, stamps: doc.stamps, book: doc.book, checkedSince: doc.checkedSince, seqs: doc.seqs ?? {} });
		const stmt = this.env.DB.prepare(
			`INSERT INTO saves (player_id, rev, engine, state, active, updated_at) SELECT ?1, ?2, ?3, ?4, ?5, ?6 WHERE EXISTS (SELECT 1 FROM players WHERE id = ?1)
			 ON CONFLICT(player_id) DO UPDATE SET rev = excluded.rev, engine = excluded.engine, state = excluded.state,
			 active = excluded.active, updated_at = excluded.updated_at WHERE excluded.rev >= saves.rev`
		).bind(id, rev, state.v ?? ENGINE_VERSION, blob, activeOf(state), now);
		return { stmt, marks: { savedRev: rev, savedWeight: weightKey(state), savedTick: state.lastTick } };
	}

	/** Note what D1 now holds, on the company's current copy, unless something newer has been written since. */
	private markSaved(id: string, marks: Pick<PlayerDoc, 'savedRev' | 'savedWeight' | 'savedTick'>, now: number) {
		const doc = this.players.get(id);
		if (!doc || marks.savedRev < doc.savedRev) return;
		Object.assign(doc, marks, { savedAt: now });
	}

	/** A player's action or upload: written at once, on its own. */
	private async storePlayer(id: string, doc: PlayerDoc) {
		const now = Date.now();
		// Written out first: a company that can't be never takes its place in memory.
		const { stmt, marks } = await this.saveStatement(id, doc, now);
		this.players.set(id, doc);
		await this.env.DB.batch([stmt]);
		this.writes.statements++;
		this.writes.saves++;
		this.markSaved(id, marks, now);
	}

	/** A device of this company came by: it is open (no notifications needed) and not idle. */
	private touch(doc: PlayerDoc, now = Date.now()) {
		doc.touchedAt = Math.max(doc.touchedAt, now);
	}

	/** The company. With `since`, the revision the device already has, only whether it changed: polling stays cheap. */
	async getSave(authHeader: string | null, since?: number) {
		const id = await this.auth(authHeader);
		const doc = await this.loadPlayer(id);
		if (doc) this.touch(doc);
		if (doc && since !== undefined && doc.rev === since) return { rev: doc.rev, unchanged: true, rules: this.rules() };
		return { rev: doc?.rev ?? 0, state: doc?.state ?? null, book: doc?.book ?? {}, rules: this.rules() };
	}

	/** A fingerprint of the game's rules this server runs (the engine's source files, hashed at deploy). */
	private rules(): string {
		return this.env.RULES ?? '';
	}

	/**
	 * Stamps from every device count: union of ids, and of the books. Only real stations that take a stamp, in the
	 * app's shape, and capped (stamps.ts): a stamp pays 10% more, and the book rides in every save.
	 */
	private stampsFrom(doc: PlayerDoc | null, body: { stamps?: unknown; book?: unknown }) {
		return mergeStamps(doc, body ?? {}, (id) => this.stampable(id));
	}

	/** Whether a station takes a stamp, in its city's network ("nyc:..." is New York's); null while that network loads. */
	private stampable(id: string): boolean | null {
		const city = /^([a-z]+):/.exec(id)?.[1] ?? 'boston';
		if (!cityKnown(city)) return false;
		const net = city === 'nyc' ? this.nyc.net : city === 'boston' ? this.net : null;
		return net ? stampableStations(net).has(id) : null;
	}

	async putSave(authHeader: string | null, body: { state: GameState; stamps?: string[]; book?: Book; baseRev: number | null; device?: unknown; seq?: unknown }) {
		const id = await this.auth(authHeader);
		return this.withPlayer(id, () => this.putSaveLocked(id, body));
	}
	private async putSaveLocked(id: string, body: { state: GameState; stamps?: string[]; book?: Book; baseRev: number | null; device?: unknown; seq?: unknown }) {
		const doc = await this.loadPlayer(id);
		if (doc) {
			// A company already on the Dispatcher changes only through events, which the server checks.
			// Send its copy back so the device adopts it.
			throw new HttpError(409, 'This company already runs on the Dispatcher', { conflict: true, rev: doc.rev, state: doc.state, book: doc.book });
		}
		// Deleted while this waited its turn: it stays deleted.
		if (!this.secrets.has(id)) throw new HttpError(410, 'Company deleted', { error: 'This company was deleted.', code: 'deleted' });
		// The first upload: a company played on this device until now. Take it if it is well formed.
		const now = Date.now();
		let state: GameState;
		try {
			state = checkUpload(body?.state, now);
		} catch (e) {
			throw new HttpError(400, `That save can’t be used: ${(e as Error).message}`);
		}
		const next: PlayerDoc = {
			rev: nextRev(0, now),
			state,
			...this.stampsFrom(null, body),
			key: stableKey(state),
			savedRev: 0,
			savedWeight: '',
			savedTick: 0,
			savedAt: 0,
			touchedAt: now,
			// createPlayer wrote last_seen moments ago.
			seenAt: now,
			checkedSince: now,
			// The device's actions already in the copy it sent: sent again (its answer was lost), they are skipped.
			seqs: isDevice(body.device) && Number.isInteger(body.seq) && (body.seq as number) > 0 ? { [body.device]: body.seq as number } : {}
		};
		await this.storePlayer(id, next);
		return { rev: next.rev, state: next.state, book: next.book };
	}

	/**
	 * Delete the company for good: its save and copies, stamps, passkeys, devices and sign-ins, from D1 and from
	 * memory. All that stays is a hash of its random id, so its other devices learn it is gone.
	 */
	async deleteAccount(authHeader: string | null) {
		const id = await this.auth(authHeader);
		return this.withPlayer(id, async () => {
			await deleteCompany(this.env.DB, id, Date.now());
			this.accounts.forget(id);
			this.players.delete(id);
			this.wakes.delete(id);
			this.secrets.delete(id);
			this.pushTests.delete(id);
			this.news = this.news.filter(([who]) => who !== id);
			return { ok: true };
		});
	}

	/** Sign every other device out: only the one asking keeps its key. With `passkeys`, the saved passkeys go too. */
	async signOutOthers(authHeader: string | null, body: { endpoint?: unknown; passkeys?: unknown }) {
		const id = await this.auth(authHeader);
		const hash = await sha256Hex((authHeader ?? '').split('.')[1] ?? '');
		return this.withPlayer(id, async () => {
			const keep = typeof body?.endpoint === 'string' ? await sha256Hex(body.endpoint) : '';
			await signOutOthers(this.env.DB, id, hash, keep, body?.passkeys === true);
			this.accounts.forget(id);
			this.secrets.set(id, new Set([hash]));
			return this.accounts.summary(id);
		});
	}

	/** The context for playing one city: its pack, network and graph. */
	private ctxFor(stamps: string[], now: number, city = 'boston'): Ctx {
		if (city === 'nyc') {
			if (!this.nyc.net || !this.nyc.graph) throw new HttpError(503, 'The Dispatcher is still loading New York');
			return { city: cityPack('nyc'), net: this.nyc.net, graph: this.nyc.graph, now, stamps: new Set(stamps) };
		}
		if (!this.net || !this.graph) throw new HttpError(503, 'The Dispatcher is still loading the network');
		return { city: cityPack(this.net.city), net: this.net, graph: this.graph, now, stamps: new Set(stamps), offRoutes: ferriesOff(this.net, ferryService(this.timetable), now), shuttles: shuttlesOf(this.alerts) };
	}

	/** A city's trains and alerts right now, and what was on offer there. */
	private feedOf(city: string) {
		if (city === 'nyc') return { vehicles: Object.values(this.nyc.vehicles), alerts: this.nyc.alerts, offers: this.nyc.offers, ferries: null, ready: !!this.nyc.net, silent: this.nyc.silent };
		return { vehicles: Object.values(this.vehicles), alerts: this.alerts, offers: this.offers, ferries: ferryService(this.timetable), ready: !!this.net, silent: this.silent };
	}

	/**
	 * A device's actions, in order. Each comes numbered (seq) by the device that sent it; one already applied
	 * (sent again after a lost answer) is skipped, so nothing is ever done twice. Every action gets an answer:
	 * refused ones say why, and none can stop the ones after it. `applied` is the last number dealt with; the
	 * device keeps sending anything after it.
	 */
	async events(authHeader: string | null, body: { device?: string; events: unknown[]; seqs?: unknown[]; stamps?: string[]; book?: Book }) {
		const id = await this.auth(authHeader);
		return this.withPlayer(id, () => this.eventsLocked(id, body));
	}
	private async eventsLocked(id: string, body: { device?: string; events: unknown[]; seqs?: unknown[]; stamps?: string[]; book?: Book }) {
		const doc = await this.loadPlayer(id);
		if (!doc) throw new HttpError(404, 'Upload your company first', { error: 'Upload your company first', code: 'no-company' });
		this.touch(doc);
		if (!this.net) await this.refresh(Date.now());
		const had = JSON.stringify([doc.stamps, doc.book]);
		Object.assign(doc, this.stampsFrom(doc, body));
		const device = isDevice(body.device) ? body.device : '';
		const seqs = { ...(doc.seqs ?? {}) };
		const errors: string[] = [];
		let state = doc.state;
		if (!(state.lastTick > 0)) state = { ...state, lastTick: Date.now() };
		let checkedSince = doc.checkedSince;
		let applied = device ? (seqs[device] ?? 0) : 0;
		// Each action with its number from the device (seqs, side by side); older apps send none.
		const seqList = Array.isArray(body.seqs) ? body.seqs : [];
		const items = (Array.isArray(body.events) ? body.events : []).slice(0, MAX_EVENTS).map((ev, i) => ({
			seq: Number.isInteger(seqList[i]) && (seqList[i] as number) > 0 ? (seqList[i] as number) : 0,
			ev: ev as GameEvent
		}));
		for (const { seq, ev } of items) {
			if (device && seq && seq <= (seqs[device] ?? 0)) continue; // done already
			try {
				if (!ev || !PLAYER_EVENT_TYPES.has((ev as { type: string }).type)) throw new GameError('That action isn’t one the Dispatcher knows.');
				const now = Date.now();
				// An action names its city when it isn't the company's home (a New York job, say).
				const city = typeof ev.city === 'string' && cityKnown(ev.city) ? ev.city : (state.city ?? 'boston');
				const base = this.ctxFor(doc.stamps, now, city);
				const feed = this.feedOf(city);
				feed.offers.observe(base.net, base.graph, now, feed.alerts, feed.vehicles);
				const authority = feed.offers.authority(base.net, base.graph, now, state, feed.alerts, feed.ferries);
				state = settle(state, ev, { ...base, authority });
				// Starting over on the server: the new company is checked from its first minute.
				if (ev.type === 'reset') checkedSince = now;
			} catch (e) {
				if (e instanceof GameError || e instanceof HttpError) errors.push(e.message);
				else {
					console.error('event failed', id, (ev as { type?: string })?.type, e);
					errors.push('The Dispatcher couldn’t do that just now. Try again.');
				}
			}
			if (device && seq) seqs[device] = applied = Math.max(applied, seq);
		}
		// Nothing done (every action a repeat, or refused, and no new stamps): nothing to write, and the revision stays.
		const key = stableKey(state);
		const same = key === doc.key && checkedSince === doc.checkedSince && JSON.stringify(seqs) === JSON.stringify(doc.seqs ?? {}) && JSON.stringify([doc.stamps, doc.book]) === had;
		if (same) return { rev: doc.rev, state: doc.state, book: doc.book, errors, applied, rules: this.rules() };
		const next: PlayerDoc = { ...doc, rev: nextRev(doc.rev, Date.now()), state, key, checkedSince, seqs };
		await this.storePlayer(id, next);
		return { rev: next.rev, state: next.state, book: next.book, errors, applied, rules: this.rules() };
	}

	// ---------- push ----------

	async subscribe(authHeader: string | null, sub: { endpoint?: string; keys?: { p256dh?: string; auth?: string } }) {
		const id = await this.auth(authHeader);
		const key = (x: unknown) => typeof x === 'string' && /^[\w+/=-]{16,200}$/.test(x);
		if (!pushEndpointOk(sub?.endpoint) || !key(sub.keys?.p256dh) || !key(sub.keys?.auth)) throw new HttpError(400, 'Bad subscription');
		const deviceId = await sha256Hex(sub.endpoint);
		await this.env.DB.prepare(
			`INSERT INTO devices (id, player_id, endpoint, p256dh, auth, created_at) VALUES (?, ?, ?, ?, ?, ?)
			 ON CONFLICT(id) DO UPDATE SET player_id = excluded.player_id, p256dh = excluded.p256dh, auth = excluded.auth`
		)
			.bind(deviceId, id, sub.endpoint, sub.keys!.p256dh, sub.keys!.auth, Date.now())
			.run();
		await this.env.DB.prepare('DELETE FROM devices WHERE player_id = ?1 AND id != ?2 AND id NOT IN (SELECT id FROM devices WHERE player_id = ?1 AND id != ?2 ORDER BY created_at DESC LIMIT ?3)')
			.bind(id, deviceId, MAX_PUSH_DEVICES - 1)
			.run();
		return { ok: true };
	}

	async unsubscribe(authHeader: string | null, body: { endpoint?: string }) {
		const id = await this.auth(authHeader);
		if (!body?.endpoint) throw new HttpError(400, 'Missing endpoint');
		await this.env.DB.prepare('DELETE FROM devices WHERE id = ? AND player_id = ?').bind(await sha256Hex(body.endpoint), id).run();
		return { ok: true };
	}

	/** What happened to pushes since this Durable Object started: shown on /health, never the keys themselves. */
	private push = { sent: 0, failed: 0, lastStatus: 0, lastError: '', lastAt: 0, suppressed: 0 };
	pushConfigured() {
		return Boolean(this.env.VAPID_PUBLIC_KEY && this.env.VAPID_PRIVATE_KEY);
	}

	/** Send to every device of a player; returns each push service's answer. */
	private async pushTo(playerId: string, messages: { body: string; tag: string; urgency: 'normal' | 'high'; url?: string }[]): Promise<{ status: number; error?: string }[]> {
		const out: { status: number; error?: string }[] = [];
		if (!this.pushConfigured()) return out;
		const { results } = await this.env.DB.prepare('SELECT id, endpoint, p256dh, auth FROM devices WHERE player_id = ?')
			.bind(playerId)
			.all<PushTarget & { id: string }>();
		const vapid = { publicKey: this.env.VAPID_PUBLIC_KEY!, privateKey: this.env.VAPID_PRIVATE_KEY!, subject: this.env.VAPID_SUBJECT };
		for (const device of results ?? []) {
			if (!pushEndpointOk(device.endpoint)) continue;
			for (const m of messages) {
				// A push service that doesn't answer (timed out, unreachable) counts as a failure for that device only.
				const r = await sendPush(device, { title: 'Stand Clear', body: m.body, tag: m.tag, url: m.url ?? '#/' }, vapid, { urgency: m.urgency, topic: m.tag }).catch((e) => ({
					status: 0,
					reason: String((e as Error)?.message ?? e).slice(0, 200)
				}));
				this.push.lastAt = Date.now();
				this.push.lastStatus = r.status;
				if (r.status >= 200 && r.status < 300) {
					this.push.sent++;
					this.push.lastError = '';
				} else {
					this.push.failed++;
					this.push.lastError = `${r.status} ${r.reason}`.slice(0, 200);
					console.warn('push refused', r.status, r.reason);
				}
				out.push({ status: r.status, error: r.status >= 300 || r.status === 0 ? r.reason : undefined });
				if (r.status === 404 || r.status === 410) {
					await this.env.DB.prepare('DELETE FROM devices WHERE id = ?').bind(device.id).run();
					break;
				}
			}
		}
		return out;
	}

	private async notify(playerId: string, entries: LogEntry[]) {
		const doc = this.players.get(playerId);
		const isMail = (e: LogEntry) => !!e.shipment && doc?.state.shipments.find((x) => x.id === e.shipment)?.contract.kind === 'mail';
		const important = entries.filter((e) => notifies(e) && !(MAIL_QUIET.has(e.code) && isMail(e))).slice(0, 3);
		if (!important.length) return;
		// The app is open on one of the company's devices (it pulled just now): the news is on screen already.
		if (doc && Date.now() - doc.touchedAt < OPEN_MS) {
			this.push.suppressed += important.length;
			return;
		}
		try {
			await this.pushTo(
				playerId,
				important.map((e) => ({ body: e.text, tag: e.shipment ?? 'bx', urgency: e.kind === 'good' ? 'normal' : 'high', url: newsUrl(e) }))
			);
		} catch (err) {
			this.push.failed++;
			this.push.lastError = String((err as Error)?.message ?? err).slice(0, 200);
			console.warn('push failed', err);
		}
	}

	/** Settings' "Send a test notification": what each of the player's devices' push services said. */
	async pushTest(authHeader: string | null) {
		const id = await this.auth(authHeader);
		if (!this.pushConfigured()) return { configured: false, devices: 0, results: [] };
		const now = Date.now();
		if (now - (this.pushTests.get(id) ?? 0) < PUSH_TEST_MS) throw new HttpError(429, 'A test was sent just now. Try again in a few seconds.');
		if (this.pushTests.size > 1000) this.pushTests.clear();
		this.pushTests.set(id, now);
		const results = await this.pushTo(id, [{ body: 'Test from the Dispatcher: notifications reach this device.', tag: 'bx-test', urgency: 'high' }]);
		return { configured: true, devices: results.length, results };
	}

	// ---------- the game, server side ----------

	private async settlePlayers(now: number) {
		if (!this.net) return;
		if (!this.activeLoaded) {
			const { results } = await this.env.DB.prepare('SELECT player_id FROM saves WHERE active = 1').all<{ player_id: string }>();
			// Those with only mail to run stay out, a few looked at each tick for when it is due.
			const mail = await this.env.DB.prepare('SELECT player_id FROM saves WHERE active = 2').all<{ player_id: string }>();
			for (const r of mail.results ?? []) if (!this.players.has(r.player_id)) this.wakes.set(r.player_id, 0);
			// One damaged save mustn't keep every other company from loading (and this from ever finishing).
			for (const r of results ?? []) {
				try {
					await this.loadPlayer(r.player_id);
				} catch (e) {
					console.error('could not load company', r.player_id, e);
				}
			}
			this.activeLoaded = true;
		}
		await this.wakeForMail(now);
		let done = 0;
		for (const id of [...this.players.keys()]) {
			// Requests wait while companies settle, and a line stopping makes hundreds slow at once: let them in between.
			if (++done % SETTLE_RUN === 0) await new Promise((r) => setTimeout(r, 0));
			// Each company on its own: one that fails (a bad save) is tried again next tick, and the rest carry on.
			try {
				const fresh = await this.withPlayer(id, () => this.settleOne(id, now));
				// Notifications go out once the tick's writes are done (sendNews), so a slow push service holds up nobody.
				if (fresh.length) this.news.push([id, fresh]);
			} catch (e) {
				console.error('settle failed for', id, e);
			}
		}
	}

	/** Bring back companies whose next mail run is due. Its cargo then keeps them in memory until it is delivered. */
	private async wakeForMail(now: number) {
		let n = 0;
		for (const [id, at] of this.wakes) {
			if (at > now) continue;
			if (++n > WAKES_PER_TICK || this.players.size >= this.maxPlayers) break;
			try {
				// Gone since (cleared after long disuse): nothing to wake.
				if (!(await this.loadPlayer(id))) this.wakes.delete(id);
			} catch (e) {
				// A damaged save, or D1 out of reach: looked at again shortly, so it can't hold up the others' mail.
				this.wakes.set(id, now + 10 * MIN_MS);
				console.error('could not wake company', id, e);
			}
		}
	}

	/**
	 * The tick's D1 writes, in one batch: the saves that are due (saving.ts), last_seen where it is well behind,
	 * and the trips recorded since the last batch. Over MAX_BATCH statements it takes a few. A failed batch
	 * leaves the saves due (they go in the next tick's) and keeps the trips for it.
	 */
	private async flushWrites(now: number) {
		const saves: { id: string; marks: Pick<PlayerDoc, 'savedRev' | 'savedWeight' | 'savedTick'> }[] = [];
		const seen: { id: string; at: number }[] = [];
		const stmts: D1PreparedStatement[] = [];
		const leaving = this.leaving(now);
		for (const [id, doc] of this.players) {
			const going = leaving.has(id);
			// One leaving memory takes everything memory has with it.
			// Each on its own: one that can't be written out mustn't keep every other company's from being saved.
			try {
				if (going ? doc.rev !== doc.savedRev : saveDue(doc, now)) {
					const { stmt, marks } = await this.saveStatement(id, doc, now);
					stmts.push(stmt);
					saves.push({ id, marks });
				}
			} catch (e) {
				this.writes.failed++;
				this.writes.failedAt = Date.now();
				this.writes.lastError = `one company: ${String((e as Error)?.message ?? e)}`.slice(0, 200);
				console.error('could not write out company', id, e);
			}
			if (seenDue(doc.touchedAt, doc.seenAt, going)) {
				stmts.push(this.env.DB.prepare('UPDATE players SET last_seen = ? WHERE id = ?').bind(doc.touchedAt, id));
				seen.push({ id, at: doc.touchedAt });
			}
		}
		const trips = this.tripRows;
		this.tripRows = [];
		stmts.push(...trips);
		if (!stmts.length) return this.evict(leaving);
		try {
			for (let i = 0; i < stmts.length; i += MAX_BATCH) {
				await this.env.DB.batch(stmts.slice(i, i + MAX_BATCH));
				this.writes.batches++;
			}
		} catch (e) {
			this.writes.failed++;
			this.writes.failedAt = Date.now();
			this.writes.lastError = String((e as Error)?.message ?? e).slice(0, 200);
			if (this.tripRows.length + trips.length <= MAX_QUEUED) this.tripRows.unshift(...trips);
			throw e;
		}
		this.writes.statements += stmts.length;
		this.writes.saves += saves.length;
		this.writes.seen += seen.length;
		for (const s of saves) this.markSaved(s.id, s.marks, now);
		for (const s of seen) {
			const doc = this.players.get(s.id);
			if (doc) doc.seenAt = Math.max(doc.seenAt, s.at);
		}
		this.evict(leaving);
	}

	/**
	 * Who leaves memory this tick: companies with no cargo moving or mail due that no device has asked about for IDLE_MS,
	 * then, past maxPlayers, the least recently seen of the rest without cargo. Cargo on its way never leaves (the
	 * tick settles it), nor a company with a request under way. Taken with what each looked like, so evict() can
	 * tell if anything happened to it while the batch was out.
	 */
	private leaving(now: number): Map<string, { doc: PlayerDoc; touchedAt: number }> {
		const out = new Map<string, { doc: PlayerDoc; touchedAt: number }>();
		const free: [string, PlayerDoc][] = [];
		for (const [id, doc] of this.players) if (!hasWork(doc.state, now) && !this.locks.has(id)) free.push([id, doc]);
		const take = ([id, doc]: [string, PlayerDoc]) => out.set(id, { doc, touchedAt: doc.touchedAt });
		for (const f of free) if (now - f[1].touchedAt > IDLE_MS) take(f);
		const over = this.players.size - out.size - this.maxPlayers;
		if (over > 0) {
			free.filter(([id]) => !out.has(id))
				.sort((a, b) => a[1].touchedAt - b[1].touchedAt)
				.slice(0, over)
				.forEach(take);
		}
		return out;
	}

	/** Drop the leaving companies whose copies D1 now holds in full and that nothing has touched since. */
	private evict(leaving: Map<string, { doc: PlayerDoc; touchedAt: number }>) {
		for (const [id, was] of leaving) {
			const doc = this.players.get(id);
			if (doc !== was.doc || doc.touchedAt !== was.touchedAt || doc.rev !== doc.savedRev || doc.seenAt < doc.touchedAt || hasCargo(doc.state) || this.locks.has(id)) continue;
			const mail = nextMail(doc.state);
			if (mail !== null) this.wakes.set(id, mail);
			this.players.delete(id);
			this.secrets.delete(id);
			this.evicted++;
		}
	}

	/** Notifications from this tick's settling, after its writes. */
	private async sendNews() {
		const news = this.news;
		this.news = [];
		await Promise.allSettled(news.map(([id, entries]) => this.notify(id, entries)));
	}

	/** One company's tick, under its lock, on its latest copy. Only in memory: flushWrites decides what goes to D1. */
	private async settleOne(id: string, now: number): Promise<LogEntry[]> {
		{
			const doc = this.players.get(id);
			if (!doc || !hasWork(doc.state, now)) return [];
			const before = doc.state;
			// Each city with cargo moving, plus home for its mail routes, settled on that city's trains.
			const home = before.city ?? 'boston';
			const cities = new Set([home, ...before.shipments.filter((x) => x.status === 'active').map((x) => x.city ?? home)]);
			let after: GameState = before;
			try {
				for (const city of cities) {
					const feed = this.feedOf(city);
					if (!feed.ready || !this.feedFresh(city, now)) continue;
					after = settle(after, { type: 'tick', vehicles: feed.vehicles, alerts: feed.alerts, silent: feed.silent }, this.ctxFor(doc.stamps, now, city));
				}
			} catch (e) {
				console.error('settle failed for', id, e);
				return [];
			}
			const fresh = logSince(after, logHead(before));
			doc.state = after;
			// Anything besides the clock moves the revision, so open devices fetch it.
			const key = stableKey(after);
			if (key !== doc.key) {
				doc.key = key;
				doc.rev = nextRev(doc.rev, now);
			}
			return fresh;
		}
	}
}
