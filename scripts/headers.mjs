// Writes build/_headers after each build (npm run build): the security headers Cloudflare sends with the site's
// files (wrangler.jsonc). The content policy lets pages run only the app's own scripts, their inline ones named by
// hash, and talk only to the hosts listed here: a new outside host belongs in this file, or the browser blocks it.
import { createHash } from 'node:crypto';
import { readFileSync, writeFileSync } from 'node:fs';
import { loadEnv } from 'vite';

const PAGES = ['build/index.html', 'build/welcome/index.html'];
/** The front page's live way-bill always asks the live Dispatcher (static/welcome/index.html). */
const LIVE = 'https://boston-express.fonur.workers.dev';
const server = (loadEnv('production', process.cwd(), 'VITE_').VITE_SERVER_URL ?? '').trim();

const hashes = new Set();
for (const page of PAGES) {
	const html = readFileSync(page, 'utf8');
	const handler = /<[a-z][^>]*\son[a-z]+\s*=/i.exec(html.replace(/<script[\s\S]*?<\/script>/gi, ''));
	if (handler) throw new Error(`${page}: an inline handler, which the content policy blocks: ${handler[0]}`);
	for (const [, attrs, body] of html.matchAll(/<script([^>]*)>([\s\S]*?)<\/script>/gi))
		if (!/\ssrc=/.test(attrs) && body.trim()) hashes.add(`'sha256-${createHash('sha256').update(body).digest('base64')}'`);
}

const FONT_CSS = 'https://fonts.googleapis.com';
const FONT_FILES = 'https://fonts.gstatic.com';
const policy = {
	'default-src': ["'self'"],
	// Cloudflare adds its visitor counter to each page as it serves it; the counter reports to the site's own address.
	'script-src': ["'self'", 'https://static.cloudflareinsights.com', ...hashes],
	'style-src': ["'self'", "'unsafe-inline'", FONT_CSS],
	'font-src': ["'self'", FONT_FILES],
	'img-src': ["'self'", 'data:', 'blob:'],
	// The fonts here too: the service worker fetches them to keep a copy. Without a Dispatcher the app asks the MBTA itself.
	'connect-src': ["'self'", ...new Set([server ? new URL(server).origin : 'https://api-v3.mbta.com', LIVE]), FONT_CSS, FONT_FILES],
	'object-src': ["'none'"],
	'base-uri': ["'self'"],
	'form-action': ["'self'"],
	'frame-ancestors': ["'none'"]
};
const lines = {
	'Content-Security-Policy': Object.entries(policy)
		.map(([k, v]) => `${k} ${v.join(' ')}`)
		.join('; '),
	'Strict-Transport-Security': 'max-age=31536000',
	'X-Content-Type-Options': 'nosniff',
	'X-Frame-Options': 'DENY',
	'Referrer-Policy': 'strict-origin-when-cross-origin',
	// Location for check-ins; nothing else is asked for.
	'Permissions-Policy': 'geolocation=(self), camera=(), microphone=(), payment=(), usb=()'
};
const out = ['/*', ...Object.entries(lines).map(([k, v]) => `  ${k}: ${v}`)];
// Cloudflare drops a longer line without saying so.
for (const l of out) if (l.length > 2000) throw new Error(`_headers line too long (${l.length}): ${l.slice(0, 80)}`);
writeFileSync('build/_headers', `${out.join('\n')}\n`);
console.log(`build/_headers: ${hashes.size} inline scripts allowed`);
