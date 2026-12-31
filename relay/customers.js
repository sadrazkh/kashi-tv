'use strict';
// Who beside its owner may use this relay: for each a key of its own, until when, for how many TVs and how much in a day; and the panel in
// which the owner says so (/panel/, its page is in panel/). The list is kept in a folder of its own, DATA. Without one there are no customers
// and no panel, and the relay keeps nothing at all.
//
//   customers.json   names, keys, dates, and which TVs came with each key (as the relay knows them, by a hash)
//   used.json        what passed for each on each of the last days, and when each TV was heard last
//   password.json    the panel's password, as a hash. Whoever forgot it deletes this file, and makes a new one with the relay's own line
//
// Of what passes for a customer the relay reads nothing: only what is locked between a phone and its TV is let through.
const crypto = require('crypto'), fs = require('fs'), path = require('path');

const DAY = 24 * 3600000, GB = 1e9, DAYS = 31, SAVE = 5 * 60000, MOST = 2000;
/** A TV that has not come for that long gives its place to a new one: a box that was set up anew is another one here. */
const LEFT = 7 * DAY;
const sha = (s) => crypto.createHash('sha256').update(String(s)).digest('hex');

/** Whole, or as it was before: power may fail in the middle of it. Only this program's own user reads it. */
function write(file, o) {
  const fresh = file + '.new', f = fs.openSync(fresh, 'w', 0o600);
  try { fs.writeSync(f, JSON.stringify(o)); fs.fsyncSync(f); } finally { fs.closeSync(f); }
  fs.renameSync(fresh, file);
}
function read(file, none) {
  let text; try { text = fs.readFileSync(file, 'utf8'); } catch (e) { if (e.code === 'ENOENT') return none; throw e; }
  // to go on without it would shut every customer out, and then write an empty one over it
  try { return JSON.parse(text); } catch (e) { throw new Error(`${file} cannot be read. Put back a copy of it, or take it away to begin anew.`); }
}

/** What the panel may say of a customer, in its kinds; null where something is none. What is not said stays as it was. */
function fit(o) {
  const out = {}, whole = (n, least, most) => Number.isInteger(n) && n >= least && n <= most;
  if ('name' in o) { out.name = String(o.name).replace(/[\p{Cc}\u2028\u2029]/gu, ' ').trim().slice(0, 60); if (!out.name) return null; }
  if ('until' in o) { if (o.until !== null && !whole(o.until, 1, 4102444800000)) return null; out.until = o.until; }
  if ('tvs' in o) { if (!whole(o.tvs, 1, 50)) return null; out.tvs = o.tvs; }
  if ('gb' in o) { if (!(typeof o.gb === 'number' && o.gb >= .1 && o.gb <= 10000)) return null; out.gb = o.gb; }
  if ('on' in o) { if (typeof o.on !== 'boolean') return null; out.on = o.on; }
  return out;
}

