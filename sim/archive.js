'use strict';
// «آرشیو من» of the pretend box (docs/api.md; the box's own is the real one): one's own films and series, from an address that only the box
// ever asks. Here any address that ends in archive.json has one; with «broken» in it, it has none; with «/en/», its names are English. One
// that ends in «/folder/» is a page with links to films: no name, no groups, no posters.
const crypto = require('crypto');
const MINUTE = 6e4, A_PAGE = 60, SEEN = .93, fa = (n) => n.toLocaleString('fa', { useGrouping: false });

const FILMS = ['باران', 'بچه‌های آسمان', 'رنگ خدا', 'خانه‌ی دوست کجاست', 'طعم گیلاس', 'مهمان مامان', 'اجاره‌نشین‌ها', 'هامون', 'ناخدا خورشید', 'باشو، غریبه‌ی کوچک', 'درباره‌ی الی', 'جدایی نادر از سیمین', 'مارمولک', 'آژانس شیشه‌ای', 'گوزن‌ها', 'قیصر', 'سوته‌دلان', 'مادر', 'کمال‌الملک', 'دلشدگان', 'ماهی‌ها عاشق می‌شوند', 'بوی پیراهن یوسف', 'خیلی دور، خیلی نزدیک', 'زیر نور ماه', 'لیلا', 'سگ‌کشی', 'شب‌های روشن', 'چهارشنبه‌سوری', 'یه حبه قند', 'ابد و یک روز'];
const SERIES = ['خانه‌ی سبز', 'روزی روزگاری', 'هزاردستان', 'پدرسالار', 'شب‌های برره', 'پایتخت', 'در پناه تو', 'زیر آسمان شهر', 'همسران', 'امام علی'];
const KIDS = ['مدرسه‌ی موش‌ها', 'کلاه‌قرمزی و پسرخاله', 'شهر موش‌ها', 'قصه‌های مجید', 'هادی و هدی', 'گلنار', 'سیندرلا', 'زی‌زی‌گولو'];
const EN = { films: ['The Long Way Home', 'Rain', 'Taste of Cherry', 'The Quiet Garden', 'A House by the Sea', 'Night Train', 'The Letter'], series: ['The Green House', 'Harbour Lights', 'Once Upon a Time'], kids: ['The Little Mouse School', 'Snow and the Fox'], groups: ['Films', 'Series', 'Children'] };
const ABOUT = 'یک خانواده بعد از سال‌ها دوباره دور هم جمع می‌شوند، و هر کدام چیزی برای گفتن دارد که تا حالا نگفته است.', ABOUT_EN = 'A family comes together again after many years, and each of them has something to say that was never said.';

