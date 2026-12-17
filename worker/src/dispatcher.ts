// The Dispatcher: one Durable Object that watches the MBTA for every player.
// Its alarm fetches vehicles (every TICK_SECONDS) and alerts (every minute), records finished trips
// to D1, and runs the shared game engine for every player with cargo moving, sending Web Push when
// something happens. All player reads and writes go through it, so they never race the alarm.
import './shim';
import { DurableObject } from 'cloudflare:workers';
import { ALERT_PARAMS, normalizeAlerts, normalizeVehicles, VEHICLE_PARAMS, type Alert, type LiveSnapshot, type Vehicle } from '../../src/lib/feed';
import { ENGINE_VERSION, GameError, settle, type Ctx, type GameEvent, type GameState, type LogEntry } from '../../src/lib/game/engine';
import { buildGraph, type Graph } from '../../src/lib/game/routing';
import { mergeBooks, type Book } from '../../src/lib/book';
import type { Network } from '../../src/lib/network.svelte';
import { AccountError, Accounts, type Pending } from './accounts';
import { gunzipJson, gzipJson, randomHex, sha256Hex } from './codec';
import type { Env } from './env';
import { fetchNetwork, mbtaGet, setMbtaBase } from './network';
import { sendPush, type PushTarget } from './push';
import { advanceTrips, bostonMinutes, type FinishedTrip, type OpenTrip } from './trips';

const NIGHT_START = 90; // 1:30 am, minutes after midnight, Boston
const NIGHT_END = 285; // 4:45 am
const NETWORK_MAX_AGE = 24 * 3600_000;
const CHECKPOINT_MS = 5 * 60_000;
const SNAPSHOT_PERSIST_MS = 60_000;
const PLAYER_EVENT_TYPES = new Set(['accept', 'buy', 'reroute', 'charter', 'rules', 'sign-mail', 'drop-mail', 'open-branch', 'close-branch']);

