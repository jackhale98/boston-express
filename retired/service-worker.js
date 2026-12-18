// The old address's service worker, replaced by one that removes itself: it clears the cached app and
// sends any open window to standclear.org, so a phone that installed the old site stops running it.
self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', (event) => {
	event.waitUntil(
		(async () => {
			for (const k of await caches.keys()) await caches.delete(k);
			await self.registration.unregister();
			for (const c of await self.clients.matchAll({ type: 'window' })) c.navigate('https://standclear.org/' + new URL(c.url).hash);
		})()
	);
});
