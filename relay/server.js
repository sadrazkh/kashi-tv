'use strict';
// Kashi's relay: the way to the TV box from another city. One file, no packages, Node 18 or newer.
//
//   RELAY_KEY   the word a box must know to use this relay (12 characters or more)
//   PORT        8080 when not set
//
// The box stands behind a home modem nobody can reach into, so it asks here for the phones' requests
// (POST /box/poll, held until there is one) and sends each answer back (POST /box/answer). A phone
// opens /b/<box>/ : the same page the box serves at home, from here, with its api/ carried to the box.
// The box itself checks every phone's token. Nothing is stored and no request is logged.
const http = require('http'), fs = require('fs'), path = require('path'), crypto = require('crypto');

const TYPES = { html: 'text/html; charset=utf-8', js: 'text/javascript; charset=utf-8', css: 'text/css; charset=utf-8', ttf: 'font/ttf', png: 'image/png', webp: 'image/webp' };
const HOLD = 25000, ANSWER = 60000, WAITING = 30, PHONE_BODY = 3 << 20, BOX_BODY = 12 << 20;
const sha = (s) => crypto.createHash('sha256').update(s).digest();

function createRelay({ key, web, hold = HOLD, answer = ANSWER }) {
  if (String(key || '').length < 12) throw new Error('RELAY_KEY must be 12 characters or more');
  const boxes = new Map();                  // id → { asks: [], poll: response | null, seen }
  const open = new Map();                   // request id → { box, done }

  const send = (res, status, type, body, more) => {
    res.writeHead(status, { 'Content-Type': type, 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff', 'Referrer-Policy': 'no-referrer',
      'Content-Security-Policy': "default-src 'self'; img-src 'self' blob: data:; frame-ancestors 'none'", ...more });
    res.end(body);
  };
  const json = (res, status, o) => send(res, status, 'application/json; charset=utf-8', JSON.stringify(o));
  const read = (req, most) => new Promise((ok, no) => {
    const parts = []; let n = 0;
    req.on('data', (c) => { n += c.length; if (n > most) { no(new Error('large')); req.destroy(); } else parts.push(c); });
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
    if (!crypto.timingSafeEqual(sha(given), sha(key)) || !/^[0-9a-f]{64}$/.test(secret)) return json(res, 401, { error: 'key' });
    const id = sha(secret).toString('hex').slice(0, 32);
    const body = JSON.parse((await read(req, BOX_BODY)).toString('utf8') || '{}');
    if (what === 'hello') return json(res, 200, { box: id });
    if (what === 'answer') {
      const w = open.get(body.id);
      if (w && w.box === id) w.done(body.status, body.type, Buffer.from(body.body || '', 'base64'));
      return json(res, 200, {});
    }
    if (what !== 'poll') return json(res, 404, {});
    let b = boxes.get(id);
    if (!b) boxes.set(id, b = { asks: [], poll: null, seen: 0 });
    if (b.poll) json(b.poll, 200, { asks: [] });          // an older wait of the same box, its line gone
    b.poll = res; b.seen = Date.now();
    const timer = setTimeout(() => { if (b.poll === res) { b.poll = null; b.seen = Date.now(); json(res, 200, { asks: [] }); } }, hold);
    res.on('close', () => { clearTimeout(timer); if (b.poll === res) b.poll = null; });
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
    const b = boxes.get(id);
    if (!b || (!b.poll && Date.now() - b.seen > 15000)) return json(res, 503, { error: 'تلویزیون الان به اینترنت وصل نیست' });
    if (b.asks.length >= WAITING) return json(res, 503, { error: 'تلویزیون سرش شلوغ است، کمی صبر کن' });
    const body = await read(req, PHONE_BODY);
    const ask = crypto.randomBytes(12).toString('hex');
    const timer = setTimeout(() => w.done(504, 'application/json; charset=utf-8', JSON.stringify({ error: 'تلویزیون جواب نداد' })), answer);
    const w = { box: id, done: (status, type, out) => {
      clearTimeout(timer); open.delete(ask); b.asks = b.asks.filter((a) => a.id !== ask);
      // a box answers with JSON and pictures, never with a page of its own on this address
      if (!res.writableEnded) send(res, status, /^(application\/json|image\/(png|jpeg))(;|$)/.test(type) ? type : 'text/plain', out);
    } };
    open.set(ask, w);
    res.on('close', () => { if (open.delete(ask)) { clearTimeout(timer); b.asks = b.asks.filter((a) => a.id !== ask); } });
    b.asks.push({ id: ask, method: req.method, path: '/' + name, query: Object.fromEntries(url.searchParams), token: String(req.headers.authorization || '').replace(/^Bearer /, ''), body: body.toString('base64') });
    hand(b);
  }

  const server = http.createServer((req, res) => {
    let url;
    try { url = new URL('http://relay' + req.url); } catch (e) { return send(res, 400, 'text/plain', 'bad address'); }
    const box = /^\/box\/(\w+)$/.exec(url.pathname), phone = /^\/b\/([0-9a-f]{32})\/(.*)$/.exec(url.pathname);
    const work = box && req.method === 'POST' ? fromBox(req, res, box[1])
      : phone ? fromPhone(req, res, phone[1], phone[2], url)
      : Promise.resolve(send(res, url.pathname === '/' ? 200 : 404, 'text/plain; charset=utf-8', url.pathname === '/' ? 'Kashi relay' : 'not found'));
    work.catch(() => { if (!res.headersSent) json(res, 400, { error: 'درخواست خوانا نبود' }); });
  });
  server.keepAliveTimeout = 65000;
  return server;
}
module.exports = { createRelay };

if (require.main === module) {
  // beside this file in the relay's own download, in web/remote in the repository
  const web = [path.join(__dirname, 'web'), path.join(__dirname, '..', 'web', 'remote')].find((d) => fs.existsSync(d));
  const port = Number(process.env.PORT) || 8080;
  try { createRelay({ key: process.env.RELAY_KEY, web }).listen(port, () => console.log(`Kashi relay on port ${port}`)); }
  catch (e) { console.error(e.message); process.exit(1); }
}
