'use strict';
// What goes by the relay itself is locked between phone and TV (Sealed.kt): the relay carries it, and can neither read nor change
// it, nor bring it a second time. The phone's key never leaves the phone here; both know its hash, and all that is needed comes of that.
window.Seal = class {
  /** What a key, an invitation or a one-tap link's code begins with that was made by a box which takes nothing else by this way: no relay can say otherwise. */
  static MARK = '5ea1';
  /** What a relay may say for itself of a TV that takes it locked: no such key, its time there is over, too much, not now, and no way to it. */
  static OWN = [401, 402, 413, 429, 502, 503, 504];
  /** secret → { name, key } */
  #keys = new Map();
  /** name → { e, off }: the TV's own count of time, which begins anew each time Kashi starts. */
  #clocks = new Map();
  /** Relays behind which a TV from before this stands, until when. */
  #plain = new Map();

  static #bytes(s) { return new TextEncoder().encode(s); }
  static #hex(b) { return [...new Uint8Array(b)].map((x) => x.toString(16).padStart(2, '0')).join(''); }
  static #some(n) { return crypto.getRandomValues(new Uint8Array(n)); }

  #key(secret) {
    if (!this.#keys.has(secret)) this.#keys.set(secret, (async () => {
      const hash = Seal.#hex(await crypto.subtle.digest('SHA-256', Seal.#bytes(secret)));
      const from = await crypto.subtle.importKey('raw', Seal.#bytes(hash), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']), make = (what) => crypto.subtle.sign('HMAC', from, Seal.#bytes(what));
      return { name: new Uint8Array(await make('kashi sealed name')).slice(0, 8), key: await crypto.subtle.importKey('raw', await make('kashi sealed key'), 'AES-GCM', false, ['encrypt', 'decrypt']) };
    })());
    return this.#keys.get(secret);
  }

  /** 1, the key's name, twelve bytes of chance, and then a line of JSON with the request and its body after it, locked. */
  async #lock({ name, key }, head, body, iv = Seal.#some(12)) {
    const first = Seal.#bytes(JSON.stringify(head) + '\n'), all = new Uint8Array(first.length + body.length); all.set(first); all.set(body, first.length);
    return new Blob([new Uint8Array([1]), name, iv, await crypto.subtle.encrypt({ name: 'AES-GCM', iv, additionalData: Seal.#bytes('ask') }, key, all)]);
  }
  /** 1, twelve bytes of chance, and the same: only the answer to the very request that had [n]. */
  async #unlock({ key }, n, b) {
    const all = new Uint8Array(await crypto.subtle.decrypt({ name: 'AES-GCM', iv: b.slice(1, 13), additionalData: Seal.#bytes('answer ' + n) }, key, b.slice(13))), end = all.indexOf(10);
    return [JSON.parse(new TextDecoder().decode(all.slice(0, end))), all.slice(end + 1)];
  }

  /**
   * As fetch(relay + 'api/' + path), and { r, sealed }: with false it is the relay's own word, or a TV's from before this. [must]:
   * this TV is known to take it so. A plain word is then believed only where it says that there is no way, or no such key.
   */
  async fetch(relay, path, { method = 'GET', headers = {}, body, signal } = {}, must = false) {
    const token = String(headers.Authorization || '').replace(/^Bearer /, ''), [what, asked] = path.split('?');
    // who has no key yet locks with the code itself: an invitation, or that of a one-tap link
    const code = token ? '' : what === 'pair' ? JSON.parse(body).code : what === 'go' ? (body ? JSON.parse(body).c : new URLSearchParams(asked).get('c')) : '';
    const secret = token || (/^[0-9a-f]{32}$/.test(code) ? code : ''), plain = async () => ({ r: await fetch(relay + 'api/' + path, { method, headers, body, signal }), sealed: false });
    must ||= secret.startsWith(Seal.MARK); if (secret && must && !crypto.subtle) throw new Error('no locks here');
    if (!secret || !crypto.subtle || (!must && this.#plain.get(relay) > Date.now())) return plain();
    const key = await this.#key(secret), known = Seal.#hex(key.name), sent = body === undefined ? new Uint8Array() : new Uint8Array(await new Response(body).arrayBuffer()), [p, q] = path.split('?');
    for (let turn = 1; ; turn++) {
      const clock = this.#clocks.get(known), n = Seal.#hex(Seal.#some(12));
      const head = { m: method, p: '/api/' + p, q: Object.fromEntries(new URLSearchParams(q)), e: clock?.e || '', t: clock ? Date.now() + clock.off : 0, n };
      // of a kind for which no browser asks the relay first whether it may
      const r = await fetch(relay + 'api/sealed', { method: 'POST', headers: { 'Content-Type': 'text/plain' }, body: await this.#lock(key, head, sent), signal }), b = new Uint8Array(await r.arrayBuffer());
      if (!r.ok || b[0] !== 1) {
        const own = new Response(b, { status: r.status, headers: { 'Content-Type': r.headers.get('Content-Type') || '' } });
        if (must ? Seal.OWN.includes(r.status) : r.status === 402 || r.status > 404) return { r: own, sealed: false, must };
        if (must) throw new Error('not locked');
        const old = await plain(); if (old.r.ok) this.#plain.set(relay, Date.now() + 600000); return old;
      }
      const [s, out] = await this.#unlock(key, n, b);
      this.#clocks.set(known, { e: s.e, off: s.t - Date.now() });
      if (s.s === 425) {
        // it was started anew, or this phone's clock was moved. But so it answers, too, what it has done already, and a relay may bring a
        // thing twice and show only this: again go only what had no time in it, which is never done, and what changes nothing
        if (turn < 3 && (!head.e || method === 'GET')) continue;
        throw new Error('it may be done, or not');
      }
      return { r: new Response(out, { status: s.s, headers: { 'Content-Type': s.c } }), sealed: true };
    }
  }
};
