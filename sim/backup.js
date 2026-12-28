'use strict';
// The backup of the pretend box (docs/api.md, «پشتیبان»). The lock is the real one, as BackupFile.kt has it: a test may make a file
// of its own with it, or look into one that a real box has made. What stands in the simulator's own is the simulator's.
const crypto = require('crypto');
const HEAD = 26, RECORD = 1 << 20, TAG = 16, ROUNDS = 600000, later = (ms) => new Promise((r) => setTimeout(r, ms));
const NOT_ONE = 'این فایل پشتیبان کاشی نیست', CODE = 'کد شانزده رقم است', WRONG = 'این کد به این فایل نمی‌خورد. دوباره نگاهش کن؛ اگر درست است، فایل سالم نیست.', BROKEN = 'این فایل سالم نیست. اگر پشتیبان دیگری داری، آن را انتخاب کن.';
const NEWER = 'این پشتیبان از نسخه‌ی تازه‌تری است. اول کاشی این باکس را به‌روز کن، بعد دوباره بیاورش.', FULL = 'حافظه‌ی باکس پر است. چیزی را پاک کن و دوباره بزن.', GONE = 'این فایل دیگر روی باکس نیست. دوباره انتخابش کن.', SOON = 'باکس دارد از نو بالا می‌آید. کمی صبر کن.';

const four = (n) => { const b = Buffer.alloc(4); b.writeUInt32BE(n); return b; }, nonce = (n) => Buffer.concat([Buffer.alloc(8), four(n)]);
const beside = (head, n, last) => Buffer.concat([head, four(n), Buffer.from([last ? 1 : 0])]), keyOf = (code, head) => crypto.pbkdf2Sync(code, head.subarray(10), head.readUInt32BE(6), 32, 'sha256');
function lock(code, bytes, format = 1) {
  const head = Buffer.concat([Buffer.from('KASHI'), Buffer.from([format]), four(ROUNDS), crypto.randomBytes(16)]), key = keyOf(code, head), out = [head];
  for (let n = 0; !n || n * RECORD < bytes.length; n++) { const c = crypto.createCipheriv('aes-256-gcm', key, nonce(n)); c.setAAD(beside(head, n, (n + 1) * RECORD >= bytes.length)); out.push(c.update(bytes.subarray(n * RECORD, (n + 1) * RECORD)), c.final(), c.getAuthTag()); }
  return Buffer.concat(out);
}
/** What was locked; or throws what the box says to it. */
function unlock(code, file) {
  if (file.length < HEAD + TAG || file.toString('latin1', 0, 5) !== 'KASHI' || !file[5]) throw NOT_ONE;
  if (file[5] > 1) throw NEWER;
  if (file.readUInt32BE(6) < ROUNDS || file.readUInt32BE(6) > 3e6) throw BROKEN;
  if (code.length !== 16) throw CODE;
  const head = file.subarray(0, HEAD), key = keyOf(code, head), out = [];
  for (let n = 0, at = HEAD; at < file.length; n++, at += RECORD + TAG) {
    const b = file.subarray(at, at + RECORD + TAG), c = crypto.createDecipheriv('aes-256-gcm', key, nonce(n));
    try { c.setAAD(beside(head, n, at + b.length === file.length)); c.setAuthTag(b.subarray(-TAG)); out.push(c.update(b.subarray(0, -TAG)), c.final()); } catch { throw n ? BROKEN : WRONG; }
  }
  return Buffer.concat(out);
}
/** size (4) | JSON | the files, [name, bytes] each. */
const pack = (what, files = []) => { const b = Buffer.from(JSON.stringify({ ...what, files: files.map(([name, f]) => [name, f.length]) })); return Buffer.concat([four(b.length), b, ...files.map(([, f]) => f)]); };
function unpack(b) {
  try {
    const n = b.readUInt32BE(0), what = JSON.parse(b.toString('utf8', 4, 4 + n)); let at = 4 + n;
    const files = what.files.map(([name, size]) => [name, b.subarray(at, at += size)]);
    if (at !== b.length || !what.version) throw 0;
    return { what, files };
  } catch { throw BROKEN; }
}
const isNewer = (a, b) => { const [x, y] = [a, b].map((v) => v.split('-')[0].split('.').map(Number)), i = x.findIndex((n, k) => n !== y[k]); return i >= 0 && x[i] > y[i]; };
const latin = (s) => String(s || '').replace(/[۰-۹٠-٩]/g, (d) => d.charCodeAt(0) & 15).replace(/\D/g, '');

