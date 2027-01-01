'use strict';
// Films and files (docs/api.md): what plays on the TV, new films from this phone or by a link, what the box keeps
// and for how long, and a look into its storage and a flash drive. It stands on app.js.

/** Its name is the box's to keep, and to say in each one's language. */
const FILMS = { pkg: 'films', label: 'فیلم‌ها' };  // fa
const KEEP = { seen: tr`بعد از دیدن پاک شود`, '2d': tr`۲ روز بعد پاک شود`, '7d': tr`یک هفته بعد پاک شود`, never: tr`خودم پاک می‌کنم` };
const SUBTITLE = /\.(srt|vtt|ass|ssa|sub)$/i;
const hasFilms = () => !!state?.films;

/* ---------- how it is said ---------- */
const number = (n, places = 0) => n.toLocaleString(LOCALE, { maximumFractionDigits: places });
const size = (n) => (n >= 1e9 ? tr`${number(n / 1e9, 1)} گیگابایت` : n >= 1e6 ? tr`${number(Math.round(n / 1e6))} مگابایت` : tr`${number(Math.max(1, Math.round(n / 1e3)))} کیلوبایت`);
/** A place in a film: ۱:۰۲:۰۹. */
function timeIn(ms) {
  const s = Math.max(0, Math.floor(ms / 1000)), two = (n) => String(n).padStart(2, '0'), h = Math.floor(s / 3600);
  return digits((h ? h + ':' + two(Math.floor(s / 60) % 60) : Math.floor(s / 60)) + ':' + two(s % 60));
}
/** About so long: «۲ ساعت و ۱۰ دقیقه». */
function about(ms) {
  const m = Math.round(ms / 6e4), h = Math.floor(m / 60), rest = m % 60;
  return m < 1 ? tr`کمتر از یک دقیقه` : h && rest ? tr`${number(h)} ساعت و ${number(rest)} دقیقه` : h ? tr`${number(h)} ساعت` : tr`${number(m)} دقیقه`;
}
const percent = (got, all) => Math.min(100, Math.floor(got / all * 100));
/** «۴۲٪ از ۳ گیگابایت، حدود ۵ دقیقه مانده»; [left]: how long, once it is known how fast it goes. */
const partOf = (got, all, left = null) => (left !== null ? tr`${number(percent(got, all))}٪ از ${size(all)}، حدود ${about(left)} مانده` : tr`${number(percent(got, all))}٪ از ${size(all)}`);
/** When it goes, where that is known; the rule itself stands in its choice. By the TV's clock, which is the one it goes by. */
function goes(f) {
  if (f.until == null) return '';
  const left = f.until - Date.now() - ahead;
  return left < 36e5 ? tr`به‌زودی پاک می‌شود` : left < 864e5 ? tr`${number(Math.round(left / 36e5))} ساعت دیگر پاک می‌شود` : tr`${number(Math.round(left / 864e5))} روز دیگر پاک می‌شود`;
}
/** A name in its own direction: a Persian word in it makes it a Persian sentence. */
const named = (tag, text, props) => el(tag, { textContent: text, dir: /[\u0600-\u06ff]/.test(text) ? 'rtl' : 'ltr', ...props });
const ICONS = {
  play: '<path d="M7 4l13 8-13 8z" fill="currentColor"/>', pause: '<path d="M8 5v14M16 5v14" stroke-width="4"/>', stop: '<rect x="6" y="6" width="12" height="12" rx="1.5" fill="currentColor"/>',
  folder: '<path d="M3 7a2 2 0 0 1 2-2h4l2.5 3H19a2 2 0 0 1 2 2v7a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z"/>', up: '<path d="M4 12h16M14 6l6 6-6 6"/>',
  video: '<rect x="3" y="5" width="18" height="14" rx="2"/><path d="M10 9l5 3-5 3z" fill="currentColor"/>', sound: '<path d="M9 18V6l10-2v12"/><circle cx="6.5" cy="18" r="2.5"/><circle cx="16.5" cy="16" r="2.5"/>',
  picture: '<rect x="3" y="4" width="18" height="16" rx="2"/><circle cx="9" cy="9.5" r="1.5"/><path d="M4 18l5-5 3 3 4-5 4 5"/>', app: '<path d="M12 3v11M7.5 10l4.5 4.5 4.5-4.5M4 17v3h16v-3"/>',
  other: '<path d="M6 3h8l5 5v13H6zM14 3v5h5"/>', bin: '<path d="M4 7h16M9 7V4h6v3M6.5 7l1 13h9l1-13M10 11v5M14 11v5"/>', box: '<rect x="3" y="8" width="18" height="9" rx="2"/><path d="M7 12.5h.1M17 12.5h-5"/>', flash: '<rect x="7" y="9" width="10" height="13" rx="2"/><path d="M9 9V3h6v6M11 6h.1M13 6h.1"/>'
};
ICONS.sub = ICONS.other;
ICONS.moon = '<path d="M20 14.500A8.500 8.500 0 0 1 9.500 4a8.500 8.500 0 1 0 10.500 10.500z"/>';
const drawing = (name) => el('i', { className: 'drawing', innerHTML: `<svg viewBox="0 0 24 24" aria-hidden="true">${ICONS[name] || ICONS.other}</svg>` });
/** A button with a drawing, and beside it its word. */
const sign = (name, label, onclick) => el('button', { className: 'small', onclick }, drawing(name), label);
/** Moved by the picture itself and not by laying the page out anew (style.css): one that is always a little further would else keep a phone busy. */
const refill = (m, part) => { m.firstChild.style.setProperty('--part', Math.max(0, Math.min(1, part || 0)).toFixed(3)); };
const meter = (part) => { const m = el('i', { className: 'meter' }, el('i', {})); refill(m, part); return m; };

