'use strict';
// YouTube (docs/api.md): what is new on one's channels, and what is looked for; a tap plays it on the TV. It stands on
// app.js, films.js and live.js; what plays is steered by the bar of now.js. Only the box asks YouTube, never this phone.

/** An older box does not say it: there its tile only opens the app on the TV. */
const hasYoutube = () => !!state?.youtube;
/** The apps this page stands for. YouTube Music and the like have the same drawing, and only open. */
const isTube = (pkg) => /^yt$|youtube|smarttube|teamsmart/i.test(pkg || '') && !/music|kids|unplugged/i.test(pkg);
/** The one there is on this TV, to be opened as it is. */
const tubeApp = () => [...state.tiles.map((t) => t.target), ...apps.map((a) => a.pkg)].find(isTube);
const NO_WAY = 'تلویزیون به یوتیوب نرسید';

/** How long ago, in one word and a number; nothing where it is not known, or not yet. */
function since(at) {
  const m = Math.floor((Date.now() - at) / 6e4), d = Math.floor(m / 1440);
  if (!at || m < -5) return '';
  if (m < 2) return 'همین حالا';
  const [n, of] = m < 60 ? [m, 'دقیقه'] : m < 1440 ? [m / 60, 'ساعت'] : d < 7 ? [d, 'روز'] : d < 30 ? [d / 7, 'هفته'] : d < 365 ? [Math.min(11, d / 30), 'ماه'] : [d / 365, 'سال'];
  return `${number(Math.floor(n))} ${of} پیش`;
}

/* ---------- what the box has ---------- */
/** The last word of GET youtube; null: it was not asked yet. [tubeActs] grows with each change made here: an answer from before it is of no use. */
let tube = null, tubeAt = 0, tubeActs = 0, tubeWrong = '', tubeTurns = false;
function sawTubeAll(r) { tube = r; tubeAt = Date.now(); tubeWrong = ''; drawTube(); }
/** One question at a time; again while the box still reads the channels and somebody looks. */
async function askTube() {
  if (tubeTurns) return;
  tubeTurns = true; let late;
  do {
    const asked = token, before = tubeActs; late = false;
    try { const r = await ask('youtube'); if (asked === token && before === tubeActs) sawTubeAll(r); else { late = true; continue; } }
    catch (e) { if (asked === token && !tube) { tubeWrong = why(e); drawTube(); } }
    if (tube?.busy) await nap(2000);
  } while (tab === 'youtube' && token && !document.hidden && misses < 2 && !tubeWrong && (late || !tube || tube.busy));
  tubeTurns = false;
}
/** Each time the page is opened. */
function loadTube() {
  if (!hasYoutube()) return;
  drawTube(); askTube();
  for (const r of clips()) if (!r.node.querySelector('img')) r.look();       // one that did not come the last time
}
/** Each time the box told how it is (refresh() in app.js). */
function sawTube() {
  // the TV shows it by now
  if (comes?.there && (Date.now() > comes.there + 8000 || (isTube(on?.pkg) && on.title !== comes.before))) comes = null;
  if (tab !== 'youtube') return;
  drawTube();
  if (!tubeWrong && (!tube || tube.busy || Date.now() - tubeAt > 3e5)) askTube();
}
/** The app goes over to another box. */
function otherTube() {
  tube = sought = opened = comes = wanted = null; fresh = []; tubeAt = 0; tubeActs++; tubeWrong = ''; leaveTube();
  $('tubeFind').value = ''; for (const n of $('youtube').querySelectorAll('ul, .faces')) n.replaceChildren();
  if (tab === 'youtube') drawTube();
}
/** Its page is closed: neither a key nor a link is left behind. */
function leaveTube() { $('tubeKeyIn').value = $('tubeLink').value = ''; sayIn($('tubeKeySaid'), ''); sayIn($('tubeLinkSaid'), ''); $('tubeKey').open = whole.tubeFresh = whole.tubeSeen = false; }
OPENS.youtube = loadTube; LEAVES.youtube = leaveTube;

/* ---------- a video ---------- */
/** The one that is on its way to the TV: [there]: since when the TV has it, which takes some seconds more to show it. */
let comes = null, wanted = null;
/** The last one tapped is the one that stays, however slow the line is. */
async function watch(v) {
  if (comes?.id === v.id) return;
  navigator.vibrate?.(12);
  const first = !wanted; wanted = comes = { id: v.id, before: on?.title }; tellClips();
  if (!first) return;
  while (wanted) {
    const mine = wanted, done = await act('youtube/play', { id: mine.id });
    if (wanted !== mine) continue;
    wanted = null; tubeActs++;
    if (done) mine.there = Date.now(); else if (comes === mine) comes = null;
  }
  tellClips(); refresh(); if (tab === 'youtube') askTube();
}
const clips = () => [...$('youtube').querySelectorAll('ul')].flatMap((l) => [...(l.rows?.values() || [])]);
function tellClips() { for (const r of clips()) r.tell(); }

