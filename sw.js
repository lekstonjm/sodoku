// Service worker : rend le jeu jouable hors ligne.
//
// Stratégie « réseau d'abord » : en ligne, on demande toujours la version à
// jour au serveur (et on met la copie en cache) ; hors ligne, on sert le cache.
// Ainsi tous les fichiers proviennent toujours de la même version du jeu.
const CACHE = 'sudoku3d-v4';

const ASSETS = [
  './',
  'index.html',
  'style.css',
  'manifest.webmanifest',
  'src/main.js',
  'src/engine.js',
  'src/modes.js',
  'src/human.js',
  'src/worker.js',
  'vendor/three.module.min.js',
  'vendor/OrbitControls.js',
  'icons/icon.svg',
  'icons/icon-192.png',
  'icons/icon-512.png',
  'icons/apple-touch-icon.png',
];

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE)
      .then((c) => c.addAll(ASSETS.map((url) => new Request(url, { cache: 'reload' }))))
      .then(() => self.skipWaiting()),
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim()),
  );
});

self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET' || new URL(req.url).origin !== self.location.origin) return;

  event.respondWith((async () => {
    const cache = await caches.open(CACHE);
    try {
      // `no-cache` : le navigateur revalide auprès du serveur au lieu d'utiliser son cache HTTP.
      const res = await fetch(req, { cache: 'no-cache' });
      if (res.ok) event.waitUntil(cache.put(req, res.clone()));
      return res;
    } catch {
      const cached = await cache.match(req, { ignoreSearch: req.mode === 'navigate' });
      return cached || (req.mode === 'navigate' && (await cache.match('./'))) || Response.error();
    }
  })());
});
