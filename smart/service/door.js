'use strict';
// The door of a Samsung or an LG TV: phones at home open Kashi's page here. A page on such a TV cannot be a server itself, so this small
// one beside it speaks the relay's protocol (relay/server.js) with it: the page asks for the phones' requests (POST /box/poll) and sends
// each answer back. What a phone may do is decided there, by the page. Here is only what cannot wait for it, while another app is in front.
// No packages, and nothing newer than ES5: an LG of 2018 runs this with Node 0.12.
var http = require('http'), fs = require('fs'), os = require('os'), path = require('path'), crypto = require('crypto'), parse = require('url').parse;

var TYPES = { html: 'text/html; charset=utf-8', js: 'text/javascript; charset=utf-8', css: 'text/css; charset=utf-8', ttf: 'font/ttf', png: 'image/png', webp: 'image/webp' };
var HOLD = 25000, GONE = 5000, ANSWER = 60000, WAKES = 12000, WAITING = 30, PHONE_BODY = 1 << 20, BOX_BODY = 12 << 20;
var GUESSES = 100, SPAN = 10 * 60000, PHONES = 500;
var LOCAL = /^(127\.|10\.|192\.168\.|169\.254\.|172\.(1[6-9]|2\d|3[01])\.)/;

function sha(s) { return crypto.createHash('sha256').update(String(s), 'utf8').digest('hex'); }
function plain(a) { return String(a || '').replace(/^::ffff:/i, ''); }
function bearer(req) { return String(req.headers.authorization || '').replace(/^Bearer /, ''); }
/** The page answers with JSON and plain bytes, never with a page of its own on this address. */
function harmless(type) { var m = /^(application\/(json|octet-stream)|image\/(png|jpeg|webp))(?=;|$)/.exec(type || ''); return m ? m[0] : 'text/plain'; }
/** What would only disturb what is on now: with another app in front these bring nothing back, or «volume up» would end somebody's film. */
function idle(name, body) {
  if (name === 'api/key') { try { return String(JSON.parse(body.toString('utf8')).key).toLowerCase() !== 'home'; } catch (e) { return true; } }
  return /^api\/(text|now|player|live\/do)$/.test(name);
}

/**
 * [web]: the folder of the phones' page. [wake]: brings Kashi to the front of the TV. → the server, on its way to listen on [port].
 * [hold], [gone], [wakes]: how long each takes, for the tests.
 */
