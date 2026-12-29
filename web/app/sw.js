'use strict';
// Keeps the whole app on the phone: it opens on any network, and with none. tools/site.js fills these in.
const NAME = 'kashi-VERSION', FILES = [];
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
  // what another app shares comes in the address (manifest.json): that is for the page alone, and never goes out, not even where a file is missing here
  const asked = e.request.mode === 'navigate' ? './' : e.request;
  e.respondWith(caches.open(NAME).then((c) => c.match(asked, { ignoreSearch: true })).then((r) => r || fetch(asked, { referrerPolicy: 'no-referrer' })));
});
