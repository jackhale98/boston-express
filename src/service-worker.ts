/// <reference types="@sveltejs/kit" />
/// <reference no-default-lib="true"/>
/// <reference lib="esnext" />
/// <reference lib="webworker" />
// Offline shell: the app and its static files are precached; fonts are cached as they load.
// Live MBTA data is never cached here; the app keeps its own last-known copy.
import { assets, immutable } from '$app/manifest';
import { version } from '$app/env';

const sw = self as unknown as ServiceWorkerGlobalScope;
const SHELL = `shell-${version}`;
const FONTS = 'fonts-v1';
const OLDMAP = 'oldmap-v1';
// Bumped whenever the music files are re-recorded: the old copies are dropped when the new worker takes over.
const MUSIC = 'music-v2';
// The survey images (tens of MB at full zoom) are cached as they are viewed, never precached.
const isOldTile = (p: string) => /\/data\/(?:cities\/[^/]+\/)?oldmap\/z/.test(p);
// So is the music (about 1.5 MB a version): only what a player actually hears is downloaded, once.
const isMusic = (p: string) => /\/music\/[^/]+\.(ogg|m4a)$/.test(p);
// Manifest paths are relative to the base path; the worker's scope is that base.
const abs = (p: string) => new URL(p.replace(/^\//, ''), sw.registration.scope).pathname;
const ASSETS = ['', ...immutable.map((x) => x.path), ...assets.map((x) => x.path)].map(abs).filter((p) => !isOldTile(p) && !isMusic(p));

sw.addEventListener('install', (event) => {
	// Add files one by one so a single missing file can't block an update.
	event.waitUntil(
		caches
			.open(SHELL)
			.then((c) => Promise.allSettled(ASSETS.map((a) => c.add(a))))
			.then(() => sw.skipWaiting())
	);
});

sw.addEventListener('activate', (event) => {
	event.waitUntil(
		caches
			.keys()
			.then((keys) => Promise.all(keys.filter((k) => k !== SHELL && k !== FONTS && k !== OLDMAP && k !== MUSIC).map((k) => caches.delete(k))))
			.then(() => sw.clients.claim())
	);
});

sw.addEventListener('fetch', (event) => {
	const req = event.request;
	if (req.method !== 'GET') return;
	const url = new URL(req.url);

	if (url.hostname === 'fonts.googleapis.com' || url.hostname === 'fonts.gstatic.com') {
		event.respondWith(
			caches.open(FONTS).then(async (c) => {
				const hit = await c.match(req);
				if (hit) return hit;
				const res = await fetch(req);
				if (res.ok) c.put(req, res.clone());
				return res;
			})
		);
		return;
	}
	if (url.origin !== sw.location.origin) return;
	if (isOldTile(url.pathname) || isMusic(url.pathname)) {
		event.respondWith(
			caches.open(isMusic(url.pathname) ? MUSIC : OLDMAP).then(async (c) => {
				const hit = await c.match(req);
				if (hit) return hit;
				const res = await fetch(req);
				if (res.ok) c.put(req, res.clone());
				return res;
			})
		);
		return;
	}

	event.respondWith(
		(async () => {
			const cache = await caches.open(SHELL);
			const path = url.pathname;
			// Opening the app: the page from the network if it answers within two seconds, otherwise the copy kept
			// here straight away (a slow or underground connection shouldn't hold the app on a blank screen). The
			// network answer still lands in the browser's cache for next time.
			if (req.mode === 'navigate') {
				const kept = await cache.match(abs(''));
				if (kept) {
					const net = fetch(req).catch(() => null);
					const quick = await Promise.race([net, new Promise<null>((r) => setTimeout(() => r(null), 2000))]);
					if (quick && quick.ok) return quick;
					return kept;
				}
			}
			// The page itself is network-first so a new deploy shows up on the next open; so are the data
			// files (networks, the almanac), which the nightly jobs change between app releases. Hashed
			// build files and icons are cache-first.
			if (req.mode !== 'navigate' && ASSETS.includes(path) && !path.includes('/data/')) {
				const hit = await cache.match(path);
				if (hit) return hit;
			}
			try {
				const res = await fetch(req);
				return res;
			} catch {
				// Offline: the cached data file, or for a navigation the app shell (hash routing does the rest).
				if (req.mode !== 'navigate') {
					const hit = await cache.match(path);
					if (hit) return hit;
				}
				const shell = (await cache.match(req)) ?? (await cache.match(abs('')));
				return shell ?? new Response('Offline', { status: 503 });
			}
		})()
	);
});

// Push from the Dispatcher: cargo running late, held or delivered while the app was closed.
sw.addEventListener('push', (event) => {
	let d: { title?: string; body?: string; tag?: string; url?: string } = {};
	try {
		d = event.data?.json() ?? {};
	} catch {
		d = { body: event.data?.text() };
	}
	event.waitUntil(
		sw.registration.showNotification(d.title ?? 'Stand Clear', {
			body: d.body ?? '',
			tag: d.tag ?? 'bx',
			icon: 'icon-192.png',
			badge: 'icon-192.png',
			data: { url: d.url ?? '#/' }
		})
	);
});

sw.addEventListener('notificationclick', (event) => {
	event.notification.close();
	const url = `${sw.registration.scope}${event.notification.data?.url ?? '#/'}`;
	event.waitUntil(
		sw.clients.matchAll({ type: 'window' }).then((list) => {
			const open = list[0] as WindowClient | undefined;
			if (open) return open.navigate(url).then((c) => c?.focus());
			return sw.clients.openWindow(url);
		})
	);
});
