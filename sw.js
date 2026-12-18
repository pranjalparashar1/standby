// The deploy workflow replaces the BUILD placeholder below with the commit
// SHA, so this file changes on every deploy. That is what tells the browser a new version
// exists; the page then reloads into it quietly (see app.js). There is no
// version number to bump by hand.
const BUILD = '__BUILD__';
const CACHE_NAME = `standby-${BUILD}`;
const ASSETS = [
  './',
  './index.html',
  './styles.css',
  './app.js',
  './timer-core.js',
  './manifest.webmanifest',
  './icons/icon.svg',
  './icons/icon-180.png',
  './icons/icon-192.png',
  './icons/icon-light-180.png',
  './icons/icon-512.png',
];

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches
      .open(CACHE_NAME)
      // cache: 'reload' skips the HTTP cache so the new version's files are stored, not stale copies
      .then((cache) => cache.addAll(ASSETS.map((url) => new Request(url, { cache: 'reload' }))))
  );
  self.skipWaiting();
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) =>
        Promise.all(keys.filter((key) => key !== CACHE_NAME).map((key) => caches.delete(key)))
      )
      .then(() => self.clients.claim())
  );
});

// Network-first, with the offline cache as fallback. Files other than the page itself
// are revalidated with the server instead of read from the HTTP cache, so a new deploy
// shows up at once. (A navigation request can't be re-created with options, so it is
// fetched as it is.)
self.addEventListener('fetch', (event) => {
  const { request } = event;
  if (request.method !== 'GET') return;
  const networkRequest =
    request.mode === 'navigate' ? request : new Request(request, { cache: 'no-cache' });
  event.respondWith(
    fetch(networkRequest)
      .then((response) => {
        if (response && response.status === 200 && response.type === 'basic') {
          const copy = response.clone();
          caches.open(CACHE_NAME).then((cache) => cache.put(request, copy));
        }
        return response;
      })
      .catch(() => caches.match(request))
  );
});