/** One video. Its row stays as it is, with its picture, while the words on it change. */
function clip(v) {
  const pic = el('i', {}, drawing('video')), long = el('em'), said = el('small', { className: 'when' }), by = named('small', v.by), path = 'youtube/picture?id=' + encodeURIComponent(v.id);
  const top = el('button', { className: 'clip', onclick: () => watch(v) }, el('span', { className: 'still' }, pic, long), el('span', { className: 'words' }, named('b', v.title), by, said)), node = el('li', {}, top);
  node.dataset.id = v.id;
  const tell = () => {
    const its = comes?.id === v.id, here = !its && isTube(on?.pkg) && on.title === v.title;
    top.classList.toggle('coming', its); if (its || here) top.setAttribute('aria-current', 'true'); else top.removeAttribute('aria-current');
    sayIn(long, v.live ? 'زنده' : v.length ? timeIn(v.length) : ''); long.classList.toggle('live', !!v.live);
    sayIn(by, v.by); sayIn(said, its ? 'دارد روی تلویزیون می‌آید…' : here ? 'روی تلویزیون' : v.live ? 'همین حالا زنده است' : since(v.at));
  };
  const look = () => whenSeen(node, () => { logos.push({ node: pic, path, none: () => pictures.delete(path) }); nextLogo(); });
  tell(); look();
  return { video: v, node, tell, look };
}
/** The rows of a list; one that is there already stays, with its picture. */
function drawClips(list, videos) {
  const had = list.rows || new Map();
  list.rows = new Map(videos.map((v) => { const r = had.get(v.id); if (r) Object.assign(r.video, v); return [v.id, r || clip({ ...v })]; }));
  const nodes = [...list.rows.values()].map((r) => { r.tell(); return r.node; });
  if (nodes.length !== list.children.length || nodes.some((n, i) => list.children[i] !== n)) list.replaceChildren(...nodes);
}
/** While they are asked for: their places. */
function drawWaiting(list) {
  if (list.querySelector('.wait')) return;
  list.rows = null; list.replaceChildren(...[1, 2, 3].map(() => el('li', { className: 'wait', ariaHidden: 'true' }, el('span', { className: 'clip' }, el('span', { className: 'still' }), el('span', { className: 'words' }, el('b'), el('small'))))));
}

/* ---------- the page ---------- */
/** How much of a long list is seen before all of it is asked for. */
const whole = { tubeFresh: false, tubeSeen: false }, SOME = { tubeFresh: 6, tubeSeen: 3 };
let fresh = [];
function drawPart(id, videos) {
  const some = whole[id] || videos.length <= SOME[id] + 1 ? videos : videos.slice(0, SOME[id]), more = $(id).querySelector('.all');
  drawClips($(id).querySelector('ul'), some);
  more.hidden = some.length === videos.length; sayIn(more, `${number(videos.length - some.length)} تای دیگر`);
}
for (const id of Object.keys(whole)) $(id).querySelector('.all').onclick = () => { whole[id] = true; const n = SOME[id]; drawTube(); $(id).querySelectorAll('.clip')[n]?.focus({ preventScroll: true }); };

