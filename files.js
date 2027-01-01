'use strict';
// The files of the box and its flashes (docs/api.md): put in order, sent, fetched, thrown away and brought back. It stands on app.js, films.js, live.js and carry.js.

/** An older box does not say it: there the films' page has all there is. */
const hasFiles = () => !!state?.files;
Object.assign(ICONS, {
  more: '<path d="M5 12h.1M12 12h.1M19 12h.1" stroke-width="3.500"/>', phone: '<rect x="6" y="2" width="12" height="20" rx="2"/><path d="M12 7.500v8M8.500 12.500 12 16l3.500-3.500"/>', pen: '<path d="M4 20l1-4.500L16.500 4 20 7.500 8.500 19zM14 6.500 17.500 10"/>',
  move: '<path d="M3 7a2 2 0 0 1 2-2h4l2.500 3H19a2 2 0 0 1 2 2v7a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2zM15.500 13.500h-7M11 11l-2.500 2.500L11 16"/>', copy: '<rect x="8" y="8" width="12" height="13" rx="2"/><path d="M16 8V5a2 2 0 0 0-2-2H6a2 2 0 0 0-2 2v9a2 2 0 0 0 2 2h2"/>', back: '<path d="M15 14l5-5-5-5M20 9H10a5.500 5.500 0 0 0 0 11h3"/>'
});
/** What a phone can hold at once on its way into its own files; what the relay itself is to carry; and how many are chosen at a time. */
const LARGEST = 200e6, BY_RELAY = 20e6, AT_ONCE = 200, SOME_FILES = 100;
const SHOWS = { video: [tr`پخش روی تلویزیون`, tr`روی تلویزیون پخش می‌شود`], sound: [tr`پخش روی تلویزیون`, tr`روی تلویزیون پخش می‌شود`], picture: [tr`نشان دادن روی تلویزیون`, tr`روی تلویزیون است`], app: [tr`نصب روی تلویزیون`, tr`اگر تلویزیون پرسید، «نصب» را بزن`] };

/** Two words that a film's own buttons have as well, where English has others: with the empty value they are sentences of their own. */
const HOLD = tr`نگه‌دار${''}`, ENOUGH = tr`تمام${''}`;

/* ---------- where one is ---------- */
/** The place, and the folders down from its top. [deep]: how many of these steps are gone; the phone's own forward goes the rest. */
let steps = [], deep = 0, inBin = false, picking = false, seeks = '';
/** Each step lies over the one before (OVER in app.js): so the phone's own back goes one folder up, and out of the search, the choosing and the bin. */
const level = (n) => { const name = 'folder' + n; OVER[name] ||= () => queueMicrotask(stepped); return name; };
for (const name of ['filesBin', 'filesFound', 'filesPicked']) OVER[name] = () => queueMicrotask(stepped);
const OURS = /^(folder\d+|files(Bin|Found|Picked))$/;
const placeNow = () => steps[0], pathOf = () => steps.slice(1, deep).join('/');
const query = (place, path) => `place=${encodeURIComponent(place)}&path=${encodeURIComponent(path)}`;
function enter(place, path = '') {
  const to = [place, ...path.split('/').filter(Boolean)]; let same = 0; while (same < deep && same < to.length && to[same] === steps[same]) same++;
  steps = to; scrolls.delete(JSON.stringify([to, '']));
  for (let n = Math.max(1, same); n <= to.length; n++) go(level(n));
  stepped();
}

/** What is seen now, in a word, and how far each was scrolled; [landing]: it is not drawn yet. [wasIn]: what was in each, shown on the way back until the box has answered. */
let seenAt = null, landing = false; const scrolls = new Map(), wasIn = new Map();
/** On a phone turned sideways all of it moves (style.css). */
const scroller = () => (matchMedia('(max-height: 480px)').matches ? document.documentElement : $('filesPage'));
/** The trail says where one is; what is not there yet is asked for. */
function stepped() {
  deep = trail.filter((p) => /^folder/.test(p)).length; inBin = trail.includes('filesBin'); picking = trail.includes('filesPicked');
  if (!trail.includes('filesFound')) { seeks = ''; found = null; $('seekFor').value = ''; }
  if (!picking) marked.clear();
  const now = tab !== 'filesPage' ? null : inBin ? 'bin' : JSON.stringify([steps.slice(0, deep), seeks]);
  if (now !== seenAt) {
    if (seenAt) scrolls.set(seenAt, scroller().scrollTop);
    seenAt = now; content = wasIn.get(now) || null; filesWrong = ''; menuOf = watched = null; some = SOME_FILES; landing = true; foldIn(false); fileRows.clear();
    if (!now) return;
    scroller().scrollTop = 0; drawFiles(); loadFiles();
    (inBin ? $('binName') : $('crumbs').querySelector('[aria-current]'))?.focus({ preventScroll: true });
  } else drawFiles();
}
OPENS.filesPage = () => { const was = seenAt; stepped(); if (was === seenAt) loadFiles(); };
LEAVES.filesPage = () => { carried = null; scrolls.clear(); wasIn.clear(); queueMicrotask(stepped); };

