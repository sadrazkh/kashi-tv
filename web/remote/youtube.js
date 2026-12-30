'use strict';
// YouTube (docs/api.md): what is new on one's channels, and what is looked for; a tap plays it on the TV. It stands on
// app.js, films.js and live.js; what plays is steered by the bar of now.js. Only the box asks YouTube, never this page.

/** An older box does not say it: there its tile only opens the app on the TV. */
const hasYoutube = () => !!state?.youtube;
/** From 0.12: what is put by for later. */
const hasLater = () => state?.youtube > 1;
/** The apps this page stands for. YouTube Music and the like have the same drawing, and only open. */
const isTube = (pkg) => /^yt$|youtube|smarttube|teamsmart/i.test(pkg || '') && !/music|kids|unplugged/i.test(pkg);
/** The one there is on this TV, to be opened as it is. */
const tubeApp = () => [...state.tiles.map((t) => t.target), ...apps.map((a) => a.pkg)].find(isTube);
/** Somebody seeking for something: from then on it is said what else there is where the results do not come here (drawHow). */
let seeking = false;
const NO_CHANNELS = tr`هنوز کانالی اینجا نیست. لینک یک کانال را پایین بگذار تا ویدیوهای تازه‌اش اینجا بیاید.`;

/** How long ago, in one word and a number; nothing where it is not known, or not yet. */
function since(at) {
  const m = Math.floor((Date.now() - at) / 6e4), d = Math.floor(m / 1440);
  if (!at || m < -5) return '';
  if (m < 2) return tr`همین حالا`;
  const [n, ago] = m < 60 ? [m, (x) => tr`${x} دقیقه پیش`] : m < 1440 ? [m / 60, (x) => tr`${x} ساعت پیش`] : d < 7 ? [d, (x) => tr`${x} روز پیش`] : d < 30 ? [d / 7, (x) => tr`${x} هفته پیش`] : d < 365 ? [Math.min(11, d / 30), (x) => tr`${x} ماه پیش`] : [d / 365, (x) => tr`${x} سال پیش`];
  return ago(number(Math.floor(n)));
}

/* ---------- what the box has ---------- */
/** The last word of GET youtube; null: it was not asked yet. [tubeActs] grows with each change made here: an answer from before it is of no use. */
let tube = null, tubeAt = 0, tubeActs = 0, tubeWrong = '', tubeTurns = false;
function sawTubeAll(r) { tube = r; tubeAt = Date.now(); tubeWrong = ''; drawTube(); }
/** One question at a time; again while the box still reads the channels and somebody seeking. */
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
  if (nook.startsWith('c:')) readChannel(nook.slice(2));
}
/** Each time the box told how it is (refresh() in app.js). */
function sawTube() {
  // the TV shows it by now
  const nameless = !!comes?.video.nameless, other = isTube(on?.pkg) && !comes?.before.includes(on.title) && (!nameless || !!on.title);
  if (comes?.there && (Date.now() > comes.there + 8000 || other || (isTube(on?.pkg) && on.title === comes.video.title))) {
    if (nameless && other) Object.assign(comes.video, { title: on.title, by: on.by || '', nameless: false });      // so its picture stays with it
    comes = null;
  }
  if (tab !== 'youtube') return;
  drawTube();
  if (!tubeWrong && (!tube || tube.busy || Date.now() - tubeAt > 3e5)) askTube();
}
/** The app goes over to another box. */
function otherTube() {
  tube = sought = opened = comes = wanted = null; fresh = row = shelved = []; nook = 'new'; channelsRead.clear(); tubeAt = 0; tubeActs++; tubeWrong = ''; leaveTube();
  $('tubeFind').value = ''; $('tubeGroups').dataset.is = $('tubeStill').dataset.id = ''; for (const n of $('youtube').querySelectorAll('ul, .faces, .chips')) n.replaceChildren();
  if (tab === 'youtube') drawTube();
}
/** Its page is closed: no link is left behind. */
function leaveTube() { $('tubeLink').value = ''; sayIn($('tubeLinkSaid'), ''); seeking = false; }
OPENS.youtube = loadTube; LEAVES.youtube = leaveTube;

