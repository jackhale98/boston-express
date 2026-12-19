// Wires the pure engine to live data, persistence and notifications.
import { get as idbGet, set as idbSet } from 'idb-keyval';
import { get } from '../api.svelte';
import { live } from '../live.svelte';
import { network } from '../network.svelte';
import { city } from '../city.svelte';
import { passport } from '../passport.svelte';
import { idleFerries } from './offers.ts';
import { bookingOffers, branchContracts, dailyBoard, mailOffers, rushJobs, serviceDay, starterContract } from './contracts.ts';
import { serverNow } from '../dispatcher.svelte';
import {
	ENGINE_VERSION,
	GameError,
	logHead,
	logSince,
	notifies,
	migrate,
	newGame,
	optionsForContract,
	forCompany,
	disruptionAllowance,
	type Allowance,
	quickTrip,
	quotedPay,
	noRoute,
	type NoRoute,
	projection,
	routeOptionsFor,
	settle,
	weekProfit,
	type Contract,
	type Ctx,
	type GameEvent,
	type GameState,
	type MailRoute,
	type BookingOffer,
	type Projection,
	type RouteOption,
	type Shipment
} from './engine.ts';
import { ferriesOff, shuttlesOf } from '../feed';
import { conditions, homeOf, homeTier, tierIn, unlocked, weekOf } from './meta.ts';
import { buildGraph, type Graph } from './routing.ts';

const SAVE_KEY = 'bx.game';

class Game {
	state = $state<GameState | null>(null);
	board = $state<Contract[]>([]);
	rescues = $state<Contract[]>([]);
	/** Jobs created by what's happening on the network right now: same for every company. */
	live = $state<Contract[]>([]);
	/** Rush jobs open right now (see rushJobs). */
	rush = $state<Contract[]>([]);
	private rushKey = '';
	/** Jobs posted by the company's own branch offices. */
	branchJobs = $state<Contract[]>([]);
	private branchKey = '';
	private boardKey = '';
	/** A short, well-paid first job, offered until the company's first delivery. */
	starter = $state<Contract | null>(null);
	offers = $state<MailRoute[]>([]);
	/** This week's long contracts in the city on screen. */
	bookingOffers = $state<BookingOffer[]>([]);
	day = $state('');
	message = $state('');
	/** Bumped on every refusal, so the same words twice still show again (see Refusal.svelte). */
	refusedAt = $state(0);
	/** Live predicted arrival (ms) of each riding lot's train at the end of its leg; telegraph level 1+. */
	predicted = $state<Record<string, number>>({});
	private graph: Graph | null = null;
	private graphFor: object | null = null;
	private started = false;
	/** The saved company has been looked for. With none found, the player chooses a home city first. */
	loaded = $state(false);
	get founding(): boolean {
		return this.loaded && !this.state;
	}
	private lastPredict = 0;
	/**
	 * The company runs on the Dispatcher: the server moves the cargo and the app shows its copy (sync.svelte.ts),
	 * so the app doesn't tick the game itself. Played on the device alone, it does.
	 */
	serverDriven = false;

	ctx(): Ctx | null {
		const net = network.net;
		// The game plays in the city on screen, and only once that city's network is in.
		if (!net || (net.city ?? 'boston') !== city.id) return null;
		if (!this.graph || this.graphFor !== net) {
			this.graph = buildGraph(net);
			this.graphFor = net;
		}
		const now = serverNow();
		return { city: city.pack, net, graph: this.graph, now, stamps: new Set(Object.keys(passport.stamps)), offRoutes: ferriesOff(net, live.ferries, now), shuttles: shuttlesOf(live.alerts) };
	}

