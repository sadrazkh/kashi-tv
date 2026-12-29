'use strict';
// Putting the files of the pretend box in order (docs/api.md, «فایل‌ها»). They are those of sim/server.js: a folder is an object, a file its size.
const crypto = require('crypto');
const DAY = 864e5, FLASH = '1A2B-3C4D', PIECE = 4 * 1024 * 1024, later = (ms) => new Promise((r) => setTimeout(r, ms));

module.exports = (box, { shelf, placeList, inside, kindOf }) => {
  /** [ages]: when a file was last changed; [bytes]: what of one that came from a phone; [speed]: of a copy, in bytes a second. [wait]: ms before each answer. */
  let n = 1, job = null, turn = 0, bin = [], parcels = {};
  const conf = { speed: 2e9, wait: 0, bad: '' }, ages = new Map(), bytes = new Map();
  const OK = { status: 200, out: { ok: true } }, no = (error, status = 409) => ({ status, out: { error } }), READ = 'این اندروید نمی‌گذارد برنامه‌ها چیزی را روی فلش عوض کنند.';
  const place = (id) => placeList().find((p) => p.id === id), isDir = (x) => !!x && typeof x === 'object', join = (...a) => a.filter(Boolean).join('/');
  const cut = (path) => { const a = String(path).split('/'); return [a.slice(0, -1).join('/'), a.at(-1)]; };
  const weigh = (x) => (isDir(x) ? Object.values(x).reduce((s, y) => s + weigh(y), 0) : x || 0);
  const age = (id, path) => ages.get(id + '/' + path) ?? Date.UTC(2026, 11, 1) - [...path].reduce((s, c) => s + c.charCodeAt(0), 0) * 36e5;
  const entry = (id, dir, name) => { const x = inside(id, dir)[name], path = join(dir, name); return { name, path, dir: isDir(x), kind: isDir(x) ? 'folder' : kindOf(name), size: isDir(x) ? 0 : x, at: age(id, path), n: isDir(x) ? Object.keys(x).length : null }; };
  const clean = (name) => String(name || '').replace(/[\\/:*?"<>|]/g, ' ').replace(/\s+/g, ' ').replace(/^[ .]+|[ .]+$/g, '');
  const taken = (dir, name, but) => Object.keys(dir).some((k) => k.toLowerCase() === name.toLowerCase() && k !== but);
  function free(dir, name) { if (!taken(dir, name)) return name; const [, stem, end] = /^(.*?)(\.[^.]*)?$/.exec(name); let i = 2; while (taken(dir, `${stem} (${i})${end || ''}`)) i++; return `${stem} (${i})${end || ''}`; }
  /** The folder a thing is in and its name there; or what is in the way. */
  function thing(id, path) { const [dir, name] = cut(path), d = inside(id, dir); return isDir(d) && name && Object.hasOwn(d, name) ? { d, name, x: d[name] } : null; }
  const busy = (id, path) => shelf.playing?.file === id + '/' + path;
  const wrongName = (d, name, but) => (!name ? no('این اسم نمی‌شود. با حرف یا عدد بنویس.') : taken(d, name, but) ? no(`«\u2068${name}\u2069» این‌جا هست. اسم دیگری بنویس.`) : null);

  async function carry(o, mine) {
    const things = o.paths.map((p) => ({ p, ...thing(o.place, p) })), all = things.reduce((s, t) => s + weigh(t.x), 0), here = o.place === o.to && !o.copy;
    Object.assign(job, { total: here ? 0 : all });
    for (const t of things) {
      job.name = t.name;
      for (const size = weigh(t.x), from = job.done; !here && job.done < from + size;) {
        await later(100); if (mine !== turn) return;
        if (!place(o.to) || !place(o.place)) { job.said = 'فلش جدا شد. چیزی گم نشده؛ آنچه نرسیده سر جای خودش است.'; n++; return; }
        job.done = Math.min(from + size, job.done + conf.speed / 10);
      }
      const into = inside(o.to, o.into || ''), name = free(into, t.name); into[name] = o.copy ? structuredClone(t.x) : t.x; if (!o.copy) delete t.d[t.name];
      ages.set(o.to + '/' + join(o.into, name), age(o.place, t.p));
    }
    job = null; n++;
  }

  return {
    state: () => ({ n: n * 10 + (box.flash === 'read' ? 4 : box.flash ? 1 : 0) + (box.may ? 2 : 0), job: job && (({ copy, name, done, total, to, said }) => ({ copy, name, done, total, to, said }))(job) }),
    /** [fill]: more files, by their place; [job]: one that is there already, as after a power cut. */
    set(o) { if (o.anew) { turn++; job = null; bin = []; parcels = {}; } const { anew, job: j, fill, ...rest } = o; for (const [k, v] of Object.entries(fill || {})) Object.assign(shelf[k], v); Object.assign(conf, rest); if (j !== undefined) { turn++; job = j; } if (Object.keys(o).some((k) => !['wait', 'speed'].includes(k))) n++; },
    see: () => ({ box: shelf.box, flash: shelf.flash, bin: bin.map((x) => x.id), job, bytes: Object.fromEntries([...bytes].map(([k, b]) => [k, crypto.createHash('md5').update(b).digest('hex')])) }),
    throwAway(id, path) {
      const t = thing(id, path); if (!t) return no('این فایل دیگر نیست', 404);
      if (!place(id).write) return no(READ);
      bin.unshift({ id: crypto.randomBytes(6).toString('hex'), name: t.name, place: id, from: path, dir: isDir(t.x), size: weigh(t.x), at: Date.now() + box.slow, x: t.x }); delete t.d[t.name]; n++; return OK;
    },
    async answer(what, q, o, body) {
      const id = o.place ?? q.get('place'), path = o.path ?? q.get('path') ?? '', p = place(id);
      if (!/ \/api\/files\/(list|find|folder|name|move|stop|throw|bin|back|empty|new|piece|take)$/.test(what)) return null;
      if (conf.wait) await later(conf.wait);
      if (!box.may) return no('کاشی هنوز اجازه‌ی دیدن فایل‌ها را ندارد');
      if (conf.bad) return no(conf.bad);
      const away = !p && no('این فلش دیگر وصل نیست'), shut = p && !p.write && no(READ);
      switch (what.split('/').pop()) {
        case 'list': { if (away) return away; const d = inside(id, path); return isDir(d) ? { status: 200, out: { path, write: p.write, free: p.free, total: p.total, entries: Object.keys(d).map((k) => entry(id, path, k)) } } : no('این پوشه دیگر نیست'); }
        case 'find': {
          if (away) return away;
          await later(400); const words = q.get('q').toLowerCase().split(/\s+/), all = [], look = (dir) => { for (const k of Object.keys(inside(id, dir))) { if (words.every((w) => k.toLowerCase().includes(w))) all.push(entry(id, dir, k)); if (isDir(inside(id, dir)[k])) look(join(dir, k)); } };
          look(''); return { status: 200, out: { entries: all.slice(0, 100), more: all.length > 100 } };
        }
        case 'folder': { if (away || shut) return away || shut; const d = inside(id, path), name = clean(o.name); if (!isDir(d)) return no('این پوشه دیگر نیست'); const w = wrongName(d, name); if (w) return w; d[name] = {}; ages.set(id + '/' + join(path, name), Date.now()); n++; return OK; }
        case 'name': {
          if (away || shut) return away || shut;
          const t = thing(id, path), name = clean(o.name); if (!t) return no('این فایل دیگر نیست');
          if (busy(id, path)) return no(`«\u2068${t.name}\u2069» همین حالا روی تلویزیون پخش می‌شود. اول آن را ببند.`);
          const w = wrongName(t.d, name, t.name); if (w) return w;
          delete t.d[t.name]; t.d[name] = t.x; ages.set(id + '/' + join(cut(path)[0], name), age(id, path)); n++; return OK;
        }
        case 'move': {
          const to = place(o.to), dir = to && inside(o.to, o.into || '');
          if (away || !to) return no('این فلش دیگر وصل نیست'); if (!to.write || (!o.copy && !p.write)) return no(READ);
          if (job && !job.said) return no('یک کار دیگر هنوز تمام نشده. صبر کن، یا نگهش دار.');
          if (!isDir(dir)) return no('این پوشه دیگر نیست'); if (!o.paths?.length) return no('چیزی انتخاب نشده', 400);
          for (const x of o.paths) {
            if (!thing(id, x)) return no('این فایل دیگر نیست');
            if (id === o.to && `${o.into}/`.startsWith(x + '/')) return no('پوشه را نمی‌شود توی خودش گذاشت');
            if (id === o.to && !o.copy && cut(x)[0] === (o.into || '')) return no(`«\u2068${cut(x)[1]}\u2069» همین حالا همین‌جاست`);
          }
          const all = o.paths.reduce((s, x) => s + weigh(thing(id, x).x), 0);
          if ((id !== o.to || o.copy) && all > to.free) return no(`جا نیست: این ${Math.round(all / 1e9)} گیگ است و ${Math.round(to.free / 1e9)} گیگ جای خالی هست. ${bin.length ? 'سطل را در «فایل‌ها» خالی کن، یا چیزی را پاک کن.' : 'اول چیزی را پاک کن.'}`);
          job = { copy: !!o.copy, name: cut(o.paths[0])[1], done: 0, total: 0, to: o.to, said: '' }; carry(o, ++turn); await later(150); return OK;
        }
        case 'stop': turn++; job = null; n++; return OK;
        case 'throw': if (away || shut) return away || shut; for (const x of o.paths || []) if (busy(id, x)) return no(`«\u2068${cut(x)[1]}\u2069» همین حالا روی تلویزیون پخش می‌شود. اول آن را ببند.`); for (const x of o.paths || []) { const r = this.throwAway(id, x); if (r !== OK) return r; } return OK;
        case 'bin': return { status: 200, out: { bin: bin.filter((x) => place(x.place)).map(({ x, ...r }) => ({ ...r, until: r.at + 7 * DAY })) } };
        case 'back': {
          const all = bin.filter((x) => (o.ids || []).includes(x.id)); if (!all.length) return no('این دیگر در سطل نیست');
          for (const x of all) { let d = inside(x.place, ''); for (const k of cut(x.from)[0].split('/').filter(Boolean)) d = d[k] ||= {}; d[free(d, x.name)] = x.x; bin = bin.filter((y) => y !== x); } n++; return OK;
        }
        case 'empty': bin = o.all ? [] : bin.filter((x) => !(o.ids || []).includes(x.id)); n++; return OK;
        case 'new': {
          if (away || shut) return away || shut;
          const name = clean(o.name), key = `${id}-${crypto.createHash('md5').update(join(path, name) + o.size).digest('hex').slice(0, 16)}`;
          if (!name || !(o.size > 0)) return no('این فایل خالی است', 400); if (o.size > p.free) return no('جا نیست. اول چیزی را پاک کن.');
          if (!parcels[key] || parcels[key].got === o.size) parcels[key] = { id, path, name, size: o.size, got: 0, all: [] };
          return { status: 200, out: { id: key, got: parcels[key].got } };
        }
        case 'piece': {
          const x = parcels[q.get('id')]; if (!x) return no('این فایل دیگر نیست'); if (body.length > PIECE) return no('too large', 413); if (!place(x.id)) return no('فلش جدا شد');
          if (Number(q.get('at')) === x.got && x.got < x.size) { x.got += body.length; x.all.push(body); if (x.got === x.size) { let d = inside(x.id, ''); for (const k of x.path.split('/').filter(Boolean)) d = d[k] ||= {}; const name = free(d, x.name); d[name] = x.size; bytes.set(name, Buffer.concat(x.all)); ages.set(x.id + '/' + join(x.path, name), Date.now()); x.all = []; n++; } }
          return { status: 200, out: { got: x.got } };
        }
        case 'take': {
          const t = thing(id, path), from = Number(q.get('at')); if (!t || isDir(t.x)) return no('این فایل دیگر نیست', 404);
          const b = bytes.get(t.name); return { status: 200, type: 'application/octet-stream', raw: b ? b.subarray(from, from + (1 << 20)) : Buffer.alloc(Math.max(0, Math.min(1 << 20, t.x - from)), t.name.charCodeAt(0)) };
        }
      }
    }
  };
};
