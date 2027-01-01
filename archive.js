'use strict';
// «آرشیو من» (docs/api.md): one's own films and series, with their posters, out of the list that an address gives. Only the box ever asks
// that address; it may have a key in it, so no phone is told it again. It stands on app.js, films.js and live.js.

/** Its name is the box's to keep, and to say in each one's language. */
const ARCHIVE = { pkg: 'archive', label: 'آرشیو من' };  // fa
/** A box from before 0.23 does not say it. Null: it knows of archives, and was given none. */
const hasArchive = () => state?.films?.archive !== undefined, archiveGiven = () => !!state?.films?.archive;
const mayArchive = () => hasArchive() && (archiveGiven() || settings());
ICONS.cross = '<path d="M6 6l12 12M18 6L6 18"/>'; ICONS.anew = '<path d="M19 12a7 7 0 1 1-2.200-5.100M19 3v4.500h-4.500"/>';
ICONS.series = '<rect x="3" y="7" width="14" height="12" rx="2"/><path d="M7 4h12a2 2 0 0 1 2 2v9M8.500 10.500l4 2.500-4 2.500z"/>';

/* ---------- what the box has ---------- */
/** [archive]: the last word of GET archive, and [archiveOf]: of which state.films.archive.n. [onShelf]: the posters that are here, for these
 *  words and this group; [wished]: what is asked for now. An answer is of use while no later question was asked: [archiveTurn]. */
let archive = null, archiveOf = null, archiveWrong = '', onShelf = null, wished = { q: '', group: '' }, archiveTurn = 0;
const archivePath = (from, { q, group }) => `archive?from=${from}&q=${encodeURIComponent(q)}&group=${encodeURIComponent(group)}`;
/** From its start, and as far as it was gone through already. The page of the films wants only what is gone on with. */
async function readArchive() {
  if (!archiveGiven() || !['films', 'archive'].includes(tab)) return;
  const turn = ++archiveTurn, all = tab === 'films', of = all ? { q: '', group: '' } : { ...wished }, mine = () => turn === archiveTurn;
  const till = !all && onShelf?.q === of.q && onShelf.group === of.group ? onShelf.from : 0; archiveOf = state.films.archive.n;
  $('archiveGrid').toggleAttribute('aria-busy', !!onShelf && !till);
  try {
    const r = await ask(archivePath(0, of), null, 20); if (!mine()) return;
    if (of.group && !r.groups.includes(of.group)) { wished.group = ''; return readArchive(); }
    const now = { ...of, total: r.total, items: r.items, from: r.items.length };
    while (now.from < Math.min(till, now.total)) { const more = (await ask(archivePath(now.from, of), null, 20)).items; if (!mine()) return; if (!more.length) break; addTo(now, more); }
    if (archive && archive.host !== r.host) dropCovers();   // another phone gave another one
    archive = { ...r, next: of.q || of.group ? archive?.next || [] : r.next }; archiveWrong = ''; if (!all) onShelf = now;
  } catch (e) { if (!mine()) return; archiveOf = null; archiveWrong = why(e); }
  $('archiveGrid').toggleAttribute('aria-busy', false); drawArchive();
}
/** The list may have changed between two parts of it: none stands there twice. */
function addTo(s, items) { const had = new Set(s.items.map((x) => x.id)); s.from += items.length; s.items.push(...items.filter((x) => !had.has(x.id))); }
/** The rest of it, as one gets near to it or asks for it. */
async function moreArchive() {
  const s = onShelf, turn = archiveTurn; if (!s || s.busy || s.from >= s.total) return;
  s.busy = true; $('archiveMore').toggleAttribute('aria-busy', true); let r = null;
  try { r = await ask(archivePath(s.from, s), null, 20); } catch { /* the button stays, to be pressed */ }
  s.busy = false; $('archiveMore').toggleAttribute('aria-busy', false);
  if (!r || s !== onShelf || turn !== archiveTurn) return;
  if (r.items.length) addTo(s, r.items); else s.total = s.from;
  drawShelf();
}
/** Each time the box told how it is (refresh() in app.js). */
function sawArchive() {
  if (!archiveGiven() && (archive || onShelf || picked)) forgetArchive();
  if (!['films', 'archive'].includes(tab)) return;
  drawArchive(); if (!archiveGiven()) return;
  const other = archiveOf !== state.films.archive.n; if (other) readArchive();
  if (archivePane === 'archiveItem' && (other || keepsGoing())) readArchived();
}
function loadArchive() { drawArchive(); readArchive(); }
OPENS.archive = () => { loadArchive(); if (archivePane === 'archiveItem') readArchived(); };
LEAVES.archive = () => { closeAddress(); };
function forgetArchive() {
  archiveTurn++; archive = archiveOf = onShelf = picked = null; archiveWrong = ''; wished = { q: '', group: '' }; $('archiveWords').value = ''; $('archiveFind').classList.remove('some'); dropCovers();
  delete archiveLeft.archiveMain;                         // another list is not come back to where the one before was left
}
/** The app goes over to another box. */
function otherArchive() {
  forgetArchive(); readsAddress = false; closeAddress(); for (const id of ['archiveGrid', 'archiveGroups', 'archiveParts', 'archiveSeasons']) $(id).replaceChildren();
  for (const b of document.querySelectorAll('.reel')) { b.replaceChildren(); b.dataset.is = ''; } $('archiveHere').hidden = $('archiveAdd').hidden = true; drawArchivePane();
}

