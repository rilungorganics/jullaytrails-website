// Jullay Trails Studio service worker. Deliberately pass-through: it exists only so the
// admin can be installed as an app. It never caches pages, API responses or sessions.
self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', (event) => {
  event.waitUntil((async () => {
    for (const key of await caches.keys()) await caches.delete(key);
    await self.clients.claim();
  })());
});
self.addEventListener('fetch', () => {
  /* no respondWith(): the browser handles every request normally, straight from the network */
});