function drawTube() {
  drawPane();
  const t = tube, may = settings(), some = !!t?.channels.length;
  const waits = !tubeWrong && (!t || (t.busy && !t.fresh.length));
  $('tubeHow').hidden = !t || t.key; sayIn($('tubeHow'), 'نتیجه‌ها روی خود تلویزیون می‌آید.' + (may ? ' اگر ته این صفحه کلید جست‌وجو بگذاری، همین‌جا می‌آید.' : ''));
  sayIn($('tubeSaid'), tubeWrong || (!t ? 'دارد از تلویزیون می‌پرسد…' : !some ? (may ? 'هنوز کانالی اینجا نیست. لینک یک کانال را پایین بگذار تا ویدیوهای تازه‌اش اینجا بیاید.' : 'بالا بنویس چه می‌خواهی ببینی.')
    : t.busy ? (t.fresh.length ? '' : 'دارد تازه‌ها را می‌گیرد…') : t.failed ? NO_WAY + (t.fresh.length ? '؛ این‌ها مال قبل است.' : '. اینترنت و فیلترشکنش را نگاه کن.') : t.fresh.length ? '' : 'این کانال‌ها هنوز ویدیویی ندارند.'));
  sayIn($('tubeBusy'), t?.busy && t.fresh.length ? 'تازه می‌شود…' : '');      // beside the heading: nothing moves under the finger
  $('tubeAgain').hidden = !tubeWrong && !(t?.failed && some && !t.busy);
  $('tubeFresh').classList.toggle('empty', !some && !waits);
  if (!t?.busy || !fresh.length) fresh = t?.fresh || [];                      // while they are read the list stays as it is under the finger
  if (waits && (!t || some)) { drawWaiting($('tubeFresh').querySelector('ul')); $('tubeFresh').querySelector('.all').hidden = true; }
  else drawPart('tubeFresh', fresh);
  $('tubeSeen').hidden = !t?.seen.length; drawPart('tubeSeen', t?.seen || []);
  $('tubeMine').hidden = !t || (!some && !may); $('tubeAdd').hidden = $('tubeKey').hidden = !t || !may;
  drawFaces($('tubeFaces'), t?.channels || []);
  $('tubeOpen').hidden = !tubeApp();
  $('tubeKeyWipe').hidden = !t?.key; sayIn($('tubeKeyNow'), t?.key ? 'گذاشته شده' : 'هنوز نیست');
  tellClips(); if (opened) drawChannelHead();
}
$('tubeAgain').onclick = () => { tubeWrong = ''; drawTube(); askTube(); };
$('tubeOpen').onclick = () => tell('open', { pkg: tubeApp() }, 'روی تلویزیون باز شد');

/** Channels in one line, each by its first letters. */
function drawFaces(line, channels) {
  const is = JSON.stringify(channels.map((c) => [c.id, c.name, !!c.mine]));
  if (line.dataset.is === is) return;
  line.dataset.is = is;
  line.replaceChildren(...channels.map((c) => el('button', { onclick: () => openChannel(c) }, logo(c, null), named('span', c.name), ...(c.mine ? [el('small', { textContent: 'کانال من' })] : []))));
}

/* ---------- what lies over it: what was found, and one channel ---------- */
let sought = null, opened = null, pane = 'tubeMain';
const PANES = ['tubeMain', 'tubeFound', 'tubeChannel'], left = {};
/** The one the trail ends in; each is come back to where it was left. */
function drawPane() {
  const next = trail.filter((p) => (p === 'tubeFound' && sought) || (p === 'tubeChannel' && opened)).pop() || 'tubeMain';
  if (next === pane) return;
  const deeper = PANES.indexOf(next) > PANES.indexOf(pane);
  left[pane] = { at: $('youtube').scrollTop, by: document.activeElement }; pane = next;
  for (const p of PANES) $(p).hidden = p !== next;
  if (next === 'tubeMain') $('tubeFind').value = '';                         // those words were of what is left now
  $('youtube').scrollTop = deeper ? 0 : left[next]?.at || 0;
  (deeper ? $(next).querySelector('h2') : left[next]?.by)?.focus({ preventScroll: true });
}
OVER.tubeFound = OVER.tubeChannel = drawPane;

const onTheTV = (q) => tell('link', { url: 'https://www.youtube.com/results?search_query=' + encodeURIComponent(q) }, 'روی تلویزیون باز شد');
/** Looks for these words: here where the box can, else on the TV itself, as an older box does. From the page's own box and from the one at home. */
async function seek(q) {
  if (!hasYoutube()) return onTheTV(q);
  if (!tube) { const asked = token; try { const r = await ask('youtube'); if (asked !== token) return false; sawTubeAll(r); } catch (e) { toast(why(e)); return false; } }
  if (!tube.key) return onTheTV(q);
  if (tab !== 'youtube') go('youtube');
  $('tubeFind').value = q; $('tubeFind').blur(); find4(q);
  return true;
}
async function find4(q) {
  const mine = sought = { q, busy: true };
  drawFound(); trail = trail.filter((p) => p !== 'tubeChannel'); go('tubeFound'); $('youtube').scrollTop = 0;
  try { Object.assign(mine, await ask('youtube/search?q=' + encodeURIComponent(q), null, 30)); } catch (e) { mine.wrong = why(e); mine.tv = e.tv; }
  mine.busy = false; if (sought === mine) drawFound();
}
$('tubeForm').onsubmit = (e) => { e.preventDefault(); const q = $('tubeFind').value.trim(); if (q) seek(q).then((done) => { if (done) $('tubeFind').blur(); }); };
function drawFound() {
  const { q, busy, wrong, tv, videos = [], channels = [] } = sought, list = $('tubeFound').querySelector('ul');
  $('tubeWords').replaceChildren(named('bdi', q));
  sayIn($('foundSaid'), busy ? 'دارد در یوتیوب می‌گردد…' : wrong || (videos.length ? `${number(videos.length)} ویدیو پیدا شد` : channels.length ? 'ویدیویی پیدا نشد.' : 'چیزی پیدا نشد. کوتاه‌تر یا جور دیگری بنویس.'));
  $('foundAgain').hidden = !wrong || !!tv; $('foundOnTV').hidden = !tv;
  drawFaces($('foundFaces'), channels); if (busy) drawWaiting(list); else drawClips(list, videos);
}
$('foundAgain').onclick = () => find4(sought.q);
$('foundOnTV').onclick = () => onTheTV(sought.q);

