'use strict';
// How the app reaches a TV: by the straight line at home (line.js), else by such a line from wherever the
// phone is, that the owner's relay only introduces; and where a network lets neither through, by the relay
// itself, locked (seal.js). It knows every TV of this phone and speaks with the one that is open. app.js asks here for
// what the box's own page asks the box itself.
window.way = new class {
  /** Ends when another TV is opened, and with it all that was going on with this one. */
  #here = new AbortController();
  #opening = null;
  #tryAt = 0;
  #taken = false;
  /** The line from afar that is being opened, how long the requests wait for it, and when to try again. */
  #reaching = null;
  #reachWait = 0;
  #reachAt = 0;
  /** When the phone, speaking from afar, looks again whether it is home by now. */
  #homeAt = 0;
  line = null;
  /** When the phone came back to this page: what was asked before that is lost, and says nothing of the TV. */
  woke = 0;
  /** This phone is not where the TV is: requests go by the line from afar, or by the relay. */
  away = false;
  /** The relay answers, and says the box is not there. [goneAt]: the last it heard of it, by this phone's clock; 0: it does not say. */
  off = false;
  goneAt = 0;
  /** What went by the relay itself last was locked. */
  sealed = false;
  /** The relay says that the TV does not know this phone: it may be so, but only the TV's own word takes the key off the phone. */
  unknown = false;
  #seal = new Seal();

  /** The open TV; each tab has its own. */
  #print;
  /** A TV this phone has no key to yet: kept only once there is one. */
  #fresh = null;
  /** How often the open one was looked for by each way while it may be either of two, see next(). */
  #looked = { home: 0, far: 0, relay: 0 };
  /** When it became another one. */
  #turned = 0;

  constructor() {
    if (!localStorage.getItem('kashi-tvs')) {
      // up to 0.3 the app knew one TV
      const [box, token, came, state] = ['box', 'token', 'came', 'state'].map((k) => localStorage.getItem('kashi-' + k)), b = JSON.parse(box);
      this.#keep({ open: b?.print, came: came ? [came] : [], tvs: b && token ? [{ print: b.print, name: 'تلویزیون', ips: [b.ip], away: b.away || '', token, state: JSON.parse(state) }] : [] });      // fa
      for (const k of ['box', 'token', 'came', 'state']) localStorage.removeItem('kashi-' + k);
    }
    const { open, tvs } = this.#kept();
    this.#print = (tvs.find((b) => b.print === open) || tvs[0])?.print;

    let left = 0;
    document.addEventListener('visibilitychange', () => {
      if (document.hidden) { left = Date.now(); return; }
      // a phone lets a page's lines die while it sleeps, and tells the page much later
      if (Date.now() - left > 4000) { this.woke = Date.now(); this.line?.close(); this.#anew(); }
    });
    // a line from afar may live on through a change of network, and the new one be the TV's own
    const moved = () => { this.#anew(); this.#homeAt = 0; };
    window.addEventListener('online', moved);
    const net = navigator.connection; let kind = net?.type;           // it tells of every change of speed too
    net?.addEventListener?.('change', () => { if (net.type !== kind) { kind = net.type; moved(); } });
  }

  /* ---------- the TVs of this phone ---------- */
  /**
   * What the phone keeps: { open, came, tvs }. [came]: the keys that came in an address. A TV is known by its
   * certificate: { print, name, ips, away, token, state, bell }: its own last word, and what it was given to send news to
   * this phone (bell.js). Read each time, as another tab of the app writes here too.
   */
  #kept() { return JSON.parse(localStorage.getItem('kashi-tvs')); }
  #keep(k) { localStorage.setItem('kashi-tvs', JSON.stringify(k)); }
  #change(print, what) { const k = this.#kept(), b = k.tvs.find((x) => x.print === print); if (b) { Object.assign(b, what); this.#keep(k); } }
  /** Keeps this TV, new or known, and opens it. */
  #add(box) {
    const k = this.#kept(), i = k.tvs.findIndex((b) => b.print === box.print);
    k.tvs.splice(i < 0 ? k.tvs.length : i, 1, box); k.open = this.#print = box.print; this.#fresh = null; this.#keep(k);
  }

  get tvs() { return this.#kept().tvs; }
  /** The TV that is open, or being paired with. */
  get box() { return this.#fresh || this.tvs.find((b) => b.print === this.#print) || null; }
  /** This phone's key to it. */
  get token() { return this.box?.token || null; }
  keepToken(t) { if (!this.#fresh) this.#change(this.#print, { token: t }); else if (t) this.#add({ ...this.#fresh, token: t }); }

  /** What it says of itself, each time it comes: its addresses may change, and a relay come or go. */
  saw(state) {
    const { here, all } = state.app || {}, [ip, print] = (here || '').split('-');
    const ips = [...new Set([ip, ...(all || [])])].filter((a) => /^(\d{1,3}\.){3}\d{1,3}$/.test(a));
    const flat = state.away?.udp === false; if (flat && !this.box?.flat) this.#reachAt = 0;          // a line that could not open may now
    this.#change(this.#print, { state, away: state.away?.url || '', flat, seals: state.seals > 0 || this.box?.seals, ...(print === this.#print && ips.length && { ips }) });
    // Safari's address is what an iPhone's icon will be made with
    const at = this.address(this.token);
    if (navigator.standalone === false && location.hash !== at) history.replaceState(history.state, '', location.pathname + at);
  }

  /** Opens a TV this phone knows; without one named, the last. */
  open(print = this.#print) {
    this.#leave(); this.#fresh = null; this.#print = print;
    const k = this.#kept(); k.open = print; this.#keep(k);
    if (this.box) this.#dial().catch(() => {});
  }
  /** Opens the TV that a square or an address tells of, see read(). */
  take(p) {
    const known = this.tvs.find((b) => b.print === p.print), ips = [...new Set([p.ip, ...(known?.ips || [])])];
    // only the TV itself says where its relay is: another's word would send this phone's key there
    if (known?.token && !p.anew) { this.#change(p.print, { ips }); return this.open(p.print); }
    const box = { name: this.#name(), state: null, ...known, print: p.print, ips, away: p.away || known?.away || '', token: p.token || null };
    this.#leave(); if (box.token) this.#add(box); else this.#fresh = box;
    this.#dial().catch(() => {});
  }
  given(print, bell) { this.#change(print, { bell }); }
  rename(print, name) { if (this.#fresh?.print === print) this.#fresh.name = name; else this.#change(print, { name }); }
  remove(print) { const k = this.#kept(); k.tvs = k.tvs.filter((b) => b.print !== print); this.#keep(k); if (print === this.#print) this.open(k.tvs[0]?.print || null); }
  /** The last word to a TV that is taken off this phone, by ways of its own: those of the open one close with it. */
  async part({ print, ips, away, token, seals }, path, body) {
    const opts = { method: 'POST', headers: { Authorization: 'Bearer ' + token, 'Content-Type': 'application/json' }, body: JSON.stringify(body), signal: AbortSignal.timeout(8000) };
    await Promise.allSettled([Line.open({ hosts: ips, port: 8766, print }, 6, opts.signal).then((l) => l.call('api/' + path, opts).finally(() => l.close())), away && this.#seal.fetch(away, path, opts, seals)]);
  }
  /**
   * The open TV is about to be another one by a backup (backup.js), known by [print] and with [away] at its relay; with null, it
   * is not after all. Until it is seen as that, or becomes() is told, it is looked for as both in turn: also when this page is
   * closed meanwhile.
   */
  next(print, away = '') { this.#change(this.#print, { next: print ? { print, away } : undefined }); }
  /** It is that one now. Did the phone know it before, by that print, the two are one again: with the name it had, and the key that is sure to fit. */
  becomes() {
    const k = this.#kept(), mine = k.tvs.find((b) => b.print === this.#print), { print, away } = mine?.next || {};
    if (!print) return;
    const old = k.tvs.find((b) => b !== mine && b.print === print);
    Object.assign(mine, { print, away, next: undefined }, old && { name: old.name, ips: [...new Set([...mine.ips, ...old.ips])] });
    if (old) { k.tvs = k.tvs.filter((b) => b !== mine); k.tvs[k.tvs.indexOf(old)] = mine; }
    k.open = this.#print = print; this.#keep(k); this.#turned = Date.now(); this.line?.close(); this.#anew();
  }
  /** The open TV as it is to be looked for now by this [way], and whether that is as the one it is to become. */
  #as(way) { const b = this.box, n = b.next && this.#looked[way]++ % 2; return [n ? { ...b, ...b.next } : b, !!n]; }

  /** What a new TV is called, until it is given a name. Kept in Persian on every phone, and said in the phone's own language by tvCalled() of shell.js: that must not be the name of another one either. */
  #name() {
    const names = this.tvs.map((b) => b.name); if (!names.length) return 'تلویزیون';                // fa
    let n = names.length + 1; const name = () => 'تلویزیون ' + n.toLocaleString('fa-IR');      // fa
    while (names.includes(name()) || names.includes('TV ' + n)) n++;
    return name();
  }

  /**
   * What an address or a QR code says: { code | token, ip, print, away }, { page }: an older box's own page, or null.
   * The code is the TV's six digits or an invitation. anew: a box before 0.4 was told on the TV to pair this phone
   * though it is paired already.
   */
  read(text) {
    const m = /#(?:(m?)(\d{6})|k=([0-9a-f]{64})|i=([0-9a-f]{32}))-((?:\d{1,3}\.){3}\d{1,3})-([0-9a-f]{64})(?:-(\S*))?$/.exec(text);
    if (!m) return /^http:\/\/(10|192\.168|172\.(1[6-9]|2\d|3[01]))\.[\d.]+:8765\/#\d{6}$/.test(text) ? { page: text } : null;
    let away = ''; try { away = decodeURIComponent(m[7] || ''); } catch { /* cut short on its way */ }
    return { anew: !!m[1], code: m[2] || m[4], invited: !!m[4], token: m[3], ip: m[5], print: m[6], away: /^https?:\/\/.+\/$/.test(away) ? away : '' };
  }
  /** Is this key news? An iPhone's icon opens at the address it was made with for good, and that is taken once. */
  news(token) {
    const k = this.#kept(); if (k.came.includes(token) || k.tvs.some((b) => b.token === token)) return false;
    k.came.push(token); this.#keep(k); return true;
  }
  /** The address that opens this app with this phone's key to the open TV, wherever it is kept. */
  address(token) { const b = this.box; return b && token ? `#k=${token}-${b.ips[0]}-${b.print}` + (b.away && '-' + encodeURIComponent(b.away)) : ''; }

  /* ---------- the way to the open one ---------- */
  #leave() { this.#here.abort(); this.#here = new AbortController(); this.again(); this.line = null; }
  /** Looks for it from the start, at home first. */
  again() { this.line?.close(); this.away = this.off = this.unknown = false; this.over = ''; this.#anew(); }
  /** What is being tried belongs to another network, or another TV. */
  #anew() { this.#opening = this.#reaching = null; this.#tryAt = this.#reachAt = 0; this.#taken = false; }
  /** 'home'; from afar 'straight', 'bridge' or 'sealed' (all locked between phone and TV), and 'relay' where the TV is from before that. */
  async how() { return !this.away ? 'home' : this.line?.up ? this.line.how() : this.sealed ? 'sealed' : 'relay'; }

  #dial() {
    if (this.#opening) return this.#opening;
    const [{ ips, print }, next] = this.#as('home'), name = `kashi-${print.slice(0, 8)}.local`, here = this.#here.signal;
    // a phone's first line of the day may take long: each request gives up sooner, and the next one finds this still going on
    const mine = this.#opening = Line.open({ hosts: this.#taken ? [name] : [...ips, name], port: 8766, print }, 15, here)
      .then((l) => {
        if (here.aborted) { l.close(); throw new Error('another TV now'); }
        if (next) this.becomes();
        const was = this.line?.up && this.line;
        if (was && !was.far) { l.close(); return was; }
        if (was) setTimeout(() => was.close(), 20000);         // home again, with something still on its way there
        this.line = l; this.away = this.off = this.#taken = false; return l;
      })
      .catch((e) => {
        // the modem gave this one's address to another of the family's TVs: the next time by its name alone
        // but one that is just becoming another one is still there for a moment as what it was
        if (this.#opening === mine) this.#taken = e.message === 'another box' && !this.box?.next && Date.now() - this.#turned > 120000;
        throw e;
      })
      .finally(() => { if (this.#opening === mine) { this.#opening = null; this.#tryAt = Date.now() + 10000; } });
    return mine;
  }

  /** The line from afar. */
  #reach() {
    if (this.#reaching) return this.#reaching;
    const [{ away: relay, print, flat }, next] = this.#as('far'), here = this.#here.signal;
    this.#reachWait = Date.now() + 3500;
    const mine = this.#reaching = Line.open({ relay, print, flat }, 12, here)
      .then((l) => {
        if (here.aborted) { l.close(); throw new Error('another TV now'); }
        if (next) this.becomes();
        if (this.line?.up) { l.close(); return this.line; }
        l.far = true; this.line = l; this.away = true; this.off = false; this.#homeAt = Date.now() + 60000; return l;
      })
      .finally(() => { if (this.#reaching === mine) { this.#reaching = null; this.#reachAt = Date.now() + 30000; } });
    return mine;
  }

  /**
   * Tries the way from another city from wherever this phone is, and leaves the way it goes by now alone: { ms, status, sealed } of a
   * question by the relay itself, no ms: it was not reached; and { line }: 'straight', 'bridge', or '' where none opened. [told] hears each step.
   */
  async probe(told) {
    const { away: relay, print, token, seals, flat } = this.box, out = {}, from = performance.now();
    try {
      const { r, sealed } = await this.#seal.fetch(relay, 'state', { headers: { Authorization: 'Bearer ' + token }, signal: AbortSignal.timeout(15000) }, seals);
      Object.assign(out, { ms: Math.round(performance.now() - from), status: r.status, sealed });
    } catch { return out; }
    if (out.status !== 200) return out;
    told(out);
    try { const l = await Line.open({ relay, print, flat }, 12); out.line = await l.how(); l.close(); } catch { out.line = ''; }
    return out;
  }

  /** As fetch('api/' + path). */
  async request(path, opts = {}) {
    const box = this.box, relay = box?.away, here = this.#here.signal, state = path.split('?')[0] === 'state';       // a phone in English asks for state?lang=en
    if (!box) throw new Error('no TV yet');
    let line = this.line?.up ? this.line : null;
    if (!line && !(relay && this.away && Date.now() < this.#tryAt)) {
      const opening = this.#dial(); opening.catch(() => {});
      // with a relay to go by, home has a moment to answer; and once away, it is asked beside
      if (!relay) line = await Promise.race([opening, new Promise((_, no) => setTimeout(() => no(new Error('no answer yet')), 4000))]);
      else if (!this.away) line = await Promise.race([opening.catch(() => null), new Promise((r) => setTimeout(r, 1500))]);
      here.throwIfAborted(); opts.signal?.throwIfAborted();
    }
    if (!line && (this.#reaching || Date.now() >= this.#reachAt)) {
      this.away = true;
      // home may still answer, only late
      const home = new Promise((r) => { this.#opening?.then(r, () => {}); }), far = this.#reach().catch(() => {});
      await Promise.race([home, far, new Promise((r) => setTimeout(r, Math.max(0, this.#reachWait - Date.now())))]);
      line = this.line?.up ? this.line : null; here.throwIfAborted(); opts.signal?.throwIfAborted();
    }
    if (!line) { const [as, next] = this.#as('relay'); if (!as.away) throw new Error('no relay'); return this.#byRelay(as.away, path, opts, here, next); }
    if (line.far && state && Date.now() >= this.#homeAt) { this.#homeAt = Date.now() + 60000; this.#dial().catch(() => {}); }
    if (!state) return line.call('api/' + path, opts);
    // this one is asked every moment and answered at once: no answer is a dead line, unless it only stands behind a film that is going
    const all = () => line.moved + line.queued; let was = line.moved - all(), timer;
    const answer = line.call('api/' + path, opts), look = () => { timer = setTimeout(() => { if (line.moved <= was) return line.close(); was = line.moved; look(); }, line.far ? 8000 : 3000); };
    was += all(); look();
    try { return await answer; } finally { clearTimeout(timer); }
  }

  async #byRelay(relay, path, opts, here, next) {
    const ctl = new AbortController(), stop = () => ctl.abort(), ends = [here, opts.signal], tells = ['state', 'pair'].includes(path.split('?')[0]);
    this.away = true;
    for (const s of ends) s?.addEventListener('abort', stop);
    try {
      if (tells) { this.off = this.unknown = false; this.over = ''; }
      const { r, sealed, must } = await this.#seal.fetch(relay, path, { ...opts, signal: ctl.signal }, this.box?.seals), body = await r.blob(); this.sealed = sealed;
      // the relay does not carry for this TV any more, or not for now: 'over', or 'off' where its owner closed it
      if (tells && !sealed && r.status === 402) { this.over = await body.text().then((t) => (JSON.parse(t).why === 'off' ? 'off' : 'over')).catch(() => 'over'); throw new Error('the relay does not carry for this TV'); }
      // the relay's own word, not the box's: there is no way to the TV
      if (tells && !sealed && r.status >= 502) {
        const { since } = await body.text().then((t) => JSON.parse(t) || {}).catch(() => ({}));
        this.off = r.status > 502; this.goneAt = since > 0 ? Date.now() - since : 0; throw new Error('the box is not there');
      }
      if (next && r.ok) this.becomes();
      // locked with an invitation that the box knows no more, it could not even be read there
      if (!sealed && r.status === 401 && path.split('?')[0] === 'pair') return new Response(JSON.stringify({ error: tr`این دعوت دیگر کار نمی‌کند. یک دعوت تازه بگیر.` }), { status: 403, headers: { 'Content-Type': 'application/json' } });
      if (must && r.status === 401) { this.unknown = true; throw new Error('not known there, says the relay'); }
      // what it says beside is not the TV's word either, so it is not shown as such
      if (must && !sealed) return new Response(JSON.stringify({ error: r.status === 413 ? tr`این برای راه رله زیاد است. در خانه یا با اینترنت دیگری بفرست.` : r.status === 402 ? tr`اشتراک رله‌ی این تلویزیون تمام شده.` : r.status === 429 ? (await body.text().then(JSON.parse).catch(() => ({}))).share ? tr`سهم امروز این تلویزیون از رله تمام شد. دکمه‌ها کار می‌کنند؛ عکس و فیلم فردا دوباره می‌رود.` : tr`رله می‌گوید کمی صبر کن.` : tr`تلویزیون جواب نمی‌دهد` }), { status: r.status, headers: { 'Content-Type': 'application/json' } });
      return new Response(body, { status: r.status, headers: { 'Content-Type': r.headers.get('Content-Type') || '' } });
    } finally { for (const s of ends) s?.removeEventListener('abort', stop); }
  }
}();
