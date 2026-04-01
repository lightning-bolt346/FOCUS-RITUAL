/* ============================================================
   SERVICE WORKER — Offline fallback + asset caching
   ============================================================ */

const CACHE_NAME = 'focus-ritual-v1';
const OFFLINE_URL = '/focus-ritual.html';

// Assets to pre-cache on install
const PRECACHE_ASSETS = [
  '/focus-ritual.html',
  '/config.js',
  '/css/base.css',
  '/css/layout.css',
  '/css/timer.css',
  '/css/tasks.css',
  '/css/stats.css',
  '/css/auth.css',
  '/js/app.js',
  '/js/state.js',
  '/js/timer.js',
  '/js/sync.js',
  '/js/tasks.js',
  '/js/stats.js',
  '/js/auth.js',
  '/js/settings.js',
  '/js/sounds.js',
  '/assets/favicon.svg',
  '/assets/icon-192.svg',
  '/assets/icon-512.svg',
  '/manifest.json',
];

self.addEventListener('install', event => {
  event.waitUntil(
    caches.open(CACHE_NAME)
      .then(cache => cache.addAll(PRECACHE_ASSETS))
      .then(() => self.skipWaiting())
  );
});

self.addEventListener('activate', event => {
  event.waitUntil(
    caches.keys().then(keys =>
      Promise.all(keys.filter(k => k !== CACHE_NAME).map(k => caches.delete(k)))
    ).then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', event => {
  // Only handle GET requests
  if (event.request.method !== 'GET') return;

  // For Supabase API calls — network only, no cache
  const url = new URL(event.request.url);
  if (url.hostname.includes('supabase.co') || url.hostname.includes('supabase.io')) {
    return;
  }

  // For CDN resources (fonts, Chart.js) — network first, cache fallback
  if (url.hostname !== self.location.hostname) {
    event.respondWith(
      fetch(event.request)
        .then(res => {
          const clone = res.clone();
          caches.open(CACHE_NAME).then(c => c.put(event.request, clone));
          return res;
        })
        .catch(() => caches.match(event.request))
    );
    return;
  }

  // For same-origin — cache first, network fallback
  event.respondWith(
    caches.match(event.request)
      .then(cached => {
        if (cached) return cached;
        return fetch(event.request)
          .then(res => {
            const clone = res.clone();
            caches.open(CACHE_NAME).then(c => c.put(event.request, clone));
            return res;
          })
          .catch(() => caches.match(OFFLINE_URL));
      })
  );
});