/* ---------- what plays on the TV now ---------- */
let playing = null, heardAt = 0, sliding = false, drawnTracks = '';
/** Where the film is by now: told every few seconds, and going on in between. */
const playsAt = () => Math.min(playing.length || Infinity, playing.at + (playing.paused || playing.waiting ? 0 : Date.now() - heardAt));
function sawPlaying(p) { playing = p || null; heardAt = Date.now(); drawPlaying(); }
function drawPlaying() {
  $('playing').hidden = !playing;
  if (!playing) return;
  $('playTitle').replaceChildren(named('bdi', playing.title));
  $('playSaid').textContent = playing.waiting ? tr`دارد آماده می‌شود…` : playing.paused ? tr`نگه داشته شده` : tr`روی تلویزیون پخش می‌شود`;
  const b = $('playPause'), what = playing.paused ? 'play' : 'pause';
  if (b.dataset.what !== what) { b.dataset.what = what; b.replaceChildren(drawing(what), playing.paused ? tr`ادامه` : tr`نگه‌دار`); }
  $('playLine').hidden = !playing.length;
  drawPlace();
  const tracks = JSON.stringify([playing.subs, playing.sub, playing.sounds, playing.sound]);
  if (tracks === drawnTracks) return;
  drawnTracks = tracks;
  const choice = (id, names, on, none) => { $(id).parentElement.hidden = names.length + (none ? 1 : 0) < 2; $(id).replaceChildren(...(none ? [el('option', { value: -1, textContent: none })] : []), ...names.map((n, i) => el('option', { value: i, textContent: n || number(i + 1) }))); $(id).value = on; };
  choice('playSub', playing.subs || [], playing.sub, tr`بدون زیرنویس`); choice('playSound', playing.sounds || [], playing.sound);
}
function drawPlace() {
  if (!playing?.length || sliding) return;
  const at = playsAt();
  $('playSlide').max = playing.length; $('playSlide').value = at; slid(at);
}
function slid(at) {
  $('playAt').textContent = timeIn(at); $('playLeft').textContent = timeIn(playing.length);
  $('playSlide').style.setProperty('--at', at / playing.length * 100 + '%'); $('playSlide').setAttribute('aria-valuetext', timeIn(at));
}
setInterval(() => { if (tab === 'films' && playing && !document.hidden) drawPlace(); }, 1000);
/** One press on the player; the page shows it at once. [then]: how it is with that. */
async function player(what, then) {
  if (then && playing) { playing.at = playsAt(); heardAt = Date.now(); Object.assign(playing, then); drawPlaying(); if (on?.from === 'film') nowIs({ at: playing.at, state: playing.paused ? 'paused' : 'playing' }); }
  await act('player', what); refresh();
}
$('playPause').onclick = () => player({ do: playing.paused ? 'play' : 'pause' }, { paused: !playing.paused });
$('playBack').onclick = () => player({ do: 'by', ms: -10000 }, { at: Math.max(0, playsAt() - 10000) });
$('playOn').onclick = () => player({ do: 'by', ms: 10000 }, { at: playsAt() + 10000 });
$('playStop').onclick = async () => { await tell('player', { do: 'stop' }, tr`پخش تمام شد. جایش یادش می‌ماند.`); await refresh(); loadFilms(); };
$('playSlide').oninput = () => { if (!playing) return; sliding = true; slid(Number($('playSlide').value)); };
$('playSlide').onchange = () => { sliding = false; if (playing) { const to = Math.round(Number($('playSlide').value)); player({ do: 'seek', to }, { at: to }); } };
$('playSub').onchange = () => player({ do: 'sub', n: Number($('playSub').value) });
$('playSound').onchange = () => player({ do: 'sound', n: Number($('playSound').value) });
async function play(what, done = tr`روی تلویزیون پخش می‌شود`) { if (await tell('films/play', what, done, 20)) { await refresh(); $('films').scrollTo({ top: 0, behavior: 'smooth' }); } }

