// Keeps the company in step with the Dispatcher so cargo keeps moving while the app is closed.
// The server copy is authoritative: player actions are sent as events and the result is adopted;
// on open and every minute the app pulls the server copy, which the Dispatcher has been ticking.
import { game } from './game/store.svelte';
import type { GameEvent, GameState } from './game/engine';
import { passport } from './passport.svelte';
import { getSave, postEvents, putSave, server, SERVER_URL } from './dispatcher.svelte';

const SYNC_KEY = 'bx.sync';
const PLAYER_EVENTS = new Set(['accept', 'buy', 'reroute']);

export const sync = $state({ on: false, at: 0, error: '' });

export function syncWanted(): boolean {
	try {
		return Boolean(SERVER_URL) && localStorage.getItem(SYNC_KEY) === '1';
	} catch {
		return false;
	}
}

let started = false;
let queue: GameEvent[] = [];
let flushing = false;
let flushTimer: ReturnType<typeof setTimeout> | null = null;

const stamps = () => Object.keys(passport.stamps);

function adopt(rev: number, state: GameState | null) {
	if (!state) return;
	server.rev = rev;
	game.state = state;
	game.save(true);
	sync.at = Date.now();
}

async function flush() {
	if (flushing || !queue.length) return;
	flushing = true;
	const events = queue.splice(0);
	try {
		const r = await postEvents<GameState, GameEvent>(events, stamps());
		adopt(r.rev, r.state);
		sync.error = r.errors?.length ? r.errors.join(' ') : '';
	} catch (e) {
		queue.unshift(...events);
		sync.error = (e as Error).message;
	} finally {
		flushing = false;
	}
}

async function pull() {
	if (flushing || queue.length || document.hidden) return;
	try {
		const r = await getSave<GameState>();
		if (r.state && r.rev !== server.rev) adopt(r.rev, r.state);
		sync.error = '';
	} catch (e) {
		sync.error = (e as Error).message;
	}
}

/** Start syncing (idempotent). Call after `game.init()`; only does anything when the player opted in. */
export async function startSync(): Promise<void> {
	if (!syncWanted() || !game.state) return;
	sync.on = true;
	if (started) return;
	started = true;

	// Player actions still apply instantly on the device, and are also sent to the server.
	const local = game.dispatch.bind(game);
	game.dispatch = (ev: GameEvent) => {
		const ok = local(ev);
		if (ok && sync.on && PLAYER_EVENTS.has(ev.type)) {
			queue.push(ev);
			if (flushTimer) clearTimeout(flushTimer);
			flushTimer = setTimeout(flush, 300);
		}
		return ok;
	};

	try {
		const remote = await getSave<GameState>();
		if (!remote.state) {
			const r = await putSave(game.state, stamps(), null);
			server.rev = r.rev;
		} else {
			adopt(remote.rev, remote.state);
		}
	} catch (e) {
		sync.error = (e as Error).message;
	}

	setInterval(pull, 60_000);
	document.addEventListener('visibilitychange', () => !document.hidden && pull());
}

/** Opt in from Settings: upload this device's company and keep it running on the server. */
export async function enableSync(): Promise<void> {
	localStorage.setItem(SYNC_KEY, '1');
	await startSync();
}

export function disableSync(): void {
	localStorage.removeItem(SYNC_KEY);
	sync.on = false;
	queue = [];
}
