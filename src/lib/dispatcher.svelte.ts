// Client for Stand Clear's Dispatcher (Cloudflare Worker). Everything here is optional:
// with no VITE_SERVER_URL the app runs entirely on the device, as before.
import { startAuthentication, startRegistration } from '@simplewebauthn/browser';
import type { Book } from './book';
import type { LiveSnapshot } from './feed';
import { unpackLive, type PackedLive } from './livewire';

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

export async function fetchLive(cityId = 'boston'): Promise<LiveSnapshot> {
	// v=2: the slim shape (livewire.ts), a fraction of the size of the full one.
	const res = await fetch(`${SERVER_URL}/live?v=2${cityId === 'boston' ? '' : `&city=${encodeURIComponent(cityId)}`}`, { cache: 'no-cache' });
	if (!res.ok) throw new Error(`Dispatcher ${res.status}`);
	const body = (await res.json()) as PackedLive | LiveSnapshot;
	// A server not yet updated answers in the full shape: take either.
	return 'vs' in body ? unpackLive(body) : body;
}

async function call<T>(path: string, init: RequestInit = {}): Promise<T> {
	const headers = new Headers(init.headers);
	if (server.player) headers.set('authorization', `Bearer ${server.player.id}.${server.player.secret}`);
	if (init.body && !headers.has('content-type')) headers.set('content-type', 'application/json');
	const res = await fetch(`${SERVER_URL}${path}`, { ...init, headers });
	if (!res.ok && res.status !== 409) {
		const text = await res.text().catch(() => '');
		let msg = text;
		try {
			msg = JSON.parse(text).error ?? text;
		} catch {
			/* not JSON */
		}
		throw new Error(res.status >= 500 ? `The Dispatcher couldn’t answer (${res.status}). Try again in a minute.` : msg || `Dispatcher ${res.status}`);
	}
	return res.json() as Promise<T>;
}

/** Register this device as a player (once). The secret never leaves this device except to the server. */
export async function ensurePlayer(): Promise<Player> {
	if (server.player) return server.player;
	const p = await call<Player>('/players', { method: 'POST' });
	localStorage.setItem(PLAYER_KEY, JSON.stringify(p));
	server.player = p;
	return p;
}

export interface SaveResponse<S> {
	rev: number;
	state: S | null;
	book?: Book;
	conflict?: boolean;
}

/** Use credentials for an existing company (from a passkey or a link code) on this device. */
export function setPlayer(p: Player) {
	localStorage.setItem(PLAYER_KEY, JSON.stringify(p));
	server.player = p;
	server.rev = 0;
}

/** Upload the whole save. With `baseRev` the server refuses (409) if its copy moved on meanwhile. */
export async function putSave<S>(state: S, stamps: string[], baseRev: number | null, book?: Book): Promise<SaveResponse<S>> {
	await ensurePlayer();
	const r = await call<SaveResponse<S>>('/save', {
		method: 'PUT',
		body: JSON.stringify({ state, stamps, book, baseRev })
	});
	server.rev = r.rev;
	return r;
}

export async function getSave<S>(): Promise<SaveResponse<S>> {
	await ensurePlayer();
	const r = await call<SaveResponse<S>>('/save');
	return r;
}

/** Apply player actions on the server copy (it is authoritative while the company is synced). */
export async function postEvents<S, E>(events: E[], stamps: string[], book?: Book): Promise<SaveResponse<S> & { errors?: string[] }> {
	await ensurePlayer();
	const r = await call<SaveResponse<S> & { errors?: string[] }>('/events', {
		method: 'POST',
		body: JSON.stringify({ events, stamps, book })
	});
	server.rev = r.rev;
	return r;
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

export async function makeLinkCode(): Promise<{ code: string; expires: number }> {
	await ensurePlayer();
	return call('/link', { method: 'POST', body: '{}' });
}

export async function redeemLinkCode(code: string): Promise<Player> {
	return call<Player>('/link/redeem', { method: 'POST', body: JSON.stringify({ code }) });
}