interface PlayerDoc {
	rev: number;
	state: GameState;
	stamps: string[];
	/** The ticket book (full stamps), shared by the company's devices. */
	book: Book;
	/** JSON of the state with lastTick blanked, to skip writes when only the clock moved. */
	key: string;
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

const stableKey = (s: GameState) => JSON.stringify({ ...s, lastTick: 0 });
const hasCargo = (s: GameState) => s.shipments.some((x) => x.status === 'active');

function blobBytes(v: unknown): Uint8Array {
	if (v instanceof Uint8Array) return v;
	if (v instanceof ArrayBuffer) return new Uint8Array(v);
	if (Array.isArray(v)) return Uint8Array.from(v as number[]);
	throw new Error('Unexpected blob type');
}

export class Dispatcher extends DurableObject<Env> {
	private net: Network | null = null;
	private graph: Graph | null = null;
	private vehicles: Record<string, Vehicle> = {};
	private alerts: Alert[] = [];
	private at = 0;
	private alertsAt = 0;
	private liveJson = '';
	private trips = new Map<string, OpenTrip>();
	private tripsSavedAt = 0;
	private snapshotSavedAt = 0;
	private players = new Map<string, PlayerDoc>();
	private activeLoaded = false;
	private secrets = new Map<string, Set<string>>(); // player id -> secret hashes known good
	private accounts!: Accounts;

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
				}
			};
			this.accounts = new Accounts(env.DB, pending, env.ALLOWED_ORIGINS.split(',').map((x) => x.trim()));
			const get = (k: string) => this.ctx.storage.sql.exec<{ v: string }>('SELECT v FROM kv WHERE k = ?', k).toArray()[0]?.v;
			const net = get('network');
			if (net) this.setNetwork(JSON.parse(net));
			const snap = get('snapshot');
			if (snap) {
				const s = JSON.parse(snap) as LiveSnapshot;
				this.at = s.at;
				this.alertsAt = s.alertsAt;
				this.alerts = s.alerts;
				this.vehicles = Object.fromEntries(s.vehicles.map((v) => [v.id, v]));
				this.liveJson = snap;
			}
			const trips = get('trips');
			if (trips) this.trips = new Map((JSON.parse(trips) as OpenTrip[]).map((t) => [t.tripId, t]));
		});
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
	private tickMs() {
		return Math.max(10, Number(this.env.TICK_SECONDS || 15)) * 1000;
	}

	// ---------- schedule ----------

	async ensureAlarm(): Promise<void> {
		if ((await this.ctx.storage.getAlarm()) === null) await this.ctx.storage.setAlarm(Date.now() + 1000);
	}

	private nextAlarm(now: number): number {
		const m = bostonMinutes(now);
		if (m >= NIGHT_START && m < NIGHT_END) return now + Math.max(60_000, (NIGHT_END - m) * 60_000);
		return now + this.tickMs();
	}

	async alarm(): Promise<void> {
		const now = Date.now();
		try {
			const m = bostonMinutes(now);
			if (!(m >= NIGHT_START && m < NIGHT_END)) {
				await this.refresh(now);
				await this.settlePlayers(now);
			}
		} catch (e) {
			console.error('dispatcher tick failed', e);
		} finally {
			await this.ctx.storage.setAlarm(this.nextAlarm(now));
		}
	}

	// ---------- MBTA ----------

	private async refresh(now: number) {
		const key = this.env.MBTA_API_KEY ?? '';
		if (!this.net || now - this.net.fetchedAt > NETWORK_MAX_AGE) {
			const net = await fetchNetwork(key);
			this.setNetwork(net);
			this.put('network', JSON.stringify(net));
		}
		const net = this.net!;
		const vdoc = await mbtaGet('/vehicles', VEHICLE_PARAMS, key);
		this.vehicles = normalizeVehicles(vdoc, net, this.vehicles);
		this.at = now;
		if (now - this.alertsAt >= 55_000) {
			try {
				this.alerts = normalizeAlerts(await mbtaGet('/alerts', ALERT_PARAMS, key), net);
				this.alertsAt = now;
			} catch (e) {
				console.warn('alerts refresh failed', e);
			}
		}
		const snap: LiveSnapshot = { at: this.at, alertsAt: this.alertsAt, vehicles: Object.values(this.vehicles), alerts: this.alerts };
		this.liveJson = JSON.stringify(snap);
		if (now - this.snapshotSavedAt > SNAPSHOT_PERSIST_MS) {
			this.put('snapshot', this.liveJson);
			this.snapshotSavedAt = now;
		}

		const finished = advanceTrips(this.trips, snap.vehicles, now);
		if (finished.length) await this.writeTrips(finished);
		if (now - this.tripsSavedAt > CHECKPOINT_MS) {
			this.put('trips', JSON.stringify([...this.trips.values()]));
			this.tripsSavedAt = now;
		}
	}

	private async writeTrips(trips: FinishedTrip[]) {
		const stmt = this.env.DB.prepare(
			'INSERT OR REPLACE INTO trips (service_day, trip_id, route_id, direction, vehicle, stops) VALUES (?, ?, ?, ?, ?, ?)'
		);
		// D1 batches are transactions; keep them modest.
		for (let i = 0; i < trips.length; i += 50) {
			await this.env.DB.batch(
				trips.slice(i, i + 50).map((t) => stmt.bind(t.serviceDay, t.tripId, t.routeId, t.direction, t.vehicle, JSON.stringify(t.stops)))
			);
		}
	}

	async live(): Promise<string> {
		await this.ensureAlarm();
		if (!this.liveJson) await this.refresh(Date.now());
		return this.liveJson;
	}

	async status() {
		return {
			at: this.at,
			alertsAt: this.alertsAt,
			vehicles: Object.keys(this.vehicles).length,
			alerts: this.alerts.length,
			openTrips: this.trips.size,
			activePlayers: [...this.players.values()].filter((p) => hasCargo(p.state)).length,
			network: this.net ? this.net.fetchedAt : 0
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
			| 'passkeyRegisterOptions'
			| 'passkeyRegisterVerify'
			| 'passkeyLoginOptions'
			| 'passkeyLoginVerify'
			| 'linkCode'
			| 'linkRedeem',
		auth: string | null,
		body?: any,
		origin: string | null = null
	): Promise<{ status: number; json: string }> {
		const out = (status: number, b: unknown) => ({ status, json: JSON.stringify(b) });
		try {
			switch (op) {
				case 'players':
					return out(201, await this.createPlayer());
				case 'getSave':
					return out(200, await this.getSave(auth));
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
		if (!row) throw new HttpError(401, 'Unknown player');
		if (row.secret_hash !== hash && !(await this.accounts.hasSession(id, secret))) throw new HttpError(401, 'Wrong credentials');
		if (!known) this.secrets.set(id, (known = new Set()));
		known.add(hash);
		return id;
	}

	private async loadPlayer(id: string): Promise<PlayerDoc | null> {
		const cached = this.players.get(id);
		if (cached) return cached;
		const row = await this.env.DB.prepare('SELECT rev, state FROM saves WHERE player_id = ?').bind(id).first<{ rev: number; state: unknown }>();
		if (!row) return null;
		const { state, stamps, book } = await gunzipJson<{ state: GameState; stamps: string[]; book?: Book }>(blobBytes(row.state));
		const doc: PlayerDoc = { rev: row.rev, state, stamps: stamps ?? [], book: book ?? {}, key: stableKey(state), savedAt: Date.now() };
		this.players.set(id, doc);
		return doc;
	}

	private async storePlayer(id: string, doc: PlayerDoc) {
		const blob = await gzipJson({ state: doc.state, stamps: doc.stamps, book: doc.book });
		const now = Date.now();
		await this.env.DB.batch([
			this.env.DB.prepare(
				`INSERT INTO saves (player_id, rev, engine, state, active, updated_at) VALUES (?, ?, ?, ?, ?, ?)
				 ON CONFLICT(player_id) DO UPDATE SET rev = excluded.rev, engine = excluded.engine, state = excluded.state,
				 active = excluded.active, updated_at = excluded.updated_at`
			).bind(id, doc.rev, doc.state.v ?? ENGINE_VERSION, blob, hasCargo(doc.state) ? 1 : 0, now),
			this.env.DB.prepare('UPDATE players SET last_seen = ? WHERE id = ?').bind(now, id)
		]);
		doc.key = stableKey(doc.state);
		doc.savedAt = now;
		this.players.set(id, doc);
	}

	async getSave(authHeader: string | null) {
		const id = await this.auth(authHeader);
		const doc = await this.loadPlayer(id);
		return { rev: doc?.rev ?? 0, state: doc?.state ?? null, book: doc?.book ?? {} };
	}

	/** Stamps from every device count: union of ids, and of the books. */
	private stampsFrom(doc: PlayerDoc | null, body: { stamps?: unknown; book?: unknown }) {
		const book = mergeBooks(doc?.book, body.book && typeof body.book === 'object' ? (body.book as Book) : {});
		const ids = new Set([...(doc?.stamps ?? []), ...(Array.isArray(body.stamps) ? body.stamps.filter((x) => typeof x === 'string') : []), ...Object.keys(book)]);
		return { book, stamps: [...ids] };
	}

	async putSave(authHeader: string | null, body: { state: GameState; stamps?: string[]; book?: Book; baseRev: number | null }) {
		const id = await this.auth(authHeader);
		if (!body?.state || typeof body.state !== 'object' || !Array.isArray(body.state.shipments)) throw new HttpError(400, 'Missing state');
		const doc = await this.loadPlayer(id);
		if (doc && body.baseRev !== doc.rev) {
			// The server copy moved on (the alarm settled cargo, or another device played). Send it back.
			throw new HttpError(409, 'Save is out of date', { conflict: true, rev: doc.rev, state: doc.state, book: doc.book });
		}
		// A save that never ticked would make the engine "catch up" from 1970; start its clock now.
		if (!(body.state.lastTick > 0)) body.state.lastTick = Date.now();
		const next: PlayerDoc = { rev: (doc?.rev ?? 0) + 1, state: body.state, ...this.stampsFrom(doc, body), key: '', savedAt: 0 };
		await this.storePlayer(id, next);
		return { rev: next.rev, state: next.state, book: next.book };
	}

	private ctxFor(stamps: string[], now: number): Ctx {
		if (!this.net || !this.graph) throw new HttpError(503, 'The Dispatcher is still loading the network');
		return { net: this.net, graph: this.graph, now, stamps: new Set(stamps) };
	}

	async events(authHeader: string | null, body: { events: GameEvent[]; stamps?: string[]; book?: Book }) {
		const id = await this.auth(authHeader);
		const doc = await this.loadPlayer(id);
		if (!doc) throw new HttpError(404, 'Upload your company first');
		if (!this.net) await this.refresh(Date.now());
		Object.assign(doc, this.stampsFrom(doc, body));
		const errors: string[] = [];
		let state = doc.state;
		if (!(state.lastTick > 0)) state = { ...state, lastTick: Date.now() };
		for (const ev of body.events ?? []) {
			if (!ev || !PLAYER_EVENT_TYPES.has((ev as { type: string }).type)) {
				errors.push(`Ignored event ${(ev as { type?: string })?.type ?? '?'}`);
				continue;
			}
			try {
				state = settle(state, ev, this.ctxFor(doc.stamps, Date.now()));
			} catch (e) {
				if (e instanceof GameError) errors.push(e.message);
				else throw e;
			}
		}
		const next: PlayerDoc = { ...doc, rev: doc.rev + 1, state };
		await this.storePlayer(id, next);
		return { rev: next.rev, state: next.state, book: next.book, errors };
	}

	// ---------- push ----------

	async subscribe(authHeader: string | null, sub: { endpoint?: string; keys?: { p256dh?: string; auth?: string } }) {
		const id = await this.auth(authHeader);
		if (!sub?.endpoint || !sub.keys?.p256dh || !sub.keys?.auth || !/^https:\/\//.test(sub.endpoint)) throw new HttpError(400, 'Bad subscription');
		const deviceId = await sha256Hex(sub.endpoint);
		await this.env.DB.prepare(
			`INSERT INTO devices (id, player_id, endpoint, p256dh, auth, created_at) VALUES (?, ?, ?, ?, ?, ?)
			 ON CONFLICT(id) DO UPDATE SET player_id = excluded.player_id, p256dh = excluded.p256dh, auth = excluded.auth`
		)
			.bind(deviceId, id, sub.endpoint, sub.keys.p256dh, sub.keys.auth, Date.now())
			.run();
		return { ok: true };
	}

	async unsubscribe(authHeader: string | null, body: { endpoint?: string }) {
		const id = await this.auth(authHeader);
		if (!body?.endpoint) throw new HttpError(400, 'Missing endpoint');
		await this.env.DB.prepare('DELETE FROM devices WHERE id = ? AND player_id = ?').bind(await sha256Hex(body.endpoint), id).run();
		return { ok: true };
	}

	private async notify(playerId: string, entries: LogEntry[]) {
		if (!this.env.VAPID_PUBLIC_KEY || !this.env.VAPID_PRIVATE_KEY) return;
		const important = entries.filter((e) => e.kind === 'bad' || e.kind === 'good').slice(0, 3);
		if (!important.length) return;
		const { results } = await this.env.DB.prepare('SELECT id, endpoint, p256dh, auth FROM devices WHERE player_id = ?')
			.bind(playerId)
			.all<PushTarget & { id: string }>();
		const vapid = { publicKey: this.env.VAPID_PUBLIC_KEY, privateKey: this.env.VAPID_PRIVATE_KEY, subject: this.env.VAPID_SUBJECT };
		for (const device of results ?? []) {
			for (const e of important) {
				try {
					const status = await sendPush(
						device,
						{ title: 'Boston Express Co.', body: e.text, tag: e.shipment ?? 'bx', url: '#/' },
						vapid,
						{ urgency: e.kind === 'bad' ? 'high' : 'normal', topic: e.shipment }
					);
					if (status === 404 || status === 410) {
						await this.env.DB.prepare('DELETE FROM devices WHERE id = ?').bind(device.id).run();
						break;
					}
				} catch (err) {
					console.warn('push failed', err);
				}
			}
		}
	}

	// ---------- the game, server side ----------

	private async settlePlayers(now: number) {
		if (!this.net) return;
		if (!this.activeLoaded) {
			const { results } = await this.env.DB.prepare('SELECT player_id FROM saves WHERE active = 1').all<{ player_id: string }>();
			for (const r of results ?? []) await this.loadPlayer(r.player_id);
			this.activeLoaded = true;
		}
		const vehicles = Object.values(this.vehicles);
		for (const [id, doc] of this.players) {
			if (!hasCargo(doc.state)) continue;
			const before = doc.state;
			let after: GameState;
			try {
				after = settle(before, { type: 'tick', vehicles, alerts: this.alerts }, this.ctxFor(doc.stamps, now));
			} catch (e) {
				console.error('settle failed for', id, e);
				continue;
			}
			const head = before.log[0];
			const newIdx = head ? after.log.findIndex((l) => l.t === head.t && l.text === head.text) : after.log.length;
			const fresh = after.log.slice(0, newIdx < 0 ? after.log.length : newIdx);
			doc.state = after;
			// Write only when something besides the clock changed, or every 10 minutes to keep lastTick fresh.
			if (stableKey(after) !== doc.key || now - doc.savedAt > 10 * 60_000) {
				doc.rev++;
				await this.storePlayer(id, doc);
			}
			if (fresh.length) await this.notify(id, fresh);
		}
	}
}
