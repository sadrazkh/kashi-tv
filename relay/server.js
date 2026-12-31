'use strict';
// Kashi's relay: the way to the TV box from another city. No packages, Node 18 or newer.
//
//   RELAY_KEY   the word a box must know to use this relay (12 characters or more)
//   RELAY_OPEN  1: a relay for everybody. Any box comes in without that word, nothing passes but what is locked between a phone and its
//               TV, no page is served, and what passes in a day has an end, for each box and for all of them (EACH_GB, ALL_GB: 5 and 100)
//   DATA        a folder for customers: others the owner lets in, each with a key, a date and a share of their own (customers.js, its panel at /panel/)
//   PORT        8080 when not set
//   HOST        the address to listen on; every one when not set
//   UDP_PORT    where phones and boxes meet for a line of their own. Without it (a host that has no UDP) they ask a public STUN server
//               how they look from outside, are told of each other here, and where their modems let no such line through, all goes by https
//   UDP_SHOWN   the same as they see it, where another port leads here (Docker)
//
// The box stands behind a home modem nobody can reach into, so it asks here for the phones' requests
// (POST /box/poll, held until there is one) and sends each answer back (POST /box/answer). A phone
// opens /b/<box>/ : the same page the box serves at home, from here, with its api/ carried to the box.
// The box itself checks every phone's token. Nothing is stored, but the list of customers where there is one, and no request is logged.
//
// A box that went dark cannot say so itself. It leaves a word for its phones here (POST /box/watch), locked for each of
// them and signed, and when nothing has been heard of it for a while that word goes out to Apple's or Google's push service.
//
// The phones' app does better: it asks here only to be introduced (POST /b/<box>/api/line), and then the two
// speak straight with each other, from one country to another, or over the bridge below where their modems let
// no such line through. That line is locked between the two of them, so this server cannot read it.
const http = require('http'), fs = require('fs'), path = require('path'), crypto = require('crypto'), dgram = require('dgram'), zlib = require('zlib');
const { createCustomers, createPanel, lasts } = require('./customers.js');

const TYPES = { html: 'text/html; charset=utf-8', js: 'text/javascript; charset=utf-8', css: 'text/css; charset=utf-8', ttf: 'font/ttf', png: 'image/png', webp: 'image/webp' };
const HOLD = 25000, GONE = 15000, ANSWER = 60000, WAITING = 30, PHONE_BODY = 3 << 20, HELD = 12 << 20, HANDED = 4 << 20, BOX_BODY = 12 << 20, WORDLESS = 4096;
/** What is in this server's memory at one moment, of whomever, and one address's part of it. */
const CARRIED = 96 << 20, ITS_PART = 24 << 20;
const GUESSES = 100, SPAN = 10 * 60000;     // a box left with an old key asks some twenty times in this while, and must not shut its own home out
/** The relay's own sentences are few. A phone is answered in the language it asks in, by the box and here: lang=en, or none for Persian. */
const inTongue = (url) => (fa, en) => (url.searchParams.get('lang') === 'en' ? en : fa);
const sha = (s) => crypto.createHash('sha256').update(s).digest();
/** A box answers with JSON, pictures and plain bytes, never with a page of its own on this address. */
const harmless = (type) => /^(application\/(json|octet-stream)|image\/(png|jpeg|webp))(?=;|$)/.exec(type)?.[0] || 'text/plain';

const LOCAL = /^(127\.|10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.|::1$|f[cd]|fe80:)/i;
/** Whose guess this is. The proxy beside us says it, and from farther off that word is worth nothing. '': nobody that can be told from the others. */
function who(req) {
  const plain = (a) => String(a || '').split(',').pop().trim().replace(/^::ffff:/i, '');
  const near = plain(req.socket.remoteAddress), a = LOCAL.test(near) ? plain(req.headers['x-forwarded-for']) : near;
  if (LOCAL.test(a)) return '';
  return a.includes(':') ? (a.split('::')[0] + ':0:0:0:0').split(':').slice(0, 4).join(':') : a;       // a home has a whole /64 of them
}

const LINES = 1000, LINES_OF_A_BOX = 16, LINES_OF_ONE = 64, QUIET = 60000, COOKIE = 0x2112a442;
/** A line's name: new for each, and known only to the phone, its box and this relay. */
const LINE = /^kashi[0-9a-z]{27}$/;

