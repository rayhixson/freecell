const CACHE_NAME = "freecell-pwa-v6";
const ASSETS = [
  "./",
  "./index.html",
  "./manifest.webmanifest",
  "./css/styles.css",
  "./js/engine.js",
  "./js/stats.js",
  "./js/app.js",
  "./apple-touch-icon.png",
  "./icon-192.png",
  "./icon-512.png",
];

function isCacheable(request, response) {
  return response && response.ok && request.url.startsWith(self.location.origin);
}

function putInCache(request, response) {
  const copy = response.clone();
  return caches.open(CACHE_NAME).then(function (cache) {
    return cache.put(request, copy);
  });
}

function matchCached(request) {
  return caches.match(request).then(function (cached) {
    if (cached) return cached;
    if (request.mode === "navigate") {
      return caches.match("./index.html").then(function (indexCached) {
        return indexCached || caches.match("./");
      });
    }
    return caches.match("./");
  });
}

function networkFirst(request) {
  return fetch(request)
    .then(function (response) {
      if (isCacheable(request, response)) {
        putInCache(request, response);
      }
      return response;
    })
    .catch(function () {
      return matchCached(request);
    });
}

function cacheFirst(request) {
  return caches.match(request).then(function (cached) {
    if (cached) return cached;
    return fetch(request).then(function (response) {
      if (isCacheable(request, response)) {
        putInCache(request, response);
      }
      return response;
    });
  });
}

function isAppShellRequest(request) {
  if (request.mode === "navigate") return true;
  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return false;
  const path = url.pathname;
  return (
    path.endsWith("/") ||
    path.endsWith("/index.html") ||
    path.endsWith(".html") ||
    path.endsWith(".js") ||
    path.endsWith(".css") ||
    path.endsWith(".webmanifest") ||
    path.endsWith("/sw.js")
  );
}

self.addEventListener("install", function (event) {
  event.waitUntil(
    caches.open(CACHE_NAME).then(function (cache) {
      return cache.addAll(ASSETS);
    }).then(function () {
      return self.skipWaiting();
    })
  );
});

self.addEventListener("activate", function (event) {
  event.waitUntil(
    caches.keys().then(function (keys) {
      return Promise.all(
        keys
          .filter(function (key) {
            return key !== CACHE_NAME;
          })
          .map(function (key) {
            return caches.delete(key);
          })
      );
    }).then(function () {
      return self.clients.claim();
    })
  );
});

self.addEventListener("message", function (event) {
  if (event.data && event.data.type === "SKIP_WAITING") {
    self.skipWaiting();
  }
});

self.addEventListener("fetch", function (event) {
  if (event.request.method !== "GET") return;
  if (isAppShellRequest(event.request)) {
    event.respondWith(networkFirst(event.request));
    return;
  }
  event.respondWith(
    cacheFirst(event.request).catch(function () {
      return matchCached(event.request);
    })
  );
});
