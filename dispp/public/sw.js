// Minimal service worker so Chrome / Samsung Internet allows "Install App" (fullscreen PWA)
self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', (event) => event.waitUntil(self.clients.claim()));
self.addEventListener('fetch', (event) => {
  // Always network-first so USB/LAN live sync is never stale
  event.respondWith(fetch(event.request));
});
