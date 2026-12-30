'use strict';
// The voice and video messages of the pretend box (docs/api.md, «پیام صوتی و تصویری»; VoiceMail.kt is the real one): they stay on it
// until «دیدم», and come onto the TV by themselves, one after another. The TV itself plays them in sim/tv.html.
const crypto = require('crypto');
const PIECE = 4 * 1024 * 1024, KEPT = 30, DAYS = 30 * 864e5;
const UNREAD = 'درخواست خوانا نبود', EMPTY = 'این پیام خالی است', GONE = 'این پیام دیگر روی باکس نیست', FULL = 'جا برای این پیام نیست. یکی از پیام‌های ندیده را پاک کن.', MANY = '۲۰ پیام هنوز دیده نشده. صبر کن تا دیده شوند، یا یکی را پاک کن.';
const OFF = 'تلویزیون خاموش است. روشن که شد خودش می‌آید.', MAY_NOT = 'هنوز راهی به روی تلویزیون ندارد. در «بیشتر»، «دسترسی‌ها» را ببین. تا آن وقت، هر بار که تلویزیون به خانه برود می‌آید.';

module.exports = (box, now) => {
  // what a test makes otherwise. [most], [room]: bytes; [soon]: ms from the last piece to the TV; [off], [may]: why nothing comes onto it;
  // [cannot]: this box plays none of them; [rests]: ms after which the half of one is let go of
  const v = { n: 1, most: 2e8, room: 5e8, soon: 1500, off: false, may: true, cannot: false, rests: 36e5 };
  let all = [];
  const changed = () => { v.n++; }, refuse = (status, error) => ({ status, out: { error } }), OK = { status: 200, out: { ok: true } };
  const on = () => all.find((m) => m.state === 'there'), done = (m) => m.state === 'seen' || m.state === 'broken', drop = (m) => { all = all.filter((x) => x !== m); changed(); };
  const why = () => (v.off || !box.awake ? OFF : !v.may ? MAY_NOT : '');
  function seen() { const m = on(); if (m) { m.state = 'seen'; m.seen = now(); changed(); } return !!m; }
  const digits = (n) => String(n).replace(/\d/g, (d) => '۰۱۲۳۴۵۶۷۸۹'[d]);
  /** Those that were seen make room, the oldest first; one that was not never does. */
  function fits(size) {
    for (;;) {
      if (all.length < KEPT && all.reduce((n, m) => n + m.size, 0) + size <= v.room) return true;
      const old = all.filter(done).sort((a, b) => a.at - b.at)[0]; if (!old) return false; drop(old);
    }
  }
  setInterval(() => {
    const t = Date.now();
    for (const m of all) if ((m.state === 'coming' && t - m.last > v.rests) || now() - m.at > DAYS) drop(m);
    if (why() || on() || box.message) return;
    const m = all.filter((x) => x.state === 'waiting').sort((a, b) => a.due - b.due)[0]; if (!m || t - m.last < v.soon) return;
    if (v.cannot) m.state = 'broken'; else { m.state = 'there'; m.shown = now(); box.showing = null; }
    changed();
  }, 100).unref();

  return {
    /** [pressed]: somebody presses «دیدم»; [breaks]: the one on the TV cannot be played after all; [put]: these stand there, of the first phone unless they say of whom. */
    set({ pressed, breaks, put, ...o }) {
      Object.assign(v, o); if (pressed) seen(); if (breaks && on()) { on().state = 'broken'; changed(); }
      if (put) { all = put.map((m) => ({ id: crypto.randomBytes(8).toString('hex'), by: box.phones[0]?.id, from: box.phones[0]?.name, kind: 'sound', at: now(), seconds: 0, size: 1000, got: m.size ?? 1000, state: 'waiting', shown: 0, seen: 0, last: Date.now(), due: now(), parts: [], ...m })); changed(); }
    },
    /** [head]: how the file begins, by which a test knows what it is. */
    see: () => ({ ...v, why: why(), on: on()?.id || '', all: all.map(({ parts, ...m }) => ({ ...m, head: Buffer.concat(parts.slice(0, 1)).subarray(0, 16).toString('latin1'), sum: crypto.createHash('md5').update(Buffer.concat(parts)).digest('hex') })) }),
    state: () => ({ voice: v.n }), seen,
    /** What the TV plays: for sim/tv.html, and no phone is ever given it. */
    file: (id) => { const m = all.find((x) => x.id === id); return m && { type: m.parts[0]?.subarray(4, 8).toString('latin1') === 'ftyp' ? 'video/mp4' : 'video/webm', raw: Buffer.concat(m.parts) }; },
    answer(what, q, o, body, me) {
      const mine = (id) => all.find((m) => m.id === id && m.by === me.id);
      switch (what) {
        case 'GET /api/voice': return { status: 200, out: { now: now(), most: v.most, why: all.some((m) => m.by === me.id && m.state === 'waiting') ? why() : '', messages: all.filter((m) => m.by === me.id).sort((a, b) => b.at - a.at).map((m) => Object.fromEntries(['id', 'kind', 'at', 'seconds', 'size', 'got', 'state', 'shown', 'seen', ...(m.kind === 'text' ? ['text'] : [])].map((k) => [k, m[k]]))) } };
        case 'POST /api/voice/new': {
          // a written one is there at once
          if (o.kind === 'text' && !box.noCalls) {
            const text = String(o.text || '').trim().slice(0, 300); if (!text) return refuse(400, UNREAD);
            if (all.filter((m) => !done(m)).length >= KEPT) return refuse(409, MANY); if (!fits(0)) return refuse(409, FULL);
            const m = { id: crypto.randomBytes(8).toString('hex'), by: me.id, from: me.name, kind: 'text', text, at: now(), seconds: 0, size: 0, got: 0, state: 'waiting', shown: 0, seen: 0, last: Date.now(), due: now(), parts: [] };
            all.push(m); changed(); return { status: 200, out: { id: m.id, got: 0 } };
          }
          if (!['sound', 'video'].includes(o.kind) || !Number.isSafeInteger(o.size) || !Number.isSafeInteger(o.seconds) || o.seconds < 0) return refuse(400, UNREAD);
          if (o.size <= 0) return refuse(400, EMPTY);
          if (o.size > v.most) return refuse(409, `این پیام خیلی بزرگ است (${digits(Math.round(o.size / 1e6))} مگابایت). تا ${digits(Math.round(v.most / 1e6))} مگابایت می‌شود؛ کوتاه‌ترش کن.`);
          if (all.filter((m) => !done(m)).length >= KEPT) return refuse(409, MANY);
          if (!fits(o.size)) return refuse(409, FULL);
          const m = { id: crypto.randomBytes(8).toString('hex'), by: me.id, from: me.name, kind: o.kind, at: now(), seconds: o.seconds, size: o.size, got: 0, state: 'coming', shown: 0, seen: 0, last: Date.now(), due: 0, parts: [] };
          all.push(m); changed(); return { status: 200, out: { id: m.id, got: 0 } };
        }
        case 'POST /api/voice/piece': {
          if (body.length > PIECE) return refuse(413, 'too large');
          if (!/^\d+$/.test(q.get('at') || '')) return refuse(400, UNREAD);
          const m = mine(q.get('id')); if (!m) return refuse(409, GONE);
          if (m.state !== 'coming' || Number(q.get('at')) !== m.got || !body.length) return { status: 200, out: { got: m.got } };
          if (m.got + body.length > m.size) return refuse(409, 'این پیام عوض شده. دوباره بفرست.');
          m.parts.push(body); m.got += body.length; m.last = Date.now(); changed(); if (m.got === m.size) { m.state = 'waiting'; m.due = now(); }
          return { status: 200, out: { got: m.got } };
        }
        case 'POST /api/voice/again': {
          const m = mine(o.id); if (!m) return refuse(409, GONE); if (m.state === 'coming') return refuse(409, 'این پیام هنوز کامل نرسیده');
          Object.assign(m, { state: 'waiting', shown: 0, seen: 0, last: Date.now(), due: now() }); changed(); return OK;
        }
        case 'POST /api/voice/remove': { const m = mine(o.id); if (!m) return refuse(409, GONE); drop(m); return OK; }
      }
      return null;
    }
  };
};
