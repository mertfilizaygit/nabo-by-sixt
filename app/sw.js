/* Nabo service worker: network first, cache as fallback, so the app opens offline
   but never serves a stale build while online. API calls always go to the network. */
const CACHE = 'nabo-v5';
const SHELL = [
  './', 'index.html', 'data.js', 'loader.js', 'ai.js', 'app.js', 'manifest.webmanifest',
  'icons/icon-192.png', 'icons/icon-512.png', 'icons/apple-touch-icon.png',
  'img/nabo-mark.svg', 'img/nabo-wordmark.svg', 'img/nabo-app-icon.svg', 'img/street-drone.jpg',
  'img/car-hatch.jpg', 'img/car-ev.jpg', 'img/car-estate.jpg', 'img/car-minibus.jpg', 'img/car-camper.jpg',
  'img/car-pickup.jpg', 'img/car-classic.jpg', 'img/car-city.jpg', 'img/car-suv.jpg', 'img/car-cargo.jpg',
  'img/host-garage.jpg'
];

self.addEventListener('install', e => {
  e.waitUntil(caches.open(CACHE).then(c => Promise.allSettled(SHELL.map(u => c.add(u)))).then(() => self.skipWaiting()));
});

self.addEventListener('activate', e => {
  e.waitUntil(caches.keys().then(ks => Promise.all(ks.filter(k => k !== CACHE).map(k => caches.delete(k)))).then(() => self.clients.claim()));
});

self.addEventListener('fetch', e => {
  const req = e.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (url.origin === location.origin && url.pathname.includes('/api/')) return;
  const isFont = /fonts\.(googleapis|gstatic)\.com$/.test(url.hostname);
  if (url.origin !== location.origin && !isFont) return;
  e.respondWith(
    fetch(req).then(res => {
      if (res && (res.ok || res.type === 'opaque')) { const copy = res.clone(); caches.open(CACHE).then(c => c.put(req, copy)); }
      return res;
    }).catch(() => caches.match(req, { ignoreSearch: true }).then(r => r || (req.mode === 'navigate' ? caches.match('index.html') : undefined)))
  );
});
