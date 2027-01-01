'use strict';
// «سر ساعت، خودش» (docs/api.md): what comes onto the TV by itself at its hour, and the family's photos while nobody does anything.
// It stands on app.js, films.js, live.js, youtube.js and care.js: the lists, the searches and the pictures here are theirs.

/** An older box brings nothing by itself. */
const hasDaily = () => !!state && 'daily' in state;
const MOST_DAILY = 12;
/** The last word of GET daily, with the state.daily that it was of ([at]); and why there is none. */
let daily = null, dailyWrong = '', dailyAsks = false;
ICONS.clock = '<circle cx="12" cy="12" r="9"/><path d="M12 7v5.300l3.500 2"/>';

/* ---------- how it is said ---------- */
/** The week as this phone's language and country have it. Its days are those of the box: 1 is a Monday, 7 a Sunday. */
const WEEK = (() => {
  let first; try { const l = new Intl.Locale(ENGLISH && /^en-/i.test(navigator.language) ? navigator.language : LOCALE); first = (l.getWeekInfo?.() || l.weekInfo)?.firstDay; } catch { /* a phone too old to know */ }
  return Array.from({ length: 7 }, (_, i) => ((first || (ENGLISH ? 1 : 6)) + i - 1) % 7 + 1);
})();
const dayName = (d, weekday = 'long') => new Date(Date.UTC(2024, 0, d)).toLocaleDateString(LOCALE, { weekday, timeZone: 'UTC' });
/** «هر شب», «شنبه تا چهارشنبه», «هر روز جز جمعه». */
function daysIn({ days, time }) {
  const all = WEEK.filter((d) => days.includes(d)), firsts = all.filter((d) => !all.includes((d + 5) % 7 + 1));
  if (!all.length || all.length === 7) return time >= '19:00' || time < '04:00' ? tr`هر شب` : tr`هر روز`;
  if (all.length === 6) return tr`هر روز جز ${dayName(WEEK.find((d) => !all.includes(d)))}`;
  if (all.length === 1) return tr`هر ${dayName(all[0])}`;
  if (all.length > 2 && firsts.length === 1) return tr`${dayName(firsts[0])} تا ${dayName((firsts[0] + all.length - 2) % 7 + 1)}`;
  return tr`${all.slice(0, -1).map((d) => dayName(d)).join(tr`، `)} و ${dayName(all.at(-1))}`;
}
/** A day by the TV's clock, which is the one all of this goes by. */
function dayIs(ms) {
  const day = (x) => Math.floor(there(x) / 864e5), n = day(ms) - day(nowThere());
  return n === 0 ? tr`امروز` : n === 1 ? tr`فردا` : n === -1 ? tr`دیروز` : (ENGLISH ? 'on ' : '') + there(ms).toLocaleDateString(LOCALE, { ...(Math.abs(n) < 7 ? { weekday: 'long' } : { day: 'numeric', month: 'long' }), timeZone: 'UTC' });
}
const timeThere = (ms) => there(ms).toISOString().slice(11, 16);
/** When it comes next; the minute that runs still counts. */
function nextOf({ days, time }) {
  const now = nowThere(), [h, m] = time.split(':').map(Number), at = Math.floor(there(now) / 864e5) * 864e5 + (h * 60 + m) * 6e4 + (now - there(now));
  for (let i = 0; i < 8; i++) { const ms = at + i * 864e5; if (ms > now - 6e4 && (!days.length || days.includes(there(ms).getUTCDay() || 7))) return ms; }
  return at;
}
/** What became of its last turn. */
function wentHow(p) {
  if (!p.on) return tr`خاموش است و نمی‌آید`;
  const off = p.kind === 'sleep'; if (!p.went) return off ? tr`اولین بار ${dayIs(nextOf(p))} خاموش می‌شود` : tr`اولین بار ${dayIs(nextOf(p))} می‌آید`;
  const { at, how, why: wrong } = p.went, on = timeThere(at) === p.time ? dayIs(at) : tr`${dayIs(at)} ساعت ${hour(at)}`;
  if (off) return { played: tr`${on} خاموش شد`, no: tr`${on} گفتند هنوز نگاه می‌کنند`, stayed: tr`${on} نشد که بپرسد`, asleep: tr`${on} خودش خاموش بود`, off: tr`${on} خودش خاموش بود`, failed: wrong ? tr`${on} خاموش نشد: ${wrong}` : tr`${on} خاموش نشد` }[how] || '';
  return { played: tr`${on} پخش شد`, no: tr`${on} روی تلویزیون «نه» را زدند`, stayed: tr`${on} چیز دیگری روی تلویزیون بود و کسی جواب نداد`, asleep: tr`${on} تلویزیون خواب بود`, off: tr`${on} باکس خاموش بود`,
    failed: wrong ? tr`${on} باز نشد: ${wrong}` : tr`${on} باز نشد` }[how] || '';
}
const COMES = { live: tr`شبکه‌ی زنده`, tube: tr`تازه‌ترین ویدیوی کانال`, video: tr`ویدیوی یوتیوب`, film: tr`یک فیلم`, app: tr`برنامه`, link: tr`لینک`, photos: tr`عکس‌های خانواده`, sleep: tr`خاموش شدن تلویزیون` };

