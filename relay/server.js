'use strict';
// Kashi's relay: the way to the TV box from another city. One file, no packages, Node 18 or newer.
//
//   RELAY_KEY   the word a box must know to use this relay (12 characters or more)
//   PORT        8080 when not set
//   HOST        the address to listen on; every one when not set
//
// The box stands behind a home modem nobody can reach into, so it asks here for the phones' requests
// (POST /box/poll, held until there is one) and sends each answer back (POST /box/answer). A phone
// opens /b/<box>/ : the same page the box serves at home, from here, with its api/ carried to the box.
// The box itself checks every phone's token. Nothing is stored and no request is logged.
const http = require('http'), fs = require('fs'), path = require('path'), crypto = require('crypto');

const TYPES = { html: 'text/html; charset=utf-8', js: 'text/javascript; charset=utf-8', css: 'text/css; charset=utf-8', ttf: 'font/ttf', png: 'image/png', webp: 'image/webp' };
const HOLD = 25000, GONE = 15000, ANSWER = 60000, WAITING = 30, PHONE_BODY = 3 << 20, BOX_BODY = 12 << 20;
const GUESSES = 100, SPAN = 10 * 60000;     // a box left with an old key asks some twenty times in this while, and must not shut its own home out
const OFF = JSON.stringify({ error: 'تلویزیون الان به اینترنت وصل نیست' });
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

