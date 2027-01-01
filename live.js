'use strict';
// The live TV (docs/api.md): what is on, its buttons, and all the channels to choose from. It stands on app.js and films.js.
// #live and .live there are the TV's own picture; here everything is named by the channels, or by what is on the air.

const LIVE = 'ir.kashi.live';
/** An older box does not say it: there its tile only opens the app on the TV. */
const hasLive = () => !!state?.live;
/** A country's name; its two letters on a phone too old to know it. */
const land = (code) => { try { return new Intl.DisplayNames([LOCALE], { type: 'region' }).of(code); } catch { return code; } };
ICONS.star = '<path d="M12 3.200l2.700 5.500 6.100.900-4.400 4.300 1 6L12 17.100l-5.400 2.800 1-6-4.400-4.300 6.100-.900z"/>';
/** Only when it is another: what a screen reader follows is not to be read out every two seconds. */
const sayIn = (node, text) => { if (node.textContent !== text) node.textContent = text; };
const nowThere = () => Date.now() + ahead;
/** The programme that runs now, by the TV's clock: what was told of a channel may be an hour old. */
const running = (c) => [c.now, c.next].find((p) => p && p.start <= nowThere() && nowThere() < p.end) || null;

/** «ساعت ۲۱:۰۰», «فردا ساعت ۲۱:۰۰», «جمعه ساعت ۲۱:۰۰»: by the TV's clock too. It begins what is said. */
function whenIs(ms) {
  const day = (x) => Math.floor(there(x) / 864e5), n = day(ms) - day(nowThere());
  return n < 1 ? tr`ساعت ${hour(ms)}` : n === 1 ? tr`فردا ساعت ${hour(ms)}` : tr`${there(ms).toLocaleDateString(LOCALE, { weekday: 'long', timeZone: 'UTC' })} ساعت ${hour(ms)}`;
}

/* ---------- what is on now ---------- */
/** The last word of live/now; null: it was not asked yet. */
let air = null;
/** The channel pressed last, { id, in, q }. [onItsWayThere]: the one before it may still be told, and is not shown. */
let tuned = null, onItsWayThere = false;
/** [acts] grows with each press: an answer from before it is of no use. [acting]: how many presses have no answer yet. */
let acts = 0, acting = 0, watching = false, soon = false, wake = null;
function askSoon() { soon = true; wake?.(); }
/** One question at a time, however slow the line is, and none while nobody looks. */
async function watchLive() {
  if (watching) return;
  watching = true;
  while (tab === 'channels' && token && !document.hidden && hasLive() && misses < 2) {
    const asked = token, before = acts; soon = false;
    try { const r = await ask('live/now'); if (asked === token && before === acts && !acting) sawAir(r); } catch { /* refresh() says it when the TV is gone */ }
    if (!soon) await Promise.race([nap(air?.channel ? 2000 : 5000), new Promise((r) => { wake = r; })]);
  }
  watching = false;
}
function sawAir(r) { if (onItsWayThere && r.channel?.id !== tuned.id) return; air = r; drawAir(); }
/** What the TV says over the picture, or how it is; empty: it plays. */
const saysNow = () => air.said || { loading: tr`دارد باز می‌شود…`, paused: tr`نگه داشته شده`, stopped: tr`پخش نمی‌شود` }[air.state] || '';
function drawAir() {
  const c = air?.channel;
  $('onAir').classList.toggle('on', !!c); $('onAir').classList.toggle('loading', !!c && air.state === 'loading');
  if (guide && guide !== c?.id) showGuide(c?.id || null);
  for (const r of strips.values()) r.tell();
  if (!c) {
    sayIn($('airIdle'), !air ? tr`دارد از تلویزیون می‌پرسد…` : air.open ? tr`کاشی لایو روی تلویزیون باز است` : tr`الان شبکه‌ای پخش نمی‌شود`);
    sayIn($('airHint'), air ? tr`هر شبکه‌ای را بزنی، روی تلویزیون می‌آید.` : '');
    $('airOpen').hidden = !air || air.open;
    return;
  }
  const p = running(c), says = saysNow();
  if ($('airLogo').dataset.id !== c.id) { $('airLogo').dataset.id = c.id; $('airLogo').replaceChildren(logo(c)); $('airName').replaceChildren(named('bdi', c.name)); }
  sayIn($('airSaid'), says || p?.title || tr`پخش زنده`);
  sayIn($('airLeft'), p ? (says ? p.title : tr`${about(p.end - nowThere())} مانده`) : c.next?.start > nowThere() ? tr`ساعت ${hour(c.next.start)}: ${c.next.title}` : land(c.country || ''));
  $('airMeter').classList.toggle('none', !p); if (p) refill($('airMeter'), (nowThere() - p.start) / (p.end - p.start));
  const b = $('airToggle'), what = ['paused', 'stopped'].includes(air.state) ? 'play' : 'pause';
  if (b.dataset.what !== what) { b.dataset.what = what; b.replaceChildren(drawing(what), what === 'play' ? tr`ادامه` : tr`نگه‌دار`); }
  $('airFav').setAttribute('aria-pressed', String(!!c.fav));
  $('airSource').disabled = !(air.sources > 1); sayIn($('airSources'), air.sources > 1 ? tr`${number(air.source)} از ${number(air.sources)}` : '');
  $('airRecord').setAttribute('aria-pressed', String(!!air.recording)); sayIn($('airRecord'), air.recording ? tr`دارد ضبط می‌شود` : tr`ضبط`);
}