/* ---------- what the box says ---------- */
/** [holds]: { may, places }. [binned]: what is in the bin. [content]: the open folder. [found]: what a search came to. Null: not known yet. */
let holds = null, binned = null, content = null, found = null, filesWrong = '', filesN = null, filesBusy = false, filesAnew = false;
/** One question at a time, for what is on the page by then. */
async function loadFiles() {
  filesAnew = true;
  if (filesBusy) return;
  filesBusy = true;
  while (filesAnew && tab === 'filesPage' && token && hasFiles()) {
    filesAnew = false;
    const asked = token, was = seenAt, other = () => asked !== token || was !== seenAt, search = seeks;
    filesN = state.files.n;
    try {
      if (!deep || !holds) { const r = await ask('films', null, 20); if (asked !== token) continue; holds = r; if (!deep) drawFiles(); }
      if (other()) { filesAnew = true; continue; }
      if (!holds.may) { binned = null; drawFiles(); continue; }
      if (!deep) { const r = await ask('files/bin', null, 25); if (asked === token) binned = r.bin; }
      else if (search) { const r = await ask(`files/find?place=${encodeURIComponent(placeNow())}&q=${encodeURIComponent(search)}`, null, 40); if (!other()) found = r; }
      else { const r = await ask('files/list?' + query(placeNow(), pathOf()), null, 25); if (!other()) wasIn.set(was, content = r); }
      if (!other()) filesWrong = '';
    } catch (e) { if (other()) continue; filesWrong = why(e); if (e instanceof Refused) { content = found = null; wasIn.delete(was); } }
    drawFiles();
  }
  filesBusy = false;
}
/** Each time the box told how it is (refresh() in app.js). */
function sawFiles() {
  const j = hasFiles() ? state.files.job : null;
  if (awaited && !acting) { if (!j) toast(awaited.copy ? tr`کپی شد` : tr`جابه‌جا شد`); if (!j || j.said) awaited = null; }
  drawJob(j);
  if (tab === 'filesPage' && hasFiles() && (state.files.n !== filesN || (holds && !holds.may) || (filesWrong && !content && !found))) loadFiles();
}
/** The app goes over to another box. What is being sent waits for its own. */
function otherFiles() {
  for (const p of trail.filter((x) => OURS.test(x))) lay(p, false);
  brought?.stop.abort(); steps = []; scrolls.clear(); wasIn.clear(); fileRows.clear(); holds = binned = content = found = filesN = seenAt = menuOf = carried = awaited = brought = null; notSent = []; filesWrong = '';
  for (const id of ['filesPlaces', 'fileList', 'binList']) $(id).replaceChildren();
  drawJob(null); drawSends(); drawBrought(); stepped();
}
/** Something is done to the files: said when it went well; what is there then is read anew. */
async function change(what, body, done, seconds = 40) { acting++; try { return await tell('files/' + what, body, done, seconds); } finally { acting--; await refresh(); } }

/* ---------- the page ---------- */
const placeOf = (id) => holds?.places.find((p) => p.id === id), nameOf = (id) => placeOf(id)?.name || tr`فلش`;
const things = (n) => tr`${number(n)} چیز`;
/** «حافظه‌ی باکس / Movies»: each in its own direction. */
const pathIn = (place, folders) => [nameOf(place), ...folders].flatMap((x, i) => [...(i ? [' / '] : []), el('bdi', { textContent: x })]);