/** [player]: { play(title, id, from, length): puts it on the pretend TV; keep(id, name): it comes to the box; kept(id): how it is with it there }. */
module.exports = (box, player) => {
  // what a test makes otherwise. [broken]: what the next readings answer; [late]: ms that a reading takes
  const v = { broken: '', late: 0 };
  let url = '', list = null, n = 1, at = 0, said = '', step = 0;
  /** How far each was seen, by its id: it outlives the list. [when]: a counter, the newest is the highest. */
  const marks = new Map();
  const refuse = (status, error) => ({ status, out: { error } }), idOf = (s) => 'a:' + crypto.createHash('sha1').update(s).digest('hex').slice(0, 12);
  const mark = (id) => marks.get(id) || { at: 0, length: 0, seen: false, when: 0 }, begun = (m) => m.at > MINUTE && !m.seen;
  // the second part of each of the children's is a stream in pieces, which no box can keep
  const keeps = (x, p) => !(x.of === 'kids' && p && p.id === x.seasons[0].parts[1].id);
  const here = (x, p) => { const f = player.kept((p || x).id); return box.noKeep ? {} : { keeps: keeps(x, p), kept: f ? { film: f.id, state: f.state, got: f.got, size: f.size, said: f.said } : null }; };
  const partsOf = (x) => x.seasons.flatMap((s) => s.parts.map((p) => ({ ...p, season: s })));

  /** About 140 of them, in the order of the file: some without a poster, series of one season and of two. */
  function read(from) {
    const en = /\/en\//.test(from), names = en ? EN : { films: FILMS, series: SERIES, kids: KIDS, groups: ['فیلم', 'سریال', 'کودک'] }, items = [];
    const season = (i) => (en ? `Season ${i}` : `فصل ${fa(i)}`), part = (i) => (en ? `Episode ${i}` : `قسمت ${fa(i)}`);
    for (let i = 0; i < 140; i++) {
      const of = i % 5 === 1 ? 'series' : i % 5 === 3 ? 'kids' : 'films', all = names[of], turn = items.filter((x) => x.of === of).length, round = Math.floor(turn / all.length);
      const title = all[turn % all.length] + (round ? ' ' + (en ? round + 1 : fa(round + 1)) : ''), id = idOf(of + turn), series = of === 'series' || (of === 'kids' && turn % 4 === 0);
      const seasons = series ? Array.from({ length: turn % 2 ? 1 : 2 }, (_, s) => ({ name: season(s + 1), parts: Array.from({ length: s ? 6 : 12 }, (_, p) => ({ id: idOf(of + turn + '/' + s + '/' + p), title: of === 'series' && !turn && !s && p < 2 ? (en ? ['The Guest', 'The Journey'][p] : ['مهمان', 'سفر'][p]) : part(p + 1) })) })) : [];
      items.push({ of, id, title, year: i % 11 === 7 ? 0 : 1965 + (i * 7) % 55, group: names.groups[{ films: 0, series: 1, kids: 2 }[of]], about: i % 6 === 5 ? '' : en ? ABOUT_EN : ABOUT, poster: i % 9 !== 4, late: i % 23 === 9, kind: series ? 'series' : 'film', seasons, hue: i * 47 % 360 });
    }
    if (from.endsWith('/folder/')) return { name: '', items: items.filter((x) => x.kind === 'film').map((x) => ({ ...x, year: 0, group: '', about: '', poster: false })), groups: [], skipped: 0 };
    return { name: en ? 'The home archive' : 'آرشیو خانه', items, groups: names.groups, skipped: 3 };
  }
  /** Some of it was seen before now: one half way, one to its end, a series that goes on with its next part, and one in the middle of a part. */
  function someSeen() {
    if (marks.size) return;
    const films = list.items.filter((x) => x.kind === 'film'), series = list.items.filter((x) => x.kind === 'series');
    const put = (id, at, length, seen = false) => marks.set(id, { at: at * MINUTE, length: length * MINUTE, seen, when: ++step });
    put(films[1].id, 88, 89, true); for (let i = 0; i < 3; i++) put(partsOf(series[1])[i].id, 43, 44, true);
    for (let i = 0; i < 12; i++) put(partsOf(series[0])[i].id, 40, 41, true); put(partsOf(series[0])[12].id, 17, 42); put(films[0].id, 41, 94);
  }

  /** The part whose turn it is: the one that was on last, or the one after it once that is over. None: nobody has begun it, or its last one was seen. */
  function turnOf(x) {
    const parts = partsOf(x), last = parts.reduce((a, p) => (mark(p.id).when > (a ? mark(a.id).when : 0) ? p : a), null);
    return last && (mark(last.id).seen ? parts[parts.indexOf(last) + 1] || null : last);
  }
  const nameOf = (x, p, between) => (x.seasons.length > 1 ? p.season.name + between + p.title : p.title);
  function told(x) {
    const m = mark(x.id), parts = partsOf(x);
    return { id: x.id, title: x.title, year: x.year, kind: x.kind, group: x.group, poster: x.poster, episodes: parts.length, at: Math.round(m.at), length: m.length, seen: parts.length ? parts.every((p) => mark(p.id).seen) : m.seen };
  }
  function goOn() {
    const all = list.items.flatMap((x) => {
      if (x.kind === 'film') { const m = mark(x.id); return begun(m) ? [{ when: m.when, id: x.id, item: x.id, title: x.title, part: '', at: Math.round(m.at), length: m.length, poster: x.poster }] : []; }
      const p = turnOf(x), when = Math.max(...partsOf(x).map((y) => mark(y.id).when)), m = p && mark(p.id); return p && when ? [{ when, id: p.id, item: x.id, title: x.title, part: nameOf(x, p, '، '), at: begun(m) ? Math.round(m.at) : 0, length: m.length, poster: x.poster }] : [];
    });
    return all.sort((a, b) => b.when - a.when).slice(0, 12).map(({ when, ...o }) => o);
  }
  const bare = (s) => s.toLowerCase().replace(/[\u200c\s]/g, '').replace(/[۰-۹]/g, (d) => d.charCodeAt(0) & 15);

  /** The box asks that address, now. What it had stays where it cannot be read. */
  async function look(from) {
    if (v.late) await new Promise((ok) => setTimeout(ok, v.late));
    const wrong = v.broken || (/broken/.test(from) ? 'این نشانی فهرست فیلم نیست. باید JSON باشد.' : !/(archive\.json|\/folder\/)(\?|$)/.test(from) ? 'به آرشیو نرسیدم. نشانی یا اینترنت باکس را نگاه کن.' : '');
    if (wrong) { if (from === url) said = wrong; return refuse(409, wrong); }
    url = from; list = read(from); at = Date.now() + (box.slow || 0); said = ''; n++; someSeen();
    return { status: 200, out: { name: list.name, items: list.items.length, skipped: list.skipped } };
  }
  const play = (x, p, start) => {
    const id = p ? p.id : x.id, m = mark(id); marks.set(id, { ...m, when: ++step }); n++;
    return player.play(p ? `${x.title} · ${nameOf(x, p, ' · ')}` : x.title, id, start || m.seen ? 0 : m.at, m.length || (p ? 42 : 95) * MINUTE);
  };
  const poster = (x) => Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="240" height="360"><defs><linearGradient id="g" x2="0" y2="1"><stop stop-color="hsl(${x.hue} 55% 42%)"/><stop offset="1" stop-color="hsl(${(x.hue + 40) % 360} 60% 16%)"/></linearGradient></defs><rect width="240" height="360" fill="url(#g)"/><circle cx="${60 + x.hue % 120}" cy="${90 + x.hue % 70}" r="${34 + x.hue % 26}" fill="hsl(${(x.hue + 180) % 360} 70% 78%)"/><path d="M0 ${230 + x.hue % 40}L80 ${190 + x.hue % 50}L150 250L240 ${200 + x.hue % 60}V360H0z" fill="#0008"/></svg>`);

  return {
    /** [url]: this one is given, as by a phone, and '' takes it off; [marks]: nothing was seen yet; [seen]: the parts of the one with this title were. */
    async set({ url: from, marks: clean, seen, ...o }) {
      Object.assign(v, o); if (clean) { marks.clear(); step = 0; n++; }
      if (from === '') { url = ''; list = null; n++; } else if (from) await look(from);
      if (seen) { const x = list.items.find((y) => y.title === seen); for (const p of x.seasons.length ? partsOf(x) : [x]) marks.set(p.id, { at: 40 * MINUTE, length: 41 * MINUTE, seen: true, when: ++step }); n++; }
    },
    see: () => ({ ...v, url, n, at, said, name: list?.name, items: list?.items.length || 0, marks: Object.fromEntries(marks) }),
    state: () => (url ? { n, name: list.name, items: list.items.length } : null),
    /** How far it plays is kept with it, and what was seen makes the list another one. */
    note(p) {
      if (!String(p.id).startsWith('a:')) return; const m = mark(p.id), seen = m.seen || p.at >= p.length * SEEN;
      if (seen !== m.seen) n++; marks.set(p.id, { ...m, at: p.at, length: p.length, seen });
    },
    /** It plays no more: its place is another now. */
    ended() { n++; },
    async answer(what, q, o) {
      const x = list?.items.find((y) => y.id === (o.id ?? q.get('id')));
      switch (what) {
        case 'GET /api/archive': {
          const from = q.get('from') || '0', words = bare(q.get('q') || ''), group = q.get('group') || ''; if (!/^\d+$/.test(from)) return refuse(400, 'درخواست خوانا نبود');
          if (!url) return { status: 200, out: { set: false, name: '', host: '', at: 0, said: '', skipped: 0, groups: [], next: [], total: 0, items: [] } };
          const all = list.items.filter((y) => (!group || y.group === group) && (!words || bare(y.title + (y.year || '') + y.about).includes(words)));
          return { status: 200, out: { set: true, name: list.name, host: new URL(url).hostname, at, said, skipped: list.skipped, groups: list.groups, next: +from || words || group ? [] : goOn(), total: all.length, items: all.slice(+from, +from + A_PAGE).map(told) } };
        }
        case 'GET /api/archive/item': return x ? { status: 200, out: { ...told(x), about: x.about, next: x.kind === 'series' ? turnOf(x)?.id || '' : '', seasons: x.seasons.map((s) => ({ name: s.name, parts: s.parts.map((p) => { const m = mark(p.id); return { id: p.id, title: p.title, at: Math.round(m.at), length: m.length, seen: m.seen, ...here(x, p) }; }) })), ...(x.kind === 'film' ? here(x) : {}) } } : refuse(404, 'این دیگر در آرشیو نیست');
        case 'POST /api/archive/keep': {
          const y = list?.items.find((z) => z.id === o.id || partsOf(z).some((p) => p.id === o.id)); if (box.noKeep) return refuse(404, 'پیدا نشد'); if (!y) return refuse(409, 'این دیگر در آرشیو نیست');
          const p = partsOf(y).find((z) => z.id === o.id) || null, season = o.season ?? -1, all = (season < 0 ? [p] : y.seasons[season]?.parts || []).filter((z) => keeps(y, z));
          if (!all.length) return refuse(409, 'این تکه‌تکه پخش می‌شود و نمی‌شود نگهش داشت');
          const unseen = all.filter((z) => !mark((z || y).id).seen); let added = 0;
          for (const z of unseen.length ? unseen : all) if (player.keep((z || y).id, z ? `${y.title} · ${nameOf(y, { ...z, season: y.seasons.find((s) => s.parts.some((q) => q.id === z.id)) }, ' · ')}` : y.title)) added++;
          return { status: 200, out: { added } };
        }
        // a poster can be named in the file, and its site not have it
        case 'GET /api/archive/picture': return x?.poster && !x.late ? { status: 200, type: 'image/svg+xml', raw: poster(x) } : refuse(404, 'تصویر ندارد');
        case 'POST /api/archive': if (!o.url) { url = ''; list = null; n++; return { status: 200, out: { name: '', items: 0, skipped: 0 } }; } return /^https?:\/\/[^\s/]+\S*$/i.test(o.url) ? look(o.url) : refuse(400, 'این لینک باز نمی‌شود');
        case 'POST /api/archive/look': return url ? look(url) : refuse(409, 'آرشیو هنوز نشانی ندارد');
        case 'POST /api/films/play': {
          if (!String(o.id).startsWith('a:')) return null;
          if (x) return x.kind === 'film' ? play(x, null, o.start) : play(x, turnOf(x) || partsOf(x)[0], o.start);
          for (const y of list?.items || []) { const p = partsOf(y).find((z) => z.id === o.id); if (p) return play(y, p, o.start); }
          return refuse(404, 'این دیگر در آرشیو نیست');
        }
      }
      return null;
    }
  };
};
