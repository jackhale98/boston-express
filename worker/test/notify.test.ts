// No notification to a company whose app is open (a device pulled in the last 30 s: the on-screen log shows
// the news), and one VAPID token per push service, kept for hours instead of signed per message.
import { afterEach, describe, expect, it, vi } from 'vitest';
import { b64url, fromB64url } from '../src/codec';
import { generateEcdhPair, generateVapidKeys, VAPID_TTL_S, vapidAuth } from '../src/push';
import { makeDispatcher } from './support/harness';
import { newsUrl } from '../src/dispatcher';
import { jobHref, TELEGRAPH } from '../../src/lib/hq/nav';
import { newGame, type LogEntry } from '../../src/lib/game/engine';

const T0 = Date.parse('2026-12-14T17:00:00Z');

afterEach(() => {
	vi.useRealTimers();
	vi.restoreAllMocks();
	vi.unstubAllGlobals();
});

const delivered: LogEntry = { id: 9, t: T0, code: 'delivered', kind: 'good', text: 'Delivered to Park Street', shipment: 'sh1' } as LogEntry;

async function companyWithPhone() {
	vi.useFakeTimers({ toFake: ['Date'] });
	vi.setSystemTime(T0);
	const vapid = await generateVapidKeys();
	const { d, priv, db } = makeDispatcher({ VAPID_PUBLIC_KEY: vapid.publicKey, VAPID_PRIVATE_KEY: vapid.privateKey });
	const p = await d.createPlayer();
	const auth = `Bearer ${p.id}.${p.secret}`;
	await d.putSave(auth, { state: newGame(T0, 'boston'), baseRev: null });
	const ua = await generateEcdhPair();
	db.db
		.prepare('INSERT INTO devices (id, player_id, endpoint, p256dh, auth, created_at) VALUES (?, ?, ?, ?, ?, ?)')
		.run('dev', p.id, 'https://web.push.apple.com/sub', b64url(ua.publicRaw), b64url(crypto.getRandomValues(new Uint8Array(16))), T0);
	const sent: string[] = [];
	vi.stubGlobal('fetch', async (u: string) => {
		sent.push(String(u));
		return new Response('', { status: 201 });
	});
	return { d, priv, id: p.id as string, auth, sent };
}

describe('notifications while the app is open', () => {
	it('are not sent while a device pulled in the last 30 s, and are once it stops', async () => {
		const { d, priv, id, auth, sent } = await companyWithPhone();
		vi.setSystemTime(T0 + 60_000);
		await d.getSave(auth, 1);
		vi.setSystemTime(T0 + 75_000);
		priv.news.push([id, [delivered]]);
		await priv.sendNews();
		expect(sent).toHaveLength(0);
		expect(priv.push.suppressed).toBe(1);
		// The app went into the background: no pulls for over 30 s.
		vi.setSystemTime(T0 + 95_000);
		priv.news.push([id, [delivered]]);
		await priv.sendNews();
		expect(sent).toEqual(['https://web.push.apple.com/sub']);
	});

	it('an action counts as the app being open too', async () => {
		const { d, priv, id, auth, sent } = await companyWithPhone();
		priv.net = {};
		vi.setSystemTime(T0 + 120_000);
		await d.events(auth, { device: 'device-abcdef', events: [], seqs: [] });
		await priv.notify(id, [delivered]);
		expect(sent).toHaveLength(0);
	});

	it('the test from Settings is always sent (the app is open by definition)', async () => {
		const { d, auth, sent } = await companyWithPhone();
		await d.getSave(auth);
		const r = await d.pushTest(auth);
		expect(r.results.map((x: { status: number }) => x.status)).toEqual([201]);
		expect(sent).toHaveLength(1);
	});
});

describe('VAPID tokens', () => {
	const signs = () => vi.spyOn(crypto.subtle, 'sign');

	it('one per push service, reused for its messages', async () => {
		const keys = await generateVapidKeys();
		const spy = signs();
		const a1 = await vapidAuth('https://web.push.apple.com/abc', keys.publicKey, keys.privateKey, 'mailto:test@example.com', T0);
		const a2 = await vapidAuth('https://web.push.apple.com/def', keys.publicKey, keys.privateKey, 'mailto:test@example.com', T0 + 3600_000);
		expect(a2).toBe(a1);
		expect(spy).toHaveBeenCalledTimes(1);
		const g = await vapidAuth('https://fcm.googleapis.com/fcm/send/x', keys.publicKey, keys.privateKey, 'mailto:test@example.com', T0);
		expect(g).not.toBe(a1);
		expect(spy).toHaveBeenCalledTimes(2);
		const claims = JSON.parse(new TextDecoder().decode(fromB64url(g.split('.')[1])));
		expect(claims).toMatchObject({ aud: 'https://fcm.googleapis.com', exp: Math.floor(T0 / 1000) + VAPID_TTL_S });
	});

	it('signed afresh before the kept one runs out, so none goes out about to lapse', async () => {
		const keys = await generateVapidKeys();
		const spy = signs();
		const first = await vapidAuth('https://updates.push.services.mozilla.com/wpush/v2/a', keys.publicKey, keys.privateKey, 'mailto:test@example.com', T0);
		expect(await vapidAuth('https://updates.push.services.mozilla.com/wpush/v2/b', keys.publicKey, keys.privateKey, 'mailto:test@example.com', T0 + 10.9 * 3600_000)).toBe(first);
		const later = await vapidAuth('https://updates.push.services.mozilla.com/wpush/v2/c', keys.publicKey, keys.privateKey, 'mailto:test@example.com', T0 + 11.1 * 3600_000);
		expect(later).not.toBe(first);
		expect(spy).toHaveBeenCalledTimes(2);
		const claims = JSON.parse(new TextDecoder().decode(fromB64url(later.split('.')[1])));
		expect(claims.exp - Math.floor((T0 + 11.1 * 3600_000) / 1000)).toBe(VAPID_TTL_S);
	});

	it('a new key gets a new token', async () => {
		const a = await generateVapidKeys();
		const b = await generateVapidKeys();
		const ta = await vapidAuth('https://web.push.apple.com/x', a.publicKey, a.privateKey, 'mailto:test@example.com', T0);
		const tb = await vapidAuth('https://web.push.apple.com/x', b.publicKey, b.privateKey, 'mailto:test@example.com', T0);
		expect(tb).not.toBe(ta);
		expect(tb.endsWith(`k=${b.publicKey}`)).toBe(true);
	});
});

describe('where a notification opens the app', () => {
	it('is the shipment it is about, or the wire', () => {
		expect(newsUrl(delivered)).toBe(jobHref('sh1'));
		expect(newsUrl({ ...delivered, shipment: undefined })).toBe(TELEGRAPH);
	});
});
