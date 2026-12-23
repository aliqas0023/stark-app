// Stark's old web app kept a copy of itself on phones (an offline copy under this same name), so those phones kept
// opening the old app. This replaces it once: the old copy is deleted and the page reloads from the website.
self.addEventListener("install", () => self.skipWaiting());
self.addEventListener("activate", (event) => {
  event.waitUntil((async () => {
    for (const key of await caches.keys()) await caches.delete(key);
    await self.registration.unregister();
    for (const client of await self.clients.matchAll({ type: "window" })) client.navigate(client.url);
  })());
});
