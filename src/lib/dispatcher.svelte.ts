// Client for Stand Clear's Dispatcher (Cloudflare Worker). Everything here is optional:
// with no VITE_SERVER_URL the app runs entirely on the device, as before.
import { startAuthentication, startRegistration } from '@simplewebauthn/browser';
import { alone } from './alone';
import type { Book } from './book';
import type { LiveSnapshot } from './feed';
import { LiveClient } from './livepoll';

export const SERVER_URL = ((import.meta.env.VITE_SERVER_URL as string | undefined) ?? '').replace(/\/$/, '');

const PLAYER_KEY = 'bx.player';

export interface Player {
	id: string;
	secret: string;
}

function readPlayer(): Player | null {
	try {
		return JSON.parse(localStorage.getItem(PLAYER_KEY) ?? 'null');
	} catch {
		return null;
	}
}

class ServerState {
	player = $state<Player | null>(typeof localStorage !== 'undefined' ? readPlayer() : null);
	/** Revision of the server copy of the save that this device last saw. */
	rev = $state(0);
	pushOn = $state(false);
	error = $state('');
	busy = $state(false);
}
export const server = new ServerState();

/**
 * How far this device's clock is from the server's (ms to add to Date.now()), from the server's replies. The
 * game runs on the server's clock, so a phone set a few minutes wrong still sees the same service day,
 * rush hours and time limits as the server.
 */
export const clock = $state({ offset: 0 });
export const serverNow = () => Date.now() + clock.offset;
function readClock(res: Response, sentAt: number) {
	const d = Date.parse(res.headers.get('date') ?? '');
	if (!Number.isFinite(d)) return;
	// The Date header counts whole seconds: halfway through the round trip, and only a real gap moves the clock.
	const off = d + 500 - (sentAt + Date.now()) / 2;
	if (Math.abs(off - clock.offset) > 2000) clock.offset = Math.abs(off) < 2000 ? 0 : Math.round(off);
}

const liveClients = new Map<string, LiveClient>();

/**
 * A city's live snapshot (livepoll.ts): null when it is the one already given (`fresh` asks for it anyway),
 * and when the Dispatcher looks next, by its clock.
 */
export async function fetchLive(cityId = 'boston', fresh = false): Promise<{ snap: LiveSnapshot | null; next: number | null }> {
	let c = liveClients.get(cityId);
	if (!c) liveClients.set(cityId, (c = new LiveClient(SERVER_URL, cityId, undefined, readClock)));
	const snap = await c.get(fresh);
	return { snap, next: c.next };
}

/** How the trains really ran in a city, measured from the recorded trips (src/lib/game/delays.ts). */
export async function fetchStats(cityId = 'boston'): Promise<unknown> {
	const res = await fetch(`${SERVER_URL}/stats${cityId === 'boston' ? '' : `?city=${encodeURIComponent(cityId)}`}`);
	if (!res.ok) throw new Error(`Dispatcher ${res.status}`);
	return res.json();
}

/** The server no longer knows this device's company (cleared after long disuse): it can put its own copy up again. */
export class Forgotten extends Error {}

/** The server knows this device but holds no company for it: the first upload never got there. */
export class NoCompany extends Error {}

/** Why a device's key no longer works, for good: its player deleted the company, or signed this device out of it. */
export type GoneWhy = 'deleted' | 'signed-out';
export class Gone extends Error {
	constructor(
		message: string,
		readonly why: GoneWhy
	) {
		super(message);
	}
}
/** What to do when that happens (sync.svelte.ts clears the device). */
let onGone: ((why: GoneWhy) => void) | null = null;
export const whenGone = (f: (why: GoneWhy) => void) => void (onGone = f);

/**
 * Has another tab signed this device up, joined another company or left this one? 'new': this tab had no company yet and
 * now has that one. 'other': the company here is no longer the device's, and this tab must start again.
 */
export function playerElsewhere(): 'new' | 'other' | null {
	let kept: Player | null;
	try {
		kept = JSON.parse(localStorage.getItem(PLAYER_KEY) ?? 'null');
	} catch {
		return null; // no storage: nothing to go by
	}
	const mine = server.player;
	if (!mine && !kept) return null;
	if (mine && kept?.id !== mine.id) return 'other';
	// The same company, perhaps signed in afresh.
	if (kept!.secret !== mine?.secret) server.player = kept;
	return mine ? null : 'new';
}

