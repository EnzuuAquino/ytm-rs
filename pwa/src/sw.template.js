// YTML service worker: keeps the app shell offline. API and audio always go to the network
// (downloaded songs play from IndexedDB in the page). Covers come from the network, or
// with no connection from the ones kept with downloads.
const VERSION = "__VERSION__";
const CACHE = "ytml-shell-" + VERSION;
const FILES = __FILES__;
/** How long the page may take to come from the server before the saved one is used (ms). */
const NAV_WAIT = 3000;

self.addEventListener("install", (event) => {
  event.waitUntil(caches.open(CACHE).then((c) => c.addAll(FILES)).then(() => self.skipWaiting()));
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((k) => k.startsWith("ytml-shell-") && k !== CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim()),
  );
});

self.addEventListener("fetch", (event) => {
  const req = event.request;
  if (req.method !== "GET") return;
  const url = new URL(req.url);
  if (url.origin !== self.location.origin) {
    if (req.destination === "image" && isCoverHost(url.hostname)) {
      event.respondWith(fetch(req).catch(() => keptCover(url).then((r) => r || Response.error())));
    }
    return;
  }
  if (url.pathname.startsWith("/api/") || url.pathname === "/health" || url.pathname === "/test") return;
  if (req.mode === "navigate") {
    // The page itself: fresh when online, the saved one when not. With a VPN on (Tailscale)
    // and no signal, the request can hang instead of failing: after NAV_WAIT the saved one.
    const saved = () => caches.match("/", { cacheName: CACHE });
    const net = fetch(req);
    const late = new Promise((resolve) => setTimeout(resolve, NAV_WAIT));
    event.respondWith(
      Promise.race([net, late.then(() => saved().then((r) => r || net))])
        .catch(() => saved().then((r) => r || Response.error())),
    );
    return;
  }
  event.respondWith(caches.match(req, { cacheName: CACHE }).then((r) => r || fetch(req)));
});

// Covers kept with downloads: IndexedDB "ytml", store "covers" (see src/store.ts, whose
// NAME, VERSION and stores this must match), by the key of src/dlcore.ts's coverKey.
const STORES = ["songs", "groups", "parts", "audio", "covers"];

function isCoverHost(host) {
  return ["googleusercontent.com", "ytimg.com", "ggpht.com"].some((d) => host === d || host.endsWith("." + d));
}

function coverKey(u) {
  if (u.hostname.endsWith("ytimg.com")) return u.hostname + u.pathname.replace(/\/[^/]*$/, "/");
  return u.hostname + u.pathname.replace(/=[^/]*$/, "");
}

function keptCover(url) {
  return new Promise((resolve) => {
    const open = indexedDB.open("ytml", 1);
    open.onupgradeneeded = () => {
      for (const s of STORES) if (!open.result.objectStoreNames.contains(s)) open.result.createObjectStore(s);
    };
    open.onerror = () => resolve(null);
    open.onsuccess = () => {
      const db = open.result;
      try {
        const get = db.transaction("covers").objectStore("covers").get(coverKey(url));
        get.onsuccess = () => { db.close(); resolve(get.result ? new Response(get.result) : null); };
        get.onerror = () => { db.close(); resolve(null); };
      } catch {
        db.close();
        resolve(null);
      }
    };
  });
}
