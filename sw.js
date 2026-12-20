/* 범죄의 유형 서비스 워커 — 앱 껍데기를 캐시해 오프라인에서도 열린다.
   판결 기록은 이 기기의 localStorage에만 저장된다. */
const CACHE = 'crime-types-shell-v1';
const FILES = [
  './',
  './index.html',
  './css/app.css?v=1',
  './js/data-traffic.js?v=1',
  './js/data-fraud.js?v=1',
  './js/data-violence.js?v=1',
  './js/data-sex.js?v=1',
  './js/data-theft.js?v=1',
  './js/data-cyber.js?v=1',
  './js/data-drugs.js?v=1',
  './js/data-public.js?v=1',
  './js/data-serious.js?v=1',
  './js/data-cases.js?v=1',
  './js/app.js?v=1',
  './manifest.json',
  './icons/icon-192.png',
  './icons/icon-512.png',
  './icons/icon-192-maskable.png',
  './icons/icon-512-maskable.png',
  './icons/apple-touch-icon.png',
  './icons/favicon-32.png',
  './icons/icon-16.png'
];

self.addEventListener('install', (e) => {
  e.waitUntil(
    caches.open(CACHE).then((c) => c.addAll(FILES)).then(() => self.skipWaiting()).catch(() => self.skipWaiting())
  );
});

self.addEventListener('activate', (e) => {
  e.waitUntil((async () => {
    const keys = await caches.keys();
    await Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k)));
    await self.clients.claim();
  })());
});

self.addEventListener('fetch', (e) => {
  const req = e.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return; // 폰트 CDN 등 외부 요청은 그대로

  if (req.mode === 'navigate') {
    e.respondWith((async () => {
      try {
        const fresh = await fetch(req);
        if (fresh && fresh.ok) (await caches.open(CACHE)).put(req, fresh.clone());
        return fresh;
      } catch (err) {
        const cached = await caches.match(req);
        return cached || caches.match('./index.html');
      }
    })());
    return;
  }

  e.respondWith((async () => {
    const cached = await caches.match(req, { ignoreSearch: true });
    if (cached) return cached;
    try {
      const fresh = await fetch(req);
      if (fresh && fresh.ok) (await caches.open(CACHE)).put(req, fresh.clone());
      return fresh;
    } catch (err) {
      return cached || Response.error();
    }
  })());
});
