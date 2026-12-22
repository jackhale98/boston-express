/// <reference types="node" />
// Passkey and link-code flows against a software authenticator and an in-memory D1.
import { DatabaseSync } from 'node:sqlite';
import { readFileSync } from 'node:fs';
import { encodeCBOR } from '@levischuck/tiny-cbor';
import { beforeEach, describe, expect, it } from 'vitest';
import { Accounts, LINK_ALPHABET, newLinkCode, normalizeCode, type Pending } from '../src/accounts';
import { b64url, fromB64url, randomHex, sha256Hex } from '../src/codec';

const ORIGIN = 'https://jackhale98.github.io';
const RP = 'jackhale98.github.io';

/** Just enough of D1 for the accounts module. */
function fakeD1(): D1Database {
	const db = new DatabaseSync(':memory:');
	db.exec(readFileSync(new URL('../schema.sql', import.meta.url).pathname, 'utf8') as string);
	const norm = (v: unknown) => (v instanceof Uint8Array ? new Uint8Array(v) : v);
	const stmt = (sql: string, args: unknown[] = []) => ({
		bind: (...a: unknown[]) => stmt(sql, a),
		run: async () => (db.prepare(sql).run(...(args.map(norm) as never[])), { success: true }),
		first: async () => db.prepare(sql).get(...(args.map(norm) as never[])) ?? null,
		all: async () => ({ results: db.prepare(sql).all(...(args.map(norm) as never[])) })
	});
	return { prepare: (sql: string) => stmt(sql) } as unknown as D1Database;
}

function memPending(): Pending & { map: Map<string, { v: string; exp: number }> } {
	const map = new Map<string, { v: string; exp: number }>();
	return {
		map,
		put: (k, v, ttl) => void map.set(k, { v, exp: Date.now() + ttl }),
		take: (k) => {
			const e = map.get(k);
			map.delete(k);
			return e && e.exp >= Date.now() ? e.v : null;
		},
		drop: (id) => map.forEach((e, k) => (e.v === id || k === `reg:${id}`) && map.delete(k))
	};
}

const sha = async (b: Uint8Array) => new Uint8Array(await crypto.subtle.digest('SHA-256', b));
const cat = (...p: Uint8Array[]) => {
	const out = new Uint8Array(p.reduce((n, x) => n + x.length, 0));
	let i = 0;
	for (const x of p) out.set(x, (i += x.length) - x.length);
	return out;
};
function der(raw: Uint8Array) {
	const int = (b: Uint8Array) => {
		let i = 0;
		while (i < b.length - 1 && b[i] === 0) i++;
		let v = b.slice(i);
		if (v[0] & 0x80) v = cat(new Uint8Array([0]), v);
		return cat(new Uint8Array([0x02, v.length]), v);
	};
	const body = cat(int(raw.slice(0, 32)), int(raw.slice(32)));
	return cat(new Uint8Array([0x30, body.length]), body);
}

/** A platform authenticator in a few lines: ES256, "none" attestation, backed-up passkey. */
async function softKey() {
	const keys = (await crypto.subtle.generateKey({ name: 'ECDSA', namedCurve: 'P-256' }, true, ['sign', 'verify'])) as CryptoKeyPair;
	const jwk = (await crypto.subtle.exportKey('jwk', keys.publicKey)) as JsonWebKey;
	const credId = crypto.getRandomValues(new Uint8Array(16));
	const id = b64url(credId);
	let counter = 0;
	const flags = 0x01 | 0x04 | 0x08 | 0x10; // UP, UV, BE, BS
	const clientData = (type: string, challenge: string, origin: string) =>
		new TextEncoder().encode(JSON.stringify({ type, challenge, origin, crossOrigin: false }));
	return {
		id,
		async create(challenge: string, origin = ORIGIN, rp = RP) {
			const cose = encodeCBOR(new Map<number, number | Uint8Array>([[1, 2], [3, -7], [-1, 1], [-2, fromB64url(jwk.x!)], [-3, fromB64url(jwk.y!)]]));
			const authData = cat(await sha(new TextEncoder().encode(rp)), new Uint8Array([flags | 0x40, 0, 0, 0, 0]), new Uint8Array(16), new Uint8Array([0, 16]), credId, cose);
			const att = encodeCBOR(new Map<string, unknown>([['fmt', 'none'], ['attStmt', new Map()], ['authData', authData]]) as never);
			return {
				id,
				rawId: id,
				type: 'public-key' as const,
				response: { clientDataJSON: b64url(clientData('webauthn.create', challenge, origin)), attestationObject: b64url(att), transports: ['internal' as const] },
				clientExtensionResults: {}
			};
		},
		async get(challenge: string, origin = ORIGIN) {
			counter++;
			const authData = cat(await sha(new TextEncoder().encode(RP)), new Uint8Array([flags, 0, 0, 0, counter]));
			const cd = clientData('webauthn.get', challenge, origin);
			const sig = new Uint8Array(await crypto.subtle.sign({ name: 'ECDSA', hash: 'SHA-256' }, keys.privateKey, cat(authData, await sha(cd))));
			return {
				id,
				rawId: id,
				type: 'public-key' as const,
				response: { clientDataJSON: b64url(cd), authenticatorData: b64url(authData), signature: b64url(der(sig)) },
				clientExtensionResults: {}
			};
		}
	};
}