	async init() {
		if (this.started) return;
		this.started = true;
		const saved = await idbGet(SAVE_KEY).catch(() => null);
		// No company yet: it is founded once the player picks a city (found), or arrives from another device.
		this.state = saved ? migrate(saved, Date.now()) : null;
		this.loaded = true;
		// A company on the Dispatcher is moved there: no catching up here (sync.svelte.ts brings its copy).
		try {
			this.serverDriven ||= localStorage.getItem('bx.sync') === '1';
		} catch {
			/* no storage: played here */
		}
		live.onUpdate(() => this.tick());
		document.addEventListener('visibilitychange', () => document.hidden && this.save(true));
		this.refreshBoard();
		this.catchUp();
	}

	/**
	 * Settle the time away, with the trains and alerts on hand so a train still running is followed and today's
	 * trouble holds cargo. With none yet (just opened, or a city just switched to), the first tick does it.
	 */
	private catchUp() {
		if (this.serverDriven || !live.updatedAt) return;
		this.dispatch({ type: 'catchup', vehicles: Object.values(live.vehicles), alerts: live.alerts });
	}

	/** The city on screen changed: every job list is that city's now. */
	cityChanged() {
		this.boardKey = this.branchKey = this.day = '';
		this.board = this.rescues = this.live = this.branchJobs = this.rush = [];
		this.rushKey = '';
		this.starter = null;
		this.offers = [];
		this.bookingOffers = [];
		this.predicted = {};
		this.refreshBoard();
		this.catchUp();
	}

	/** Is the city on screen the company's home? Mail routes and the first job belong there. */
	atHome() {
		return !this.state || this.state.city === city.id;
	}

	refreshBoard() {
		const c = this.ctx();
		if (!c) return;
		const day = serviceDay(c.now, c.city.timezone);
		// Harbor work follows the day's timetable: seasonal boats post jobs only on days they sail.
		const idle = idleFerries(c.net, live.ferries, day);
		const boardKey = `${c.city.id}|${day}|${idle?.join(',') ?? '-'}`;
		if (boardKey !== this.boardKey) {
			this.boardKey = boardKey;
			this.board = dailyBoard(c.net, c.graph, day, { ferriesIdle: idle });
		}
		if (day !== this.day) {
			this.day = day;
			this.starter = this.atHome() ? starterContract(c.net, c.graph, day) : null;
			this.offers = this.atHome() ? mailOffers(c.net, c.graph, weekOf(day)) : [];
			this.bookingOffers = bookingOffers(c.net, c.graph, weekOf(day));
		}
		// Live and rescue jobs: exactly the ones the Dispatcher has on offer and will honour (it works them out
		// from the same trains and alerts once a minute).
		const onOffer = live.offers;
		this.rescues = (onOffer?.rescues ?? []).slice(0, this.state && unlocked(c.city, tierIn(this.state, c.city), 'rescue') ? 3 : 2);
		this.live = onOffer?.live ?? [];
		// Rush jobs open and close on the clock: look again whenever one might have changed.
		const rushKey = `${c.city.id}|${day}|${Math.floor(c.now / 60_000)}`;
		if (rushKey !== this.rushKey) {
			this.rushKey = rushKey;
			this.rush = rushJobs(c.net, c.graph, day, c.now);
		}
		const st = this.state;
		const key = st ? `${c.city.id}|${day}|${tierIn(st, c.city)}|${st.branches.map((b) => b.station).join(',')}|${st.served.length}` : '';
		if (st && key !== this.branchKey) {
			this.branchKey = key;
			this.branchJobs = branchContracts(c.net, c.graph, day, st);
		}
	}

	tick() {
		this.refreshBoard();
		if (!this.serverDriven) this.dispatch({ type: 'tick', vehicles: Object.values(live.vehicles), alerts: live.alerts });
		this.predict();
	}

	/**
	 * The server's copy of the company, with this device's actions it hasn't applied yet laid on top again,
	 * so a job just taken doesn't vanish while its answer is on the way. One the rules now refuse is dropped
	 * here (the server's answer will say why).
	 */
	adopt(state: GameState, pending: GameEvent[] = []) {
		const c = this.ctx();
		let s = state;
		if (c)
			for (const ev of pending) {
				try {
					s = settle(s, ev, c);
				} catch (e) {
					if (!(e instanceof GameError)) throw e;
				}
			}
		this.state = s;
		this.save(true);
	}

