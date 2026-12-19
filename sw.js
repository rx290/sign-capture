// Offline support: everything the site needs is cached on first use. No request ever goes to another site.
const CACHE = "sign-capture-2026-12-19a";
const FILES = ["./", "index.html", "review.html", "style.css", "app.js", "review.js", "store.js", "words.csv", "list788.json", "vendor/jszip/jszip.min.js"];
// The big MediaPipe files (about 23 MB) are cached when the page first loads them, so a slow connection downloads them once.
// The page sends "warm" after the tracker has loaded; anything still missing from the cache is fetched then.
const BIG = ["vendor/mediapipe/vision_bundle.mjs", "vendor/mediapipe/holistic_landmarker.task",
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
  // only this app's own files: reference clips (rx290/psl-ref-clips, same origin) stream from the network, never cached here
  if (!u.pathname.startsWith(new URL(self.registration.scope).pathname)) return;
  // small app files: network first (picks up fixes), cache when offline. Big vendor files: cache first.
  if (u.pathname.includes("/vendor/")) {
    e.respondWith(caches.match(e.request, { ignoreSearch: true }).then(r => r || fetch(e.request).then(r => {
      if (r.ok && r.status === 200) { const copy = r.clone(); caches.open(CACHE).then(c => c.put(e.request.url.split("?")[0], copy)); }
      return r;
    })));
  } else {
    const ctl = new AbortController(); setTimeout(() => ctl.abort(), 5000);   // weak signal: fall back to the cache
    e.respondWith(fetch(e.request, { signal: ctl.signal }).then(r => {
      if (r.ok) { const copy = r.clone(); caches.open(CACHE).then(c => c.put(e.request, copy)); }
      return r;
    }).catch(() => caches.match(e.request, { ignoreSearch: true }).then(r => r || fetch(e.request))));
  }
});
self.addEventListener("message", e => {
  if (e.data !== "warm") return;
  e.waitUntil(caches.open(CACHE).then(async c => {
    for (const f of BIG) if (!(await c.match(f, { ignoreSearch: true }))) await c.add(f);
  }));
});
