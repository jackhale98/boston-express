// Web Push on Workers with Web Crypto only: RFC 8291 (aes128gcm message encryption) and
// RFC 8292 (VAPID). No Node APIs, so it runs in the Workers runtime and in Node for tests.
import { b64url, concat, fromB64url } from './codec';

const enc = new TextEncoder();

/** The longest a push service may take to answer one message: the tick waits for it. */
export const PUSH_TIMEOUT_MS = 5_000;

async function hmac(key: Uint8Array, data: Uint8Array): Promise<Uint8Array<ArrayBuffer>> {
	const k = await crypto.subtle.importKey('raw', key as Uint8Array<ArrayBuffer>, { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
	return new Uint8Array(await crypto.subtle.sign('HMAC', k, data as Uint8Array<ArrayBuffer>));
}

/** HKDF with a single 32-byte expand block, which is all RFC 8291 needs. */
async function hkdf(salt: Uint8Array, ikm: Uint8Array, info: Uint8Array, length: number): Promise<Uint8Array> {
	const prk = await hmac(salt, ikm);
	const okm = await hmac(prk, concat(info, new Uint8Array([1])));
	return okm.slice(0, length);
}

export interface KeyPair {
	publicRaw: Uint8Array; // 65-byte uncompressed P-256 point
	privateKey: CryptoKey; // ECDH private key
}

export async function generateEcdhPair(): Promise<KeyPair> {
	const kp = (await crypto.subtle.generateKey({ name: 'ECDH', namedCurve: 'P-256' }, true, ['deriveBits'])) as CryptoKeyPair;
	return { publicRaw: new Uint8Array((await crypto.subtle.exportKey('raw', kp.publicKey)) as ArrayBuffer), privateKey: kp.privateKey };
}

/** Import a P-256 private key from its 32-byte scalar plus the matching public point. */
export async function importPrivate(d: Uint8Array, publicRaw: Uint8Array, usage: 'ECDH' | 'ECDSA'): Promise<CryptoKey> {
	const jwk: JsonWebKey = {
		kty: 'EC',
		crv: 'P-256',
		d: b64url(d),
		x: b64url(publicRaw.slice(1, 33)),
		y: b64url(publicRaw.slice(33, 65)),
		ext: true
	};
	return usage === 'ECDH'
		? crypto.subtle.importKey('jwk', jwk, { name: 'ECDH', namedCurve: 'P-256' }, false, ['deriveBits'])
		: crypto.subtle.importKey('jwk', jwk, { name: 'ECDSA', namedCurve: 'P-256' }, false, ['sign']);
}

/**
 * Encrypt a push message body (RFC 8291). `salt` and `local` can be injected for the RFC test vector;
 * in production both are fresh for every message.
 */
export async function encryptPayload(
	payload: Uint8Array,
	uaPublic: Uint8Array,
	authSecret: Uint8Array,
	opts: { salt?: Uint8Array; local?: KeyPair; recordSize?: number } = {}
): Promise<Uint8Array> {
	const salt = opts.salt ?? crypto.getRandomValues(new Uint8Array(16));
	const local = opts.local ?? (await generateEcdhPair());
	const rs = opts.recordSize ?? 4096;
	const uaKey = await crypto.subtle.importKey('raw', uaPublic as Uint8Array<ArrayBuffer>, { name: 'ECDH', namedCurve: 'P-256' }, false, []);
	const shared = new Uint8Array(await crypto.subtle.deriveBits({ name: 'ECDH', public: uaKey } as any, local.privateKey, 256));

	const keyInfo = concat(enc.encode('WebPush: info\0'), uaPublic, local.publicRaw);
	const ikm = await hkdf(authSecret, shared, keyInfo, 32);
	const cek = await hkdf(salt, ikm, enc.encode('Content-Encoding: aes128gcm\0'), 16);
	const nonce = await hkdf(salt, ikm, enc.encode('Content-Encoding: nonce\0'), 12);

	// One record: payload followed by the 0x02 last-record delimiter, no extra padding.
	const plain = concat(payload, new Uint8Array([2]));
	if (plain.length + 16 > rs) throw new Error('Push payload too large for one record');
	const key = await crypto.subtle.importKey('raw', cek as Uint8Array<ArrayBuffer>, { name: 'AES-GCM' }, false, ['encrypt']);
	const cipher = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv: nonce as Uint8Array<ArrayBuffer> }, key, plain));

	const header = new Uint8Array(21);
	header.set(salt, 0);
	new DataView(header.buffer).setUint32(16, rs);
	header[20] = local.publicRaw.length;
	return concat(header, local.publicRaw, cipher);
}

/** VAPID Authorization header value (RFC 8292). */
export async function vapidAuth(endpoint: string, publicKey: string, privateKey: string, subject: string): Promise<string> {
	const aud = new URL(endpoint).origin;
	const header = b64url(enc.encode(JSON.stringify({ typ: 'JWT', alg: 'ES256' })));
	const claims = b64url(enc.encode(JSON.stringify({ aud, exp: Math.floor(Date.now() / 1000) + 12 * 3600, sub: subject })));
	const key = await importPrivate(fromB64url(privateKey), fromB64url(publicKey), 'ECDSA');
	const sig = await crypto.subtle.sign({ name: 'ECDSA', hash: 'SHA-256' }, key, enc.encode(`${header}.${claims}`));
	return `vapid t=${header}.${claims}.${b64url(sig)}, k=${publicKey}`;
}

export interface PushTarget {
	endpoint: string;
	p256dh: string;
	auth: string;
}

/** Send one notification. Returns the push service's status and, when refused, its reason; 404 and 410 mean the subscription is gone. */
export async function sendPush(
	target: PushTarget,
	message: unknown,
	vapid: { publicKey: string; privateKey: string; subject: string },
	opts: { ttl?: number; topic?: string; urgency?: 'low' | 'normal' | 'high' } = {}
): Promise<{ status: number; reason: string }> {
	const body = await encryptPayload(enc.encode(JSON.stringify(message)), fromB64url(target.p256dh), fromB64url(target.auth));
	const headers: Record<string, string> = {
		'content-encoding': 'aes128gcm',
		'content-type': 'application/octet-stream',
		ttl: String(opts.ttl ?? 3600),
		urgency: opts.urgency ?? 'normal',
		authorization: await vapidAuth(target.endpoint, vapid.publicKey, vapid.privateKey, vapid.subject)
	};
	if (opts.topic) headers.topic = opts.topic.replace(/[^A-Za-z0-9_-]/g, '').slice(0, 32);
	const res = await fetch(target.endpoint, { method: 'POST', headers, body: body as Uint8Array<ArrayBuffer>, signal: AbortSignal.timeout(PUSH_TIMEOUT_MS) });
	// Apple and the others explain a refusal in the body (BadJwtToken, VapidPkHashMismatch, ExpiredSubscription...).
	const reason = res.ok ? '' : (await res.text().catch(() => '')).slice(0, 200);
	return { status: res.status, reason };
}

/** Generate a VAPID key pair (base64url public point and private scalar). */
export async function generateVapidKeys(): Promise<{ publicKey: string; privateKey: string }> {
	const kp = (await crypto.subtle.generateKey({ name: 'ECDSA', namedCurve: 'P-256' }, true, ['sign', 'verify'])) as CryptoKeyPair;
	const pub = new Uint8Array((await crypto.subtle.exportKey('raw', kp.publicKey)) as ArrayBuffer);
	const jwk = (await crypto.subtle.exportKey('jwk', kp.privateKey)) as JsonWebKey;
	return { publicKey: b64url(pub), privateKey: jwk.d! };
}
