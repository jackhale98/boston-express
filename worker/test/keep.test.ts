// A company's own data: deleting it for good, signing other devices out, the daily copies, and what the server
// will send notifications to.
import { readFileSync } from 'node:fs';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { makeDispatcher } from './support/harness';
import { backUpSaves, companyRows, dateSaves, sweepKept } from '../src/keep';
import { limitFor, withinLimit } from '../src/limits';
import { pushEndpointOk } from '../src/push';
import { blobBytes, gunzipJson, gzipJson, sha256Hex } from '../src/codec';
import { buildGraph } from '../../src/lib/game/routing';
import { newGame } from '../../src/lib/game/engine';

const net = JSON.parse(readFileSync(new URL('../../static/data/cities/boston/network.json', import.meta.url).pathname, 'utf8'));
const graph = buildGraph(net);
const KEYS = { p256dh: 'p'.repeat(87), auth: 'a'.repeat(22) };
const apple = (n: number | string) => ({ endpoint: `https://web.push.apple.com/${n}`, keys: KEYS });

afterEach(() => {
	vi.useRealTimers();
	vi.restoreAllMocks();
});

async function company() {
	const h = makeDispatcher();
	h.priv.net = net;
	h.priv.graph = graph;
	h.priv.refresh = async () => {};
	const call = async (op: string, auth: string | null, body?: unknown, origin: string | null = null) => {
		const r = await h.d.handle(op as never, auth, body, origin);
		return { status: r.status, body: JSON.parse(r.json) };
	};
	const p = await h.d.createPlayer();
	const auth = `Bearer ${p.id}.${p.secret}`;
	const state = newGame(Date.now(), 'boston');
	expect((await call('putSave', auth, { state, baseRev: null, stamps: ['place-pktrm'] })).status).toBe(200);
	/** Another device, joined by a code. */
	const join = async () => {
		const { body } = await call('linkCode', auth);
		const j = await call('linkRedeem', null, { code: body.code });
		return `Bearer ${j.body.id}.${j.body.secret}`;
	};
	const count = (t: string) => (h.db.db.prepare(`SELECT COUNT(*) AS n FROM ${t}`).get() as { n: number }).n;
	const passkey = () => h.db.db.prepare('INSERT INTO passkeys (id, player_id, public_key, counter, created_at) VALUES (?, ?, ?, 0, 0)').run('pk', p.id, new Uint8Array([1]));
	return { ...h, id: p.id, auth, call, join, count, passkey, state };
}

