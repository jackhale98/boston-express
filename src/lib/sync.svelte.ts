// Keeps the company in step with the Dispatcher, which runs it: cargo moves there, the app shows the
// server's copy. Player actions apply on the device at once (so the app answers instantly) and go into an
// outbox kept on the device, numbered, until the server has applied them. The server skips a number it has
// already done, so an action resent after a lost answer never happens twice. Whenever the server's copy comes
// back, any actions still waiting are laid on top of it again, so nothing the player did disappears from screen.
import { delMany as idbDel, get as idbGet, set as idbSet } from 'idb-keyval';
import { updated } from '$app/state';
import { game } from './game/store.svelte';
import type { GameEvent, GameState } from './game/engine';
import { passport } from './passport.svelte';
import { deleteAccount, dropPush, ensurePlayer, forgetPlayer, Forgotten, getSave, Gone, NoCompany, postEvents, putSave, server, SERVER_URL, setPlayer, whenGone, type GoneWhy, type Player } from './dispatcher.svelte';
import type { Book } from './book';
import { PLAYER_EVENTS } from './game/engine/verify.ts';
import { live } from './live.svelte';
import { CYCLE_MS, pullDue, pullEvery } from './cadence';

const SYNC_KEY = 'bx.sync';
const OUTBOX_KEY = 'bx.outbox';
/** Most actions sent in one request; the server takes up to 100. */
const BATCH = 50;
/** The rules this app was built with (scripts/rules-print.sh); the server says which it runs. */
const RULES = ((import.meta.env.VITE_RULES as string | undefined) ?? '').trim();

export const sync = $state({ on: false, at: 0, error: '', waiting: 0 });

/**
 * Whether the company runs on the Dispatcher: yes wherever there is one, the game's own rules and live jobs
 * being the server's, unless the player has said to stop on this device.
 */
export function syncWanted(): boolean {
	try {
		return Boolean(SERVER_URL) && localStorage.getItem(SYNC_KEY) !== '0';
	} catch {
		return false;
	}
}

/** Actions waiting for the server, numbered per device. The device id lives with them, so the two are never lost apart. */
interface Outbox {
	device: string;
	seq: number;
	pending: { seq: number; ev: GameEvent }[];
}

const newDevice = () => (typeof crypto !== 'undefined' && 'randomUUID' in crypto ? crypto.randomUUID() : `d${Date.now()}${Math.random().toString(36).slice(2)}`);

/** The company has left this device: nothing more is sent or kept. */
let left = false;
let box: Outbox = { device: '', seq: 0, pending: [] };
let boxLoaded = false;
async function loadBox() {
	if (boxLoaded) return;
	boxLoaded = true;
	const saved = (await idbGet(OUTBOX_KEY).catch(() => null)) as Outbox | null;
	box = saved && saved.device && Array.isArray(saved.pending) ? saved : { device: newDevice(), seq: 0, pending: [] };
	sync.waiting = box.pending.length;
}
function saveBox() {
	sync.waiting = box.pending.length;
	if (left) return Promise.resolve();
	return idbSet(OUTBOX_KEY, { device: box.device, seq: box.seq, pending: box.pending.map((p) => ({ seq: p.seq, ev: JSON.parse(JSON.stringify(p.ev)) })) }).catch(() => {});
}

let started = false;
let flushing = false;
let flushAgain = false;
let flushTimer: ReturnType<typeof setTimeout> | null = null;
let failures = 0;
/** Bumped by every action: a pull that started before one is out of date when it answers. */
let actions = 0;
/** When the company was last pulled, and when /live last looked (pulls ride on its cycle: cadence.ts). */
let lastPull = 0;
let lastCycle = 0;
/** When anything last happened: an action or a touch, a change from the server, the app coming into view. */
let stirred = Date.now();
const stir = () => {
	stirred = Date.now();
};

/** Pull if one is due in this scene (cadence.ts). */
function maybePull() {
	const cargo = !!game.state?.shipments.some((x) => x.status === 'active');
	const every = pullEvery({ visible: !document.hidden, cargo, quietMs: Date.now() - stirred });
	if (pullDue(lastPull, Date.now(), every)) pull();
}

const stamps = () => Object.keys(passport.stamps);
const book = () => passport.stamps;

function schedule(ms: number) {
	if (flushTimer) clearTimeout(flushTimer);
	flushTimer = setTimeout(() => {
		flushTimer = null;
		flush();
	}, ms);
}

/** Take the server's copy, with any actions still waiting laid on top of it. */
function adopt(rev: number, state: GameState | null, remoteBook?: Book) {
	passport.merge(remoteBook);
	if (!state) return;
	server.rev = rev;
	game.adopt(
		state,
		box.pending.map((p) => p.ev)
	);
	sync.at = Date.now();
}

