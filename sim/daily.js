'use strict';
// «سر ساعت، خودش» of the pretend box (docs/api.md; Daily.kt is the real one): what comes onto the TV by itself at its hour, asked about
// first, and the family's photos with a clock while nobody does anything.
const crypto = require('crypto');
const MOST = 12, KINDS = ['live', 'tube', 'video', 'film', 'link', 'app', 'photos', 'sleep'], MINUTE = 6e4;

/** [tv]: { wall: its clock as «2026-12-30T20:30», plays: something does, covered: a message or the like is there, open: as a phone opens it }. */
module.exports = (box, now, tv) => {
  // [edits]: of the list alone, and not with what became of one, as Daily.kt has it
  // what a test makes otherwise. [wait]: ms that the question stands there; [off]: the box is off at the hour of what comes
  const v = { n: 1, edits: 1, after: 0, again: true, wait: 20000, off: false };
  let all = [], due = [], screen = null, opening = false, resting = false, still = Date.now(), alone = false;
  const refuse = (status, error) => ({ status, out: { error } }), OK = { status: 200, out: { ok: true } };
  const json = (p) => Object.fromEntries(['id', 'time', 'days', 'kind', 'value', 'label', 'on', 'went'].map((k) => [k, p[k]]));
  const byTime = () => [...all].sort((a, b) => a.time.localeCompare(b.time)).map(json);
  const went = (p, how, why = '') => { p.went = { at: now(), how, why }; v.n++; };
  /** What plays came by itself, and nobody has been seen since: the next one may take its place. */
  const plays = () => tv.plays() && !alone;
  async function open(p, byItself = false) {
    screen = null; opening = true;
    try { const r = p.kind !== 'sleep' ? await tv.open(p.kind, p.value) : (box.awake = false, { status: 200, out: {} }); went(p, r.status === 200 ? 'played' : 'failed', r.out.error || ''); alone = byItself && r.status === 200 && p.kind !== 'sleep'; } finally { opening = false; }
  }
  function press(what) { const p = screen?.p; if (!p) return; if (what === 'yes') return open(p); screen = null; went(p, 'no'); }
  const good = (p) => p && /^([01]\d|2[0-3]):[0-5]\d$/.test(p.time) && Array.isArray(p.days) && new Set(p.days).size === p.days.length && p.days.every((d) => Number.isInteger(d) && d >= 1 && d <= 7)
    && KINDS.includes(p.kind) && typeof p.value === 'string' && !!p.value === !['photos', 'sleep'].includes(p.kind) && (p.kind !== 'link' || /^https?:\/\/[^\s/]+\S*$/i.test(p.value)) && typeof p.label === 'string' && !!p.label.trim() && p.label.trim().length <= 60;
  /** Its last turn stays with it, unless it is another thing by now. */
  const made = (p, had) => ({ id: had?.id || crypto.randomBytes(4).toString('hex'), time: p.time, days: p.days.length === 7 ? [] : [...p.days].sort(), kind: p.kind, value: p.value, label: p.label.trim(), on: p.on !== false, went: had && had.kind === p.kind && had.value === p.value ? had.went : null, turn: had?.turn });
  const home = () => box.awake && !box.showing && !box.message && !box.code && !box.all && !box.field && !screen && !due.length && !opening && !tv.plays() && !tv.covered();

  setInterval(() => {
    const [date, time] = tv.wall().split('T'), day = new Date(date + 'T12:00Z').getUTCDay() || 7, t = now();
    for (const p of all) if (p.on && p.time === time && p.turn !== date + time && (!p.days.length || p.days.includes(day))) { p.turn = date + time; if (v.off) went(p, 'off'); else due.push({ p, at: t }); }
    due = due.filter((d) => all.includes(d.p)); if (screen && !all.includes(screen.p)) screen = null;
    if (screen && Date.now() >= screen.until) { const { p } = screen; if (plays() && p.kind !== 'sleep') { screen = null; went(p, 'stayed'); } else open(p, true); }
    // of two, the one whose hour came last; what was to come before it comes no more
    if (!screen && !opening && due.length > 1 && !tv.covered()) { const it = due.reduce((a, b) => (b.at > a.at ? b : a)); for (const d of due) if (d !== it) went(d.p, 'stayed'); due = [it]; }
    const next = !screen && !opening && due[0];
    if (next && !box.awake) { due.shift(); went(next.p, 'asleep'); }
    else if (next && t - next.at > 30 * MINUTE) { due.shift(); went(next.p, 'stayed'); }
    else if (next && !tv.covered()) { due.shift(); resting = false; screen = { p: next.p, at: 0, until: Date.now() + v.wait * (next.p.kind === 'sleep' ? 3 : 1) }; }
    if (!home()) { still = Date.now(); resting = false; } else if (v.after && box.photos.length && Date.now() - still >= v.after * MINUTE) resting = true;
  }, 200).unref();

  return {
    /** [put]: these stand there; [turn]: the hour of the one that is called this is now; [press]: yes or no, on the TV; [rest]: the photos come at once. */
    set({ put, turn, press: what, rest, ...o }) {
      Object.assign(v, o);
      if (put) { all = put.map((p) => ({ ...made({ days: [], kind: 'photos', value: '', ...p }), went: p.went || null })); due = []; screen = null; v.n++; v.edits++; }
      if (turn) due.push({ p: all.find((p) => p.label === turn), at: now() });
      if (what) press(what); if (rest !== undefined) { resting = !!rest; still = rest ? 0 : Date.now(); }
    },
    see: () => ({ ...v, resting, programs: byTime(), screen: screen && { id: screen.p.id, time: screen.p.time, label: screen.p.label, kind: screen.p.kind, at: screen.at, left: Math.max(0, Math.ceil((screen.until - Date.now()) / 1000)), plays: plays() } }),
    state: () => ({ daily: v.n }),
    /** A phone did something. */
    somebody() { alone = false; },
    /** A button of the TV's. True: it was for what is there of this. */
    key(k) {
      still = Date.now(); alone = false; if (resting) { resting = false; return true; }
      if (!screen || !['ok', 'back', 'home', 'left', 'right', 'up', 'down'].includes(k)) return false;
      if (k === 'left') screen.at = 1; else if (k === 'right') screen.at = 0; else if (k === 'ok') press((screen.p.kind === 'sleep') === !screen.at ? 'no' : 'yes'); else if (k === 'back' || k === 'home') press('no');
      return true;
    },
    async answer(what, o) {
      switch (what) {
        case 'GET /api/daily': return { status: 200, out: { now: now(), n: v.edits, programs: byTime(), rest: { after: v.after, photos: box.photos.length }, ...(v.again !== null && { again: v.again }) } };
        case 'POST /api/daily': {
          if (o.n != null && o.n !== v.edits) return { status: 409, out: { error: 'یک گوشی دیگر همین حالا این فهرست را عوض کرد. دوباره بزن.', n: v.edits, changed: true } };
          if (!Array.isArray(o.programs) || o.programs.length > MOST || !o.programs.every(good)) return refuse(409, 'هر برنامه ساعت و اسم و چیزی برای پخش می‌خواهد، حداکثر 12 تا');
          const had = (p) => all.find((x) => x.id === p.id); all = o.programs.filter((p) => !p.id || had(p)).map((p) => made(p, had(p))); v.n++; v.edits++; return OK;
        }
        case 'POST /api/daily/now': {
          const p = all.find((x) => x.id === o.id); if (!p) return refuse(404, 'این برنامه دیگر نیست');
          await open(p); return p.went.how === 'played' ? OK : refuse(409, p.went.why);
        }
        case 'POST /api/daily/again': if (v.again === null) return null; v.again = !!o.on; v.n++; return OK;
        case 'POST /api/daily/rest': if (!Number.isInteger(o.after) || o.after < 0 || o.after > 60) return refuse(400, 'درخواست خوانا نبود'); v.after = o.after; still = Date.now(); v.n++; return OK;
      }
      return null;
    }
  };
};
