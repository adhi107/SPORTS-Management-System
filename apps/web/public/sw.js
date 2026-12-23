const CACHE = "sportiva-offline-v1";
self.addEventListener("install", event => {
  event.waitUntil(caches.open(CACHE).then(cache => cache.addAll(["/offline.html", "/offline.css"])));
});
self.addEventListener("activate", event => {
  event.waitUntil(Promise.all([
    self.clients.claim(),
    caches.keys().then(keys => Promise.all(keys.filter(key => key.startsWith("sportiva-offline-") && key !== CACHE)
      .map(key => caches.delete(key)))),
  ]));
});
self.addEventListener("fetch", event => {
  if (new URL(event.request.url).pathname === "/offline.css") {
    event.respondWith(caches.match(event.request).then(cached => cached || fetch(event.request)));
    return;
  }
  if (event.request.method !== "GET" || event.request.mode !== "navigate" ||
      new URL(event.request.url).pathname.startsWith("/api/")) return;
  event.respondWith(fetch(event.request).catch(() => caches.match("/offline.html")));
});