function drawFiles() {
  if (!hasFiles()) return;
  $('filesRoot').hidden = deep > 0 || inBin; $('filesFolder').hidden = !deep || inBin; $('filesBin').hidden = !inBin;
  if (inBin) drawBin(); else if (deep) drawFolder(); else drawHolds();
  drawBar();
}
function drawHolds() {
  $('filesMay').hidden = !holds || holds.may;
  $('filesPlaces').replaceChildren(...(holds?.places || []).map((p) => {
    const b = el(holds.may ? 'button' : 'div', { className: 'place' }, drawing(p.box ? 'box' : 'flash'), el('span', {}, el('b', { textContent: p.name }), meter(1 - p.free / p.total), el('small', { textContent: tr`${size(p.free)} خالی از ${size(p.total)}` })));
    if (holds.may) b.onclick = () => enter(p.id);
    return b;
  }), ...(holds ? [] : [el('p', { className: 'hint', textContent: filesWrong || tr`دارد از تلویزیون می‌پرسد…` })]));
  $('binOpen').hidden = !holds?.may || !!carried;
  sayIn($('binHas'), !binned ? '' : binned.length ? tr`${things(binned.length)}${bulk(binned)}. هر چیز تا یک هفته می‌ماند.` : tr`خالی است. هر چه دور بیندازی، تا یک هفته این‌جا می‌ماند.`);
}
const bulk = (all) => { const n = all.reduce((sum, x) => sum + x.size, 0); return n ? tr`، ${size(n)}` : ''; };
$('filesAsk').onclick = async () => { if (await tell('setup', { what: 'files' }, tr`روی تلویزیون اجازه بده`, 20)) loadFiles(); };
$('binOpen').onclick = () => go('filesBin');