/** The server runs other rules than this app: load the newer app if there is one (once per version). */
async function checkRules(theirs: string | undefined) {
	if (!theirs || !RULES || theirs === RULES) return;
	try {
		if (sessionStorage.getItem('bx.rules') === theirs) return;
		sessionStorage.setItem('bx.rules', theirs);
		if (await updated.check()) location.reload();
	} catch {
		/* keep going on this version */
	}
}

let flushPending = false;

/**
 * The server has no company for this device: a new one, one whose first upload failed (no signal, or too many sign-ups
 * from one place), or one cleared after long disuse. The copy here goes up at the next flush, and until it has the
 * company plays on this device alone, so its cargo moves meanwhile.
 */
let uploadDue = false;
function needsUpload() {
	uploadDue = true;
	game.serverDriven = false;
}

/** This device's copy goes up, with every action so far already in it; the server runs the company from here. */
async function upload(): Promise<void> {
	await ensurePlayer();
	if (!game.state || left) return;
	// The copy and the number of its last action, taken together: the server notes the number, so if this answer is lost
	// it still knows which of the actions waiting it already holds.
	const seq = box.seq;
	const r = await putSave<GameState>(game.state, stamps(), null, book(), { device: box.device, seq });
	if (left) return;
	uploadDue = false;
	game.serverDriven = sync.on;
	// It had the company already (an earlier upload whose answer was lost): the actions waiting go to it as usual.
	if (!r.conflict) box.pending = box.pending.filter((p) => p.seq > seq);
	await saveBox();
	adopt(r.rev, r.state, r.book);
}

async function flush() {
	if (flushing) {
		flushAgain = true;
		return;
	}
	if (left || !sync.on || (!box.pending.length && !flushPending && !uploadDue)) return;
	flushPending = false;
	flushing = true;
	let retryIn = 0;
	try {
		if (!server.player) needsUpload();
		if (uploadDue) {
			await upload();
			failures = 0;
			sync.error = '';
			return;
		}
		const batch = box.pending.slice(0, BATCH);
		const r = await postEvents<GameState>(box.device, batch, stamps(), book());
		// Done: everything up to the number the server reports (an old server reports none: all of this batch).
		const done = typeof r.applied === 'number' ? r.applied : (batch.at(-1)?.seq ?? 0);
		box.pending = box.pending.filter((p) => p.seq > done);
		await saveBox();
		adopt(r.rev, r.state, r.book);
		failures = 0;
		sync.error = r.errors?.length ? r.errors.join(' ') : '';
		// The server turned something down: it has already gone from the office, so say why where the player is looking.
		if (r.errors?.length) {
			game.message = r.errors.join(' ');
			game.refusedAt = Date.now();
		}
		checkRules(r.rules);
	} catch (e) {
		if (e instanceof Forgotten) forgetPlayer();
		if (e instanceof Forgotten || e instanceof NoCompany) needsUpload();
		else sync.error = (e as Error).message;
		// Offline or the server is busy: try again, waiting longer each time (up to a minute).
		failures++;
		retryIn = Math.min(60_000, 2000 * 2 ** Math.min(5, failures - 1));
	} finally {
		flushing = false;
		if (retryIn) schedule(retryIn);
		else if (box.pending.length || flushAgain) {
			flushAgain = false;
			schedule(0);
		}
	}
}

async function pull() {
	if (!sync.on || flushing || uploadDue || box.pending.length || document.hidden) return;
	lastPull = Date.now();
	const at = actions;
	try {
		const r = await getSave<GameState>(server.rev || undefined);
		// Something was done meanwhile: its own answer brings the newer copy.
		if (at !== actions || flushing || box.pending.length) return;
		sync.at = Date.now(); // checked, even when nothing changed
		sync.error = '';
		if (!r.unchanged && !r.state) {
			needsUpload();
			schedule(0);
		}
		if (!r.unchanged && r.state && r.rev > server.rev) {
			adopt(r.rev, r.state, r.book);
			stir();
		}
		checkRules(r.rules);
	} catch (e) {
		if (e instanceof Forgotten) {
			forgetPlayer();
			needsUpload();
			schedule(0);
		} else sync.error = (e as Error).message;
	}
}

