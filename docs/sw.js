// 서비스 워커: 앱 화면은 미리 저장(프리캐시), 번호 읽기 엔진은 처음 쓸 때 저장.
// 지하 주차장에서 인터넷이 끊겨도 앱이 열리고 번호를 읽을 수 있게 한다.
const VERSION = 'v1.0.0';
const SHELL = `shell-${VERSION}`;
const OCR = 'ocr-v7';
const SHELL_FILES = [
  './', 'index.html', 'how.html', 'manifest.webmanifest', 'css/app.css', 'css/how.css',
  'js/app.js', 'js/config.js', 'js/grid.js', 'js/parser.js', 'js/floor.js', 'js/color.js', 'js/ocr.js', 'js/map.js', 'js/store.js', 'js/how.js',
  'fonts/barlow-condensed-600.woff2', 'fonts/barlow-condensed-800.woff2',
  'icons/icon-192.png', 'icons/icon-512.png', 'icons/apple-touch-icon.png',
  'samples/pillar-b2-c14.jpg', 'samples/pillar-b1-a3.jpg', 'samples/pillar-d7.jpg',
];

self.addEventListener('install', (event) => {
  event.waitUntil(caches.open(SHELL).then((c) => c.addAll(SHELL_FILES)).then(() => self.skipWaiting()));
});

self.addEventListener('activate', (event) => {
  event.waitUntil((async () => {
    const keys = await caches.keys();
    await Promise.all(keys.filter((k) => k !== SHELL && k !== OCR).map((k) => caches.delete(k)));
    await self.clients.claim();
  })());
});

self.addEventListener('message', (event) => {
  const data = event.data || {};
  if (data.type !== 'warm' || !Array.isArray(data.urls)) return;
  event.waitUntil((async () => {
    const cache = await caches.open(OCR);
    for (const url of data.urls) {
      if (new URL(url).origin !== self.location.origin) continue;
      if (await cache.match(url)) continue;
      try {
        const res = await fetch(url);
        if (res.ok) await cache.put(url, res);
      } catch { /* 다음에 다시 */ }
    }
  })());
});

self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return;

  // 번호 읽기 엔진: 캐시 우선 (크고 바뀌지 않음)
  if (url.pathname.includes('/lib/ocr/')) {
    event.respondWith((async () => {
      const cache = await caches.open(OCR);
      const hit = await cache.match(req, { ignoreSearch: true });
      if (hit) return hit;
      const res = await fetch(req);
      if (res.ok) cache.put(req, res.clone());
      return res;
    })());
    return;
  }

  // 앱 화면: 캐시를 먼저 보여주고 뒤에서 새 버전을 받아 둔다
  event.respondWith((async () => {
    const cache = await caches.open(SHELL);
    const key = req.mode === 'navigate' ? (url.pathname.endsWith('how.html') ? 'how.html' : 'index.html') : req;
    const cached = await cache.match(key, { ignoreSearch: true });
    const network = fetch(req).then((res) => {
      if (res.ok && res.type === 'basic') cache.put(key, res.clone());
      return res;
    }).catch(() => cached);
    return cached || network;
  })());
});