/* ---------- how it is said, and its picture ---------- */
const begunIn = (x) => x.at > 6e4 && !x.seen;
/** One that gives itself no name, as a folder of films does not. */
const archiveName = (name) => name || tr`آرشیو من`;
const howMany = (n) => tr`${number(n)} فیلم و سریال`;
const isOnNow = (id) => state?.films?.playing?.id === id;
/** «۴۱ دقیقه مانده», or how long it is, as far as the TV knows. */
const farIn = (x) => (x.seen ? tr`دیده شده` : begunIn(x) && x.length ? tr`${about(x.length - x.at)} مانده` : x.length ? about(x.length) : '');
/** A poster, once it is about to be seen, and three at a time (live.js); until then, and where there is none, a drawing. */
function cover(id, kind, has) {
  const art = el('span', { className: 'art' }, drawing(kind === 'series' ? 'series' : 'reel')), pic = el('span', { className: 'still cover' }, art), path = 'archive/picture?id=' + encodeURIComponent(id);
  if (has) whenSeen(pic, () => { logos.push({ node: art, path, none: () => pictures.delete(path) }); nextLogo(); });
  return pic;
}
/** The posters that were made already: they are not drawn anew with each letter that is written. */
const covers = new Map();
function dropCovers() {
  covers.clear();
  for (const [k, p] of [...pictures]) if (k.startsWith('archive/picture')) { pictures.delete(k); p.then((src) => src && URL.revokeObjectURL(src)); }
}
function coverOf(x) {
  let c = covers.get(x.id);
  if (!c || c.poster !== x.poster) {
    const pic = cover(x.id, x.kind, x.poster), mark = el('em'), bar = meter(0), title = named('b', x.title), more = el('small'), b = el('button', { className: 'poster', onclick: () => openArchived(c.x) }, pic, el('span', { className: 'words' }, title, more));
    pic.append(mark, bar); c = { node: el('li', {}, b), poster: x.poster, tell(is) {
      c.x = is; nameNow(title, is.title); sayIn(more, [is.year ? digits(is.year) : '', is.episodes ? tr`${number(is.episodes)} قسمت` : ''].filter(Boolean).join(tr`، `));
      sayIn(mark, is.seen ? tr`دیده شده` : ''); bar.hidden = !(begunIn(is) && is.length); refill(bar, is.length && is.at / is.length);
    } }; covers.set(x.id, c);
  }
  c.tell(x); return c.node;
}
const waitCovers = (n, tag) => Array.from({ length: n }, () => el(tag, { className: 'poster wait', ariaHidden: 'true' }, el('span', { className: 'still cover' }), el('span', { className: 'words' }, el('b'), el('small'))));
/** What is gone on with, in one line: a tap plays it, from where it was. */
function fillReel(line, list) {
  const is = JSON.stringify(list); line.hidden = !!list && !list.length; if (line.dataset.is === is) return; line.dataset.is = is;
  line.replaceChildren(...(list ? list.map((x) => {
    const pic = cover(x.item, x.part ? 'series' : 'film', x.poster), bar = meter(x.length && x.at / x.length); if (x.at && x.length) pic.append(bar); pic.append(el('i', { className: 'plays' }, drawing('play').firstChild));
    const b = el('button', { className: 'poster', onclick: () => playArchived({ id: x.id }, b) }, pic, el('span', { className: 'words' }, named('b', x.title), ...(x.part ? [named('small', x.part)] : []), ...(x.at && x.length ? [el('small', { textContent: farIn(x) })] : x.part ? [el('small', { textContent: tr`قسمت بعدی` })] : [])));
    return b;
  }) : waitCovers(4, 'span')));
}
/** Puts it on the TV. The bar under the page says that it is there. */
async function playArchived(what, b) {
  if (b.ariaBusy === 'true') return; navigator.vibrate?.(12);
  b.ariaBusy = 'true'; try { await play(what); } finally { b.ariaBusy = null; }
}