describe('link codes', () => {
	it('uses only unambiguous characters', () => {
		for (let i = 0; i < 200; i++) expect(newLinkCode()).toMatch(new RegExp(`^[${LINK_ALPHABET}]{8}$`));
	});
	it('accepts the code however it is typed', () => {
		expect(normalizeCode(' abcd-efgh ')).toBe('ABCDEFGH');
	});
});

describe('accounts', () => {
	let db: D1Database;
	let pending: ReturnType<typeof memPending>;
	let acc: Accounts;
	const player = randomHex(16);

	beforeEach(async () => {
		db = fakeD1();
		pending = memPending();
		acc = new Accounts(db, pending, [ORIGIN, 'http://localhost:5173']);
		await db.prepare('INSERT INTO players (id, secret_hash, created_at, last_seen) VALUES (?, ?, ?, ?)').bind(player, await sha256Hex('first'), 1, 1).run();
	});

	it('adds a passkey, then signs a second device in with it', async () => {
		const key = await softKey();
		const reg = await acc.registerOptions(player, ORIGIN);
		expect(reg.rp.id).toBe(RP);
		const added = await acc.registerVerify(player, ORIGIN, await key.create(reg.challenge));
		expect(added).toMatchObject({ ok: true, synced: true, passkeys: 1 });

		const login = await acc.loginOptions(ORIGIN);
		const dev = await acc.loginVerify(ORIGIN, await key.get(login.challenge));
		expect(dev.id).toBe(player);
		expect(await acc.hasSession(player, dev.secret)).toBe(true);
		expect(await acc.hasSession(player, 'f'.repeat(48))).toBe(false);
		expect((await acc.summary(player)).devices).toBe(2);
	});

	it('refuses a replayed sign-in and a foreign origin', async () => {
		const key = await softKey();
		const reg = await acc.registerOptions(player, ORIGIN);
		await acc.registerVerify(player, ORIGIN, await key.create(reg.challenge));
		const login = await acc.loginOptions(ORIGIN);
		const assertion = await key.get(login.challenge);
		await acc.loginVerify(ORIGIN, assertion);
		await expect(acc.loginVerify(ORIGIN, assertion)).rejects.toThrow();

		await expect(acc.loginOptions('https://evil.example')).rejects.toThrow(/only work from the app/);
		const login2 = await acc.loginOptions(ORIGIN);
		await expect(acc.loginVerify(ORIGIN, await key.get(login2.challenge, 'https://evil.example'))).rejects.toThrow();
	});

	it('refuses a passkey registered against another site', async () => {
		const key = await softKey();
		const reg = await acc.registerOptions(player, ORIGIN);
		await expect(acc.registerVerify(player, ORIGIN, await key.create(reg.challenge, ORIGIN, 'evil.example'))).rejects.toThrow();
	});

	it('links a device with a one-time code', async () => {
		const { code } = await acc.linkCode(player);
		expect(code).toMatch(/^[A-Z0-9]{4}-[A-Z0-9]{4}$/);
		const dev = await acc.redeem(code.toLowerCase());
		expect(dev.id).toBe(player);
		expect(await acc.hasSession(player, dev.secret)).toBe(true);
		await expect(acc.redeem(code)).rejects.toThrow(/didn’t work/);
	});

	it('lets a code expire', async () => {
		const { code } = await acc.linkCode(player);
		pending.map.get(`link:${normalizeCode(code)}`)!.exp = Date.now() - 1;
		await expect(acc.redeem(code)).rejects.toThrow(/didn’t work/);
	});
});
