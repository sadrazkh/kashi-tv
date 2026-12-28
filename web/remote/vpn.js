'use strict';
// The VPN's own page (docs/api.md): its switch, where it comes out, and the servers to choose from. It stands on app.js,
// films.js and live.js, whose act() counts the presses.

/** An older box does not say it: there the page has the switch, and a config is confirmed on the TV. */
const hasServers = () => !!state?.servers;
/** The last word of GET vpn, and of its servers; null: it was not asked yet. */
let tunnel = null, roster = null, watchingVpn = false, gettingRoster = false;
/** The groups of which all is shown, by the subscription's id. */
const unfolded = new Set();
const FEW = 8, MANY = 14;

const known = (code) => /^[A-Z]{2}$/.test(code || '');
const flag = (code) => (known(code) ? String.fromCodePoint(...[...code].map((c) => 127397 + c.charCodeAt(0))) : '');
/** «آلمان»; empty where it is not known. */
const country = (code) => (known(code) ? land(code) : '');
/** The way there and back: its look, its word, and the milliseconds. */
const speed = (ms) => (ms < 0 ? ['dead', 'جواب نداد'] : ms < 200 ? ['fast', 'سریع', ms] : ms < 500 ? ['fair', 'متوسط', ms] : ['slow', 'کند', ms]);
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
  const asked = token;
  if (!roster) sayIn($('serversSaid'), 'سرورها دارند می‌آیند…');
  try { const r = await ask('vpn/servers', null, 30); if (asked === token) { roster = r; drawServers(); } }
  catch (e) { if (asked === token && !roster) sayIn($('serversSaid'), why(e)); }
  gettingRoster = false;
}
OPENS.vpnPage = () => {
  drawVpnPage();
  if (!hasServers()) return;
  watchVpn(); fetchFor('apps', (r) => { apps = r.apps; drawPast(); });
};
LEAVES.vpnPage = () => closeServerEye();
/** The app goes over to another box. */
function otherVpn() {
  tunnel = roster = null; unfolded.clear(); lines.clear(); closeServerEye();
  $('serverFind').value = $('config').value = ''; $('serverList').replaceChildren(); sayIn($('serversSaid'), '');
}

/* ---------- the switch, here and on a phone that has only this of it ---------- */
/** With each word of the box: also what an older one says of it. */
function sawVpn() {
  const v = state.vpn, home = !settings() && hasServers() && v.config;
  for (const b of [$('vpnSwitch'), $('homeVpnSwitch')]) b.setAttribute('aria-checked', String(v.wanted));
  $('homeVpn').hidden = !home;
  if (home) sayIn($('homeVpnText'), !v.wanted ? 'خاموش است' : v.state === 'connected' ? 'روشن است' : v.state === 'connecting' ? 'دارد وصل می‌شود' : 'وصل نیست، دوباره امتحان می‌کند');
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
  const has = hasServers();
  $('importHint').hidden = !has; $('serverScan').hidden = !has || !way.camera;
  if (has) return drawTunnel();
  for (const id of ['vpnFlag', 'vpnSaid', 'vpnMeter', 'vpnFast', 'vpnServers', 'vpnPast']) $(id).hidden = true;
  sayIn($('vpnWhere'), 'فیلترشکن'); sayIn($('vpnText'), $('vpnNow').textContent); $('vpnText').classList.remove('bad');
}