/** A press; no answer from before it puts back what the page shows since. */
async function act(path, body, done, seconds = 25) {
  acting++; acts++;
  try { return await tell(path, body, done, seconds); } finally { acting--; acts++; askSoon(); }
}
/** A button under what is on. [then]: how it is with that, shown at once. */
function command(what, then) {
  if (acting > 1) return;                                // as press(): a slow line must not go on after the finger is gone
  navigator.vibrate?.(12); onItsWayThere = false;
  Object.assign(air, then); drawAir(); if (on?.from === 'live') nowIs({ state: air.state });
  act('live/do', { what });
}
/** Puts it on the TV, out of this list: the next one and the one before are its neighbours there. */
async function tune(c, list) {
  navigator.vibrate?.(12);
  const mine = tuned = { id: c.id, in: list.in, q: list.q }, was = onItsWayThere ? null : air;
  onItsWayThere = true; acts++; air = { open: true, state: 'loading', said: '', channel: c }; drawAir();
  let wrong = '';
  try { await ask('live/play', mine, 30); } catch (e) { wrong = why(e); }
  if (tuned !== mine || !onItsWayThere) return;          // something else was pressed meanwhile
  onItsWayThere = false; acts++;
  if (wrong) { toast(wrong); air = was; drawAir(); }
  askSoon(); refresh();
}
$('airPrev').onclick = () => command('prev', { state: 'loading', said: tr`شبکه‌ی قبلی…` });
$('airNext').onclick = () => command('next', { state: 'loading', said: tr`شبکه‌ی بعدی…` });
$('airLast').onclick = () => command('last', { state: 'loading', said: tr`شبکه‌ای که قبلش بود…` });
$('airSource').onclick = () => command('source', { state: 'loading', said: tr`منبع دیگر…` });
$('airToggle').onclick = () => {
  const c = air.channel;
  // one that gave up, or is no more in front, is begun again
  if (!air.open || air.state === 'stopped') return tune(c, tuned?.id === c.id ? tuned : { in: '', q: '' });
  command('toggle', { state: air.state === 'paused' ? 'playing' : 'paused', said: '' });
};
$('airFav').onclick = () => favour(air.channel, !air.channel.fav);
/** What goes on on the TV itself, and is steered with the arrows. */
const onScreen = (what, done) => async () => { if (await act('live/do', { what }, done) && tab === 'channels') goOnThere(); };
$('airRecord').onclick = onScreen('record', tr`تلویزیون درباره‌ی ضبط می‌پرسد. از همین‌جا جواب بده.`);
$('liveRecordings').onclick = onScreen('recordings', tr`ضبط‌ها روی تلویزیون باز شد`);
$('liveGuide').onclick = onScreen('guide', tr`جدول پخش روی تلویزیون باز شد`);
$('liveSettings').onclick = onScreen('settings', tr`تنظیمات کاشی لایو روی تلویزیون باز شد`);
/** Its tile: on the TV, and here at once. */
function openLive() { if (!air?.channel) air = null; go('channels'); act('open', { pkg: LIVE }); }
$('airOpen').onclick = openLive;