/* ---------- a video ---------- */
/**
 * The one that is on its way to the TV. [there]: since when the TV has it, which takes some seconds more to show it.
 * [before]: what the TV shows until then, also of the ones tapped just before it. The app may call it otherwise than its channel does.
 */
let comes = null, wanted = null;
/** The list the one on the TV was taken out of: the next one and the one before are its neighbours there. */
let row = [];
/** The last one tapped is the one that stays, however slow the line is. False: the TV did not take it, which was said. */
async function watch(v, list = row) {
  if (comes?.id === v.id) return;
  navigator.vibrate?.(12);
  const first = !wanted; row = [...list]; wanted = comes = { id: v.id, video: v, before: comes ? [...comes.before, comes.video.title] : [on?.title] }; tellClips(); drawDeck();
  if (!first) return;
  let done;
  while (wanted) {
    const mine = wanted; done = await act('youtube/play', { id: mine.id });
    if (wanted !== mine) continue;
    wanted = null; tubeActs++;
    if (done) mine.there = Date.now(); else if (comes === mine) comes = null;
  }
  tellClips(); drawDeck(); refresh(); if (tab === 'youtube') askTube();
  return done;
}
/** The list on the page that a row of it is in. */
const listOf = (node) => (node.closest('#tubeFound') ? sought.videos : node.closest('#tubeChannel') ? opened.videos : shelved) || [];

/* ---------- what is on ---------- */
const told = () => [row, tube?.fresh, tube?.kept, tube?.seen, shelved, sought?.videos, opened?.videos].flatMap((l) => l || []);
/** The one on the TV, where it is one that was told of here: its picture and its channel are known then. */
const onVideo = () => (comes ? comes.video : isTube(on?.pkg) && on.title ? told().find((v) => v.title === on.title) || null : null);
function drawDeck() {
  const v = onVideo(), here = !comes && isTube(on?.pkg), can = (what) => here && on.can.includes(what), shown = !!comes || here;
  $('tubeDeck').classList.toggle('on', shown); $('tubeDeck').classList.toggle('loading', !!comes); $('tubeOpen').hidden = !tubeApp(); $('tubeStar').hidden = !hasLater();
  if (!shown) return;
  nameNow($('tubeTitle'), v?.title || on.title || on.app); sayIn($('tubeBy'), v?.by || on?.by || '');
  sayIn($('tubeNow'), comes || on.state === 'loading' ? tr`دارد روی تلویزیون می‌آید…` : on.state === 'paused' ? tr`نگه داشته شده` : v?.live ? tr`زنده، روی تلویزیون` : tr`روی تلویزیون`);
  const still = $('tubeStill'), id = v?.id || '-';
  if (still.dataset.id !== id) { still.dataset.id = id; const pic = el('i', {}, drawing('video')); still.replaceChildren(pic); if (v) { logos.push({ node: pic, path: pictureOf(v) }); nextLogo(); } }
  $('tubeTime').classList.toggle('none', !can('seek') || !on.length); if (can('seek')) rails.tube();
  const b = $('tubeToggle'); if (here) drawToggle(b); else if (!b.dataset.what) { b.dataset.what = 'pause'; b.replaceChildren(drawing('pause'), tr`نگه‌دار`); }
  b.disabled = !can('toggle'); $('tubeBack').disabled = $('tubeFwd').disabled = !can('seek') && !can('by'); $('tubeAnew').disabled = !can('seek');
  $('tubePrev').disabled = !neighbour(-1) && !can('prev'); $('tubeNext').disabled = !neighbour(1) && !can('next');
  $('tubeWho').disabled = !v?.channel; $('tubeStar').disabled = !v; $('tubeStar').setAttribute('aria-pressed', String(!!v && isKept(v.id)));
}
/** What stands beside the one that is on: in the list it was taken out of, else in the one on the page. */
function neighbour(n) {
  const v = onVideo(); if (!v) return null;
  const list = [row, shelved].find((l) => l.some((x) => x.id === v.id)) || [];
  return list[list.findIndex((x) => x.id === v.id) + n] || null;
}
const beside4 = (n, what) => () => { const v = neighbour(n); if (v) watch(v, row.some((x) => x.id === v.id) ? row : shelved); else if (!comes) skip(what); };
$('tubePrev').onclick = beside4(-1, 'prev');
$('tubeNext').onclick = beside4(1, 'next');
$('tubeToggle').onclick = toggleNow;
$('tubeBack').onclick = () => nowBy(-10000);
$('tubeFwd').onclick = () => nowBy(10000);
$('tubeAnew').onclick = () => steer({ do: 'seek', to: 0 }, { at: 0 });
$('tubeStar').onclick = () => { const v = onVideo(); if (v) putBy(v, !isKept(v.id)); };
$('tubeWho').onclick = () => { const v = onVideo(); if (!v?.channel) return; if (isMine(v.channel)) { pickNook('c:' + v.channel); $('tubeGroups').scrollIntoView({ block: 'start' }); } else openChannel({ id: v.channel, name: v.by }); };

