import { describe, expect, it } from 'vitest';
import { b64url, fromB64url } from '../src/codec';
import { encryptPayload, generateVapidKeys, importPrivate, vapidAuth } from '../src/push';

// RFC 8291, Appendix A.
const V = {
	plaintext: 'V2hlbiBJIGdyb3cgdXAsIEkgd2FudCB0byBiZSBhIHdhdGVybWVsb24',
	asPrivate: 'yfWPiYE-n46HLnH0KqZOF1fJJU3MYrct3AELtAQ-oRw',
	asPublic: 'BP4z9KsN6nGRTbVYI_c7VJSPQTBtkgcy27mlmlMoZIIgDll6e3vCYLocInmYWAmS6TlzAC8wEqKK6PBru3jl7A8',
	uaPublic: 'BCVxsr7N_eNgVRqvHtD0zTZsEc6-VV-JvLexhqUzORcxaOzi6-AYWXvTBHm4bjyPjs7Vd8pZGH6SRpkNtoIAiw4',
	auth: 'BTBZMqHH6r4Tts7J_aSIgg',
	salt: 'DGv6ra1nlYgDCS1FRnbzlw',
	ciphertext: '8pfeW0KbunFT06SuDKoJH9Ql87S1QUrdirN6GcG7sFz1y1sqLgVi1VhjVkHsUoEsbI_0LpXMuGvnzQ'
};

describe('Web Push encryption (RFC 8291)', () => {
	it('matches the RFC test vector', async () => {
		const asPub = fromB64url(V.asPublic);
		const local = { publicRaw: asPub, privateKey: await importPrivate(fromB64url(V.asPrivate), asPub, 'ECDH') };
		const body = await encryptPayload(fromB64url(V.plaintext), fromB64url(V.uaPublic), fromB64url(V.auth), {
			salt: fromB64url(V.salt),
			local
		});
		// Header: salt (16) | record size 4096 (4) | key length 65 (1) | application server public key (65)
		expect(body.length).toBe(86 + fromB64url(V.ciphertext).length);
		expect(b64url(body.slice(0, 16))).toBe(V.salt);
		expect([...body.slice(16, 21)]).toEqual([0, 0, 16, 0, 65]);
		expect(b64url(body.slice(21, 86))).toBe(V.asPublic);
		expect(b64url(body.slice(86))).toBe(V.ciphertext);
	});
});

describe('VAPID', () => {
	it('signs a verifiable ES256 token', async () => {
		const keys = await generateVapidKeys();
		const header = await vapidAuth('https://push.example.net/abc', keys.publicKey, keys.privateKey, 'mailto:test@example.com');
		const m = /^vapid t=([^.]+)\.([^.]+)\.([^,]+), k=(.+)$/.exec(header)!;
		expect(m[4]).toBe(keys.publicKey);
		const claims = JSON.parse(new TextDecoder().decode(fromB64url(m[2])));
		expect(claims.aud).toBe('https://push.example.net');
		const pub = await crypto.subtle.importKey('raw', fromB64url(keys.publicKey), { name: 'ECDSA', namedCurve: 'P-256' }, false, ['verify']);
		const ok = await crypto.subtle.verify(
			{ name: 'ECDSA', hash: 'SHA-256' },
			pub,
			fromB64url(m[3]),
			new TextEncoder().encode(`${m[1]}.${m[2]}`)
		);
		expect(ok).toBe(true);
	});
});