/** [away]: the box's address at its relay, had it this secret; [reach]: calls the relay it has by now. */
module.exports = (box, tunnel, { away, reach }) => {
  let made = null, coming = null, opened = null, gone = false, going = null;
  // what a test makes longer, or worse: ms that the box works at it, that it takes to go and that it is gone; what it has room for
  const v = { at: 0, work: 700, leave: 1200, down: 3000, room: 1e9 };
  const clear = () => { made = coming = opened = null; }, no = (error, status = 409, more) => ({ status, out: { error, ...more } }), OK = { status: 200, out: { ok: true } };
  const KEPT = ['theme', 'tiles', 'reminders', 'links', 'phones', 'relay', 'secret', 'print', 'vpn', 'autoUpdate'];
  /** All that this one remembers. */
  const all = () => ({ version: box.version, at: Date.now(), model: 'X96 Max', box: Object.fromEntries(KEPT.map((k) => [k, box[k]])), tunnel: tunnel.see(), apps: box.apps.map((a) => [a.pkg, a.label]) });
  const about = ({ what, files }) => ({ at: what.at, version: what.version, model: what.model, phones: what.box.phones.map((p) => p.name), tiles: what.box.tiles.length, reminders: what.box.reminders.length, servers: what.tunnel.servers.length, photos: files.length,
    missing: what.apps.filter(([pkg]) => !box.apps.some((a) => a.pkg === pkg)).map(([pkg, name]) => ({ pkg, name })), print: what.box.print, away: what.box.relay ? away(what.box.relay, what.box.secret) : '' });
  async function become({ what, files }) {
    await later(v.leave); gone = true; box.relay = null; box.relayUp = false; await later(v.down);
    Object.assign(box, what.box); tunnel.set(what.tunnel); box.photos = [...files.map(([name, jpeg]) => ({ name: name.slice(7), jpeg })), ...box.photos]; v.at = what.at;
    clear(); going = null; gone = false; if (box.relay) reach();
  }
  return {
    set(o) { if (o.forget) clear(); Object.assign(v, o); },
    see: () => ({ ...v, made: !!made, coming: coming && coming.got, opened: !!opened, gone }),
    /** It starts anew: no phone gets a word out of it. */
    gone: () => gone,
    async answer(what, q, o, body, me) {
      const at = Number(q.get('at'));
      switch (what) {
        case 'GET /api/backup': return { status: 200, out: { at: v.at, photos: box.photos.length, size: box.photos.reduce((n, p) => n + p.jpeg.length, 0) } };
        case 'POST /api/backup/make': {
          if (going) return no(SOON); clear(); await later(v.work); if (v.room < 1e6) return no(FULL);
          const code = Array.from({ length: 16 }, () => crypto.randomInt(10)).join(''), w = all(); made = lock(code, pack(w, o.photos ? box.photos.map((p) => ['photos/' + p.name, p.jpeg]) : [])); v.at = w.at;
          return { status: 200, out: { name: 'kashi-1405-10-07.kashi', size: made.length, code } };
        }
        case 'GET /api/backup/take': return !made || at >= made.length ? no('این فایل دیگر نیست', 404) : { status: 200, type: 'application/octet-stream', raw: made.subarray(at, at + RECORD) };
        case 'POST /api/backup/new': if (going) return no(SOON); if (!(o.size > 0)) return no('این فایل خالی است', 400); clear(); if (o.size > v.room) return no(FULL); coming = { size: o.size, got: 0, parts: [] }; return OK;
        case 'POST /api/backup/piece': if (!coming) return no(GONE, 409, { gone: true });
          if (at === coming.got) { if (body.length > coming.size - at) return no('این فایل عوض شده. دوباره انتخابش کن.'); coming.parts.push(body); coming.got += body.length; } return { status: 200, out: { got: coming.got } };
        case 'POST /api/backup/open': {
          if (going) return no(SOON); if (!coming || coming.got !== coming.size) return no(GONE, 409, { gone: true });
          opened = null; await later(v.work);
          try { const r = unpack(unlock(latin(o.code), Buffer.concat(coming.parts))); if (isNewer(r.what.version, box.version)) throw NEWER; opened = r; return { status: 200, out: about(r) }; } catch (e) { if (typeof e !== 'string') throw e; return no(e); }
        }
        case 'POST /api/backup/restore': {
          if (going) return { status: 200, out: going }; if (!opened) return no(GONE, 409, { gone: true });
          const { phones } = opened.what.box; if (!phones.some((p) => p.token === me.token)) phones.push(me);
          going = { print: opened.what.box.print }; become(opened); return { status: 200, out: going };
        }
      }
      return null;
    }
  };
};
Object.assign(module.exports, { lock, unlock, pack, unpack });
