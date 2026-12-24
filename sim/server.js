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
const TYPES = { html: 'text/html', js: 'text/javascript', css: 'text/css', ttf: 'font/ttf', txt: 'text/plain', png: 'image/png', webp: 'image/webp' };

const app = (pkg, label, bypass = false) => ({ pkg, label, bypass });
const box = {
  theme: 9,
  apps: [app('telewebion', 'تلوبیون', true), app('filimo', 'فیلیمو', true), app('namava', 'نماوا', true), app('chrome', 'Chrome'), app('vlc', 'VLC'), app('yt', 'YouTube')],
  tiles: [{ kind: 'app', label: 'یوتیوب', target: 'yt', color: 0 }, { kind: 'app', label: 'فیلیمو', target: 'filimo', color: 1 }, { kind: 'app', label: 'تلویزیون زنده', target: 'telewebion', color: 2 }, { kind: 'photos', label: 'عکس‌های خانواده', target: 'photos', color: 3 }],
  photos: [], reminders: [{ id: 'r1', text: 'قرص فشار', time: '09:00', shown: true, seen: new Date().setHours(9, 4) }], links: [], install: '', relay: null, relayUp: false, setup: process.env.FRESH !== '1',
  phones: [], code: null, ownerNext: false, misses: 0, showing: null, message: null, focus: 0, last: '', volume: 8, muted: false,
  vpn: { wanted: true, state: 'connected', label: 'آلمان ۲', error: '', config: true, allowed: true }, keys: process.env.FRESH !== '1', home: process.env.FRESH !== '1', network: true,
  field: null, tapped: null, all: false, old: false, autoUpdate: true, version: '0.3.0', changed: 1
};
/** An app's icon: here a letter on its own colour. */
function icon(pkg) {
  const i = box.apps.findIndex((a) => a.pkg === pkg), hue = [170, 28, 210, 130, 24, 355][i % 6];
  return i < 0 ? null : Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="96" height="96"><rect width="96" height="96" fill="hsl(${hue} 65% 42%)"/><text x="48" y="66" text-anchor="middle" font-family="Tahoma, sans-serif" font-weight="bold" font-size="50" fill="#fff">${box.apps[i].label[0]}</text></svg>`);
}
/** Without those whose app is gone, as the box shows them. */
const tiles = () => box.tiles.filter((t) => t.kind !== 'app' || box.apps.some((a) => a.pkg === t.target));
const newCode = () => String(crypto.randomInt(100000, 1000000));

/** A sentence over the whole TV; for a reminder, its «دیدم» is kept. */
function say(from, text, reminder) { box.message = { from, text, reminder }; box.showing = null; }
function seen() { const r = box.reminders.find((x) => x.id === box.message.reminder); if (r) r.seen = Date.now(); box.message = null; }
setInterval(() => {
  const now = box.clock || new Date().toTimeString().slice(0, 5), r = box.reminders.find((x) => x.time === now && !x.shown);
  if (r && !box.message) { r.shown = true; r.seen = 0; say('یادآور', r.text, r.id); }
}, 1000).unref();

const goodLink = (u) => /^https?:\/\/[^\s/]+\S*$/i.test(u || '');
const goodStep = (s) => ['vpn', 'photos'].includes(s.kind) || (s.kind === 'link' ? goodLink(s.value) : ['app', 'message'].includes(s.kind) && !!s.value);
function step(s, from) {
  if (s.kind === 'vpn') { box.vpn.wanted = true; box.vpn.state = 'connected'; }
  else if (s.kind === 'message') say(from, s.value);
  else { box.message = null; box.showing = s.kind === 'app' ? (box.apps.find((a) => a.pkg === s.value) || {}).label : s.kind === 'photos' ? 'عکس‌های خانواده' : s.value; }
}

/** The box's end of the relay (Away.kt). */
const SECRET = crypto.randomBytes(32).toString('hex'), ID = crypto.createHash('sha256').update(SECRET).digest('hex').slice(0, 32);
const relay = (r, what, body) => fetch(`${r.url}/box/${what}`, { method: 'POST', headers: { Authorization: 'Bearer ' + r.key, 'X-Box': SECRET }, body: JSON.stringify(body) })
  .then((x) => { if (!x.ok) throw x.status; return x.json(); });
async function away(r) {
  while (box.relay === r) {
    try {
      if (!box.relayUp) { await relay(r, 'hello', {}); box.relayUp = true; }
      const { asks } = await relay(r, 'poll', {});
      for (const a of asks) (async () => {
        const url = new URL(a.path, 'http://box'); for (const [k, v] of Object.entries(a.query)) url.searchParams.set(k, v);
        const out = a.path === '/api/pair' ? refuse(403, 'وصل کردن گوشی تازه فقط در خانه و با وای‌فای باکس انجام می‌شود') : await answer(a.method, url, a.token, Buffer.from(a.body, 'base64'));
        await relay(r, 'answer', { id: a.id, status: out.status, type: out.type || 'application/json', body: Buffer.from(out.raw || JSON.stringify(out.out)).toString('base64') });
      })().catch(() => {});
    } catch { box.relayUp = false; await new Promise((ok) => setTimeout(ok, 2000)); }
  }
}

const refuse = (status, error) => ({ status, out: { error } });
const OK = { status: 200, out: { ok: true } };

/** One request, from the home network or from the relay. */
async function answer(method, url, token, body) {
  let o = {};
  if (method === 'POST' && !['/api/photo', '/api/install/file'].includes(url.pathname)) try { o = JSON.parse(body.toString('utf8') || '{}'); } catch { return refuse(400, 'درخواست خوانا نبود'); }
  return api(method, url, token, o, body);
}

async function api(method, url, token, o, body) {
  const what = `${method} ${url.pathname}`;
  if (what === 'POST /api/pair') {
    if (!box.code || o.code !== box.code) { if (box.code && ++box.misses >= 5) { box.misses = 0; box.code = newCode(); } return refuse(403, 'کد درست نیست. کد روی تلویزیون را نگاه کن.'); }
    const p = { id: crypto.randomBytes(4).toString('hex'), name: String(o.name || 'گوشی').trim(), owner: box.ownerNext, token: crypto.randomBytes(32).toString('hex') };
    box.phones.push(p); box.code = null;
    return { status: 200, out: { token: p.token } };
  }
  if (url.pathname === '/api/go') {
    const l = box.links.find((x) => x.code === (method === 'POST' ? o.c : url.searchParams.get('c')) && x.until > Date.now());
    if (!l) return refuse(404, 'این لینک دیگر کار نمی‌کند');
    if (method !== 'POST') return { status: 200, out: { label: l.label } };
    for (const s of l.steps) step(s, l.from);
    if (l.once) box.links = box.links.filter((x) => x !== l);
    return OK;
  }
  const me = box.phones.find((p) => p.token === token);
  if (!me) return refuse(401, 'این گوشی هنوز وصل نشده');
  if (what === 'GET /api/screen') return picture(url.searchParams);
  const ownerOnly = ['theme', 'tiles', 'vpn/import', 'vpn/bypass', 'setup', 'devices', 'devices/remove', 'install', 'install/file', 'update', 'update/auto', 'photos', 'photo', 'photos/remove', 'reminders', 'links', 'links/remove', 'away'].includes(url.pathname.slice(5));
  if (!me.owner && (ownerOnly || (what === 'POST /api/vpn' && !o.on))) return refuse(403, 'این کار با گوشی مدیر انجام می‌شود');
  switch (what) {
    case 'GET /api/state': return { status: 200, out: { name: 'شبیه‌ساز', android: '11', abi: 'arm64-v8a', keys: box.keys, home: box.home, realKeys: box.setup, screen: box.keys, ...(box.old ? {} : { fast: box.setup, apps: crypto.createHash('md5').update(JSON.stringify(box.apps.map((a) => a.pkg + a.label))).digest().readInt32BE() }), version: box.version, autoUpdate: box.autoUpdate, app: { url: process.env.SITE || '', here: process.env.HERE || '' }, install: box.install, away: { url: box.relay ? `${box.relay.url}/b/${ID}/` : '', up: box.relayUp }, network: box.network, volume: { level: box.volume, max: 15, muted: box.muted, fixed: false }, vpn: box.vpn, owner: me.owner, tiles: tiles(), theme: box.theme } };
    case 'GET /api/icon': { const i = icon(url.searchParams.get('pkg')); return i ? { status: 200, type: 'image/svg+xml', raw: i } : refuse(404, 'آیکون پیدا نشد'); }
    case 'GET /api/apps': return { status: 200, out: { apps: box.apps } };
    case 'POST /api/key': return key(o.key);
    case 'POST /api/text':
      if (!box.field && !box.showing) return refuse(409, 'اول روی تلویزیون برو روی جای نوشتن');
      if (box.field) box.field.text = o.text;
      box.last = 'نوشت: ' + o.text; return OK;
    case 'POST /api/tap': if (!(o.x >= 0 && o.x <= 1 && o.y >= 0 && o.y <= 1)) return refuse(400, 'درخواست خوانا نبود'); box.tapped = o; return OK;
    case 'POST /api/update/auto': box.autoUpdate = !!o.on; return OK;
    case 'POST /api/open': { const a = box.apps.find((x) => x.pkg === o.pkg); if (!a) return refuse(409, 'این برنامه روی تلویزیون نصب نیست'); box.showing = a.label; return OK; }
    case 'POST /api/link': if (!goodLink(o.url)) return refuse(400, 'این لینک باز نمی‌شود'); box.showing = o.url; return OK;
    case 'POST /api/message': say(me.name, o.text); return OK;
    case 'POST /api/vpn':
      box.vpn.wanted = !!o.on; box.vpn.state = o.on ? 'connecting' : 'disconnected';
      if (o.on) setTimeout(() => { if (box.vpn.wanted) box.vpn.state = 'connected'; }, 3000);
      return OK;
    case 'POST /api/vpn/import': return /^(\w+:\/\/)\S+$/.test(o.text) ? OK : refuse(409, 'این لینک کانفیگ نیست');
    case 'POST /api/vpn/bypass': { const a = box.apps.find((x) => x.pkg === o.pkg); if (a) a.bypass = !!o.bypass; return OK; }
    case 'POST /api/theme':
      if (!Number.isInteger(o?.theme) || o.theme < 1 || o.theme > 9) return refuse(400, 'شماره‌ی تم باید عددی صحیح بین ۱ و ۹ باشد');
      box.theme = o.theme;
      return OK;
    case 'POST /api/tiles':
      if (!Array.isArray(o.tiles) || o.tiles.length > 5) return refuse(400, 'حداکثر 5 کاشی، هر کدام با نام');
      box.tiles = o.tiles;
      box.focus = Math.min(box.focus, tiles().length + 1);
      return OK;
    case 'POST /api/setup': if (o.what === 'auto') { box.keys = box.home = box.setup = true; return OK; } box.showing = { leave: 'صفحه‌ی خود باکس', remove: 'حذف کاشی؟' }[o.what] || 'تنظیمات'; if (o.what === 'keys' || o.what === 'home') box[o.what] = true; return OK;
    case 'GET /api/devices': return { status: 200, out: { devices: box.phones.map(({ id, name, owner }) => ({ id, name, owner, me: id === me.id })) } };
    case 'POST /api/devices/remove': { const n = box.phones.length; box.phones = box.phones.filter((p) => p.id !== o.id || p.id === me.id); return n > box.phones.length ? OK : refuse(409, 'این گوشی را نمی‌شود حذف کرد'); }
    case 'POST /api/install': if (!goodLink(o.url)) return refuse(400, 'این نشانی فایل نیست'); box.install = 'روی تلویزیون «نصب» را بزن'; return OK;
    case 'POST /api/install/file': box.install = body.length ? 'روی تلویزیون «نصب» را بزن' : 'فایل کامل نرسید'; return OK;
    case 'POST /api/update': return refuse(409, 'هنوز نسخه‌ی نهایی منتشر نشده');
    case 'GET /api/photos': return { status: 200, out: { photos: box.photos.map((p) => p.name) } };
    case 'GET /api/photo': { const p = box.photos.find((x) => x.name === url.searchParams.get('name')); return p ? { status: 200, type: 'image/jpeg', raw: p.jpeg } : refuse(404, 'عکس پیدا نشد'); }
    case 'POST /api/photo': if (body[0] !== 0xff || body[1] !== 0xd8) return refuse(409, 'این فایل عکس نیست'); box.photos.unshift({ name: `${Date.now()}${1000 + box.photos.length}.jpg`, jpeg: body }); return OK;
    case 'POST /api/photos/remove': box.photos = box.photos.filter((p) => p.name !== o.name); return OK;
    case 'POST /api/photos/show': if (!box.photos.length) return refuse(409, 'هنوز عکسی فرستاده نشده'); step({ kind: 'photos' }); return OK;
    case 'GET /api/reminders': return { status: 200, out: { reminders: [...box.reminders].sort((a, b) => a.time.localeCompare(b.time)) } };
    case 'POST /api/reminders':
      if (!Array.isArray(o.reminders) || o.reminders.length > 12 || !o.reminders.every((r) => /^([01]\d|2[0-3]):[0-5]\d$/.test(r.time) && r.text.trim())) return refuse(409, 'هر یادآور متن و ساعت می‌خواهد، حداکثر 12 تا');
      box.reminders = o.reminders.map((r) => box.reminders.find((x) => x.id === r.id && x.time === r.time) || { id: crypto.randomBytes(4).toString('hex'), text: r.text, time: r.time, shown: false, seen: 0 });
      return OK;
    case 'GET /api/links': return { status: 200, out: { links: box.links } };
    case 'POST /api/links': {
      if (!String(o.label || '').trim() || !Array.isArray(o.steps) || !o.steps.length || o.steps.length > 3 || !o.steps.every(goodStep)) return refuse(400, 'این لینک ساخته نشد. نام و کارش را نگاه کن.');
      const l = { code: crypto.randomBytes(16).toString('hex'), label: o.label.trim(), steps: o.steps, until: Date.now() + o.days * 864e5, once: !!o.once, from: me.name };
      box.links.push(l); return { status: 200, out: { code: l.code } };
    }
    case 'POST /api/links/remove': box.links = box.links.filter((l) => l.code !== o.code); return OK;
    case 'POST /api/away': {
      if (!o.url) { box.relay = null; box.relayUp = false; return OK; }
      const r = { url: o.url.replace(/\/+$/, ''), key: o.key };
      try { if ((await relay(r, 'hello', {})).box !== ID) throw 0; } catch (e) { return refuse(409, e === 401 ? 'کلید رله درست نیست' : 'به این نشانی نرسیدم. باکس باید اینترنت داشته باشد.'); }
      box.relay = r; away(r); return OK;
    }
    default: return refuse(404, 'پیدا نشد');
  }
}

/** The TV's picture: here one of the themes' own, and black while a film plays. Held until something is another. */
async function picture(q) {
  const look = () => { const { code, showing, message, focus, theme, field, dark, all } = box; return JSON.stringify([code, showing, message, focus, theme, field, dark, all]); };
  // as Api.kt: one line about it, then the picture; and the way of a box from before 0.3
  const told = (about, jpeg) => box.old || q.get('raw') !== '1' ? { status: 200, out: { ...about, jpeg: jpeg ? jpeg.toString('base64') : '' } }
    : { status: 200, type: 'application/octet-stream', raw: Buffer.concat([Buffer.from(JSON.stringify(about) + '\n'), jpeg || Buffer.alloc(0)]) };
  for (let i = 0; i < 80; i++) {
    const now = look(); if (now !== box.seen) { box.seen = now; box.changed++; }
    const id = box.field ? box.field.id || 1 : 0;
    if (box.changed !== Number(q.get('after')) || id !== Number(q.get('field'))) return told({ n: box.changed, field: box.field, fieldId: id, dark: !!box.dark },
      !box.dark && fs.readFileSync(box.theme === 9 ? path.join(__dirname, '../docs/images/tv-home.png') : path.join(WEB, `theme-${box.theme === 1 ? 9 : box.theme}.webp`)));
    await new Promise((r) => setTimeout(r, 100));
  }
  return told({ n: box.changed, field: box.field, fieldId: box.field ? box.field.id || 1 : 0, dark: !!box.dark });
}

/** Respect the TV's RTL layout. The pairing button and the one with every app follow the tiles: in a row of their own, unless all are in one. */
function move(k) {
  const n = tiles().length, items = Array.from({ length: n }, (_, i) => i), rows = [];
  if ([2, 5, 7].includes(box.theme)) rows.push([...items, n, n + 1]);
  else {
    while (items.length) rows.push(items.splice(0, [3, 4, 8].includes(box.theme) ? 1 : 2));
    rows.push([n, n + 1]);
  }
  const y = rows.findIndex((row) => row.includes(box.focus)), x = rows[y].indexOf(box.focus);
  if (k === 'left' || k === 'right') box.focus = rows[y][x + (k === 'left' ? 1 : -1)] ?? box.focus;
  else {
    const row = rows[y + (k === 'down' ? 1 : -1)];
    if (row) box.focus = row[x] ?? row[0];
  }
}

function key(k) {
  if (k === 'volup') box.volume = Math.min(15, box.volume + 1);
  else if (k === 'voldown') box.volume = Math.max(0, box.volume - 1);
  else if (k === 'enter') { if (!box.field) return refuse(409, 'تلویزیون هنوز اجازه‌ی این دکمه را نداده'); box.showing = 'جست‌وجو: ' + box.field.text; box.field = null; }
  else if (k === 'home') { box.showing = null; box.message = null; box.all = false; }
  else if (k === 'back') { if (box.message) seen(); else if (box.code) box.code = null; else if (box.showing) box.showing = null; else box.all = false; }
  else if (box.showing) { if (!box.keys) return refuse(409, 'تلویزیون هنوز اجازه‌ی این دکمه را نداده'); }
  else if (k === 'ok') press();
  else if (['up', 'down', 'left', 'right'].includes(k)) move(k);
  else if (!['play', 'mute'].includes(k)) return refuse(400, 'این دکمه را نمی‌شناسم');
  box.last = k;
  return OK;
}
function press() {
  if (box.message) seen();
  else if (box.code) box.code = null;
  else if (box.focus === tiles().length + 1) box.all = true;
  else if (box.focus === tiles().length) { box.code = newCode(); box.misses = 0; box.ownerNext = !box.phones.some((p) => p.owner); }
  else box.showing = tiles()[box.focus].label;
}

const server = http.createServer((req, res) => {
  const url = new URL(req.url, 'http://box');
  const send = (status, type, body) => { res.writeHead(status, { 'Content-Type': type + (/^(font|image)/.test(type) ? '' : '; charset=utf-8'), 'Cache-Control': 'no-store' }); res.end(body); };
  const parts = [];
  req.on('data', (c) => { parts.push(c); });
  req.on('end', async () => {
    const body = Buffer.concat(parts);
    if (url.pathname === '/sim/icon') return send(200, 'image/svg+xml', icon(url.searchParams.get('pkg')) || '');
    if (url.pathname === '/tv') return send(200, 'text/html', fs.readFileSync(path.join(__dirname, 'tv.html')));
    if (url.pathname === '/sim/tv') {                      // the TV's own remote: what the pretend screen shows, and its keys
      if (req.method === 'POST') { const o = JSON.parse(body); if (o.key) key(o.key); if (Number.isInteger(o.focus) && o.focus >= 0 && o.focus <= tiles().length + 1) { box.focus = o.focus; press(); } if ('network' in o) box.network = o.network; if (o.ownerNext) box.ownerNext = true; for (const k of ['field', 'dark', 'version', 'apps', 'old', 'tapped', 'clock']) if (k in o) box[k] = o[k]; }
      const { code, ownerNext, showing, message, focus, vpn, all, apps, volume, network, theme, field, tapped, last, autoUpdate } = box;
      return send(200, 'application/json', JSON.stringify({ code, ownerNext, showing, message, focus, tiles: tiles(), all, apps, vpn, volume, network, theme, field, tapped, last, autoUpdate }));
    }
    if (url.pathname.startsWith('/api/')) {
      const r = await answer(req.method, url, String(req.headers.authorization || '').replace('Bearer ', ''), body);
      return send(r.status, r.type || 'application/json', r.raw || JSON.stringify(r.out));
    }
    const name = url.pathname === '/l' ? 'link.html' : url.pathname.slice(1) || 'index.html';
    if (!/^[a-z0-9_-]+\.[a-z]+$/.test(name) || !fs.existsSync(path.join(WEB, name))) return send(404, 'text/plain', 'not found');
    send(200, TYPES[name.split('.').pop()] || 'text/plain', fs.readFileSync(path.join(WEB, name)));
  });
});
server.listen(PORT, '127.0.0.1', () => console.log(`TV: http://localhost:${PORT}/tv   phone: http://localhost:${PORT}/`));
