// The build replaces this token with a fingerprint of the complete app.
const CACHE_NAME = 'tr-japan-__BUILD_VERSION__';
const CACHE_PREFIX = 'tr-japan-';
const APP_FILES = [
  '/index.html',
  '/styles.css',
  '/app.js',
  // __PREVIEW_FILES__
  '/itinerary.js',
  '/editor.js',
  '/site-config.js',
  '/vendor/supabase.js',
  '/pwa.js',
  '/manifest.webmanifest',
  '/assets/favicon.svg',
  '/assets/tokyo-winter.jpg',
  '/assets/fonts/dm-sans-latin.woff2',
  '/assets/icons/apple-touch-tokyo-tower.png',
  '/assets/icons/tokyo-tower-192.png',
  '/assets/icons/tokyo-tower-512.png',
  '/assets/icons/tokyo-tower-maskable-512.png',
  '/apple-touch-icon.png',
  '/apple-touch-icon-precomposed.png',
  '/apple-touch-icon-180x180.png',
  '/apple-touch-icon-180x180-precomposed.png',
  '/assets/icons/apple-touch-icon.png',
  '/assets/icons/icon-192.png',
  '/assets/icons/icon-512.png',
  '/assets/icons/icon-maskable-512.png',
];

self.addEventListener('install', event => {
  event.waitUntil((async () => {
    const cache = await caches.open(CACHE_NAME);
    // A failed download leaves the previous working version active.
    await cache.addAll(APP_FILES.map(path => new Request(path, { cache: 'reload' })));
    await self.skipWaiting();
  })());
});

self.addEventListener('activate', event => {
  event.waitUntil((async () => {
    const keys = await caches.keys();
    await Promise.all(keys.filter(key => key.startsWith(CACHE_PREFIX) && key !== CACHE_NAME)
      .map(key => caches.delete(key)));
    await self.clients.claim();
  })());
});

self.addEventListener('fetch', event => {
  const { request } = event;
  const url = new URL(request.url);
  // External Google Maps links and unrelated requests keep normal browser behavior.
  if (request.method !== 'GET' || url.origin !== self.location.origin) return;

  const navigation = request.mode === 'navigate' && ['/', '/index.html'].includes(url.pathname);
  if (!navigation && !APP_FILES.includes(url.pathname)) return;

  event.respondWith((async () => {
    const cache = await caches.open(CACHE_NAME);
    const cached = await cache.match(navigation ? '/index.html' : url.pathname);
    return cached || fetch(request);
  })());
});
