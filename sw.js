// Offline support: everything the site needs is cached on first load. No request ever goes to another site.
const CACHE = "sign-capture-2026-12-04a";
const FILES = ["./", "index.html", "review.html", "style.css", "app.js", "review.js", "store.js", "words.csv",
  "vendor/jszip/jszip.min.js", "vendor/mediapipe/vision_bundle.mjs", "vendor/mediapipe/holistic_landmarker.task",
  "vendor/mediapipe/wasm/vision_wasm_internal.js", "vendor/mediapipe/wasm/vision_wasm_internal.wasm"];

self.addEventListener("install", e => {
  e.waitUntil(caches.open(CACHE).then(c => c.addAll(FILES)).then(() => self.skipWaiting()));
});
self.addEventListener("activate", e => {
  e.waitUntil(caches.keys().then(ks => Promise.all(ks.filter(k => k !== CACHE).map(k => caches.delete(k)))).then(() => self.clients.claim()));
});
self.addEventListener("fetch", e => {
  const u = new URL(e.request.url);
  if (e.request.method !== "GET" || u.origin !== location.origin) return;
  // small app files: network first (picks up fixes), cache when offline. Big vendor files: cache first.
  if (u.pathname.includes("/vendor/")) {
    e.respondWith(caches.match(e.request, { ignoreSearch: true }).then(r => r || fetch(e.request)));
  } else {
    const ctl = new AbortController(); setTimeout(() => ctl.abort(), 5000);   // weak signal: fall back to the cache
    e.respondWith(fetch(e.request, { signal: ctl.signal }).then(r => {
      if (r.ok) { const copy = r.clone(); caches.open(CACHE).then(c => c.put(e.request, copy)); }
      return r;
    }).catch(() => caches.match(e.request, { ignoreSearch: true })));
  }
});
