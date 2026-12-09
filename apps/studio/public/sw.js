/* global self, caches, fetch, URL, Response */

const CACHE_PREFIX = "dabang-local-sw-";
const CACHE_NAME = `${CACHE_PREFIX}v1`;
const PRECACHE_URLS = ["/", "/index.html", "/site.manifest", "/favicon.svg"];
const PRECACHE_ASSET_PATHS = new Set(["/site.manifest", "/favicon.svg"]);

self.addEventListener("install", (event) => {
  event.waitUntil(
    caches
      .open(CACHE_NAME)
      .then((cache) => cache.addAll(PRECACHE_URLS))
      .then(() => self.skipWaiting()),
  );
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) =>
        Promise.all(
          keys
            .filter((key) => key.startsWith(CACHE_PREFIX) && key !== CACHE_NAME)
            .map((key) => caches.delete(key)),
        ),
      )
      .then(() => self.clients.claim()),
  );
});

self.addEventListener("fetch", (event) => {
  const { request } = event;
  if (request.method !== "GET") return;

  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return;
  if (url.pathname === "/api" || url.pathname.startsWith("/api/")) return;
  if (url.pathname === "/e" || url.pathname.startsWith("/e/")) return;

  if (
    url.pathname.startsWith("/_studio/assets/") ||
    url.pathname.startsWith("/assets/")
  ) {
    event.respondWith(cacheFirst(request));
    return;
  }

  if (request.mode === "navigate") {
    event.respondWith(networkFirstNavigation(request));
    return;
  }

  if (PRECACHE_ASSET_PATHS.has(url.pathname)) {
    event.respondWith(networkFirstPrecached(request, url.pathname));
  }
});

async function cacheFirst(request) {
  const cache = await caches.open(CACHE_NAME);
  const cached = await cache.match(request);
  if (cached) return cached;

  const response = await fetch(request);
  if (response.status === 200) {
    await cache.put(request, response.clone());
  }
  return response;
}

async function networkFirstNavigation(request) {
  const cache = await caches.open(CACHE_NAME);
  try {
    const response = await fetch(request);
    if (response.status === 200) {
      const pathname = new URL(request.url).pathname;
      if (pathname === "/" || pathname === "/index.html") {
        await cache.put(pathname, response.clone());
      }
    }
    return response;
  } catch {
    return (
      (await cache.match("/")) ||
      (await cache.match("/index.html")) ||
      new Response("Offline", {
        status: 503,
        statusText: "Service Unavailable",
        headers: { "Content-Type": "text/plain; charset=utf-8" },
      })
    );
  }
}

async function networkFirstPrecached(request, pathname) {
  const cache = await caches.open(CACHE_NAME);
  try {
    const response = await fetch(request);
    if (response.status === 200) {
      await cache.put(pathname, response.clone());
    }
    return response;
  } catch {
    return (
      (await cache.match(pathname)) ||
      new Response("Offline", {
        status: 503,
        statusText: "Service Unavailable",
        headers: { "Content-Type": "text/plain; charset=utf-8" },
      })
    );
  }
}
