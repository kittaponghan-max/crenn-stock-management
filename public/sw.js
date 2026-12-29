const CACHE_NAME = 'crenn-stock-v2';
const urlsToCache = [
  '/manifest.json'
];

self.addEventListener('install', event => {
  self.skipWaiting();
  event.waitUntil(
    caches.open(CACHE_NAME)
      .then(cache => cache.addAll(urlsToCache))
      .catch(() => {})
  );
});

self.addEventListener('activate', event => {
  event.waitUntil(
    caches.keys()
      .then(cacheNames =>
        Promise.all(
          cacheNames
            .filter(name => name !== CACHE_NAME)
            .map(name => caches.delete(name))
        )
      )
      .then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', event => {
  const req = event.request;
  if (req.method !== 'GET') return;

  const isNavigation =
    req.mode === 'navigate' ||
    req.destination === 'document' ||
    req.url.endsWith('/index.html') ||
    req.url.endsWith('/');

  // Network-first for HTML / navigation / CSS / JS so newly published updates appear immediately
  if (
    isNavigation ||
    req.destination === 'style' ||
    req.destination === 'script'
  ) {
    event.respondWith(
      fetch(req)
        .then(networkRes => {
          if (networkRes && networkRes.ok) {
            const copy = networkRes.clone();
            caches.open(CACHE_NAME).then(cache => cache.put(req, copy)).catch(() => {});
          }
          return networkRes;
        })
        .catch(() => caches.match(req))
    );
    return;
  }

  // Fallback cache-then-network for static icons/manifest
  event.respondWith(
    caches.match(req).then(cached => cached || fetch(req).catch(() => undefined))
  );
});
