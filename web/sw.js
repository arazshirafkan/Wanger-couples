// Service worker of the web app: keeps a copy of the app's own files for when there is no connection, and shows notifications.
const FILES = "files";
self.addEventListener("install", () => self.skipWaiting());
self.addEventListener("activate", e => e.waitUntil(self.clients.claim()));

// The network comes first, so an update is never held back. Only this site's files are kept, never anybody's data.
self.addEventListener("fetch", e => {
  const url = new URL(e.request.url);
  if (e.request.method !== "GET" || url.origin !== location.origin || url.pathname.startsWith("/rest/") || url.pathname.startsWith("/auth/")) return;
  const key = e.request.mode === "navigate" ? url.origin + url.pathname : e.request.url;  // without ?code=… or ?join=…
  e.respondWith((async () => {
    const files = await caches.open(FILES);
    try {
      const r = await fetch(e.request);
      if (r.ok && !r.redirected) e.waitUntil(files.put(key, r.clone()));
      return r;
    } catch (err) {
      const kept = await files.match(key);
      if (kept) return kept;
      throw err;
    }
  })());
});

self.addEventListener("push", e => {
  let d = {};
  try { d = e.data.json(); } catch { /* an empty message still has to show something */ }
  e.waitUntil(self.registration.showNotification(d.title || "💞", {
    body: d.body || "", tag: d.tag, renotify: !!d.tag, icon: "icons/192.png", badge: "icons/badge.png", data: { go: d.go || "home" } }));
});
self.addEventListener("notificationclick", e => {
  e.notification.close();
  const go = e.notification.data?.go || "home";
  e.waitUntil((async () => {
    const [open] = await self.clients.matchAll({ type: "window" });
    if (open) { open.postMessage({ go }); return open.focus(); }
    return self.clients.openWindow("./?go=" + encodeURIComponent(go));
  })());
});
