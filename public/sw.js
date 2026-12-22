// Service worker: maakt de app offline bruikbaar.
const VERSION = '__VERSION__';
const CACHE = `huisprojecten-${VERSION}`;
const SHELL = ['./', './index.html', './app.js?v=' + VERSION, './app.css?v=' + VERSION, './manifest.webmanifest', './icon.svg', './icon-180.png', './icon-192.png', './icon-512.png', './icons-all.json'];

self.addEventListener('install', (event) => {
  // 'no-cache' = altijd navragen of het bestand veranderd is, nooit blind een oude versie uit de browser nemen
  event.waitUntil(caches.open(CACHE).then((c) => c.addAll(SHELL.map((url) => new Request(url, { cache: 'no-cache' })))).then(() => self.skipWaiting()));
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((k) => k.startsWith('huisprojecten-') && k !== CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim()),
  );
});

self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET' || new URL(req.url).origin !== location.origin) return;
  // de pagina komt meteen van de telefoon, ook bij traag internet. Een nieuwe versie haalt de browser op de
  // achtergrond op: die staat in een nieuwe sw.js, en src/updates.ts zorgt dat de app hem gaat gebruiken
  const wanted = req.mode === 'navigate' ? './index.html' : req;
  event.respondWith(caches.open(CACHE).then((c) => c.match(wanted)).then((hit) => hit || fetch(req)));
});
