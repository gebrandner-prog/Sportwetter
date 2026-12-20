// Sportwetter – Service Worker: App-Hülle offline, Wetterdaten immer frisch aus dem Netz
const VERSION = 'sportwetter-v5';
const HUELLE = ['./', 'index.html', 'css/app.css?v=5', 'js/kern.js?v=5', 'js/app.js?v=5', 'manifest.json', 'icon-192.png'];
self.addEventListener('install', e => {
  e.waitUntil(caches.open(VERSION).then(c => c.addAll(HUELLE.map(u => new Request(u, { cache: 'no-cache' })))).then(() => self.skipWaiting()));
});
self.addEventListener('activate', e => {
  e.waitUntil(caches.keys().then(k => Promise.all(k.filter(x => x !== VERSION).map(x => caches.delete(x)))).then(() => self.clients.claim()));
});
self.addEventListener('fetch', e => {
  const url = new URL(e.request.url);
  if (url.origin !== location.origin) return; // Wetterdaten nie aus dem Cache
  e.respondWith(fetch(e.request).then(r => {
    const kopie = r.clone(); caches.open(VERSION).then(c => c.put(e.request, kopie)); return r;
  }).catch(() => caches.match(e.request)));
});