/* a folder, or what was found */
const byName = new Intl.Collator(LOCALE, { numeric: true, sensitivity: 'base' }).compare;
const ORDERS = { name: (a, b) => b.dir - a.dir || byName(a.name, b.name), new: (a, b) => b.at - a.at, big: (a, b) => a.dir - b.dir || b.size - a.size || byName(a.name, b.name) };
$('filesSort').value = localStorage.getItem('kashi-sort') in ORDERS ? localStorage.getItem('kashi-sort') : 'name';
$('filesSort').onchange = () => { localStorage.setItem('kashi-sort', $('filesSort').value); some = SOME_FILES; drawFiles(); };
/** The rows by their path, how many of a long list are drawn, whose choices are open, and what is new and to be seen. */
const fileRows = new Map(); let some = SOME_FILES, menuOf = null, newcomer = null, watched = null;
const mayWrite = () => placeOf(placeNow())?.write !== false && content?.write !== false;
function drawFolder() {
  drawCrumbs();
  const list = seeks ? found?.entries : content?.entries, write = mayWrite();
  $('filesLocked').hidden = write || !!seeks; $('filesDo').hidden = !!seeks || picking || (!!carried && !write);
  $('filesSend').hidden = !write || !!carried; $('filesNew').hidden = !write; $('filesPick').hidden = !!carried || !list?.length;
  $('seek').hidden = picking || !!carried; $('seek').classList.toggle('some', !!seeks); $('seekGo').setAttribute('aria-label', seeks ? tr`پاک کردن` : tr`پیدا کن`);
  $('filesAgain').hidden = !filesWrong || !!list;
  sayIn($('filesSaid'), list ? (list.length ? (seeks ? found.more ? tr`${number(list.length)} تا پیدا شد. باز هم هست؛ اسم دقیق‌تری بنویس.` : tr`${number(list.length)} تا پیدا شد` : '') : seeks ? tr`چیزی به این اسم پیدا نشد` : tr`این پوشه خالی است`) : filesWrong || (seeks ? tr`دارد همه‌ی پوشه‌ها را می‌گردد…` : ''));
  if (!list) { fileRows.clear(); return $('fileList').replaceChildren(...(filesWrong ? [] : [1, 2, 3].map(() => el('li', { className: 'wait', ariaHidden: 'true' }, el('span', { className: 'film' }, el('span', { className: 'still' }), el('span', { className: 'words' }, el('b'), el('small'))))))); }
  const all = [...list].sort(ORDERS[$('filesSort').value]), i = all.findIndex((x) => x.path === newcomer);
  if (i >= some) some = i + 1;
  const had = new Map(fileRows); fileRows.clear();
  for (const x of all.slice(0, some)) { const is = JSON.stringify(x), r = had.get(x.path); fileRows.set(x.path, r?.is === is ? r : { ...fileRow(x), is }); }
  if (menuOf && !fileRows.has(menuOf)) menuOf = null;
  const nodes = [...fileRows.values()].map((r) => { r.tell(); return r.node; });
  if (nodes.length !== $('fileList').children.length || nodes.some((n, k) => $('fileList').children[k] !== n)) $('fileList').replaceChildren(...nodes);
  if (all.length > some && watched !== nodes.at(-8)) { watched = nodes.at(-8); whenSeen(watched, () => { some += SOME_FILES; if (tab === 'filesPage') drawFiles(); }); }
  if (landing && scrolls.has(seenAt)) scroller().scrollTop = scrolls.get(seenAt);
  landing = false;
  if (i >= 0) { fileRows.get(newcomer).node.scrollIntoView({ block: 'nearest' }); newcomer = null; }
}
$('filesAgain').onclick = () => { filesWrong = ''; drawFiles(); loadFiles(); };
/** The way here, each part of it a way back. */
function drawCrumbs() {
  const names = [tr`فایل‌ها`, nameOf(placeNow()), ...steps.slice(1, deep)], is = JSON.stringify(names);
  if ($('crumbs').dataset.is === is) return;
  $('crumbs').dataset.is = is;
  $('crumbs').replaceChildren(...names.map((name, i) => { const last = i === deep, b = el('button', { onclick: () => { if (!last) go(i ? 'folder' + i : 'filesPage'); } }, el('bdi', { textContent: name })); if (last) b.setAttribute('aria-current', 'page'); return b; }));
  $('crumbs').lastChild.scrollIntoView({ block: 'nearest', inline: 'end' });
}
/** «۱۲ دی»; the year where it is another. A flash that never had a clock says nothing. */
function day(ms) {
  if (ms < 9e11) return '';
  const y = (t) => new Date(t).toLocaleDateString(LOCALE, { year: 'numeric' });
  return new Date(ms).toLocaleDateString(LOCALE, { day: 'numeric', month: 'long', ...(y(ms) !== y(nowThere()) && { year: 'numeric' }) });
}
/** One file or folder. Its row stays as it is, with its picture and what is being written in it, while the list around it changes. */
function fileRow(x) {
  const place = placeNow(), pic = el('i', {}, drawing(x.dir ? 'folder' : x.kind)), said = el('small'), top = el('button', { className: 'film' }, el('span', { className: 'still plain' }, pic), el('span', { className: 'words' }, named('b', x.name), said));
  const more = el('button', { className: 'more', ariaLabel: tr`کارهای ${x.name}`, onclick: () => { menuOf = menuOf === x.path ? null : x.path; drawFiles(); if (menuOf) box.scrollIntoView({ block: 'nearest' }); } }, drawing('more')), box = el('div', { className: 'choices' }), node = el('li', {}, top, more);
  node.dataset.path = x.path;
  const up = x.path.split('/').slice(0, -1);
  said.append([x.dir ? (x.n == null ? tr`پوشه` : x.n ? things(x.n) : tr`خالی`) : size(x.size), !x.dir && day(x.at)].filter(Boolean).join(' · '), ...(seeks && up.length ? [tr` · در `, el('bdi', { textContent: up.join(' / ') })] : []));
  top.onclick = () => {
    if (picking) return pick(x);
    if (x.dir) return enter(place, x.path);
    if (x.kind in SHOWS && x.kind !== 'app') return showIt(x); else more.onclick();
  };
  if (['video', 'picture'].includes(x.kind)) whenSeen(node, () => { logos.push({ node: pic, path: 'films/picture?' + query(place, x.path) }); nextLogo(); });
  const tell = () => {
    const open = menuOf === x.path && !picking && !carried, its = carried?.place === place && carried.paths.includes(x.path);
    more.hidden = picking || !!carried; more.setAttribute('aria-expanded', String(open));
    top.disabled = !!carried && (!x.dir || (its && !carried.copy)); node.classList.toggle('going', going.has(x.path));
    if (picking) { top.setAttribute('role', 'checkbox'); top.setAttribute('aria-checked', String(marked.has(x.path))); } else { top.removeAttribute('role'); top.removeAttribute('aria-checked'); }
    if (open && !box.isConnected) { box.replaceChildren(...choices(x, box)); node.append(box); } else if (!open) box.remove();
  };
  return { node, tell };
}
const showIt = async (x) => { if (await tell('films/play', { place: placeNow(), path: x.path }, SHOWS[x.kind][1], 25)) refresh(); };
/** What can be done with one. */
function choices(x, box) {
  const write = mayWrite(), up = x.path.split('/').slice(0, -1).join('/'), shut = (f) => () => { menuOf = null; drawFiles(); f(); };
  return [
    x.kind in SHOWS && sign(x.kind === 'app' ? 'app' : 'play', SHOWS[x.kind][0], shut(() => showIt(x))),
    !!seeks && sign('folder', tr`باز کردن پوشه‌اش`, () => { newcomer = x.path; enter(placeNow(), up); }),
    !x.dir && sign('phone', tr`گذاشتن در گوشی`, shut(() => toPhone(x))),
    write && sign('pen', tr`اسم تازه`, () => box.replaceChildren(renameForm(x))),
    write && sign('move', tr`جابه‌جا کردن`, shut(() => carry([x], false))),
    sign('copy', tr`کپی کردن`, shut(() => carry([x], true))),
    write && sign('bin', tr`دور انداختن`, shut(() => throwOut([x])))
  ].filter(Boolean);
}
/** The ending of a file says what it is: it is not to be lost by the way. */
function renameForm(x) {
  const end = x.dir ? '' : /\.[^. ]{1,5}$/.exec(x.name)?.[0] || '', stem = x.name.slice(0, x.name.length - end.length);
  const name = el('input', { value: stem, maxLength: 120, dir: 'auto', enterKeyHint: 'done', autocomplete: 'off', ariaLabel: tr`اسم تازه` }), said = el('p', { className: 'hint', role: 'alert' });
  const form = el('form', { className: 'line', noValidate: true, onsubmit: async (e) => {
    e.preventDefault();
    if (!name.value.trim()) return name.focus();
    acting++;
    try {
      await ask('files/name', { place: placeNow(), path: x.path, name: name.value.trim() + end }, 25);
      menuOf = null; newcomer = [...x.path.split('/').slice(0, -1), name.value.trim() + end].join('/'); toast(tr`اسمش عوض شد`);
    } catch (err) { sayIn(said, why(err)); } finally { acting--; }
    await refresh(); drawFiles();
  } }, el('label', { textContent: end ? tr`اسم تازه؛ آخرش ` : tr`اسم تازه` }, ...(end ? [el('bdi', { textContent: end }), tr` می‌ماند`] : [])), name, el('button', { textContent: tr`ذخیره` }), said);
  queueMicrotask(() => { name.focus(); name.select(); });
  return form;
}