/* ---------- on the page of the films ---------- */
function drawArchiveHere() {
  $('archiveHere').hidden = !archiveGiven(); $('archiveAdd').hidden = archiveGiven() || !mayArchive(); if (!archiveGiven()) return;
  fillReel($('archiveNext'), archive ? archive.next : archiveWrong ? [] : null); sayIn($('archiveAllCount'), howMany(state.films.archive.items));
}
$('archiveAll').onclick = $('archiveAdd').onclick = () => go('archive');

/* ---------- its own page ---------- */
function drawArchive() {
  if (tab === 'films') return drawArchiveHere();
  if (tab !== 'archive') return;
  drawArchivePane(); if (archiveGiven()) drawShelf(); drawArchived(); drawArchiveSet();
}
function drawShelf() {
  const { items: n, name } = state.films.archive, bare = !wished.q && !wished.group;
  nameNow($('archiveName'), archiveName(name)); sayIn($('archiveCount'), archive?.said ? tr`${howMany(n)}، آخرین بار خوانده نشد` : howMany(n)); $('archiveCount').classList.toggle('wrong', !!archive?.said);
  $('archiveGear').hidden = $('archiveEnd').hidden = !settings();
  drawArchiveGroups();
  const goes = bare && (!archive || archive.next.length > 0); $('archiveOn').hidden = !goes; if (goes) fillReel($('archiveReel'), archive ? archive.next : archiveWrong ? [] : null);
  const grid = $('archiveGrid'), nodes = onShelf ? onShelf.items.map(coverOf) : archiveWrong ? [] : grid.querySelector('.wait') ? [...grid.children] : waitCovers(9, 'li');
  nodes.forEach((node, i) => { if (grid.children[i] !== node) grid.insertBefore(node, grid.children[i] || null); }); while (grid.children.length > nodes.length) grid.lastChild.remove();
  const none = onShelf && !onShelf.total, found = onShelf && (onShelf.q || onShelf.group);
  sayIn($('archiveSaid'), !onShelf ? archiveWrong : !none ? (found ? howMany(onShelf.total) : '') : onShelf.group ? tr`در ${quoted(onShelf.group)} چیزی پیدا نشد.` : onShelf.q ? tr`چیزی پیدا نشد. کوتاه‌تر بنویس.` : archive?.said || tr`این آرشیو هنوز خالی است.`);
  $('archiveAgain').hidden = !!onShelf || !archiveWrong; $('archiveWide').hidden = !(none && onShelf.group && onShelf.q);
  const more = !!onShelf && onShelf.from < onShelf.total; $('archiveMore').hidden = !more;
  if (more && !onShelf.busy) for (const node of [nodes.at(-9), $('archiveMore')]) if (node) whenSeen(node, moreArchive);
}
let drawnGroups = '';
function drawArchiveGroups() {
  const all = archive?.groups || [], is = JSON.stringify(all), line = $('archiveGroups'); line.hidden = all.length < 2;
  if (is !== drawnGroups || line.childElementCount !== all.length + 1) { drawnGroups = is; line.replaceChildren(...['', ...all].map((g) => { const b = g ? named('button', g) : el('button', { textContent: tr`همه` }); b.dataset.group = g; return b; })); }
  for (const b of line.children) b.setAttribute('aria-pressed', String(b.dataset.group === wished.group));
}
$('archiveGroups').onclick = (e) => { const b = e.target.closest('button'); if (!b || b.dataset.group === wished.group) return; wished.group = b.dataset.group; drawArchiveGroups(); alongTo($('archiveGroups'), 'smooth'); readArchive(); };
let archiveTyped = 0;
function findArchived() {
  clearTimeout(archiveTyped); const q = $('archiveWords').value.trim(); $('archiveFind').classList.toggle('some', !!q); $('archiveWipe').ariaLabel = q ? tr`پاک کردن` : tr`پیدا کن`;
  if (q === wished.q) return; wished.q = q; readArchive();
}
$('archiveWords').oninput = () => { clearTimeout(archiveTyped); archiveTyped = setTimeout(findArchived, 300); };
$('archiveFind').onsubmit = (e) => { e.preventDefault(); findArchived(); $('archiveWords').blur(); };
$('archiveWipe').onclick = () => { $('archiveWords').value = ''; findArchived(); $('archiveWords').focus(); };
$('archiveWide').onclick = () => { wished.group = ''; drawArchiveGroups(); readArchive(); };
$('archiveMore').onclick = moreArchive; $('archiveAgain').onclick = () => { archiveWrong = ''; loadArchive(); };
$('archiveGear').onclick = $('archiveEnd').onclick = () => go('archiveSet');

