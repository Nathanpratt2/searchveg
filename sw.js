const CACHE_NAME = 'searchveg-shell-v71';
const SHELL_ASSETS = [
  '/',
  '/index.html',
  '/capacitor-bridge.js?v=1.0',
  '/app.js?v=4.0',
  '/mobile-nav.js?v=1.3',
  '/taxonomy.json',
  '/spotlight.json',
  '/style.css?v=4.2',
  '/default.png?v=2.1',
  '/default_darkmode.png?v=2.1',
  '/logo.png',
  '/apple-touch-icon.png',
  '/pwa-192x192.png',
  '/manifest.json',
  '/watch/',
  '/watch/watch.css?v=2.4',
  '/watch/watch.js?v=3.6',
  '/meal-plan/',
  '/meal-plan/meal-plan.css?v=1.0',
  '/meal-plan/meal-plan.js?v=1.1',
  '/match/',
  '/match/match.css?v=1.8',
  '/match/match.js?v=2.4',
  '/videos-initial.json',
  '/vegan/in-season/',
  '/vegan/ingredients/',
  '/digest/',
  '/creators/',
  '/blog/',
  '/about/',
  '/privacy/'
];

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE_NAME).then((cache) => cache.addAll(SHELL_ASSETS)).catch(() => {})
  );
  self.skipWaiting();
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys().then((keys) =>
      Promise.all(keys.filter((k) => k !== CACHE_NAME).map((k) => caches.delete(k)))
    )
  );
  self.clients.claim();
});

self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return;
  if (url.pathname.startsWith('/api/')) return;
  if (url.pathname.endsWith('data.json')) return;

  // Network-first for HTML, core JS/CSS, initial JSON, and daily Shorts feeds so updates appear immediately
  if (
    req.mode === 'navigate' ||
    url.pathname.endsWith('app.js') ||
    url.pathname.endsWith('mobile-nav.js') ||
    url.pathname.endsWith('watch.js') ||
    url.pathname.endsWith('meal-plan.js') ||
    url.pathname.endsWith('match.js') ||
    url.pathname.endsWith('style.css') ||
    url.pathname.endsWith('watch.css') ||
    url.pathname.endsWith('meal-plan.css') ||
    url.pathname.endsWith('match.css') ||
    url.pathname.endsWith('spotlight.json') ||
    url.pathname.endsWith('data-initial.json') ||
    url.pathname.endsWith('videos-initial.json') ||
    url.pathname.endsWith('videos.json')
  ) {
    event.respondWith(
      fetch(req, { cache: 'no-cache' })
        .catch((err) => {
          if (req.signal && req.signal.aborted) throw err;
          return new Promise((r) => setTimeout(r, 300)).then(() => fetch(req, { cache: 'no-cache' }));
        })
        .then((res) => {
          if (res && res.ok) {
            const copy = res.clone();
            caches.open(CACHE_NAME).then((cache) => cache.put(req, copy));
          }
          return res;
        })
        .catch(() =>
          caches.match(req).then((cached) => {
            if (cached) return cached;
            if (req.mode === 'navigate') return url.pathname.startsWith('/watch') ? caches.match('/watch/') : caches.match('/');
            return Response.error();
          })
        )
    );
    return;
  }

  // Cache-first with background refresh for static assets
  event.respondWith(
    caches.match(req).then((cached) => {
      const networkFetch = fetch(req)
        .then((res) => {
          if (res && res.ok) {
            const copy = res.clone();
            caches.open(CACHE_NAME).then((cache) => cache.put(req, copy));
          }
          return res;
        })
        .catch(() => cached);
      return cached || networkFetch;
    })
  );
});
