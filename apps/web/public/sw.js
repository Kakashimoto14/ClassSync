// ClassSync service worker: static app files and an offline page only.
// API responses, requests carrying credentials and application pages are never stored, so
// schedules and account data cannot persist on a shared device.
/* global self, caches, fetch, Request */
const VERSION = '__BUILD__'; // replaced at build time so every release gets a new cache
const PREFIX = 'classsync-shell-';
const CACHE = PREFIX + VERSION;
const OFFLINE = '/offline.html';
const PRECACHE = [
  OFFLINE,
  '/offline.css',
  '/manifest.webmanifest',
  '/branding/classsync-logo-assets/classsync-icon-192.png',
];
const STATIC_PREFIXES = ['/assets/', '/fonts/', '/branding/'];

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches
      .open(CACHE)
      .then((cache) => cache.addAll(PRECACHE.map((url) => new Request(url, { cache: 'reload' })))),
  );
});

// No forced takeover: a new version activates after open tabs close, then drops older caches.
self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((names) =>
        Promise.all(
          names
            .filter((name) => name.startsWith(PREFIX) && name !== CACHE)
            .map((name) => caches.delete(name)),
        ),
      ),
  );
});

function storable(response) {
  return (
    response.ok &&
    response.type === 'basic' &&
    !/no-store|private/i.test(response.headers.get('cache-control') || '') &&
    !/text\/html/i.test(response.headers.get('content-type') || '')
  );
}

async function cacheFirst(request) {
  const cache = await caches.open(CACHE);
  const hit = await cache.match(request);
  if (hit) return hit;
  const response = await fetch(request);
  if (storable(response)) await cache.put(request, response.clone()).catch(() => {});
  return response;
}

async function networkOrOffline(request) {
  try {
    return await fetch(request);
  } catch (error) {
    const cache = await caches.open(CACHE);
    const offline = await cache.match(OFFLINE);
    if (offline) return offline;
    throw error;
  }
}

self.addEventListener('fetch', (event) => {
  const request = event.request;
  if (request.method !== 'GET' || request.headers.has('authorization')) return;
  const url = new URL(request.url);
  if (url.origin !== self.location.origin || url.pathname.startsWith('/api/')) return;
  if (request.mode === 'navigate') {
    event.respondWith(networkOrOffline(request));
    return;
  }
  const isStatic =
    PRECACHE.includes(url.pathname) ||
    STATIC_PREFIXES.some((prefix) => url.pathname.startsWith(prefix));
  if (isStatic && !url.search) event.respondWith(cacheFirst(request));
});