describe('deleting a company', () => {
	it('knows every table that holds rows of a company', () => {
		const schema = readFileSync(new URL('../schema.sql', import.meta.url).pathname, 'utf8');
		const tables = [...schema.matchAll(/CREATE TABLE IF NOT EXISTS (\w+) \(([^;]*)/g)].filter((m) => /\bplayer_id\b/.test(m[2])).map((m) => m[1]);
		expect([...companyRows].sort()).toEqual(tables.sort());
	});

	it('leaves nothing but a hash of its id', async () => {
		const c = await company();
		const other = await c.join();
		await c.call('subscribe', c.auth, apple(1));
		c.passkey();
		await backUpSaves(c.db, '2026-12-22');
		expect((await c.call('deleteAccount', c.auth)).body).toEqual({ ok: true });
		for (const t of [...companyRows, 'players']) expect(`${t} ${c.count(t)}`).toBe(`${t} 0`);
		expect(c.db.db.prepare('SELECT hash FROM deleted').all()).toEqual([{ hash: await sha256Hex(c.id) }]);
		expect(c.priv.players.size).toBe(0);
		// Neither device can use it, or put it back: they are told it was deleted.
		for (const a of [c.auth, other])
			for (const [op, body] of [['getSave', undefined], ['putSave', { state: c.state, baseRev: null }], ['events', { events: [] }]] as const) {
				const r = await c.call(op, a, body);
				expect([op, r.status, r.body.code]).toEqual([op, 410, 'deleted']);
			}
	});

	it('makes a code not used yet worthless', async () => {
		const c = await company();
		const { body } = await c.call('linkCode', c.auth);
		await c.call('deleteAccount', c.auth);
		expect((await c.call('linkRedeem', null, { code: body.code })).status).toBe(404);
	});

	it("isn't undone by a tick's write already on its way, which still saves everyone else", async () => {
		const c = await company();
		const b = await c.d.createPlayer();
		await c.d.putSave(`Bearer ${b.id}.${b.secret}`, { state: c.state, baseRev: null });
		const late = [];
		for (const id of [c.id, b.id]) {
			const doc = c.priv.players.get(id);
			late.push((await c.priv.saveStatement(id, { ...doc, rev: doc.rev + 1 }, Date.now())).stmt);
		}
		await c.call('deleteAccount', c.auth);
		await c.db.batch(late);
		expect(c.db.db.prepare('SELECT player_id FROM saves').all()).toEqual([{ player_id: b.id }]);
	});

	it('needs the company’s own key', async () => {
		const c = await company();
		expect((await c.call('deleteAccount', `Bearer ${c.id}.${'0'.repeat(48)}`)).status).toBe(401);
		expect((await c.call('deleteAccount', null)).status).toBe(401);
		expect(c.count('saves')).toBe(1);
	});
});

describe('signing other devices out', () => {
	it('from the first device: the rest are out, it stays', async () => {
		const c = await company();
		const other = await c.join();
		expect((await c.call('getSave', other)).status).toBe(200);
		await c.call('subscribe', c.auth, apple('mine'));
		await c.call('subscribe', other, apple('theirs'));
		c.passkey();
		const r = await c.call('signOutOthers', c.auth, { endpoint: apple('mine').endpoint });
		expect(r.body).toEqual({ passkeys: 1, devices: 1 });
		const out = await c.call('getSave', other);
		expect([out.status, out.body.code]).toEqual([401, 'signed-out']);
		expect((await c.call('getSave', c.auth)).status).toBe(200);
		expect(c.db.db.prepare('SELECT endpoint FROM devices').all()).toEqual([{ endpoint: apple('mine').endpoint }]);
	});

	it('from a joined device: the first one is out, and the passkeys go if asked', async () => {
		const c = await company();
		const other = await c.join();
		c.passkey();
		expect((await c.call('signOutOthers', other, { passkeys: true })).body).toEqual({ passkeys: 0, devices: 1 });
		expect((await c.call('getSave', c.auth)).status).toBe(401);
		// Still signed in after the server restarts and has to look the key up.
		c.priv.secrets.clear();
		expect((await c.call('getSave', other)).status).toBe(200);
		expect((await c.call('getSave', c.auth)).status).toBe(401);
	});
});

describe('daily copies', () => {
	it('copies a save once for each change, and keeps a week and always the latest', async () => {
		const c = await company();
		expect(await backUpSaves(c.db, '2026-12-01')).toBe(1);
		expect(await backUpSaves(c.db, '2026-12-02')).toBe(0);
		c.db.db.prepare('UPDATE saves SET rev = rev + 1, updated_at = updated_at + 1').run();
		expect(await backUpSaves(c.db, '2026-12-03')).toBe(1);
		await sweepKept(c.db, Date.parse('2026-12-30T12:00:00Z'));
		expect(c.db.db.prepare('SELECT day FROM save_backups').all()).toEqual([{ day: '2026-12-03' }]);
	});

	it('copies more companies than one statement takes', async () => {
		const c = await company();
		const put = c.db.db.prepare('INSERT INTO players (id, secret_hash, created_at, last_seen) VALUES (?, ?, 0, 0)');
		const save = c.db.db.prepare('INSERT INTO saves (player_id, rev, engine, state, updated_at) VALUES (?, 1, 1, ?, 1)');
		for (let i = 0; i < 450; i++) {
			put.run(`p${i}`, 'h');
			save.run(`p${i}`, new Uint8Array([1]));
		}
		expect(await backUpSaves(c.db, '2026-12-01')).toBe(451);
		expect(c.count('save_backups')).toBe(451);
	});

	it('come after old saves have lost the times of their stamps, which happens once', async () => {
		vi.spyOn(console, 'error').mockImplementation(() => {});
		const c = await company();
		const noon = Date.parse('2026-12-18T17:00:00Z');
		const book = { 'place-pktrm': { station: 'place-pktrm', firstAt: noon + 1234, visits: 1, trains: [{ label: '1501', routeId: 'Red', at: noon + 99 }] } };
		const put = c.db.db.prepare('UPDATE saves SET state = ?');
		put.run(await gzipJson({ state: c.state, stamps: ['place-pktrm'], book, seqs: { d: 4 } }));
		const before = c.db.db.prepare('SELECT rev, updated_at FROM saves').get();
		expect(await dateSaves(c.db)).toBe(1);
		expect(await dateSaves(c.db)).toBe(0);
		const now = c.db.db.prepare('SELECT rev, updated_at, state FROM saves').get() as { state: unknown };
		expect(now).toMatchObject(before as object);
		const kept = await gunzipJson<{ book: typeof book; seqs: unknown; state: { cash: number } }>(blobBytes(now.state));
		expect(kept.book['place-pktrm']).toEqual({ station: 'place-pktrm', firstAt: noon, visits: 1, trains: [{ label: '1501', routeId: 'Red', at: noon }] });
		expect([kept.seqs, kept.state.cash]).toEqual([{ d: 4 }, c.state.cash]);
		// A damaged one doesn't stop the rest.
		put.run(new Uint8Array([1, 2]));
		expect(await dateSaves(c.db)).toBe(0);
	});

	it('puts the latest good copy in place of a damaged save', async () => {
		vi.spyOn(console, 'error').mockImplementation(() => {});
		const c = await company();
		await backUpSaves(c.db, '2026-12-01');
		c.db.db.prepare('UPDATE saves SET state = ?, updated_at = updated_at + 1').run(new Uint8Array([1, 2, 3]));
		await backUpSaves(c.db, '2026-12-02'); // the damage was copied too
		const was = (c.db.db.prepare('SELECT rev FROM saves').get() as { rev: number }).rev;
		c.priv.players.clear();
		const r = await c.call('getSave', c.auth);
		expect(r.status).toBe(200);
		expect(r.body.rev).toBeGreaterThan(was);
		expect(r.body.state.cash).toBe(c.state.cash);
		// And it is written over the damaged one once the company leaves memory or its checkpoint comes.
		c.priv.players.get(c.id).savedAt = 0;
		await c.priv.flushWrites(Date.now());
		c.priv.players.clear();
		expect((await c.call('getSave', c.auth)).body.rev).toBe(r.body.rev);
		expect((await c.d.status()).players.restored).toBe(1);
	});
});

describe('notifications', () => {
	it('go only to real push services', async () => {
		for (const ok of ['https://web.push.apple.com/Q1', 'https://fcm.googleapis.com/fcm/send/x', 'https://jmt17.google.com/fcm/send/x', 'https://updates.push.services.mozilla.com/wpush/v2/x', 'https://wns2-bl2p.notify.windows.com/w/?token=x'])
			expect(`${ok} ${pushEndpointOk(ok)}`).toBe(`${ok} true`);
		for (const bad of ['http://web.push.apple.com/x', 'https://example.com/x', 'https://push.apple.com.example.com/x', 'https://evilfcm.googleapis.com/x', 'https://web.push.apple.com:8443/x', 'https://u@web.push.apple.com/x', 'nonsense', 42, null])
			expect(`${bad} ${pushEndpointOk(bad)}`).toBe(`${bad} false`);
		const c = await company();
		expect((await c.call('subscribe', c.auth, { endpoint: 'https://example.com/x', keys: KEYS })).status).toBe(400);
		expect(c.count('devices')).toBe(0);
	});

	it('reach ten devices at most, the newest', async () => {
		vi.useFakeTimers({ toFake: ['Date'] });
		const c = await company();
		for (let i = 0; i < 13; i++) {
			vi.setSystemTime(Date.now() + 1000);
			expect((await c.call('subscribe', c.auth, apple(i))).status).toBe(201);
		}
		const kept = (c.db.db.prepare('SELECT endpoint FROM devices ORDER BY created_at').all() as { endpoint: string }[]).map((x) => x.endpoint.split('/').pop());
		expect(kept).toEqual(['3', '4', '5', '6', '7', '8', '9', '10', '11', '12']);
	});

	it('are tested once in a while, not in a loop', async () => {
		const c = await company();
		c.priv.pushConfigured = () => true;
		c.priv.pushTo = vi.fn(async () => []);
		expect((await c.call('pushTest', c.auth)).status).toBe(200);
		expect((await c.call('pushTest', c.auth)).status).toBe(429);
		expect(c.priv.pushTo).toHaveBeenCalledTimes(1);
	});
});

describe('rate limits', () => {
	it('count signing up, in and out apart from play, and leave the shared answers alone', () => {
		for (const p of ['/players', '/passkeys/login/options', '/link', '/link/redeem', '/devices/sign-out', '/push/test']) expect(`${p} ${limitFor('POST', p)}`).toBe(`${p} account`);
		expect(limitFor('DELETE', '/account')).toBe('account');
		for (const p of ['/save', '/account', '/departures', '/health']) expect(`${p} ${limitFor('GET', p)}`).toBe(`${p} api`);
		for (const p of ['/live', '/alerts', '/push/key']) expect(limitFor('GET', p)).toBeNull();
	});

	it('refuse past the limit, and let everyone through if the limiter fails or is missing', async () => {
		vi.spyOn(console, 'warn').mockImplementation(() => {});
		const req = new Request('https://d.example/save', { headers: { 'cf-connecting-ip': '192.0.2.1' } });
		const limiter = (f: () => Promise<{ success: boolean }>) => ({ limit: f }) as unknown as RateLimit;
		expect(await withinLimit(limiter(async () => ({ success: false })), req, 'api')).toBe(false);
		expect(await withinLimit(limiter(async () => Promise.reject(new Error('down'))), req, 'api')).toBe(true);
		expect(await withinLimit(undefined, req, 'api')).toBe(true);
	});
});