/* ---------- put by for later ---------- */
const isKept = (id) => !!tube?.kept?.some((v) => v.id === id);
async function putBy(v, on) {
  if (!tube?.kept) return;
  navigator.vibrate?.(12);
  const first = on && !tube.kept.length, set = (is) => { tube.kept = [...(is ? [{ ...v }] : []), ...tube.kept.filter((x) => x.id !== v.id)]; drawTube(); };
  set(on);
  try { await changeTube('youtube/keep', { id: v.id, on }); if (first) toast(tr`به «بعداً» رفت، بالای فهرست`); } catch (e) { toast(why(e)); if (tube) set(!on); }
}

const clips = () => [...$('youtube').querySelectorAll('ul')].flatMap((l) => [...(l.rows?.values() || [])]);
function tellClips() { for (const r of clips()) r.tell(); }

const pictureOf = (v) => 'youtube/picture?id=' + encodeURIComponent(v.id);
/** One video. Its row stays as it is, with its picture, while the words on it change. */
function clip(v) {
  const pic = el('i', {}, drawing('video')), long = el('em'), said = el('small', { className: 'when' }), by = named('small', v.by), path = pictureOf(v);
  const top = el('button', { className: 'clip', onclick: () => watch(v, listOf(node)) }, el('span', { className: 'still' }, pic, long), el('span', { className: 'words' }, named('b', v.title), by, said)), node = el('li', {}, top);
  node.dataset.id = v.id;
  const star = hasLater() && el('button', { className: 'star', ariaLabel: tr`برای بعد: ${v.title}`, onclick: () => putBy(v, !isKept(v.id)) }, drawing('star')); if (star) node.append(star);
  const tell = () => {
    const its = comes?.id === v.id, here = !its && isTube(on?.pkg) && on.title === v.title;
    top.classList.toggle('coming', its); if (its || here) top.setAttribute('aria-current', 'true'); else top.removeAttribute('aria-current');
    star?.setAttribute?.('aria-pressed', String(isKept(v.id)));
    sayIn(long, v.live ? tr`زنده${''}` : v.length ? timeIn(v.length) : ''); long.classList.toggle('live', !!v.live);
    sayIn(by, v.by); sayIn(said, its ? tr`دارد روی تلویزیون می‌آید…` : here ? tr`روی تلویزیون` : v.live ? tr`همین حالا زنده است` : since(v.at));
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
/** The part of it that is seen: 'new', 'kept', 'seen', or 'c:…', one of the channels. [shelved]: its videos. [fresh]: what is new, as it is on the page. */
let nook = 'new', shelved = [], fresh = [];
/** What each of the channels has, as it was asked for: { videos, busy, wrong }. */
const channelsRead = new Map();
const nooks = () => [['new', tr`تازه‌ها`], ...(tube.kept?.length ? [['kept', tr`بعداً`]] : []), ...(tube.seen.length ? [['seen', tr`دیده‌ها`]] : []), ...tube.channels.map((c) => ['c:' + c.id, c.name])];
function pickNook(id) { nook = id; drawTube('smooth'); if (id.startsWith('c:')) readChannel(id.slice(2)); }
async function readChannel(id) {
  const had = channelsRead.get(id); if (had?.busy) return;
  const mine = { videos: had?.videos, busy: true }; channelsRead.set(id, mine); drawTube();
  try { mine.videos = (await ask('youtube/channel?id=' + encodeURIComponent(id), null, 25)).videos; } catch (e) { mine.wrong = why(e); }
  mine.busy = false; if (channelsRead.get(id) === mine && tab === 'youtube') drawTube();
}

function drawTube(behavior) {
  drawPane(); drawDeck();
  const t = tube, may = settings(), some = !!t?.channels.length, list = $('tubeShelf').querySelector('ul');
  if (t && !nooks().some(([id]) => id === nook)) nook = 'new';
  const all = t ? nooks() : [], line = $('tubeGroups'), is = JSON.stringify(all), c = nook.startsWith('c:') ? t.channels.find((x) => 'c:' + x.id === nook) : null;
  line.hidden = all.length < 2;
  if (line.dataset.is !== is) { line.dataset.is = is; line.replaceChildren(...all.map(([id, name]) => { const b = named('button', name, { onclick: () => pickNook(id) }); b.dataset.part = id; return b; })); behavior ??= 'auto'; }
  for (const b of line.children) b.setAttribute('aria-pressed', String(b.dataset.part === nook));
  if (behavior) alongTo(line, behavior);

  drawHow();
  if (!t?.busy || !fresh.length) fresh = t?.fresh || [];                      // while they are read the list stays as it is under the finger
  const read = c && channelsRead.get(c.id), old = nook === 'new', busy = c ? !read || read.busy : old && !!t?.busy;
  shelved = c ? read?.videos || fresh.filter((v) => v.channel === c.id) : nook === 'kept' ? t.kept : nook === 'seen' ? t.seen : fresh;
  const waits = !tubeWrong && !shelved.length && (!t || busy);
  sayIn($('tubeShelfName'), c?.name || (shelved.length ? tr`${number(shelved.length)} ویدیو` : '')); sayIn($('tubeBusy'), busy && shelved.length ? tr`تازه می‌شود…` : '');      // beside the heading: nothing moves under the finger
  $('tubeDrop').hidden = !c || !may; $('tubeDaily').hidden = !c || !mayDaily(); $('tubeShelfHead').hidden = !$('tubeShelfName').textContent;
  sayIn($('tubeSaid'), tubeWrong || (!t ? tr`دارد از تلویزیون می‌پرسد…` : c ? (busy ? (shelved.length ? '' : tr`دارد ویدیوهایش را می‌گیرد…`) : read.wrong || (shelved.length ? '' : tr`این کانال ویدیویی ندارد.`))
    : !old ? '' : !some ? (may ? NO_CHANNELS : tr`بالا بنویس چه می‌خواهی ببینی.`)
    : t.busy ? (t.fresh.length ? '' : tr`دارد تازه‌ها را می‌گیرد…`) : t.failed ? (t.fresh.length ? tr`تلویزیون به یوتیوب نرسید؛ این‌ها مال قبل است.` : tr`تلویزیون به یوتیوب نرسید. اینترنت و فیلترشکنش را نگاه کن.`) : t.fresh.length ? '' : tr`کانال‌هایت چیز تازه‌ای نگذاشته‌اند.`));
  $('tubeAgain').hidden = !tubeWrong && !(c ? read?.wrong : old && t?.failed && some && !t.busy);
  if (waits && (!t || some)) drawWaiting(list); else drawClips(list, shelved);
  $('tubeMine').hidden = !t || !may;
  tellClips(); if (opened) drawChannelHead();
}
$('tubeAgain').onclick = () => { if (nook.startsWith('c:') && !tubeWrong) return readChannel(nook.slice(2)); tubeWrong = ''; drawTube(); askTube(); };
$('tubeOpen').onclick = () => tell('open', { pkg: tubeApp() }, tr`روی تلویزیون باز شد`);

/** Channels in one line, each by its first letters. */
function drawFaces(line, channels) {
  const is = JSON.stringify(channels.map((c) => [c.id, c.name, !!c.mine]));
  if (line.dataset.is === is) return;
  line.dataset.is = is;
  line.replaceChildren(...channels.map((c) => el('button', { onclick: () => openChannel(c) }, logo(c, null), named('span', c.name), ...(c.mine ? [el('small', { textContent: tr`کانال من` })] : []))));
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
  $('tubeDeck').hidden = next !== 'tubeMain';
  if (next === 'tubeMain') $('tubeFind').value = '';                         // those words were of what is left now
  $('youtube').scrollTop = deeper ? 0 : left[next]?.at || 0;
  (deeper ? $(next).querySelector('h2') : left[next]?.by)?.focus({ preventScroll: true });
}
OVER.tubeFound = OVER.tubeChannel = drawPane;

const TUBE = 'https://www.youtube.com/', resultsOf = (q) => TUBE + (q ? 'results?search_query=' + encodeURIComponent(q) : '');
/** Opens on the TV what one goes on in with the arrows: the phone turns to them, unless somebody left for another page meanwhile. */
async function onTheTV(url) {
  const was = tab;
  if (!await tell('link', { url }, tr`روی تلویزیون باز شد. با جهت‌نما یکی را انتخاب کن.`)) return false;
  if (tab === was) goOnThere();
  return true;
}
/** Looks for these words: here where the box can, else on the TV itself. From the page's own box and from the one at home. A link is no words. */
async function seek(q) {
  const to = leadIn(q); if (to) return follow(to);
  if (/(^|[^\w-])(youtube\.com|youtu\.be)\//i.test(q)) { toast(tr`این لینک به ویدیویی نمی‌رسد. دوباره کپی‌اش کن.`); return false; }
  if (!hasYoutube()) return onTheTV(resultsOf(q));
  if (!tube) { const asked = token; try { const r = await ask('youtube'); if (asked !== token) return false; sawTubeAll(r); } catch (e) { toast(why(e)); return false; } }
  if (!tube.key) return onTheTV(resultsOf(q));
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
$('tubeFind').onfocus = () => { seeking = true; drawTube(); };
$('tubeFind').oninput = drawHow;
// beside the phone's keyboard there is room for the words and what stands under them, as on the page of the live TV
room?.addEventListener('resize', () => {
  if (document.activeElement !== $('tubeFind') || room.height >= screen.height - 180) return;
  document.documentElement.toggleAttribute('data-finding', true); window.scrollTo(0, 0); $('tubeForm').scrollIntoView({ block: 'start' });
});
$('tubeForm').onsubmit = (e) => { e.preventDefault(); const q = $('tubeFind').value.trim(); if (q) seek(q).then((done) => { if (done) $('tubeFind').blur(); }); };
function drawFound() {
  const { q, busy, wrong, tv, videos = [], channels = [] } = sought, list = $('tubeFound').querySelector('ul');
  $('tubeWords').replaceChildren(named('bdi', q));
  sayIn($('foundSaid'), busy ? tr`دارد در یوتیوب می‌گردد…` : wrong || (videos.length ? tr`${number(videos.length)} ویدیو پیدا شد` : channels.length ? tr`ویدیویی پیدا نشد.` : tr`چیزی پیدا نشد. کوتاه‌تر یا جور دیگری بنویس.`));
  $('foundAgain').hidden = !wrong || !!tv; $('foundElse').hidden = $('foundOnTV').hidden = $('foundHere').hidden = !tv; $('foundHere').href = resultsOf(q);
  drawFaces($('foundFaces'), channels); if (busy) drawWaiting(list); else drawClips(list, videos);
}
$('foundAgain').onclick = () => find4(sought.q);
$('foundOnTV').onclick = () => onTheTV(resultsOf(sought.q));

/* ---------- a link ---------- */
const LINK = /(^|[^\w.@/=%-])(?:https?:\/\/)?(?:(?:www|m|music)\.)?(youtube\.com|youtu\.be)\/([\p{L}\p{M}\p{N}\-_.~:/?#@!$&'()*+,;=%]*)/giu;
/**
 * Where a text leads on YouTube, by the first link in it that leads anywhere: to a { video }, to a { channel }, or to a { page } that only
 * the TV itself can open: a channel by its name, for the box finds none by that without putting it among one's own, or a playlist. Null:
 * nowhere. All of it goes on to the box, so only an id or a name is taken out of the link, and only a whole one.
 */
function leadIn(text) {
  const video = (s) => (/^[\w-]{11}$/.test(s) && !/^(videoseries|live_stream)$/.test(s) ? { video: s } : null);      // these two stand in embed/ where an id does
  const named = (before, s) => (/^[\p{L}\p{M}\p{N}._·-]{1,100}$/u.test(s) ? { page: before + encodeURIComponent(s) } : null);
  const plain = (s) => { try { return decodeURIComponent(s); } catch { return ''; } }, whole = text.trim();
  if (/^@\S+$/.test(whole)) return named('@', whole.slice(1));
  for (const [, , host, rest] of text.matchAll(LINK)) {
    const [path, query] = rest.replace(/[.,;:!?'()*&]+$/, '').split('#')[0].split('?'), [first = '', second = ''] = path.split('/').filter(Boolean).map(plain), asked = new URLSearchParams(query);
    const to = host.toLowerCase() === 'youtu.be' ? video(first) : first === 'watch' ? video(asked.get('v')) : /^(shorts|live|embed|v)$/.test(first) ? video(second)
      : first === 'channel' ? (/^UC[\w-]{22}$/.test(second) ? { channel: second } : null) : first[0] === '@' ? named('@', first.slice(1)) : /^(c|user)$/.test(first) ? named(first + '/', second)
      : first === 'playlist' && /^[\w-]{10,64}$/.test(asked.get('list')) ? { page: 'playlist?list=' + asked.get('list') } : null;
    if (to) return to;
  }
  return null;
}
/** Goes there. False: it did not work, which was said. */
async function follow({ video, channel, page }) {
  $('tubeFind').blur();
  if (!state) await refresh();                           // the app was only just opened, by the link
  if (page) return onTheTV(TUBE + page);
  if (!hasYoutube()) return channel ? onTheTV(TUBE + 'channel/' + channel) : tell('link', { url: TUBE + 'watch?v=' + video }, tr`روی تلویزیون باز شد`);
  go('youtube'); $('youtube').scrollTop = 0;
  if (channel) openChannel(tube?.channels.find((c) => c.id === channel) || { id: channel, name: tr`یک کانال` });
  else { const v = told().find((x) => x.id === video) || { id: video, title: tr`یک ویدیو`, by: '', at: 0, length: 0, nameless: true }; if (await watch(v, [v]) === false) return false; }
  $('tubeFind').value = ''; drawHow();
  return true;
}
/** What was copied, or what another app shared with the phone's (web/app/shell.js). True: there was a link of YouTube's in it, and it was seen to. */
async function playLink(text) { const to = leadIn(String(text ?? '')); if (to) await follow(to); return !!to; }

/** Where the results do not come here: the same words in this phone's own YouTube, out of which a link comes back. The button for that one is there from the beginning: whoever has copied one looks for it. */
function drawHow() {
  const q = $('tubeFind').value.trim(), asks = seeking || !!q, mayPaste = !!navigator.clipboard?.readText;      // the page of the home network is plain http, where the clipboard is not given
  $('tubePaste').hidden = !mayPaste; $('tubeHow').querySelector('.hint').hidden = $('tubeHere').hidden = !asks;
  $('tubeHow').hidden = !tube || tube.key || !(asks || mayPaste); $('tubeHere').href = resultsOf(q);
}
$('tubePaste').onclick = async () => {
  let text;
  try { text = await navigator.clipboard.readText(); } catch { return toast(tr`گوشی اجازه نداد. انگشتت را روی کادر بالا نگه دار و لینک را بچسبان.`); }
  if (!await playLink(text)) toast(tr`در چیزی که کپی کرده‌ای لینک یوتیوب نبود. لینک ویدیو را کپی کن و دوباره بزن.`);
};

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
  sayIn($('channelSaid'), busy ? tr`دارد ویدیوهایش را می‌گیرد…` : wrong || (videos.length ? '' : tr`این کانال ویدیویی ندارد.`)); $('channelAgain').hidden = !wrong;
  if (busy) drawWaiting(list); else drawClips(list, videos);
}
function drawChannelHead() {
  const c = opened, head = $('channelHead'), is = c.id + c.name;
  if (head.dataset.is !== is) { head.dataset.is = is; $('channelFace').replaceChildren(logo(c, null)); $('channelName').replaceChildren(named('bdi', c.name)); }
  const mine = isMine(c.id), b = $('channelHold'); b.hidden = !settings() || !tube; b.classList.toggle('add', !mine); $('channelDaily').hidden = !mayDaily(); sayIn(b, mine ? tr`از کانال‌های من بردار` : tr`به کانال‌های من اضافه کن`);
}
$('channelAgain').onclick = () => openChannel(opened);

/* ---------- which channels ---------- */
/** A change of the box's: what was asked before it says no more how it is. */
async function changeTube(path, body, seconds) {
  tubeActs++;
  try { return await ask(path, body, seconds); } finally { tubeActs++; }
}
async function holdChannel(id, name, on, b) {
  if (!on && !confirm(tr`«${name}» از کانال‌های من برود؟`)) return;
  b.disabled = true;
  try {
    const c = await changeTube('youtube/channels', { id, name, on }, 25);
    tube.channels = tube.channels.filter((x) => x.id !== id).concat(on ? c : []); if (!on) { tube.fresh = tube.fresh.filter((v) => v.channel !== id); channelsRead.delete(id); }
    for (const x of sought?.channels || []) if (x.id === id) x.mine = on;
    if (sought?.channels) drawFaces($('foundFaces'), sought.channels);
    toast(on ? tr`به کانال‌های من اضافه شد` : tr`برداشته شد`);
  } catch (e) { toast(why(e)); }
  b.disabled = false; drawTube(); askTube();
}
$('channelHold').onclick = () => holdChannel(opened.id, opened.name, !isMine(opened.id), $('channelHold'));
$('tubeDrop').onclick = () => { const c = tube.channels.find((x) => 'c:' + x.id === nook); if (c) holdChannel(c.id, c.name, false, $('tubeDrop')); };
$('tubeAdd').onsubmit = async (e) => {
  e.preventDefault();
  const url = $('tubeLink').value.trim(), b = $('tubeAdd').querySelector('button'), said = $('tubeLinkSaid'), asked = token; if (!url || b.disabled) return;
  b.disabled = true; sayIn(said, tr`کمی صبر کن…`);
  try {
    const c = await changeTube('youtube/channels', { url }, 30);
    if (asked === token) { if (!isMine(c.id)) tube.channels.push(c); $('tubeLink').value = ''; sayIn(said, tr`«\u2068${c.name}\u2069» اضافه شد.`); }
  } catch (e2) { if (asked === token) sayIn(said, why(e2)); }
  b.disabled = false; drawTube(); askTube();
};