/** In a sentence, how it is with it. */
function tunnelSays() {
  const t = tunnel, v = state.vpn;
  if (v.wanted && v.config && !v.allowed) return 'روی تلویزیون یک اجازه می‌خواهد. آن‌جا «تأیید» را بزن.';
  if (!v.config && !t?.chosen) return 'هنوز سروری ندارد. لینکش را پایین همین صفحه بفرست.';
  if (!t) return 'دارد از تلویزیون می‌پرسد…';
  if (!t.on) return 'خاموش است';
  if (t.trying || t.state === 'connecting') return 'دارد وصل می‌شود';
  if (t.state !== 'connected') return 'وصل نشد. خودش دوباره امتحان می‌کند.';
  return t.works === false ? 'وصل است ولی چیزی از آن رد نمی‌شود. سرور دیگری را بزن.' : t.up < 6e4 ? 'وصل شد' : about(t.up) + ' است که وصل است';
}
function drawTunnel() {
  const t = tunnel, on = !!t?.on && t.state === 'connected' && !t.trying, at = on ? t.country : '', f = t?.finding, try_ = t?.trying;
  $('vpnFlag').hidden = !flag(at); sayIn($('vpnFlag'), flag(at));
  sayIn($('vpnWhere'), country(at) || 'فیلترشکن'); sayIn($('vpnText'), tunnelSays());
  $('vpnText').classList.toggle('bad', !!t?.on && !try_ && (t.state === 'error' || (on && t.works === false)));
  const now = f ? (f.done < f.of ? 'دارد سرورها را اندازه می‌گیرد…' : 'دارد بهترین‌هایشان را امتحان می‌کند…')
    : try_ ? `دارد ${quoted(try_.name)} را امتحان می‌کند. اگر نشد، خودش به قبلی برمی‌گردد.` : t?.busy ? 'دارد سرورهای اشتراک را می‌گیرد…' : t?.said || '';
  sayIn($('vpnSaid'), now); $('vpnSaid').hidden = !now; $('vpnSaid').classList.toggle('works', inWork() || !!t?.busy);
  // how far it is: of the servers measured, or of the seconds a server on trial has
  $('vpnMeter').hidden = !f && !try_; if (f || try_) refill($('vpnMeter'), f ? f.done / Math.max(1, f.of) : 1 - try_.left / 30);
  $('vpnFast').hidden = !(roster?.servers.length > 1); $('vpnFast').disabled = !t || inWork();
  for (const tell of lines.values()) tell();
}
const toTop = () => $('vpnPage').scrollTo({ top: 0, behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' });
$('vpnFast').onclick = async () => {
  if (acting > 1) return;
  navigator.vibrate?.(12);
  Object.assign(tunnel, { finding: { done: 0, of: roster.servers.length }, said: '' }); drawTunnel(); toTop();
  if (!await act('vpn/fastest', {})) { tunnel.finding = null; drawTunnel(); }
};

/* ---------- the servers ---------- */
/** For each server on the page, by its id, what brings the words on its row up to date. */
const lines = new Map();
const fold = (s) => s.toLowerCase().replace(/ي/g, 'ی').replace(/ك/g, 'ک').replace(/[\u200c\s]+/g, ' ').trim();
/** The quickest first, and those that did not answer last; where nothing was measured, as the subscription has them. */
const ordered = (list) => {
  const mark = (s) => (s.ms == null ? 1e6 : s.ms < 0 ? 2e6 : s.ms);
  return list.some((s) => s.ms != null) ? [...list].sort((a, b) => mark(a) - mark(b)) : list;
};

function drawServers() {
  const { servers, subs } = roster, long = servers.length > MANY, look = long ? fold($('serverFind').value) : '';
  const fits = (s) => !look || fold(s.name + ' ' + country(s.country)).includes(look), held = document.activeElement?.closest?.('#serverList li')?.dataset.id;
  const ofNone = servers.filter((s) => !subs.some((x) => x.id === s.sub));
  $('serverFind').hidden = !long; $('vpnServers').hidden = !servers.length && !subs.length;
  lines.clear();
  $('serverList').replaceChildren(...[...subs, ...(ofNone.length ? [null] : [])].flatMap((sub) => {
    const id = sub?.id || '', found = ordered(sub ? servers.filter((s) => s.sub === id) : ofNone).filter(fits);
    if (look && !found.length) return [];
    // the one in use is seen, wherever it stands in the list
    const some = look || unfolded.has(id) || found.length <= FEW + 2 ? found : found.filter((s, i) => i < FEW || s.id === tunnel?.chosen?.id);
    return [el('div', { className: 'servers' }, ...(sub ? [subHead(sub)] : subs.length ? [el('h3', { textContent: 'سرورهای جدا' })] : []), el('ul', {}, ...some.map(serverRow)),
      ...(some.length < found.length ? [el('button', { className: 'small', textContent: `همه‌ی ${number(found.length)} سرور`, onclick: () => { unfolded.add(id); drawServers(); } })] : []))];
  }));
  sayIn($('serversSaid'), look && !lines.size ? 'سروری با این اسم نیست.' : '');
  drawTunnel();
  if (held) $('serverList').querySelector(`[data-id="${CSS.escape(held)}"] button`)?.focus({ preventScroll: true });
}
$('serverFind').oninput = () => { if (roster) drawServers(); };

function serverRow(s) {
  const line = el('small'), where = country(s.country);
  const top = el('button', { className: 'server', onclick: () => takeServer(s) }, el('span', { className: 'flag', textContent: flag(s.country) || '🌐', ariaHidden: 'true' }), el('span', { className: 'words' }, named('b', s.name), line));
  if (s.ms != null) { const [look, word, ms] = speed(s.ms); top.append(el('span', { className: 'speed ' + look }, word, ...(ms == null ? [] : [el('small', { textContent: number(ms) })]))); }
  const node = el('li', {}, top); node.dataset.id = s.id;
  // one of a subscription would be back with its next refresh
  if (!roster.subs.some((x) => x.id === s.sub)) node.append(el('button', { className: 'gone', ariaLabel: 'برداشتن ' + s.name, onclick: () => { if (confirm(`سرور ${quoted(s.name)} از فیلترشکن برداشته شود؟`)) act('vpn/remove', { id: s.id }); } }, drawing('bin')));
  const tell = () => {
    const t = tunnel, trying = t?.trying?.id === s.id, here = !t?.trying && t?.chosen?.id === s.id;
    if (here || trying) top.setAttribute('aria-current', 'true'); else top.removeAttribute('aria-current');
    sayIn(line, trying ? 'دارد امتحان می‌شود…' : here ? (t.on && t.state === 'connected' ? 'همین حالا وصل است' : 'انتخاب شده') : s.name.includes(where) ? '' : where);
  };
  lines.set(s.id, tell); tell();
  return node;
}
/** Connects to it; the box itself goes back where that does not work. */
async function takeServer(s) {
  if (acting > 1 || !tunnel || tunnel.trying?.id === s.id) return;
  navigator.vibrate?.(12);
  if (tunnel.chosen?.id === s.id && tunnel.on && tunnel.state === 'connected' && tunnel.works !== false) return toast('همین حالا به همین وصل است');
  Object.assign(tunnel, { trying: { id: s.id, name: s.name, country: s.country, left: 30 }, finding: null, said: '', on: true }); state.vpn.wanted = true; sawVpn(); toTop();
  if (!await act('vpn/choose', { id: s.id })) tunnel.trying = null;
  refresh();
}

/** A subscription: what is left of it, and until when. */
function subHead(x) {
  const days = Math.ceil((x.until - Date.now()) / 864e5), late = !!x.until && days < 1, out = !!x.total && x.used >= x.total;
  const said = [x.total && (out ? 'حجمش تمام شده' : size(x.total - x.used) + ' مانده'), x.until && (late ? 'وقتش تمام شده' : number(days) + ' روز مانده'), x.count ? x.count > FEW + 2 && number(x.count) + ' سرور' : 'سروری ندارد', x.failed && 'آخرین بار تازه نشد'].filter(Boolean).join(' · ');
  return el('div', { className: 'sub' },
    el('div', { className: 'words' }, named('h3', x.name), el('small', { textContent: said, className: late || out || x.failed ? 'bad' : '' }), ...(x.total ? [meter(x.used / x.total)] : [])),
    el('button', { className: 'small', textContent: 'تازه کن', ariaLabel: 'تازه کردن ' + x.name, onclick: () => { if (acting < 2 && !tunnel?.busy) act('vpn/refresh', { sub: x.id }, 'دارد سرورهایش را می‌گیرد…'); } }),
    el('button', { className: 'gone', ariaLabel: 'برداشتن ' + x.name, onclick: () => { if (confirm(`اشتراک ${quoted(x.name)} با همه‌ی سرورهایش برداشته شود؟`)) act('vpn/remove', { sub: x.id }); } }, drawing('bin')));
}

/* ---------- a new one ---------- */
async function addServers(text) {
  acting++; acts++;
  try {
    const r = await ask('vpn/add', { text }, 30);
    toast(r.sub ? 'اشتراک رسید. دارد سرورهایش را می‌گیرد…' : !r.added ? 'این سرور از قبل هست' : r.added > 1 ? number(r.added) + ' سرور اضافه شد' : 'سرور اضافه شد');
    return true;
  } catch (e) { toast(why(e)); return false; } finally { acting--; acts++; askSoon(); refresh(); }
}
/** Only the phones' app has a camera (way.camera, of shell.js): the page of the home network is plain http. */
function serverEye(on) {
  $('serverEye').hidden = !on; $('serverScan').textContent = on ? 'بستن دوربین' : 'خواندن QR با دوربین'; $('serverScan').setAttribute('aria-expanded', String(on));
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
      if (!/^\s*[a-z][\w+.-]*:\/\/\S/i.test(text)) return toast('این QR مال فیلترشکن نیست');
      closeServerEye(); addServers(text.trim());
    });
  } catch (e) { serverEye(false); toast(e.name === 'NotAllowedError' ? 'این برنامه اجازه‌ی دوربین ندارد. در تنظیمات گوشی اجازه بده.' : 'دوربین باز نشد'); }
};

/* ---------- the apps that go around it ---------- */
function drawPast() {
  const past = apps.filter((a) => a.bypass).map((a) => a.label);
  $('vpnPast').hidden = false;
  sayIn($('pastText'), past.length ? past.join('، ') : 'همه‌ی برنامه‌ها از فیلترشکن رد می‌شوند. برای برنامه‌های ایرانی، مثل فیلیمو، بهتر است نشوند.');
}
$('pastEdit').onclick = () => go('appsPage');

document.addEventListener('visibilitychange', () => { if (document.hidden) closeServerEye(); else if (tab === 'vpnPage') OPENS.vpnPage(); });
