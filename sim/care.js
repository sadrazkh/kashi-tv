'use strict';
// The pretend box looked after from afar (docs/api.md, «مراقبت از دور»): what went wrong with it, the phones that are to hear of
// it, and a start anew. No news leaves the simulator: what a phone gave is only looked at as the box would, and kept in memory.
const crypto = require('crypto');
const later = (ms) => new Promise((r) => setTimeout(r, ms)), bytes = (s) => Buffer.from(String(s || ''), 'base64url');
const NOT_YET = 'باکس هنوز اجازه‌ی این کار را ندارد', DEAD = 'سرویس اعلان گوشی این را نگرفت. کمی بعد دوباره امتحان کن.';
/** The same as the box has it, and the relay: no other address is knocked at. */
const PUSH = /^(fcm\.googleapis\.com|updates\.push\.services\.mozilla\.com|([a-z0-9-]+\.)+(push\.apple\.com|notify\.windows\.com))$/;
const HOUR = 36e5;

module.exports = (box, now) => {
  const yesterday = (h, m) => new Date(now() - 24 * HOUR).setHours(h, m, 0, 0);
  // what a test makes otherwise. [leave], [down]: ms until it goes and until it is back; [dead]: the phone's push service takes nothing
  const v = { n: 1, restart: null, sleep: null, watch: null, leave: 2000, down: 4000, slow: 300, dead: false, since: Math.min(Date.now() - 6e5, yesterday(21, 40) + 190 * 6e4), news: [
    { id: 'c3', what: 'dark', at: yesterday(21, 40), ms: 190 * 6e4, by: '' }, { id: 'c2', what: 'restart', at: yesterday(11, 5) - 24 * HOUR, ms: 7e4, by: 'صدرا' }, { id: 'c1', what: 'vpn', at: yesterday(18, 20) - 72 * HOUR, ms: 25 * 6e4, by: '' }] };
  const push = new Map(), given = []; let gone = false, going = false;
  const may = (what) => v[what] ?? box.setup, refuse = (error, status = 409) => ({ status, out: { error } }), OK = { status: 200, out: { ok: true } };
  const happened = (what, more) => { v.news = [{ id: crypto.randomBytes(4).toString('hex'), what, at: now(), ms: null, by: '', ...more }, ...v.news].slice(0, 50); v.n++; };
  /** What the box would find wrong with it, or ''. */
  function wrong(o) {
    let at; try { at = new URL(o.endpoint); } catch { return 'endpoint'; }
    if (at.protocol !== 'https:' || !PUSH.test(at.hostname)) return 'endpoint';
    if (bytes(o.p256dh).length !== 65 || bytes(o.auth).length !== 16) return 'keys';
    const mine = crypto.createECDH('prime256v1'); try { mine.setPrivateKey(bytes(o.d)); } catch { return 'd'; }
    if (bytes(o.d).length !== 32 || !mine.getPublicKey().equals(bytes(o.pub))) return 'pub';
    return !/^https?:\/\/[^/]+$/.test(o.sub) ? 'sub' : !o.name ? 'name' : !/^[0-9a-f]{8}$/.test(o.tv) ? 'tv' : '';
  }
  return {
    set({ happens, ...o }) { Object.assign(v, o); if (o.news) v.n++; if (happens) happened(happens.what, happens); if (o.forget) push.clear(); },
    /** [given]: all that phones gave, one after another; a test looks into it. */
    see: () => ({ ...v, gone, awake: box.awake, push: Object.fromEntries(push), given }),
    state: () => ({ awake: box.awake, care: { n: v.n, restart: may('restart'), sleep: may('sleep') } }),
    /** It starts anew: no phone, and no relay, gets a word out of it. */
    gone: () => gone,
    async answer(what, o, me, lang) {
      switch (what) {
        case 'GET /api/care': return { status: 200, out: { now: now(), up: Date.now() - v.since, news: v.news, push: push.has(me.id), watch: v.watch || (!box.relay ? 'none' : box.relayUp ? 'on' : 'lost') } };
        case 'POST /api/care/push': {
          given.push({ ...o, lang, by: me.name });
          if (!o.endpoint) { push.delete(me.id); return OK; }
          const bad = wrong(o); if (bad) { console.error('sim/care.js: this is no subscription: ' + bad); return refuse('درخواست خوانا نبود', 400); }
          await later(v.slow); if (v.dead) return refuse(DEAD);
          push.set(me.id, { ...o, lang }); return OK;
        }
        case 'POST /api/care/restart': {
          if (!may('restart')) return refuse(NOT_YET); if (going) return OK;
          going = true; const at = now(), by = me.name;
          setTimeout(async () => { gone = true; await later(v.down); box.showing = box.message = box.media = null; box.awake = true; v.since = Date.now(); happened('restart', { at, ms: now() - at, by }); gone = going = false; }, v.leave);
          return OK;
        }
        case 'POST /api/care/close': if (!may('restart')) return refuse(NOT_YET); if (!box.apps.some((a) => a.pkg === o.pkg)) return refuse('این برنامه روی تلویزیون نصب نیست'); v.closed = o.pkg; box.showing = box.media = null; return OK;
        case 'POST /api/power': if (!may('sleep')) return refuse(NOT_YET); box.awake = !!o.on; return OK;
      }
      return null;
    }
  };
};