function open(o) {
  var web = o.web, log = o.log || function () {}, wake = o.wake || function () {}, hold = o.hold || HOLD, gone = o.gone || GONE, wakes = o.wakes || WAKES;
  // the one page this door is for: the first that comes, until the TV ends this service. Another page on the TV cannot take its place
  var box = null;                                          // { id, asks: [], poll, seen, left, known: {}, state: {}, front }
  var waiting = {}, guesses = {}, woken = 0;

  function send(res, status, type, body, more) {
    var h = { 'Content-Type': type, 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff', 'Referrer-Policy': 'no-referrer',
      'Content-Security-Policy': "default-src 'self'; img-src 'self' blob: data:; frame-ancestors 'none'" }, k;
    if (status !== 204) h['Content-Length'] = Buffer.byteLength(body);
    for (k in more) h[k] = more[k];
    res.writeHead(status, h); res.end(body);
  }
  function json(res, status, what, more) { send(res, status, 'application/json; charset=utf-8', JSON.stringify(what), more); }
  /** [then](body), once and only when all of it came. What is too large is refused at once and read to its end all the same: a line cut in the middle would hide the refusal. */
  function read(req, res, most, then, large) {
    var parts = [], n = 0, over = false;
    function refuse() { if (over) return; over = true; parts = []; large(); }
    if (Number(req.headers['content-length']) > most) refuse();
    req.on('data', function (c) { n += c.length; if (n > most) refuse(); else if (!over) parts.push(c); });
    req.on('end', function () { if (over) return; over = true; try { then(Buffer.concat(parts)); } catch (e) { log(e.message); if (!res.headersSent) json(res, 400, { error: 'request' }); } });
    req.on('error', function () { over = true; });
  }

  /* ---------- wrong codes ---------- */
  function tired(whose) { var g = guesses[whose]; return !!g && g.n >= GUESSES && g.till > Date.now(); }
  function wrong(whose) {
    var now = Date.now(), k;
    for (k in guesses) if (guesses[k].till <= now) delete guesses[k];
    if (guesses[whose]) guesses[whose].n++; else guesses[whose] = { n: 1, till: now + SPAN };
  }

  /* ---------- the page on this TV ---------- */
  function homes() {
    var all = os.networkInterfaces(), out = [], port = server.address() ? server.address().port : o.port, k;
    for (k in all) all[k].forEach(function (a) { if ((a.family === 'IPv4' || a.family === 4) && !a.internal && LOCAL.test(a.address) && !/^169/.test(a.address)) out.push(a.address + ':' + port); });
    // a home's own network before those some box makes for itself
    return out.sort(function (a, b) { return (/^192\.168\./.test(b) ? 1 : 0) - (/^192\.168\./.test(a) ? 1 : 0); });
  }
  function asleep() { return !box.poll && (box.left || Date.now() - box.seen > gone); }
  function hand() {
    if (!box.poll || !box.asks.length) return;
    var res = box.poll; box.poll = null; box.seen = Date.now();
    json(res, 200, { asks: box.asks.splice(0).map(function (a) { a.taken = true; return a.ask; }) }, { 'Access-Control-Allow-Origin': '*' });
  }
  function fromBox(req, res, what) {
    // only from this TV itself, and not from a site that is open in its browser
    if (!/^(127\.|::1$)/.test(plain(req.socket.remoteAddress)) || /^https?:/i.test(req.headers.origin || '')) return json(res, 403, { error: 'here' });
    var open = { 'Access-Control-Allow-Origin': '*' };
    if (req.method === 'OPTIONS') return send(res, 204, 'text/plain', '', { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': 'Authorization, Content-Type, X-Box, X-Ask, X-Status', 'Access-Control-Allow-Methods': 'POST', 'Access-Control-Allow-Private-Network': 'true', 'Access-Control-Max-Age': '86400' });
    if (req.method !== 'POST') return json(res, 405, {}, open);
    var secret = String(req.headers['x-box'] || ''), id = sha(secret).slice(0, 32);
    if (!/^[0-9a-f]{64}$/.test(secret) || (box && box.id !== id)) return json(res, 401, { error: 'key' }, open);
    read(req, res, BOX_BODY, function (sent) {
      if (!box) box = { id: id, asks: [], poll: null, seen: 0, left: false, known: {}, state: {}, front: '' };
      var ask = req.headers['x-ask'], b, w, timer;
      if (what === 'answer') {
        w = waiting[ask]; if (w) w.done(Number(req.headers['x-status']), req.headers['content-type'], sent);
        return json(res, 200, {}, open);
      }
      b = JSON.parse(sent.toString('utf8') || '{}') || {};
      if (what === 'hello') { box.seen = Date.now(); box.left = false; box.front = ''; return json(res, 200, { box: id, raw: true, home: homes() }, open); }
      if (what === 'wake') { rouse(); return json(res, 200, {}, open); }
      if (what === 'known') {
        if (Array.isArray(b.tokens)) { box.known = {}; b.tokens.slice(0, PHONES).forEach(function (t) { if (/^[0-9a-f]{64}$/.test(t)) box.known[t] = true; }); }
        if (b.state) ['fa', 'en'].forEach(function (l) { if (b.state[l]) box.state[l] = b.state[l]; });
        if (typeof b.front === 'string') box.front = b.front.slice(0, 200);
        return json(res, 200, {}, open);
      }
      if (what !== 'poll') return json(res, 404, {}, open);
      if (box.poll) json(box.poll, 200, { asks: [] }, open);      // an older wait of the same page, its line gone
      if (box.left) { box.left = false; box.front = ''; }
      box.poll = res; box.seen = Date.now();
      timer = setTimeout(function () { if (box.poll === res) { box.poll = null; box.seen = Date.now(); json(res, 200, { asks: [] }, open); } }, hold);
      // the page lets go of its line when another app comes in front of it
      res.on('close', function () { clearTimeout(timer); if (box.poll === res) { box.poll = null; box.left = true; } });
      hand();
    }, function () { json(res, 413, { error: 'large' }, open); });
  }
  /** Kashi to the front; pressed twice it is still one start. */
  function rouse() { var now = Date.now(); if (now - woken < 3000) return; woken = now; try { wake(); } catch (e) { log('wake: ' + e.message); } }

  /* ---------- the phones ---------- */
  function fromPhone(req, res, id, name, query) {
    var file, ext, q = {}, k;
    if (name.slice(0, 4) !== 'api/') {
      if (req.method !== 'GET' && req.method !== 'HEAD') return json(res, 405, {});
      file = name === '' ? 'index.html' : name === 'l' ? 'link.html' : name;
      if (!/^[a-z0-9_-]+(\.[a-z0-9]+)+$/.test(file)) return send(res, 404, 'text/plain', 'not found');
      ext = file.split('.').pop();
      return fs.readFile(path.join(web, file), function (e, all) {
        if (e) send(res, 404, 'text/plain', 'not found'); else send(res, 200, TYPES[ext] || 'text/plain; charset=utf-8', all, ext === 'ttf' ? { 'Cache-Control': 'max-age=604800' } : {});
      });
    }
    // a site that is open on a phone or a computer of this home has nothing to ask of the TV
    var origin = req.headers.origin;
    if (origin && String(origin).replace(/^https?:\/\//i, '') !== req.headers.host) return json(res, 403, { error: 'origin' });
    if (req.method !== 'GET' && req.method !== 'POST') return json(res, 405, {});
    for (k in query) q[k] = Array.isArray(query[k]) ? query[k][query[k].length - 1] : query[k];
    var english = q.lang === 'en', from = plain(req.socket.remoteAddress), guess = /^api\/(pair|go)$/.test(name);
    function tx(fa, en) { return english ? en : fa; }
    function off() { return { error: tx('تلویزیون جواب نمی‌دهد. کاشی را روی تلویزیون باز کن.', 'The TV doesn’t answer. Open Kashi on the TV.') }; }
    function other() { return { error: tx('برنامه‌ی دیگری روی تلویزیون باز است. «خانه» را بزن تا کاشی برگردد.', 'Another app is open on the TV. Press Home to come back to Kashi.') }; }
    if (guess && tired(from)) return json(res, 429, { error: tx('این کد چند بار اشتباه بود. ده دقیقه صبر کن.', 'The code was wrong a few times. Wait ten minutes.') });
    read(req, res, PHONE_BODY, function (body) {
      if (!box || box.id !== id) return json(res, 503, off());
      var token = bearer(req), resting = asleep(), known = resting && token && box.known[sha(token)] === true, was;
      if (resting) {
        // whom the page does not know is not told that it would be let in, and wakes nobody
        if (!known) return json(res, 503, off());
        if (req.method === 'GET') {
          was = name === 'api/state' && (box.state[english ? 'en' : 'fa'] || box.state.fa || box.state.en);
          return was ? json(res, 200, rested(was)) : json(res, 503, other());
        }
        if (idle(name, body)) return json(res, 409, other());
      }
      if (box.asks.length >= WAITING) return json(res, 503, { error: tx('تلویزیون سرش شلوغ است، کمی صبر کن', 'The TV is busy, wait a moment') });
      var ask = crypto.randomBytes(12).toString('hex');
      var a = { taken: false, ask: { id: ask, method: req.method, path: '/' + name, query: q, token: token, body: body.toString('base64') } };
      var late = setTimeout(function () { w.done(504, 'application/json', JSON.stringify({ error: tx('تلویزیون جواب نداد', 'The TV didn’t answer') })); }, ANSWER);
      var left = setTimeout(function () { if (!a.taken) w.done(503, 'application/json', JSON.stringify(resting ? { error: tx('کاشی روی تلویزیون جلو نیامد. با کنترل تلویزیون بازش کن.', 'Kashi did not come to the front on the TV. Open it with the TV’s remote.') } : off())); }, resting ? wakes : gone);
      function forget() { clearTimeout(late); clearTimeout(left); box.asks = box.asks.filter(function (x) { return x !== a; }); delete waiting[ask]; }
      var w = waiting[ask] = { done: function (status, type, out) {
        forget();
        if (guess && (status === 403 || status === 404)) wrong(from);
        if (name === 'api/state' && status === 200) { try { box.state[english ? 'en' : 'fa'] = JSON.parse(out.toString('utf8')); } catch (e) { /* the last one stays */ } }
        if (!res.headersSent) send(res, status >= 200 && status < 600 ? Math.floor(status) : 502, harmless(type), out);
      } };
      res.on('close', forget);
      box.asks.push(a);
      if (resting) rouse();
      hand();
    }, function () { json(res, 413, { error: tx('این فایل بزرگ است', 'This file is too large') }); });
  }
  /** How the TV was when the page last said it, as far as that still holds. */
  function rested(was) {
    var s = JSON.parse(JSON.stringify(was));
    s.now = null; s.asleep = true; s.front = box.front;
    if (s.clock) s.clock.now = Date.now();
    if (s.films) s.films.playing = null;
    return s;
  }

  var server = http.createServer(function (req, res) {
    var url, name, m;
    // what is refused before it was read is read all the same, or the phone hears a cut line and not the refusal
    req.resume();
    // an address from outside this home is none of a phone here: six digits are enough for those
    if (!LOCAL.test(plain(req.socket.remoteAddress)) && plain(req.socket.remoteAddress) !== '::1') return send(res, 403, 'text/plain', 'not here');
    try {
      url = parse(req.url, true); name = url.pathname || '/';
      if ((m = /^\/box\/(\w+)$/.exec(name))) return fromBox(req, res, m[1]);
      if ((m = /^\/b\/([0-9a-f]{32})\/(.*)$/.exec(name))) return fromPhone(req, res, m[1], m[2], url.query);
      if (name === '/' && box) return send(res, 302, 'text/plain', '', { Location: '/b/' + box.id + '/' });
      if (name === '/') return send(res, 200, 'text/plain; charset=utf-8', 'کاشی روی این تلویزیون هنوز باز نیست · Kashi is not open on this TV yet');
      send(res, 404, 'text/plain', 'not found');
    } catch (e) { if (!res.headersSent) send(res, 400, 'text/plain', 'bad request'); }
  });
  // or now and then a key press goes into a line just closed
  server.keepAliveTimeout = 150000;
  server.on('close', function () { var k; if (box && box.poll) { try { box.poll.end(); } catch (e) { /* gone already */ } } for (k in waiting) waiting[k].done(503, 'application/json', '{}'); });
  // by IPv4 alone: that is the home's own network, while an IPv6 address may be reached from anywhere
  server.listen(o.port, o.host || '0.0.0.0');
  return server;
}
module.exports = { open: open };
