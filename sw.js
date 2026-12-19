// Service Worker for Vua Tôm Càng Xanh PWA - Version 35 (Compact Workers & 3-Group Wages)
const CACHE_NAME = 'tom-cang-xanh-v35_workers_compact_groups';
const STATIC_ASSETS = [
  "/",
  "/index.html",
  "/index.css",
  "/manifest.json",
  "/assets/index-v7.js",
  "/assets/index-tn0RQdqM.css",
  "https://www.gstatic.com/firebasejs/10.7.1/firebase-app.js",
  "https://www.gstatic.com/firebasejs/10.7.1/firebase-auth.js",
  "https://www.gstatic.com/firebasejs/10.7.1/firebase-firestore.js",
  "https://iili.io/nue4riJ.png",
  "https://cdn.tailwindcss.com",
  "https://fonts.googleapis.com/css2?family=Roboto:wght@400;500;700;900&display=swap"
];

const OFFLINE_CDN_HOSTS = [
  "www.gstatic.com",
  "cdn.tailwindcss.com",
  "fonts.googleapis.com",
  "fonts.gstatic.com",
  "iili.io",
  "esm.sh"
];

const fetchWithTimeout = (request, ms, options) => {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error("SW_TIMEOUT")), ms);
    fetch(request, options).then((res) => {
      clearTimeout(timer);
      resolve(res);
    }).catch((err) => {
      clearTimeout(timer);
      reject(err);
    });
  });
};

self.addEventListener("install", (event) => {
  self.skipWaiting();
  event.waitUntil(
    caches.open(CACHE_NAME).then((cache) => {
      return Promise.allSettled(
        STATIC_ASSETS.map((url) => {
          const isExternal = /^https?:\/\//i.test(url) && !url.startsWith(self.location.origin);
          const isFirebase = url.includes("gstatic.com/firebasejs/");
          const reqOptions = isExternal
            ? { mode: isFirebase ? "cors" : "no-cors", cache: "reload" }
            : { cache: "reload" };
          return fetch(url, reqOptions).then((res) => {
            if (res && (res.status === 200 || res.type === "opaque")) {
              return cache.put(url, res);
            }
          }).catch(() => {});
        })
      );
    })
  );
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches.keys().then((keys) => {
      return Promise.all(
        keys.map((key) => {
          if (key !== CACHE_NAME) {
            return caches.delete(key);
          }
        })
      );
    }).then(() => self.clients.claim())
  );
});

self.addEventListener("message", (event) => {
  if (event.data && event.data.type === "SKIP_WAITING") {
    self.skipWaiting();
  }
});

self.addEventListener("fetch", (event) => {
  if (event.request.method !== "GET") return;
  let url;
  try {
    url = new URL(event.request.url);
  } catch (e) {
    return;
  }

  // Never intercept non-http(s) requests
  if (url.protocol !== "http:" && url.protocol !== "https:") return;

  // API requests: Network-only, return structured offline JSON on failure so client handles gracefully
  if (url.origin === self.location.origin && url.pathname.startsWith("/api/")) {
    event.respondWith(
      fetch(event.request).catch(() =>
        new Response(JSON.stringify({ offline: true, error: "Đang ngoại tuyến" }), {
          status: 503,
          headers: { "Content-Type": "application/json" }
        })
      )
    );
    return;
  }

  // External CDN assets (Firebase SDK, Tailwind, Google Fonts, Logo): Cache-first with background refresh
  if (OFFLINE_CDN_HOSTS.some((host) => url.hostname === host || url.hostname.endsWith("." + host))) {
    event.respondWith(
      caches.match(event.request).then((cachedResponse) => {
        const networkPromise = fetch(event.request)
          .then((networkResponse) => {
            if (networkResponse && (networkResponse.status === 200 || networkResponse.type === "opaque")) {
              const clone = networkResponse.clone();
              caches.open(CACHE_NAME).then((cache) => cache.put(event.request, clone));
            }
            return networkResponse;
          })
          .catch(() => cachedResponse);

        return cachedResponse || networkPromise;
      })
    );
    return;
  }

  // Navigation requests (HTML pages): Network-first with timeout, fallback to cached page or /index.html
  if (event.request.mode === "navigate" || (url.origin === self.location.origin && url.pathname.endsWith(".html"))) {
    event.respondWith(
      fetchWithTimeout(event.request, 3500, { cache: "no-cache" })
        .then((response) => {
          if (response && response.status === 200) {
            const clone = response.clone();
            const isRoot = url.pathname === "/" || url.pathname === "/index.html";
            const indexClone = isRoot ? response.clone() : null;
            caches.open(CACHE_NAME).then((cache) => {
              cache.put(event.request, clone);
              if (indexClone) cache.put("/index.html", indexClone);
            });
          }
          return response;
        })
        .catch(() =>
          caches.match(event.request, { ignoreSearch: true })
            .then((matched) => matched || caches.match("/index.html", { ignoreSearch: true }) || caches.match("/", { ignoreSearch: true }))
        )
    );
    return;
  }

  // Local JS / CSS / Assets: Network-first with fast timeout, fallback to cache (ignoring ?v= query if needed)
  if (
    url.origin === self.location.origin &&
    (url.pathname.endsWith(".js") || url.pathname.endsWith(".css") || url.pathname.includes("/assets/"))
  ) {
    event.respondWith(
      fetchWithTimeout(event.request, 4000, { cache: "no-cache" })
        .then((response) => {
          if (response && response.status === 200) {
            const clone = response.clone();
            const bareClone = url.search ? response.clone() : null;
            caches.open(CACHE_NAME).then((cache) => {
              cache.put(event.request, clone);
              if (bareClone) cache.put(url.pathname, bareClone);
            });
          }
          return response;
        })
        .catch(() =>
          caches.match(event.request)
            .then((matched) => matched || caches.match(url.pathname, { ignoreSearch: true }))
        )
    );
    return;
  }

  // Other same-origin static files: Stale-while-revalidate
  event.respondWith(
    caches.match(event.request).then((cachedResponse) => {
      const fetchPromise = fetch(event.request)
        .then((networkResponse) => {
          if (networkResponse && (networkResponse.status === 200 || networkResponse.type === "opaque")) {
            const responseClone = networkResponse.clone();
            caches.open(CACHE_NAME).then((cache) => cache.put(event.request, responseClone));
          }
          return networkResponse;
        })
        .catch(() => cachedResponse);

      return cachedResponse || fetchPromise;
    })
  );
});
