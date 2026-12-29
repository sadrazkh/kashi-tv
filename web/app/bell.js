'use strict';
// News of the TVs on this phone, also while the app is closed (docs/api.md, «مراقبت از دور»). A browser gives the app one
// subscription with one key, however many TVs the phone has: so the phone makes that key itself, and hands both to each box that
// is to send it news. What a box was given last stands with its TV (way.js): where that has changed, it is given again without
// a question. None of it is ever shown, or said anywhere. The page is care.js; what comes in, sw.js. Loaded before shell.js.
way.bell = new class {
  /** One at a time. The TV that was asked since the app was opened, by its token, and when; and not before when it is given again. */
  #busy = false;
  #heard = null;
  #heardAt = 0;
  #rests = 0;
  #refused = false;

  constructor() {
    navigator.serviceWorker?.addEventListener('message', (e) => { if (e.data?.bell) this.#heard = null; });         // the browser has made it anew
  }

  /** Why no news can come here, and what helps; '' where it can. An iPhone has it in an app on its home screen only, and hides it anywhere else. */
  get not() {
    if (!('PushManager' in window && 'Notification' in window && navigator.serviceWorker))
      return !ios ? tr`این مرورگر نمی‌تواند خبر بدهد. کاشی را در ${tag('Chrome')} باز کن.`
        : kept ? tr`این آیفون هنوز نمی‌تواند خبر بگیرد. ${tag('iOS')} آن باید ۱۶٫۴ یا تازه‌تر باشد: ${tag('Settings')}، ${tag('General')}، ${tag('Software Update')}.`
          : tr`آیفون فقط به برنامه‌ای خبر می‌دهد که روی صفحه‌ی اصلی‌اش باشد. دکمه‌ی اشتراک‌گذاری را بزن، بعد ${tag('Add to Home Screen')}. از آیکونش که بازش کردی، همین‌جا روشنش کن.`;
    // an icon from before 0.15 has no manifest, and that shows; whether it gets news all the same is only known once it was tried
    if (this.#refused && ios && kept && !matchMedia('(display-mode: standalone)').matches)
      return tr`این آیکون قدیمی است و آیفون به آن خبر نمی‌دهد. برش دار، کاشی را در ${tag('Safari')} باز کن و دوباره ${tag('Add to Home Screen')} را بزن.`;
    if (Notification.permission !== 'denied') return '';
    return ios ? tr`اعلان‌های این برنامه روی گوشی بسته است. در ${tag('Settings')}، ${tag('Notifications')}، این برنامه را پیدا کن و ${tag('Allow Notifications')} را روشن کن.`
      : kept ? tr`اعلان‌های این برنامه روی گوشی بسته است. انگشتت را روی آیکونش نگه دار، «اطلاعات برنامه» (${tag('App info')}) را بزن و اعلان‌ها (${tag('Notifications')}) را روشن کن.`
        : tr`اعلان‌های این صفحه بسته است. نشان کنار آدرس بالای صفحه را بزن، بعد «مجوزها» (${tag('Permissions')})، و اعلان‌ها (${tag('Notifications')}) را روشن کن.`;
  }
  get #may() { return !this.not && Notification.permission === 'granted'; }
  /** The open TV sends its news here. [push]: what its box says to that. */
  rings(push) { return !!push && this.#may; }

  /** From the tap itself, and nothing is waited for before it asks: Safari lets nobody ask otherwise. False: the phone's owner said no. */
  async on() {
    const said = Notification.requestPermission();
    if (await said !== 'granted') return false;
    this.#busy = true;
    try { await this.#give(); } finally { this.#busy = false; }
    return true;
  }
  async off() {
    const { print } = way.box;
    this.#busy = true;
    try { await ask('care/push', { endpoint: '' }, 12); way.given(print); await this.#rest(); } finally { this.#busy = false; }
  }
  /** [b] was taken off this phone: its box is told, if it can be reached. */
  leaves(b) {
    if (!b.bell) return;
    if (b.token) way.part(b, 'care/push', { endpoint: '' });
    this.#rest().catch(() => {});
  }

  /** Is there something to look after with the open TV? Once when the app was opened and then each hour, and when the phone calls it or speaks otherwise. */
  wonders() {
    const b = way.box;
    return !!b?.bell && !this.#busy && this.#may && Date.now() > this.#rests && (this.#heard !== token || Date.now() - this.#heardAt > 36e5 || !b.bell.endsWith(this.#word(b, '')));
  }
  /** What the box says to it: [push] in GET care. Was it lost there, or this phone's key here, or is it another one by now, it is given again; true then. */
  async heard(push) {
    const b = way.box, asked = token;
    if (this.#busy || !this.#may || !(b.bell || push) || Date.now() < this.#rests) return;
    this.#busy = true; let gave = false;
    try {
      const had = await (await this.#worker()).pushManager.getSubscription();
      if (asked === token && !(push && had && localStorage.getItem('kashi-bell') && b.bell === this.#word(b, had.endpoint))) { await this.#give(); gave = true; }
      this.#heard = asked; this.#heardAt = Date.now();
    } catch { this.#rests = Date.now() + 6e5; } finally { this.#busy = false; }
    return gave;
  }

  /** All that a box is told anew when it changes. */
  #word(b, endpoint) { return [endpoint, b.print.slice(0, 8), LOCALE, tvCalled(b)].join(' '); }
  async #give() {
    const b = way.box, key = token; let mine, sub;
    // [phone]: it was not the TV that failed
    try { mine = await this.#keys(); sub = await this.#subscription(mine); } catch (e) { this.#refused = e.name === 'NotAllowedError'; throw Object.assign(e, { phone: true }); }
    if (key !== token) throw new Error('another TV now');
    const { p256dh, auth } = sub.toJSON().keys;
    await ask('care/push', { endpoint: sub.endpoint, p256dh, auth, ...mine, sub: location.origin, name: tvCalled(b), tv: b.print.slice(0, 8) }, 25);
    way.given(b.print, this.#word(b, sub.endpoint));
  }
  /** This phone's own key, { d, pub }: the secret number and the point, as the boxes take them. */
  async #keys() {
    const had = localStorage.getItem('kashi-bell'); if (had) return JSON.parse(had);
    const { privateKey, publicKey } = await crypto.subtle.generateKey({ name: 'ECDSA', namedCurve: 'P-256' }, true, ['sign', 'verify']);
    const mine = { d: (await crypto.subtle.exportKey('jwk', privateKey)).d, pub: this.#text(await crypto.subtle.exportKey('raw', publicKey)) };
    localStorage.setItem('kashi-bell', JSON.stringify(mine)); return mine;
  }
  async #subscription({ pub }) {
    const { pushManager } = await this.#worker(), had = await pushManager.getSubscription(), its = had?.options?.applicationServerKey;
    if (had && (!its || this.#text(its) === pub)) return had;
    await had?.unsubscribe();                              // made with a key this phone has no more: nobody can send there
    return pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: Uint8Array.from(atob(pub.replace(/-/g, '+').replace(/_/g, '/')), (c) => c.charCodeAt(0)) });
  }
  /** Where no TV is left that uses it, it ends: what a box still sends there is refused, and it forgets this phone. */
  async #rest() { if (!way.tvs.some((b) => b.bell)) await (await (await navigator.serviceWorker?.getRegistration())?.pushManager?.getSubscription())?.unsubscribe(); }
  /** Not there at all where the browser keeps nothing for a page: that is no reason to wait forever. */
  #worker() { return Promise.race([navigator.serviceWorker.ready, nap(15000).then(() => { throw new Error('no worker'); })]); }
  #text(bytes) { return btoa(String.fromCharCode(...new Uint8Array(bytes))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, ''); }
}();
