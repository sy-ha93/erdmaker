// The build (`build/sw.ts`) replaces the two placeholders: the version is
// over the paths and bytes of every file listed, so a build whose files
// differ in any byte installs a new worker with a new cache (FR-17).
const VERSION = '__ERDMAKER_VERSION__';
const FILES = '__ERDMAKER_FILES__';
const CACHE = `erdmaker-${VERSION}`;

self.addEventListener('install', (event) => {
  event.waitUntil(
    (async () => {
      const cache = await caches.open(CACHE);
      // Past the HTTP cache: a server sending `max-age` would otherwise hand
      // the old build's files to the new cache.
      await cache.addAll(
        FILES.map((path) => new Request(path, { cache: 'reload' })),
      );
      await self.skipWaiting();
    })(),
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    (async () => {
      for (const key of await caches.keys()) {
        if (key.startsWith('erdmaker-') && key !== CACHE) {
          await caches.delete(key);
        }
      }
      await self.clients.claim();
    })(),
  );
});

self.addEventListener('fetch', (event) => {
  const request = event.request;
  if (
    request.method !== 'GET' ||
    new URL(request.url).origin !== self.location.origin
  ) {
    return;
  }
  event.respondWith(
    (async () => {
      const cache = await caches.open(CACHE);
      const cached =
        request.mode === 'navigate'
          ? await cache.match(new URL('./', self.registration.scope).href)
          : // The page's requests carry headers the cached responses vary on.
            await cache.match(request, { ignoreVary: true });
      return cached ?? fetch(request);
    })(),
  );
});