/** [gone]: told of a TV that has no customer any more. */
function createCustomers(dir, { now = Date.now, gone = () => {} } = {}) {
  fs.mkdirSync(dir, { recursive: true });
  const at = (name) => path.join(dir, name), list = read(at('customers.json'), []), use = read(at('used.json'), { days: {}, seen: {} });
  const keys = new Map(), tvs = new Map();         // what a key's hash is worth, and whose a TV is
  let fresh = false;
  function known() { keys.clear(); tvs.clear(); for (const c of list) { keys.set(sha(c.key), c); for (const b of c.boxes) tvs.set(b, c); } }
  /** Does it, and keeps it: what cannot be written is not done either, as it would be gone with the next start. */
  function keep(does) {
    const was = JSON.stringify(list), done = does();
    try { write(at('customers.json'), list); } catch (e) { list.splice(0, list.length, ...JSON.parse(was)); known(); throw e; }
    known(); return done;
  }
  /** Of a TV that comes or goes: written in a moment, once for all of them, or who does that without end would keep the disk busy and everybody waiting. */
  let soon = null;
  function note() { soon ||= setTimeout(() => { try { noted(); } catch (e) { console.error('customers.json: ' + e.message); } }, 1000).unref(); }
  function noted() { if (soon) { clearTimeout(soon); soon = null; write(at('customers.json'), list); } }
  const save = () => { noted(); if (!fresh) return; fresh = false; write(at('used.json'), use); };
  known();
  // tried once, before anybody is promised something
  write(at('used.json'), use);
  const timer = setInterval(() => { try { save(); } catch (e) { fresh = true; console.error('used.json: ' + e.message); } }, SAVE); timer.unref();

  const today = () => Math.floor(now() / DAY), over = (c) => c.until !== null && now() >= c.until;
  const byId = (id) => list.find((c) => c.id === id);
  const drop = (c, box) => { c.boxes = c.boxes.filter((b) => b !== box); delete use.seen[box]; tvs.delete(box); };
  const newKey = () => crypto.randomBytes(16).toString('hex');

  const it = {
    of: (key) => keys.get(sha(key)) || null,
    ofBox: (box) => tvs.get(box) || null,
    /** Why nothing passes for this one now: 'off', closed by the owner; 'over', its time; or ''. */
    no: (c) => (!c.on ? 'off' : over(c) ? 'over' : ''),
    /** This TV came with the key of [c]. '': let it in; else why not, 'many' too: others have all the places. */
    enters(c, box) {
      const no = it.no(c); if (no) return no;
      if (!c.boxes.includes(box)) {
        while (c.boxes.length >= c.tvs) {
          const old = c.boxes.filter((b) => now() - (use.seen[b] || 0) > LEFT).sort((a, b) => (use.seen[a] || 0) - (use.seen[b] || 0))[0];
          if (!old) return 'many';
          drop(c, old); gone(old);
        }
        it.leaves(box); c.boxes.push(box); tvs.set(box, c); note();
      } else if (c.boxes.indexOf(box) >= c.tvs) return 'many';           // it has fewer places than before
      use.seen[box] = now(); fresh = true; return '';
    },
    /** It came with another key, or without one: it begins anew, as whose it is now. */
    leaves(box) { const c = tvs.get(box); if (c) { drop(c, box); note(); gone(box); } },
    /** Whether so many bytes more may pass today, [more]: beyond the share by that part of it. They are counted. */
    may(c, n, more = 1) {
      if (it.no(c)) return false;
      const d = today(), mine = use.days[c.id] ||= {}, used = mine[d] || 0;
      if (used + n > c.gb * GB * more) return false;
      if (!(d in mine)) for (const k of Object.keys(mine)) if (k <= d - DAYS) delete mine[k];
      mine[d] = used + n; fresh = true; return true;
    },

    // ---- for the panel
    all: () => list.map((c) => ({ ...c, boxes: c.boxes.map((b) => ({ id: b, seen: use.seen[b] || 0 })), today: use.days[c.id]?.[today()] || 0, month: Object.entries(use.days[c.id] || {}).reduce((a, [d, n]) => a + (d > today() - 30 ? n : 0), 0) })),
    add(o) {
      const f = fit({ until: null, tvs: 1, gb: 5, ...o }); if (!f?.name) return 'bad'; if (list.length >= MOST) return 'full';
      const c = { id: crypto.randomBytes(6).toString('hex'), key: newKey(), on: true, made: now(), boxes: [], ...f }; return keep(() => { list.push(c); return c; });
    },
    change(id, o) { const c = byId(id), f = fit(o); if (!c || !f) return 'bad'; return keep(() => Object.assign(c, f)); },
    /** The line it has is worth nothing from now on. */
    anew(id) { const c = byId(id); if (!c) return 'bad'; return keep(() => { c.key = newKey(); return c; }); },
    /** One TV's place is free again. It comes back by itself where it still has the line, as long as there is a place. */
    free(id, box) { const c = byId(id); if (!c?.boxes.includes(box)) return 'bad'; keep(() => drop(c, box)); gone(box); return c; },
    remove(id) { const c = byId(id); if (!c) return 'bad'; const had = [...c.boxes]; keep(() => list.splice(list.indexOf(c), 1)); for (const b of had) delete use.seen[b]; delete use.days[id]; fresh = true; had.forEach(gone); return c; },
    save, end() { clearInterval(timer); try { save(); } catch (e) { console.error('used.json: ' + e.message); } }
  };
  return it;
}