/* ---------- what lies over it: one film or series, and what the archive is ---------- */
/** [picked]: { id, x: as it is on its poster, full: as archive/item tells it, wrong, season: the one that was chosen }. */
let picked = null, archivePane = 'archiveMain'; const archiveLeft = {};
/** The one the trail ends in, as on YouTube's page. Without an address there is nothing but the question for one. */
function drawArchivePane() {
  const is = { archiveItem: () => !!picked && archiveGiven(), archiveSet: () => archiveGiven() }, base = archiveGiven() ? 'archiveMain' : 'archiveSet', next = trail.filter((p) => is[p]?.()).pop() || base, was = archivePane;
  if (next === was) return;
  const deeper = was === 'archiveMain' || next === 'archiveSet'; archiveLeft[was] = { at: $('archive').scrollTop, by: document.activeElement }; archivePane = next;
  for (const p of ['archiveMain', ...Object.keys(is)]) $(p).hidden = p !== next;
  if (was === 'archiveSet') closeAddress();
  if (next === 'archiveItem') drawArchived(); if (next === 'archiveSet') drawArchiveSet();
  $('archive').scrollTop = deeper ? 0 : archiveLeft[next]?.at || 0;
  if (tab === 'archive') (deeper || !archiveLeft[next]?.by?.isConnected ? $(next).querySelector('h2') : archiveLeft[next].by).focus({ preventScroll: true });
}
OVER.archiveItem = OVER.archiveSet = drawArchivePane;