function createRelay({ key, web, hold = HOLD, gone = GONE, answer = ANSWER }) {
  if (String(key || '').length < 12) throw new Error('RELAY_KEY must be 12 characters or more');
  const boxes = new Map();                  // id → { asks: [], poll: response | null, seen }
  const open = new Map();                   // request id → { box, done }
  const guesses = new Map();                // whose → { n, till }: wrong keys and codes of the last minutes, the oldest first

  const tired = (whose) => { const g = guesses.get(whose); return !!g && g.n >= GUESSES && g.till > Date.now(); };
  function wrong(whose) {
    if (!whose) return;
    for (const [k, g] of guesses) { if (g.till > Date.now()) break; guesses.delete(k); }
    const g = guesses.get(whose);
    if (g) g.n++; else guesses.set(whose, { n: 1, till: Date.now() + SPAN });
  }

  const send = (res, status, type, body, more) => {
    res.writeHead(status, { 'Content-Type': type, ...(status !== 204 && { 'Content-Length': Buffer.byteLength(body) }), 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff', 'Referrer-Policy': 'no-referrer',
      'Content-Security-Policy': "default-src 'self'; img-src 'self' blob: data:; frame-ancestors 'none'", ...more });
    res.end(body);
  };
  const json = (res, status, o) => send(res, status, 'application/json; charset=utf-8', JSON.stringify(o));
  const read = (req, most) => new Promise((ok, no) => {
    let parts = [], n = 0;
    // what is too large is refused at once and read to its end all the same: a line cut in the middle would hide the refusal
    const large = () => { parts = []; no(Object.assign(new Error('large'), { status: 413 })); };
    if (req.headers['content-length'] > most) large();
    req.on('data', (c) => { n += c.length; if (n > most) large(); else parts.push(c); });
    req.on('end', () => ok(Buffer.concat(parts))); req.on('error', no); req.on('close', () => no(new Error('cut')));
  });

  /** Gives a waiting box what has come for it. */
  function hand(b) {
    if (!b.poll || !b.asks.length) return;
    const res = b.poll; b.poll = null; b.seen = Date.now();
    json(res, 200, { asks: b.asks.splice(0) });
  }

  async function fromBox(req, res, what) {
    const given = String(req.headers.authorization || '').replace(/^Bearer /, ''), secret = String(req.headers['x-box'] || '');
    const id = sha(secret).toString('hex').slice(0, 32), whose = who(req);
    // a box that has been here is let in whoever else guesses from its address: half a town may share one
    if (!boxes.has(id) && tired(whose)) return json(res, 429, { error: 'wait' });
    if (!crypto.timingSafeEqual(sha(given), sha(key)) || !/^[0-9a-f]{64}$/.test(secret)) { wrong(whose); return json(res, 401, { error: 'key' }); }
    const raw = req.headers['x-ask'], sent = await read(req, BOX_BODY), body = raw ? {} : JSON.parse(sent.toString('utf8') || '{}');
    if (what === 'hello') return json(res, 200, { box: id, raw: true });
    if (what === 'answer') {
      const w = open.get(raw || body.id);
      if (w?.box === id) { if (raw) w.done(Number(req.headers['x-status']), req.headers['content-type'], sent); else w.done(body.status, body.type, Buffer.from(body.body || '', 'base64')); }
      return json(res, 200, {});
    }
    if (what !== 'poll') return json(res, 404, {});
    let b = boxes.get(id);
    if (!b) boxes.set(id, b = { asks: [], poll: null, seen: 0 });
    if (b.poll) json(b.poll, 200, { asks: [] });          // an older wait of the same box, its line gone
    b.poll = res; b.seen = Date.now();
    const timer = setTimeout(() => { if (b.poll === res) { b.poll = null; b.seen = Date.now(); json(res, 200, { asks: [] }); } }, hold);
    // its line is gone, not the box: that was here until now, and most often is back in a moment
    res.on('close', () => { clearTimeout(timer); if (b.poll === res) { b.poll = null; b.seen = Date.now(); } });
    hand(b);
  }

  async function fromPhone(req, res, id, name, url) {
    if (!name.startsWith('api/')) {
      const file = name === '' ? 'index.html' : name === 'l' ? 'link.html' : name;
      if (!/^[a-z0-9_-]+(\.[a-z0-9]+)+$/.test(file) || !fs.existsSync(path.join(web, file))) return send(res, 404, 'text/plain', 'not found');
      const ext = file.split('.').pop();
      return send(res, 200, TYPES[ext] || 'text/plain; charset=utf-8', fs.readFileSync(path.join(web, file)), ext === 'ttf' ? { 'Cache-Control': 'max-age=604800' } : {});
    }
    // the phones' app is a page of another site; who may ask is known by the key each request carries, and by nothing a browser adds
    res.setHeader('Access-Control-Allow-Origin', '*');
    if (req.method === 'OPTIONS') return send(res, 204, 'text/plain', '', { 'Access-Control-Allow-Headers': 'Authorization, Content-Type', 'Access-Control-Allow-Methods': 'GET, POST', 'Access-Control-Max-Age': '86400' });
    if (req.method !== 'GET' && req.method !== 'POST') return json(res, 405, {});
    // these two are open to whoever has a code; no paired phone is ever stopped here
    const whose = /^api\/(pair|go)$/.test(name) && who(req), guess = whose && id + whose;
    if (guess && tired(guess)) return json(res, 429, { error: 'این کد چند بار اشتباه بود. ده دقیقه صبر کن.' });
    const b = boxes.get(id);
    if (!b || (!b.poll && Date.now() - b.seen > gone)) return send(res, 503, 'application/json', OFF);
    if (b.asks.length >= WAITING) return json(res, 503, { error: 'تلویزیون سرش شلوغ است، کمی صبر کن' });
    const body = await read(req, PHONE_BODY);
    const ask = crypto.randomBytes(12).toString('hex');
    const late = setTimeout(() => w.done(504, 'application/json', JSON.stringify({ error: 'تلویزیون جواب نداد' })), answer);
    // nobody has come for it: the box went off after its last wait
    const left = setTimeout(() => { if (b.asks.some((a) => a.id === ask)) w.done(503, 'application/json', OFF); }, gone);
    const forget = () => { clearTimeout(late); clearTimeout(left); b.asks = b.asks.filter((a) => a.id !== ask); open.delete(ask); };
    const w = { box: id, done: (status, type, out) => {
      forget();
      if (guess && (status === 403 || status === 404)) wrong(guess);
      if (!res.writableEnded) send(res, status >= 200 && status < 600 ? Math.floor(status) : 502, harmless(type), out);
    } };
    open.set(ask, w);
    res.on('close', forget);
    b.asks.push({ id: ask, method: req.method, path: '/' + name, query: Object.fromEntries(url.searchParams), token: String(req.headers.authorization || '').replace(/^Bearer /, ''), body: body.toString('base64') });
    hand(b);
  }

  const server = http.createServer({ noDelay: true, keepAlive: true, keepAliveInitialDelay: 30000 }, (req, res) => {
    let url;
    try { url = new URL('http://relay' + req.url); } catch (e) { return send(res, 400, 'text/plain', 'bad address'); }
    const box = /^\/box\/(\w+)$/.exec(url.pathname), phone = /^\/b\/([0-9a-f]{32})\/(.*)$/.exec(url.pathname);
    const work = box && req.method === 'POST' ? fromBox(req, res, box[1])
      : phone ? fromPhone(req, res, phone[1], phone[2], url)
      : Promise.resolve(send(res, url.pathname === '/' ? 200 : 404, 'text/plain; charset=utf-8', url.pathname === '/' ? 'Kashi relay' : 'not found'));
    work.catch((e) => { if (!res.headersSent) json(res, e.status || 400, { error: e.status ? 'این فایل برای فرستادن از راه دور بزرگ است' : 'درخواست خوانا نبود' }); });
  });
  // longer than Caddy keeps an idle line (two minutes), or now and then a key press goes into one just closed
  server.keepAliveTimeout = 150000;
  return server;
}
module.exports = { createRelay, who };

if (require.main === module) {
  // beside this file in the relay's own download, in web/remote in the repository
  const web = [path.join(__dirname, 'web'), path.join(__dirname, '..', 'web', 'remote')].find((d) => fs.existsSync(d));
  const port = Number(process.env.PORT) || 8080;
  const fail = (e) => { console.error(e.message); process.exit(1); };
  // the first process of a container is not ended by a signal it does not know
  for (const s of ['SIGTERM', 'SIGINT']) process.on(s, () => process.exit(0));
  try { createRelay({ key: process.env.RELAY_KEY, web }).on('error', fail).listen(port, process.env.HOST, () => console.log(`Kashi relay on port ${port}`)); }
  catch (e) { fail(e); }
}
