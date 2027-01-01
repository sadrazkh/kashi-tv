'use strict';
// The VPN's own page (docs/api.md): its switch, where it comes out, and the servers to choose from. It stands on app.js,
// films.js and live.js, whose act() counts the presses.

/** An older box does not say it: there the page has the switch, and a config is confirmed on the TV. */
const hasServers = () => !!state?.servers;
/** From 0.12: stars, names of one's own, measuring a part of them, and the one before. */
const hasOwn = () => state?.servers > 1;
ICONS.shield = '<path d="M12 3l8 3v6c0 5-3.500 7.800-8 9-4.500-1.200-8-4-8-9V6zM8.500 12l2.500 2.500 4.500-5"/>';
/** The last word of GET vpn, and of its servers; null: it was not asked yet. */
let tunnel = null, roster = null, watchingVpn = false, gettingRoster = false;
/** With more than these there is something to look for one in. */
const MANY = 14;

const known = (code) => /^[A-Z]{2}$/.test(code || '');
const flag = (code) => (known(code) ? String.fromCodePoint(...[...code].map((c) => 127397 + c.charCodeAt(0))) : '');
/** «آلمان»; empty where it is not known. */
const country = (code) => (known(code) ? land(code) : '');
/** The way there and back: its look, its word, and the milliseconds. */
const speed = (ms) => (ms < 0 ? ['dead', tr`جواب نداد`] : ms < 200 ? ['fast', tr`سریع`, ms] : ms < 500 ? ['fair', tr`متوسط`, ms] : ['slow', tr`کند`, ms]);
const inWork = () => !!(tunnel?.trying || tunnel?.finding);

/** One question at a time, and only while the page is open: often while something goes on, else now and then. */
async function watchVpn() {
  if (watchingVpn) return;
  watchingVpn = true;
  while (tab === 'vpnPage' && token && !document.hidden && hasServers()) {
    const asked = token, before = acts; soon = false;
    try {
      const r = await ask('vpn');
      if (asked === token && before === acts && !acting) { tunnel = r; drawTunnel(); if (roster?.n !== r.n) getRoster(); }
    } catch { /* refresh() says it when the TV is gone */ }
    if (!soon) await Promise.race([nap(inWork() || tunnel?.busy || tunnel?.state === 'connecting' ? 1000 : 4000), new Promise((r) => { wake = r; })]);
  }
  watchingVpn = false;
}
async function getRoster() {
  if (gettingRoster) return;
  gettingRoster = true;
  const asked = token; let before;
  if (!roster) sayIn($('serversSaid'), tr`سرورها دارند می‌آیند…`);
  // an answer from before a tap would undo it for a moment
  try { let r; do { before = acts; r = await ask('vpn/servers', null, 30); } while (asked === token && (acting || before !== acts)); if (asked === token) { roster = r; drawServers(); } }
  catch (e) { if (asked === token && !roster) sayIn($('serversSaid'), why(e)); }
  gettingRoster = false;
}
OPENS.vpnPage = () => {
  drawVpnPage();
  if (!hasServers()) return;
  watchVpn(); fetchFor('apps', (r) => { apps = r.apps; drawPast(); });
};
LEAVES.vpnPage = () => { closeServerEye(); if (editing) { editing = waits = false; if (roster) drawServers(); } };
/** The app goes over to another box. */
function otherVpn() {
  tunnel = roster = corner = heard = null; look4 = ''; shelf = []; much = 40; editing = waits = false; lines.clear(); closeServerEye();
  $('serverFind').value = $('config').value = ''; $('serverList').replaceChildren(); sayIn($('serversSaid'), '');
}

