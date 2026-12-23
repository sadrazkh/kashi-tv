'use strict';
// A pretend box for working on the phone's page without one: node sim/server.js, then
// http://localhost:8765/tv (the TV) and http://localhost:8765/ (the phone). Everything is in memory.
// It answers as Api.kt does (docs/api.md); Api.kt is the real one.
const http = require('http');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const PORT = Number(process.env.PORT) || 8765;
const WEB = path.join(__dirname, '..', 'web', 'remote');
const TYPES = { html: 'text/html', js: 'text/javascript', css: 'text/css', ttf: 'font/ttf', txt: 'text/plain' };

const app = (pkg, label, bypass = false) => ({ pkg, label, bypass });
const box = {
  apps: [app('yt', 'YouTube'), app('filimo', 'فیلیمو', true), app('telewebion', 'تلوبیون', true), app('photos', 'عکس‌ها'), app('chrome', 'Chrome'), app('namava', 'نماوا', true), app('vlc', 'VLC')],
  tiles: [{ kind: 'app', label: 'یوتیوب', target: 'yt', color: 0 }, { kind: 'app', label: 'فیلیمو', target: 'filimo', color: 1 }, { kind: 'app', label: 'تلویزیون زنده', target: 'telewebion', color: 2 }, { kind: 'app', label: 'عکس‌های خانواده', target: 'photos', color: 3 }],
  phones: [], code: null, ownerNext: false, misses: 0, showing: null, message: null, focus: 0, last: '', volume: 8, muted: false,
  vpn: { wanted: true, state: 'connected', label: 'آلمان ۲', error: '', config: true, allowed: true }, keys: process.env.FRESH !== '1', home: process.env.FRESH !== '1', network: true
};
const newCode = () => String(crypto.randomInt(100000, 1000000));

const refuse = (status, error) => ({ status, out: { error } });
const OK = { status: 200, out: { ok: true } };

function api(method, url, token, o) {
  const what = `${method} ${url.pathname}`;
  if (what === 'POST /api/pair') {
    if (!box.code || o.code !== box.code) { if (box.code && ++box.misses >= 5) { box.misses = 0; box.code = newCode(); } return refuse(403, 'کد درست نیست. کد روی تلویزیون را نگاه کن.'); }
    const p = { id: crypto.randomBytes(4).toString('hex'), name: String(o.name || 'گوشی').trim(), owner: box.ownerNext, token: crypto.randomBytes(32).toString('hex') };
    box.phones.push(p); box.code = null;
    return { status: 200, out: { token: p.token } };
  }
  const me = box.phones.find((p) => p.token === token);
  if (!me) return refuse(401, 'این گوشی هنوز وصل نشده');
  const ownerOnly = ['tiles', 'vpn/import', 'vpn/bypass', 'setup', 'devices', 'devices/remove'].includes(url.pathname.slice(5));
  if (!me.owner && (ownerOnly || (what === 'POST /api/vpn' && !o.on))) return refuse(403, 'این کار با گوشی مدیر انجام می‌شود');
  switch (what) {
    case 'GET /api/state': return { status: 200, out: { name: 'شبیه‌ساز', android: '11', abi: 'arm64-v8a', keys: box.keys, home: box.home, realKeys: true, network: box.network, volume: { level: box.volume, max: 15, muted: box.muted, fixed: false }, vpn: box.vpn, owner: me.owner, tiles: box.tiles } };
    case 'GET /api/apps': return { status: 200, out: { apps: box.apps } };
    case 'POST /api/key': return key(o.key);
    case 'POST /api/text': return box.showing ? (box.last = 'نوشت: ' + o.text, OK) : refuse(409, 'اول روی تلویزیون برو روی جای نوشتن');
    case 'POST /api/open': { const a = box.apps.find((x) => x.pkg === o.pkg); if (!a) return refuse(409, 'این برنامه روی تلویزیون نصب نیست'); box.showing = a.label; return OK; }
    case 'POST /api/link': if (!/^https?:\/\/[^\s/]+\S*$/i.test(o.url)) return refuse(400, 'این لینک باز نمی‌شود'); box.showing = o.url; return OK;
    case 'POST /api/message': box.message = { from: me.name, text: o.text }; box.showing = null; return OK;
    case 'POST /api/vpn':
      box.vpn.wanted = !!o.on; box.vpn.state = o.on ? 'connecting' : 'disconnected';
      if (o.on) setTimeout(() => { if (box.vpn.wanted) box.vpn.state = 'connected'; }, 3000);
      return OK;
    case 'POST /api/vpn/import': return /^(\w+:\/\/)\S+$/.test(o.text) ? OK : refuse(409, 'این لینک کانفیگ نیست');
    case 'POST /api/vpn/bypass': { const a = box.apps.find((x) => x.pkg === o.pkg); if (a) a.bypass = !!o.bypass; return OK; }
    case 'POST /api/tiles': if (!Array.isArray(o.tiles) || o.tiles.length > 5) return refuse(400, 'حداکثر 5 کاشی، هر کدام با نام'); box.tiles = o.tiles; return OK;
    case 'POST /api/setup': box.showing = 'تنظیمات'; if (o.what === 'keys' || o.what === 'home') box[o.what] = true; return OK;
    case 'GET /api/devices': return { status: 200, out: { devices: box.phones.map(({ id, name, owner }) => ({ id, name, owner, me: id === me.id })) } };
    case 'POST /api/devices/remove': { const n = box.phones.length; box.phones = box.phones.filter((p) => p.id !== o.id || p.id === me.id); return n > box.phones.length ? OK : refuse(409, 'این گوشی را نمی‌شود حذف کرد'); }
    default: return refuse(404, 'پیدا نشد');
  }
}

