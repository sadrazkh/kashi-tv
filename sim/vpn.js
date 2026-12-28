'use strict';
// The VPN's servers of the pretend box (docs/api.md, «فیلترشکن»). Names and all else are made up.
const GB = 1e9, DAY = 864e5, later = (ms) => new Promise((r) => setTimeout(r, ms));

/** [kind]: «dead» never connects, «mute» connects and carries nothing. */
const one = (id, name, country, sub = '', ms = null, kind = '') => ({ id, name, country, sub, ms, kind });
const begin = () => ({
  servers: [one('s1', 'آلمان ۱', 'DE', 'a'), one('s2', 'آلمان ۲', 'DE', 'a'), one('s3', 'هلند ۱', 'NL', 'a'), one('s4', 'فرانسه', 'FR', 'a', null, 'mute'), one('s5', 'ترکیه ۳', 'TR', 'a', null, 'dead'),
    one('s6', 'London VIP 10G | گیمینگ و استریم، بی‌قطعی', 'GB', 'b'), one('s7', 'Frankfurt', 'DE', 'b'), one('s8', 'سرور ۸', ''), one('s9', 'فنلاند', 'FI')],
  subs: [{ id: 'a', name: 'اشتراک خانه', used: 58 * GB, total: 100 * GB, until: Date.now() + 12.5 * DAY, at: Date.now() - 36e5, failed: false }, { id: 'b', name: 'Backup', used: 0, total: 0, until: 0, at: Date.now() - 9 * DAY, failed: true }],
  chosen: 's2', last: 's6', favs: [], self: false, trying: null, finding: null, busy: false, said: '', n: 1, since: Date.now() - 3 * 36e5 - 6e5, works: true,
  wait: 30, pace: 120, fetch: 900, bad: false          // what a test makes shorter, or worse: seconds of a trial, ms for each server measured, for a subscription, and whether that fails
});

