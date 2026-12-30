// App-Hülle offline verfügbar halten: zuerst Netz, bei Ausfall Zwischenspeicher.
// So ist nach einem Deploy sofort die neue Version da.
const CACHE = 'eisenhornator-20';
const SHELL = ['/', '/app.css', '/js/app.js', '/js/ui.js', '/js/timer.js', '/js/plan.js', '/js/mike5.js', '/js/logic.js', '/js/store.js', '/js/catalog.js',
  '/vendor/firebase-app-compat.js', '/vendor/firebase-firestore-compat.js', '/fonts/archivo.woff2',
  '/icons/emblem.png', '/icons/icon-192.png', '/manifest.webmanifest'];

self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(CACHE).then((c) => c.addAll(SHELL)).then(() => self.skipWaiting()));
});
self.addEventListener('activate', (e) => {
  e.waitUntil(caches.keys().then((keys) => Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k))))
    .then(() => self.clients.claim()));
});
self.addEventListener('fetch', (e) => {
  const url = new URL(e.request.url);
  if (e.request.method !== 'GET' || url.origin !== location.origin) return;
  const key = e.request.mode === 'navigate' ? '/' : e.request;
  e.respondWith(fetch(e.request).then((res) => {
    if (res.ok) { const copy = res.clone(); e.waitUntil(caches.open(CACHE).then((c) => c.put(key, copy))); }
    return res;
  }).catch(async () => (await caches.match(key)) ?? Response.error()));
});