function key(k) {
  const n = box.tiles.length + 1;
  if (k === 'volup') box.volume = Math.min(15, box.volume + 1);
  else if (k === 'voldown') box.volume = Math.max(0, box.volume - 1);
  else if (k === 'home') { box.showing = null; box.message = null; }
  else if (k === 'back') { if (box.message) box.message = null; else if (box.code) box.code = null; else box.showing = null; }
  else if (box.showing) { if (!box.keys) return refuse(409, 'تلویزیون هنوز اجازه‌ی این دکمه را نداده'); }
  else if (k === 'ok') press();
  else if (k === 'left') box.focus = Math.min(n - 1, box.focus + 1);
  else if (k === 'right') box.focus = Math.max(0, box.focus - 1);
  else if (k === 'down' && box.focus + 3 < n) box.focus += 3;
  else if (k === 'up' && box.focus >= 3) box.focus -= 3;
  else if (!['up', 'down', 'play', 'mute'].includes(k)) return refuse(400, 'این دکمه را نمی‌شناسم');
  box.last = k;
  return OK;
}
function press() {
  if (box.message) box.message = null;
  else if (box.code) box.code = null;
  else if (box.focus === box.tiles.length) { box.code = newCode(); box.misses = 0; box.ownerNext = !box.phones.some((p) => p.owner); }
  else box.showing = box.tiles[box.focus].label;
}

const server = http.createServer((req, res) => {
  const url = new URL(req.url, 'http://box');
  const send = (status, type, body) => { res.writeHead(status, { 'Content-Type': type + (type.startsWith('font') ? '' : '; charset=utf-8'), 'Cache-Control': 'no-store' }); res.end(body); };
  let body = '';
  req.setEncoding('utf8');
  req.on('data', (c) => { body += c; });
  req.on('end', () => {
    if (url.pathname === '/tv') return send(200, 'text/html', fs.readFileSync(path.join(__dirname, 'tv.html')));
    if (url.pathname === '/sim/tv') {                      // the TV's own remote: what the pretend screen shows, and its keys
      if (req.method === 'POST') { const o = JSON.parse(body); if (o.key) key(o.key); if (o.focus != null) { box.focus = o.focus; press(); } if ('network' in o) box.network = o.network; if (o.ownerNext) box.ownerNext = true; }
      const { code, ownerNext, showing, message, focus, tiles, vpn, volume, network } = box;
      return send(200, 'application/json', JSON.stringify({ code, ownerNext, showing, message, focus, tiles, vpn, volume, network }));
    }
    if (url.pathname.startsWith('/api/')) {
      let o;
      try { o = body ? JSON.parse(body) : {}; } catch { return send(400, 'application/json', '{"error":"درخواست خوانا نبود"}'); }
      const r = api(req.method, url, String(req.headers.authorization || '').replace('Bearer ', ''), o);
      return send(r.status, 'application/json', JSON.stringify(r.out));
    }
    const name = url.pathname.slice(1) || 'index.html';
    if (!/^[a-z0-9_-]+\.[a-z]+$/.test(name) || !fs.existsSync(path.join(WEB, name))) return send(404, 'text/plain', 'not found');
    send(200, TYPES[name.split('.').pop()] || 'text/plain', fs.readFileSync(path.join(WEB, name)));
  });
});
server.listen(PORT, '127.0.0.1', () => console.log(`TV: http://localhost:${PORT}/tv   phone: http://localhost:${PORT}/`));
