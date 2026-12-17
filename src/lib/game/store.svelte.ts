// Wires the pure engine to live data, persistence and notifications.
import { get as idbGet, set as idbSet } from 'idb-keyval';
import { live } from '../live.svelte';
import { network } from '../network.svelte';
import { passport } from '../passport.svelte';
import { dailyBoard, rescueContracts, serviceDay } from './contracts';
import { ENGINE_VERSION, GameError, newGame, routeOptionsFor, settle, type Contract, type Ctx, type GameEvent, type GameState, type RouteOption } from './engine';
import { buildGraph, type Graph } from './routing';

const SAVE_KEY = 'bx.game';

class Game {
	state = $state<GameState | null>(null);
	board = $state<Contract[]>([]);
	rescues = $state<Contract[]>([]);
	day = $state('');
	message = $state('');
	private graph: Graph | null = null;
	private graphFor = 0;
	private started = false;

	private ctx(): Ctx | null {
		const net = network.net;
		if (!net) return null;
		if (!this.graph || this.graphFor !== net.fetchedAt) {
			this.graph = buildGraph(net);
			this.graphFor = net.fetchedAt;
		}
		return { net, graph: this.graph, now: Date.now(), stamps: new Set(Object.keys(passport.stamps)) };
	}

	async init() {
		if (this.started) return;
		this.started = true;
		const saved = (await idbGet(SAVE_KEY).catch(() => null)) as GameState | null;
		this.state = saved && saved.v === ENGINE_VERSION ? saved : newGame(Date.now());
		live.onUpdate(() => this.tick());
		document.addEventListener('visibilitychange', () => document.hidden && this.save(true));
		this.refreshBoard();
		this.dispatch({ type: 'catchup' });
	}

	refreshBoard() {
		const c = this.ctx();
		if (!c) return;
		const day = serviceDay(c.now);
		if (day !== this.day) {
			this.day = day;
			this.board = dailyBoard(c.net, c.graph, day);
		}
		this.rescues = rescueContracts(c.net, c.graph, day, live.alerts);
	}

	tick() {
		this.refreshBoard();
		this.dispatch({
			type: 'tick',
			vehicles: Object.values(live.vehicles),
			alerts: live.alerts
		});
	}

	dispatch(ev: GameEvent): boolean {
		const c = this.ctx();
		if (!c || !this.state) return false;
		const before = this.state.log[0]?.t ?? 0;
		try {
			this.state = settle($state.snapshot(this.state) as GameState, ev, c);
			this.message = '';
		} catch (e) {
			if (e instanceof GameError) {
				this.message = e.message;
				return false;
			}
			throw e;
		}
		this.save(ev.type !== 'tick');
		this.notify(before);
		return true;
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
		return routeOptionsFor(this.state, c, contract.from, contract.to, live.alerts, contract.kind);
	}

	/** Preview of where a stranded shipment's waiting cargo would go if we avoid the given lines. */
	rerouteOptions(from: string, to: string, avoid: string[]): RouteOption[] {
		const c = this.ctx();
		if (!c || !this.state) return [];
		return routeOptionsFor(this.state, c, from, to, live.alerts).filter((o) => !o.legs.some((l) => avoid.includes(l.routeId)));
	}

	reset() {
		this.state = newGame(Date.now());
		idbSet(SAVE_KEY, $state.snapshot(this.state)).catch(() => {});
	}

	/** System notifications for important telegraph messages while the app is in the background. */
	private notify(since: number) {
		if (!this.state || typeof Notification === 'undefined' || Notification.permission !== 'granted') return;
		if (!document.hidden) return;
		for (const m of this.state.log) {
			if (m.t <= since) break;
			if (m.kind === 'bad' || m.kind === 'good') {
				navigator.serviceWorker?.ready
					.then((r) => r.showNotification('Boston Express Co.', { body: m.text, tag: m.shipment ?? 'bx' }))
					.catch(() => {});
			}
		}
	}

	/** Leaderboard hook: a compact, comparable summary of one service day's results. */
	daySummary(day = this.day) {
		const rows = this.state?.ledger.filter((l) => l.day === day) ?? [];
		return {
			day,
			engine: ENGINE_VERSION,
			delivered: rows.length,
			onTime: rows.filter((r) => r.onTime).length,
			profit: rows.reduce((s, r) => s + r.payout - r.tariff, 0),
			contracts: rows.map((r) => ({ id: r.contractId, minutes: r.minutes, onTime: r.onTime }))
		};
	}
}

export const game = new Game();