/** Forget this device's credentials, so the next call registers it afresh. */
export function forgetPlayer() {
	// Another tab has been through this already, and signed up again: go on with that.
	if (server.player && playerElsewhere() === 'other' && readPlayer()) {
		server.player = readPlayer();
		return;
	}
	server.player = null;
	try {
		localStorage.removeItem(PLAYER_KEY);
	} catch {
		/* private mode */
	}
}

async function call<T>(path: string, init: RequestInit = {}): Promise<T> {
	const headers = new Headers(init.headers);
	const as = server.player;
	if (as) headers.set('authorization', `Bearer ${as.id}.${as.secret}`);
	if (init.body && !headers.has('content-type')) headers.set('content-type', 'application/json');
	const sentAt = Date.now();
	const res = await fetch(`${SERVER_URL}${path}`, { ...init, headers });
	readClock(res, sentAt);
	if (!res.ok && res.status !== 409) {
		const text = await res.text().catch(() => '');
		let msg = text;
		let code: unknown;
		try {
			({ error: msg = text, code } = JSON.parse(text));
		} catch {
			/* not JSON */
		}
		if (res.status === 401 && msg === 'Unknown player') throw new Forgotten(msg);
		// (The words, for a server from before the code.)
		if (code === 'no-company' || (res.status === 404 && msg === 'Upload your company first')) throw new NoCompany(msg);
		if (code === 'deleted' || code === 'signed-out') {
			// An answer about a company this device has since left (it joined another) says nothing of the one it has.
			if (as && as.secret === server.player?.secret) onGone?.(code);
			throw new Gone(msg, code);
		}
		throw new Error(res.status >= 500 ? `The Dispatcher couldn’t answer (${res.status}). Try again in a minute.` : msg || `Dispatcher ${res.status}`);
	}
	return res.json() as Promise<T>;
}

/** Register this device as a player (once). The secret never leaves this device except to the server. */
export async function ensurePlayer(): Promise<Player> {
	if (server.player) return server.player;
	// One tab at a time, and only if none has done it meanwhile: two would found two companies.
	return alone('bx.signup', async () => {
		if (server.player || playerElsewhere() === 'new') return server.player!;
		const p = await call<Player>('/players', { method: 'POST' });
		localStorage.setItem(PLAYER_KEY, JSON.stringify(p));
		server.player = p;
		return p;
	});
}

export interface SaveResponse<S> {
	rev: number;
	state: S | null;
	book?: Book;
	conflict?: boolean;
	/** Asked with `since`: the server's copy is still that revision. */
	unchanged?: boolean;
	/** The rules the server runs (scripts/rules-print.sh). */
	rules?: string;
}

/** Use credentials for an existing company (from a passkey or a link code) on this device. */
export function setPlayer(p: Player) {
	localStorage.setItem(PLAYER_KEY, JSON.stringify(p));
	server.player = p;
	server.rev = 0;
}

/**
 * Upload the whole save. With `baseRev` the server refuses (409) if its copy moved on meanwhile. `done` is this device's
 * last action already in it, which the server then won't apply again.
 */
export async function putSave<S>(state: S, stamps: string[], baseRev: number | null, book?: Book, done?: { device: string; seq: number }): Promise<SaveResponse<S>> {
	await ensurePlayer();
	const r = await call<SaveResponse<S>>('/save', {
		method: 'PUT',
		body: JSON.stringify({ state, stamps, book, baseRev, ...done })
	});
	server.rev = r.rev;
	return r;
}

/** The company; with `since` (the revision this device has), only whether it changed. */
export async function getSave<S>(since?: number): Promise<SaveResponse<S>> {
	await ensurePlayer();
	return call<SaveResponse<S>>(since ? `/save?since=${since}` : '/save');
}

/**
 * Apply this device's numbered actions on the server copy (it is authoritative while the company is synced).
 * `applied` is the last number the server has dealt with; anything after it is still to send.
 */
export async function postEvents<S>(
	device: string,
	events: { seq: number; ev: unknown }[],
	stamps: string[],
	book?: Book
): Promise<SaveResponse<S> & { errors?: string[]; applied?: number }> {
	await ensurePlayer();
	// The actions and their numbers side by side, so a server from before numbering still reads the actions.
	return call<SaveResponse<S> & { errors?: string[]; applied?: number }>('/events', {
		method: 'POST',
		body: JSON.stringify({ device, events: events.map((e) => e.ev), seqs: events.map((e) => e.seq), stamps, book })
	});
}