/* ---------- the list ---------- */
async function readDaily() {
  const asked = token, at = state.daily, r = await ask('daily');
  if (asked === token) daily = { ...r, at };
}
async function loadDaily() {
  if (dailyAsks || !hasDaily()) return;
  const asked = token; dailyAsks = true;
  try { await readDaily(); dailyWrong = ''; } catch (e) { if (asked === token) dailyWrong = why(e); }
  dailyAsks = false; if (asked === token) drawDaily();
}
/**
 * The box takes the whole list: it is read anew first, for another phone may have changed it. One that does so between the reading and
 * the sending has the box refuse it ([n], from v0.22 on), and then [change] is done to what stands there by now: nobody needs to hear of that.
 */
async function saveDaily(change) {
  const asked = token;
  try {
    await readDaily();
    for (let more = 3; ; more--) {
      if (asked !== token) return false;
      const { n, programs } = daily; let no = null;
      try { await ask('daily', { n, programs: change(programs).map(({ went, ...p }) => p) }); } catch (e) { if (e.status !== 409 || !more) throw e; no = e; }
      await readDaily(); if (!no) break;
      if (asked === token && daily.n === n) throw no;        // it is the list itself that will not do
    }
  } catch (e) { toast(why(e)); if (asked === token) drawDaily(); return false; }
  drawDaily(); return true;
}
/** Each time the box told how it is (refresh() in app.js). */
function sawDaily() {
  rowOf('dailyPage').hidden = $('restPart').hidden = !hasDaily();
  if (!hasDaily() || !['dailyPage', 'photosPage'].includes(tab)) return;
  if (daily?.at !== state.daily || (tab === 'photosPage' && daily.rest.photos !== photos.length)) loadDaily(); else drawDaily();
}
/** The app goes over to another box. */
function otherDaily() { daily = plan = pickAt = null; dailyWrong = ''; dailyAsks = false; turns.clear(); for (const id of ['dailyList', 'pickList', 'guideTimes']) $(id).replaceChildren(); }
/** Whoever went to send photos for the one that is being made comes back to it. */
OPENS.dailyPage = () => { drawDaily(); loadDaily(); if (plan?.away) { plan.away = false; fillPlan(); go('dailyForm'); } };