/* ---------- the switch, here and on a phone that has only this of it ---------- */
/** With each word of the box: also what an older one says of it. */
function sawVpn() {
  const v = state.vpn, home = !settings() && hasServers() && v.config;
  for (const b of [$('vpnSwitch'), $('homeVpnSwitch')]) b.setAttribute('aria-checked', String(v.wanted));
  sayIn($('vpnDo'), v.wanted ? tr`خاموش کن` : tr`روشن کن`);
  sayIn($('vpnWayText'), !v.config ? tr`سروری ندارد` : !v.wanted ? tr`خاموش` : v.state === 'connected' ? v.label || tr`روشن` : v.state === 'connecting' ? tr`دارد وصل می‌شود` : tr`وصل نیست`);
  $('homeVpn').hidden = !home;
  if (home) sayIn($('homeVpnText'), !v.wanted ? tr`خاموش است` : v.state === 'connected' ? tr`روشن است` : v.state === 'connecting' ? tr`دارد وصل می‌شود` : tr`وصل نیست، دوباره امتحان می‌کند`);
  if (tab === 'vpnPage') drawVpnPage();
}
async function switchVpn() {
  if (acting > 1) return;
  navigator.vibrate?.(12);
  const on = state.vpn.wanted = !state.vpn.wanted, how = on ? 'connecting' : 'disconnected';
  state.vpn.state = how;
  if (tunnel) Object.assign(tunnel, { on, state: how, up: 0, said: '', trying: null, finding: null });
  sawVpn();
  await act('vpn', { on }); refresh();
}
$('vpnSwitch').onclick = $('homeVpnSwitch').onclick = switchVpn;

/** What an older box has none of stays away. */
function drawVpnPage() {
  const has = hasServers(), more = hasOwn();
  $('importHint').hidden = !has; $('serverScan').hidden = !has || !way.camera;
  for (const id of ['vpnPrev', 'vpnNext', 'vpnFast', 'vpnMore']) $(id).hidden = !has;
  for (const id of ['vpnFav', 'vpnLast', 'vpnMeasure', 'vpnSelf']) $(id).hidden = !more;
  if (has) return drawTunnel();
  for (const id of ['vpnSaid', 'vpnServers', 'vpnPast']) $(id).hidden = true;
  $('vpnMeter').classList.add('none'); drawFace(''); sayIn($('vpnWhere'), tr`فیلترشکن`); sayIn($('vpnText'), $('vpnNow').textContent); sayIn($('vpnOut'), ''); $('vpnText').classList.remove('bad');
}
/** The flag of the one in use, large; without one, a shield. */
function drawFace(code) {
  const f = $('vpnFlag'); if (f.dataset.is === code) return;
  f.dataset.is = code; f.replaceChildren(flag(code) || drawing('shield'));
}

