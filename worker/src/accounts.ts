// Accounts across devices: passkeys (WebAuthn) and short-lived link codes.
// A company is still created anonymously on its first device; these only let more devices join it.
// Each joined device gets its own secret (the `sessions` table), so signing in elsewhere never logs
// another device out.
import {
	generateAuthenticationOptions,
	generateRegistrationOptions,
	verifyAuthenticationResponse,
	verifyRegistrationResponse,
	type AuthenticationResponseJSON,
	type RegistrationResponseJSON
} from '@simplewebauthn/server';
import { randomHex, sha256Hex } from './codec';

export const CHALLENGE_TTL_MS = 5 * 60_000;
export const LINK_TTL_MS = 10 * 60_000;
/** Unambiguous letters and digits (no 0/O, 1/I/L). 8 of them: about 40 bits, alive 10 minutes. */
export const LINK_ALPHABET = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';

export class AccountError extends Error {
	constructor(
		public status: number,
		message: string
	) {
		super(message);
	}
}

/** Short-lived values (challenges, link codes) kept by the caller, e.g. in Durable Object storage. */
export interface Pending {
	put(key: string, value: string, ttlMs: number): void;
	/** Read and delete in one step, so a challenge or code is good once. */
	take(key: string): string | null;
	/** Forget a company's codes and challenges not used yet. */
	drop(playerId: string): void;
}

export function newLinkCode(random: (n: number) => Uint8Array = (n) => crypto.getRandomValues(new Uint8Array(n))): string {
	// Rejection sampling keeps every letter equally likely.
	const out: string[] = [];
	while (out.length < 8) {
		for (const b of random(16)) {
			if (b < 248 && out.length < 8) out.push(LINK_ALPHABET[b % 31]);
		}
	}
	return out.join('');
}

/** Accepts the code as typed: any case, spaces or dashes. */
export function normalizeCode(s: string): string {
	return (s ?? '').toUpperCase().replace(/[^A-Z0-9]/g, '');
}

/** The relying party is the page's own host, taken from an allowed Origin. */
export function relyingParty(origin: string | null, allowed: string[]): { origin: string; rpID: string } {
	if (!origin || !allowed.includes(origin)) throw new AccountError(403, 'Passkeys only work from the app itself');
	return { origin, rpID: new URL(origin).hostname };
}

export class Accounts {
	constructor(
		private db: D1Database,
		private pending: Pending,
		private allowedOrigins: string[]
	) {}

	/** Issue a fresh device secret for a company. */
	private async session(playerId: string, how: 'passkey' | 'code') {
		const secret = randomHex(24);
		const now = Date.now();
		await this.db
			.prepare('INSERT INTO sessions (hash, player_id, how, created_at, last_used) VALUES (?, ?, ?, ?, ?)')
			.bind(await sha256Hex(secret), playerId, how, now, now)
			.run();
		return { id: playerId, secret };
	}

	async summary(playerId: string) {
		const pk = await this.db.prepare('SELECT COUNT(*) AS n FROM passkeys WHERE player_id = ?').bind(playerId).first<{ n: number }>();
		const ss = await this.db.prepare('SELECT COUNT(*) AS n FROM sessions WHERE player_id = ?').bind(playerId).first<{ n: number }>();
		return { passkeys: pk?.n ?? 0, devices: 1 + (ss?.n ?? 0) };
	}

	// ---------- passkeys ----------

	async registerOptions(playerId: string, origin: string | null) {
		const { rpID } = relyingParty(origin, this.allowedOrigins);
		const existing = await this.db
			.prepare('SELECT id, transports FROM passkeys WHERE player_id = ?')
			.bind(playerId)
			.all<{ id: string; transports: string | null }>();
		const options = await generateRegistrationOptions({
			rpName: 'Stand Clear',
			rpID,
			userID: new TextEncoder().encode(playerId),
			userName: `Company ${playerId.slice(0, 6).toUpperCase()}`,
			userDisplayName: 'Stand Clear',
			attestationType: 'none',
			excludeCredentials: (existing.results ?? []).map((r) => ({ id: r.id, transports: r.transports ? JSON.parse(r.transports) : undefined })),
			authenticatorSelection: { residentKey: 'required', userVerification: 'preferred' }
		});
		this.pending.put(`reg:${playerId}`, options.challenge, CHALLENGE_TTL_MS);
		return options;
	}

