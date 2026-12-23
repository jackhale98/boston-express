import { afterEach, describe, expect, it, vi } from 'vitest';
import { b64url } from '../src/codec';
import { generateEcdhPair, generateVapidKeys, PUSH_TIMEOUT_MS, sendPush } from '../src/push';
import { fetchWithin } from '../src/deadline';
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

	it('leaves no timer running once the answer is read, and still gives up on a slow one', async () => {
		vi.useFakeTimers();
		try {
			vi.stubGlobal('fetch', async () => new Response('fine'));
			expect(await fetchWithin(10_000, 'https://example.com', {}, (r) => r.text())).toBe('fine');
			expect(vi.getTimerCount()).toBe(0);
			vi.stubGlobal('fetch', async () => new Response('no', { status: 500 }));
			await expect(
				fetchWithin(10_000, 'https://example.com', {}, () => {
					throw new Error('500');
				})
			).rejects.toThrow('500');
			expect(vi.getTimerCount()).toBe(0);
			vi.stubGlobal('fetch', (_u: unknown, init: RequestInit) => new Promise((_, no) => init.signal!.addEventListener('abort', () => no(init.signal!.reason))));
			const slow = expect(fetchWithin(10_000, 'https://example.com', {}, (r) => r.text())).rejects.toMatchObject({ name: 'TimeoutError' });
			await vi.advanceTimersByTimeAsync(10_000);
			await slow;
		} finally {
			vi.useRealTimers();
		}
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
