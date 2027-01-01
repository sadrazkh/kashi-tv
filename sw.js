'use strict';
// Keeps the whole app on the phone: it opens on any network, and with none. tools/site.js fills these in: FILES is each file and its mark.
const NAME = 'kashi-f2386ab95178', FILES = {"./":"011bfc56a1df4588a90fa39d","access.js":"86fdb4ca6391428352b0c38a","app.css":"d3070bba20492445bf01c97e","app.js":"c2305262955318a964d4e21e","archive.js":"2d4167e01316d0ce1e6e4b18","backup.js":"a98d72b2da443a1c5325fed0","bell.js":"11589e223ec805f103c9cc85","calls.js":"3f8c25d0ed69ed873e626147","care.js":"b0007c33059c7836646f9c36","carry.js":"43eb88f1a1ec47d7d724967c","daily.js":"a47bac1c514ec1cce7fb682d","en-app.js":"fce7857b2be7eddd402f0e07","en-live.js":"fc075402617621be39b94640","en-page.js":"8acab06f9deb9c15cbb020cb","en-rooms.js":"ef68dce8f990f6f3a2c85650","files.js":"128252ce6123e1a32aa3835d","films.js":"ade772e37a33eefd1a298ef9","header-2.webp":"79411a41cc0beeb291a495b2","header-3.webp":"2730c0ca5ae35cfe009dbe53","header-4.webp":"964b513abd9267a256de6677","header-5.webp":"55fb10403142817acbc4f78a","header-6.webp":"34ed573fd0a9d3f097cea3a1","header-7.webp":"f8904335cf2b99a7190026f5","header-8.webp":"ff78529c6622febb80a108f1","header-9.webp":"ec2ea797885b899dd6413430","icon-192.png":"12959d31444dc0257a6c5633","icon-512.png":"292cf97b3a40456b60645685","icon.png":"68459415ba3042da5a94e922","jsqr-license.txt":"c6596eb7be8581c18be736c8","jsqr.js":"bc40c8a15196236b2314db08","l.html":"031e574b15d131bebfe52315","line.js":"c022d382a044b9a95cc93f2d","link.js":"2c561b237d12b3c113efdf94","live.js":"e071a1b689721204c19ad18f","manifest.json":"a424355d9dd01aa7cfd06cb1","motif.png":"bbbeafbe4ab08bcbf1d08f84","now.js":"28d68b5cd10738492a9433f1","previews.webp":"6cd5fee9d9cfe1aad61bcb5e","seal.js":"5acafec5d6614188111d41c4","shell.js":"292ca7e8416b382e6f30039d","style.css":"a2513cbdd5be9fe2e0955564","symbol-0.png":"b204bd8b3dc4a9a53239c04c","symbol-1.png":"e73bf45cf7ce7795723ce655","symbol-2.png":"d21eb324957f7b3bf39e4503","symbol-3.png":"8ef00d313269575641a55c31","symbol-4.png":"3c0519bcf8b24cc92ac1bb31","symbol-5.png":"7e87d4bd0067c2ad6e850b25","symbol-6.png":"9d756e3b2d12ce828fffaad7","symbol-7.png":"78f20d9fb1351c47660f3797","symbol-8.png":"5de772ced02bdd9a4434eedb","symbol-9.png":"085e87b41b50d4043971951e","theme-2.webp":"8eae833783643d29217ad67a","theme-3.webp":"4d29146b2fca0b5635e03076","theme-4.webp":"c8795a5065dc6d2aa62e9d60","theme-5.webp":"88e376e6e6ba42709193a855","theme-6.webp":"6610661f460fa30494b3f1bd","theme-7.webp":"fa0756b93f30a9ba473f4c81","theme-8.webp":"e7fbcf2c0337a3759983efd8","theme-9.webp":"ea1725a64d38376536027f78","themes.css":"7e7b337473493026d86e0007","trial.js":"e1d16d3feb55206308bad24a","usage.js":"407c6275136a6d65c8b2af28","vazirmatn-license.txt":"e6f4ce7b6c830d5a25a4f8ac","vazirmatn_500.ttf":"3f740f05471931926506d5ec","vazirmatn_800.ttf":"5df3580a0d0f253629077877","vod.js":"d30a0c130e87876e73e12f05","voice.js":"fdb37672c22317b009d19488","vpn.js":"746c5dee8f0beaee6a3b2a9a","way.js":"466c6dd1f4bfaf3f78e9d558","words.js":"188628328e3dfcaff78daa57","youtube.js":"f474289a50bf3c1fc1147a2f"};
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