async function favour(c, on) {
  const star = (fav) => { for (const x of [c, strips.get(c.id)?.channel, air?.channel]) if (x?.id === c.id) x.fav = fav; drawAir(); };
  star(on);
  // the first one is told where it went; after that the star says enough, and nothing lies over the next channel
  if (!await act('live/fav', { id: c.id, on }, on && !anyFav ? tr`به «علاقه‌مندی‌ها» رفت، اول دسته‌ها` : '')) return star(!on);
  if (on && !anyFav) { anyFav = true; markGroups(); }
}

/* what comes on that channel */
let guide = null;                                        // the channel whose programmes are open
async function showGuide(id) {
  guide = id; $('programmes').hidden = !id; $('airGuide').setAttribute('aria-expanded', String(!!id));
  if (!id) return;
  const say = (textContent) => $('programmes').replaceChildren(el('li', { className: 'hint', textContent }));
  say(tr`جدول پخش دارد می‌آید…`);
  try {
    const { programmes } = await ask('live/programmes?id=' + encodeURIComponent(id), null, 20);
    if (guide !== id) return;
    const c = air?.channel?.id === id ? air.channel : { id, name: id };
    if (!programmes.length) { say(tr`جدول پخش این شبکه پیدا نشد.`); return $('programmes').prepend(...dailyDoor(c)); }
    $('programmes').replaceChildren(...dailyDoor(c), ...programmes.map((p) => el('li', {}, el('b', { textContent: p.start <= nowThere() ? tr`الان` : hour(p.start) }), el('span', { textContent: p.title }), ...dailyShow(c, p))));
  } catch (e) { if (guide === id) say(why(e)); }
}
$('airGuide').onclick = () => showGuide(guide ? null : air.channel.id);

/* ---------- the channels ---------- */
/** The kinds of them, in the TV's own words, those used most first; and whether there are favourites, which the kinds do not say. */
let groups = null, anyFav = false, gathering = false, refused = false;
const FIRST = ['favorites', 'recent', 'fas', ''];
/** [group]: the one chosen, kept on this phone. Words are looked for in all of the channels, unless a group is pressed after them: [inGroup]. */
let group = '', inGroup = '', words = '';
const where = () => (words ? inGroup : group);
/** The list on the page: { in, q, from, more }, when it came, and its rows by the channel's id. */
let listed = null, listedAt = 0;
const strips = new Map();
const isListed = (l) => listed?.in === l.in && listed.q === l.q;