function openArchived(x) { picked = { id: x.id, x, full: null, wrong: '', season: null, turn: 0 }; drawnParts = ''; go('archiveItem'); drawArchived(); readArchived(); }
async function readArchived() {
  const mine = picked, turn = ++mine.turn; let full = null, wrong = ''; mine.films = state?.films?.n;
  try { full = await ask('archive/item?id=' + encodeURIComponent(mine.id), null, 15); } catch (e) { wrong = why(e); if (e.status === 404) mine.full = null; }
  if (mine !== picked || turn !== mine.turn) return;
  mine.wrong = wrong; if (full) { mine.full = full; mine.x = full; } drawArchived();
}
/** The part whose turn it is, and its season. The box names none of one that nobody has begun: that is its first. Where all of it was seen, there is none. */
function dueIn({ seasons, next, seen }) {
  for (const s of seasons) for (const p of s.parts) if (p.id === next) return { p, s };
  const s = seasons[0], p = s?.parts[0]; return p && !seen ? { p, s } : null;
}
const partName = (x, s, p) => (x.seasons.length > 1 ? `${s.name}${tr`، `}${p.title}` : p.title);
let drawnParts = '', drawnCover = '';
function drawArchived() {
  if (!picked || archivePane !== 'archiveItem') return;
  const { x, full, wrong } = picked, series = x.kind === 'series', due = full && series ? dueIn(full) : null, first = full?.seasons[0]?.parts[0], now = !series ? x : due?.p;
  if (drawnCover !== x.id + x.poster) { drawnCover = x.id + x.poster; $('archiveCover').replaceChildren(cover(x.id, x.kind, x.poster)); }
  nameNow($('archiveTitle'), x.title); sayIn($('archiveFacts'), [x.year ? digits(x.year) : '', x.episodes ? tr`${number(x.episodes)} قسمت` : '', x.group].filter(Boolean).join('\u00a0· '));
  sayIn($('archiveFar'), isOnNow(x.id) ? tr`روی تلویزیون` : series && !x.seen ? '' : farIn(x));
  sayIn($('archiveWhy'), wrong && !full ? wrong : ''); $('archiveRetry').hidden = !(wrong && !full);
  // a film can be played before the rest of it is known; of a series the part is not known yet
  const b = $('archivePlay'), what = now ? { id: now.id } : first && { id: first.id, start: true }; b.hidden = !!wrong && !full; b.disabled = !what; b.onclick = () => playArchived(what, b);
  const name = due && partName(full, due.s, due.p);
  sayIn($('archivePlayWord'), !what ? tr`دارد می‌آید…` : !now ? tr`پخش از اول` : begunIn(now) ? (name ? tr`ادامه‌ی ${name} از ${timeIn(now.at)}` : tr`ادامه از ${timeIn(now.at)}`) : name ? tr`پخش ${name}` : tr`پخش`);
  $('archiveDo').classList.toggle('long', $('archivePlayWord').textContent.length > 32);   // a season, a part and a time, or a part with a long name: a line of its own
  $('archiveAnew').hidden = !now || !begunIn(now) || b.hidden; $('archiveAnew').onclick = () => playArchived({ id: now.id, start: true }, $('archiveAnew'));
  const said = full?.about || ''; sayIn($('archiveAbout'), said); $('archiveAbout').dir = /[\u0600-\u06ff]/.test(said) ? 'rtl' : 'ltr';
  drawKept(full); drawArchiveParts(full, due);
}
function drawArchiveParts(full, due) {
  const all = full?.seasons || [], at = Math.min(picked.season ?? Math.max(0, all.indexOf(due?.s)), all.length - 1), is = JSON.stringify([full?.id, all, at, due?.p.id, state.films.playing?.id], (k, v) => (k === 'kept' && v ? v.state : v));
  drawKeepAll(all, at); if (is === drawnParts) return tellParts(all[at]?.parts || []); drawnParts = is; const by = document.activeElement?.dataset || {}, had = by.part || by.keep, kept = !!by.keep;
  $('archiveSeasons').hidden = all.length < 2;
  $('archiveSeasons').replaceChildren(...all.map((s, i) => { const b = named('button', s.name, { onclick: () => { picked.season = i; drawArchived(); alongTo($('archiveSeasons'), 'smooth'); } }); b.setAttribute('aria-pressed', String(i === at)); return b; })); alongTo($('archiveSeasons'));
  $('archiveParts').replaceChildren(...(all[at]?.parts || []).map((p) => {
    const here = isOnNow(p.id), b = el('button', { className: 'part', onclick: () => playArchived({ id: p.id }, b) }, drawing('play'), el('span', { className: 'words' }, named('b', p.title), el('small'), ...(begunIn(p) && p.length ? [meter(p.at / p.length)] : [])));
    b.dataset.part = p.id; if (here) b.setAttribute('aria-current', 'true'); b.classList.toggle('due', p.id === due?.p.id); b.classList.toggle('seen', p.seen); return el('li', {}, b, ...(p.keeps || p.kept ? [keeper(p)] : []));
  })); tellParts(all[at]?.parts || []);
  if (had) [...$('archiveParts').querySelectorAll('button')].find((b) => (b.dataset.part || b.dataset.keep) === had && !!b.dataset.keep === kept)?.focus({ preventScroll: true });
}
const tellParts = (parts) => parts.forEach((p, i) => sayIn($('archiveParts').children[i].querySelector('small'), [isOnNow(p.id) ? tr`روی تلویزیون` : farIn(p), keptSaid(p)].filter(Boolean).join(tr`، `)));