/* a new folder */
function foldIn(open) { $('newFolder').hidden = !open; $('filesNew').setAttribute('aria-expanded', String(open)); sayIn($('folderSaid'), ''); if (open) { $('folderName').value = ''; $('folderName').focus(); } }
$('filesNew').onclick = () => foldIn($('newFolder').hidden);
$('newFolder').onsubmit = async (e) => {
  e.preventDefault();
  const name = $('folderName').value.trim(), path = pathOf(), place = placeNow(), was = seenAt;
  if (!name) return $('folderName').focus();
  try { await ask('files/folder', { place, path, name }, 25); } catch (err) { return sayIn($('folderSaid'), why(err)); }
  if (was !== seenAt) return refresh();
  newcomer = [path, name].filter(Boolean).join('/'); foldIn(false); toast(tr`پوشه ساخته شد`); await refresh();
};

/* the search goes through the whole place, which takes the box a while: only when it is told to */
$('seek').onsubmit = (e) => {
  e.preventDefault();
  const q = $('seekFor').value.trim(); $('seekFor').blur();
  if (!q || q === seeks) return;
  seeks = q; found = null; if (trail.includes('filesFound')) stepped(); else go('filesFound');
};
$('seekGo').onclick = () => { if (seeks) back(); else if ($('seekFor').value.trim()) $('seek').requestSubmit(); else $('seekFor').focus(); };