/** Each time the page is opened. */
async function loadLive() {
  if (!hasLive() || tab !== 'channels') return;
  watchLive(); askSoon(); drawAir();
  if (groups) return fill();
  if (gathering) return;
  const asked = token; gathering = true; refused = false; sayList(tr`شبکه‌ها دارند می‌آیند…`);
  try {
    const [g, f] = await Promise.all([ask('live/groups', null, 30), ask(listPath({ in: 'favorites', q: '' }, 0), null, 30)]);
    if (asked !== token) return;
    const place = (x) => FIRST.indexOf(x.id) + 1 || 9;
    groups = [...g.groups].sort((a, b) => place(a) - place(b)); anyFav = !!f.channels.length;
    const kept = localStorage.getItem('kashi-group'), is = (id) => groups.some((x) => x.id === id) && (id !== 'favorites' || anyFav);
    group = kept !== null && (is(kept) || g.countries.some((c) => kept === 'country:' + c)) ? kept : ['favorites', 'fas'].find(is) || '';
    words = $('channelFind').value.trim(); gathering = false; drawGroups(g.countries); fill();
  } catch (e) { if (asked === token) { gathering = false; refused = e instanceof Refused; sayList(why(e), true); } }
}
/** Each time the box told how it is (refresh() in app.js). */
function sawLive() {
  if (tab !== 'channels') return;
  if (!groups && !refused) loadLive(); else watchLive();
}
/** The app goes over to another box. */
function otherLive() {
  air = tuned = groups = listed = null; onItsWayThere = gathering = refused = anyFav = false; acts++; words = inGroup = ''; strips.clear(); showGuide(null);
  $('channelFind').value = ''; $('airLogo').dataset.id = '';
  for (const id of ['groups', 'channelList']) $(id).replaceChildren();
  drawEnd();
  sayList(''); drawAir();
}
function sayList(text, again = false) { sayIn($('listSaid'), text); $('listAgain').hidden = !again; }
$('listAgain').onclick = () => (groups ? fill() : loadLive());

function drawGroups(countries) {
  $('groups').replaceChildren(...groups.map((g) => { const b = el('button', { textContent: g.label, onclick: () => pickGroup(g.id) }); b.dataset.id = g.id; return b; }));
  const names = countries.map((c) => [c, land(c)]).sort((a, b) => a[1].localeCompare(b[1], LOCALE));
  $('country').replaceChildren(...[['', tr`کشورها`], ...names].map(([value, textContent]) => el('option', { value, textContent })));
  markGroups();
}
function markGroups(behavior) {
  const at = where();
  for (const b of $('groups').children) { b.setAttribute('aria-pressed', String(b.dataset.id === at)); b.hidden = b.dataset.id === 'favorites' && !anyFav; }
  $('country').value = at.startsWith('country:') ? at.slice(8) : ''; $('country').classList.toggle('chosen', !!$('country').value);
  alongTo($('groups'), behavior);
}
/** To the chosen one along its own line only: the page itself stays where it is. */
function alongTo(line, behavior) {
  const b = line.querySelector('[aria-pressed=true]')?.getBoundingClientRect(), g = line.getBoundingClientRect();
  if (b) line.scrollBy({ left: Math.min(0, b.left - g.left - 48) || Math.max(0, b.right - g.right + 48), behavior });
}
function pickGroup(id) {
  if (words) inGroup = id; else { group = id; localStorage.setItem('kashi-group', id); }
  markGroups('smooth'); fill();
}
$('country').onchange = () => pickGroup($('country').value && 'country:' + $('country').value);

/* the search: each pause in the writing asks, and the last word is the one that stays */
let typed = 0;
function find() {
  clearTimeout(typed);
  const now = $('channelFind').value.trim();
  $('findForm').classList.toggle('some', !!now); $('findGo').setAttribute('aria-label', now ? tr`پاک کردن` : tr`پیدا کن`);
  if (now === words || !groups) return;
  if (!words) inGroup = '';
  words = now; markGroups(); fill();
}
$('channelFind').oninput = () => { clearTimeout(typed); typed = setTimeout(find, 300); };
$('findForm').onsubmit = (e) => { e.preventDefault(); find(); $('channelFind').blur(); };
$('findGo').onclick = () => { $('channelFind').value = ''; find(); $('channelFind').focus(); };
/** What is found is to be seen above the phone's keyboard; an iPhone lays that over the page (see app.js for the writing on the TV). */
const upToFind = () => $('findForm').scrollIntoView({ block: 'start' });
$('channelFind').onfocus = () => { $('channels').classList.add('finding'); upToFind(); };
$('channelFind').onblur = () => $('channels').classList.remove('finding');
room?.addEventListener('resize', () => {
  const finding = document.activeElement === $('channelFind') && room.height < screen.height - 180;
  document.documentElement.toggleAttribute('data-finding', finding);
  if (finding) { window.scrollTo(0, 0); upToFind(); }
});

