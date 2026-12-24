// Service Worker: كاش للأصول الثابتة فقط. لا يُخزَّن أي رد من /api (عدا الصور) ولا لوحة الإدارة.
const VERSION = 'toyur-al-ezz-v2';
const STATIC = `aurora-static-${VERSION}`, IMGS = `aurora-img-${VERSION}`;
const SHELL = ['/offline.html', '/css/store.css', '/css/tokens.css', '/js/app.js', '/js/lib.js', '/icons/icon-192.png'];
self.addEventListener('install', (e) => { e.waitUntil(caches.open(STATIC).then((c) => c.addAll(SHELL)).then(() => self.skipWaiting())); });
self.addEventListener('activate', (e) => { e.waitUntil(caches.keys().then((ks) => Promise.all(ks.filter((k) => ![STATIC, IMGS].includes(k)).map((k) => caches.delete(k)))).then(() => self.clients.claim())); });
self.addEventListener('fetch', (e) => {
  const req = e.request, url = new URL(req.url);
  if (req.method !== 'GET' || url.origin !== location.origin) return;
  const p = url.pathname;
  if (p.startsWith('/admin') || p.startsWith('/account') || p === '/checkout' || (p.startsWith('/api/') && !p.startsWith('/api/media/'))) return; // دائمًا من الشبكة
  if (req.mode === 'navigate') { e.respondWith(fetch(req).catch(() => caches.match('/offline.html'))); return; }
  if (p.startsWith('/api/media/')) { e.respondWith(caches.open(IMGS).then(async (c) => { const hit = await c.match(req); const net = fetch(req).then((r) => { if (r.ok) { c.put(req, r.clone()); trim(c); } return r; }).catch(() => hit); return hit || net; })); return; }
  if (/\.(?:css|js|png|svg|woff2?)$/.test(p)) e.respondWith(caches.open(STATIC).then(async (c) => { const hit = await c.match(req); const net = fetch(req).then((r) => { if (r.ok) c.put(req, r.clone()); return r; }).catch(() => hit); return hit || net; }));
});
async function trim(c) { const ks = await c.keys(); if (ks.length > 120) await Promise.all(ks.slice(0, ks.length - 120).map((k) => c.delete(k))); }