const turns = new Map();
/** A box from before v0.19 goes on with nothing after a power cut, and turns no TV off. */
const later = () => typeof daily?.again === 'boolean';
let againAsks = 0;
function drawDaily() {
  drawRest(); if (tab !== 'dailyPage') return;
  const all = daily?.programs || [], full = all.length >= MOST_DAILY;
  sayIn($('dailySaid'), daily ? (all.length ? '' : tr`هنوز چیزی نگذاشته‌ای. مثلاً اخبار می‌تواند هر شب ساعت ${digits('20:30')} خودش بیاید.`) : dailyWrong || tr`دارد از تلویزیون می‌پرسد…`);
  // a row stays the same one while only what is said in it changes
  for (const id of turns.keys()) if (!all.some((p) => p.id === id)) turns.delete(id);
  const nodes = all.map((p) => { const r = turns.get(p.id) || turnRow(); turns.set(p.id, r); r.tell(p); return r.node; });
  if (nodes.length !== $('dailyList').children.length || nodes.some((n, i) => $('dailyList').children[i] !== n)) $('dailyList').replaceChildren(...nodes);
  $('dailyAdd').hidden = !daily || full; $('dailyFull').hidden = !full;
  $('againPart').hidden = !later(); if (!againAsks) $('dailyAgain').setAttribute('aria-checked', String(!!daily?.again));
}
function turnRow() {
  let p; const at = el('span', { className: 'at' }), name = el('bdi'), days = el('small'), said = el('small', { className: 'said' }), on = el('button', { className: 'switch' }), now = sign('play', '', async () => {
    now.disabled = true; sayIn(word, p.kind === 'sleep' ? tr`دارد خاموش می‌شود…` : tr`دارد می‌آید…`); await act('daily/now', { id: p.id }, p.kind === 'sleep' ? tr`تلویزیون خاموش شد` : tr`${quoted(p.label)} روی تلویزیون آمد`, 70); now.disabled = false; sayIn(word, NOW); refresh();
  }), NOW = tr`همین حالا${''}`, word = el('span', { textContent: NOW }), bin = sign('bin', '', () => {
    if (confirm(tr`${quoted(p.label)} دیگر سر ساعت نیاید؟`)) saveDaily((all) => all.filter((x) => x.id !== p.id));
  });
  now.append(word); on.setAttribute('role', 'switch'); bin.classList.add('bin');
  on.onclick = async () => { const is = !p.on; on.setAttribute('aria-checked', String(is)); await saveDaily((all) => all.map((x) => (x.id === p.id ? { ...x, on: is } : x))); };
  const node = el('li', {}, el('div', { className: 'turn' }, el('span', { className: 'words' }, el('b', {}, at, ' ', name), days, said), on), el('div', { className: 'does' }, now, el('button', { className: 'small', textContent: tr`عوض کن`, onclick: () => editDaily(p) }), bin));
  return { node, tell(is) {
    p = is; const kind = COMES[p.kind]; node.classList.toggle('rests', !p.on); node.classList.toggle('wrong', p.on && p.went?.how === 'failed');
    sayIn(at, digits(p.time)); sayIn(name, p.label); sayIn(days, [daysIn(p), kind !== p.label && kind].filter(Boolean).join(' · ')); sayIn(said, wentHow(p));
    on.setAttribute('aria-checked', String(p.on)); on.ariaLabel = p.kind === 'sleep' ? tr`${p.label}: روشن` : tr`${p.label}: خودش بیاید`; bin.ariaLabel = tr`پاک کردن ${p.label}`;
  } };
}
$('dailyAdd').onclick = () => { plan = null; go('dailyKinds'); };
$('dailyAgain').onclick = async () => {
  const on = $('dailyAgain').getAttribute('aria-checked') !== 'true'; $('dailyAgain').setAttribute('aria-checked', String(on)); againAsks++;
  await tell('daily/again', { on }, on ? tr`بعد از رفتن برق ادامه می‌دهد` : tr`بعد از رفتن برق کاری نمی‌کند`); againAsks--; loadDaily();
};
$('dailyRest').onclick = () => { go('photosPage'); $('restPart').scrollIntoView({ block: 'center' }); };

/* ---------- what lies over the list: of what kind, which one, and when ---------- */
/** [plan]: the one that is being made or changed; [pickAt]: the list it is picked from. The page's parts are gone through by the trail, as YouTube's are. */
let plan = null, pickAt = null, dailyPane = 'dailyMain'; const dailyLeft = {};
function drawDailyPane() {
  const is = { dailyKinds: () => true, dailyPick: () => !!pickAt, dailyForm: () => !!plan?.kind }, next = trail.filter((p) => is[p]?.()).pop() || 'dailyMain', was = dailyPane;
  for (const k of $('dailyKinds').querySelectorAll('[data-kind]')) k.hidden = !({ live: hasLive, tube: hasYoutube, film: hasFilms, sleep: () => later() && state.care?.sleep }[k.dataset.kind] || (() => true))();
  if (next === was) return;
  const deeper = was === 'dailyMain' || trail.includes(was); dailyLeft[was] = { at: $('dailyPage').scrollTop, by: document.activeElement }; dailyPane = next;
  for (const p of ['dailyMain', ...Object.keys(is)]) $(p).hidden = p !== next;
  $('dailyPage').scrollTop = deeper ? 0 : dailyLeft[next]?.at || 0;
  (deeper ? $(next).querySelector('h2') : dailyLeft[next]?.by)?.focus({ preventScroll: true });
}
OVER.dailyKinds = OVER.dailyPick = OVER.dailyForm = drawDailyPane;
UNSAVED.push(() => !!plan && (plan.away || trail.includes('dailyForm')));
$('dailyKinds').onclick = (e) => { const kind = e.target.closest('[data-kind]')?.dataset.kind; if (kind === 'photos' || kind === 'sleep') planFor({ kind, value: '', label: COMES[kind] }); else if (kind) pickFrom(kind); };