	dispatch(ev: GameEvent): boolean {
		const c = this.ctx();
		if (!c || !this.state) return false;
		// Actions name the city they were taken in, so the server plays them on that city's trains.
		if (ev.type !== 'tick' && ev.type !== 'catchup' && !ev.city && c.city.id !== this.state.city) ev = { ...ev, city: c.city.id };
		const before = logHead(this.state);
		try {
			this.state = settle($state.snapshot(this.state) as GameState, ev, c);
			this.message = '';
		} catch (e) {
			if (e instanceof GameError) {
				this.message = e.message;
				this.refusedAt = Date.now();
				return false;
			}
			throw e;
		}
		this.save(ev.type !== 'tick');
		this.notify(before);
		return true;
	}

	/** What an action would do, without doing it: the state after it, or null if it would be refused. */
	preview(ev: GameEvent): GameState | null {
		const c = this.ctx();
		if (!c || !this.state) return null;
		if (ev.type !== 'tick' && ev.type !== 'catchup' && !ev.city && c.city.id !== this.state.city) ev = { ...ev, city: c.city.id };
		try {
			return settle($state.snapshot(this.state) as GameState, ev, c);
		} catch (e) {
			if (e instanceof GameError) return null;
			throw e;
		}
	}

	accept(contract: Contract, option: RouteOption) {
		return this.dispatch({ type: 'accept', contract, option, alerts: live.alerts });
	}

	private saveTimer: ReturnType<typeof setTimeout> | null = null;
	/** Player actions save at once; ticks are batched to one write every 20 s. */
	save(now = false) {
		const write = () => {
			this.saveTimer = null;
			if (this.state) idbSet(SAVE_KEY, $state.snapshot(this.state)).catch(() => {});
		};
		if (now) {
			if (this.saveTimer) clearTimeout(this.saveTimer);
			write();
		} else if (!this.saveTimer) this.saveTimer = setTimeout(write, 20_000);
	}

	options(contract: Contract): RouteOption[] {
		const c = this.ctx();
		if (!c || !this.state) return [];
		return optionsForContract(this.state, c, contract, live.alerts);
	}

	/** A job's quickest standard trip today: minutes door to door and the tariff. */
	quickTrip(contract: Contract): { minutes: number; tariff: number } | null {
		const c = this.ctx();
		if (!c || !this.state) return null;
		return quickTrip(this.state, c, contract, live.alerts);
	}

	/** Extra minutes the job would get for trouble already on the lines, if taken now. */
	allowance(contract: Contract): Allowance | null {
		const c = this.ctx();
		if (!c || !this.state) return null;
		return disruptionAllowance(this.state, c, contract, live.alerts);
	}

	/** Why a job has no route (something to buy or earn, or trouble on the lines), and the way it would go. */
	noRoute(contract: Contract): NoRoute | null {
		const c = this.ctx();
		if (!c || !this.state) return null;
		return noRoute(this.state, c, contract, live.alerts);
	}

	/** What a job pays if taken now and delivered on time, as the engine will pay it (quotedPay); null before the network is in. */
	quotedPay(contract: Contract): number | null {
		const c = this.ctx();
		if (!c || !this.state) return null;
		return quotedPay(this.state, c, contract, { alerts: live.alerts });
	}

	/** A job as this company sees it: by its own quickest way, if quicker than the board's (engine forCompany). */
	forCompany(c: Contract): Contract {
		const x = this.ctx();
		return x && this.state ? forCompany(this.state, x, c) : c;
	}

	rerouteOptions(from: string, to: string, avoid: string[]): RouteOption[] {
		const c = this.ctx();
		if (!c || !this.state) return [];
		return routeOptionsFor(this.state, c, from, to, live.alerts).filter((o) => !o.legs.some((l) => avoid.includes(l.routeId)));
	}

