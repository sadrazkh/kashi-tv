'use strict';
// Keeps the whole app on the phone: it opens on any network, and with none. tools/site.js fills these in: FILES is each file and its mark.
const NAME = 'kashi-VERSION', FILES = {};
/** What a file has in it, in a few letters: the first of its SHA-256. */
const markOf = async (r) => [...new Uint8Array(await crypto.subtle.digest('SHA-256', await r.arrayBuffer()))].slice(0, 12).map((b) => b.toString(16).padStart(2, '0')).join('');
/** The same file, letter for letter, of the version that is here already: from one to the next most of them are, and the letters and pictures always. */
async function kept(f, before) {
  for (const c of before) { const r = await c.match(f); if (r?.ok && await markOf(r.clone()) === FILES[f]) return r; }
}
self.addEventListener('install', (e) => {
  // the version in each address: what serves them may still hold the files of the one before
  e.waitUntil((async () => {
    const before = await Promise.all((await caches.keys()).filter((n) => n.startsWith('kashi-') && n !== NAME).map((n) => caches.open(n))), c = await caches.open(NAME);
    await Promise.all(Object.keys(FILES).map(async (f) => {
      const r = await kept(f, before).catch(() => null) || await fetch(f + '?' + NAME, { cache: 'reload' });
      if (!r.ok) throw new Error(f + ' ' + r.status);
      await c.put(f, r);
    }));
    await self.skipWaiting();
  })());
});
self.addEventListener('activate', (e) => {
  e.waitUntil(caches.keys().then((all) => Promise.all(all.filter((n) => n.startsWith('kashi-') && n !== NAME).map((n) => caches.delete(n)))).then(() => self.clients.claim()));
});
self.addEventListener('fetch', (e) => {
  const url = new URL(e.request.url);
  if (e.request.method !== 'GET' || url.origin !== location.origin || !url.href.startsWith(self.registration.scope)) return;
  // what another app shares comes in the address (manifest.json): that is for the page alone, and never goes out, not even where a file is missing here
  const asked = e.request.mode !== 'navigate' ? e.request : url.pathname.endsWith('/l.html') ? 'l.html' : './';          // l.html: a one-tap link
  e.respondWith(caches.open(NAME).then((c) => c.match(asked, { ignoreSearch: true })).then((r) => r || fetch(asked, { referrerPolicy: 'no-referrer' })));
});

/* ---------- news of a TV (docs/api.md, «مراقبت از دور»), also with the app closed ---------- */
// Here nobody can say which language the phone reads: what the box sends is in the right one, and these are in both.
const TITLE = 'تلویزیون · TV', SOME = 'خبری از تلویزیون آمد. برنامه را باز کن.\nThere is news of the TV. Open the app.', ANEW = 'یک بار برنامه را باز کن تا خبرهای تلویزیون باز هم بیاید.\nOpen the app once, so that news of the TV keeps coming.';
const text = (s, most) => (typeof s === 'string' ? [...s.trim()].slice(0, most).join('') : '');
const show = (title, body, tv = '', tag = tv || 'kashi') => self.registration.showNotification(title || TITLE, { body: body || SOME, tag, renotify: true, icon: 'icon-192.png', data: { tv, what: /-(call|seen|missed)\b/.exec(tag)?.[1] || '' } });
self.addEventListener('push', (e) => {
  let said = {}; try { said = e.data.json() || {}; } catch { /* not for us to read: but Safari takes the permission away where nothing is shown */ }
  e.waitUntil(show(text(said.title, 80), text(said.body, 300), /^[0-9a-f]{8}$/.test(said.tv) ? said.tv : '', text(said.tag, 64) || undefined));
});
self.addEventListener('notificationclick', (e) => {
  // [what]: what it was about, for the page it leads to
  const { tv = '', what = '' } = e.notification.data || {}, to = self.registration.scope + (tv && '#care=' + tv + (what && '&' + what)); e.notification.close();
  e.waitUntil(self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then(async (all) => {
    const c = all.find((x) => x.focused) || all.find((x) => x.visibilityState === 'visible') || all[0];
    if (!c) return self.clients.openWindow(to);
    c.postMessage({ news: tv, what });
    try { await c.focus(); } catch { await self.clients.openWindow(to); }
  }));
});
// The browser gave the subscription up, and with it all that the boxes know. Only the app itself can tell them the new one: it is asked for.
self.addEventListener('pushsubscriptionchange', (e) => {
  const { options } = e.oldSubscription || {};
  e.waitUntil(Promise.resolve(e.newSubscription || (options && self.registration.pushManager.subscribe(options))).catch(() => {})
    .then(() => self.clients.matchAll({ type: 'window', includeUncontrolled: true })).then((all) => (all.length ? all.forEach((c) => c.postMessage({ bell: true })) : show(TITLE, ANEW).catch(() => {}))));
});