async function openChannel(c) {
  const mine = opened = { id: c.id, name: c.name, busy: true };
  drawChannel(); go('tubeChannel');
  try { Object.assign(mine, await ask('youtube/channel?id=' + encodeURIComponent(c.id), null, 25)); } catch (e) { mine.wrong = why(e); }
  mine.busy = false; if (opened === mine) drawChannel();
}
const isMine = (id) => !!tube?.channels.some((c) => c.id === id);
function drawChannel() {
  const { busy, wrong, videos = [] } = opened, list = $('tubeChannel').querySelector('ul');
  drawChannelHead();
  sayIn($('channelSaid'), busy ? 'دارد ویدیوهایش را می‌گیرد…' : wrong || (videos.length ? '' : 'این کانال ویدیویی ندارد.')); $('channelAgain').hidden = !wrong;
  if (busy) drawWaiting(list); else drawClips(list, videos);
}
function drawChannelHead() {
  const c = opened, head = $('channelHead'), is = c.id + c.name;
  if (head.dataset.is !== is) { head.dataset.is = is; $('channelFace').replaceChildren(logo(c, null)); $('channelName').replaceChildren(named('bdi', c.name)); }
  const mine = isMine(c.id), b = $('channelHold'); b.hidden = !settings() || !tube; b.classList.toggle('add', !mine); sayIn(b, mine ? 'از کانال‌های من بردار' : 'به کانال‌های من اضافه کن');
}
$('channelAgain').onclick = () => openChannel(opened);

/* ---------- which channels, and the key ---------- */
/** A change of the box's: what was asked before it says no more how it is. */
async function changeTube(path, body, seconds) {
  tubeActs++;
  try { return await ask(path, body, seconds); } finally { tubeActs++; }
}
$('channelHold').onclick = async () => {
  const { id, name } = opened, on = !isMine(id), b = $('channelHold');
  if (!on && !confirm(`«${name}» از کانال‌های من برود؟`)) return;
  b.disabled = true;
  try {
    const c = await changeTube('youtube/channels', { id, name, on }, 25);
    tube.channels = tube.channels.filter((x) => x.id !== id).concat(on ? c : []); if (!on) tube.fresh = tube.fresh.filter((v) => v.channel !== id);
    for (const x of sought?.channels || []) if (x.id === id) x.mine = on;
    if (sought?.channels) drawFaces($('foundFaces'), sought.channels);
    toast(on ? 'به کانال‌های من اضافه شد' : 'برداشته شد');
  } catch (e) { toast(why(e)); }
  b.disabled = false; drawTube(); askTube();
};
/** One field, one button, and what came of it in the line under them. */
function small(form, input, said, send) {
  $(form).onsubmit = async (e) => {
    e.preventDefault();
    const v = $(input).value.trim(), b = $(form).querySelector('button'), asked = token; if (!v || b.disabled) return;
    b.disabled = true; sayIn($(said), 'کمی صبر کن…');
    try { const done = await send(v); if (asked === token) { $(input).value = ''; sayIn($(said), done); } } catch (e2) { if (asked === token) sayIn($(said), why(e2)); }
    b.disabled = false; drawTube(); askTube();
  };
}
small('tubeAdd', 'tubeLink', 'tubeLinkSaid', async (url) => {
  const c = await changeTube('youtube/channels', { url }, 30);
  if (!isMine(c.id)) tube.channels.push(c);
  return `«\u2068${c.name}\u2069» اضافه شد.`;
});
small('tubeKeyForm', 'tubeKeyIn', 'tubeKeySaid', async (key) => { await changeTube('youtube/key', { key }, 25); tube.key = true; return 'کار کرد. از این به بعد نتیجه‌ی جست‌وجو همین‌جا می‌آید.'; });
$('tubeKeyWipe').onclick = async () => {
  if (!confirm('کلید جست‌وجو پاک شود؟')) return;
  try { await changeTube('youtube/key', { key: '' }, 20); tube.key = false; sayIn($('tubeKeySaid'), 'پاک شد.'); } catch (e) { sayIn($('tubeKeySaid'), why(e)); }
  drawTube();
};