/* which one: of what the box has */
/** A row to press: its picture, its name, and a line about it. */
const pickRow = (pic, name, said, onclick) => el('li', {}, el('button', { className: 'channel', onclick }, pic, el('span', { className: 'words' }, named('b', name), el('small', { textContent: said || '' }))));
/** The words in it, whatever stands between them. */
const hasWords = (text, q) => text.toLowerCase().replace(/[\u200c\s]/g, '').includes(q.toLowerCase().replace(/[\u200c\s]/g, ''));
/** [load] gives { parts: [{ name, rows }], next }: next brings the rest. [none]: nothing is there. [few]: the field is of use only for many of them. */
const PICKS = {
  live: { which: tr`کدام شبکه؟`, field: tr`شبکه یا برنامه`, load: channelsToPick, none: tr`چیزی پیدا نشد. کوتاه‌تر بنویس.` },
  tube: { which: tr`تازه‌ترین ویدیوی کدام کانال؟`, field: tr`لینک یا @نام یک کانال دیگر`, load: tubersToPick, none: tr`هنوز کانالی نداری. لینک یا @نامش را بالا بگذار.`, sends: anotherTuber, go: tr`اضافه کن` },
  film: { which: tr`کدام فیلم؟`, field: tr`اسم فیلم`, load: filmsToPick, none: tr`هنوز فیلمی روی باکس نیست.`, few: true },
  app: { which: tr`کدام برنامه؟`, field: tr`اسم برنامه`, load: appsToPick, none: tr`چیزی پیدا نشد. کوتاه‌تر بنویس.`, few: true },
  link: { which: tr`چه لینکی باز شود؟`, field: 'https://…', load: async () => ({ parts: [] }), none: '', sends: linkGiven, go: tr`بعدی` }
};
function pickFrom(kind) {
  const how = PICKS[kind], f = $('pickText'); pickAt = { kind, q: '', turn: 0 }; f.value = ''; f.placeholder = f.ariaLabel = how.field; f.type = kind === 'link' ? 'url' : 'text'; f.dir = kind === 'link' ? 'ltr' : 'auto';
  sayIn($('pickWhich'), how.which); $('pickForm').hidden = !!how.few; $('pickGo').hidden = !how.sends; sayIn($('pickGo'), how.go || ''); $('pickList').replaceChildren(); $('pickMore').hidden = true;
  go('dailyPick'); fillPick();
}
async function fillPick() {
  const mine = pickAt, turn = ++mine.turn, how = PICKS[mine.kind], isIt = () => mine === pickAt && turn === mine.turn; $('pickAgain').hidden = $('pickElse').hidden = true;
  if (!$('pickList').children.length) sayIn($('pickSaid'), mine.kind === 'link' ? '' : tr`دارد می‌آید…`);
  try {
    const { parts, next } = await how.load(mine.q); if (!isIt()) return;
    const some = parts.filter((p) => p.rows.length), n = some.reduce((m, p) => m + p.rows.length, 0);
    $('pickList').replaceChildren(...some.flatMap((p) => [...(p.name ? [el('li', { className: 'head' }, el('h3', { textContent: p.name }))] : []), ...p.rows]));
    if (how.few && !mine.q) $('pickForm').hidden = n < 9;
    sayIn($('pickSaid'), n ? '' : how.none); $('pickElse').hidden = !!n || mine.kind !== 'film'; mine.next = next; drawPickMore();
  } catch (e) { if (isIt()) { $('pickList').replaceChildren(); $('pickMore').hidden = true; sayIn($('pickSaid'), why(e)); $('pickAgain').hidden = false; } }
}
/** The rest of the channels comes as one gets near to it, or is asked for. */
function drawPickMore() { const b = $('pickMore'); b.hidden = !pickAt.next; if (pickAt.next) whenSeen(b, morePicks); }
async function morePicks() {
  const mine = pickAt, { next, turn } = mine || {}; if (!next) return;
  mine.next = null; $('pickMore').toggleAttribute('aria-busy', true); let r; try { r = await next(); } catch { r = { rows: [], next, wrong: true }; }
  $('pickMore').toggleAttribute('aria-busy', false); if (mine !== pickAt || turn !== mine.turn) return;
  $('pickList').append(...r.rows); mine.next = r.next; if (r.wrong) return; drawPickMore();
}
$('pickMore').onclick = morePicks; $('pickAgain').onclick = fillPick; $('pickElse').onclick = () => go('films');
let pickTyped = 0;
const pickWords = () => { clearTimeout(pickTyped); const q = $('pickText').value.trim(); if (pickAt && pickAt.kind !== 'link' && q !== pickAt.q) { pickAt.q = q; fillPick(); } };
$('pickText').oninput = () => { clearTimeout(pickTyped); pickTyped = setTimeout(pickWords, 300); };
$('pickForm').onsubmit = async (e) => {
  e.preventDefault(); const q = $('pickText').value.trim(), { sends } = PICKS[pickAt.kind]; if (!q) return $('pickText').focus();
  if (!sends) { pickWords(); return $('pickText').blur(); }
  clearTimeout(pickTyped); $('pickGo').disabled = true; sayIn($('pickSaid'), tr`کمی صبر کن…`);
  const mine = pickAt, wrong = await sends(q); $('pickGo').disabled = false; if (mine === pickAt) sayIn($('pickSaid'), wrong || '');
};

