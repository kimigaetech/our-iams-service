// Offline support: the application shell and modules come from the network and are kept for offline use; a few
// reads (who is signed in, the organization's reference data, operations opened before) are answered from the
// last copy when the network is gone. Writes are never cached: an audit queues its marks itself (offline.js).
const VERSION = "iams-v1";
const SHELL = ["/", "/index.html", "/app.css", "/boot.js", "/favicon.svg", "/manifest.webmanifest", "/js/app.js", "/js/ui.js", "/js/i18n.js", "/js/api.js", "/js/state.js", "/js/dict.js", "/js/dict2.js", "/js/dict3.js", "/js/dict4.js", "/js/dict5.js", "/js/dict6.js"];
const API_KEEP = [/^\/api\/config$/, /^\/api\/rates$/, /^\/api\/auth\/me$/, /^\/api\/org\/boot$/, /^\/api\/org\/ops\/\w+$/, /^\/api\/org\/units\/\w+$/, /^\/api\/org\/dashboard$/];

self.addEventListener("install", (e) => { e.waitUntil(caches.open(VERSION).then((c) => c.addAll(SHELL)).then(() => self.skipWaiting())); });
self.addEventListener("activate", (e) => { e.waitUntil(caches.keys().then((keys) => Promise.all(keys.filter((k) => k !== VERSION).map((k) => caches.delete(k)))).then(() => self.clients.claim())); });

self.addEventListener("fetch", (e) => {
  const req = e.request;
  const url = new URL(req.url);
  if (req.method !== "GET" || url.origin !== location.origin) return;
  if (url.pathname.startsWith("/api/")) {
    if (!API_KEEP.some((re) => re.test(url.pathname))) return;
    e.respondWith(fetch(req).then((res) => {
      if (res.ok) { const copy = res.clone(); caches.open(VERSION).then((c) => c.put(req, copy)); }
      return res;
    }).catch(() => caches.match(req).then((hit) => hit ?? new Response(JSON.stringify({ error: "err.offline" }), { status: 503, headers: { "Content-Type": "application/json" } }))));
    return;
  }
  // The shell and modules: the network first (a new release is never mixed with an old one), the copy offline.
  e.respondWith(fetch(req).then((res) => {
    if (res.ok) { const copy = res.clone(); caches.open(VERSION).then((c) => c.put(req, copy)); }
    return res;
  }).catch(async () => (await caches.match(req, { ignoreSearch: url.pathname === "/" })) ?? (await caches.match("/index.html")) ?? Response.error()));
});
