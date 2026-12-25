// Service worker of the web app: shows notifications that the bot sends through the browser's push service.
self.addEventListener("install", () => self.skipWaiting());
self.addEventListener("activate", e => e.waitUntil(self.clients.claim()));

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
