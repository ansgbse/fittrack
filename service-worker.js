const RELEASE = '5.2.1';
const SCOPE = new URL(self.registration.scope);
const CACHE_PREFIX = 'fittrack-shell:' + SCOPE.pathname + ':v';
const CACHE_NAME = CACHE_PREFIX + RELEASE;
const APP_FILES = [
  './', './index.html', './manifest.json',
  './styles.css', './workout52.css', './equipment.css', './cardio52.css', './nutrition-assistant.css',
  './data-backup.js', './exercise-library.js', './training-assistant.js',
  './equipment.js', './cardio52.js', './nutrition-assistant.js', './app.js', './zxing-browser.min.js',
  './icon.svg', './icon-192.png', './icon-512.png', './apple-touch-icon.png'
].map(path => new URL(path, SCOPE).href);
const SHELL_URLS = new Set(APP_FILES);

self.addEventListener('install', event => {
  // Stage a complete release before it can take control, avoiding a mixture
  // of old HTML and new JavaScript in any open workout.
  event.waitUntil(caches.open(CACHE_NAME).then(cache =>
    cache.addAll(APP_FILES.map(url => new Request(url, { cache: 'reload' })))
  ));
  // Do not skip waiting. The old release stays coherent until all of its
  // tabs / installed-app windows close; no reload interrupts a workout.
});

self.addEventListener('activate', event => {
  event.waitUntil((async () => {
    const keys = await caches.keys();
    await Promise.all(keys
      .filter(key => key.startsWith(CACHE_PREFIX) && key !== CACHE_NAME)
      .map(key => caches.delete(key)));
    // Old unscoped releases may still be used by other copies on this host.
    // Leave them alone, as well as unrelated GitHub Pages apps' caches.
    await self.clients.claim();
  })());
});

self.addEventListener('fetch', event => {
  const request = event.request;
  if (request.method !== 'GET') return;
  const url = new URL(request.url);
  if (url.origin !== SCOPE.origin || !url.pathname.startsWith(SCOPE.pathname)) return;
  const isHomeNavigation = request.mode === 'navigate' &&
    (url.pathname === SCOPE.pathname || url.pathname === new URL('./index.html', SCOPE).pathname);
  const match = isHomeNavigation ? SCOPE.href : url.href;
  if (!SHELL_URLS.has(match)) return;

  // Cache only the fixed offline shell: never capture online API responses
  // or user-created photos. Local diary and photos are stored by the app.
  event.respondWith((async () => {
    const cache = await caches.open(CACHE_NAME);
    return await cache.match(match) || await fetch(request);
  })());
});
