import { afterEach, describe, expect, it, vi } from 'vitest';
import { b64url } from '../src/codec';
import { generateEcdhPair, generateVapidKeys, PUSH_TIMEOUT_MS, sendPush } from '../src/push';
import { mbtaGet, MBTA_TIMEOUT_MS } from '../src/network';
import { makeDispatcher } from './support/harness';

afterEach(() => vi.unstubAllGlobals());

async function target(endpoint: string) {
	const ua = await generateEcdhPair();
	return { endpoint, p256dh: b64url(ua.publicRaw), auth: b64url(crypto.getRandomValues(new Uint8Array(16))) };
}

describe('timeouts', () => {
	it('gives every upstream fetch a deadline', async () => {
		expect(PUSH_TIMEOUT_MS).toBeLessThanOrEqual(5_000);
		expect(MBTA_TIMEOUT_MS).toBeLessThanOrEqual(10_000);
		const signals: (AbortSignal | undefined)[] = [];
		vi.stubGlobal('fetch', async (_u: unknown, init?: RequestInit) => {
			signals.push(init?.signal ?? undefined);
			return new Response('{"data":[]}', { status: 201 });
		});
		const vapid = { ...(await generateVapidKeys()), subject: 'mailto:test@example.com' };
		await sendPush(await target('https://push.example.net/a'), { hi: 1 }, vapid);
		await mbtaGet('/vehicles', {}, '');
		expect(signals).toHaveLength(2);
		for (const s of signals) expect(s).toBeInstanceOf(AbortSignal);
	});

	it('a push service that times out fails that device only', async () => {
		vi.spyOn(console, 'warn').mockImplementation(() => {});
		const vapid = await generateVapidKeys();
		const { priv, db } = makeDispatcher({ VAPID_PUBLIC_KEY: vapid.publicKey, VAPID_PRIVATE_KEY: vapid.privateKey });
		const now = Date.now();
		db.db.prepare('INSERT INTO players (id, secret_hash, created_at, last_seen) VALUES (?, ?, ?, ?)').run('p', 'h', now, now);
		for (const [i, host] of ['slow', 'fine'].entries()) {
			const t = await target(`https://${host}.push.apple.com/x`);
			db.db.prepare('INSERT INTO devices (id, player_id, endpoint, p256dh, auth, created_at) VALUES (?, ?, ?, ?, ?, ?)').run(`d${i}`, 'p', t.endpoint, t.p256dh, t.auth, now);
		}
		vi.stubGlobal('fetch', async (u: string) => {
			if (String(u).includes('slow')) throw new DOMException('The operation was aborted due to timeout', 'TimeoutError');
			return new Response('', { status: 201 });
		});
		const out = await priv.pushTo('p', [{ body: 'Delivered', tag: 't', urgency: 'normal' }]);
		expect(out.map((r: { status: number }) => r.status).sort()).toEqual([0, 201]);
		expect(priv.push.sent).toBe(1);
		expect(priv.push.failed).toBe(1);
	});
});