/** In a sentence, how it is with it. */
function tunnelSays() {
  const t = tunnel, v = state.vpn;
  if (v.wanted && v.config && !v.allowed) return tr`روی تلویزیون یک اجازه می‌خواهد. آن‌جا «تأیید» را بزن.`;
  if (!v.config && !t?.chosen) return tr`هنوز سروری ندارد. لینکش را پایین همین صفحه بفرست.`;
  if (!t) return tr`دارد از تلویزیون می‌پرسد…`;
  if (!t.on) return tr`خاموش است`;
  if (t.trying) return tr`دارد امتحان می‌شود…`;
  if (t.state === 'connecting') return tr`دارد وصل می‌شود…`;
  if (t.state !== 'connected') return tr`وصل نشد. خودش دوباره امتحان می‌کند.`;
  return t.works === false ? tr`وصل است ولی چیزی از آن رد نمی‌شود. سرور دیگری را بزن.` : t.up < 6e4 ? tr`وصل شد` : tr`${about(t.up)} وصل است`;
}
/** The one that is on trial, or in use. */
const current = () => tunnel?.trying || tunnel?.chosen || null;
let heard = null;                                        // the last news that was shown
function drawTunnel() {
  const t = tunnel, c = current(), on = !!t?.on && t.state === 'connected' && !t.trying, f = t?.finding, try_ = t?.trying, sure = on && t.works !== false;
  drawFace(c && (on && t.country || c.country) || '');
  if ($('vpnWhere').dataset.is !== (c?.name || '')) { $('vpnWhere').dataset.is = c?.name || ''; $('vpnWhere').replaceChildren(named('bdi', c?.name || tr`فیلترشکن`)); }
  sayIn($('vpnText'), tunnelSays()); sayIn($('vpnOut'), sure && country(t.country) ? tr`اینترنت از ${country(t.country)} می‌آید` : '');
  $('vpnText').classList.toggle('bad', !!t?.on && !try_ && (t.state === 'error' || (on && t.works === false)));
  $('vpnDeck').classList.toggle('on', sure); $('vpnDeck').classList.toggle('loading', !!t?.on && (!!try_ || t.state === 'connecting'));
  const now = f ? (f.done < f.of ? tr`دارد سرورها را اندازه می‌گیرد…` : tr`دارد بهترین‌هایشان را امتحان می‌کند…`)
    : try_ ? tr`اگر وصل نشد، خودش به قبلی برمی‌گردد.` : t?.busy ? tr`دارد سرورهای اشتراک را می‌گیرد…` : t?.said || '';
  sayIn($('vpnSaid'), now); $('vpnSaid').hidden = !now; $('vpnSaid').classList.toggle('works', inWork() || !!t?.busy);
  // its news is told above: to one who is far down the list it comes there
  if (t) { if (heard !== null && t.said && t.said !== heard && $('vpnDeck').getBoundingClientRect().bottom < $('vpnPage').getBoundingClientRect().top) toast(t.said); heard = t.said; }
  // how far it is: of the servers measured, or of the seconds a server on trial has
  $('vpnMeter').classList.toggle('none', !f && !try_); if (f || try_) refill($('vpnMeter'), f ? f.done / Math.max(1, f.of) : 1 - try_.left / 30);
  const mine = roster?.servers.find((s) => s.id === c?.id), few = shelf.length < 2 && (!shelf.length || shelf[0].id === c?.id);
  $('vpnPrev').disabled = $('vpnNext').disabled = few; $('vpnFav').disabled = !mine; $('vpnFav').setAttribute('aria-pressed', String(!!mine?.fav));
  $('vpnLast').disabled = !t?.last; sayIn($('vpnLastName'), t?.last?.name || '');
  $('vpnFast').disabled = $('vpnMeasure').disabled = !t || inWork() || shelf.length < 2; sayIn($('vpnFastOf'), roster?.servers.length > 1 ? (part() ? tr`از ${titleOf(part())}` : tr`از همه`) : '');
  $('vpnSelfSwitch').setAttribute('aria-checked', String(!!t?.self));
  for (const r of lines.values()) r();
}
const toTop = () => $('vpnPage').scrollTo({ top: 0, behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' });
/** The next one of the list below, and the one before; one that is known to be dead is passed over. */
function beside(n) {
  const alive = shelf.filter((s) => !(s.ms < 0) || s.id === current()?.id), all = alive.length > 1 ? alive : shelf, i = all.findIndex((s) => s.id === current()?.id);
  const s = all[i < 0 ? (n > 0 ? 0 : all.length - 1) : (i + n + all.length) % all.length];
  if (s) takeServer(s);
}
$('vpnPrev').onclick = () => beside(-1);
$('vpnNext').onclick = () => beside(1);
$('vpnLast').onclick = () => takeServer(tunnel.last);
$('vpnFav').onclick = () => { const s = roster.servers.find((x) => x.id === current()?.id); if (s) starServer(s, !s.fav); };
/** Of the list below, or of all where that is what it shows. An older box knows only all. */
async function measureThese(only) {
  if (acting > 1) return;
  navigator.vibrate?.(12);
  const of = hasOwn() && part() ? { of: shelf.map((s) => s.id) } : {};
  Object.assign(tunnel, { finding: { done: 0, of: shelf.length }, said: '' }); drawTunnel(); toTop();
  if (!await act(only ? 'vpn/measure' : 'vpn/fastest', of)) { tunnel.finding = null; drawTunnel(); }
}
$('vpnFast').onclick = () => measureThese(false);
$('vpnMeasure').onclick = () => measureThese(true);
$('vpnMore').onclick = () => { $('vpnAdd').scrollIntoView({ block: 'center' }); $('config').focus({ preventScroll: true }); };
$('vpnSelfSwitch').onclick = async () => { const on = tunnel.self = !tunnel?.self; drawTunnel(); if (!await act('vpn/self', { on }) && tunnel) { tunnel.self = !on; drawTunnel(); } };

/* ---------- the servers ---------- */
/** For each server on the page, by its id, what brings the words on its row up to date. */
const lines = new Map();
/** The part of them that was chosen, kept on this phone: '' (all), 'fav', 'one' (of no subscription), 'sub:…' or 'land:…'. Words are looked for in all. */
let corner = null, look4 = '', shelf = [], much = 40, editing = false, waits = false;
const fold = (s) => s.toLowerCase().replace(/ي/g, 'ی').replace(/ك/g, 'ک').replace(/[\u200c\s]+/g, ' ').trim();          // fa
/** The quickest first, and those that did not answer last; where nothing was measured, as the subscription has them. */
const ordered = (list) => {
  const mark = (s) => (s.ms == null ? 1e6 : s.ms < 0 ? 2e6 : s.ms);
  return list.some((s) => s.ms != null) ? [...list].sort((a, b) => mark(a) - mark(b)) : list;
};
const part = () => (look4 ? 'find' : corner || '');
const alone = (s) => !roster.subs.some((x) => x.id === s.sub), subOf = (c) => (c.startsWith('sub:') ? roster.subs.find((x) => 'sub:' + x.id === c) : null);
/** The parts there are something in. */
function parts() {
  const { servers, subs } = roster;
  return [...(servers.some((s) => s.fav) ? ['fav'] : []), '', ...subs.map((x) => 'sub:' + x.id), ...(subs.length && servers.some(alone) ? ['one'] : [])];
}
const titleOf = (c) => (c === 'find' ? tr`پیداشده‌ها` : c === 'fav' ? tr`علاقه‌ها` : c === 'one' ? tr`تکی‌ها` : c.startsWith('land:') ? country(c.slice(5)) : subOf(c)?.name || tr`همه`);
const inPart = (c) => (s) => (c === 'fav' ? s.fav : c === 'one' ? alone(s) : c.startsWith('sub:') ? 'sub:' + s.sub === c : c.startsWith('land:') ? s.country === c.slice(5) : true);
function pickPart(c) {
  corner = c; localStorage.setItem('kashi-servers', c); look4 = $('serverFind').value = ''; much = 40; drawServers('smooth');
}
const lands = () => [...new Set(roster.servers.map((s) => s.country).filter(known))];

function drawServers(behavior) {
  if (editing && $('serverHead').parentNode.contains(document.activeElement) && document.activeElement.matches('.name')) { waits = true; return drawTunnel(); }   // somebody writes
  waits = false;
  const { servers, subs } = roster, all = parts(), many = servers.length > MANY, held = document.activeElement?.closest?.('#serverList li')?.dataset.id;
  if (corner === null) corner = localStorage.getItem('kashi-servers') ?? (all[0] || '');
  if (!all.includes(corner) && !lands().includes(corner.slice(5))) corner = all[0];
  if (!servers.length) editing = false;
  const at = part(), sub = subOf(at);
  shelf = ordered(servers.filter(look4 ? (s) => fold(s.name + ' ' + country(s.country)).includes(look4) : inPart(at)));
  $('vpnServers').hidden = !servers.length && !subs.length;
  $('serverForm').hidden = !many; $('serverGroups').hidden = all.length < 2;
  drawParts(all, at, behavior); drawLands(at); drawHead(at, sub);
  lines.clear(); $('serverList').replaceChildren(); moreServers();
  sayIn($('serversSaid'), shelf.length ? '' : look4 ? tr`سروری با این اسم نیست.` : sub ? tr`این اشتراک هنوز سروری نداده. «تازه کن» را بزن.` : '');
  drawTunnel();
  if (held) $('serverList').querySelector(`[data-id="${CSS.escape(held)}"] button`)?.focus({ preventScroll: true });
}
/** The first of them, and more as one goes down. */
function moreServers() {
  const from = $('serverList').children.length, list = shelf;
  $('serverList').append(...list.slice(from, much).map(editing ? serverEdits : serverRow));
}
// also for one who flings the page to its end at once
$('vpnPage').addEventListener('scroll', () => { const end = $('serverList').lastChild; if (end && shelf.length > much && end.getBoundingClientRect().top < innerHeight + 600) { much += 60; moreServers(); } }, { passive: true });
function drawParts(all, at, behavior) {
  const line = $('serverGroups'), is = JSON.stringify(all.map((c) => [c, titleOf(c)]));
  if (line.dataset.is !== is) { line.dataset.is = is; line.replaceChildren(...all.map((c) => { const b = named('button', titleOf(c), { onclick: () => pickPart(c) }); b.dataset.part = c; return b; })); }
  for (const b of line.children) b.setAttribute('aria-pressed', String(b.dataset.part === at || (at === 'find' && !b.dataset.part)));
  alongTo(line, behavior);
}
function drawLands(at) {
  const all = lands().map((c) => [c, country(c)]).sort((a, b) => a[1].localeCompare(b[1], LOCALE)), s = $('serverLand'), is = all.join();
  if (s.dataset.is !== is) { s.dataset.is = is; s.replaceChildren(...[['', tr`کشورها`], ...all].map(([value, textContent]) => el('option', { value, textContent }))); }
  s.value = at.startsWith('land:') ? at.slice(5) : ''; s.classList.toggle('chosen', !!s.value);
}
$('serverLand').onchange = () => pickPart($('serverLand').value && 'land:' + $('serverLand').value);
$('serverFind').oninput = () => { if (!roster) return; const w = fold($('serverFind').value); if (w !== look4) { look4 = w; much = 40; drawServers(); } };

/** Over the list: whose servers they are, what is left of a subscription and until when, and what can be done with it. */
function drawHead(at, x) {
  const n = tr`${number(shelf.length)} سرور`, own = editing && x && hasOwn();
  $('serverTitle').replaceChildren(own ? nameField(x.name, tr`اسم این اشتراک`, { sub: x.id }) : named('bdi', x || at.startsWith('land:') ? titleOf(at) : n));
  if (!x) { sayIn($('serverLeft'), at.startsWith('land:') ? n : ''); $('serverLeft').className = ''; } else {
    const days = Math.ceil((x.until - Date.now()) / 864e5), late = !!x.until && days < 1, out = !!x.total && x.used >= x.total;
    sayIn($('serverLeft'), [x.total && (out ? tr`حجمش تمام شده` : tr`${size(x.total - x.used)} مانده`), x.until && (late ? tr`وقتش تمام شده` : tr`${number(days)} روز مانده`), x.count && n, x.failed && tr`آخرین بار تازه نشد`].filter(Boolean).join(' · '));
    $('serverLeft').className = late || out || x.failed ? 'bad' : '';
  }
  $('serverMeter').hidden = !x?.total; if (x?.total) refill($('serverMeter'), x.used / x.total);
  $('serverFresh').hidden = !x || editing; $('serverEdit').hidden = !shelf.length && !x; $('serverEdit').setAttribute('aria-pressed', String(editing)); sayIn($('serverEdit'), editing ? tr`تمام${''}` : tr`ویرایش`);
  $('serverDrop').hidden = !x || !editing; if (x) $('serverDrop').ariaLabel = tr`برداشتن ${x.name}`;
}
$('serverDrop').append(drawing('bin'));
$('serverEdit').onclick = () => { document.activeElement?.blur?.(); editing = !editing; drawServers(); $('serverEdit').focus({ preventScroll: true }); };
$('serverFresh').onclick = () => { const x = subOf(part()); if (x && acting < 2 && !tunnel?.busy) act('vpn/refresh', { sub: x.id }, tr`دارد سرورهایش را می‌گیرد…`); };
$('serverDrop').onclick = () => { const x = subOf(part()); if (x && confirm(tr`اشتراک ${quoted(x.name)} با همه‌ی سرورهایش برداشته شود؟`)) act('vpn/remove', { sub: x.id }); };

function serverRow(s) {
  const line = el('small'), where = country(s.country), from = part().startsWith('sub:') ? '' : roster.subs.find((x) => x.id === s.sub)?.name || '';
  const top = el('button', { className: 'server', onclick: () => takeServer(s) }, el('span', { className: 'flag', textContent: flag(s.country) || '🌐', ariaHidden: 'true' }), el('span', { className: 'words' }, named('b', s.name), line));
  if (s.ms != null) { const [look, word, ms] = speed(s.ms); top.append(el('span', { className: 'speed ' + look }, word, ...(ms == null ? [] : [el('small', { textContent: number(ms) })]))); }
  const node = el('li', {}, top); node.dataset.id = s.id;
  if (hasOwn()) { const b = el('button', { className: 'star', ariaLabel: tr`علاقه‌مندی: ${s.name}`, onclick: () => starServer(s, !s.fav) }, drawing('star')); b.setAttribute('aria-pressed', String(!!s.fav)); node.append(b); }
  const tell = () => {
    const t = tunnel, trying = t?.trying?.id === s.id, here = !t?.trying && t?.chosen?.id === s.id;
    if (here || trying) top.setAttribute('aria-current', 'true'); else top.removeAttribute('aria-current');
    sayIn(line, trying ? tr`دارد امتحان می‌شود…` : here ? (t.on && t.state === 'connected' ? tr`همین حالا وصل است` : tr`انتخاب شده`) : [s.name.includes(where) ? '' : where, from].filter(Boolean).join(' · '));
  };
  lines.set(s.id, tell); tell();
  return node;
}
/** The same while they are put in order: a name of one's own, and away with it. */
function serverEdits(s) {
  const node = el('li', { className: 'edits' }, el('span', { className: 'flag', textContent: flag(s.country) || '🌐', ariaHidden: 'true' }), hasOwn() ? nameField(s.name, tr`اسم سرور ${s.name}`, { id: s.id }) : named('b', s.name));
  node.dataset.id = s.id;
  // one of a subscription would be back with its next refresh
  if (alone(s)) node.append(el('button', { className: 'gone', ariaLabel: tr`برداشتن ${s.name}`, onclick: () => { if (confirm(tr`سرور ${quoted(s.name)} از فیلترشکن برداشته شود؟`)) act('vpn/remove', { id: s.id }); } }, drawing('bin')));
  return node;
}
/** Kept when one is done with it; emptied, it has its old name again. */
function nameField(name, label, which) {
  const f = el('input', { className: 'name', value: name, dir: 'auto', ariaLabel: label, enterKeyHint: 'done', maxLength: 60, autocomplete: 'off' });
  f.onkeydown = (e) => { if (e.key === 'Enter') f.blur(); };
  f.onchange = async () => { const v = f.value.trim(); if (v !== name && !await act('vpn/name', { ...which, name: v }, v ? tr`اسمش عوض شد` : tr`اسم خودش برگشت`)) f.value = name; };
  f.onblur = () => setTimeout(() => { if (waits && roster) drawServers(); });
  return f;
}
async function starServer(s, on) {
  navigator.vibrate?.(12);
  const first = on && !roster.servers.some((x) => x.fav), star = (fav) => { for (const x of roster?.servers || []) if (x.id === s.id) x.fav = fav; s.fav = fav; const b = $('serverList').querySelector(`[data-id="${CSS.escape(s.id)}"] .star`); b?.setAttribute('aria-pressed', String(fav)); if (roster) { drawParts(parts(), part()); drawTunnel(); } };
  star(on);
  if (!await act('vpn/fav', { id: s.id, on }, first ? tr`به «علاقه‌ها» رفت، اول دسته‌ها` : '')) star(!on);
}
/** Connects to it; the box itself goes back where that does not work. */
async function takeServer(s) {
  if (acting > 1 || !tunnel || !s || tunnel.trying?.id === s.id) return;
  navigator.vibrate?.(12);
  if (tunnel.chosen?.id === s.id && tunnel.on && tunnel.state === 'connected' && !tunnel.trying && tunnel.works !== false) return toast(tr`همین حالا به همین وصل است`);
  Object.assign(tunnel, { trying: { id: s.id, name: s.name, country: s.country, left: 30 }, finding: null, said: '', on: true }); state.vpn.wanted = true; sawVpn();
  if (!await act('vpn/choose', { id: s.id })) tunnel.trying = null;
  refresh();
}

/* ---------- a new one ---------- */
async function addServers(text) {
  acting++; acts++;
  try {
    const r = await ask('vpn/add', { text }, 30);
    toast(r.sub ? tr`اشتراک رسید. دارد سرورهایش را می‌گیرد…` : !r.added ? tr`این سرور از قبل هست` : r.added > 1 ? tr`${number(r.added)} سرور اضافه شد` : tr`سرور اضافه شد`);
    return true;
  } catch (e) { toast(why(e)); return false; } finally { acting--; acts++; askSoon(); refresh(); }
}
/** Only the phones' app has a camera (way.camera, of shell.js): the page of the home network is plain http. */
function serverEye(on) {
  $('serverEye').hidden = !on; $('serverScan').textContent = on ? tr`بستن دوربین` : tr`خواندن QR با دوربین`; $('serverScan').setAttribute('aria-expanded', String(on));
}
function closeServerEye() { if (!$('serverEye').hidden) { way.closeCamera(); serverEye(false); } }
$('serverScan').onclick = async () => {
  if (!$('serverEye').hidden) return closeServerEye();
  let last = '';
  serverEye(true); $('serverEye').scrollIntoView({ block: 'center' });
  try {
    await way.camera($('serverEye').firstElementChild, (text) => {
      if (text === last) return;
      last = text;
      if (!/^\s*[a-z][\w+.-]*:\/\/\S/i.test(text)) return toast(tr`این QR مال فیلترشکن نیست`);
      closeServerEye(); addServers(text.trim());
    });
  } catch (e) { serverEye(false); toast(e.name === 'NotAllowedError' ? tr`این برنامه اجازه‌ی دوربین ندارد. در تنظیمات گوشی اجازه بده.` : tr`دوربین باز نشد`); }
};

/* ---------- the apps that go around it ---------- */
function drawPast() {
  const past = apps.filter((a) => a.bypass).map((a) => a.label);
  $('vpnPast').hidden = false;
  sayIn($('pastText'), past.length ? past.join(tr`، `) : tr`همه‌ی برنامه‌ها از فیلترشکن رد می‌شوند. برای برنامه‌های ایرانی، مثل فیلیمو، بهتر است نشوند.`);
}
$('pastEdit').onclick = () => go('appsPage');

document.addEventListener('visibilitychange', () => { if (document.hidden) closeServerEye(); else if (tab === 'vpnPage') OPENS.vpnPage(); });
