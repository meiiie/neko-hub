// Minimal network-first Service Worker enabling full Android/iOS PWA installability
// and Safari iOS 16.4+ / Chromium Web Push + deep-link notification routing
// without ever caching authenticated API or WebSocket traffic.
const CACHE_NAME = 'nekohub-shell-v8';
const OFFLINE_HTML = `<!doctype html>
<html lang="vi">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover" />
  <meta name="theme-color" content="#111114" />
  <title>NekoHub: Mất kết nối</title>
  <style>
    body{margin:0;min-height:100dvh;display:grid;place-items:center;background:#111114;color:#e4e4e7;font:14px/1.5 -apple-system,BlinkMacSystemFont,Inter,sans-serif;padding:24px;text-align:center}
    .card{max-width:340px;background:#16161b;border:1px solid #27272b;border-radius:16px;padding:24px}
    h1{margin:0 0 8px;font-size:16px;font-weight:600;color:#fff}
    p{margin:0 0 18px;font-size:13px;color:#9a9aa6}
    button{background:#fff;color:#111114;border:0;border-radius:10px;padding:10px 18px;font-size:13px;font-weight:600;cursor:pointer}
  </style>
</head>
<body>
  <div class="card">
    <h1>Không thể kết nối máy chủ</h1>
    <p>Hãy kiểm tra Wi-Fi / 4G hoặc đảm bảo NekoHub trên máy tính đang chạy.</p>
    <button onclick="location.reload()">Thử kết nối lại</button>
  </div>
</body>
</html>`;

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches
      .open(CACHE_NAME)
      .then((cache) => cache.addAll(['/manifest.webmanifest', '/icon-192.png', '/icon.svg']))
      .catch(() => undefined)
      .then(() => self.skipWaiting())
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) =>
        Promise.all(keys.filter((k) => k !== CACHE_NAME).map((k) => caches.delete(k)))
      )
      .then(() => self.clients.claim())
  );
});

// RFC 8291 / Safari iOS 16.4+ Standalone PWA Web Push receiver.
// Always shows a visible notification immediately per Apple WebKit push policy.
self.addEventListener('push', (event) => {
  let payload = {
    title: 'NekoHub',
    body: 'Có cập nhật mới từ AI Agent trên máy tính của bạn.',
    sessionId: null,
    kind: 'info',
    url: '/',
  };
  if (event.data) {
    try {
      const parsed = event.data.json();
      payload = { ...payload, ...parsed };
    } catch {
      const txt = event.data.text();
      if (txt) payload.body = txt;
    }
  }
  const tag = payload.sessionId
    ? `nekohub-${payload.kind || 'info'}-${payload.sessionId}`
    : `nekohub-${payload.kind || 'info'}`;

  event.waitUntil(
    self.registration.showNotification(payload.title || 'NekoHub', {
      body: payload.body || '',
      icon: '/icon-192.png',
      badge: '/icon-192.png',
      tag,
      renotify: true,
      requireInteraction: payload.kind === 'approval',
      data: {
        url: payload.url || '/',
        sessionId: payload.sessionId || null,
        kind: payload.kind || 'info',
      },
    })
  );
});

// Deep-link tapping a push/local notification directly into the exact session
self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  const data = event.notification.data || {};
  const sessionId = data.sessionId || null;
  const targetUrl = data.url || (sessionId ? `/?session=${encodeURIComponent(sessionId)}` : '/');

  event.waitUntil(
    self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then((list) => {
      for (const client of list) {
        if ('focus' in client) {
          if (sessionId) {
            client.postMessage({ type: 'NEKOHUB_OPEN_SESSION', sessionId });
          }
          return client.focus();
        }
      }
      if (self.clients.openWindow) {
        return self.clients.openWindow(targetUrl);
      }
      return undefined;
    })
  );
});

self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET') return;

  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return;
  if (url.pathname.startsWith('/api/') || url.pathname.startsWith('/ws') || url.pathname === '/healthz') {
    return;
  }

  if (req.mode === 'navigate') {
    event.respondWith(
      fetch(req).catch(
        () =>
          new Response(OFFLINE_HTML, {
            status: 503,
            headers: { 'Content-Type': 'text/html; charset=utf-8' },
          })
      )
    );
    return;
  }

  // Hashed Vite assets: cache-first after network fetch
  if (url.pathname.startsWith('/assets/')) {
    event.respondWith(
      caches.open(CACHE_NAME).then((cache) =>
        cache.match(req).then((hit) => {
          if (hit) return hit;
          return fetch(req).then((res) => {
            if (res.ok) cache.put(req, res.clone());
            return res;
          });
        })
      )
    );
  }
});
