'use strict';
// How the app reaches the box: by the straight line at home (line.js), else by the owner's relay, if
// there is one. app.js asks here for what the box's own page asks the box itself.
window.way = new class {
  #opening = null;
  #tryAt = 0;
  line = null;
  /** When the phone came back to this page: what was asked before that is lost, and says nothing of the TV. */
  woke = 0;
  /** Requests go by the relay now. */
  away = false;
  /** The box this app belongs to: { print, ip, away }. */
  box = JSON.parse(localStorage.getItem('kashi-box') || 'null');

  /** This phone's key to that box. */
  token = localStorage.getItem('kashi-token');
  keepToken(t) { this.token = t; if (t) localStorage.setItem('kashi-token', t); else localStorage.removeItem('kashi-token'); }
  /** The box's own word of itself, each time it comes. */
  saw(state) { this.learn(state); localStorage.setItem('kashi-state', JSON.stringify(state)); }

  constructor() {
    let left = 0;
    document.addEventListener('visibilitychange', () => {
      if (document.hidden) { left = Date.now(); return; }
      // a phone lets a page's lines die while it sleeps, and tells the page much later
      if (Date.now() - left > 4000) { this.woke = Date.now(); this.line?.close(); this.#anew(); }
    });
    window.addEventListener('online', () => this.#anew());
  }

  keep(box) { this.box = box; localStorage.setItem('kashi-box', JSON.stringify(box)); this.line?.close(); this.away = false; this.#anew(); this.#open().catch(() => {}); }
  /** What is being tried belongs to another network, or another box. */
  #anew() { this.#opening = null; this.#tryAt = 0; }

  /** What the box says of itself: its address may change, and a relay come or go. */
  learn({ app, away }) {
    const [ip, print] = (app?.here || '').split('-');
    if (print !== this.box.print || (ip === this.box.ip && away.url === (this.box.away || ''))) return;
    this.box = { ...this.box, ip, away: away.url };
    localStorage.setItem('kashi-box', JSON.stringify(this.box));
  }

  #open() {
    if (this.#opening) return this.#opening;
    const { ip, print } = this.box;
    // a phone's first line of the day may take long: each request gives up sooner, and the next one finds this still going on
    const mine = this.#opening = Line.open({ hosts: [ip, `kashi-${print.slice(0, 8)}.local`], port: 8766, print }, 15)
      .then((l) => {
        if (this.box.print !== print) { l.close(); throw new Error('another box now'); }
        if (this.line?.up) { l.close(); return this.line; }
        this.line = l; this.away = false; return l;
      })
      .finally(() => { if (this.#opening === mine) { this.#opening = null; this.#tryAt = Date.now() + 10000; } });
    return mine;
  }

  /** As fetch('api/' + path). */
  async request(path, opts = {}) {
    if (!this.box) throw new Error('no box yet');
    let line = this.line?.up ? this.line : null;
    if (!line) {
      const relay = this.box.away;
      if (!this.away || Date.now() > this.#tryAt) {
        const opening = this.#open(); opening.catch(() => {});
        // with a relay to go by, home has a moment to answer; and once away, it is asked beside
        if (!relay) line = await Promise.race([opening, new Promise((_, no) => setTimeout(() => no(new Error('no answer yet')), 4000))]);
        else if (!this.away) line = await Promise.race([opening.catch(() => null), new Promise((r) => setTimeout(r, 1500))]);
      }
      if (!line) { this.away = true; return fetch(relay + 'api/' + path, opts); }
    }
    // this one is asked every moment and answered at once: no answer is a dead line
    const timer = path === 'state' && setTimeout(() => line.close(), 3000);
    try { return await line.call('api/' + path, opts); } finally { clearTimeout(timer); }
  }

  /**
   * What an address or a QR code says: { code | token, ip, print }, { page }: an older box's own page, or null.
   * manager: the TV was told to make the next phone one, so this one pairs though it is paired already.
   */
  read(text) {
    const m = /#(?:(m?)(\d{6})|k=([0-9a-f]{64}))-((?:\d{1,3}\.){3}\d{1,3})-([0-9a-f]{64})$/.exec(text);
    if (m) return { manager: !!m[1], code: m[2], token: m[3], ip: m[4], print: m[5] };
    return /^http:\/\/(10|192\.168|172\.(1[6-9]|2\d|3[01]))\.[\d.]+:8765\/#\d{6}$/.test(text) ? { page: text } : null;
  }
  /** The address that opens this app as this phone's own, wherever it is kept. */
  address(token) { return this.box && token ? `#k=${token}-${this.box.ip}-${this.box.print}` : ''; }
}();