function b64urlToBytes(s: string): Uint8Array<ArrayBuffer> {
	const b = atob(s.replace(/-/g, '+').replace(/_/g, '/') + '==='.slice((s.length + 3) % 4));
	const out = new Uint8Array(b.length);
	for (let i = 0; i < b.length; i++) out[i] = b.charCodeAt(i);
	return out;
}

/** Ask for notification permission (must be called from a tap) and register this device for Web Push. */
export async function enablePush(): Promise<void> {
	if (!('serviceWorker' in navigator) || !('PushManager' in window)) {
		throw new Error('This browser can’t receive notifications. On iPhone, add the app to your Home Screen first.');
	}
	const perm = await Notification.requestPermission();
	if (perm !== 'granted') throw new Error('Notifications were not allowed.');
	await ensurePlayer();
	const { key } = await call<{ key: string }>('/push/key');
	const reg = await navigator.serviceWorker.ready;
	const sub =
		(await reg.pushManager.getSubscription()) ??
		(await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: b64urlToBytes(key) }));
	await call('/push/subscribe', { method: 'POST', body: JSON.stringify(sub.toJSON()) });
	server.pushOn = true;
}

/** Ask the Dispatcher to send a test notification to this company's devices; reports what each push service said. */
export async function testPush(): Promise<{ configured: boolean; devices: number; results: { status: number; error?: string }[] }> {
	return call('/push/test', { method: 'POST' });
}

export async function disablePush(): Promise<void> {
	const reg = await navigator.serviceWorker.ready;
	const sub = await reg.pushManager.getSubscription();
	if (sub) {
		await call('/push/subscribe', { method: 'DELETE', body: JSON.stringify({ endpoint: sub.endpoint }) }).catch(() => {});
		await sub.unsubscribe();
	}
	server.pushOn = false;
}

export async function refreshPushState(): Promise<void> {
	try {
		const reg = await navigator.serviceWorker?.ready;
		server.pushOn = Boolean(await reg?.pushManager?.getSubscription());
	} catch {
		server.pushOn = false;
	}
}

// ---------- the company on more than one device ----------

export interface AccountSummary {
	passkeys: number;
	devices: number;
}

export const passkeysSupported = () => typeof window !== 'undefined' && 'PublicKeyCredential' in window;

export async function accountSummary(): Promise<AccountSummary> {
	return call<AccountSummary>('/account');
}

/** Save a passkey for this company in the device's password manager (call from a tap). */
export async function addPasskey(): Promise<AccountSummary & { synced: boolean }> {
	await ensurePlayer();
	const optionsJSON = await call<Parameters<typeof startRegistration>[0]['optionsJSON']>('/passkeys/register/options', { method: 'POST', body: '{}' });
	const response = await startRegistration({ optionsJSON });
	return call('/passkeys/register/verify', { method: 'POST', body: JSON.stringify({ response }) });
}

/** Sign in with a passkey saved on another device; returns this device's own credentials. */
export async function passkeySignIn(): Promise<Player> {
	const optionsJSON = await call<Parameters<typeof startAuthentication>[0]['optionsJSON']>('/passkeys/login/options', { method: 'POST', body: '{}' });
	const response = await startAuthentication({ optionsJSON });
	return call<Player>('/passkeys/login/verify', { method: 'POST', body: JSON.stringify({ response }) });
}

/** This browser's push subscription, without waiting for a service worker that may never come. */
async function pushSubscription(): Promise<PushSubscription | null> {
	try {
		return (await (await navigator.serviceWorker?.getRegistration())?.pushManager?.getSubscription()) ?? null;
	} catch {
		return null;
	}
}

/** Sign every other device out of this company, and with `passkeys` remove the saved passkeys. */
export async function signOutOthers(passkeys: boolean): Promise<AccountSummary> {
	const endpoint = (await pushSubscription())?.endpoint;
	return call<AccountSummary>('/devices/sign-out', { method: 'POST', body: JSON.stringify({ endpoint, passkeys }) });
}

/** Delete this company from the server: its save, stamps, passkeys, devices and copies. */
export async function deleteAccount(): Promise<void> {
	await call('/account', { method: 'DELETE' });
}

/** Stop this browser's notifications, for a device leaving its company. */
export async function dropPush(): Promise<void> {
	await (await pushSubscription())?.unsubscribe().catch(() => {});
}

export async function makeLinkCode(): Promise<{ code: string; expires: number }> {
	await ensurePlayer();
	return call('/link', { method: 'POST', body: '{}' });
}

export async function redeemLinkCode(code: string): Promise<Player> {
	return call<Player>('/link/redeem', { method: 'POST', body: JSON.stringify({ code }) });
}
