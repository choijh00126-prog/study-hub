const CACHE_NAME = "life-board-2027-v7";
const PRECACHE = [
  "./",
  "./index.html",
  "./manifest.webmanifest?v=2",
  "./assets/icon-192.png",
  "./assets/icon-512.png",
  "./assets/hero-gate.jpg",
  "./assets/boss-thunder.jpg",
  "./assets/boss-wind.jpg",
  "./assets/boss-earth.jpg",
  "./assets/boss-fire.jpg",
  "./assets/boss-moon.jpg",
  "./assets/boss-water.jpg"
];
self.addEventListener("install", e => {
  e.waitUntil(caches.open(CACHE_NAME).then(c => c.addAll(PRECACHE)).then(() => self.skipWaiting()));
});
self.addEventListener("activate", e => {
  e.waitUntil(
    caches.keys().then(keys => Promise.all(keys.filter(k => k.startsWith("life-board-2027-") && k !== CACHE_NAME).map(k => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});
self.addEventListener("fetch", e => {
  const req = e.request;
  if (req.method !== "GET") return;
  const isDoc = req.mode === "navigate" || req.destination === "document" || req.url.endsWith(".html") || req.url.endsWith("/2027/");
  if (isDoc) {
    e.respondWith(
      fetch(req).then(res => {
        if (res && res.ok) {
          const copy = res.clone();
          caches.open(CACHE_NAME).then(c => c.put(req, copy));
        }
        return res;
      }).catch(() => caches.match(req).then(r => r || caches.match("./index.html")))
    );
    return;
  }
  e.respondWith(
    caches.match(req).then(cached => cached || fetch(req).then(res => {
      if (res && res.ok) {
        const copy = res.clone();
        caches.open(CACHE_NAME).then(c => c.put(req, copy));
      }
      return res;
    }))
  );
});
