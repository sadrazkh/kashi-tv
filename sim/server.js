'use strict';
// A pretend box for working on the phone's page without one: node sim/server.js, then
// http://localhost:8765/tv (the TV) and http://localhost:8765/ (the phone). Everything is in memory.
// It answers as Api.kt does (docs/api.md); Api.kt is the real one.
const http = require('http');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { inEnglish, fromEnglish } = require('./english.js');

const PORT = Number(process.env.PORT) || 8765;
const WEB = path.join(__dirname, '..', 'web', 'remote');
const TYPES = { html: 'text/html', js: 'text/javascript', css: 'text/css', ttf: 'font/ttf', txt: 'text/plain', png: 'image/png', webp: 'image/webp' };

const app = (pkg, label, bypass = false) => ({ pkg, label, bypass });
const box = {
  theme: 9, letters: 0, lang: 'fa',
  apps: [app('telewebion', 'تلوبیون', true), app('filimo', 'فیلیمو', true), app('namava', 'نماوا', true), app('chrome', 'Chrome'), app('vlc', 'VLC'), app('yt', 'YouTube'), app('ir.kashi.live', 'کاشی لایو')],
  tiles: [{ kind: 'app', label: 'یوتیوب', target: 'yt', color: 0 }, { kind: 'app', label: 'فیلیمو', target: 'filimo', color: 1 }, { kind: 'app', label: 'تلویزیون زنده', target: 'telewebion', color: 2 }, { kind: 'photos', label: 'عکس‌های خانواده', target: 'photos', color: 3 }],
  photos: [], reminders: [{ id: 'r1', text: 'قرص فشار', time: '09:00', once: false, shown: true, seen: new Date().setHours(9, 4) }], links: [], install: '', relay: null, relayUp: false, setup: process.env.FRESH !== '1',
  phones: [], invites: [], locked: 0, unlocked: 0, code: null, misses: 0, showing: null, message: null, focus: 0, last: '', volume: 8, muted: false, name: 'شبیه‌ساز',
  vpn: { wanted: true, state: 'connected', label: 'آلمان ۲', error: '', config: true, allowed: true }, keys: process.env.FRESH !== '1', home: process.env.FRESH !== '1', network: true,
  field: null, qr: null, still: null, tapped: null, all: false, autoUpdate: true, version: '0.4.0', changed: 1,
  update: { latest: '', ask: false, own: 'no' }, newsAt: 0,   // [newsAt]: which of the TV's two buttons has the focus
  start: '',                                               // what is missing for Kashi to be there after a start: home, over
  old: false,                                              // a box from before 0.3: no clock, no Wi-Fi, an owner, the picture in JSON
  noServers: false,                                        // a box from before the VPN had its own page there
  noFiles: false,                                          // a box from before 0.12: its files are looked at on the films' page, and no more
  noBackup: false,                                         // a box from before 0.12
  noCare: false, awake: true,                              // a box from before 0.15 cannot be looked after from afar; the TV's picture is on
  noVoice: false,                                          // a box from before 0.16 has no place for voice and video messages
  noCalls: false,                                          // and one from before 0.17 asks for no call, keeps no written message, and tells of no reminder
  noDaily: false,                                          // a box from before 0.18: nothing comes onto it by itself
  noVod: false, vod: '',                                  // made without Kashi Film; the address of its server
  noUsage: false,                                          // a box from before 0.24: it does not count what it uses
  noLang: false,                                           // a box from before 0.13: it has Persian only
  print: (process.env.HERE || '').split('-')[1] || '', secret: crypto.randomBytes(32).toString('hex'),         // what the phones know it by, and the relay
  noLive: false,                                           // a box whose live TV has no page on the phones yet
  noYoutube: false,                                        // a box that only opens YouTube on the TV
  noFront: false,                                        // … or what is open on it (before 0.14)
  noNow: false,                                            // a box from before 0.10: neither what is on now, nor what is not allowed yet
  media: null, lag: 0,                                     // what another app plays, and how long it takes to do as it is told
  dev: process.env.FRESH !== '1', usb: process.env.FRESH !== '1', over: process.env.FRESH !== '1', sees: process.env.FRESH !== '1', installs: process.env.FRESH !== '1', stays: process.env.FRESH !== '1',
  deaf: false,                                             // nothing can be shown over what the TV plays
  flash: true, may: true,                                  // a flash drive is in; Kashi may look into it and into the box
  cut: 0,                                                  // how many of the next pieces of a film are lost on their way
  slow: 0, zone: Intl.DateTimeFormat().resolvedOptions().timeZone,                    // the clock: how far it is from the right time, in ms
  wifi: { wired: true, on: true, ssid: '', can: 'list', given: ['Khaneh'], nets: [{ ssid: 'Khaneh', level: 4, lock: true, known: true }, { ssid: 'Mehman 5G', level: 3, lock: true, known: false }, { ssid: 'Cafe Bagh', level: 2, lock: false, known: false }, { ssid: 'TP-LINK_7A21', level: 1, lock: true, known: false }] }
};
/** What every locked network here opens with. */
const PASS = '12345678';
/** An app's icon: here a letter on its own colour. */
function icon(pkg) {
  const i = box.apps.findIndex((a) => a.pkg === pkg), hue = [170, 28, 210, 130, 24, 355][i % 6];
  return i < 0 ? null : Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="96" height="96"><rect width="96" height="96" fill="hsl(${hue} 65% 42%)"/><text x="48" y="66" text-anchor="middle" font-family="Tahoma, sans-serif" font-weight="bold" font-size="50" fill="#fff">${box.apps[i].label[0]}</text></svg>`);
}
/** Without those whose app is gone, as the box shows them. */
const tiles = () => box.tiles.filter((t) => t.kind !== 'app' || box.apps.some((a) => a.pkg === t.target));
const newCode = () => String(crypto.randomInt(100000, 1000000));

/** The TV's clock: now, how many minutes its zone is from UTC, and how the two read there. */
const tunnel = require('./vpn.js')(box);
const backup = require('./backup.js')(box, tunnel, { away: (r, secret) => `${r.url}/b/${idOf(secret)}/`, reach: () => away(box.relay) });
const now = () => Date.now() + box.slow;
const care = require('./care.js')(box, now), voice = require('./voice.js')(box, now), calls = require('./calls.js')(box, now);
/** What comes on by itself is opened as the first phone would open it. */
const asPhone = (path, o) => api('POST', new URL('/api/' + path, 'http://box'), box.phones[0]?.token, o);
const daily = require('./daily.js')(box, now, { wall: () => wall(), plays: () => ['playing', 'loading'].includes(onNow()?.state), covered: () => !!(box.message || box.code || voice.see().on || calls.see().screen), open: async (kind, value) => {
  if (kind === 'tube') { const all = tuber(value)?.videos; await later(tube.slow); return tube.out ? noTube(NO_TUBE) : !all ? noTube('این کانال پیدا نشد') : asPhone('youtube/play', { id: all[0].id }); }
  return asPhone(...{ live: ['live/play', { id: value, in: '', q: '' }], video: ['youtube/play', { id: value }], film: ['films/play', { id: value }], link: ['link', { url: value }], app: ['open', { pkg: value }], photos: ['photos/show', {}] }[kind]);
} });
const usage = require('./usage.js')(box, () => wall());
function offset(zone) {
  const p = Object.fromEntries(new Intl.DateTimeFormat('en-US', { timeZone: zone, hourCycle: 'h23', year: 'numeric', month: 'numeric', day: 'numeric', hour: 'numeric', minute: 'numeric' }).formatToParts(now()).map((x) => [x.type, Number(x.value)]));
  return Math.round((Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute) - Math.floor(now() / 6e4) * 6e4) / 6e4);
}
const wall = () => new Date(now() + offset(box.zone) * 6e4).toISOString().slice(0, 16);

/** A sentence over the whole TV; for a reminder, its «دیدم» is kept. False: it could not come over what is there. */
function say(from, text, reminder, ring = !!reminder) { if (box.deaf) return false; box.message = { from, text, reminder, ring }; box.showing = null; return true; }
function seen() { const r = box.reminders.find((x) => x.id === box.message.reminder); if (r) r.seen = now(); box.message = null; }
const remind = (r) => { if (!say('یادآور', r.text, r.id)) return false; r.shown = true; r.seen = 0; return true; };
let day = wall().slice(0, 10);
setInterval(() => {
  const [today, time] = wall().split('T');
  if (today > day) { day = today; box.reminders = box.reminders.filter((x) => !(x.once && x.shown)); for (const x of box.reminders) x.shown = false; }
  const r = box.reminders.find((x) => x.time === time && !x.shown);
  if (r && !box.message) remind(r);
}, 250).unref();

/* ---------- films and files ---------- */
const GB = 1e9, KEEPS = { seen: 18e5, '2d': 2 * 864e5, '7d': 7 * 864e5, never: 0 }, PIECE = 4 * 1024 * 1024;
const KINDS = { video: 'mkv mp4 avi mov webm m4v ts mpg mpeg wmv flv 3gp vob', sound: 'mp3 m4a flac ogg wav aac opus', picture: 'jpg jpeg png webp gif bmp', app: 'apk', sub: 'srt vtt ass ssa sub' };
const kindOf = (name) => { const end = name.split('.').pop().toLowerCase(); return Object.keys(KINDS).find((k) => KINDS[k].split(' ').includes(end)) || 'other'; };
/** A name for people: The.Matrix.1999.1080p.mkv is The Matrix (1999). */
function titleOf(name) {
  const t = name.replace(/\.\w{2,4}$/, '').replace(/[._]+/g, ' ').trim(), part = /^(.*?)\s*s(\d+) ?e(\d+)/i.exec(t), year = /^(.+?)\s*\(?((?:19|20)\d\d)\b/.exec(t);
  return part ? `${part[1]} · فصل ${Number(part[2]).toLocaleString('fa')} قسمت ${Number(part[3]).toLocaleString('fa')}` : year ? `${year[1]} (${year[2]})` : t.replace(/\s*\b(1080p|720p|480p|bluray|web-?dl)\b.*$/i, '');
}
let born = 0;                                              // the newest is first in the list
const film = (o) => ({ began: ++born, id: crypto.randomBytes(4).toString('hex'), title: titleOf(o.name), size: 0, got: o.size || 0, state: 'ready', said: '', from: 'link', keep: 'seen', at: 0, length: 0, seen: false, place: 'box', kind: kindOf(o.name), subs: 0, added: Date.now(), ...o });
const shelf = {
  films: [
    film({ name: 'The.Matrix.1999.1080p.BluRay.mkv', size: 2.1 * GB, at: 41 * 6e4, length: 136 * 6e4, subs: 1, still: true, began: -1 }),
    film({ name: 'Shahrzad.S01E04.720p.mkv', size: 1.4 * GB, got: 0.3 * GB, state: 'coming', keep: '2d', speed: 6e6, began: 0 }),
    film({ name: 'Khane.Doost.Kojast.1987.mp4', size: 0.9 * GB, got: 0.2 * GB, state: 'stopped', said: 'سایت دیگر جواب نمی‌دهد', keep: '7d', began: -2 }),
    film({ name: 'Bacheha-ye.Aseman.1997.mp4', size: 0.7 * GB, at: 88 * 6e4, length: 89 * 6e4, seen: Date.now(), began: -3 })
  ],
  playing: null, changes: 1,
  flash: { 'Paytakht.S01': { 'Paytakht.S01E01.mkv': 0.5 * GB, 'Paytakht.S01E02.mkv': 0.5 * GB }, 'Ghahremanan.2010': { 'Ghahremanan.2010.720p.mkv': 0.8 * GB }, 'Aks': { 'IMG_0042.jpg': 3e6, 'IMG_0043.jpg': 4e6 }, 'golha.mp3': 9e6, 'filimo.apk': 4e7, 'faktor.pdf': 2e5 },
  box: { 'Download': { 'telewebion.apk': 3e7 }, 'Movies': {} }
};
const placeList = () => [
  { id: 'box', name: 'حافظه‌ی باکس', free: Math.round(9.4 * GB - shelf.films.filter((f) => f.place === 'box').reduce((n, f) => n + f.got, 0)), total: 25 * GB, write: true, box: true },
  ...(box.flash ? [{ id: '1A2B-3C4D', name: 'فلش SanDisk', free: Math.round(17.2 * GB), total: 31 * GB, write: box.flash !== 'read', box: false }] : [])
];
const untilOf = (f) => (f.state !== 'ready' || f.keep === 'never' ? null : f.keep === 'seen' ? (f.seen ? f.seen + KEEPS.seen : null) : f.added + KEEPS[f.keep]);
/** One of the archive's that plays: once it is over, how far it was seen is news. */
let mine = '';
/** As time goes by: what is coming in grows, what plays goes on, and what had its day is gone. */
function live() {
  const t = Date.now(), dt = t - (shelf.then || t); shelf.then = t;
  for (const f of shelf.films) if (f.state === 'coming' && f.from === 'phone' && t - f.last > 12000) { f.state = 'waiting'; shelf.changes++; }
  // those of the archive come one after another
  if (!shelf.films.some((f) => f.of && f.state === 'coming')) { const f = shelf.films.find((x) => x.of && x.state === 'waiting'); if (f) Object.assign(f, { state: 'coming', speed: box.keepSpeed || 4e7 }); }
  for (const f of shelf.films) if (f.state === 'coming' && f.speed) { f.got = Math.min(f.size, Math.round(f.got + f.speed * dt / 1000)); if (f.got === f.size) { f.state = 'ready'; f.added = t; shelf.changes++; } }
  const p = shelf.playing;
  if (p && !p.paused) { p.at = Math.min(p.length, p.at + dt); note(p); if (p.at >= p.length) shelf.playing = null; }
  if (mine && shelf.playing?.id !== mine) archive.ended(); mine = shelf.playing?.id?.startsWith('a:') ? shelf.playing.id : '';
  const left = shelf.films.filter((f) => !(untilOf(f) < t && untilOf(f)) || p?.id === f.id || (f.of && p?.id === f.of)); if (left.length !== shelf.films.length) { shelf.films = left; shelf.changes++; }
}
/** How far it was seen is kept with it. */
function note(p) { archive.note(p); const f = shelf.films.find((x) => x.id === p.id || (x.of && x.of === p.id)); if (f) { f.at = p.at; f.length = p.length; if (!f.seen && p.at >= p.length * .93) { f.seen = Date.now(); shelf.changes++; } } }
setInterval(live, 250).unref();
const nowPlaying = () => shelf.playing && Object.fromEntries(['id', 'title', 'at', 'length', 'paused', 'waiting', 'subs', 'sub', 'sounds', 'sound'].map((k) => [k, shelf.playing[k]]));
const noFilm = () => refuse(404, 'این فیلم دیگر نیست');
/** The folder or file at this path, or undefined. */
const inside = (place, at) => (at ? at.split('/') : []).reduce((d, n) => (d && typeof d === 'object' && Object.hasOwn(d, n) ? d[n] : undefined), place === 'box' ? shelf.box : box.flash && place === '1A2B-3C4D' ? shelf.flash : undefined);
const cabinet = require('./files.js')(box, { shelf, placeList, inside, kindOf });
/** What a newer Kashi brings, in the words that go out with it. */
const NEWS = Object.values(require('../whatsnew.json'))[0].fa;
const archive = require('./archive.js')(box, {
  play: (...a) => play(...a), kept: (id) => shelf.films.find((f) => f.of === id),
  keep(id, title) { const was = shelf.films.find((f) => f.of === id); if (was?.state === 'stopped') Object.assign(was, { state: 'waiting', said: '' }); else if (was) return false; else shelf.films.push(film({ name: title + '.mp4', title, of: id, size: 0.4 * GB, got: 0, state: 'waiting', from: 'archive' })); shelf.changes++; return true; }
});
const playable = (kind) => ['video', 'sound'].includes(kind);
function entries(dir, at) {
  return Object.entries(dir).map(([name, x]) => {
    const path = at ? at + '/' + name : name, only = typeof x === 'object' && Object.keys(x).length === 1 && kindOf(Object.keys(x)[0]) === 'video' && Object.keys(x)[0];
    if (only) return { name: only, title: titleOf(only), path: path + '/' + only, dir: false, kind: 'video', size: x[only] };
    return typeof x === 'object' ? { name, title: name, path, dir: true, kind: 'folder', size: 0 } : { name, title: playable(kindOf(name)) ? titleOf(name) : name, path, dir: false, kind: kindOf(name), size: x };
  }).sort((a, b) => b.dir - a.dir || a.name.localeCompare(b.name));
}
function play(title, id = '', from = 0, length = 95 * 6e4) {
  box.message = null; box.showing = null;
  shelf.playing = { id, title, at: from, length, paused: false, waiting: false, subs: id || /Paytakht/.test(title) ? ['فارسی', 'English'] : [], sub: id ? 0 : -1, sounds: id ? ['English', 'فارسی (دوبله)'] : ['English'], sound: 0 };
  return OK;
}
function films(what, q, o, body) {
  const f = shelf.films.find((x) => x.id === (o.id ?? q.get('id'))), place = o.place === undefined || o.place === '' ? placeList()[0] : placeList().find((p) => p.id === o.place), p = shelf.playing;
  const misplaced = () => (!Object.hasOwn(KEEPS, o.keep) ? refuse(400, 'درخواست خوانا نبود') : !place ? refuse(409, 'این فلش دیگر وصل نیست') : !place.write ? refuse(409, 'روی این فلش نمی‌شود چیزی گذاشت') : null);
  switch (what) {
    case 'GET /api/films': return { status: 200, out: { may: box.may, places: placeList(), playing: nowPlaying(), films: [...shelf.films].sort((a, b) => b.began - a.began).map((x) => ({ ...Object.fromEntries(['id', 'title', 'name', 'size', 'got', 'state', 'said', 'from', 'keep', 'at', 'length', 'place', 'kind', 'subs'].map((k) => [k, x[k]])), seen: !!x.seen, until: untilOf(x) })) } };
    case 'POST /api/films/link': {
      if (!goodLink(o.url)) return refuse(400, 'این لینک باز نمی‌شود');
      if (/^https?:\/\/((www|m|music)\.)?(youtube\.com|youtu\.be)(\/|$)/i.test(o.url)) return refuse(409, 'فیلم یوتیوب دانلود نمی‌شود. در خود یوتیوب بازش کن.');
      if (misplaced()) return misplaced();
      const url = new URL(o.url), name = decodeURIComponent(url.pathname.split('/').pop());
      if (/empty/.test(name)) return refuse(409, 'در این صفحه فیلمی پیدا نشد');
      if (!playable(kindOf(name))) return { status: 200, out: { choose: ['1080p', '720p', '480p'].map((r) => ({ url: `${url.origin}/dl/Marmoulak.2004.${r}.mkv`, name: `Marmoulak.2004.${r}.mkv` })) } };
      const n = film({ name, size: 1.1 * GB, got: 0, state: 'coming', keep: o.keep, place: place.id, speed: 4e7, url: o.url }); shelf.films.push(n); shelf.changes++;
      return { status: 200, out: { id: n.id } };
    }
    case 'POST /api/films/new': {
      const name = String(o.name || '').split(/[\\/]/).pop().trim(), of = o.film && shelf.films.find((x) => x.id === o.film);
      if (!name || !Number.isSafeInteger(o.size) || o.size <= 0) return refuse(400, 'این فایل خالی است');
      if (o.film) { if (!of) return noFilm(); if (kindOf(name) !== 'sub' || o.size > PIECE) return refuse(409, 'این فایل زیرنویس نیست'); shelf.sub = { id: crypto.randomBytes(4).toString('hex'), size: o.size, got: 0, subOf: of.id, name }; return { status: 200, out: { id: shelf.sub.id, got: 0 } }; }
      if (!playable(kindOf(name))) return refuse(409, 'این فایل فیلم یا آهنگ نیست');
      const half = shelf.films.find((x) => x.from === 'phone' && x.name === name && x.size === o.size && x.place === (o.place || 'box') && x.state !== 'ready');
      if (half) { half.state = 'coming'; half.last = Date.now(); if (Object.hasOwn(KEEPS, o.keep)) half.keep = o.keep; return { status: 200, out: { id: half.id, got: half.got } }; }
      if (misplaced()) return misplaced();
      if (o.size > place.free) return refuse(409, 'جا نیست. اول چند فیلم را پاک کن.');
      const n = film({ name, size: o.size, got: 0, state: 'coming', from: 'phone', keep: o.keep, place: place.id, last: Date.now() }); shelf.films.push(n); shelf.changes++;
      return { status: 200, out: { id: n.id, got: 0 } };
    }
    case 'POST /api/films/piece': {
      const x = shelf.sub?.id === q.get('id') ? shelf.sub : f?.from === 'phone' && f;
      if (!x) return noFilm();
      if (body.length > PIECE) return refuse(413, 'too large');
      if (Number(q.get('at')) === x.got && x.got + body.length <= x.size && body.length) {
        x.got += body.length; (x.all ||= []).push(body); x.last = Date.now();
        if (x.got === x.size) { x.sum = crypto.createHash('md5').update(Buffer.concat(x.all)).digest('hex'); x.all = null; }
        if (x.subOf) { if (x.got === x.size) { const of = shelf.films.find((y) => y.id === x.subOf); if (of.subName !== x.name) of.subs++; of.subName = x.name; of.subSum = x.sum; shelf.sub = null; shelf.changes++; } else return refuse(409, 'زیرنویس باید یک‌جا بیاید'); }
        else { x.state = 'coming'; if (x.got === x.size) { x.state = 'ready'; x.added = Date.now(); shelf.changes++; } }
      }
      return { status: 200, out: { got: x.got } };
    }
    case 'POST /api/films/again': if (!f) return noFilm(); if (f.from === 'phone' || f.state !== 'stopped') return refuse(409, 'این فیلم نایستاده'); Object.assign(f, { state: 'coming', said: '', speed: 2e7 }); shelf.changes++; return OK;
    case 'POST /api/films/keep': if (!f) return noFilm(); if (!Object.hasOwn(KEEPS, o.keep)) return refuse(400, 'درخواست خوانا نبود'); f.keep = o.keep; if (o.keep === 'seen' && f.seen) f.seen = Date.now(); shelf.changes++; return OK;
    case 'POST /api/films/remove': if (!f) return noFilm(); if (p && [f.id, f.of].includes(p.id)) shelf.playing = null; shelf.films = shelf.films.filter((x) => x !== f); shelf.changes++; return OK;
    case 'GET /api/films/picture': return f?.still || (q.get('path') && /E01/.test(q.get('path')) && inside(q.get('place'), q.get('path'))) ? { status: 200, type: 'image/jpeg', raw: fs.readFileSync(path.join(__dirname, '../tests/photo.jpg')) } : refuse(404, 'تصویر ندارد');
    case 'POST /api/films/play': {
      if (o.url !== undefined) return goodLink(o.url) ? play(titleOf(new URL(o.url).pathname.split('/').pop())) : refuse(400, 'این لینک باز نمی‌شود');
      if (o.id !== undefined) return !f ? noFilm() : f.state !== 'ready' ? refuse(409, 'این فیلم هنوز کامل نرسیده') : play(f.title, f.id, o.start || f.seen ? 0 : f.at, f.length || undefined);
      const size = inside(o.place, o.path), name = String(o.path || '').split('/').pop(), kind = kindOf(name);
      if (typeof size !== 'number') return refuse(404, 'این فایل دیگر نیست');
      if (playable(kind)) { play(titleOf(name)); shelf.playing.file = o.place + '/' + o.path; return OK; }
      if (kind === 'picture') { box.showing = name; return OK; }
      if (kind === 'app') { box.install = 'روی تلویزیون «نصب» را بزن'; return OK; }
      return refuse(409, 'کاشی این فایل را باز نمی‌کند');
    }
    case 'POST /api/player': {
      if (!p) return refuse(409, 'چیزی پخش نمی‌شود');
      const go = (ms) => { p.at = Math.max(0, Math.min(p.length, ms)); note(p); return OK; };
      switch (o.do) {
        case 'play': p.paused = false; return OK;
        case 'pause': p.paused = true; return OK;
        case 'stop': shelf.playing = null; return OK;
        case 'seek': return Number.isFinite(o.to) ? go(o.to) : refuse(400, 'درخواست خوانا نبود');
        case 'by': return Number.isFinite(o.ms) ? go(p.at + o.ms) : refuse(400, 'درخواست خوانا نبود');
        case 'sub': if (!Number.isInteger(o.n) || o.n < -1 || o.n >= p.subs.length) return refuse(400, 'درخواست خوانا نبود'); p.sub = o.n; return OK;
        case 'sound': if (!Number.isInteger(o.n) || o.n < 0 || o.n >= p.sounds.length) return refuse(400, 'درخواست خوانا نبود'); p.sound = o.n; return OK;
      }
      return refuse(400, 'درخواست خوانا نبود');
    }
    case 'GET /api/files': {
      if (!box.may) return refuse(409, 'کاشی هنوز اجازه‌ی دیدن فایل‌ها را ندارد');
      const at = q.get('path') || '', dir = inside(q.get('place'), at);
      return dir && typeof dir === 'object' ? { status: 200, out: { path: at, write: placeList().find((x) => x.id === q.get('place')).write, entries: entries(dir, at) } } : refuse(404, 'این پوشه دیگر نیست');
    }
    case 'POST /api/files/remove': {
      const at = String(o.path || '').split('/'), name = at.pop(), dir = inside(o.place, at.join('/'));
      if (!box.may || !name || !dir || !Object.hasOwn(dir, name)) return refuse(404, 'این فایل دیگر نیست');
      if (!placeList().find((x) => x.id === o.place).write) return refuse(409, 'این باکس اجازه نمی‌دهد از روی فلش پاک شود');
      if (!box.noFiles) return cabinet.throwAway(o.place, o.path);
      delete dir[name]; return OK;
    }
  }
  return null;
}

/* ---------- the live TV ---------- */
const LIVE = 'کاشی لایو', KINDS_OF_TV = [['', 'همهٔ شبکه‌ها'], ['favorites', 'علاقه‌مندی‌ها'], ['mine', 'فهرست من'], ['recent', 'تازه دیده‌اید'], ['fas', 'فارسی'], ['eng', 'انگلیسی'], ['tur', 'ترکی'], ['aze', 'آذری'], ['documentary', 'مستند'], ['football', 'فوتبال'], ['iran_movies', 'فیلم ایرانی'], ['iran_series', 'سریال ایرانی'], ['ara', 'عربی'], ['news', 'خبری'], ['sports', 'ورزشی'], ['movies', 'فیلم'], ['series', 'سریال'], ['music', 'موسیقی'], ['kids', 'کودک'], ['education', 'آموزشی'], ['gem', 'شبکه‌های جم'], ['persiana', 'پرشیانا']];
/** id | name | country | what it is. One of them plays nothing, as some do. */
const CHANNELS = `IranInternational.uk|ایران اینترنشنال|GB|fas news
BBCPersian.uk|بی‌بی‌سی فارسی|GB|fas news
IRIB3.ir|شبکه سه|IR|fas sports football
MBCPersia.ae|ام‌بی‌سی پرشیا|AE|fas movies series
IRIB1.ir|شبکه یک|IR|fas
IRIB2.ir|شبکه دو|IR|fas
VarzeshTV.ir|شبکه ورزش|IR|fas sports football
IRIB4.ir|شبکه چهار|IR|fas documentary
IRINN.ir|شبکه خبر|IR|fas news
iFilmPersian.ir|آی‌فیلم|IR|fas iran_movies iran_series series
NamayeshTV.ir|شبکه نمایش|IR|fas iran_movies movies
Tamasha.ir|شبکه تماشا|IR|fas iran_series series
IRIBMostanad.ir|شبکه مستند|IR|fas documentary
Nasim.ir|شبکه نسیم|IR|fas
Pooya.ir|شبکه پویا|IR|fas kids
Omid.ir|شبکه امید|IR|fas kids
Salamat.ir|شبکه سلامت|IR|fas education
Ofogh.ir|شبکه افق|IR|fas
Quran.ir|شبکه قرآن|IR|fas
Amoozesh.ir|شبکه آموزش|IR|fas education
SahandTV.ir|سهند|IR|aze
SabalanTV.ir|سبلان|IR|aze
Esfahan.ir|اصفهان|IR|fas
Fars.ir|فارس|IR|fas
KhorasanRazavi.ir|خراسان رضوی|IR|fas
Baran.ir|باران|IR|fas
Tabarestan.ir|تبرستان|IR|fas
ManotoTV.uk|من‌وتو|GB|fas
VOAPersian.us|صدای آمریکا|US|fas news
PersianaIranian.fr|پرشیانا ایرانیان|FR|fas iran_movies iran_series persiana
GEMFood.tr|جم فود|TR|fas gem
PMC.ae|پی‌ام‌سی|AE|fas music
AfghanistanInternational.uk|افغانستان اینترنشنال|GB|fas news
ToloNews.af|طلوع نیوز|AF|fas news
ToloTV.af|طلوع|AF|fas series
RTA.af|رادیو تلویزیون ملی افغانستان، بخش فارسی دری|AF|fas
AfraFilm.ir|افرا فیلم|IR|fas iran_movies
CafeFilm.ir|کافه فیلم|IR|fas iran_movies
Tajikistan.tj|تلویزیون تاجیکستان|TJ|fas
AlJazeera.qa|الجزیره|QA|ara news
AlJazeeraEnglish.qa|Al Jazeera English|QA|eng news
AlArabiya.ae|العربیه|AE|ara news
France24.fr|France 24 English|FR|eng news
DWEnglish.de|DW English|DE|eng news documentary
SkyNews.uk|Sky News|GB|eng news
ABCNewsLive.us|ABC News Live|US|eng news
Bloomberg.us|Bloomberg TV|US|eng news
NASATV.us|NASA TV|US|eng education
RedBullTV.at|Red Bull TV|AT|eng sports
FIFAPlus.uk|FIFA+|GB|eng sports football
RealMadridTVEnglish.es|Real Madrid TV|ES|eng sports football
NHKWorld.jp|NHK World Japan|JP|eng documentary
Arirang.kr|Arirang TV|KR|eng
CGTN.cn|CGTN|CN|eng news
TRTWorld.tr|TRT World|TR|eng news
TRT1.tr|TRT 1|TR|tur series
TRTSpor.tr|TRT Spor|TR|tur sports football
ASpor.tr|A Spor|TR|tur sports football
ShowTV.tr|Show TV|TR|tur series
TRTCocuk.tr|TRT Çocuk|TR|tur kids
CBCSport.az|سی‌بی‌سی اسپورت|AZ|aze sports football
Rai1.it|Rai 1|IT|ita
Silent.tv|شبکه‌ی خاموش|IR|fas`.split('\n').map((l, i) => { const [id, name, country, is] = l.split('|'); return { id, name, country, is: is.split(' '), i }; });
const SHOWS = ['اخبار ساعت', 'پدرسالار، قسمت ۱۲', 'حیات وحش البرز', 'گفت‌وگوی شبانه', 'آشپزی در خانه', 'فوتبال: استقلال و پرسپولیس', 'موسیقی ایرانی', 'کلاه‌قرمزی'], SCREENS = { recordings: 'ضبط‌ها', guide: 'جدول پخش', settings: 'تنظیمات کاشی لایو', record: 'ضبط کنم؟' };
/** [runs]: its process is there. [order]: the list the next one is taken from. [asked]: how often it was asked what is on. */
const telly = { runs: false, at: null, order: [], since: 0, before: null, paused: false, source: 1, recording: false, favs: [], seen: [], asked: 0, slow: 1000 };
const inFront = () => (box.showing || '').startsWith(LIVE);
/** Every third channel has no guide. */
function programmes(c, n) {
  if (c.i % 3 === 2) return [];
  const long = [45, 30, 90, 60][c.i % 4] * 6e4, first = Math.floor(now() / long);
  return Array.from({ length: n }, (_, k) => ({ title: SHOWS[(first + k + c.i) % SHOWS.length], start: (first + k) * long, end: (first + k + 1) * long }));
}
const told = (c) => { const [on = null, next = null] = programmes(c, 2); return { id: c.id, name: c.name, country: c.country, fav: telly.favs.includes(c.id), now: on, next, found: c.found || null }; };
const plain = (s) => s.toLowerCase().replace(/[\u200c\s]/g, '').replace(/ي/g, 'ی').replace(/ك/g, 'ک');
/** Those of a group and of these words, in the TV's order; null: there is no such group. */
function channelsOf(at, q) {
  if (typeof at !== 'string' || typeof q !== 'string' || !(at.startsWith('country:') || KINDS_OF_TV.some(([id]) => id === at))) return null;
  const pick = (ids) => ids.map((id) => CHANNELS.find((c) => c.id === id));
  const all = at === 'favorites' ? pick(telly.favs) : at === 'recent' ? pick(telly.seen) : at.startsWith('country:') ? CHANNELS.filter((c) => c.country === at.slice(8)) : CHANNELS.filter((c) => !at || c.is.includes(at));
  const called = all.filter((c) => plain(c.name + c.id).includes(plain(q)));
  if (called.length || plain(q).length < 3) return called;
  // no channel is called that: those that show it, or will, the soonest first
  return all.map((c) => ({ ...c, found: programmes(c, 9).find((p) => plain(p.title).includes(plain(q))) })).filter((c) => c.found).sort((a, b) => a.found.start - b.found.start);
}
function onAir() {
  if (inFront()) telly.runs = true; else telly.at = null;               // whoever leaves it leaves the channel
  if (!telly.runs) return { open: false, state: 'stopped', channel: null };
  const c = CHANNELS.find((x) => x.id === telly.at), there = Date.now() - telly.since > telly.slow, dead = c?.id === 'Silent.tv';
  const state = !c ? 'stopped' : !there ? 'loading' : dead ? 'stopped' : telly.paused ? 'paused' : 'playing';
  return { open: inFront(), state, said: !c ? '' : !there ? 'در حال اتصال…' : dead ? 'پخش نشد. منبع دیگری را امتحان کنید.' : '', channel: c ? told(c) : null, sources: c ? c.i % 4 + 1 : 0, source: c ? telly.source : 0, recording: !!c && telly.recording };
}
function tuneTo(id) {
  Object.assign(telly, { runs: true, before: telly.at && telly.at !== id ? telly.at : telly.before, at: id, since: Date.now(), paused: false, source: 1, recording: false, seen: [id, ...telly.seen.filter((x) => x !== id)] });
  box.message = null; box.showing = `${LIVE}: ${CHANNELS.find((c) => c.id === id).name}`;
}
async function television(what, q, o) {
  const c = CHANNELS.find((x) => x.id === (o.id ?? q.get('id'))), gone = () => refuse(404, 'این شبکه پیدا نشد'), bad = () => refuse(400, 'درخواست خوانا نبود');
  if (what === 'GET /api/live/now') { telly.asked++; return { status: 200, out: onAir() }; }
  onAir(); telly.runs = true;
  switch (what) {
    case 'GET /api/live/groups': return { status: 200, out: { groups: KINDS_OF_TV.map(([id, label]) => ({ id, label })), countries: [...new Set(CHANNELS.map((x) => x.country))] } };
    case 'GET /api/live/channels': {
      const from = q.get('from') || '0', all = channelsOf(q.get('in') || '', q.get('q') || '');
      return !all || !/^\d+$/.test(from) ? bad() : { status: 200, out: { channels: all.slice(+from, +from + 30).map(told), more: all.length > +from + 30 } };
    }
    case 'GET /api/live/logo': return !c || c.i % 4 === 3 ? refuse(404, 'نشان ندارد') : { status: 200, type: 'image/svg+xml', raw: Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="120" height="80"><rect x="6" y="14" width="108" height="52" rx="${c.i % 3 * 13}" fill="hsl(${c.i * 47 % 360} 70% 42%)"/><circle cx="${30 + c.i % 3 * 30}" cy="40" r="15" fill="#fff" fill-opacity=".85"/></svg>`) };
    case 'GET /api/live/programmes': return c ? { status: 200, out: { programmes: programmes(c, 9) } } : gone();
    case 'POST /api/live/play': {
      const order = channelsOf(o.in, o.q)?.map((x) => x.id);
      if (!order) return bad();
      if (!c) return gone();
      if (!order.includes(c.id)) return refuse(400, 'این شبکه در آن فهرست نیست');
      tuneTo(c.id); telly.order = order; await later(telly.slow + 50);
      return c.id === 'Silent.tv' && telly.at === c.id ? refuse(409, 'این شبکه الان پخش نمی‌شود') : OK;
    }
    case 'POST /api/live/do': {
      if (['recordings', 'guide', 'settings'].includes(o.what)) { box.showing = `${LIVE}، ${SCREENS[o.what]}`; telly.at = null; return OK; }
      if (!['next', 'prev', 'last', 'toggle', 'source', 'record', 'stop'].includes(o.what)) return bad();
      if (!telly.at) return refuse(409, 'شبکه‌ای پخش نمی‌شود');
      const { order } = telly, by = (n) => order[(order.indexOf(telly.at) + n + order.length) % order.length];
      if (o.what === 'next') tuneTo(by(1)); else if (o.what === 'prev') tuneTo(by(-1));
      else if (o.what === 'last') { if (!telly.before) return refuse(409, 'هنوز شبکه‌ی دیگری ندیده‌ای'); tuneTo(telly.before); }
      else if (o.what === 'toggle') telly.paused = !telly.paused;
      else if (o.what === 'source') { telly.source = telly.source % onAir().sources + 1; telly.since = Date.now(); }
      else if (o.what === 'record') box.showing = `${LIVE}، ${SCREENS.record}`;       // it only asks; the answer is given on the TV
      else { telly.at = null; box.showing = LIVE; }
      return OK;
    }
    case 'POST /api/live/fav': if (typeof o.on !== 'boolean') return bad(); if (!c) return gone(); telly.favs = telly.favs.filter((x) => x !== c.id).concat(o.on ? c.id : []); return OK;
  }
  return null;
}

