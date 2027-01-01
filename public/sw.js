// Lets the site open without a connection. Pages: network first. Built files have unique names, so cache first.
const CACHE = 'recto-1';
self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', (e) => e.waitUntil(self.clients.claim()));
self.addEventListener('message', (e) => {
  if (Array.isArray(e.data)) e.waitUntil(caches.open(CACHE).then((c) => c.addAll(['/', ...e.data])).catch(() => {}));
});
self.addEventListener('fetch', (e) => {
  const url = new URL(e.request.url);
  if (e.request.method !== 'GET' || url.origin !== location.origin || url.pathname.startsWith('/api/')) return;
  const save = (res) => {
    if (res.ok) { const copy = res.clone(); e.waitUntil(caches.open(CACHE).then((c) => c.put(e.request, copy))); }
    return res;
  };
  e.respondWith(url.pathname.startsWith('/assets/')
    ? caches.match(e.request).then((hit) => hit || fetch(e.request).then(save))
    : fetch(e.request).then(save).catch(() => caches.match(e.request).then((hit) => hit || caches.match('/')).then((hit) => hit || Response.error())));
});