/* ---------- a new film: from this phone, or by a link ---------- */
/** What is about to be sent or fetched, while it is asked how long it is to stay: { files } or { link: true }. */
let coming = null, again = null;
/** Pieces go where something of ours takes them: at home, and by a line from afar. The relay itself is too small for a film. */
const canSend = () => !way.away || !!way.line?.up;
$('filmFromPhone').onclick = () => { again = null; $('filmFiles').click(); };
$('filmByLink').onclick = () => { ask4({ link: true }); $('filmUrl').focus({ preventScroll: true }); };
$('filmCancel').onclick = $('chooseCancel').onclick = () => { ask4(null); };
$('filmFiles').onchange = () => {
  const files = [...$('filmFiles').files], f = again; $('filmFiles').value = ''; again = null;
  if (!files.length) return;
  // the rest of one that was left half way: it was asked about then
  if (f && files.length === 1 && files[0].size === f.size) return send([{ file: files[0], name: f.name, subs: [], keep: f.keep, place: f.place }]);
  if (f) toast(tr`این همان فایل نیست. به‌جایش از اول فرستاده می‌شود.`);
  ask4({ files });
};
/** Opens the questions, or with null puts them away. */
function ask4(what) {
  coming = what; $('newFilm').hidden = !what; $('choose').hidden = true; $('newWays').hidden = !!what;
  $('newSaid').textContent = '';
  if (!what) { $('filmUrl').value = ''; return; }
  const { files } = what, subs = files?.filter((f) => SUBTITLE.test(f.name)) || [], shows = files?.filter((f) => !SUBTITLE.test(f.name)) || [];
  const onlySubs = !!files && !shows.length, all = shows.reduce((n, f) => n + f.size, 0);
  $('filmUrlRow').hidden = !!files; $('newWhat').hidden = !files; $('newKeep').hidden = onlySubs;
  $('newSubRow').hidden = !onlySubs;
  if (onlySubs) {
    const of = films?.films.filter((f) => f.kind === 'video') || [];
    if (!of.length) { ask4(null); return toast(tr`زیرنویس را با خود فیلم انتخاب کن`); }
    $('newSub').replaceChildren(...of.map((f) => named('option', f.title, { value: f.id })));
  }
  if (files) $('newWhat').replaceChildren(shows.length > 1 ? tr`${number(shows.length)} فایل` : named('b', (shows[0] || subs[0]).name), ...(onlySubs ? [] : [el('small', { textContent: subs.length ? tr`${size(all)}، با زیرنویس` : size(all) })]));
  $('newGo').textContent = files ? tr`بفرست` : tr`دانلود کن`;
  const kept = localStorage.getItem('kashi-keep');
  for (const r of $('newFilm').querySelectorAll('[name=keep]')) r.checked = r.value === (kept in KEEP ? kept : 'seen');
  const places = onlySubs ? [] : (films?.places || []).filter((p) => p.write), fits = places.find((p) => p.free > all) || places[0];
  $('newPlace').hidden = places.length < 2;
  $('placePick').replaceChildren(...places.map((p) => el('label', {}, el('input', { type: 'radio', name: 'place', value: p.id, checked: p === fits }), el('span', {}, el('b', { textContent: p.box ? tr`خود باکس` : p.name }), el('small', { textContent: tr`${size(p.free)} جا دارد` })))));
  if (fits && all > fits.free) $('newSaid').textContent = tr`این ${size(all)} است و فقط ${size(fits.free)} جا هست. اول چیزی را پاک کن.`;
  $('newFilm').scrollIntoView({ block: 'start' });
}
const chosen = (name) => $('newFilm').querySelector(`[name=${name}]:checked`)?.value;
$('newFilm').onsubmit = async (e) => {
  e.preventDefault();
  const { files } = coming, keep = chosen('keep'), place = chosen('place') || 'box';
  if (files && $('newKeep').hidden) { const film = $('newSub').value; ask4(null); return send(files.map((file) => ({ file, film, subs: [] }))); }
  localStorage.setItem('kashi-keep', keep);
  if (files) { ask4(null); return send(pairs(files, keep, place)); }
  const url = $('filmUrl').value.trim();
  if (!url) return $('filmUrl').focus();
  if (/^https?:\/\/((www|m|music)\.)?(youtube\.com|youtu\.be)(\/|$)/i.test(url)) {
    if (confirm(tr`فیلم یوتیوب دانلود نمی‌شود. همین حالا در یوتیوبِ تلویزیون باز شود؟`) && await tell('link', { url }, tr`روی تلویزیون باز شد`)) ask4(null);
    return;
  }
  fetchFilm({ url, keep, place });
};
/** Each subtitle with the film it is named after; with a single film, all with that. */
function pairs(files, keep, place) {
  const jobs = files.filter((f) => !SUBTITLE.test(f.name)).map((file) => ({ file, keep, place, subs: [] }));
  const alike = (a, b) => { let i = 0; while (i < a.length && a[i].toLowerCase() === b[i]?.toLowerCase()) i++; return i; };
  for (const s of files.filter((f) => SUBTITLE.test(f.name))) jobs.reduce((best, j) => (alike(s.name, j.file.name) > alike(s.name, best.file.name) ? j : best)).subs.push(s);
  return jobs;
}
/** The box fetches it itself. A page of a site is answered with the films it leads to. */
async function fetchFilm(what) {
  if (!/^https?:\/\//i.test(what.url)) what.url = 'https://' + what.url;
  $('newGo').disabled = true; $('newSaid').textContent = tr`تلویزیون دارد نگاهش می‌کند…`;
  try {
    const r = await ask('films/link', what, 35);
    if (r.choose) return choose(r.choose, what);
    ask4(null); toast(tr`دارد دانلود می‌شود. این صفحه را می‌توانی ببندی.`); await refresh(); loadFilms();
  } catch (e) { $('newSaid').textContent = why(e); $('choose').hidden = true; $('newFilm').hidden = !coming; } finally { $('newGo').disabled = false; }
}
function choose(all, what) {
  $('newSaid').textContent = ''; $('newFilm').hidden = true; $('choose').hidden = false;
  $('chooseList').replaceChildren(...all.map((c) => el('button', { onclick: () => fetchFilm({ ...what, url: c.url }) }, drawing('video'), named('span', c.name))));
  $('choose').scrollIntoView({ block: 'start' });
}

/* ---------- sending ---------- */
/** One after another: { file, subs, keep, place } or { file, film }. It goes on under every other page here, and only to the TV it was meant for. */
let jobs = [], sendingNow = false, screenLock = null;
/** Those that were stopped here, or that the box could not take: they go on without being picked again. */
const stopped = new Map();
const onItsWay = () => jobs.length > 0;
function send(more) { jobs.push(...more.map((j) => ({ ...j, token, got: 0, id: '', rate: 0 }))); drawSending(); goSending(); }
async function goSending() {
  if (sendingNow) return;
  sendingNow = true; stayAwake();
  while (jobs.length) {
    const j = jobs[0]; let wrong = '';
    try {
      const { id } = await sendOne(j, j.file, j.film ? { film: j.film } : { keep: j.keep, place: j.place }, true, async (id) => {
        for (; j.subs.length; j.subs.shift()) try { if (!(await sendOne(j, j.subs[0], { film: id })).id) return; } catch (e) { toast(tr`زیرنویس: ${e.message}`); }
      });
      if (id && !j.film) toast(tr`${quoted(j.file.name)} رسید`);
      else if (id) toast(tr`زیرنویس رسید`);
    } catch (e) { wrong = e.message; if (j.id && !j.film && !e.gone) stopped.set(j.id, j); }
    if (jobs[0] === j) jobs.shift();
    if (wrong) toast(wrong);
    drawSending(); if (token === j.token) { await refresh(); loadFilms(); }
  }
  sendingNow = false; screenLock?.release().catch(() => {}); screenLock = null;
}
/** Until the last piece of it is there, however often the line breaks. [shown]: its progress is the one to see. */
async function sendOne(j, file, about, shown, first) {
  const go = () => { if (!jobs.includes(j)) throw new Stopped(); return token === j.token && canSend(); };
  /** Tries until the box has answered; only its own no ends it. */
  const surely = async (f) => {
    for (let rest = 500; ; rest = Math.min(rest * 2, 5000)) {
      if (go()) try { const r = await f(); if (j.lost) { j.lost = false; drawSending(); } return r; } catch (e) { if (e instanceof Refused || e instanceof Stopped) throw e; }
      if (!j.lost && rest > 500) { j.lost = true; j.rate = 0; drawSending(); }
      await nap(rest);
    }
  };
  /** An iPhone may take a picked file back while the page rests. */
  const read = async (from, to) => { try { return await file.slice(from, to).arrayBuffer(); } catch { throw Object.assign(new Refused(tr`گوشی دیگر این فایل را نمی‌دهد. دوباره انتخابش کن.`), { gone: true }); } };
  try {
    if (about.film) {
      // a subtitle goes in one piece, and is announced anew with each try: the box forgets it once it has it
      const all = await read(0, file.size);
      return await surely(async () => { const { id } = await ask('films/new', { name: file.name, size: file.size, ...about }, 25); go(); await put(`films/piece?id=${encodeURIComponent(id)}&at=0`, all, j); return { id }; });
    }
    let { id, got } = await surely(() => ask('films/new', { name: shown && j.name || file.name, size: file.size, ...about }, 25));
    if (shown) { j.id = id; j.got = got; drawSending(); }
    await first?.(id);
    let same = 0;
    while (got < file.size) {
      const piece = await read(got, got + (way.away ? 512 * 1024 : 2 * 1024 * 1024)), began = performance.now(), r = await surely(() => put(`films/piece?id=${encodeURIComponent(id)}&at=${got}`, piece, j));
      if (r.got === got && ++same > 5) throw new Refused(tr`فایل نمی‌رسد. جای خالی تلویزیون را نگاه کن.`);
      if (r.got > got) { same = 0; const now = (r.got - got) / Math.max(1, performance.now() - began) * 1000; if (shown) j.rate = j.rate ? j.rate * .8 + now * .2 : now; }
      got = r.got; if (shown) { j.got = got; drawSending(); }
    }
    return { id };
  } catch (e) { if (e instanceof Stopped) return {}; throw e; }
}
class Stopped extends Error {}
/** A piece as it is. Heard of no more after a while: it is sent again, and the box says from where. */
async function put(path, body, j) {
  const ctl = new AbortController(), timer = setTimeout(() => ctl.abort(), way.away ? 90000 : 40000); j.cut = () => ctl.abort();
  try {
    const r = await request(path, { method: 'POST', signal: ctl.signal, headers: { Authorization: 'Bearer ' + j.token, 'Content-Type': 'application/octet-stream' }, body });
    if (r.status >= 500) throw new Error('later');
    if (!r.ok) throw new Refused((await r.json().catch(() => ({}))).error || tr`فایل نرسید`);
    return await r.json();
  } finally { clearTimeout(timer); }
}
$('sendStop').onclick = () => {
  const j = jobs.find((x) => x.token === token); if (!j) return;
  jobs = jobs.filter((x) => x !== j); if (j.id && !j.film) stopped.set(j.id, j);
  j.cut?.(); drawSending(); toast(tr`نگه داشته شد. هر وقت خواستی ادامه بده.`); setTimeout(loadFilms, 500);
};
function drawSending() {
  const mine = jobs.filter((j) => j.token === token), j = mine[0];
  $('sending').hidden = !j; $('sendBadge').hidden = !j?.file.size; drawWays();
  const far = j?.file.size ? tr`${number(percent(j.got, j.file.size))}٪` : ''; $('sendBadge').textContent = far; $('filmsLabel').textContent = tr`فیلم ${far}`;
  if (!j) return;
  $('sendName').textContent = j.file.name; refill($('sendMeter'), j.got / j.file.size);
  $('sendSaid').textContent = j.lost ? tr`${number(percent(j.got, j.file.size))}٪ از ${size(j.file.size)}، منتظر وصل شدن به تلویزیون` : partOf(j.got, j.file.size, j.rate ? (j.file.size - j.got) / j.rate * 1000 : null);
  $('sendMore').textContent = mine.length > 1 ? tr`بعد از این ${number(mine.length - 1)} فایل دیگر می‌رود.` : ''; $('sendMore').hidden = mine.length < 2;
  drawList();
}
/** The phone would sleep in the middle of it. A page on plain http is not given this, and is only told to stay open. */
function stayAwake() { navigator.wakeLock?.request('screen').then((l) => { screenLock = l; if (!jobs.length) l.release(); }).catch(() => {}); }
document.addEventListener('visibilitychange', () => { if (!document.hidden && jobs.length) stayAwake(); });
window.addEventListener('beforeunload', (e) => { if (jobs.length) e.preventDefault(); });

/* ---------- what the box has ---------- */
/** The answer of GET films, and which state.films.n it was of. */
let films = null, looksFor = null, lookAgain = false;
async function loadFilms() {
  if (!hasFilms() || tab !== 'films') return;
  if (looksFor === token) { lookAgain = true; return; }
  const asked = looksFor = token, before = acts, n = state.films.n;
  try { const r = await ask('films'); if (asked === token) { films = Object.assign(r, { n }); if (!acting && before === acts) sawPlaying(r.playing); drawFilms(); } } catch { /* the page says it when the TV is gone */ }
  if (looksFor === asked) looksFor = null;
  if (lookAgain) { lookAgain = false; loadFilms(); }
}
/** Each time the box told how it is (refresh() in app.js). */
function sawFilms(asked) {
  if (tab !== 'films') return;
  if (!acting && asked === acts) sawPlaying(state.films.playing);
  drawFilmsTile();
  if (!films || films.n !== state.films.n || films.films.some((f) => f.state === 'coming' || (f.state === 'waiting' && f.from !== 'phone'))) loadFilms();
}
/** The app goes over to another box. */
function otherFilms() {
  films = null; looksFor = null; playing = null; browsed = null; rows.clear(); stopped.clear(); drawnTracks = ''; again = null;
  ask4(null); drawPlaying(); drawSending(); for (const id of ['filmList', 'places', 'entries']) $(id).replaceChildren();
  $('browser').hidden = true; $('noFilms').hidden = true; $('mayNot').hidden = $('toFiles').hidden = true;
}
function drawFilms() {
  $('sendNot').hidden = canSend(); $('filmFromPhone').hidden = !canSend();
  drawList(); drawPlaces(); drawFilmsTile();
}

const rows = new Map();
/** Rows stay as they are while only their numbers change: a choice that is open in one is not shut, and no picture flickers. */
function drawList() {
  if (!films) return;
  const mine = new Set(jobs.filter((j) => j.token === token && !j.film).map((j) => j.id)), all = films.films.filter((f) => !mine.has(f.id));
  for (const id of rows.keys()) if (!all.some((f) => f.id === id)) { rows.get(id).node.remove(); rows.delete(id); }
  const nodes = all.map((f) => {
    const is = JSON.stringify([f.title, f.state, f.from, f.keep, f.seen, f.subs, f.at > 6e4, f.place, f.kind, stopped.has(f.id)]);
    let r = rows.get(f.id);
    if (r?.is !== is) { const n = filmRow(f); r?.node.replaceWith(n.node); r = { ...n, is }; rows.set(f.id, r); }
    r.tell(f); return r.node;
  });
  if (nodes.some((n, i) => $('filmList').children[i] !== n)) $('filmList').replaceChildren(...nodes);
  $('noFilms').hidden = !!films.films.length;
}
/** A film's own picture, once it is about to be seen; until then, and where there is none, its drawing. */
function still(path, kind) {
  const s = el('span', { className: 'still' }, drawing(kind));
  if (path) whenSeen(s, () => picture(path).then((src) => { if (src) s.firstChild.replaceWith(el('img', { src, alt: '' })); else pictures.delete(path); }));
  return s;
}
function filmRow(f) {
  // the box waits a while before it says that no more of it comes
  const half = f.from === 'phone' && (['waiting', 'stopped'].includes(f.state) || stopped.has(f.id));
  const ready = f.state === 'ready', said = el('small'), when = el('small', { className: 'when' }), bar = meter(0), pic = still(ready && f.kind === 'video' && 'films/picture?id=' + encodeURIComponent(f.id), f.kind);
  if (ready) pic.append(bar);
  const words = el('span', { className: 'words' }, named('b', f.title), said, ...(ready ? [] : [bar]), when);
  const top = el(ready ? 'button' : 'div', { className: 'film' }, pic, words), gone = () => remove(f);
  if (ready) top.onclick = () => play({ id: f.id });
  const keep = el('select', { ariaLabel: tr`کی پاک شود؟`, onchange: async () => { await tell('films/keep', { id: f.id, keep: keep.value }, tr`یادش ماند`); loadFilms(); } }, ...Object.entries(KEEP).map(([value, name]) => el('option', { value, textContent: name, selected: value === f.keep })));
  const buttons = ready ? [sign('play', tr`پخش`, top.onclick), ...(f.at > 6e4 && !f.seen ? [el('button', { className: 'small', textContent: tr`از اول`, onclick: () => play({ id: f.id, start: true }) })] : [])]
    : half ? [el('button', { className: 'small', textContent: tr`ادامه‌ی فرستادن`, disabled: !canSend(), onclick: () => goOn(f) })]
      : f.state === 'stopped' ? [el('button', { className: 'small', textContent: tr`دوباره`, onclick: async () => { await tell('films/again', { id: f.id }, tr`دوباره امتحان می‌کند`); loadFilms(); } })] : [];
  if (buttons.length) buttons[0].classList.add('first');
  const node = el('li', { className: f.state }, top, ...buttons, sign('bin', ready || half || f.state === 'stopped' ? tr`پاک کن` : tr`نمی‌خواهم`, gone), ...(half || f.state === 'stopped' ? [] : [keep]));
  node.dataset.film = f.id;
  const tellHow = (now) => {
    when.textContent = goes(now);
    if (ready) { refill(bar, now.length && (now.seen ? 1 : now.at / now.length)); bar.hidden = !now.length || !(now.seen || now.at > 6e4); said.textContent = [now.seen ? tr`دیده شده` : now.at > 6e4 && now.length ? tr`${about(now.length - now.at)} مانده` : now.length ? about(now.length) : size(now.size), now.subs && tr`زیرنویس دارد`, !boxHas(now) && tr`روی فلش`].filter(Boolean).join(tr`، `); return; }
    const much = now.size ? partOf(now.got, now.size) : now.got ? tr`${size(now.got)} رسیده` : '';
    bar.hidden = !now.size; refill(bar, now.size && now.got / now.size);
    said.textContent = f.state === 'stopped' ? now.said || tr`نشد` : (half ? tr`نیمه‌کاره مانده` : f.state !== 'coming' ? now.said || tr`در نوبت است` : f.from === 'phone' ? tr`دارد از گوشی می‌رسد` : tr`دارد دانلود می‌شود`)
      + ((half || f.state === 'coming' ? much : now.got) ? ': ' + much : '');
  };
  return { node, tell: tellHow };
}
const boxHas = (f) => f.place === 'box' || !!films?.places.find((p) => p.id === f.place)?.box;
/** The rest of a film from a phone: this one may still have it at hand. */
function goOn(f) {
  const j = stopped.get(f.id);
  if (j) { stopped.delete(f.id); return send([{ file: j.file, name: f.name, subs: j.subs, keep: f.keep, place: f.place }]); }
  again = f; toast(tr`همان فایل را دوباره انتخاب کن: \u2068${f.name}`); $('filmFiles').click();
}
async function remove(f) {
  if (!confirm(tr`«${f.title}» از تلویزیون پاک شود؟`)) return;
  if (await tell('films/remove', { id: f.id }, tr`پاک شد`)) { stopped.delete(f.id); await refresh(); loadFilms(); }
}

/* ---------- the files of the box and of a flash drive ---------- */
let browsed = null;                                      // { place, path, write, entries }
function drawPlaces() {
  $('mayNot').hidden = films.may;
  $('places').replaceChildren(...films.places.map((p) => {
    const b = el(films.may ? 'button' : 'div', { className: 'place' }, drawing(p.box ? 'box' : 'flash'), el('span', {}, el('b', { textContent: p.name }), meter(1 - p.free / p.total), el('small', { textContent: tr`${size(p.free)} خالی از ${size(p.total)}` })));
    if (films.may) b.onclick = () => browse(p.id, '');
    return b;
  }));
  if (browsed && !(films.may && films.places.some((p) => p.id === browsed.place))) { toast(tr`این فلش دیگر وصل نیست`); closeBrowser(); }
  $('places').hidden = !!browsed; $('toFiles').hidden = !films.may || !may('filesPage');
}
$('mayAsk').onclick = async () => { if (await tell('setup', { what: 'files' }, tr`روی تلویزیون اجازه بده`, 20)) loadFilms(); };
function closeBrowser() { browsed = null; $('browser').hidden = true; $('entries').replaceChildren(); $('places').hidden = false; }
async function browse(place, path) {
  const asked = token; $('browser').setAttribute('aria-busy', 'true');
  try {
    const r = await ask(`files?place=${encodeURIComponent(place)}&path=${encodeURIComponent(path)}`, null, 20);
    if (asked === token) { browsed = { ...r, place }; drawBrowser(); }
  } catch (e) { toast(why(e)); }
  $('browser').removeAttribute('aria-busy');
}
function drawBrowser() {
  const { place, path, write, entries } = browsed, p = films?.places.find((x) => x.id === place);
  $('browser').hidden = false; $('places').hidden = true;
  $('browseAt').textContent = path ? path.split('/').pop() : p?.name || '';
  $('noEntries').hidden = !!entries.length;
  $('entries').replaceChildren(...entries.map((x) => {
    const opens = x.dir || ['video', 'sound', 'picture', 'app'].includes(x.kind), what = { place, path: x.path };
    const pic = x.kind === 'video' ? still(`films/picture?place=${encodeURIComponent(place)}&path=${encodeURIComponent(x.path)}`, 'video') : el('span', { className: 'still plain' }, drawing(x.dir ? 'folder' : x.kind));
    const top = el(opens ? 'button' : 'div', { className: 'film' }, pic, el('span', { className: 'words' }, named('b', x.title || x.name), el('small', { textContent: x.dir ? tr`پوشه` : [{ sound: tr`آهنگ`, picture: tr`عکس`, app: tr`برنامه`, sub: tr`زیرنویس` }[x.kind], size(x.size)].filter(Boolean).join(tr`، `) })));
    if (opens) top.onclick = () => (x.dir ? browse(place, x.path) : play(what, x.kind === 'picture' ? tr`روی تلویزیون است` : x.kind === 'app' ? tr`اگر تلویزیون پرسید، «نصب» را بزن` : undefined));
    const bin = write && !hasFiles() && sign('bin', '', async () => {
      if (!confirm(x.dir ? tr`پوشه‌ی «${x.name}» با همه‌ی چیزهایی که داخلش است پاک شود؟` : tr`«${x.name}» پاک شود؟`)) return;
      if (await tell('files/remove', what, tr`پاک شد`, 60)) { browse(place, path); loadFilms(); }
    });
    if (bin) bin.ariaLabel = tr`پاک کردن ${x.name}`;
    return el('li', {}, top, ...(bin ? [bin] : []));
  }));
}
$('browseUp').onclick = () => { if (browsed.path) browse(browsed.place, browsed.path.split('/').slice(0, -1).join('/')); else closeBrowser(); };

/* ---------- on the TV's home ---------- */
/** One's own archive has a tile of the same kind (archive.js). */
const filmsOnHome = () => !!state?.tiles.some((t) => t.kind === 'films' && t.target !== 'archive');
function drawFilmsTile() { $('filmsTile').setAttribute('aria-pressed', String(filmsOnHome())); }
$('filmsTile').onclick = () => putOnHome(FILMS, !filmsOnHome(), 'films');
