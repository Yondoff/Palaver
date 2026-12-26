// Lets phones install the app. Nothing is cached: a chat must never show stale messages.
self.addEventListener("install", () => self.skipWaiting());
self.addEventListener("fetch", () => {});