/** What one watches first: the favourites, those seen lately, and then all of them; or what the words find, as on the page of the channels. */
async function channelsToPick(q) {
  const some = (at, from = 0) => ask(listPath({ in: at, q }, from), null, 30), had = new Set(), row = (c) => {
    const { top, line } = channelTop(c, () => planFor({ kind: 'live', value: c.id, label: c.name, show: c.found })); sayIn(line, showsOf(c) || land(c.country || '') || '\u00a0'); return el('li', {}, top);
  }, rows = (channels) => channels.filter((c) => !had.has(c.id) && had.add(c.id)).map(row);
  const rest = (r, from) => (r.more && r.channels.length ? async () => { const n = from + r.channels.length, x = await some('', n); return { rows: rows(x.channels), next: rest(x, n) }; } : null);
  const [favs, seen, all] = q ? [null, null, await some('')] : await Promise.all([some('favorites'), some('recent'), some('')]);
  return { parts: q ? [{ rows: rows(all.channels) }] : [{ name: tr`علاقه‌مندی‌ها`, rows: rows(favs.channels) }, { name: tr`تازه دیده‌شده‌ها`, rows: rows(seen.channels.slice(0, 6)) }, { name: had.size ? tr`همه‌ی شبکه‌ها` : '', rows: rows(all.channels) }], next: rest(all, 0) };
}
async function tubersToPick(q) {
  if (!tube) { const asked = token, r = await ask('youtube'); if (asked === token) sawTubeAll(r); }
  const newest = (c) => tube.fresh.find((v) => v.channel === c.id)?.title, row = (c) => pickRow(logo(c, null), c.name, newest(c), () => planFor({ kind: 'tube', value: c.id, label: c.name }));
  return { parts: [{ name: tube.channels.length ? tr`کانال‌های من` : '', rows: tube.channels.filter((c) => !q || /^@|[./]/.test(q) || hasWords(c.name, q)).map(row) }] };
}
/** A channel by its link: the box finds it by making it one of one's own. */
async function anotherTuber(url) {
  const asked = token;
  try { const c = await changeTube('youtube/channels', { url }, 30); if (asked !== token) return; if (!isMine(c.id)) tube.channels.push(c); planFor({ kind: 'tube', value: c.id, label: c.name }); } catch (e) { return why(e); }
}
async function filmsToPick(q) {
  const all = (await ask('films')).films.filter((f) => f.state === 'ready' && ['video', 'sound'].includes(f.kind) && (!q || hasWords(f.title + f.name, q)));
  return { parts: [{ rows: all.map((f) => pickRow(pictureBox(f.kind, f.kind === 'video' && 'films/picture?id=' + encodeURIComponent(f.id)), f.title, f.length ? about(f.length) : size(f.size), () => planFor({ kind: 'film', value: f.id, label: f.title }))) }] };
}
async function appsToPick(q) {
  const all = apps.length ? apps : (await ask('apps')).apps;
  return { parts: [{ rows: all.filter((a) => !q || hasWords(a.label, q)).map((a) => pickRow(pictureBox('app', 'icon?pkg=' + encodeURIComponent(a.pkg)), a.label, '', () => planFor({ kind: 'app', value: a.pkg, label: a.label }))) }] };
}
/** A link of YouTube's is what it leads to; any other opens as it is. */
async function linkGiven(text) {
  const to = leadIn(text), url = /^https?:\/\//i.test(text) ? text : 'https://' + text;
  if (to?.video && hasYoutube()) { const v = told().find((x) => x.id === to.video); return void planFor({ kind: 'video', value: to.video, label: v?.title || COMES.video }); }
  if (to?.channel && hasYoutube()) { try { const c = await ask('youtube/channel?id=' + encodeURIComponent(to.channel), null, 25); return void planFor({ kind: 'tube', value: c.id, label: c.name }); } catch (e) { return why(e); } }
  let host; try { host = new URL(url).hostname; } catch { /* no link at all */ }
  if (!host?.includes('.')) return tr`این لینک نیست. کامل کپی‌اش کن و دوباره بگذار.`;
  planFor({ kind: 'link', value: url, label: host.replace(/^www\./, '') });
}

