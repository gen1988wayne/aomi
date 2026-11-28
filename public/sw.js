/* AOMI service worker: opens the till and kitchen screens without internet.
   - App files (/_next/static, icons): cache first (they are versioned).
   - Pages: network first, last good copy when offline.
   - Live data (kitchen feed, order status), auth and server actions: never cached. */
const VERSION = "aomi-v3";
const STATIC = `${VERSION}-static`;
const PAGES = `${VERSION}-pages`;

self.addEventListener("install", () => self.skipWaiting());
self.addEventListener("activate", (e) => {
  e.waitUntil(
    caches.keys().then((keys) => Promise.all(keys.filter((k) => !k.startsWith(VERSION)).map((k) => caches.delete(k)))).then(() => self.clients.claim()),
  );
});
self.addEventListener("message", (e) => {
  if (e.data === "clear") e.waitUntil(caches.delete(PAGES));
  // First visit: the page loaded before this worker existed, so cache it now.
  if (e.data && e.data.type === "cache-page" && typeof e.data.url === "string") {
    const url = new URL(e.data.url, self.location.origin);
    if (url.origin === self.location.origin && !NEVER.some((r) => r.test(url.pathname))) {
      e.waitUntil(
        fetch(url, { credentials: "include" })
          .then((res) => (res.ok && !res.redirected ? caches.open(PAGES).then((c) => c.put(url.href, res)) : undefined))
          .catch(() => {}),
      );
    }
  }
});

const NEVER = [/^\/auth\//, /^\/login/, /^\/signup/, /^\/k\/[^/]+\/feed/, /^\/t\/[^/]+\/status/, /^\/api\//];

self.addEventListener("fetch", (e) => {
  const req = e.request;
  if (req.method !== "GET") return;
  const url = new URL(req.url);
  if (url.origin !== self.location.origin || NEVER.some((r) => r.test(url.pathname))) return;

  if (url.pathname.startsWith("/_next/static/") || /\.(png|svg|ico|woff2?)$/.test(url.pathname)) {
    e.respondWith(
      caches.match(req).then(
        (hit) =>
          hit ||
          fetch(req).then((res) => {
            // Clone now: once the page starts reading the body it can't be cloned.
            if (res.ok) {
              const copy = res.clone();
              e.waitUntil(caches.open(STATIC).then((c) => c.put(req, copy)));
            }
            return res;
          }),
      ),
    );
    return;
  }

  if (req.mode === "navigate") {
    e.respondWith(
      fetch(req)
        .then((res) => {
          if (res.ok && !res.redirected && res.type === "basic") {
            const copy = res.clone();
            e.waitUntil(caches.open(PAGES).then((c) => c.put(req, copy)));
          }
          return res;
        })
        .catch(() => caches.open(PAGES).then((c) => c.match(req, { ignoreSearch: false })).then((hit) => hit || caches.match("/offline.html"))),
    );
  }
});