/* ---------- several at once, and where to ---------- */
/** Those chosen, by their path. [carried]: what looks for its new place: { place, paths, name, copy }. [going]: on their way to the bin. [awaited]: the move this phone began. */
const marked = new Map(), going = new Set(); let carried = null, awaited = null;
$('filesPick').onclick = () => { menuOf = null; foldIn(false); go('filesPicked'); };
function pick(x) { if (marked.has(x.path)) marked.delete(x.path); else if (marked.size < AT_ONCE) marked.set(x.path, x); else toast(tr`تا ${number(AT_ONCE)} تا با هم می‌شود`); drawFiles(); }
function pickAll() { const all = [...((seeks ? found : content)?.entries || [])].sort(ORDERS[$('filesSort').value]), full = marked.size >= Math.min(all.length, AT_ONCE); marked.clear(); if (!full) for (const x of all.slice(0, AT_ONCE)) marked.set(x.path, x); if (all.length > AT_ONCE && !full) toast(tr`${number(AT_ONCE)} تای اول انتخاب شد`); drawFiles(); }
const called = (all) => (all.length === 1 ? quoted(all[0].name) : things(all.length));
function carry(all, copy) { carried = { place: placeNow(), paths: all.map((x) => x.path), name: called(all), copy }; go(level(deep)); drawFiles(); }
async function throwOut(all) {
  const paths = all.map((x) => x.path); for (const p of paths) going.add(p);
  const place = placeNow(); if (picking) back(); drawFiles();
  if (await change('throw', { place, paths }, tr`${called(all)} به سطل رفت. تا یک هفته برمی‌گردد.`, 60)) for (const r of [content, found]) if (r) r.entries = r.entries.filter((x) => !going.has(x.path));
  for (const p of paths) going.delete(p); drawFiles();
}
async function putHere() {
  const c = carried, into = pathOf(), to = placeNow();
  if (!deep || !c || c.asked) return;
  const was = state; c.asked = true; drawBar();
  const begun = await change('move', { place: c.place, paths: c.paths, to, into, copy: c.copy });
  c.asked = false; if (begun && carried === c) carried = null;
  drawFiles(); if (!begun) return;
  awaited = c; if (state !== was) sawFiles();             // a small one is done by now
  if (state.files?.job) $('filesWork').scrollIntoView({ block: 'nearest' });
}
/** Under the page while something is chosen, or looks for its place. */
function drawBar() {
  const b = $('filesBar'), is = carried ? JSON.stringify([carried, deep, mayWrite(), inBin]) : picking ? JSON.stringify([...marked.keys(), mayWrite()]) : '';
  b.hidden = !is; $('filesPage').classList.toggle('barred', !!is);
  if (b.dataset.is === is) return;
  b.dataset.is = is;
  const word = (textContent, onclick, props) => el('button', { className: 'small', textContent, onclick, ...props });
  if (carried) b.replaceChildren(el('p', { role: 'status', textContent: carried.copy ? tr`${carried.name} را کجا کپی کنم؟ برو به پوشه‌ای که می‌خواهی.` : tr`${carried.name} را کجا بگذارم؟ برو به پوشه‌ای که می‌خواهی.` }),
    el('div', {}, word(carried.asked ? tr`دارد شروع می‌شود…` : tr`همین‌جا`, putHere, { className: 'main', disabled: carried.asked || !deep || inBin || !mayWrite() }), word(tr`نمی‌خواهم`, () => { carried = null; drawFiles(); }, { disabled: !!carried.asked })));
  else if (picking) {
    const all = [...marked.values()], none = !all.length, write = mayWrite();
    b.replaceChildren(el('div', {}, el('p', { role: 'status', textContent: none ? tr`روی هر کدام که می‌خواهی بزن` : tr`${number(all.length)} تا انتخاب شد` }), word(tr`همه`, pickAll), word(ENOUGH, back)),
      el('div', {}, ...(write ? [word(tr`جابه‌جا`, () => carry(all, false), { disabled: none })] : []), word(tr`کپی`, () => carry(all, true), { disabled: none }), ...(write ? [word(tr`دور انداختن`, () => throwOut(all), { disabled: none })] : [])));
  }
}

/* ---------- the bin ---------- */
async function outOfBin(what, x, done) {
  going.add(x.id); drawBin();
  if (await change(what, { ids: [x.id] }, done) && binned) binned = binned.filter((y) => y.id !== x.id);
  going.delete(x.id); drawFiles();
}
function drawBin() {
  sayIn($('binSaid'), !binned ? filesWrong || tr`دارد می‌آید…` : binned.length ? tr`هر چیز تا یک هفته این‌جا می‌ماند و جا می‌گیرد؛ بعد خودش پاک می‌شود.` : tr`سطل خالی است.`);
  $('binEmpty').hidden = !binned?.length;
  $('binList').replaceChildren(...(binned || []).map((x) => {
    const from = x.from.split('/').slice(0, -1), giveBack = sign('back', tr`برگردان`, () => outOfBin('back', x, tr`برگشت سر جای خودش`));
    const gone = sign('bin', '', () => { if (confirm(tr`${quoted(x.name)} برای همیشه پاک شود؟ دیگر برنمی‌گردد.`)) outOfBin('empty', x, tr`برای همیشه پاک شد`); });
    gone.ariaLabel = tr`برای همیشه پاک کن: ${x.name}`;
    return el('li', { className: going.has(x.id) ? 'going' : '' }, el('div', { className: 'film' }, el('span', { className: 'still plain' }, drawing(x.dir ? 'folder' : fileKind(x.name))), el('span', { className: 'words' }, named('b', x.name), el('small', {}, tr`از `, ...pathIn(x.place, from), x.size ? ' · ' + size(x.size) : ''), el('small', { className: 'when', textContent: goes(x) }))), giveBack, gone);
  }));
}
const fileKind = (name) => (/\.(mkv|mp4|m4v|avi|mov|webm|ts|mpe?g|3gp)$/i.test(name) ? 'video' : /\.(mp3|m4a|aac|ogg|flac|wav)$/i.test(name) ? 'sound' : /\.(jpe?g|png|webp|gif|heic)$/i.test(name) ? 'picture' : /\.apk$/i.test(name) ? 'app' : 'other');
$('binEmpty').onclick = () => { if (confirm(tr`${things(binned.length)} در سطل است. همه برای همیشه پاک شود؟ دیگر برنمی‌گردد.`)) change('empty', { all: true }, tr`سطل خالی شد`, 60); };

