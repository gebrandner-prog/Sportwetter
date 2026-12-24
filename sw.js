// Sportwetter – Service Worker: App-Hülle offline, Wetterdaten immer frisch aus dem Netz
const VERSION = 'sportwetter-v6';
const HUELLE = ['./', 'index.html', 'css/app.css?v=6', 'js/kern.js?v=6', 'js/app.js?v=6', 'img/hausberg.webp?v=6', 'img/hausberg-schnee.webp?v=6', 'manifest.json', 'icon-192.png'];
self.addEventListener('install', e => {
  e.waitUntil(caches.open(VERSION).then(c => c.addAll(HUELLE.map(u => new Request(u, { cache: 'no-cache' })))).then(() => self.skipWaiting()));
});
self.addEventListener('activate', e => {
  // Nur eigene alte Stände löschen: Andere Apps auf derselben Adresse haben eigene Speicher
  e.waitUntil(caches.keys().then(k => Promise.all(k.filter(x => x.startsWith('sportwetter-') && x !== VERSION).map(x => caches.delete(x)))).then(() => self.clients.claim()));
});
self.addEventListener('fetch', e => {
  const url = new URL(e.request.url);
  if (e.request.method !== 'GET' || url.origin !== location.origin) return; // Wetterdaten nie aus dem Cache
  const seite = e.request.mode === 'navigate';
  e.respondWith(fetch(e.request).then(r => {
    // Seitenaufrufe mit Standort (?lat=…) nicht einzeln speichern, Fehlerseiten gar nicht
    if (r.ok && !(seite && url.search)) { const kopie = r.clone(); e.waitUntil(caches.open(VERSION).then(c => c.put(e.request, kopie))); }
    return r;
  }).catch(() => caches.match(e.request, { ignoreSearch: seite }).then(r => r || (seite ? caches.match('index.html') : Response.error()))));
});