/* ---------- YouTube ---------- */
/** The key this pretend Google knows, and one of a project where the API is not switched on: the box may hold one from a phone of an earlier version. */
const TUBE_KEY = 'pretend-key-that-works', TUBE_OFF = 'pretend-key-with-no-api', HOUR = 36e5;
/** The @name | the channel | its videos, the newest first; the numbers: hours ago, minutes long (0: live now). */
const TUBERS = `mehri|آشپزخانه‌ی مهری|قورمه‌سبزی، همان‌طور که مادرم می‌پخت:3:24|ته‌دیگ سیب‌زمینی که نمی‌سوزد:52:9|شیرینی کشمشی در نیم ساعت:200:31|آش رشته برای بیست نفر:420:46|ترشی لیته، از خرید تا شیشه:900:18
baghche|باغچه‌ی پدربزرگ|قلمه زدن شمعدانی:27:12|هرس گل محمدی پیش از زمستان:75:16|چرا برگ لیمو زرد می‌شود؟:260:8|گلخانه‌ی کوچک با پنجره‌ی کهنه:1500:22
asrane|موسیقی عصرانه|کنسرت زنده از تالار فرهنگ:1:0|سه‌تار و باران، یک ساعت بی‌کلام:98:61|تصنیف‌های قدیمی، بخش دوم:310:44|تصنیف‌های قدیمی، بخش اول:480:41
nader|سفر با نادر|پیاده در جنگل‌های گیلان:6:38|یک شب در کویر مصر:125:29|جاده‌ی چالوس بی‌ترافیک:700:52
ghesse|قصه‌های شب|قصه‌ی خاله پیرزن:20:14|کدو قلقله‌زن:44:11|روباه و زاغ:69:7
trains|Slow Trains of Europe|Night train to the Alps, cab view:15:185|Lisbon tram 28, end to end:8800:42
shiraz|شیراز امروز، تازه‌های شهر و حال‌وهوای محله‌های قدیمی|گزارشی بلند از بازار وکیل، از سرای مشیر تا راسته‌ی فرش‌فروش‌ها، با همه‌ی مغازه‌دارهایی که آنجا مانده‌اند:9:33`.split('\n').map((l, i) => {
  const [at, name, ...all] = l.split('|'), id = 'UC' + at.padEnd(22, '0');
  return { id, at, name, videos: all.map((v, n) => { const [, title, ago, long] = /^(.*):(\d+):(\d+)$/.exec(v); return { id: (at + '-' + n).padEnd(11, '_'), title, by: name, channel: id, at: Date.now() - ago * HOUR, length: long * 6e4 + (long && (i * 7 + n * 13) % 60 * 1e3), live: long === '0' }; }) };
});
const tuber = (id) => TUBERS.find((c) => c.id === id), VIDEOS = TUBERS.flatMap((c) => c.videos);
/** [had]: the channels were read before, as after a start; [out]: there is no way to YouTube; [spent]: no more searches today; [refused]: its key is good no more; [slow]: how long it takes. */
const tube = { key: '', channels: ['mehri', 'baghche', 'asrane', 'nader'], seen: ['ghesse-0___', 'mehri-3____'], kept: [], had: true, readAt: 0, busy: 0, failed: false, spent: false, refused: false, out: false, slow: 300, searches: 0, played: [] };
const mineOf = (c) => tube.channels.includes(c.at), noTube = (said, tv) => ({ status: 409, out: { error: said, ...(tv && { tv: true }) } });
const NO_TUBE = 'تلویزیون به یوتیوب نرسید. اینترنت و فیلترشکنش را نگاه کن.', ON_TV = 'نتیجه‌ی این جست‌وجو روی خود تلویزیون می‌آید';
/** Any video there may be is played, and has a picture. One that no list told of has no name here; the app on the TV knows it. */
const anyVideo = (id) => VIDEOS.find((x) => x.id === id) || (/^[\w-]{11}$/.test(id) ? { id, title: 'یک ویدیو', by: '', channel: '', at: 0, length: 0, live: false } : undefined);
/** What the box would not know without a key is not told. */
const shown = (v) => (tube.key ? v : { ...v, length: 0, live: false });
async function youtube(what, q, o) {
  const id = o.id ?? q.get('id'), c = tuber(id), v = anyVideo(id), t = Date.now();
  switch (what) {
    case 'GET /api/youtube': {
      if (tube.busy && t > tube.busy) { tube.busy = 0; tube.failed = tube.out; if (!tube.out) { tube.readAt = t; tube.had = true; } }
      else if (!tube.busy && tube.channels.length && t - tube.readAt > 9e5 && t - (tube.tried || 0) > 1e4) { tube.busy = t + tube.slow; tube.tried = t; }
      const mine = TUBERS.filter(mineOf);
      return { status: 200, out: { key: !!tube.key, channels: mine.map(({ id, name }) => ({ id, name })), fresh: tube.had ? mine.flatMap((x) => x.videos).sort((a, b) => b.at - a.at).slice(0, 40).map(shown) : [], seen: tube.seen.map((x) => ({ ...shown(anyVideo(x)), live: false })), ...(!box.fewWords && { kept: tube.kept.map((x) => shown(anyVideo(x))) }), busy: !!tube.busy, failed: tube.failed } };
    }
    case 'GET /api/youtube/search': {
      const words = (q.get('q') || '').trim(); if (!words) return refuse(400, 'چیزی ننوشته‌ای');
      if (!tube.key) return noTube(ON_TV, true);
      tube.searches++; await later(tube.slow);
      if (tube.out) return noTube(NO_TUBE);
      if (tube.refused) return noTube(ON_TV, true);
      if (tube.spent) return noTube('جست‌وجوهای امروز تمام شد. فردا دوباره می‌شود.', true);
      const has = (s) => words.split(/\s+/).every((w) => plain(s).includes(plain(w)));
      return { status: 200, out: { videos: VIDEOS.filter((x) => has(x.title + x.by)).slice(0, 25), channels: TUBERS.filter((x) => has(x.name + x.at)).map((x) => ({ id: x.id, name: x.name, mine: mineOf(x) })) } };
    }
    case 'GET /api/youtube/channel': await later(tube.slow); return tube.out ? noTube(NO_TUBE) : !c ? noTube('این کانال پیدا نشد') : { status: 200, out: { id, name: c.name, mine: mineOf(c), videos: c.videos.map(shown) } };
    case 'GET /api/youtube/picture': {
      if (!v || tube.out) return refuse(404, 'تصویر ندارد');
      const n = VIDEOS.indexOf(v), hue = n * 47 % 360;
      return { status: 200, type: 'image/svg+xml', raw: Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="320" height="180"><rect width="320" height="180" fill="hsl(${hue} 60% 72%)"/><circle cx="${60 + n * 53 % 200}" cy="${50 + n * 17 % 40}" r="26" fill="#fff8e0"/><path d="M0 ${120 + n % 3 * 10}Q80 ${60 + n % 4 * 12} 160 120T320 100V180H0z" fill="hsl(${hue + 40} 45% 42%)"/><path d="M0 150Q110 ${110 + n % 5 * 8} 200 150T320 140V180H0z" fill="hsl(${hue + 70} 50% 28%)"/></svg>`) };
    }
    case 'POST /api/youtube/play': {
      if (!v) return noTube('این ویدیو پیدا نشد');
      await later(Math.min(tube.slow, 1000));
      tube.seen = [v.id, ...tube.seen.filter((x) => x !== v.id)].slice(0, 20); tube.played.push(v.id); shelf.playing = null; box.message = null; box.showing = 'https://www.youtube.com/watch?v=' + v.id;
      setTimeout(() => { if (box.showing?.endsWith(v.id)) box.media = { pkg: 'yt', title: v.by ? v.title : 'ویدیوی آن لینک', by: v.by || 'کانال آن لینک', state: 'playing', at: 0, length: v.length || 24e4, can: v.live ? ['toggle'] : ['toggle', 'seek'] }; }, tube.slow);
      return OK;
    }
    case 'POST /api/youtube/keep': if (box.fewWords) return null; if (!VIDEOS.includes(v) && !tube.seen.includes(id)) return noTube('این ویدیو پیدا نشد'); tube.kept = [...(o.on ? [v.id] : []), ...tube.kept.filter((x) => x !== v.id)]; return OK;
    case 'POST /api/youtube/channels': {
      if (o.url === undefined) { if (!c) return noTube('این کانال پیدا نشد'); tube.channels = tube.channels.filter((x) => x !== c.at).concat(o.on ? c.at : []); if (o.on) tube.readAt = tube.tried = 0; return { status: 200, out: { id, name: c.name } }; }
      const u = String(o.url).trim(), of = u.startsWith('@') || /^(https?:\/\/)?([\w-]+\.)*(youtube\.com|youtu\.be)\//.test(u); await later(tube.slow);
      if (!of) return noTube('این نه لینک یوتیوب است و نه نام یک کانال با @');
      if (tube.out) return noTube(NO_TUBE);
      const x = TUBERS.find((y) => u.includes(y.id) || u.endsWith('@' + y.at) || y.videos.some((z) => u.includes(z.id)));
      if (!x) return noTube(/@eu$/.test(u) ? 'کانال از این لینک پیدا نشد. لینکی به شکل youtube.com/channel/… بده.' : 'این کانال پیدا نشد');
      if (!mineOf(x)) { tube.channels.push(x.at); tube.readAt = tube.tried = 0; } return { status: 200, out: { id: x.id, name: x.name } };
    }
    case 'POST /api/youtube/key': {
      const key = String(o.key || '').trim(); if (!key) { tube.key = ''; return OK; }
      await later(tube.slow);
      if (tube.out) return noTube(NO_TUBE);
      if (key === TUBE_OFF) return noTube('این کلید هنوز به یوتیوب راه ندارد. در کنسول گوگل «YouTube Data API v3» را روشن کن و چند دقیقه بعد دوباره بزن.', true);
      if (key !== TUBE_KEY) return noTube('کلید جست‌وجو درست نیست. از کنسول گوگل کامل کپی‌اش کن و دوباره بگذار.', true);
      tube.key = key; return OK;
    }
  }
  return null;
}

/* ---------- what is on now, and what is allowed ---------- */
const OURS = 'ir.kashi.tv', NONE_ASKED = new URLSearchParams();
/** What another app plays goes on by itself; whoever leaves the app leaves it. */
function media() {
  const m = box.media, t = Date.now(); if (!m) return null;
  if (m.state === 'playing') m.at = Math.min(m.length || Infinity, m.at + t - (m.then || t));
  m.then = t; return m;
}
/** The app in front, which need not play anything. */
const showsApp = () => (box.message || !box.showing ? '' : box.showing.startsWith(LIVE) ? 'ir.kashi.live' : /youtube\.com|^یوتیوب$/.test(box.showing) ? 'yt' : '');
function onNow() {
  live(); const p = shelf.playing, l = onAir(), m = box.sees && media();
  if (p) return { from: 'film', pkg: OURS, app: 'فیلم‌ها', title: p.title, by: '', state: p.waiting ? 'loading' : p.paused ? 'paused' : 'playing', at: Math.round(p.at), length: p.length, can: ['toggle', 'seek'] };
  if (l.channel && l.state !== 'stopped') return { from: 'live', pkg: 'ir.kashi.live', app: LIVE, title: l.channel.name, by: l.channel.now?.title || '', state: l.state, at: 0, length: 0, can: ['toggle', 'next', 'prev'] };
  return m ? { from: 'app', pkg: m.pkg, app: box.apps.find((a) => a.pkg === m.pkg)?.label || m.pkg, title: m.title || '', by: m.by || '', state: m.state, at: Math.round(m.at), length: m.length, can: m.can } : null;
}
async function steer(o) {
  const n = onNow(), { do: what } = o, needs = { toggle: 'toggle', play: 'toggle', pause: 'toggle', next: 'next', prev: 'prev', seek: 'seek', by: 'seek' }[what];
  if (!needs || (what === 'seek' && !Number.isFinite(o.to)) || (what === 'by' && !Number.isFinite(o.ms))) return refuse(400, 'درخواست خوانا نبود');
  if (!n) return refuse(409, 'چیزی پخش نمی‌شود');
  if (o.pkg !== undefined && o.pkg !== n.pkg) return refuse(409, 'الان چیز دیگری پخش می‌شود');
  if (!n.can.includes(needs) && !(what === 'by' && n.can.includes('by'))) return refuse(409, 'این برنامه این کار را قبول نمی‌کند');
  const turn = what === 'toggle' || (what === 'play') === (n.state === 'paused');
  if (n.from === 'film') return films('POST /api/player', NONE_ASKED, needs === 'toggle' ? { do: what === 'toggle' ? (n.state === 'paused' ? 'play' : 'pause') : what } : o);
  if (n.from === 'live') return needs === 'toggle' ? (turn ? television('POST /api/live/do', NONE_ASKED, { what: 'toggle' }) : OK) : television('POST /api/live/do', NONE_ASKED, { what });
  const m = box.media, go = (ms) => { m.at = Math.max(0, Math.min(m.length || Infinity, ms)); };
  setTimeout(() => { media(); if (needs === 'toggle') { if (turn) m.state = m.state === 'paused' ? 'playing' : 'paused'; } else if (needs === 'seek') go(what === 'seek' ? o.to : m.at + o.ms); else { m.title = what === 'next' ? 'بعدی' : 'قبلی'; m.at = 0; } }, box.lag);
  return OK;
}
/** In the order they are shown; the last says whether the TV has a page for this one alone. */
const access = () => [['keys', box.keys, true], ['arrows', box.setup, false], ['home', box.home, true], ['over', box.over, true], ['now', box.sees, true], ['files', box.may, true], ['install', box.installs, true], ['vpn', box.vpn.allowed, true], ['wifi', box.setup, false], ['stay', box.stays, false]].map(([id, ok, ask]) => ({ id, ok: !!ok, ask }));
/** Its page is on the TV, and somebody there says yes a moment later. */
const PAGES = { dev: 'درباره‌ی دستگاه', usb: 'Developer options', now: 'اجازه‌ی دیدن اعلان‌ها', install: 'اجازه‌ی نصب' };
async function allow(what) {
  if (what === 'auto') {
    if (!box.usb) return refuse(409, 'اول «USB debugging» را روی تلویزیون روشن کن');
    box.showing = 'Allow USB debugging?'; await later(1500); box.showing = null; box.vpn.allowed = true;
    for (const k of ['keys', 'home', 'setup', 'over', 'sees', 'may', 'installs', 'stays']) box[k] = true;
    box.start = ''; return OK;
  }
  if (!PAGES[what]) return null;
  box.showing = PAGES[what];
  setTimeout(() => { if (what === 'usb') box.usb ||= box.dev; else box[{ dev: 'dev', now: 'sees', install: 'installs' }[what]] = true; }, 1200);
  return OK;
}

const goodLink = (u) => /^https?:\/\/[^\s/]+\S*$/i.test(u || '');
const goodStep = (s) => ['vpn', 'photos'].includes(s.kind) || (s.kind === 'link' ? goodLink(s.value) : ['app', 'message'].includes(s.kind) && !!s.value);
function step(s, from) {
  if (s.kind === 'vpn') { box.vpn.wanted = true; box.vpn.state = 'connected'; }
  else if (s.kind === 'message') say(from, s.value);
  else { box.message = null; box.showing = s.kind === 'app' ? (box.apps.find((a) => a.pkg === s.value) || {}).label : s.kind === 'photos' ? 'عکس‌های خانواده' : s.value; }
}

/** The box's end of the relay (Away.kt). */
const sha = (s) => crypto.createHash('sha256').update(s).digest('hex'), idOf = (secret) => sha(secret).slice(0, 32), sealed = require('./sealed.js')();
/** A key or an invitation; a box that takes them locked says so in it (Pairing.kt). */
const aKey = (n) => (box.old || box.noSeals ? crypto.randomBytes(n).toString('hex') : '5ea1' + crypto.randomBytes(n - 2).toString('hex'));
const relay = (r, what, body) => fetch(`${r.url}/box/${what}`, { method: 'POST', headers: { Authorization: 'Bearer ' + r.key, 'X-Box': box.secret }, body: JSON.stringify(body) })
  .then(async (x) => { if (!x.ok) throw { status: x.status, ...(await x.json().catch(() => ({}))) }; return x.json(); });
async function away(r) {
  while (box.relay === r) {
    if (care.gone()) { await new Promise((ok) => setTimeout(ok, 300)); continue; }
    try {
      if (!box.relayUp) { const h = await relay(r, 'hello', {}); Object.assign(r, { version: h.version || '', udp: h.udp !== false, open: !!h.open, until: h.until || 0, no: '' }); box.relayUp = true; }
      const { asks, until } = await relay(r, 'poll', {}); r.until = until || 0;
      for (const a of asks) (async () => {
        const url = new URL(a.path, 'http://box'); for (const [k, v] of Object.entries(a.query)) url.searchParams.set(k, v);
        // six figures could be guessed from outside, an invitation could not
        const sent = Buffer.from(a.body, 'base64');
        const locked = a.path === '/api/sealed' && !box.old && !box.noSeals && sealed.open(sent, [...box.phones.map((p) => sha(p.token)), ...box.invites.filter((x) => x.until > Date.now()).map((x) => sha(x.code)), ...box.links.filter((x) => x.until > Date.now()).map((x) => sha(x.code))]);
        if (locked) {
          box.locked++; const u = new URL(locked.p, 'http://box'); for (const [k, v] of Object.entries(locked.q)) u.searchParams.set(k, v);
          const r2 = sealed.fresh(locked) ? spoken(u, onlyAtHome(locked.p, locked.body) || await answer(locked.m, u, box.phones.find((p) => sha(p.token) === locked.hash)?.token, locked.body)) : { status: 425, out: {} };
          return void await relay(r, 'answer', { id: a.id, status: 200, type: 'application/octet-stream', body: sealed.close(locked, r2.status, r2.type || 'application/json', r2.raw || Buffer.from(JSON.stringify(r2.out))).toString('base64') });
        }
        if (!['/api/line', '/api/sealed'].includes(a.path)) box.unlocked++;
        const out = spoken(url, a.path === '/api/line' ? await introduce(r, a.query.udp, JSON.parse(sent)) : a.path === '/api/sealed' ? refuse(401, 'این گوشی هنوز وصل نشده') : onlyAtHome(a.path, sent) || await answer(a.method, url, a.token, sent));
        await relay(r, 'answer', { id: a.id, status: out.status, type: out.type || 'application/json', body: Buffer.from(out.raw || JSON.stringify(out.out)).toString('base64') });
      })().catch(() => {});
    } catch (e) { box.relayUp = false; r.no = e.status === 401 ? 'key' : e.status === 403 ? e.error : ''; r.until = e.until || r.until; await new Promise((ok) => setTimeout(ok, 2000)); }
  }
}

const refuse = (status, error) => ({ status, out: { error } });
const onlyAtHome = (path, sent) => path === '/api/pair' && !/"code":"[0-9a-f]{32}"/.test(sent) && refuse(403, 'وصل کردن گوشی تازه فقط در خانه و با وای‌فای باکس انجام می‌شود');
/** A phone from afar wants a line. LINE: where the test that runs the real link (link/) hands it on. */
async function introduce(r, udp, { line, at }) {
  const said = process.env.LINE && await fetch(process.env.LINE, { method: 'POST', body: JSON.stringify(udp ? { line, via: `${new URL(r.url).hostname}:${udp}` } : { line, at }) }).then((x) => x.json());
  return said?.at?.length ? { status: 200, out: { at: said.at } } : refuse(409, 'این راه آماده نیست');
}
const OK = { status: 200, out: { ok: true } };

/** As Api.kt: a phone is answered in the language it asks in, lang=en; one that names none is a Persian one, and a box from before 0.13 knows only that. */
const english = (url) => url.searchParams.get('lang') === 'en' && !box.old && !box.noLang;
/** The last step of every answer. */
const spoken = (url, r) => (english(url) && r.out ? { ...r, out: inEnglish(r.out) } : r);

/** One request, from the home network or from the relay. */
async function answer(method, url, token, body) {
  let o = {};
  if (method === 'POST' && !['/api/photo', '/api/install/file', '/api/films/piece', '/api/files/piece', '/api/backup/piece', '/api/voice/piece'].includes(url.pathname)) try { o = JSON.parse(body.toString('utf8') || '{}'); } catch { return refuse(400, 'درخواست خوانا نبود'); }
  return api(method, url, token, english(url) ? fromEnglish(url.pathname, o) : o, body);
}

async function api(method, url, token, o, body) {
  const what = `${method} ${url.pathname}`;
  if (what === 'POST /api/pair') {
    const invited = !box.old && box.invites.find((x) => x.code === o.code && x.until > Date.now());
    if (!invited && /^[0-9a-f]{32}$/.test(o.code)) return refuse(403, 'این دعوت دیگر کار نمی‌کند. یک دعوت تازه بگیر.');
    if (!invited && (!box.code || o.code !== box.code)) { if (box.code && ++box.misses >= 5) { box.misses = 0; box.code = newCode(); } return refuse(403, 'کد درست نیست. کد روی تلویزیون را نگاه کن.'); }
    const p = { id: crypto.randomBytes(4).toString('hex'), name: String(o.name || 'گوشی').trim(), owner: !box.phones.some((x) => x.owner), token: aKey(32) };
    box.phones.push(p); if (invited) box.invites = box.invites.filter((x) => x !== invited); else box.code = null;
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
  if (method === 'POST') daily.somebody();
  const ownerOnly = ['theme', 'letters', 'tiles', 'vpn/import', 'vpn/bypass', 'setup', 'devices', 'devices/remove', 'install', 'install/file', 'update', 'update/auto', 'update/later', 'about', 'photos', 'photo', 'photos/remove', 'reminders', 'links', 'links/remove', 'away'].includes(url.pathname.slice(5));
  if (box.old && !me.owner && (ownerOnly || (what === 'POST /api/vpn' && !o.on))) return refuse(403, 'این کار با گوشی مدیر انجام می‌شود');
  switch (what) {
    case 'GET /api/state': return { status: 200, out: { name: box.name, android: '11', abi: 'arm64-v8a', keys: box.keys, home: box.home, realKeys: box.setup, screen: box.keys, ...(box.old ? {} : { clock: { now: now(), zone: box.zone, offset: offset(box.zone) }, wifi: { wired: box.wifi.wired }, fast: box.setup, apps: crypto.createHash('md5').update(JSON.stringify(box.apps.map((a) => a.pkg + a.label))).digest().readInt32BE() }), ...(box.old ? {} : { films: { n: shelf.changes, playing: nowPlaying(), ...(box.noArchive ? {} : { archive: archive.state() }) }, start: box.start || (box.home || box.keys ? 'nothing' : 'home'), ...(box.noLang ? {} : { lang: box.lang }), ...(box.noLive ? {} : { live: 1 }), ...(box.noServers ? {} : { servers: box.fewWords ? 1 : 2 }), ...(box.noFiles ? {} : { files: cabinet.state() }), ...(box.noBackup ? {} : { backup: 1 }), ...(box.noCare ? {} : care.state()), ...(box.noVoice ? {} : voice.state()), ...(box.noCalls ? {} : calls.state(me)), ...(box.noDaily ? {} : daily.state()), ...(box.old || box.noUsage ? {} : usage.state()), ...(box.noYoutube ? {} : { youtube: box.fewWords ? 1 : 2 }), ...(box.noNow ? {} : { now: onNow(), ...(box.noFront ? {} : { front: showsApp() }), access: access().filter((x) => !x.ok).length }) }), version: box.version, autoUpdate: box.autoUpdate, ...(box.old ? {} : { parts: { vpn: '1.50.0', live: '0.8.0', ...(box.noVod ? {} : { film: '0.5.1' }) }, ...(box.noVod ? {} : { vod: { url: box.vod } }), update: box.update }), app: { url: process.env.SITE || '', here: process.env.HERE ? `${process.env.HERE.split('-')[0]}-${box.print}` : '', ...(box.old ? {} : { all: process.env.HERE ? [process.env.HERE.split('-')[0]] : [] }) }, install: box.install, installing: box.install === 'دارد نصب می‌شود', away: { ...(box.old ? {} : { version: box.relayUp ? box.relay?.version || '' : '', no: box.relay?.no || '', until: box.relay?.until || 0, udp: box.relay?.udp !== false, open: !!box.relay?.open }), url: box.relay ? `${box.relay.url}/b/${idOf(box.secret)}/` : '', up: box.relayUp }, network: box.network, volume: { level: box.volume, max: 15, muted: box.muted, fixed: false }, vpn: box.vpn, owner: !box.old || me.owner, tiles: tiles(), ...(box.letters !== null && !box.old && { letters: box.letters }), ...(!box.old && !box.noSeals && { seals: 1 }), theme: box.theme } };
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
    case 'POST /api/message': return say(me.name, o.text, null, !box.old && !!o.ring) ? OK : refuse(409, UNSEEN);
    case 'POST /api/vpn':
      box.vpn.wanted = !!o.on; box.vpn.state = o.on ? 'connecting' : 'disconnected';
      tunnel.turned(!!o.on);
      if (o.on) setTimeout(() => { if (box.vpn.wanted) box.vpn.state = 'connected'; }, 3000);
      return OK;
    case 'POST /api/vpn/import': return /^(\w+:\/\/)\S+$/.test(o.text) ? OK : refuse(409, 'این لینک کانفیگ نیست');
    case 'POST /api/vpn/bypass': { const a = box.apps.find((x) => x.pkg === o.pkg); if (a) a.bypass = !!o.bypass; return OK; }
    case 'POST /api/language': if (!['fa', 'en'].includes(o.lang)) return refuse(400, 'درخواست خوانا نبود'); box.lang = o.lang; return OK;
    case 'POST /api/theme':
      if (!Number.isInteger(o?.theme) || o.theme < 1 || o.theme > 9) return refuse(400, 'شماره‌ی تم باید عددی صحیح بین ۱ و ۹ باشد');
      box.theme = o.theme;
      return OK;
    case 'POST /api/letters': if (box.letters === null) return refuse(404, 'نیست'); if (![0, 1, 2].includes(o.size)) return refuse(400, 'درخواست خوانا نبود'); box.letters = o.size; return OK;
    case 'POST /api/tiles':
      if (!Array.isArray(o.tiles) || o.tiles.length > 5 || !o.tiles.every((t) => ['app', 'link', 'photos', ...(box.old ? [] : ['films']), ...(box.old || box.noCalls ? [] : ['call'])].includes(t.kind) && t.label && t.target)) return refuse(400, 'حداکثر 5 کاشی، هر کدام با نام');
      box.tiles = o.tiles;
      box.focus = Math.min(box.focus, tiles().length + 1);
      return OK;
    case 'POST /api/setup': { const r = !box.old && !box.noNow && await allow(o.what); if (r) return r; } if (o.what === 'auto') { box.keys = box.home = box.setup = true; return OK; } box.showing = { home: 'کاشی صفحه‌ی اصلی این باکس باشد؟', over: 'اجازه‌ی آمدن روی بقیه‌ی برنامه‌ها', leave: 'صفحه‌ی خود باکس', remove: 'حذف کاشی؟', wifi: 'تنظیمات وای‌فای', clock: 'تنظیمات ساعت', files: 'اجازه‌ی فایل‌ها' }[o.what] || 'تنظیمات'; if (o.what === 'keys' || o.what === 'home') box[o.what] = true; if (o.what === 'over') box.over = true; if (o.what === 'home' || o.what === 'over') box.start = ''; if (o.what === 'files') box.may = true; return OK;
    case 'GET /api/devices': return { status: 200, out: { devices: box.phones.map(({ id, name, owner }) => ({ id, name, ...(box.old && { owner }), me: id === me.id })) } };
    case 'POST /api/devices/remove': { const n = box.phones.length; box.phones = box.phones.filter((p) => p.id !== o.id || p.id === me.id); return n > box.phones.length ? OK : refuse(409, 'این گوشی را نمی‌شود حذف کرد'); }
    case 'POST /api/install': if (!goodLink(o.url)) return refuse(400, 'این نشانی فایل نیست'); if (!/^https:|^http:\/\/(10|127|192\.168)\./i.test(o.url)) return refuse(400, 'برنامه فقط از نشانی‌ای نصب می‌شود که با https شروع شود'); box.install = 'روی تلویزیون «نصب» را بزن'; return OK;
    case 'POST /api/install/file': box.install = body.length ? 'روی تلویزیون «نصب» را بزن' : 'فایل کامل نرسید'; return OK;
    case 'POST /api/update': return update();
    case 'POST /api/update/later': putOff(); return OK;
    case 'GET /api/about': return box.old ? refuse(404, 'پیدا نشد') : { status: 200, out: { maker: 'Amlogic', model: 'X96 Max', android: '11', sdk: 30, abis: ['arm64-v8a', 'armeabi-v7a'], bits: 64, ram: 3.9e9, ramFree: 2.1e9, disk: 25.8e9, diskFree: 17.4e9, picture: '1920×1080', up: 7.4e6, cable: box.wifi.wired, wifi: !!box.wifi.ssid, wifiHand: box.setup ? 'shell' : 'asking', adb: box.setup ? 'up' : 'none', keys: box.keys, home: box.home, over: box.over, files: box.may, installs: box.installs, clockOk: Math.abs(box.slow) < 6e4, vpn: box.vpn.state, relay: !box.relay ? 'none' : box.relayUp ? 'up' : 'down', start: { began: 14800, told: 15200, by: 'NowListener', booted: 21400, front: 'launcher', waited: { way: 6200, coming: 2700 }, came: 24100, way: 'over', covered: 1 }, homes: [{ pkg: 'com.google.android.tvlauncher', above: true }] } };
    case 'GET /api/photos': return { status: 200, out: { photos: box.photos.map((p) => p.name) } };
    case 'GET /api/photo': { const p = box.photos.find((x) => x.name === url.searchParams.get('name')); return p ? { status: 200, type: 'image/jpeg', raw: p.jpeg } : refuse(404, 'عکس پیدا نشد'); }
    case 'POST /api/photo': if (body[0] !== 0xff || body[1] !== 0xd8) return refuse(409, 'این فایل عکس نیست'); box.photos.unshift({ name: `${Date.now()}${1000 + box.photos.length}.jpg`, jpeg: body }); return OK;
    case 'POST /api/photos/remove': box.photos = box.photos.filter((p) => p.name !== o.name); return OK;
    case 'POST /api/photos/show': if (!box.photos.length) return refuse(409, 'هنوز عکسی فرستاده نشده'); step({ kind: 'photos' }); return OK;
    case 'GET /api/reminders': return { status: 200, out: { reminders: [...box.reminders].sort((a, b) => a.time.localeCompare(b.time)).map(({ once, tell, ...r }) => (box.old ? r : { ...r, once, ...(!box.noCalls && { tell: !!tell }) })) } };
    case 'POST /api/reminders':
      if (!Array.isArray(o.reminders) || o.reminders.length > 12 || !o.reminders.every((r) => /^([01]\d|2[0-3]):[0-5]\d$/.test(r.time) && r.text.trim())) return refuse(409, 'هر یادآور متن و ساعت می‌خواهد، حداکثر 12 تا');
      // one that has an id and is not here is gone: its one time is over, or another phone took it off
      box.reminders = o.reminders.filter((r) => !r.id || box.reminders.some((x) => x.id === r.id)).map((r) => box.reminders.filter((x) => x.id === r.id && x.time === r.time).map((x) => Object.assign(x, 'tell' in r && { tell: !!r.tell }))[0] || { id: crypto.randomBytes(4).toString('hex'), text: r.text, time: r.time, once: !box.old && !!r.once, tell: !!r.tell, shown: false, seen: 0 });
      return OK;
    case 'GET /api/links': return { status: 200, out: { links: box.links } };
    case 'POST /api/links': {
      if (!String(o.label || '').trim() || !Array.isArray(o.steps) || !o.steps.length || o.steps.length > 3 || !o.steps.every(goodStep)) return refuse(400, 'این لینک ساخته نشد. نام و کارش را نگاه کن.');
      const l = { code: aKey(16), label: o.label.trim(), steps: o.steps, until: Date.now() + o.days * 864e5, once: !!o.once, from: me.name };
      box.links.push(l); return { status: 200, out: { code: l.code } };
    }
    case 'POST /api/links/remove': box.links = box.links.filter((l) => l.code !== o.code); return OK;
    case 'POST /api/away': {
      if (!o.url) { box.relay = null; box.relayUp = false; return OK; }
      const r = { url: o.url.replace(/\/+$/, ''), key: o.key || '' };
      try { if ((await relay(r, 'hello', {})).box !== idOf(box.secret)) throw 0; } catch (e) { return refuse(409, e.status === 403 ? { over: 'اشتراک این رله تمام شده. اول تمدیدش کن', off: 'صاحب رله این خط را بسته است', many: 'این خط روی تلویزیون دیگری است و جای تازه ندارد' }[e.error] : e.status === 401 ? (r.key ? 'کلید رله درست نیست' : 'این رله کلید می‌خواهد') : 'به این نشانی نرسیدم. باکس باید اینترنت داشته باشد.'); }
      box.relayUp = false; box.relay = r; away(r); return OK;                // another one is greeted first, as on the box
    }
  }
  // a film of the archive that is on the box plays as the archive's own, which knows how far it was seen
  const its = what === 'POST /api/films/play' && archive.state() && shelf.films.find((f) => f.of && f.id === o.id && f.state === 'ready');
  if (!box.old && !box.noArchive) { const r = await archive.answer(what, url.searchParams, its ? { ...o, id: its.of } : o); if (r) { live(); return r; } }
  if (!box.old && !box.noFiles) { const r = await cabinet.answer(what, url.searchParams, o, body); if (r) return r; }
  if (!box.old && /^\/api\/(films|files|player)(\/|$)/.test(url.pathname)) { live(); return films(what, url.searchParams, o, body) || refuse(404, 'پیدا نشد'); }
  if (!box.old && !box.noLive && url.pathname.startsWith('/api/live/')) return await television(what, url.searchParams, o) || refuse(404, 'پیدا نشد');
  if (!box.old && !box.noServers) { const r = await tunnel.answer(what, o, me.name); if (r) return r; }
  if (!box.old && !box.noBackup) { const r = await backup.answer(what, url.searchParams, o, body, me); if (r) return r; }
  if (!box.old && !box.noCare) { const r = await care.answer(what, o, me, english(url) ? 'en' : 'fa'); if (r) { if (what === 'GET /api/care' && !box.noCalls) r.out.calls = calls.of(me); return r; } }
  if (!box.old && !box.noVoice) { const r = voice.answer(what, url.searchParams, o, body, me); if (r) return r; }
  if (!box.old && !box.noCalls) { const r = calls.answer(what, o, me); if (r) return r; }
  if (!box.old && !box.noDaily) { const r = await daily.answer(what, o); if (r) return r; }
  if (!box.old && !box.noUsage) { const r = usage.answer(what); if (r) return r; }
  if (!box.old && !box.noYoutube && /^\/api\/youtube(\/|$)/.test(url.pathname)) return await youtube(what, url.searchParams, o) || refuse(404, 'پیدا نشد');
  if (!box.old && !box.noNow) switch (what) {
    case 'POST /api/now': return steer(o);
    case 'GET /api/access': return { status: 200, out: { dev: !!box.dev, usb: !!box.usb, adb: box.setup ? 'up' : 'none', list: [...access(), ...(box.more || [])] } };
  }
  if (!box.old) switch (what) {
    case 'POST /api/vod': {
      if (typeof o.url !== 'string' || o.url.length > 300) return refuse(400, 'درخواست خوانا نبود');
      if (box.noVod) return refuse(409, 'این کاشی بدون کاشی فیلم ساخته شده');
      const VOD = 'ir.kashi.vod', at = o.url.trim() && /^(?:https:\/\/)?([a-z0-9.-]+\.[a-z0-9-]+(?::\d+)?)(?:[/?#]\S*)?$/i.exec(o.url.trim());
      if (at === null) return refuse(409, 'نشانی باید مثل https://film.example.com باشد');
      if (at && box.vodWait) await new Promise((r) => setTimeout(r, box.vodWait));
      if (at && /^gone/.test(at[1])) return refuse(409, 'تلویزیون به این نشانی نرسید. نشانی و اینترنت باکس را نگاه کن.');
      if (at && /^other/.test(at[1])) return refuse(409, 'پشت این نشانی کاشی فیلم نیست');
      box.vod = at ? 'https://' + at[1].toLowerCase() : ''; box.apps = box.apps.filter((a) => a.pkg !== VOD);
      if (at) { box.apps.push({ pkg: VOD, label: 'کاشی فیلم' }); if (!box.vodTile && box.tiles.length < 5 && !box.tiles.some((t) => t.target === VOD)) { box.vodTile = true; box.tiles.push({ kind: 'app', label: 'کاشی فیلم', target: VOD, color: 3 }); } }
      return OK;
    }
    case 'POST /api/invite': { const code = aKey(16); box.invites.push({ code, until: Date.now() + 864e5 }); return { status: 200, out: { code } }; }
    case 'POST /api/reminders/now': { const r = box.reminders.find((x) => x.id === o.id); return !r ? refuse(404, 'این یادآور دیگر نیست') : remind(r) ? OK : refuse(409, UNSEEN); }
    case 'POST /api/clock':
      try { if (o.zone) offset(o.zone); } catch { return refuse(400, 'این منطقه‌ی زمانی را نمی‌شناسم'); }
      if (o.zone) box.zone = o.zone;
      if (o.now) box.slow = o.now - Date.now();
      return OK;
    case 'GET /api/wifi': await later(300); return { status: 200, out: box.wifi.can === 'list' ? box.wifi : { ...box.wifi, nets: [] } };
    case 'POST /api/wifi': if (o.later) { keepNet(o.ssid); return OK; } return join(o);
    case 'POST /api/wifi/forget': if (box.wifi.ssid === o.ssid && !box.wifi.wired) return refuse(409, 'تلویزیون همین حالا روی همین وای‌فای است. اول به یکی دیگر یا به کابل وصلش کن.'); box.wifi.given = box.wifi.given.filter((x) => x !== o.ssid); return OK;
  }
  return refuse(404, 'پیدا نشد');
}
const UNSEEN = 'پیام روی تلویزیون نیامد. شاید چیزی پخش می‌شود که نمی‌گذارد.';
const later = (ms) => new Promise((r) => setTimeout(r, ms));

const keepNet = (ssid) => { box.wifi.given = [ssid, ...box.wifi.given.filter((x) => x !== ssid)].slice(0, 8); };
/** Onto another network, as long as it may take. */
async function join({ ssid, pass }) {
  await later(500);
  const { wifi } = box, n = wifi.nets.find((x) => x.ssid === ssid);
  if (!wifi.can) return refuse(409, 'این تلویزیون اجازه نمی‌دهد وای‌فای از اینجا تنظیم شود');
  if (!n) return refuse(409, 'این وای‌فای پیدا نشد');
  if (n.lock && pass !== PASS && (pass || !n.known)) return refuse(409, 'رمز درست نیست');
  n.known = true; wifi.on = true; wifi.ssid = ssid; keepNet(ssid);
  return OK;
}

/** The TV's picture: here one of the themes' own, and black while a film plays. Held until something is another. */
async function picture(q) {
  const look = () => { const { code, showing, message, focus, theme, field, dark, all, still } = box; return JSON.stringify([code, showing, message, focus, theme, field, dark, all, still?.length]); };
  // as Api.kt: one line about it, then the picture; and the way of a box from before 0.3
  const told = (about, jpeg) => box.old || q.get('raw') !== '1' ? { status: 200, out: { ...about, jpeg: jpeg ? jpeg.toString('base64') : '' } }
    : { status: 200, type: 'application/octet-stream', raw: Buffer.concat([Buffer.from(JSON.stringify(about) + '\n'), jpeg || Buffer.alloc(0)]) };
  const id = () => (box.field ? box.field.id || 1 : 0) + (box.qr && !box.old ? 1000 + crypto.createHash('md5').update(box.qr).digest().readUInt16BE() : 0);
  const about = () => ({ n: box.changed, field: box.field, ...(box.old ? {} : { qr: box.qr }), fieldId: id(), dark: !!box.dark });
  for (let i = 0; i < 80; i++) {
    const now = look(); if (now !== box.seen) { box.seen = now; box.changed++; }
    if (box.changed !== Number(q.get('after')) || id() !== Number(q.get('field'))) return told(about(),
      !box.dark && box.still ? Buffer.from(box.still, 'base64') : !box.dark && fs.readFileSync(box.theme === 9 ? path.join(__dirname, '../docs/images/tv-home.png') : path.join(WEB, `theme-${box.theme === 1 ? 9 : box.theme}.webp`)));
    await new Promise((r) => setTimeout(r, 100));
  }
  return told(about());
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

/** Somebody said yes: it comes, and the box is another version then. */
function update() {
  if (!box.update.latest) return refuse(409, 'تازه‌ترین نسخه را داری');
  if (box.update.own === 'going') return refuse(409, 'یک نصب دیگر در راه است');
  box.update.own = 'going'; box.install = 'دانلود می‌شود: 40٪';
  if (box.stuck) setTimeout(() => { box.update.own = 'stopped'; box.install = 'دانلود نشد. اینترنت باکس را نگاه کن و دوباره بزن.'; }, 1200);
  else setTimeout(() => { box.version = box.update.latest; box.update = { latest: '', ask: false, own: 'no' }; box.install = ''; }, 2500);
  return OK;
}
const putOff = () => { box.update.ask = false; if (box.update.own === 'stopped') { box.update.own = 'no'; box.install = ''; } };
/** The question is where the tiles would be, and over nothing else. */
const asksNews = () => (box.update.ask || box.update.own === 'going') && !box.showing && !box.message && !box.code && !box.all;

function key(k) {
  if (daily.key(k)) { box.last = k; return OK; }
  if (asksNews() && ['ok', 'back', 'left', 'right', 'up', 'down'].includes(k)) {
    if (k === 'left') box.newsAt = 1; else if (k === 'right') box.newsAt = 0;
    else if (k === 'back' || (k === 'ok' && box.newsAt)) putOff(); else if (k === 'ok') update();
    box.last = k; return OK;
  }
  if (k === 'volup') { box.volume = Math.min(15, box.volume + 1); box.muted = false; }
  else if (k === 'mute') box.muted = !box.muted;
  else if (k === 'play') { if (onNow()?.can.includes('toggle')) steer({ do: 'toggle' }); }
  else if (k === 'voldown') box.volume = Math.max(0, box.volume - 1);
  else if (k === 'enter') { if (!box.field) return refuse(409, 'تلویزیون هنوز اجازه‌ی این دکمه را نداده'); box.showing = 'جست‌وجو: ' + box.field.text; box.field = null; }
  else if (k === 'home') { box.showing = null; box.message = null; box.all = false; box.media = null; }
  else if (k === 'back') { if (calls.see().screen) calls.set({ press: 'no' }); else if (box.message) seen(); else if (voice.seen()) { /* that was its «دیدم» */ } else if (box.field) { if (box.field.text) box.field.text = ''; else box.field = null; } else if (box.code) box.code = null; else if (box.showing) box.showing = null; else box.all = false; }
  // as the live TV's search does: up and down lead out of it, OK opens a keyboard on the TV
  else if (box.field && ['up', 'down'].includes(k)) box.field = null;
  else if (box.field && k === 'ok') box.showing = 'صفحه‌کلید تلویزیون';
  else if (box.showing) { if (!box.keys) return refuse(409, 'تلویزیون هنوز اجازه‌ی این دکمه را نداده'); }
  else if (k === 'ok') press();
  else if (['up', 'down', 'left', 'right'].includes(k)) move(k);
  else return refuse(400, 'این دکمه را نمی‌شناسم');
  box.last = k;
  return OK;
}
function press() {
  const c = calls.see().screen;
  if (c) calls.set({ press: c.step === 'asks' ? 'yes' : 'no' });
  else if (box.message) seen();
  else if (voice.seen()) return;
  else if (box.code) box.code = null;
  else if (box.focus === tiles().length + 1) box.all = true;
  else if (box.focus === tiles().length) { box.code = newCode(); box.misses = 0; }
  else if (tiles()[box.focus].kind === 'call') calls.open('');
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
    if (url.pathname === '/sim/voice') { const f = voice.file(url.searchParams.get('id')); return f ? send(200, f.type, f.raw) : send(404, 'text/plain', 'not found'); }
    if (url.pathname === '/sim/photo') { const p = box.photos[Number(url.searchParams.get('n')) || 0]; return p ? send(200, 'image/jpeg', p.jpeg) : send(404, 'text/plain', 'not found'); }
    if (url.pathname === '/tv') return send(200, 'text/html', fs.readFileSync(path.join(__dirname, 'tv.html')));
    if (url.pathname === '/sim/tv') {                      // the TV's own remote: what the pretend screen shows, and its keys
      if (req.method === 'POST') { const o = JSON.parse(body); if (o.key) key(o.key); if (Number.isInteger(o.focus) && o.focus >= 0 && o.focus <= tiles().length + 1) { daily.key(''); box.focus = o.focus; press(); } for (const k of ['network', 'field', 'qr', 'still', 'dark', 'version', 'apps', 'old', 'tapped', 'deaf', 'zone', 'slow', 'name', 'setup', 'flash', 'may', 'cut', 'showing', 'stuck', 'start', 'home', 'keys', 'noLive', 'noServers', 'noFiles', 'noBackup', 'noCare', 'noVoice', 'noCalls', 'noDaily', 'noArchive', 'noKeep', 'keepSpeed', 'noUsage', 'noVod', 'vodWait', 'awake', 'noLang', 'lang', 'print', 'secret', 'phones', 'noYoutube', 'fewWords', 'noNow', 'noFront', 'media', 'lag', 'dev', 'usb', 'over', 'letters', 'noSeals', 'locked', 'unlocked', 'sees', 'installs', 'stays', 'more', 'volume']) if (k in o) box[k] = o[k]; Object.assign(telly, o.live); Object.assign(tube, o.youtube); if (o.tunnel) tunnel.set(o.tunnel); if (o.files) cabinet.set(o.files); if (o.archive) await archive.set(o.archive); if (o.backup) backup.set(o.backup); if (o.care) care.set(o.care); if (o.voice) voice.set(o.voice); if (o.calls) calls.set(o.calls); if (o.daily) daily.set(o.daily); if (o.usage) usage.set(o.usage); if (o.latest) { box.update = { latest: o.latest, ask: true, own: 'no', ...(o.brings === undefined ? { brings: NEWS } : o.brings && { brings: o.brings }) }; box.newsAt = 0; } if (o.film) { const f = shelf.films.find((x) => x.title.includes(o.film.title)); if (f) Object.assign(f, o.film.set); shelf.changes++; } for (const k of ['can', 'wired', 'ssid']) if (k in o) box.wifi[k] = o[k];
        if (o.clock) box.slow += Date.parse(wall().slice(0, 11) + o.clock + 'Z') - Date.parse(wall() + 'Z'); }                    // «07:45»: what it shows from now on
      const { code, showing, message, focus, vpn, all, apps, volume, network, theme, field, tapped, last, autoUpdate, slow, zone, version } = box;
      return send(200, 'application/json', JSON.stringify({ version, news: asksNews() && { ...box.update, at: box.newsAt }, code, showing, message, focus, tiles: tiles(), all, apps, vpn, volume, network, theme, letters: box.letters, locked: box.locked, unlocked: box.unlocked, field, tapped, last, autoUpdate, slow, zone, wall: wall(), lang: box.lang, ssid: box.wifi.ssid, install: box.install, films: shelf.films.map(({ all, ...f }) => f), playing: shelf.playing, live: { ...telly, ...onAir() }, youtube: tube, now: onNow(), access: access(), muted: box.muted, tunnel: tunnel.see(), files: cabinet.see(), archive: archive.see(), backup: backup.see(), care: care.see(), voice: voice.see(), calls: calls.see(), daily: daily.see(), pictures: box.photos.length, print: box.print, phones: box.phones.map((p) => p.name) }));
    }
    if (url.pathname.startsWith('/api/')) {
      // a line that breaks: once before the piece was taken, once when only the answer was still missing
      if (backup.gone() || care.gone()) return req.socket.destroy();
      if (/^\/api\/(films|files|backup|voice)\/(piece|take)$/.test(url.pathname) && box.cut > 0) { if (--box.cut % 2 === 0) await answer(req.method, url, String(req.headers.authorization || '').replace('Bearer ', ''), body); return req.socket.destroy(); }
      const r = spoken(url, (req.headers['x-far'] && onlyAtHome(url.pathname, body)) || await answer(req.method, url, String(req.headers.authorization || '').replace('Bearer ', ''), body));
      return send(r.status, r.type || 'application/json', r.raw || JSON.stringify(r.out));
    }
    const name = url.pathname === '/l' ? 'link.html' : url.pathname.slice(1) || 'index.html';
    if (!/^[a-z0-9_-]+\.[a-z]+$/.test(name) || !fs.existsSync(path.join(WEB, name))) return send(404, 'text/plain', 'not found');
    send(200, TYPES[name.split('.').pop()] || 'text/plain', fs.readFileSync(path.join(WEB, name)));
  });
});
server.keepAliveTimeout = 150000;                          // the usual five seconds pass while a busy machine stands still, and the tests' next request finds its line gone
server.listen(PORT, '127.0.0.1', () => console.log(`TV: http://localhost:${PORT}/tv   phone: http://localhost:${PORT}/`));
