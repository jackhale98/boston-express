// Keeps the company in step with the Dispatcher so cargo keeps moving while the app is closed.
// The server copy is authoritative: player actions are sent as events and the result is adopted;
// on open and every minute the app pulls the server copy, which the Dispatcher has been ticking.
import { game } from './game/store.svelte';
import type { GameEvent, GameState } from './game/engine';
import { passport } from './passport.svelte';
import { getSave, postEvents, putSave, server, SERVER_URL, setPlayer, type Player } from './dispatcher.svelte';
import type { Book } from './book';
import { PLAYER_EVENTS } from './game/engine/verify.ts';

const SYNC_KEY = 'bx.sync';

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

const book = () => passport.stamps;

function adopt(rev: number, state: GameState | null, remoteBook?: Book) {
	passport.merge(remoteBook);
	if (!state) return;
	server.rev = rev;
	game.state = state;
	game.save(true);
	sync.at = Date.now();
}

let flushPending = false;

async function flush() {
	if (flushing || (!queue.length && !flushPending)) return;
	flushPending = false;
	flushing = true;
	const events = queue.splice(0);
	try {
		const r = await postEvents<GameState, GameEvent>(events, stamps(), book());
		adopt(r.rev, r.state, r.book);
		sync.error = r.errors?.length ? r.errors.join(' ') : '';
		// The server turned something down (a job it couldn't plan the same way): it has already gone from
		// the office, so say why where the player is looking, as for any other refusal.
		if (r.errors?.length) {
			game.message = r.errors.join(' ');
			game.refusedAt = Date.now();
		}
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
		if (r.state && r.rev !== server.rev) adopt(r.rev, r.state, r.book);
		sync.at = Date.now(); // checked, even when nothing changed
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
			const r = await putSave(game.state, stamps(), null, book());
			server.rev = r.rev;
		} else {
			adopt(remote.rev, remote.state, remote.book);
		}
	} catch (e) {
		sync.error = (e as Error).message;
	}

	// A stamp collected here goes up with the next sync, so the other devices see it.
	passport.onstamp = () => {
		if (flushTimer) clearTimeout(flushTimer);
		flushTimer = setTimeout(flush, 300);
		flushPending = true;
	};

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

/**
 * Join an existing company on this device (after a passkey sign-in or a link code).
 * The company on this device is replaced by the joined one; ticket-book stamps from both are kept.
 */
export async function joinCompany(p: Player): Promise<void> {
	setPlayer(p);
	localStorage.setItem(SYNC_KEY, '1');
	const remote = await getSave<GameState>();
	if (remote.state) adopt(remote.rev, remote.state, remote.book);
	await startSync();
	// Send this device's stamps up so the other devices get them too.
	flushPending = true;
	await flush();
}
