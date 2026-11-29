const CACHE_NAME = 'gtd-v7';
const ASSETS = [
  'index.html',
  'inbox.html',
  'actions.html',
  'projects.html',
  'lists.html',
  'horizons.html',
  'review.html',
  'settings.html',
  'search.html',
  'templates.html',
  'css/style.css',
  'js/storage.js',
  'js/gtd.js',
  'js/app.js',
  'js/edit.js',
  'js/ui-home.js',
  'js/ui-inbox.js',
  'js/ui-actions.js',
  'js/ui-projects.js',
  'js/ui-lists.js',
  'js/ui-horizons.js',
  'js/ui-review.js',
  'js/ui-guided.js',
  'js/ui-settings.js',
  'js/ui-search.js',
  'js/ui-templates.js',
  'manifest.json',
  'icons/icon.svg',
  'icons/icon-192.png',
  'icons/icon-512.png',
  'icons/icon-maskable-512.png',
  'icons/apple-touch-icon.png',
];

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE_NAME).then((cache) => cache.addAll(ASSETS.map((url) => new Request(url, { cache: 'reload' }))))
  );
  self.skipWaiting();
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys().then((keys) => Promise.all(keys.filter((k) => k !== CACHE_NAME).map((k) => caches.delete(k))))
  );
  self.clients.claim();
});

self.addEventListener('fetch', (event) => {
  if (event.request.method !== 'GET') return;
  event.respondWith(
    fetch(event.request)
      .then((response) => {
        const clone = response.clone();
        caches.open(CACHE_NAME).then((cache) => cache.put(event.request, clone));
        return response;
      })
      // Hors-ligne : les pages à paramètres (lists.html?tab=…) retombent sur la page en cache.
      .catch(() => caches.match(event.request, { ignoreSearch: true }))
  );
});