const listPath = (l, from) => `live/channels?in=${encodeURIComponent(l.in)}&q=${encodeURIComponent(l.q)}&from=${from}`;
/** The list for what is chosen and written, from its start. One question at a time: a slow line is asked for the last of them only. */
let filling = false, anew = false;
async function fill() {
  anew = true;
  if (filling) return;
  filling = true; $('channelList').setAttribute('aria-busy', 'true');
  while (anew) {
    anew = false;
    const asked = token, want = { in: where(), q: words };
    try { const r = await ask(listPath(want, 0), null, 30); if (asked === token) drawChannels(want, r); }
    catch (e) {
      if (asked !== token || anew || isListed(want)) continue;      // the list that is there stays
      listed = null; strips.clear(); $('channelList').replaceChildren(); sayList(why(e), true); drawEnd();
    }
  }
  filling = false; $('channelList').removeAttribute('aria-busy');
}
const NONE = { favorites: tr`هنوز شبکه‌ای اینجا نیست. ستاره‌ی کنار هر شبکه را بزن تا بیاید.`, recent: tr`هر شبکه‌ای را ببینی، اینجا می‌ماند.`, mine: tr`فهرست خودت را در تنظیمات کاشی لایو، روی تلویزیون، اضافه کن.` };
function drawChannels(want, { channels, more }) {
  listedAt = Date.now();
  const same = isListed(want) && channels.length && (listed.from === channels.length || (more && listed.from > channels.length)) && channels.every((c, i) => $('channelList').children[i].dataset.id === c.id);
  // the same ones: only what they show is news, and the list stays where it is under the finger
  if (same) for (const c of channels) { const r = strips.get(c.id); Object.assign(r.channel, c); r.tell(); }
  else { listed = { ...want, from: 0, more: false }; strips.clear(); $('channelList').replaceChildren(); addRows(channels, more); }
  sayList(strips.size ? '' : words ? (inGroup ? tr`چیزی پیدا نشد. کوتاه‌تر بنویس، یا «همهٔ شبکه‌ها» را بزن.` : tr`چیزی پیدا نشد. کوتاه‌تر بنویس.`) : NONE[want.in] || tr`اینجا شبکه‌ای نیست.`);
}
function addRows(channels, more) {
  const l = listed, fresh = channels.filter((c) => !strips.has(c.id));       // the list may have moved on between two parts of it
  for (const c of fresh) strips.set(c.id, strip(c, l));
  $('channelList').append(...fresh.map((c) => strips.get(c.id).node));
  l.from += channels.length; l.more = more && !!channels.length;
  drawEnd(); requestAnimationFrame(moreNear);
}
/** Under the list: its next part, which comes by itself before the finger is there, and can be asked for; or that this was all of it. */
function drawEnd() {
  const l = listed; $('listMore').hidden = !l?.more; $('listMore').toggleAttribute('aria-busy', !!l?.asks);
  sayIn($('listMore'), l?.asks ? tr`بقیه دارند می‌آیند…` : l?.wrong ? tr`نیامد. دوباره بزن` : tr`شبکه‌های بیشتر`);
  sayIn($('listEnd'), l && !l.more && strips.size > 20 ? tr`همه‌اش همین بود: ${number(strips.size)} شبکه` : '');
}
async function moreOf(l) {
  if (!l?.more || l.asks) return;
  l.asks = true; l.wrong = false; drawEnd();
  try { const r = await ask(listPath(l, l.from), null, 30); l.asks = false; if (l === listed) addRows(r.channels, r.more); }
  catch { l.asks = false; l.wrong = Date.now(); if (l === listed) { drawEnd(); setTimeout(moreNear, 2000); } }
}
$('listMore').onclick = () => moreOf(listed);
/** Whichever it is that scrolls: on a low phone it is not the page but all of it. That a part did not come stands there for its two seconds, however the list moves. */
function moreNear() { if (tab === 'channels' && listed?.more && !(listed.wrong && Date.now() - listed.wrong < 1900) && $('listMore').getBoundingClientRect().top < innerHeight + 700) moreOf(listed); }
document.addEventListener('scroll', moreNear, { passive: true, capture: true });