	async registerVerify(playerId: string, origin: string | null, response: RegistrationResponseJSON) {
		const rp = relyingParty(origin, this.allowedOrigins);
		const challenge = this.pending.take(`reg:${playerId}`);
		if (!challenge) throw new AccountError(400, 'That took too long. Try adding the passkey again.');
		let v;
		try {
			v = await verifyRegistrationResponse({
				response,
				expectedChallenge: challenge,
				expectedOrigin: rp.origin,
				expectedRPID: rp.rpID,
				requireUserVerification: false
			});
		} catch (e) {
			throw new AccountError(400, `The passkey couldn’t be checked: ${(e as Error).message}`);
		}
		if (!v.verified || !v.registrationInfo) throw new AccountError(400, 'The passkey couldn’t be checked.');
		const { credential, credentialBackedUp } = v.registrationInfo;
		await this.db
			.prepare(
				'INSERT INTO passkeys (id, player_id, public_key, counter, transports, synced, created_at) VALUES (?, ?, ?, ?, ?, ?, ?) ON CONFLICT(id) DO NOTHING'
			)
			.bind(credential.id, playerId, credential.publicKey, credential.counter, JSON.stringify(credential.transports ?? []), credentialBackedUp ? 1 : 0, Date.now())
			.run();
		return { ok: true, synced: credentialBackedUp, ...(await this.summary(playerId)) };
	}

	async loginOptions(origin: string | null) {
		const { rpID } = relyingParty(origin, this.allowedOrigins);
		const options = await generateAuthenticationOptions({ rpID, userVerification: 'preferred' });
		this.pending.put(`auth:${options.challenge}`, '1', CHALLENGE_TTL_MS);
		return options;
	}

	async loginVerify(origin: string | null, response: AuthenticationResponseJSON) {
		const rp = relyingParty(origin, this.allowedOrigins);
		const row = await this.db
			.prepare('SELECT id, player_id, public_key, counter, transports FROM passkeys WHERE id = ?')
			.bind(response?.id ?? '')
			.first<{ id: string; player_id: string; public_key: ArrayBuffer | Uint8Array | number[]; counter: number; transports: string | null }>();
		if (!row) throw new AccountError(404, 'That passkey isn’t linked to a company here. It may have been made for another device’s company that was reset.');
		const pk = row.public_key;
		const publicKey = Uint8Array.from(pk instanceof ArrayBuffer ? new Uint8Array(pk) : pk);
		let v;
		try {
			v = await verifyAuthenticationResponse({
				response,
				expectedChallenge: (c) => this.pending.take(`auth:${c}`) !== null,
				expectedOrigin: rp.origin,
				expectedRPID: rp.rpID,
				credential: { id: row.id, publicKey, counter: row.counter, transports: row.transports ? JSON.parse(row.transports) : undefined },
				requireUserVerification: false
			});
		} catch (e) {
			throw new AccountError(401, `The passkey couldn’t be checked: ${(e as Error).message}`);
		}
		if (!v.verified) throw new AccountError(401, 'The passkey couldn’t be checked.');
		await this.db
			.prepare('UPDATE passkeys SET counter = ?, last_used = ? WHERE id = ?')
			.bind(v.authenticationInfo.newCounter, Date.now(), row.id)
			.run();
		return this.session(row.player_id, 'passkey');
	}

	/** A company's codes and challenges not used yet no longer work. */
	forget(playerId: string) {
		this.pending.drop(playerId);
	}

	// ---------- link codes ----------

	async linkCode(playerId: string) {
		const code = newLinkCode();
		this.pending.put(`link:${code}`, playerId, LINK_TTL_MS);
		return { code: `${code.slice(0, 4)}-${code.slice(4)}`, expires: Date.now() + LINK_TTL_MS };
	}

	async redeem(code: string) {
		const c = normalizeCode(code);
		const playerId = c.length === 8 ? this.pending.take(`link:${c}`) : null;
		if (!playerId) throw new AccountError(404, 'That code didn’t work. Codes last 10 minutes and work once; make a new one on your other device.');
		return this.session(playerId, 'code');
	}

	/** Is this secret one of the company's joined devices? */
	async hasSession(playerId: string, secret: string): Promise<boolean> {
		const hash = await sha256Hex(secret);
		const row = await this.db.prepare('SELECT player_id FROM sessions WHERE hash = ?').bind(hash).first<{ player_id: string }>();
		if (row?.player_id !== playerId) return false;
		await this.db.prepare('UPDATE sessions SET last_used = ? WHERE hash = ?').bind(Date.now(), hash).run();
		return true;
	}
}