/* its picture, wherever it stands */
function pictureBox(kind, path) {
  const node = el('span', { className: 'logo plain', ariaHidden: 'true' }, drawing(kind));
  if (path) whenSeen(node, () => picture(path).then((src) => { if (src) node.replaceChildren(el('img', { src, alt: '' })); else pictures.delete(path); }));
  return node;
}
const pictureFor = ({ kind, value, label }) => (kind === 'live' ? logo({ id: value, name: label }) : kind === 'tube' ? logo({ id: value, name: label }, null) : kind === 'app' ? pictureBox('app', 'icon?pkg=' + encodeURIComponent(value))
  : kind === 'film' ? pictureBox('video', 'films/picture?id=' + encodeURIComponent(value)) : kind === 'video' ? pictureBox('video', pictureOf({ id: value })) : pictureBox({ photos: 'picture', sleep: 'moon' }[kind] || 'globe'));

/* ---------- when ---------- */
/** What a programme is called on every day of it, and the channel with it: the list and the TV say no more than this name. */
function nameOfShow(title, channel) {
  const show = title.replace(/\s*[،,:(–-]?\s*(قسمت|episode|ep\.?)\s*[\d۰-۹]+.*$/i, '').trim() || title, both = tr`${show}، ${channel}`;      // fa
  return both.length > 60 ? show.slice(0, 60) : both;
}
/** This one is to come: the hour and the days stay as they were chosen, if another one was there before it. [show]: the programme of the channel that is meant. */
function planFor({ kind, value, label, show }) {
  const had = plan || { time: kind === 'sleep' ? '01:00' : '20:30', days: [], some: false, on: true }; label = label.trim().slice(0, 60);
  plan = { ...had, kind, value, channel: label, label: show ? nameOfShow(show.title, label) : label, named: false, guide: [], note: null, ...(show && { time: timeThere(show.start) }) };
  if (tab !== 'dailyPage') go('dailyPage');
  fillPlan(); go('dailyForm');
}
function editDaily(p) { plan = { ...p, days: [...p.days], some: !!p.days.length, channel: p.label, named: true, guide: [], note: null }; fillPlan(); go('dailyForm'); }
/** Into the form, and what else is to be known of it. */
function fillPlan() {
  const mine = plan, asked = token, still = () => mine === plan && asked === token;
  $('planPic').replaceChildren(pictureFor(plan)); $('planName').value = plan.label; $('planTime').value = plan.time; $(plan.some ? 'planSome' : 'planAll').checked = true;
  sayIn($('planKeep'), plan.id ? tr`ذخیره کن` : plan.kind === 'sleep' ? tr`بگذار خودش خاموش شود` : tr`بگذار خودش بیاید`); sayIn($('planKind'), COMES[plan.kind]); drawPlan();
  if (plan.kind === 'live') ask('live/programmes?id=' + encodeURIComponent(plan.value), null, 20).then(({ programmes }) => { if (still()) { mine.guide = programmes; drawPlan(); } }).catch(() => {});
  if (plan.kind === 'film') ask('films').then((r) => { const f = r.films.find((x) => x.id === mine.value); if (still()) { mine.note = !f ? 'gone' : f.keep !== 'never' ? 'goes' : null; drawPlan(); } }).catch(() => {});
  if (plan.kind === 'photos') readDaily().then(() => { if (still()) { mine.note = daily.rest.photos ? null : 'none'; drawPlan(); } }).catch(() => {});
}
/** What can be done about it, before it is found out at its hour. */
const NOTES = {
  gone: { text: tr`این فیلم دیگر روی باکس نیست. یکی دیگر انتخاب کن.` },
  goes: { text: tr`این فیلم بعد از مدتی خودش از باکس پاک می‌شود و دیگر نمی‌آید.`, does: tr`پاک نشود`, async do() { const mine = plan; if (await tell('films/keep', { id: mine.value, keep: 'never' }, tr`می‌ماند تا خودت پاکش کنی`)) { mine.note = null; drawPlan(); } } },
  none: { text: tr`هنوز عکسی روی تلویزیون نیست.`, does: tr`فرستادن عکس`, do() { plan.away = true; go('photosPage'); } }
};
function drawPlan() {
  const p = plan, note = NOTES[p.note], times = [...new Map(p.guide.map((x) => [timeThere(x.start), x])).entries()];
  $('planNote').hidden = !note; sayIn($('planNoteText'), note?.text || ''); $('planNoteDo').hidden = !note?.does; sayIn($('planNoteDo'), note?.does || ''); $('planNoteDo').onclick = note?.do || null;
  $('planGuide').hidden = !times.length;
  if ($('guideTimes').guide !== p.guide) {
    $('guideTimes').guide = p.guide;
    $('guideTimes').replaceChildren(...times.map(([time, x]) => { const b = el('button', { type: 'button', onclick: () => { p.time = $('planTime').value = time; if (!p.named) p.label = $('planName').value = nameOfShow(x.title, p.channel); drawPlan(); } }, el('b', { textContent: digits(time) }), named('span', x.title)); b.dataset.time = time; return b; }));
  }
  for (const b of $('guideTimes').children) b.setAttribute('aria-pressed', String(b.dataset.time === p.time));
  $('planDays').hidden = !p.some; for (const b of $('planDays').children) b.setAttribute('aria-pressed', String(p.days.includes(Number(b.dataset.day))));
  $('planAbroad').hidden = $('sayAbroad').hidden; sayIn($('planAbroad'), $('sayAbroad').textContent);
  const like = { ...p, days: p.some ? p.days : [] }, day = (x) => (x.days.length ? x.days : WEEK), clash = daily?.programs.find((x) => x.on && x.id !== p.id && x.time === p.time && day(x).some((d) => day(like).includes(d)));
  sayIn($('planSays'), !p.time ? tr`ساعتش را هم بگذار` : p.some && !p.days.length ? tr`روزهایش را هم انتخاب کن` : [p.kind === 'sleep' ? tr`${daysIn(like)}، ساعت ${digits(p.time)} اول می‌پرسد، و اگر کسی نگوید که هنوز نگاه می‌کند، بعد از یک دقیقه خاموش می‌شود.` : tr`${daysIn(like)}، ساعت ${digits(p.time)} می‌آید. اولین بار ${dayIs(nextOf(like))}.`, clash && tr`همان ساعت ${quoted(clash.label)} هم هست، و فقط یکی‌شان می‌آید.`].filter(Boolean).join(' '));
}
$('planDays').append(...WEEK.map((d) => { const b = el('button', { type: 'button', textContent: dayName(d, 'short'), ariaLabel: dayName(d), onclick: () => { plan.days = plan.days.includes(d) ? plan.days.filter((x) => x !== d) : [...plan.days, d]; drawPlan(); } }); b.dataset.day = d; return b; }));
$('planAll').onchange = $('planSome').onchange = () => { plan.some = $('planSome').checked; drawPlan(); };
$('planTime').oninput = () => { plan.time = $('planTime').value; drawPlan(); };
$('planName').oninput = () => { plan.named = true; plan.label = $('planName').value; };
$('planOther').onclick = () => go('dailyKinds');
$('dailyForm').onsubmit = async (e) => {
  e.preventDefault(); const p = plan, label = $('planName').value.trim(), days = p.some && p.days.length < 7 ? [...p.days].sort() : [];
  if (!p.time) { toast(tr`ساعتش را هم بگذار`); return $('planTime').focus(); }
  if (p.some && !p.days.length) return toast(tr`روزهایش را هم انتخاب کن`);
  if (!label) { toast(tr`یک اسم هم برایش بنویس`); return $('planName').focus(); }
  const is = { time: p.time, days, kind: p.kind, value: p.value, label, on: p.id ? p.on : true }, first = nextOf(is), now = p.time === minute() && dayIs(first) === dayIs(nowThere()); $('planKeep').disabled = true;
  // one that another phone took off meanwhile is put there anew, and one that it turned off or on stays so: the form says nothing of that
  const done = await saveDaily((all) => (all.some((x) => x.id === p.id) ? all.map((x) => (x.id === p.id ? { ...is, id: p.id, on: is.on = x.on } : x)) : [...all, is]));
  $('planKeep').disabled = false; if (!done || p !== plan) return;
  plan = null; go('dailyPage'); drawDaily(); toast(!is.on ? tr`ذخیره شد، ولی خاموش است` : is.kind === 'sleep' ? tr`${dayIs(first)} ساعت ${digits(is.time)} خاموش می‌شود` : now ? tr`همین حالا می‌آید` : tr`${dayIs(first)} ساعت ${digits(is.time)} خودش می‌آید`);
};

/* ---------- from where one already is ---------- */
const mayDaily = () => hasDaily() && may('dailyPage');
/** On top of what comes on a channel (showGuide() in live.js), and beside each programme of it. */
const dailyDoor = (c) => (mayDaily() ? [el('li', { className: 'door' }, sign('clock', tr`هر روز سر ساعت`, () => { plan = null; planFor({ kind: 'live', value: c.id, label: c.name }); }))] : []);
const dailyShow = (c, p) => { if (!mayDaily()) return []; const b = sign('clock', '', () => { plan = null; planFor({ kind: 'live', value: c.id, label: c.name, show: p }); }); b.ariaLabel = tr`هر روز ساعت ${hour(p.start)}: ${p.title}`; return [b]; };
/** The newest of a channel of YouTube's: of one's own on the page, and of the one that lies over it. */
const dailyTuber = (c) => () => { const is = c(); if (is) { plan = null; planFor({ kind: 'tube', value: is.id, label: is.name }); } };
$('tubeDaily').onclick = dailyTuber(() => tube?.channels.find((c) => 'c:' + c.id === nook)); $('channelDaily').onclick = dailyTuber(() => opened);

/* ---------- the photos while nobody does anything ---------- */
let restAsks = 0;
function drawRest() {
  const r = daily?.rest; $('restNone').hidden = !r || r.photos > 0;
  if (r && !restAsks) {
    // a number that is none of these is shown as it is
    const all = [...document.getElementsByName('rest')], other = all.at(-1), odd = !all.slice(0, -1).some((x) => Number(x.value) === r.after); other.closest('label').hidden = !odd;
    if (odd) { other.value = r.after; sayIn(other.nextElementSibling, tr`${number(r.after)} دقیقه`); }
    for (const x of all) x.checked = Number(x.value) === r.after;
  }
  sayIn($('dailyRestNow'), !r ? '' : !r.after ? tr`خاموش` : r.photos ? tr`بعد از ${number(r.after)} دقیقه` : tr`هنوز عکسی نیست`);
}
for (const x of document.getElementsByName('rest')) x.onchange = async () => {
  const after = Number(x.value); restAsks++;
  await tell('daily/rest', { after }, after ? tr`بعد از ${number(after)} دقیقه بیکاری، عکس‌ها می‌آیند` : tr`عکس‌ها دیگر خودشان نمی‌آیند`); restAsks--; loadDaily();
};
$('restSend').onclick = () => $('photoFiles').click();