const COOKIE = '__Host-kashi', STAY = 30 * DAY, SHORT = 8;
const TYPES = { html: 'text/html; charset=utf-8', js: 'text/javascript; charset=utf-8', css: 'text/css; charset=utf-8', ttf: 'font/ttf', png: 'image/png' };
const RULES = { 'Content-Security-Policy': "default-src 'self'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'" };
const slow = (password, salt) => new Promise((ok, no) => crypto.scrypt(password.normalize('NFKC'), Buffer.from(salt, 'hex'), 32, { N: 1 << 15, r: 8, p: 1, maxmem: 64 << 20 }, (e, k) => (e ? no(e) : ok(k))));
const same = (a, b) => crypto.timingSafeEqual(Buffer.from(sha(a)), Buffer.from(sha(b)));

/**
 * The panel, at /panel/. [key]: the relay's own, with which its password is made the first time. [web]: where the phones' page is, for its letters.
 * [lasting]: whether what is written to [dir] is still there after an update. [up]: whether this TV is there now.
 */
function createPanel(customers, { dir, key, web, version = '', lasting = true, up = () => false }) {
  const page = path.join(__dirname, 'panel'), secret = path.join(dir, 'password.json'), stays = new Map();       // a cookie's hash → until when
  const usable = String(key || '').length >= 12;                    // an open relay asks for none, and may have a short one
  let working = 0;
  const password = () => read(secret, null);
  /** Slow by intent, so only a few at a time. null: too many now. */
  async function fits(given, is) {
    if (working >= 2) return null;
    working++; try { return crypto.timingSafeEqual(await slow(given, is.salt), Buffer.from(is.hash, 'hex')); } finally { working--; }
  }
  async function set(given) { const salt = crypto.randomBytes(16).toString('hex'); write(secret, { salt, hash: (await slow(given, salt)).toString('hex') }); stays.clear(); }
  const mine = (req) => sha((req.headers.cookie || '').split(/; */).find((c) => c.startsWith(COOKIE + '='))?.slice(COOKIE.length + 1) || '');
  // where the password was taken away, who came in with it is out too
  const inside = (req) => stays.get(mine(req)) > Date.now() && !!password();
  function enter() {
    for (const [k, till] of stays) if (till <= Date.now() || stays.size > 50) stays.delete(k);
    const t = crypto.randomBytes(32).toString('hex'); stays.set(sha(t), Date.now() + STAY);
    return { 'Set-Cookie': `${COOKIE}=${t}; Path=/; Max-Age=${STAY / 1000}; HttpOnly; Secure; SameSite=Strict` };
  }

  /** [tools]: the relay's own ways to answer, to read, and to count who guesses. */
  return async function serve(req, res, what, { send, body, whose, tired, wrong }) {
    const json = (status, o, more) => send(res, status, 'application/json; charset=utf-8', JSON.stringify(o), { ...RULES, ...more });
    if (!what.startsWith('api/')) {
      const file = what || 'index.html', from = /^vazirmatn_\d00\.ttf$/.test(file) ? web : ['index.html', 'panel.js', 'panel.css'].includes(file) ? page : null;
      if (!from || req.method !== 'GET') return send(res, 404, 'text/plain', 'not found', RULES);
      return send(res, 200, TYPES[file.split('.').pop()], fs.readFileSync(path.join(from, file)), { ...RULES, 'Cache-Control': from === web ? 'max-age=604800' : 'no-cache' });
    }
    const name = what.slice(4);
    if (req.method === 'GET' && name === 'me') return json(200, { ready: !!password(), in: inside(req), lasting, version: inside(req) ? version : '', usable });
    if (req.method === 'GET' && name === 'list') return inside(req) ? json(200, { all: customers.all().map((c) => ({ ...c, boxes: c.boxes.map((b) => ({ ...b, up: up(b.id) })) })) }) : json(401, {});
    // a form of another site can bring neither this header nor the cookie
    if (req.method !== 'POST' || req.headers['x-panel'] !== '1') return json(404, {});
    let o; try { o = JSON.parse((await body(4096)).toString('utf8')); } catch (e) { return json(e.status || 400, { error: 'bad' }); }
    if (!o || typeof o !== 'object') return json(400, { error: 'bad' });

    const guess = 'panel ' + (whose || 'unseen'), most = whose ? 10 : 50, long = (p) => typeof p === 'string' && p.length >= SHORT && p.length <= 200;
    if (['start', 'in', 'password'].includes(name)) {
      if (name === 'password' && !inside(req)) return json(401, {});
      if (tired(guess, most)) return json(429, { error: 'wait' });
      const is = password();
      if (name === 'start') {
        if (is || !usable || !lasting) return json(409, { error: 'ready' });
        if (!same(String(o.line || '').trim().split('#').pop().trim(), key)) { wrong(guess); return json(403, { error: 'line' }); }
        if (!long(o.password)) return json(400, { error: 'short' });
        await set(o.password); return json(200, {}, enter());
      }
      const fit = is && typeof o.old === 'string' && o.old.length <= 200 ? await fits(o.old, is) : false;
      if (fit === null) return json(503, { error: 'busy' });
      if (!fit) { wrong(guess); return json(403, { error: 'password' }); }
      if (name === 'in') return json(200, {}, enter());
      if (!long(o.password)) return json(400, { error: 'short' });
      await set(o.password); return json(200, {}, enter());
    }
    if (!inside(req)) return json(401, {});
    if (name === 'out') { stays.delete(mine(req)); return json(200, {}, { 'Set-Cookie': `${COOKIE}=; Path=/; Max-Age=0; HttpOnly; Secure; SameSite=Strict` }); }
    const id = String(o.id || '');
    let done;
    // what is not on the disk is gone with the next start: the owner is to know now, and not a customer then
    try { done = name === 'add' ? customers.add(o) : name === 'change' ? customers.change(id, o) : name === 'anew' ? customers.anew(id) : name === 'free' ? customers.free(id, String(o.box || '')) : name === 'remove' ? customers.remove(id) : 'bad'; }
    catch (e) { console.error('customers.json: ' + e.message); return json(500, { error: 'save' }); }
    return typeof done === 'string' ? json(400, { error: done }) : json(200, { id: done.id });
  };
}

/** Whether a folder outlives this program's container: in one, that is only what lies on a volume of its own, and not one in memory. */
function lasts(dir, root = '/') {
  fs.mkdirSync(dir, { recursive: true });
  if (!fs.existsSync(path.join(root, '.dockerenv')) && !fs.existsSync(path.join(root, 'run/.containerenv'))) return true;
  let mounts; try { mounts = fs.readFileSync(path.join(root, 'proc/self/mountinfo'), 'utf8').split('\n'); } catch { return fs.statSync(dir).dev !== fs.statSync(root).dev; }
  // 36 35 98:0 /mnt1 /mnt2 rw,noatime master:1 - ext3 /dev/root rw — where it is mounted stands fifth, and its kind after the dash
  const real = fs.realpathSync(dir), over = mounts.map((l) => ({ at: l.split(' ')[4]?.replaceAll('\\040', ' '), kind: / - (\S+)/.exec(l)?.[1] })).filter(({ at }) => at && (at === '/' || real === at || real.startsWith(at + '/')));
  const last = over.sort((a, b) => b.at.length - a.at.length)[0];
  return !!last && last.at !== '/' && last.kind !== 'tmpfs';
}
module.exports = { createCustomers, createPanel, lasts, fit };