/** What a phone says of itself where no bridge sees it: how its modem shows it to the world. */
const SEEN = /^(\d{1,3}\.){3}\d{1,3}:\d{1,5}$/;
/**
 * For everybody: that many boxes, so many new ones from one address in SPAN and so many at once, how many boxes' shares one address has,
 * what is still carried when a day's share is used up, and how much more of that in a day, as a part of the share.
 */
const BOXES = 2000, NEW = 20, OF_ONE = 40, SHARES = 2, MORE = 1.2, SMALL = 64 << 10, GB = 1e9, DAY = 24 * 3600000;

const LEAST = 60000, MOST = 24 * 3600000, WORDS = 20, WORD = 4096, WATCH_BODY = 256 << 10, TICK = 15000, REST = 60000;
/** Where a browser's push may live. A box names the address, and this server is to knock nowhere else for it. */
const PUSH = /^(fcm\.googleapis\.com|updates\.push\.services\.mozilla\.com|([a-z0-9-]+\.)+(push\.apple\.com|notify\.windows\.com))$/;
const PUSH_SAYS = { authorization: 'Authorization', ttl: 'TTL', urgency: 'Urgency', topic: 'Topic', 'content-encoding': 'Content-Encoding', 'content-type': 'Content-Type' };
/** One word as a box gave it, or null where it is not one to send. */
function word(w) {
  let url; try { url = new URL(w.url); } catch (e) { return null; }
  const body = Buffer.from(String(w.body || ''), 'base64'), headers = {};
  if (url.protocol !== 'https:' || url.port || url.username || url.password || url.href.length > 2048 || !PUSH.test(url.hostname) || !body.length || body.length > WORD) return null;
  for (const [k, v] of Object.entries(w.headers || {})) {
    const name = PUSH_SAYS[k.toLowerCase()];
    if (name) { if (!/^[ -~]{1,1024}$/.test(v)) return null; headers[name] = String(v); }
  }
  return { url: url.href, headers, body };
}
/** → its status; 0: it was not reached. */
const post = (w) => fetch(w.url, { method: 'POST', headers: w.headers, body: w.body, redirect: 'manual', signal: AbortSignal.timeout(15000) })
  .then((r) => { r.body?.cancel().catch(() => {}); return r.status; }, () => 0);

/** What a STUN message says that matters here, or null: { asks, user, chosen, id }. */
function stun(m) {
  if (m.length < 20 || m[0] > 1 || m.readUInt32BE(4) !== COOKIE || m.readUInt16BE(2) + 20 !== m.length) return null;
  const s = { asks: m.readUInt16BE(0) === 1, user: '', chosen: false, id: m.toString('latin1', 8, 20) };
  for (let i = 20; i + 4 <= m.length;) {
    const type = m.readUInt16BE(i), n = m.readUInt16BE(i + 2);
    if (type === 0x0006) s.user = m.toString('latin1', i + 4, i + 4 + n);
    if (type === 0x0025) s.chosen = true;
    i += 4 + n + (-n & 3);
  }
  return s;
}
/** "This is how you look from here": all that a STUN server says. */
function seenAs(m, from) {
  const out = Buffer.alloc(32); out.writeUInt16BE(0x0101, 0); out.writeUInt16BE(12, 2); m.copy(out, 4, 4, 20);
  out.writeUInt16BE(0x0020, 20); out.writeUInt16BE(8, 22); out[25] = 1; out.writeUInt16BE(from.port ^ (COOKIE >>> 16), 26);
  from.address.split('.').forEach((n, i) => { out[28 + i] = Number(n) ^ m[4 + i]; });
  return out;
}

/**
 * Where phone and box meet. It tells the box how each of the two looks from outside, and passes the datagrams of a line on
 * from the one to the other: only of lines asked for over https a moment ago, and never to anybody else.
 */