/* ---------- kept on the box ---------- */
/** A film or a part of it that plays with no internet, and goes once it was watched. A box from before 0.25 does not say that it [keeps] any. */
const keptOf = (full) => (full.kind === 'series' ? full.seasons.flatMap((s) => s.parts) : [full]), comesIn = (x) => ['coming', 'waiting'].includes(x.kept?.state);
/** Something of the one that is open comes in, or what is on the box is not what it was. */
const keepsGoing = () => !!picked?.full && keptOf(picked.full).some((x) => x.keeps || x.kept) && (picked.films !== state.films.n || keptOf(picked.full).some(comesIn));
function keptSaid({ kept: k }) {
  if (!k) return ''; if (k.state === 'ready') return tr`روی باکس است`; if (k.state === 'stopped') return k.said || tr`نشد`;
  return k.state !== 'coming' ? k.said || tr`در نوبت است` : k.size ? tr`دارد می‌آید: ${number(percent(k.got, k.size))}٪` : tr`دارد می‌آید`;
}
/** What a tap does with it: its drawing, its word, and the doing. */
function keptDo(x) {
  const k = x.kept, off = (sure, said) => async () => { if (confirm(sure)) await tell('films/remove', { id: k.film }, said); };
  const take = () => tell('archive/keep', { id: x.id }, tr`می‌آید روی باکس`);
  return !k ? ['app', tr`روی باکس نگه دار`, take] : k.state === 'ready' ? ['bin', tr`از روی باکس پاک کن`, off(tr`از روی باکس پاک شود؟ در آرشیو می‌ماند.`, tr`پاک شد`)]
    : k.state === 'stopped' ? ['anew', tr`دوباره`, take] : ['cross', tr`نمی‌خواهم`, off(tr`دیگر روی باکس نیاید؟`, tr`نمی‌آید`)];
}
async function keptNow(b, act) {
  if (b.ariaBusy === 'true') return; navigator.vibrate?.(12);
  b.ariaBusy = 'true'; try { await act(); await readArchived(); } finally { b.ariaBusy = null; }
}
function keeper(p) {
  const [icon, word, act] = keptDo(p), b = el('button', { className: 'keep', ariaLabel: `${word}: ${p.title}`, onclick: () => keptNow(b, act) }, drawing(icon)); b.dataset.keep = p.id; return b;
}
let drawnKept = '';
/** Of a film; and for both, what it is good for, once there is something of it. */
function drawKept(full) {
  const film = full && full.kind !== 'series' && (full.keeps || full.kept) ? full : null, b = $('archiveKeep'); $('archiveKeepRow').hidden = !film; $('archiveKeepHint').hidden = !full || !keptOf(full).some((x) => x.kept);
  if (!film) return;
  const [icon, word, act] = keptDo(film); if (drawnKept !== icon + word) { drawnKept = icon + word; b.replaceChildren(drawing(icon), word); }
  sayIn($('archiveKeptSaid'), keptSaid(film)); b.onclick = () => keptNow(b, act);
}
/** What of this season the box would take: what is not seen yet, or all of it where all was. While some of it is on its way, no more of it is wanted by the same button. */
function drawKeepAll(all, at) {
  const parts = (all[at]?.parts || []).filter((p) => p.keeps), left = (parts.some((p) => !p.seen) ? parts.filter((p) => !p.seen) : parts).filter((p) => !p.kept), going = parts.filter(comesIn), b = $('archiveKeepAll');
  b.hidden = parts.length < 2 || (going.length < 2 && left.length < 2); if (b.hidden) return;
  sayIn(b, going.length > 1 ? tr`بقیه‌ی دانلودها را نمی‌خواهم` : left.length === parts.length ? tr`همه‌ی این فصل را روی باکس نگه دار` : tr`${number(left.length)} قسمت مانده را روی باکس نگه دار`);
  b.onclick = () => keptNow(b, async () => {
    if (going.length > 1) { if (confirm(tr`${number(going.length)} قسمتی که هنوز نرسیده دیگر نیاید؟`)) { let ok = true; for (const p of going) ok = ok && await tell('films/remove', { id: p.kept.film }); if (ok) toast(tr`نمی‌آید`); } }
    else if (confirm(tr`${number(left.length)} قسمت یکی‌یکی روی باکس دانلود شود؟`)) await tell('archive/keep', { id: left[0].id, season: at }, tr`یکی‌یکی می‌آیند روی باکس`);
  });
}
$('archiveRetry').onclick = () => { picked.wrong = ''; drawArchived(); readArchived(); };

