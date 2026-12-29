/* Flashduck (Gemini) service worker. Bump VERSION here and in js/app.js at each release. */
const VERSION = '1.3.0';
const PREFIX = 'flashduck-gemini-';
const CACHE = PREFIX + VERSION;
const CORE = ['./', 'index.html', 'styles.css', 'manifest.webmanifest',
  'js/app.js', 'js/strings.js', 'js/face-duck.js', 'js/gemini.js', 'js/audio.js', 'js/dance.js', 'js/rec-worklet.js',
  'face/robot-duck.webp', 'icons/icon.svg', 'icons/maskable.svg', 'icons/icon-192.png', 'icons/icon-512.png', 'icons/maskable-512.png'];

// Empty-file guard: the install fails (the old version stays) if any core file is missing or empty.
self.addEventListener('install', (e) => {
  e.waitUntil((async () => {
    const got = await Promise.all(CORE.map(async (u) => {
      const res = await fetch(new Request(u, { cache: 'reload' }));
      if (!res.ok) throw new Error('core file ' + u + ' HTTP ' + res.status);
      const body = await res.clone().arrayBuffer();
      if (body.byteLength === 0) throw new Error('core file ' + u + ' is empty');
      return [u, res];
    }));
    const c = await caches.open(CACHE);
    await Promise.all(got.map(([u, res]) => c.put(u, res)));
    await self.skipWaiting();
  })());
});
self.addEventListener('activate', (e) => {
  e.waitUntil(caches.keys()
    .then((ks) => Promise.all(ks.filter((k) => k.startsWith(PREFIX) && k !== CACHE).map((k) => caches.delete(k))))
    .then(() => self.clients.claim()));
});
self.addEventListener('fetch', (e) => {
  const req = e.request;
  if (req.method !== 'GET' || new URL(req.url).origin !== location.origin) return;   // Gemini calls never touch the cache
  if (req.mode === 'navigate') {
    e.respondWith(fetch(req).then((r) => {
      if (r.ok) { const copy = r.clone(); caches.open(CACHE).then((c) => c.put('index.html', copy)); }
      return r;
    }).catch(() => caches.open(CACHE).then((c) => c.match('index.html'))));
    return;
  }
  e.respondWith(caches.open(CACHE).then((c) => c.match(req, { ignoreSearch: true })).then((hit) => hit || fetch(req)));
});