	projection(sh: Shipment): Projection | null {
		// A messenger job is projected once picked up: on the train the player names, or by the timetable from
		// the platform until they do (track.ts). Before the pickup there is no clock to project.
		if (!this.state) return null;
		if (sh.carry && sh.carry.stage !== 'riding') return null;
		return projection(this.state, sh, Date.now(), live.vehicles, this.predicted);
	}

	conditions() {
		return conditions(Date.now(), live.alerts, city.pack.timezone);
	}

	weekProfit() {
		return this.state ? weekProfit(this.state, this.day) : 0;
	}

	/** Telegraph level 1+: ask the MBTA when each loaded train reaches the end of its leg. */
	private async predict() {
		const s = this.state;
		// Predictions come from the MBTA's API; other cities' trains carry their own estimates later.
		if (!s || !city.mbta || s.upgrades.telegraph < 1 || Date.now() - this.lastPredict < 30_000) return;
		this.lastPredict = Date.now();
		const next: Record<string, number> = {};
		for (const sh of s.shipments) {
			if (sh.status !== 'active') continue;
			for (const lot of sh.lots) {
				if (lot.state !== 'riding' || !lot.vehicleId || lot.vehicleId === 'cart') continue;
				const trip = live.vehicles[lot.vehicleId]?.tripId;
				const stop = lot.legs[lot.leg]?.to;
				if (!trip || !stop) continue;
				try {
					const doc = await get('/predictions', {
						'filter[trip]': trip,
						'filter[stop]': stop,
						'fields[prediction]': 'arrival_time,departure_time'
					});
					const t = doc.data[0]?.attributes.arrival_time ?? doc.data[0]?.attributes.departure_time;
					if (t) next[lot.id] = Date.parse(t);
				} catch {
					/* keep the estimate */
				}
			}
		}
		this.predicted = next;
	}

	/** Found a new company in the city the player chose. */
	found(home: string) {
		if (this.state) return;
		this.state = newGame(Date.now(), home);
		this.save(true);
		this.refreshBoard();
		this.dispatch({ type: 'catchup' });
	}

	/** Start over. Sent as an event so a company running on the Dispatcher starts over there too. */
	reset(home?: string) {
		if (!this.dispatch({ type: 'reset', home })) {
			this.state = newGame(Date.now(), home);
			this.save(true);
		}
	}

	/** System notifications for important telegraph messages while the app is in the background. */
	private notify(after: number) {
		if (!this.state || typeof Notification === 'undefined' || Notification.permission !== 'granted') return;
		if (!document.hidden) return;
		for (const m of logSince(this.state, after)) {
			if (notifies(m)) {
				navigator.serviceWorker?.ready
					.then((r) => r.showNotification('Stand Clear', { body: m.text, tag: m.shipment ?? 'bx' }))
					.catch(() => {});
			}
		}
	}

	/** Leaderboard hook: a compact, comparable summary of one service day's results. */
	daySummary(day = this.day) {
		const rows = this.state?.ledger.filter((l) => l.day === day && l.kind !== 'mail') ?? [];
		return {
			day,
			engine: ENGINE_VERSION,
			board: rows.filter((r) => r.contractId.startsWith(day + '#')).length,
			delivered: rows.length,
			onTime: rows.filter((r) => r.onTime).length,
			profit: rows.reduce((s, r) => s + r.payout - r.tariff, 0),
			contracts: rows.map((r) => ({ id: r.contractId, minutes: r.minutes, onTime: r.onTime, payout: r.payout, tariff: r.tariff }))
		};
	}

	/** Leaderboard hook: the week's total, keyed by the Monday of the service week. */
	weekSummary(day = this.day) {
		return { week: weekOf(day), engine: ENGINE_VERSION, profit: this.weekProfit(), tier: this.state ? homeTier(this.state) : 0, charter: this.state ? homeOf(this.state).ladder[homeTier(this.state)].id : undefined };
	}
}

export const game = new Game();
