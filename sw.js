// Service worker : rend le jeu jouable hors ligne.
//
// Stratégie « stale-while-revalidate » : on répond tout de suite avec la copie
// en cache, et on la met à jour en arrière-plan. Une nouvelle version déployée
// est donc prise en compte au lancement suivant, sans rien changer ici.
// Changer CACHE ne sert qu'à forcer un nettoyage complet.
const CACHE = 'sudoku3d-v2';

const ASSETS = [
  './',
  'index.html',
  'style.css',
  'manifest.webmanifest',
  'src/main.js',
  'src/engine.js',
  'src/modes.js',
  'src/worker.js',
  'vendor/three.module.min.js',
  'vendor/OrbitControls.js',
  'icons/icon.svg',
  'icons/icon-192.png',
  'icons/icon-512.png',
  'icons/apple-touch-icon.png',
];

self.addEventListener('install', (event) => {
  event.waitUntil(caches.open(CACHE).then((c) => c.addAll(ASSETS)).then(() => self.skipWaiting()));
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
    // Les navigations (« /sudoku/?x=… ») retombent sur la page d'accueil en cache.
    const cached = await cache.match(req, { ignoreSearch: req.mode === 'navigate' });
    const network = fetch(req)
      .then((res) => {
        if (res.ok) cache.put(req, res.clone());
        return res;
      })
      .catch(() => null);
    if (cached) {
      event.waitUntil(network);
      return cached;
    }
    return (await network) || (req.mode === 'navigate' && (await cache.match('./'))) || Response.error();
  })());
});
