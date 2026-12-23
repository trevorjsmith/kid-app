// Serve from cache right away (works offline), refresh in the background.
var CACHE = 'kid-app-v1';
var FILES = ['./', 'index.html', 'style.css', 'app.js', 'icon.png', 'manifest.json'];
self.addEventListener('install', function (e) {
  self.skipWaiting();
  e.waitUntil(caches.open(CACHE).then(function (c) { return c.addAll(FILES); }));
});
self.addEventListener('activate', function (e) { e.waitUntil(self.clients.claim()); });
self.addEventListener('fetch', function (e) {
  if (e.request.method !== 'GET' || e.request.url.indexOf(self.location.origin) !== 0) return;
  var fresh = fetch(e.request).then(function (r) {
    if (!r.ok) return r;
    var copy = r.clone();
    return caches.open(CACHE).then(function (c) { return c.put(e.request, copy); }).then(function () { return r; });
  });
  e.waitUntil(fresh.catch(function () {}));
  e.respondWith(caches.match(e.request).then(function (hit) { return hit || fresh; }));
});
