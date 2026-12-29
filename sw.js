// The deploy workflow replaces the BUILD placeholder below with the commit
// SHA, so this file changes on every deploy. That is what tells the browser a new version
// exists; the page then reloads into it quietly (see app.js). There is no
// version number to bump by hand.
const BUILD = '__BUILD__';
const CACHE_PREFIX = 'standby-';
const CACHE_NAME = `${CACHE_PREFIX}${BUILD}`;
const ASSETS = [
  './',
  './index.html',
  './styles.css',
  './app.js',
  './timer-core.js',
  './activity-log.js',
  './activities.js',
  './graph.js',
  './calendar.js',
  './day.js',
  './backup.js',
  './developer.js',
  './dev-mode.js',
  './debug-log.js',
  './manifest.webmanifest',
  './icons/icon.svg',
  './icons/icon-180.png',
  './icons/icon-192.png',
  './icons/icon-light-180.png',
  './icons/icon-512.png',
];

// All or nothing: if one file cannot be fetched the install is abandoned and the
// previous build, with its complete cache, keeps running.
self.addEventListener('install', (event) => {
  event.waitUntil(
    caches
      .open(CACHE_NAME)
      // cache: 'reload' skips the HTTP cache so the new version's files are stored, not stale copies
      .then((cache) => cache.addAll(ASSETS.map((url) => new Request(url, { cache: 'reload' }))))
      .then(() => self.skipWaiting())
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) =>
        Promise.all(
          keys
            // Other apps share this origin (github.io), so only ever delete StandBy's own caches
            .filter((key) => key.startsWith(CACHE_PREFIX) && key !== CACHE_NAME)
            .map((key) => caches.delete(key))
        )
      )
      .then(() => self.clients.claim())
  );
});

// Cache first: opening the app never waits for the network. Each build's cache holds one
// complete set of files, and a new build arrives through this file changing (see app.js).
self.addEventListener('fetch', (event) => {
  const { request } = event;
  if (request.method !== 'GET') return;
  if (new URL(request.url).origin !== self.location.origin) return;

  event.respondWith(
    caches.open(CACHE_NAME).then(async (cache) => {
      const key = request.mode === 'navigate' ? './index.html' : request;
      const hit = await cache.match(key);
      if (hit) return hit;
      // Refill the cache if something else on this origin emptied it
      const response = await fetch(request);
      if (response.ok) event.waitUntil(cache.put(key, response.clone()));
      return response;
    })
  );
});