/* ---------- what goes on: on the box, from this phone, and into it ---------- */
/** Its card, on top of the page. */
function work(...keys) {
  const r = { node: el('div', { className: 'work', hidden: true }), title: el('b', { dir: 'auto' }), bar: meter(0), said: el('p'), more: el('p', { className: 'hint' }), keys };
  r.node.append(r.title, r.bar, r.said, r.more, el('div', {}, ...keys)); $('filesWork').append(r.node); return r;
}
const knob = (textContent, onclick, className = 'small') => el('button', { textContent, onclick, className });
/** As partOf() of films.js: how fast it goes is seen here. */
function howFar(w, done, total) {
  const t = Date.now();
  if (w.of !== total || done < w.done || !w.at) Object.assign(w, { of: total, rate: 0 }); else if (done > w.done && t > w.at) { const now = (done - w.done) / (t - w.at); w.rate = w.rate ? w.rate * .7 + now * .3 : now; }
  if (done !== w.done || !w.at) Object.assign(w, { done, at: t });
  w.bar.hidden = !total; if (total) refill(w.bar, done / total);
  return total ? partOf(done, total, w.rate && done < total ? (total - done) / w.rate : null) : '';
}

const jobCard = work(knob(HOLD, () => { awaited = null; change('stop', {}, state.files.job?.said ? '' : tr`نگه داشته شد. آنچه نرسیده بود سر جای خودش است.`); }));
function drawJob(j) {
  jobCard.node.hidden = !j;
  if (!j) { jobCard.at = 0; return; }
  sayIn(jobCard.title, j.copy ? tr`کپی کردن ${quoted(j.name)}` : tr`جابه‌جا کردن ${quoted(j.name)}`); jobCard.node.classList.toggle('failed', !!j.said);
  const far = howFar(jobCard, j.done, j.total); jobCard.bar.hidden ||= !!j.said;
  sayIn(jobCard.said, j.said || far || tr`دارد حساب می‌کند…`); sayIn(jobCard.more, j.said ? '' : tr`از این صفحه هم می‌توانی بروی؛ تلویزیون خودش ادامه می‌دهد.`); sayIn(jobCard.keys[0], j.said ? tr`باشد` : HOLD);
}

/** The phone would sleep in the middle of it; a page on plain http is not given this. */
let fileLock = null;
const travels = () => sends.length > 0 || (!!brought && !brought.blob), carries = () => travels() || !!brought;
UNSAVED.push(carries);
const stayUp = () => navigator.wakeLock?.request('screen').then((l) => { fileLock?.release(); if (travels()) fileLock = l; else l.release(); }).catch(() => {});
const letSleep = () => { if (!travels()) { fileLock?.release().catch(() => {}); fileLock = null; } };
document.addEventListener('visibilitychange', () => { if (!document.hidden && travels()) stayUp(); });
window.addEventListener('beforeunload', (e) => { if (carries()) e.preventDefault(); });
const STAY = tr`تا تمام شدنش این صفحه را باز نگه دار و گوشی را قفل نکن.`;

/** One after another: { file, place, path, token, got, lost, stop }. They go only to the TV they were meant for. [notSent]: what the box did not take, and why. */
let sends = [], sendingFiles = false, notSent = [];
const sendCard = work(knob(HOLD, () => {
  const mine = sends.filter((s) => s.token === token);
  if (!mine.length) { notSent = []; return drawSends(); }
  sends = sends.filter((s) => s.token !== token); for (const s of mine) s.stop.abort();
  toast(tr`نگه داشته شد. همان فایل را دوباره بفرستی، از همان‌جا ادامه می‌دهد.`); drawSends();
}));
$('filesSend').onclick = () => $('filesIn').click();
$('filesIn').onchange = () => {
  const files = [...$('filesIn').files], most = canSend() ? Infinity : BY_RELAY, fit = files.filter((f) => f.size <= most); $('filesIn').value = '';
  if (fit.length < files.length) toast(tr`این گوشی الان از راه رله وصل است و از آن فقط فایل تا ${size(BY_RELAY)} رد می‌شود.`);
  if (!fit.length) return;
  notSent = []; sends.push(...fit.map((file) => ({ file, place: placeNow(), path: pathOf(), token, got: 0, lost: false, stop: new AbortController() }))); drawSends(); $('filesWork').scrollIntoView({ block: 'nearest' }); sendAll();
};
async function sendAll() {
  if (sendingFiles) return;
  sendingFiles = true; stayUp();
  let there = [];
  while (sends.length) {
    const s = sends[0], how = { signal: s.stop.signal, tell: (n) => { s.got = n; drawSends(); }, lost: (on) => { s.lost = on; drawSends(); } };
    try {
      const { id, got } = await surely(s.token, () => askOnce('files/new', { place: s.place, path: s.path, name: s.file.name, size: s.file.size }, 25), how);
      how.tell(got); await give('files/piece?id=' + encodeURIComponent(id), s.file, got, how); there.push(s.file);
    } catch (e) { if (e.name !== 'AbortError' && s.token === token) notSent.push([s.file.name, e.message]); }
    sends = sends.filter((x) => x !== s); drawSends();
    if (!sends.length && there.length) toast(tr`${called(there)} رسید`);
    if (s.token === token) await refresh();
  }
  sendingFiles = false; letSleep();
}
function drawSends() {
  const mine = sends.filter((s) => s.token === token), s = mine[0], w = sendCard;
  w.node.hidden = !s && !notSent.length; w.node.classList.toggle('failed', !s);
  if (!s) w.at = 0;
  sayIn(w.title, s ? tr`فرستادن ${quoted(s.file.name)}` : notSent.length === 1 ? tr`${quoted(notSent[0][0])} نرفت` : tr`${number(notSent.length)} فایل نرفت`);
  const far = s ? howFar(w, s.got, s.file.size) : ''; w.bar.hidden = !s;
  sayIn(w.said, s ? (s.lost ? tr`منتظر وصل شدن به تلویزیون…` : far) : [...new Set(notSent.map((x) => x[1]))].join(' '));
  sayIn(w.more, s ? (mine.length > 1 ? tr`بعد از این ${number(mine.length - 1)} فایل دیگر می‌رود.` + ' ' : '') + STAY : ''); sayIn(w.keys[0], s ? HOLD : tr`باشد`);
}