/** Start syncing (idempotent). Call after `game.init()`; only does anything when the player opted in. */
export async function startSync(): Promise<void> {
	if (!syncWanted() || !game.state) return;
	sync.on = true;
	game.serverDriven = !uploadDue;
	if (started) {
		if (uploadDue) schedule(0);
		return;
	}
	started = true;
	await loadBox();

	// Player actions apply on the device at once and go into the outbox for the server.
	const local = game.dispatch.bind(game);
	game.dispatch = (ev: GameEvent) => {
		const ok = local(ev);
		if (ok && sync.on && PLAYER_EVENTS.has(ev.type)) {
			stir();
			actions++;
			box.seq++;
			box.pending.push({ seq: box.seq, ev: JSON.parse(JSON.stringify(ev)) });
			saveBox();
			schedule(300);
		}
		return ok;
	};

	try {
		if (box.pending.length || !server.player) {
			// Actions left from last time (the app was closed or offline): send them first; the answer brings the company.
			// And a company the server has never heard of goes up as it is.
			if (!server.player) needsUpload();
			await flush();
		} else {
			const remote = await getSave<GameState>();
			if (!remote.state) {
				needsUpload();
				await flush();
			} else {
				adopt(remote.rev, remote.state, remote.book);
			}
			checkRules(remote.rules);
		}
	} catch (e) {
		if (e instanceof Forgotten) {
			forgetPlayer();
			needsUpload();
			await flush();
		} else sync.error = (e as Error).message;
	}

	// A stamp collected here goes up with the next sync, so the other devices see it.
	passport.onstamp = () => {
		flushPending = true;
		schedule(300);
	};

	// Pulls ride on /live's cycle, so the radio wakes once for both. Should /live not be looking (it waits two
	// minutes overnight, or isn't running), a slow timer of our own keeps them coming.
	live.onCycle(() => {
		lastCycle = Date.now();
		maybePull();
	});
	setInterval(() => {
		if (Date.now() - lastCycle > CYCLE_MS + 5_000) maybePull();
	}, 5_000);
	for (const type of ['pointerdown', 'keydown'] as const) addEventListener(type, stir, { passive: true, capture: true });
	document.addEventListener('visibilitychange', () => {
		if (document.hidden) return;
		stir();
		if (box.pending.length || uploadDue) schedule(0);
		else pull();
	});
	addEventListener('online', () => (box.pending.length || uploadDue) && schedule(0));
}

/** Opt in from Settings: upload this device's company and keep it running on the server. */
export async function enableSync(): Promise<void> {
	localStorage.setItem(SYNC_KEY, '1');
	await startSync();
}

export function disableSync(): void {
	localStorage.setItem(SYNC_KEY, '0');
	sync.on = false;
	game.serverDriven = false;
	box = { ...box, pending: [] };
	saveBox();
}

/**
 * Join an existing company on this device (after a passkey sign-in or a link code).
 * The company on this device is replaced by the joined one; ticket-book stamps from both are kept.
 */
export async function joinCompany(p: Player): Promise<void> {
	setPlayer(p);
	localStorage.setItem(SYNC_KEY, '1');
	await loadBox();
	// Actions waiting for the old company mean nothing to this one, nor does its upload.
	box = { ...box, pending: [] };
	uploadDue = false;
	await saveBox();
	const remote = await getSave<GameState>();
	if (remote.state) adopt(remote.rev, remote.state, remote.book);
	await startSync();
	// Send this device's stamps up so the other devices get them too.
	flushPending = true;
	await flush();
}

/** Preferences of the device rather than the company: they stay when a company leaves it. */
const DEVICE_KEYS = ['bx.theme', 'bx.music', 'bx.sound', 'bx.city', 'bx.oldmap', 'bx.still'];
/** Why this device has no company any more, for the page that opens next (FoundCompany.svelte). */
export const LEFT_KEY = 'bx.left';

/**
 * Clear the company from this device: the save, the actions waiting, the stamps, the key and everything else kept
 * for it. The app then opens afresh, with no company.
 */
export async function leaveCompany(why: GoneWhy | 'deleted-here'): Promise<void> {
	if (left) return;
	left = true;
	sync.on = false;
	game.closed = passport.closed = true;
	box = { ...box, pending: [] };
	await Promise.race([dropPush(), new Promise((done) => setTimeout(done, 2000))]);
	await idbDel(['bx.game', OUTBOX_KEY]).catch(() => {});
	try {
		for (const k of Object.keys(localStorage)) if (k.startsWith('bx.') && !DEVICE_KEYS.includes(k)) localStorage.removeItem(k);
		// The app itself opens next, not the front page (app.html).
		localStorage.setItem('bx.welcomed', '1');
		sessionStorage.setItem(LEFT_KEY, why);
	} catch {
		/* storage blocked: nothing was kept there */
	}
	location.replace('#/');
	location.reload();
}
whenGone((why) => void leaveCompany(why));

/** Delete the company and its stamps for good: from the server first, then from this device. */
export async function deleteEverything(): Promise<void> {
	if (SERVER_URL && server.player) {
		try {
			await deleteAccount();
		} catch (e) {
			// Gone already: this device is being cleared. Not known to the server: only this device has it.
			if (e instanceof Gone) return;
			if (!(e instanceof Forgotten)) throw e;
		}
	}
	await leaveCompany('deleted-here');
}