function createBridge() {
  /** Whether this many bytes more may pass for this box. */
  let may = () => true;
  const socket = dgram.createSocket('udp4'), lines = new Map(), ends = new Map();
  const at = (a) => a.address + ':' + a.port, to = (a, m) => socket.send(m, a.port, a.address, () => {});    // throws where the port is none
  /** Who writes from [a] is on this side of this line from now on. */
  function end(l, side, a) {
    const k = at(a), was = ends.get(k), e = was?.l === l && was.side === side ? was : { l, side, told: 0 };
    ends.set(k, e); l.ends.delete(k); l.ends.add(k);
    if (l.ends.size > 8) { const old = l.ends.values().next().value; l.ends.delete(old); if (ends.get(old)?.l === l) ends.delete(old); }
    return e;
  }
  function drop(name) { const l = lines.get(name); lines.delete(name); for (const k of l.ends) if (ends.get(k)?.l === l) ends.delete(k); }

  socket.on('message', (m, from) => {
    if (!from.port) return;                                // nobody writes from there but who wants this to fall over at the answer
    const s = stun(m), name = s?.asks ? s.user.split(':')[0] : '';
    if (s?.asks && !name) return to(from, seenAs(m, from));
    if (name) {                                            // a phone knocks
      const l = lines.get(name); if (!l) return;
      l.seen = Date.now();
      // it may knock from two addresses at once: each is answered, and the one it chooses gets the rest
      if (!l.phone || s.chosen) l.phone = from;
      const e = end(l, 'phone', from);
      l.asked.set(s.id, from); if (l.asked.size > 32) l.asked.delete(l.asked.keys().next().value);
      if (!l.box || !may(l.of, m.length)) return;
      to(l.box, m);
      // and how it looks from outside, for the box to write to: then its own modem lets this phone in. The phone is not
      // told so by STUN: a browser throws away all else that comes from its STUN server's address, and the bridge is there
      if (Date.now() - e.told >= 250) { e.told = Date.now(); to(l.box, Buffer.from('kashi-from ' + at(from))); }
      return;
    }
    const joins = m.length < 64 && /^kashi-join (\w+)$/.exec(m.toString('latin1'));
    if (joins) { const l = lines.get(joins[1]); if (l) { l.seen = Date.now(); l.box = from; end(l, 'box', from); to(from, Buffer.from('kashi-here')); } return; }
    const e = ends.get(at(from)); if (!e || !may(e.l.of, m.length)) return;
    if (e.side === 'phone') { e.l.phone = from; if (e.l.box) to(e.l.box, m); return; }
    const phone = (s && e.l.asked.get(s.id)) || e.l.phone;
    if (phone) to(phone, m);
  });
  socket.on('error', () => {});                            // one datagram that could not be sent; a taken port is heard by who listens
  const timer = setInterval(() => { for (const [name, l] of lines) if (Date.now() - l.seen > QUIET) drop(name); }, 15000); timer.unref();
  socket.on('close', () => clearInterval(timer));
  return {
    socket,
    limit(f) { may = f; },
    /** A line of this box is about to begin. False: too many. */
    expect(name, box, whose = '') {
      if (lines.has(name)) return true;
      // the one that was quiet for the longest gives its place, of this box's and of those from this address
      for (const [most, same] of [[LINES_OF_A_BOX, (l) => l.of === box], [LINES_OF_ONE, (l) => whose && l.whose === whose]]) {
        const all = [...lines].filter(([, l]) => same(l)); if (all.length >= most) drop(all.sort((a, b) => a[1].seen - b[1].seen)[0][0]);
      }
      if (lines.size >= LINES) return false;
      lines.set(name, { of: box, whose, seen: Date.now(), box: null, phone: null, asked: new Map(), ends: new Set() });
      return true;
    }
  };
}