/** One at a time: { name, size, got, lost, stop, blob }. [blob]: it is all here, and waits for the tap an iPhone wants before it opens its own sheet. */
let brought = null;
const bringCard = work(knob(tr`ذخیره در گوشی`, async () => {
  try { if (!await keepFile(brought.name, brought.blob)) return; toast(tr`در گوشی ذخیره شد`); brought = null; drawBrought(); letSleep(); } catch { toast(tr`ذخیره نشد. دوباره بزن.`); }
}, 'main'), knob(tr`نمی‌خواهم`, () => { brought?.stop.abort(); brought = null; drawBrought(); letSleep(); }));
const MIME = { jpg: 'image/jpeg', jpeg: 'image/jpeg', png: 'image/png', gif: 'image/gif', webp: 'image/webp', heic: 'image/heic', mp4: 'video/mp4', mov: 'video/quicktime', mp3: 'audio/mpeg', m4a: 'audio/mp4', pdf: 'application/pdf' };
async function toPhone(x) {
  if (x.size > LARGEST) return toast(tr`این ${size(x.size)} است؛ تا ${size(LARGEST)} در گوشی می‌شود. آن را روی فلش کپی کن.`);
  if (x.size > BY_RELAY && !canSend()) return toast(tr`این گوشی الان از راه رله وصل است و از آن فقط فایل تا ${size(BY_RELAY)} رد می‌شود.`);
  if (brought && !brought.blob) return toast(tr`یکی دیگر دارد می‌آید. صبر کن تا تمام شود.`);
  const b = brought = { name: x.name, size: x.size, got: 0, lost: false, stop: new AbortController(), blob: null }, mine = (f) => (v) => { if (brought === b) { f(v); drawBrought(); } };
  bringCard.at = 0; stayUp(); drawBrought(); $('filesWork').scrollIntoView({ block: 'nearest' });
  try {
    const all = await bring('files/take?' + query(placeNow(), x.path), x.size, { signal: b.stop.signal, tell: mine((n) => { b.got = n; }), lost: mine((on) => { b.lost = on; }) });
    b.blob = all.slice(0, all.size, MIME[x.name.split('.').pop().toLowerCase()] || '');
  } catch (e) { if (brought === b) { brought = null; toast(e.message); } }
  drawBrought(); letSleep();
}
function drawBrought() {
  const b = brought, w = bringCard;
  w.node.hidden = !b; if (!b) return;
  sayIn(w.title, quoted(b.name)); const far = howFar(w, b.got, b.size); w.bar.hidden = !!b.blob;
  sayIn(w.said, b.blob ? tr`رسید. حالا ذخیره‌اش کن.` : b.lost ? tr`منتظر وصل شدن به تلویزیون…` : tr`دارد به گوشی می‌آید: ${far}`); sayIn(w.more, b.blob ? '' : STAY);
  w.keys[0].hidden = !b.blob; sayIn(w.keys[1], b.blob ? tr`نمی‌خواهم` : HOLD);
}

/** From the films' page, into the folder that is open there. */
$('toFiles').onclick = () => { const b = browsed; go('filesPage'); if (b) enter(b.place, b.path); };
