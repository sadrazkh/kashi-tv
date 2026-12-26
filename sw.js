'use strict';
// Keeps the whole app on the phone: it opens on any network, and with none. tools/site.js fills these in.
const NAME = 'kashi-5220fe3bf037', FILES = ["./","app.css","app.js","header-2.webp","header-3.webp","header-4.webp","header-5.webp","header-6.webp","header-7.webp","header-8.webp","header-9.webp","icon-192.png","icon-512.png","icon.png","jsqr-license.txt","jsqr.js","line.js","manifest.json","motif.png","previews.webp","shell.js","style.css","symbol-0.png","symbol-1.png","symbol-2.png","symbol-3.png","symbol-4.png","symbol-5.png","symbol-6.png","theme-2.webp","theme-3.webp","theme-4.webp","theme-5.webp","theme-6.webp","theme-7.webp","theme-8.webp","theme-9.webp","themes.css","vazirmatn-license.txt","vazirmatn_500.ttf","vazirmatn_800.ttf","way.js"];
self.addEventListener('install', (e) => {
  // the version in each address: what serves them may still hold the files of the one before
  e.waitUntil(caches.open(NAME).then((c) => Promise.all(FILES.map(async (f) => {
    const r = await fetch(f + '?' + NAME, { cache: 'reload' });
    if (!r.ok) throw new Error(f + ' ' + r.status);
    await c.put(f, r);
  }))).then(() => self.skipWaiting()));
});
self.addEventListener('activate', (e) => {
  e.waitUntil(caches.keys().then((all) => Promise.all(all.filter((n) => n.startsWith('kashi-') && n !== NAME).map((n) => caches.delete(n)))).then(() => self.clients.claim()));
});
self.addEventListener('fetch', (e) => {
  const url = new URL(e.request.url);
  if (e.request.method !== 'GET' || url.origin !== location.origin || !url.href.startsWith(self.registration.scope)) return;
  e.respondWith(caches.open(NAME).then((c) => c.match(e.request.mode === 'navigate' ? './' : e.request, { ignoreSearch: true })).then((r) => r || fetch(e.request)));
});
