// Small encoding helpers: base64url, hex, SHA-256 and gzip JSON.

export function b64url(bytes: ArrayBuffer | Uint8Array): string {
	const u = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
	let s = '';
	for (let i = 0; i < u.length; i++) s += String.fromCharCode(u[i]);
	return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

export function fromB64url(s: string): Uint8Array<ArrayBuffer> {
	const b = atob(s.replace(/-/g, '+').replace(/_/g, '/') + '==='.slice((s.length + 3) % 4));
	const out = new Uint8Array(b.length);
	for (let i = 0; i < b.length; i++) out[i] = b.charCodeAt(i);
	return out;
}

export function hex(bytes: ArrayBuffer | Uint8Array): string {
	const u = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
	return [...u].map((b) => b.toString(16).padStart(2, '0')).join('');
}

export async function sha256Hex(text: string): Promise<string> {
	return hex(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text)));
}

export function randomHex(bytes = 16): string {
	return hex(crypto.getRandomValues(new Uint8Array(bytes)));
}

export function concat(...parts: Uint8Array[]): Uint8Array<ArrayBuffer> {
	const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
	let o = 0;
	for (const p of parts) {
		out.set(p, o);
		o += p.length;
	}
	return out;
}

async function pipe(data: Uint8Array, stream: CompressionStream | DecompressionStream): Promise<Uint8Array<ArrayBuffer>> {
	const res = new Response(new Blob([data as Uint8Array<ArrayBuffer>]).stream().pipeThrough(stream));
	return new Uint8Array(await res.arrayBuffer());
}

export async function gzipJson(value: unknown): Promise<Uint8Array<ArrayBuffer>> {
	return pipe(new TextEncoder().encode(JSON.stringify(value)), new CompressionStream('gzip'));
}

export async function gunzipJson<T>(data: ArrayBuffer | Uint8Array): Promise<T> {
	const u = data instanceof Uint8Array ? data : new Uint8Array(data);
	return JSON.parse(new TextDecoder().decode(await pipe(u, new DecompressionStream('gzip'))));
}