/** [version]: as its download has it (tools/version.js). Only a box with the key is told. [data]: see DATA above; [lasting]: whether that folder outlives an update. */
function createRelay({ key, open: all = false, each = all ? 5 * GB : Infinity, whole = all ? 100 * GB : Infinity, web, version = '', hold = HOLD, gone = GONE, answer = ANSWER, bridge = null, shown = 0, least = LEAST, tick = TICK, rest = REST, push = post, data = '', lasting = data && lasts(data) }) {
  if (!all && String(key || '').length < 12) throw new Error('RELAY_KEY must be 12 characters or more');
  const boxes = new Map();                  // id → { asks: [], poll: response | null, seen, watch: { after, words, next, going, told } | null }
  const open = new Map();                   // request id → { box, done }
  const guesses = new Map();                // whose → { n, till }: wrong keys and codes of the last minutes, the oldest first
  // a TV that has no customer any more is nobody's until it comes again: what it waits with would let its phones in as the owner's own
  const customers = data ? createCustomers(data, { gone: (id) => { const b = boxes.get(id), res = b?.poll; boxes.delete(id); if (res) { b.poll = null; json(res, 200, { asks: [] }); } } }) : null;
  const panel = customers && createPanel(customers, { dir: data, key, web, version, lasting: !!lasting, up: (id) => { const b = boxes.get(id); return !!b && (!!b.poll || Date.now() - b.seen < gone); } });

  /** For everybody those that cannot be told from each other are one: nobody goes without an end. */
  const whom = (req) => who(req) || (all ? 'unseen' : '');
  const tired = (whose, most = GUESSES) => { const g = guesses.get(whose); return !!g && g.n >= most && g.till > Date.now(); };
  function wrong(whose) {
    if (!whose) return;
    for (const [k, g] of guesses) { if (g.till > Date.now()) break; guesses.delete(k); }
    const g = guesses.get(whose);
    if (g) g.n++; else guesses.set(whose, { n: 1, till: Date.now() + SPAN });
  }

  const send = (res, status, type, body, more) => {
    res.writeHead(status, { 'Content-Type': type, ...(status !== 204 && status !== 304 && { 'Content-Length': Buffer.byteLength(body) }), 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff', 'Referrer-Policy': 'no-referrer',
      'Content-Security-Policy': "default-src 'self'; img-src 'self' blob: data:; media-src 'self' blob:; frame-ancestors 'none'", ...more });
    res.end(body);
  };
  const json = (res, status, o) => send(res, status, 'application/json; charset=utf-8', JSON.stringify(o));
  const read = (req, most, take = () => true) => new Promise((ok, no) => {
    let parts = [], n = 0, over = false;
    // what is too large is refused at once and read to its end all the same: a line cut in the middle would hide the refusal
    const refuse = (status) => { over = true; parts = []; no(Object.assign(new Error('large'), { status })); };
    if (req.headers['content-length'] > most) refuse(413);
    req.on('data', (c) => { n += c.length; if (over) return; if (n > most) refuse(413); else if (!take(c.length)) refuse(503); else parts.push(c); });
    req.on('end', () => ok(Buffer.concat(parts))); req.on('error', no); req.on('close', () => no(new Error('cut')));
  });

  const boxOf = (id) => { if (!boxes.has(id)) boxes.set(id, { asks: [], poll: null, seen: 0, watch: null, held: new Map(), used: 0, from: '', by: '' }); return boxes.get(id); };
  /** Is there room for one more, that nobody vouches for? One that has been away for an hour gives its place. */
  function room(whose) {
    if (tired(whose && 'new ' + whose, NEW)) return false;
    if ([...boxes.values()].filter((b) => b.from === whose && (b.poll || Date.now() - b.seen < 3600000)).length >= OF_ONE) return false;
    if (boxes.size >= BOXES) { const old = [...boxes].filter(([, b]) => !b.poll && Date.now() - b.seen > 3600000).sort((x, y) => x[1].seen - y[1].seen)[0]; if (!old) return false; boxes.delete(old[0]); }
    wrong(whose && 'new ' + whose); return true;
  }
  /** What has passed today, of each box and in all. Beyond its share a box keeps its keys and its words, and has no picture until tomorrow. */
  let day = 0, used = 0;
  const homes = new Map();                  // whose → what has passed today for the boxes there: ten boxes in one place are not ten homes
  function may(id, n, small = 0) {
    const now = Math.floor(Date.now() / DAY), b = boxes.get(id);
    if (now !== day) { day = now; used = 0; homes.clear(); for (const x of boxes.values()) x.used = 0; }
    if (!b) return false;
    const home = homes.get(b.from) || 0, more = n > small ? 1 : MORE, c = customers?.ofBox(id);
    if (used + n > whole * more) return false;
    // a customer has one share for all TVs, wherever they are
    if (c) { if (!customers.may(c, n, more)) return false; used += n; return true; }
    if (b.used + n > each * more || home + n > each * SHARES * more) return false;
    b.used += n; homes.set(b.from, home + n); used += n; return true;
  }
  bridge?.limit(may);
  const loads = new Map(); let loaded = 0;
  /** One request's part of all that is in memory here. False: no more fits, or not from this address. */
  function carries(whose) {
    let mine = 0;
    return {
      take(n) { const his = loads.get(whose) || 0; if (loaded + n > CARRIED || (whose && his + n > ITS_PART)) return false; mine += n; loaded += n; loads.set(whose, his + n); return true; },
      free() { const left = (loads.get(whose) || 0) - mine; loaded -= mine; mine = 0; if (left > 0) loads.set(whose, left); else loads.delete(whose); }
    };
  }
  /** One request's part of what was sent for a box and it has not fetched yet. That takes no key: so it has an end, and nobody gets more than half of it. */
  function holds(b, from) {
    let mine = 0;
    const here = carries(from), of = () => b.held.get(from) || 0, add = (n) => { mine += n; if (of() + n > 0) b.held.set(from, of() + n); else b.held.delete(from); };
    return {
      take(n) { if (of() + n > HELD / 2 || [...b.held.values()].reduce((a, x) => a + x, n) > HELD || !here.take(n)) return false; add(n); return true; },
      free() { here.free(); if (mine) add(-mine); }
    };
  }

  // Silence counts only while this server was there to hear: after a sleep or a standstill of its own it begins anew
  let there = Date.now(), last = there;
  const silent = (b, now) => (b.poll ? 0 : now - Math.max(b.seen, there));
  async function tell(b, w, now) {
    w.next = now + rest; w.going = now;
    const words = w.words;
    await Promise.all(words.map(async (m) => {
      const status = await push(m).catch(() => 0);
      if (status >= 200 && status < 300) w.told ||= Date.now();
      // what was not reached is tried again, for as long as the box stays away
      if (status && status !== 429 && status < 500) w.words = w.words.filter((x) => x !== m);
    }));
    w.going = 0;
  }
  const watching = setInterval(() => {
    const now = Date.now();
    if (now - last > tick * 3) there = now;
    last = now;
    for (const b of boxes.values()) { const w = b.watch; if (w?.words.length && now >= w.next && silent(b, now) >= w.after) tell(b, w, now); }
  }, tick);
  watching.unref();

  /** Gives a waiting box what has come for it. */
  function hand(b) {
    if (!b.poll || !b.asks.length) return;
    const res = b.poll; b.poll = null; b.seen = Date.now();
    let n = 1, size = b.asks[0].body.length; while (n < b.asks.length && size + b.asks[n].body.length <= HANDED) size += b.asks[n++].body.length;
    const asks = b.asks.splice(0, n); json(res, 200, { asks: asks.map(({ free, ...a }) => a), ...b.till }); for (const a of asks) a.free();
  }

  async function fromBox(req, res, what) {
    const given = String(req.headers.authorization || '').replace(/^Bearer /, ''), secret = String(req.headers['x-box'] || '');
    const id = sha(secret).toString('hex').slice(0, 32), c = customers?.of(given), whose = whom(req) || c?.id || '', locked = all || !!c;
    // a TV that is not let in any more is silent here: that is no news for its phones
    const quiet = () => { const b = boxes.get(id); if (b) b.watch = null; };
    // a box that has been here is let in whoever else guesses from its address: half a town may share one. But by what it came with, and no other
    const by = sha(given).toString('hex');
    if (boxes.get(id)?.by !== by && tired(whose)) return json(res, 429, { error: 'wait' });
    if ((!locked && !crypto.timingSafeEqual(sha(given), sha(key))) || !/^[0-9a-f]{64}$/.test(secret)) { wrong(whose); if (customers?.ofBox(id)) quiet(); return json(res, 401, { error: 'key' }); }
    const no = c ? customers.enters(c, id) : (customers?.leaves(id), '');
    if (no) {
      quiet();
      return json(res, 403, { error: no, ...(no === 'over' && { until: c.until }) });
    }
    // a poll says it each time, as it may be another date by now
    const till = c?.until ? { until: c.until } : {};
    if (all && !c && what !== 'hello' && !boxes.has(id) && !room(whose)) return json(res, 503, { error: 'full' });
    // an answer is large: it is read only when somebody waits for it, and a box of before 0.4, that says for whom inside, is none for everybody
    const raw = what === 'answer' && req.headers['x-ask'], load = carries(whose); let kept = false;
    if (what === 'answer' && (raw ? open.get(raw)?.box !== id : locked)) { req.resume(); return json(res, 200, {}); }
    res.on('close', () => { if (!kept) load.free(); });
    const sent = await read(req, what === 'watch' ? WATCH_BODY : what === 'answer' ? BOX_BODY : WORDLESS, load.take), body = raw ? {} : JSON.parse(sent.toString('utf8') || '{}');
    // it was let in before its body came. By now it may be nobody's customer, and would be taken for one of the owner's own
    if (customers && (customers.ofBox(id) !== c || (c && customers.of(given) !== c))) return json(res, 409, { error: 'again' });
    if (what === 'hello') return json(res, 200, { box: id, raw: true, watch: true, ...(!bridge && { udp: false }), ...(locked && { open: true }), ...till, ...(version && { version }) });
    if (what === 'answer') {
      const w = open.get(raw || body.id);
      // it is in memory until the phone has it
      if (w?.box === id) { kept = true; w.gone(load.free); if (raw) w.done(Number(req.headers['x-status']), req.headers['content-type'], sent); else w.done(body.status, body.type, Buffer.from(body.body || '', 'base64')); }
      return json(res, 200, {});
    }
    if (what === 'watch') {
      const { after, sends } = body, words = Array.isArray(sends) && sends.length <= WORDS ? sends.map(word) : [null];
      if (words.includes(null) || (words.length && !(after >= least && after <= MOST))) return json(res, 400, { error: 'watch' });
      const b = boxOf(id), told = b.watch?.told || b.watch?.going;       // one on its way may still arrive
      b.seen = Date.now(); b.from = whose; b.by = by; b.watch = words.length ? { after, words, next: 0, going: 0, told: 0 } : null;
      return json(res, 200, { told: told ? Date.now() - told : null });
    }
    if (what !== 'poll') return json(res, 404, {});
    const b = boxOf(id);
    if (b.poll) json(b.poll, 200, { asks: [], ...till });         // an older wait of the same box, its line gone
    b.poll = res; b.till = till; b.seen = Date.now(); b.from = whose; b.by = by;
    const timer = setTimeout(() => { if (b.poll === res) { b.poll = null; b.seen = Date.now(); json(res, 200, { asks: [], ...till }); } }, hold);
    // its line is gone, not the box: that was here until now, and most often is back in a moment
    res.on('close', () => { clearTimeout(timer); if (b.poll === res) { b.poll = null; b.seen = Date.now(); } });
    hand(b);
  }

  // The page's files are read once: with other files comes another server.js, too, and this one is started anew.
  const files = new Map(), short = (...of) => crypto.createHash('sha256').update(Buffer.concat(of)).digest('hex').slice(0, 12);
  let stamp = '';
  /** One name for all scripts and styles as they are now. The page asks for each by it ("app.js?k=…"), and a phone that has them need not ask again. */
  const ofAll = () => stamp ||= short(...fs.readdirSync(web).filter((f) => /\.(js|css)$/.test(f)).sort().map((f) => fs.readFileSync(path.join(web, f))));
  function kept(file, ext) {
    if (!files.has(file)) {
      let body = fs.readFileSync(path.join(web, file));
      if (ext === 'html') body = Buffer.from(body.toString().replace(/((?:src|href)="[a-z0-9_-]+\.(?:js|css))"/g, (_, a) => `${a}?k=${ofAll()}"`));
      files.set(file, { body, mark: `W/"${short(body)}"`, small: /^(html|js|css|json)$/.test(ext) ? zlib.gzipSync(body) : null });
    }
    return files.get(file);
  }

  async function fromPhone(req, res, id, name, url) {
    const c = customers?.ofBox(id), locked = all || !!c;
    if (!name.startsWith('api/')) {
      // whoever serves the page could serve another one: from here everybody's phone would have to trust it
      if (locked) return send(res, 404, 'text/plain', 'not found');
      const file = name === '' ? 'index.html' : name === 'l' ? 'link.html' : name;
      if (!/^[a-z0-9_-]+(\.[a-z0-9]+)+$/.test(file) || !fs.existsSync(path.join(web, file))) return send(res, 404, 'text/plain', 'not found');
      const ext = file.split('.').pop();
      const { mark, body, small } = kept(file, ext), packs = small && /\bgzip\b/.test(req.headers['accept-encoding'] || '');
      const more = { ETag: mark, 'Cache-Control': ext !== 'html' && url.searchParams.get('k') === ofAll() ? 'max-age=31536000, immutable' : ext === 'ttf' ? 'max-age=604800' : 'no-cache', ...(small && { Vary: 'Accept-Encoding' }) };
      if ((req.headers['if-none-match'] || '').includes(mark)) return send(res, 304, TYPES[ext] || 'text/plain; charset=utf-8', '', more);
      return send(res, 200, TYPES[ext] || 'text/plain; charset=utf-8', packs ? small : body, packs ? { ...more, 'Content-Encoding': 'gzip' } : more);
    }
    // the phones' app is a page of another site; who may ask is known by the key each request carries, and by nothing a browser adds
    res.setHeader('Access-Control-Allow-Origin', '*');
    if (req.method === 'OPTIONS') return send(res, 204, 'text/plain', '', { 'Access-Control-Allow-Headers': 'Authorization, Content-Type', 'Access-Control-Allow-Methods': 'GET, POST', 'Access-Control-Max-Age': '86400' });
    if (req.method !== 'GET' && req.method !== 'POST') return json(res, 405, {});
    const tx = inTongue(url);
    if (locked && name !== 'api/line' && name !== 'api/sealed') return json(res, 404, { error: tx('این رله فقط چیزی را رد می‌کند که قفل باشد. باکس و برنامه‌ی گوشی را به‌روز کن.', 'This relay only passes on what is locked. Update the box and the phone app.') });
    const why = c && customers.no(c); if (why) return json(res, 402, { why, error: tx('اشتراک رله‌ی این تلویزیون تمام شده است.', 'This TV’s relay subscription has ended.') });
    const off = () => JSON.stringify({ error: tx('تلویزیون الان به اینترنت وصل نیست', 'The TV isn’t connected to the internet right now'), ...(boxes.get(id)?.seen && { since: Date.now() - boxes.get(id).seen }) });
    // these two are open to whoever has a code; no paired phone is ever stopped here
    const whose = /^api\/(pair|go)$/.test(name) && whom(req), guess = whose && id + whose;
    if (guess && tired(guess)) return json(res, 429, { error: tx('این کد چند بار اشتباه بود. ده دقیقه صبر کن.', 'The code was wrong a few times. Wait ten minutes.') });
    const b = boxes.get(id);
    if (!b || (!b.poll && Date.now() - b.seen > gone)) return send(res, 503, 'application/json', off());
    const busy = () => { if (b.asks.length >= WAITING) throw Object.assign(new Error('busy'), { status: 503 }); };
    busy();
    const load = holds(b, whom(req)); res.on('close', load.free);
    const body = await read(req, name === 'api/line' ? WORDLESS : PHONE_BODY, load.take), most = () => json(res, 429, { error: tx('سهم امروز این تلویزیون از رله تمام شد. دکمه‌ها کار می‌کنند، تصویر فردا برمی‌گردد.', 'This TV has used up its share of the relay for today. The buttons work, and the picture is back tomorrow.'), share: true });
    // what stands beside the body goes to the box as well
    if (!may(id, body.length + url.search.length + String(req.headers.authorization || '').length, SMALL)) return most();
    busy();                                               // many may have begun at once
    const query = Object.fromEntries(url.searchParams);
    if (name === 'api/line') {
      // open to whoever knows the box's address here, and each makes the box write to where it is told
      const from = whom(req), calls = from && 'line ' + id + from;
      if (tired(calls)) return json(res, 429, {});
      wrong(calls);
      const { line, at } = JSON.parse(body.toString('utf8') || '{}'), told = !bridge && Array.isArray(at) && at.length > 0 && at.length <= 4 && at.every((a) => SEEN.test(a));
      if ((!bridge && !told) || !LINE.test(line)) return json(res, 404, {});
      if (bridge && !bridge.expect(line, id, from)) return json(res, 503, {});
      if (bridge) query.udp = String(shown || bridge.socket.address().port);
    }
    const ask = crypto.randomBytes(12).toString('hex');
    const late = setTimeout(() => w.done(504, 'application/json', JSON.stringify({ error: tx('تلویزیون جواب نداد', 'The TV didn’t answer') })), answer);
    // nobody has come for it: the box went off after its last wait
    const left = setTimeout(() => { if (b.asks.some((a) => a.id === ask)) w.done(503, 'application/json', off()); }, gone);
    const forget = () => { clearTimeout(late); clearTimeout(left); b.asks = b.asks.filter((a) => a.id !== ask); open.delete(ask); };
    let over = false;
    const w = { box: id, gone: (then) => (over ? then() : res.on('close', then)), done: (status, type, out) => {
      forget();
      if (guess && (status === 403 || status === 404)) wrong(guess);
      if (!may(id, out.length, SMALL)) { if (!res.writableEnded) most(); return; }
      if (!res.writableEnded) send(res, status >= 200 && status < 600 ? Math.floor(status) : 502, harmless(type), out);
    } };
    open.set(ask, w);
    res.on('close', () => { over = true; forget(); });
    b.asks.push({ id: ask, method: req.method, path: '/' + name, query, token: String(req.headers.authorization || '').replace(/^Bearer /, ''), body: body.toString('base64'), free: load.free });
    hand(b);
  }

  const server = http.createServer({ noDelay: true, keepAlive: true, keepAliveInitialDelay: 30000 }, (req, res) => {
    let url;
    try { url = new URL('http://relay' + req.url); } catch (e) { return send(res, 400, 'text/plain', 'bad address'); }
    if (panel && url.pathname === '/panel') return send(res, 308, 'text/plain', '', { Location: '/panel/' });
    const box = /^\/box\/(\w+)$/.exec(url.pathname), phone = /^\/b\/([0-9a-f]{32})\/(.*)$/.exec(url.pathname);
    const work = box && req.method === 'POST' ? fromBox(req, res, box[1])
      : phone ? fromPhone(req, res, phone[1], phone[2], url)
      : panel && url.pathname.startsWith('/panel/') ? panel(req, res, url.pathname.slice(7), { send, body: (most) => read(req, most), whose: who(req), tired, wrong })
      : Promise.resolve(send(res, url.pathname === '/' ? 200 : 404, 'text/plain; charset=utf-8', url.pathname === '/' ? 'Kashi relay' : 'not found'));
    work.catch((e) => { if (!res.headersSent) json(res, e.status || 400, { error: e.status === 503 ? inTongue(url)('تلویزیون سرش شلوغ است، کمی صبر کن', 'The TV is busy, wait a moment') : e.status ? inTongue(url)('این فایل برای فرستادن از راه دور بزرگ است', 'This file is too large to send from afar') : inTongue(url)('درخواست خوانا نبود', 'The request could not be read') }); });
  });
  server.on('close', () => { clearInterval(watching); customers?.end(); });
  server.customers = customers;
  // longer than Caddy keeps an idle line (two minutes), or now and then a key press goes into one just closed
  server.keepAliveTimeout = 150000;
  // and one that takes nothing of what it asked for, or says nothing for longer than any wait here lasts, is let go
  server.setTimeout(180000);
  return server;
}
module.exports = { createRelay, createBridge, who, word };

if (require.main === module) {
  // beside this file in the relay's own download, in web/remote in the repository
  const web = [path.join(__dirname, 'web'), path.join(__dirname, '..', 'web', 'remote')].find((d) => fs.existsSync(d));
  const port = Number(process.env.PORT) || 8080, named = path.join(__dirname, 'version'), version = fs.existsSync(named) ? fs.readFileSync(named, 'utf8').trim() : '';
  const fail = (e) => { console.error(e.message); process.exit(1); };
  // the first process of a container is not ended by a signal it does not know
  let server; for (const s of ['SIGTERM', 'SIGINT']) process.on(s, () => { try { server?.customers?.save(); } catch (e) { console.error(e.message); } process.exit(0); });
  const udp = Number(process.env.UDP_PORT) || 0, bridge = udp ? createBridge() : null, open = process.env.RELAY_OPEN === '1';
  const gb = (name) => (Number(process.env[name]) > 0 ? Number(process.env[name]) * GB : undefined);
  // the owner's own TVs do not wait for a folder that only customers need. But where there are some, they are not to be shut out unsaid
  let data = process.env.DATA || '';
  try { if (data) { fs.mkdirSync(data, { recursive: true }); fs.accessSync(data, fs.constants.W_OK); } }
  catch (e) { if (fs.existsSync(path.join(data, 'customers.json'))) fail(e); console.error(`${data} cannot be written, so there are no customers and no panel: ${e.message}`); data = ''; }
  try {
    server = createRelay({ key: process.env.RELAY_KEY, data, open, each: gb('EACH_GB'), whole: gb('ALL_GB'), web, version, bridge, shown: Number(process.env.UDP_SHOWN) || udp }).on('error', fail).listen(port, process.env.HOST, () => console.log(`Kashi relay ${version} on port ${port}${open ? ', for everybody' : ''}`));
    bridge?.socket.once('error', fail).bind(udp, () => { bridge.socket.off('error', fail); console.log(`and its lines on UDP ${udp}`); });
  } catch (e) { fail(e); }
}