/* ---------- where it is, and whether it can be read ---------- */
/** The address is written here and goes to the box. It is kept nowhere on this phone, and what was written and not sent is gone when one leaves. */
let readsAddress = false, asksAddress = false;
UNSAVED.push(() => readsAddress || (tab === 'archive' && !!$('archiveUrl').value));
function closeAddress() { asksAddress = false; if (!readsAddress) { $('archiveUrl').value = ''; sayIn($('archiveUrlSaid'), ''); } }
function drawArchiveSet() {
  if (archivePane !== 'archiveSet') return;
  const given = archiveGiven(), a = given && archive; sayIn($('archiveSetName'), given ? tr`تنظیمات آرشیو` : tr`آرشیو خودت را وصل کن`);
  $('archiveKnown').hidden = $('archiveOff').hidden = !given; $('archiveForm').hidden = given && !asksAddress; $('archiveHow').hidden = given;
  $('archiveChange').hidden = asksAddress; for (const id of ['archiveLook', 'archiveChange', 'archiveGo', 'archiveUrl', 'archiveOff']) $(id).disabled = readsAddress;
  const facts = a ? [[tr`سایت`, a.host], [tr`تعداد`, howMany(state.films.archive.items)], [tr`خوانده شد`, a.at ? since(a.at - ahead) || date(a.at) : '']] : [];
  if ($('archiveIs').dataset.is !== JSON.stringify(facts)) { $('archiveIs').dataset.is = JSON.stringify(facts); $('archiveIs').replaceChildren(...facts.filter(([, v]) => v).flatMap(([k, v]) => [el('dt', { textContent: k }), el('dd', {}, el('bdi', { textContent: v }))])); }
  $('archiveBad').hidden = !a?.said; sayIn($('archiveBad'), a?.said ? tr`آخرین بار خوانده نشد: ${a.said}` : '');
  $('archiveSkipped').hidden = !a?.skipped; sayIn($('archiveSkipped'), a?.skipped ? tr`${number(a.skipped)} تا در فایلش نشانی یا اسم درستی نداشت و این‌جا نیست.` : '');
  drawArchiveTile();
}
/** The box reads it now, which takes some seconds; what was there before stays where it cannot be read. True: it is there. */
async function readThere(path, body, said) {
  const asked = token; readsAddress = true; archiveTurn++; sayIn(said, tr`تلویزیون دارد می‌خواندش…`); drawArchiveSet(); let r = null, wrong = '';
  // why the one that is there could not be read is told with it, here and to the other phones
  try { r = await ask(path, body, 35); } catch (e) { wrong = why(e); if (e instanceof Refused && !body.url && archive && asked === token) { archive.said = wrong; wrong = ''; } }
  if (asked !== token) return false;
  readsAddress = false; archiveTurn++; archiveOf = null; sayIn(said, wrong);
  if (r) { if (body.url) forgetArchive(); else { onShelf = null; archive.said = ''; dropCovers(); } toast(`${quoted(archiveName(r.name))}: ${howMany(r.items)}`); } drawArchiveSet();
  await refresh(); return !!r && asked === token;
}
$('archiveForm').onsubmit = async (e) => {
  e.preventDefault(); const text = $('archiveUrl').value.trim(); if (readsAddress) return; if (!text) return $('archiveUrl').focus();
  $('archiveUrl').blur(); if (await readThere('archive', { url: /^https?:\/\//i.test(text) ? text : 'https://' + text }, $('archiveUrlSaid'))) { closeAddress(); if (trail.at(-1) === 'archiveSet') back(); drawArchive(); }
};
$('archiveLook').onclick = async () => { if (await readThere('archive/look', {}, $('archiveLookSaid'))) drawArchive(); };
$('archiveChange').onclick = () => { asksAddress = true; sayIn($('archiveLookSaid'), ''); drawArchiveSet(); $('archiveUrl').focus(); };
$('archiveOff').onclick = async () => {
  if (!confirm(tr`آرشیو از تلویزیون برداشته شود؟ این که هر فیلم را تا کجا دیده‌ای یادش می‌ماند.`)) return;
  archiveTurn++; if (await tell('archive', { url: '' }, tr`آرشیو برداشته شد`, 15)) { sayIn($('archiveLookSaid'), ''); await refresh(); }
};

/* ---------- on the TV's home ---------- */
const archiveOnHome = () => !!state?.tiles.some((t) => t.kind === 'films' && t.target === ARCHIVE.pkg);
function drawArchiveTile() { $('archiveTile').setAttribute('aria-pressed', String(archiveOnHome())); $('archiveTile').hidden = !archiveGiven() && !archiveOnHome(); }
$('archiveTile').onclick = () => putOnHome(ARCHIVE, !archiveOnHome(), 'films');
