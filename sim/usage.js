'use strict';
// «مصرف اینترنت» of the pretend box (docs/api.md; Usage.kt is the real one): forty days of it, the same ones each time.
const GB = 1e9, REST = 'rest';

/** [wall]: the TV's clock as «2026-12-30T20:30». */
module.exports = (box, wall) => {
  // [none]: a box that does not tell; [unknown]: it does not know what day it is
  const v = { none: false, unknown: false, days: null };
  /** Days before its today, which takes it a while to tell. */
  const days = () => { const today = Date.parse(wall().slice(0, 10) + 'T12:00Z'); return (n) => new Date(today - n * 864e5).toISOString().slice(0, 10); };
  /** What was on so many days ago: gigabytes past the VPN, and by it. */
  const usual = (n) => { const w = (k) => ((n * 7 + k * 5) % 11 + 2) / 8; return { yt: [0, 2.4 * w(1)], live: [n % 3 ? 0 : .9 * w(2), n % 3 ? 1.3 * w(2) : 0], films: [n % 4 === 1 ? 1.8 * w(3) : 0, 0], vlc: [n % 5 === 2 ? .3 * w(4) : 0, 0], [REST]: [.05 * w(5), .02 * w(6)] }; };
  const all = (back) => v.days || Object.fromEntries(Array.from({ length: 41 }, (_, n) => [back(n), usual(n)]));
  const bytes = (x) => Math.round(x * GB), total = (d, i) => Object.values(d || {}).reduce((a, x) => a + bytes(x[i]), 0);
  function sums(n, back, had) {
    const from = back(n - 1), by = {};
    for (const [day, d] of Object.entries(had)) if (day >= from) for (const [id, x] of Object.entries(d)) { by[id] ||= { id, name: ['live', 'films', REST].includes(id) ? '' : box.apps.find((a) => a.pkg === id)?.label || 'یک برنامه‌ی دیگر', direct: 0, vpn: 0 }; by[id].direct += bytes(x[0]); by[id].vpn += bytes(x[1]); }
    return Object.values(by).filter((x) => x.direct + x.vpn).sort((a, b) => (a.id === REST) - (b.id === REST) || b.direct + b.vpn - a.direct - a.vpn);
  }
  return {
    state() { const back = days(), day = all(back)[back(0)]; return { usage: v.none ? null : { today: v.unknown ? 0 : total(day, 0) + total(day, 1) } }; },
    /** [days]: {«2026-12-30»: {id: [GB past the VPN, GB by it]}}, or by how many days ago; null: the usual ones. */
    set({ days: had, ...o }) { const back = days(); Object.assign(v, o); if (had !== undefined) v.days = had && Object.fromEntries(Object.entries(had).map(([k, d]) => [/^\d+$/.test(k) ? back(Number(k)) : k, d])); },
    answer(what) {
      if (what !== 'GET /api/usage') return null;
      if (v.none) return { status: 409, out: { error: 'این باکس نمی‌گوید چقدر اینترنت مصرف کرده' } };
      if (v.unknown) return { status: 200, out: { today: '', days: [], sums: {} } };
      const back = days(), had = all(back);
      return { status: 200, out: { today: back(0), days: Object.entries(had).filter(([k]) => k > back(365)).sort(([a], [b]) => a.localeCompare(b)).map(([k, d]) => [k, total(d, 0), total(d, 1)]), sums: Object.fromEntries([1, 7, 30, 365].map((n) => [n, sums(n, back, had)])) } };
    }
  };
};