/** A channel to press: its picture, its name, and a line for what is said of it. */
function channelTop(c, onclick) {
  const line = el('small'); return { line, top: el('button', { className: 'channel', onclick }, logo(c), el('span', { className: 'words' }, named('b', c.name), line)) };
}
/** What it shows. Found by the name of what it will show: that, and not what is on, is why it is here. */
const showsOf = (c) => (c.found?.start > nowThere() ? whenIs(c.found.start) + ': ' + c.found.title : running(c)?.title || '');
/** One channel. Its row stays as it is while the words on it change. */
function strip(c, list) {
  const { line, top } = channelTop(c, () => tune(c, list));
  const star = el('button', { className: 'star', ariaLabel: tr`علاقه‌مندی: ${c.name}`, onclick: () => favour(c, !c.fav) }, drawing('star')), node = el('li', {}, top, star);
  node.dataset.id = c.id;
  const tellHow = () => {
    const here = air?.channel?.id === c.id;
    if (here) c.fav = air.channel.fav;                   // it may have been chosen on the TV
    if (here !== top.hasAttribute('aria-current')) { if (here) top.setAttribute('aria-current', 'true'); else top.removeAttribute('aria-current'); }
    sayIn(line, (here && saysNow()) || [here && tr`روی تلویزیون`, showsOf(c)].filter(Boolean).join(' · ') || land(c.country || '') || '\u00a0');
    if (star.getAttribute('aria-pressed') !== String(!!c.fav)) star.setAttribute('aria-pressed', String(!!c.fav));
  };
  tellHow();
  return { channel: c, node, tell: tellHow };
}

/** Until its picture is here, and where there is none ([path]: null): its first letters, on a colour of its own. */
function logo(c, path = 'live/logo?id=' + encodeURIComponent(c.id)) {
  const parts = c.name.split(/\s+/).filter((x) => x && !/^شبکه/.test(x)), first = (x) => [...x][0].toUpperCase();
  const letters = !parts.length ? first(c.name) : parts.length > 1 ? parts.slice(0, 2).map(first).join(/^[a-z]/i.test(parts[0]) ? '' : ' ') : parts[0].length < 4 ? parts[0] : first(parts[0]);
  const node = el('span', { className: 'logo', textContent: letters, ariaHidden: 'true' });
  node.style.setProperty('--hue', [...c.id].reduce((n, x) => (n * 31 + x.charCodeAt(0)) % 360, 7));
  if (path) whenSeen(node, () => { logos.push({ node, path }); nextLogo(); });
  return node;
}
/** Three at a time, the last seen first, and none that is gone from the page: a finger runs past a hundred of them, and the keys go the same way. */
const logos = []; let fetching = 0;
function nextLogo() {
  while (fetching < 3 && logos.length) {
    const { node, path, none } = logos.pop();
    if (!node.isConnected) continue;
    fetching++;
    picture(path).then((src) => { if (src) node.replaceChildren(el('img', { src, alt: '' })); else none?.(); }).finally(() => { fetching--; nextLogo(); });
  }
}

// back after a while, the channels show other programmes
document.addEventListener('visibilitychange', () => { if (!document.hidden && tab === 'channels' && groups && Date.now() - listedAt > 6e5) fill(); });