module.exports = (box) => {
  let v = begin(), turn = 0;
  const name = (id) => `«${v.servers.find((s) => s.id === id)?.name}»`, brief = (id) => { const s = v.servers.find((x) => x.id === id); return s ? { id, name: s.name, country: s.country } : null; };
  const connect = (id) => { const s = v.servers.find((x) => x.id === id); v.chosen = id; v.works = null; v.since = 0; Object.assign(box.vpn, { label: s.name, config: true, state: 'connecting', wanted: true }); };
  const up = () => { const s = v.servers.find((x) => x.id === v.chosen); if (!s || s.kind === 'dead') return; box.vpn.state = 'connected'; v.since ||= Date.now(); v.works = s.kind !== 'mute'; };
  async function choose(id, found) {
    const mine = ++turn, back = v.trying ? v.trying.back : v.chosen;
    v.said = ''; v.trying = { id, back, end: Date.now() + v.wait * 1000 }; connect(id);
    await later(1000); if (mine !== turn) return; up();
    if (v.works) { if (back && back !== id) v.last = back; v.said = found ? `${name(id)} از همه سریع‌تر بود. به آن وصل شدم.` : `به ${name(id)} وصل شدم.`; v.trying = null; v.n++; return; }
    await later(v.trying.end - Date.now()); if (mine !== turn) return;
    v.servers.find((s) => s.id === id).ms = -1; v.trying = null; v.n++;
    if (!back || back === id) { v.said = `${name(id)} جواب نداد. سرور دیگری را انتخاب کن.`; return; }
    v.said = `${name(id)} جواب نداد. به ${name(back)} برگشتم.`; connect(back); await later(600); if (mine === turn) up();
  }
  /** [of]: only among these; [only]: measured, and nothing is chosen. */
  async function fastest(of, only) {
    const these = v.servers.filter((s) => !of || of.includes(s.id)), mine = ++turn; v.said = ''; v.trying = null; v.finding = { done: 0, of: these.length, only };
    for (const s of these) { const i = v.servers.indexOf(s); await later(v.pace); if (mine !== turn) return; s.ms = s.kind === 'dead' ? -1 : 60 + (i * 137) % 700; v.finding.done++; }
    await later(1300); if (mine !== turn) return;          // the box tries the quickest few for real
    v.finding = null; v.n++;
    const best = these.filter((s) => s.ms >= 0 && !s.kind).sort((a, b) => a.ms - b.ms)[0];
    if (!best) v.said = 'هیچ‌کدام از سرورها جواب نداد. چیزی عوض نشد.'; else if (best.id === v.chosen) v.said = `همین ${name(best.id)} از همه سریع‌تر است.`; else if (only) v.said = `از این‌ها ${name(best.id)} از همه سریع‌تر است. رویش بزن تا وصل شود.`; else choose(best.id, true);
  }
  async function fetchSub(sub) {
    v.busy = true; v.said = ''; await later(v.fetch); v.busy = false; v.n++;
    const x = v.subs.find((s) => s.id === sub); if (!x) return;
    x.failed = v.bad;
    if (v.bad) { v.said = `اشتراک «${x.name}» تازه نشد. همان سرورهای قبلی ماند.`; return; }
    if (!v.servers.some((s) => s.sub === sub)) v.servers.push(one(sub + '1', 'سوئد ۱', 'SE', sub), one(sub + '2', 'سوئد ۲', 'SE', sub));
    if (!v.chosen) connect(v.servers[0].id), box.vpn.wanted = false, box.vpn.state = 'disconnected';
    x.at = Date.now(); v.said = `اشتراک «${x.name}» تازه شد: ${v.servers.filter((s) => s.sub === sub).length} سرور.`;
  }
  const OK = { status: 200, out: { ok: true } }, no = (error, status = 409) => ({ status, out: { error } });
  return {
    /** What a test sets, or all of it anew. */
    set(o) { if (o.anew) { turn++; v = begin(); Object.assign(box.vpn, { wanted: true, state: 'connected', label: 'آلمان ۲', config: true }); } const { anew, many, empty, ...rest } = o; Object.assign(v, rest);
      if (many) { v.servers.push(...Array.from({ length: many }, (_, i) => one('m' + i, ['ژاپن', 'سوئد', 'اسپانیا', 'امارات'][i % 4] + ' ' + (i + 1), ['JP', 'SE', 'ES', 'AE'][i % 4], 'a'))); v.n++; }
      if (empty) { turn++; Object.assign(v, { servers: [], subs: [], chosen: '', trying: null, finding: null, said: '', n: v.n + 1 }); Object.assign(box.vpn, { config: false, wanted: false, state: 'disconnected', label: '' }); } },
    see: () => v,
    /** POST vpn: as it was, and what was going on ends with it. */
    turned(on) { turn++; v.finding = null; v.since = 0; if (v.trying) { v.chosen = v.trying.back; v.trying = null; } v.said = ''; if (on) setTimeout(up, 3000); },
    async answer(what, o, from) {
      switch (what) {
        case 'GET /api/vpn': { const on = box.vpn.state === 'connected', c = brief(v.chosen); return { status: 200, out: { on: box.vpn.wanted, state: box.vpn.state, up: on ? Date.now() - v.since : 0, country: on ? c?.country || '' : '', works: on ? v.works : null, chosen: c,
          trying: v.trying && { ...brief(v.trying.id), left: Math.max(0, Math.ceil((v.trying.end - Date.now()) / 1000)) }, finding: v.finding, busy: v.busy, said: v.said, n: v.n, ...(!box.fewWords && { last: v.last !== v.chosen ? brief(v.last) : null, self: v.self }) } }; }
        case 'GET /api/vpn/servers': return { status: 200, out: { n: v.n, servers: v.servers.map(({ kind, link, came, ...s }) => ({ ...s, ...(!box.fewWords && { fav: v.favs.includes(s.id) }) })), subs: v.subs.map((x) => ({ ...x, count: v.servers.filter((s) => s.sub === x.id).length })) } };
        case 'POST /api/vpn/choose': if (!brief(o.id)) return no('این سرور پیدا نشد'); v.finding = null; choose(o.id); return OK;
        case 'POST /api/vpn/fastest': case 'POST /api/vpn/measure': {
          if (box.fewWords && (o.of || what.endsWith('measure'))) return null;
          if (o.of && !o.of.length) return no('درخواست خوانا نبود', 400);
          if (!v.servers.some((s) => !o.of || o.of.includes(s.id))) return no('هنوز سروری نیست'); if (!v.finding) fastest(o.of, what.endsWith('measure')); return OK;
        }
        case 'POST /api/vpn/fav': if (box.fewWords) return null; if (!brief(o.id)) return no('این سرور پیدا نشد'); v.favs = v.favs.filter((x) => x !== o.id).concat(o.on ? o.id : []); v.n++; return OK;
        case 'POST /api/vpn/name': {
          if (box.fewWords) return null; const x = v.servers.find((s) => s.id === o.id) || v.subs.find((s) => s.id === o.sub), its = String(o.name || '').trim(); if (!x) return no('این سرور پیدا نشد');
          if (/:\/\//.test(its)) return no('این اسم نمی‌شود. چند حرف ساده بنویس.');
          x.came ??= x.name; x.name = its || x.came; v.n++; return OK;
        }
        case 'POST /api/vpn/self': if (box.fewWords) return null; v.self = !!o.on; return OK;
        case 'POST /api/vpn/add': {
          const text = String(o.text || '').trim(), lines = text.split(/\s+/);
          if (!/^[a-z][\w+.-]*:\/\/\S/i.test(text)) return no('این لینک کانفیگ نیست');
          box.showing = `گوشی «${from}» ${/^https?:/.test(text) ? 'اشتراک' : 'سرور'} تازه‌ای به فیلترشکن اضافه کرد`;
          if (/^https?:/.test(text)) { const id = 'n' + v.subs.length; v.subs.push({ id, name: `اشتراک ${v.subs.length + 1}`, used: 0, total: 0, until: 0, at: 0, failed: false }); v.n++; fetchSub(id); return { status: 200, out: { sub: id } }; }
          const fresh = lines.filter((l) => !v.servers.some((s) => s.link === l));
          for (const l of fresh) v.servers.push(Object.assign(one('x' + v.servers.length, decodeURIComponent(l.split('#')[1] || '') || `سرور ${v.servers.length + 1}`, ''), { link: l }));
          if (fresh.length) v.n++; return { status: 200, out: { added: fresh.length } };
        }
        case 'POST /api/vpn/refresh': if (!v.subs.some((s) => s.id === o.sub)) return no('این اشتراک پیدا نشد'); fetchSub(o.sub); return OK;
        case 'POST /api/vpn/remove': {
          const here = v.servers.find((s) => s.id === v.chosen);
          if (o.id && !brief(o.id)) return no('این سرور پیدا نشد');
          if (box.vpn.wanted && here && (o.id === here.id || (o.sub && o.sub === here.sub))) return no('فیلترشکن همین حالا از این سرور استفاده می‌کند. اول سرور دیگری را انتخاب کن.');
          v.servers = v.servers.filter((s) => (o.id ? s.id !== o.id : s.sub !== o.sub)); v.subs = v.subs.filter((s) => s.id !== o.sub); v.n++; return OK;
        }
      }
      return null;
    }
  };
};
