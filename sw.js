// Cache first, so it opens instantly and works offline.
// Change VERSION with every release: all files then update together.
var VERSION = 'v19', CACHE = 'kid-app-' + VERSION;
var FILES = ['./', 'index.html', 'style.css', 'app.js', 'pages.js', 'voice.js', 'voice.mp3', 'icon.png', 'manifest.json'];
self.addEventListener('install', function (e) {
  self.skipWaiting();
  e.waitUntil(caches.open(CACHE).then(function (c) {
    return c.addAll(FILES.map(function (f) { return new Request(f, { cache: 'reload' }); }));
  }));
});
self.addEventListener('activate', function (e) {
  e.waitUntil(caches.keys().then(function (keys) {
    return Promise.all(keys.filter(function (k) { return k.indexOf('kid-app-') === 0 && k !== CACHE; }).map(function (k) { return caches.delete(k); }));
  }).then(function () { return self.clients.claim(); }));
});
self.addEventListener('fetch', function (e) {
  if (e.request.method !== 'GET' || e.request.url.indexOf(self.location.origin) !== 0) return;
  e.respondWith(caches.open(CACHE).then(function (c) { return c.match(e.request); }).then(function (hit) { return hit || fetch(e.request); }));
});
