'use strict';
const $ = (id) => document.getElementById(id);
const THEMES = ['لعاب', 'غروب', 'صبح', 'مهتاب', 'کویر', 'ایوان', 'سفر', 'کلبه', 'شب‌نشینی'];
const MAX_TILES = 5;
/** The way to the box. The phones' app brings its own (web/app/way.js); else this page came from the box itself, or from the relay. */
const way = window.way || { request: (path, opts) => fetch('api/' + path, opts), away: location.pathname.startsWith('/b/') };
const APP = !!window.way;
/** This phone's key to the box. The app may know several boxes, and keeps the key of each (web/app/way.js). */
let token = APP ? way.token : localStorage.getItem('token');
let state = null;
let apps = [];

/* ---------- the box ---------- */
class Refused extends Error {}

async function ask(path, body, seconds = way.away ? 20 : 6, read = (r) => r.json()) {
  const ctl = new AbortController(), asked = token;
  const timer = setTimeout(() => ctl.abort(), seconds * 1000);
  let res;
  try {
    res = await way.request(path, {
      method: body ? 'POST' : 'GET', signal: ctl.signal,
      headers: Object.assign({ Authorization: 'Bearer ' + (token || '') }, body && { 'Content-Type': 'application/json' }),
      body: body && JSON.stringify(body)
    });
  } finally { clearTimeout(timer); }
  if (res.status === 401) { if (asked === token) forget(); throw new Refused('این گوشی باید دوباره وصل شود'); }
  if (!res.ok) throw new Refused((await res.json()).error);
  return read(res);
}

/** Ask, and say what went wrong. True when it was done. */
async function tell(path, body, done, seconds) {
  try { await ask(path, body, seconds); if (done) toast(done); return true; }
  catch (e) { toast(e instanceof Refused ? e.message : 'تلویزیون جواب نمی‌دهد'); return false; }
}

let toastTimer;
function toast(text) {
  $('toast').textContent = text; $('toast').hidden = false;
  clearTimeout(toastTimer); toastTimer = setTimeout(() => { $('toast').hidden = true; }, 3500);
}

function el(tag, props, ...children) {
  const n = Object.assign(document.createElement(tag), props);
  n.append(...children);
  return n;
}

/* ---------- pairing ---------- */
const latin = (s) => s.replace(/[۰-۹٠-٩]/g, (d) => d.charCodeAt(0) & 15).replace(/\D/g, '');

function keepToken(t) { token = t; if (APP) way.keepToken(t); else if (t) localStorage.setItem('token', t); else localStorage.removeItem('token'); }
function forget() { grow(false); keepToken(null); show(); }

$('pairForm').onsubmit = async (e) => {
  e.preventDefault();
  try {
    keepToken((await ask('pair', { code: latin($('code').value), name: $('phoneName').value })).token);
    $('code').value = '';
    show();
  } catch (err) { toast(err instanceof Refused ? err.message : 'تلویزیون جواب نمی‌دهد'); }
};

/* ---------- keys ---------- */
let busy = 0;
async function press(key) {
  if (busy > 1) return;                 // a slow line must not go on moving after the finger is gone
  busy++;
  try { await tell('key', { key }); } finally { busy--; }
}
document.addEventListener('pointerdown', (e) => {
  const b = e.target.closest('[data-key]');
  if (!b || e.button) return;
  navigator.vibrate?.(12);
  press(b.dataset.key);
  if (!('repeat' in b.dataset)) return;
  let every;
  const wait = setTimeout(() => { every = setInterval(() => press(b.dataset.key), 160); }, 420);
  const stop = () => { clearTimeout(wait); clearInterval(every); };
  for (const t of ['pointerup', 'pointercancel', 'blur']) window.addEventListener(t, stop, { once: true });
});
// a screen reader or a keyboard clicks without a pointer
document.addEventListener('click', (e) => { const b = e.target.closest('[data-key]'); if (b && e.detail === 0) press(b.dataset.key); });
document.addEventListener('contextmenu', (e) => { if (e.target.closest('[data-key]')) e.preventDefault(); });

/* ---------- forms ---------- */
function form(id, input, send) {
  $(id).onsubmit = async (e) => {
    e.preventDefault();
    const v = $(input).value.trim();
    if (v && await send(v)) { $(input).value = ''; $(input).blur(); }
  };
}
form('ytForm', 'yt', (v) => tell('link', { url: 'https://www.youtube.com/results?search_query=' + encodeURIComponent(v) }, 'روی تلویزیون باز شد'));
form('linkForm', 'link', (v) => tell('link', { url: v }, 'روی تلویزیون باز شد'));
form('msgForm', 'msg', (v) => tell('message', { text: v }, 'پیام روی تلویزیون است'));
form('importForm', 'config', (v) => tell('vpn/import', { text: v }, 'روی تلویزیون تأییدش کن'));

/* ---------- the TV's picture: a finger on it is one on the TV, a stroke is the arrows ---------- */
const nap = (ms) => new Promise((r) => setTimeout(r, ms));
let looking = false, shot = 0, fieldId = 0, seen = false;
/** One line about the picture, and behind it the picture. A box from before 0.3 has both in JSON. */
async function unpack(res) {
  if ((res.headers.get('Content-Type') || '').includes('json')) {
    const r = await res.json();
    return Object.assign(r, { jpeg: r.jpeg && Uint8Array.from(atob(r.jpeg), (c) => c.charCodeAt(0)) });
  }
  const all = new Uint8Array(await res.arrayBuffer()), end = all.indexOf(10);
  return Object.assign(JSON.parse(new TextDecoder().decode(all.subarray(0, end))), { jpeg: end + 1 < all.length && all.subarray(end + 1) });
}
let waiting = null, painting = false, black = false;
/** The newest picture only: one that is late gives way, and the next is asked for meanwhile. */
async function paint(jpeg) {
  waiting = jpeg;
  if (painting) return;
  painting = true;
  while (waiting) {
    const b = new Blob([waiting], { type: 'image/jpeg' }); waiting = null;
    try {
      const p = await createImageBitmap(b), c = $('live');
      if (c.width !== p.width || c.height !== p.height) { c.width = p.width; c.height = p.height; }
      c.getContext('2d').drawImage(p, 0, 0); p.close(); c.dataset.drawn = 1 + Number(c.dataset.drawn || 0);
      if (looking && !black) showLive(true);
    } catch { /* half a picture: the next one is on its way */ }
  }
  painting = false;
}
async function look() {
  if (looking) return;
  looking = true;
  while (tab === 'keys' && token && !document.hidden && state && 'screen' in state && misses < 2) {
    try {
      const r = await ask(`screen?after=${shot}&field=${fieldId}&raw=1`, null, 30, unpack);
      if (r.jpeg) { black = false; paint(r.jpeg); }
      else if (r.dark) { black = true; showLive(false); }
      if (r.fieldId !== fieldId) drawField(r.field);
      shot = r.n; fieldId = r.fieldId;
      if (!state.screen) await nap(500);
    } catch { await nap(1500); }
  }
  looking = false; shot = 0; showLive(false);
}

/* the picture on the whole phone */
let full = false, awake = null;
async function grow(on) {
  if (full === on) return;
  full = on;
  $('app').classList.toggle('full', on);
  if (!on) { awake?.release(); awake = null; if (document.fullscreenElement) document.exitFullscreen().catch(() => {}); return; }
  navigator.wakeLock?.request('screen').then((l) => { if (full) awake = l; else l.release(); }).catch(() => {});
  // an iPhone has neither of these for a page: there it is laid on its side by style.css, for a phone turned by hand
  try { await document.documentElement.requestFullscreen({ navigationUI: 'hide' }); await screen.orientation.lock('landscape'); } catch { /* as it is */ }
}
$('grow').onclick = () => grow(true);
$('shrink').onclick = () => grow(false);
document.addEventListener('fullscreenchange', () => { if (!document.fullscreenElement) grow(false); });

/** Where in this node a finger is, by the node's own top left corner: the whole-phone picture lies on its side while the phone is held upright. */
function within(node, e) {
  const r = node.getBoundingClientRect();
  return full && matchMedia('(orientation: portrait)').matches ? { x: e.clientY - r.top, y: r.right - e.clientX, w: r.height, h: r.width }
    : { x: e.clientX - r.left, y: e.clientY - r.top, w: r.width, h: r.height };
}
function showLive(on = seen) { seen = on; on &&= tab === 'keys'; $('live').hidden = !on; $('app').classList.toggle('live', on); }

/** Where on the TV this is, from 0 to 1; null: beside the picture. */
function onTv(e) {
  const at = within($('live'), e), k = Math.min(at.w / $('live').width, at.h / $('live').height);
  const w = $('live').width * k, h = $('live').height * k;
  const x = (at.x - (at.w - w) / 2) / w, y = (at.y - (at.h - h) / 2) / h;
  return x >= 0 && x <= 1 && y >= 0 && y <= 1 ? { x, y } : null;
}
let from = null;
$('live').onpointerdown = (e) => { from = { ...within($('live'), e), went: false }; $('live').setPointerCapture(e.pointerId); };
$('live').onpointermove = (e) => {
  if (!from) return;
  const now = within($('live'), e), dx = now.x - from.x, dy = now.y - from.y;
  if (Math.max(Math.abs(dx), Math.abs(dy)) < 44) return;
  press(Math.abs(dx) > Math.abs(dy) ? (dx > 0 ? 'right' : 'left') : dy > 0 ? 'down' : 'up');
  from = { ...now, went: true };
};
$('live').onpointerup = (e) => {
  const at = from && !from.went && onTv(e); from = null;
  if (!at) return;
  navigator.vibrate?.(12);
  const box = within($('masthead'), e), dot = el('i', { className: 'touch' });
  dot.style.left = box.x + 'px'; dot.style.top = box.y + 'px';
  $('masthead').append(dot); setTimeout(() => dot.remove(), 500);
  tell('tap', at);
};
$('live').onpointercancel = () => { from = null; };

/* ---------- writing on the TV ---------- */
let field = null, sending = false, unsent = null;
function writing(open) {
  $('textForm').hidden = !open;
  $('write').setAttribute('aria-expanded', String(open));
  $('pad').hidden = open;
  if (open && !field) $('textSaid').textContent = 'اول روی تلویزیون برو روی جای نوشتن، بعد اینجا بنویس';
}
$('write').onclick = () => { writing($('textForm').hidden); if (!$('textForm').hidden) $('text').focus(); };

/** [now]: the place on the TV one can write in, as the box tells it; null: there is none. */
function drawField(now) {
  const was = field; field = now;
  if (!now) { if (was) writing(false); return; }
  $('textSaid').textContent = 'هر چه بنویسی همان لحظه روی تلویزیون می‌آید';
  $('text').type = now.password ? 'password' : 'text';
  $('text').placeholder = now.hint || 'اینجا بنویس';
  if (document.activeElement !== $('text') && unsent === null) $('text').value = now.text;
  // one writes with the phone upright, and with the keyboard on it there is no room for more
  if (!was) { grow(false); writing(true); }
}
/** Each letter as it comes; a slow line gets the last word only. */
async function sendText() {
  unsent = $('text').value;
  if (sending) return;
  sending = true;
  try { while (unsent !== null) { const v = unsent; unsent = null; if (!await tell('text', { text: v })) break; } }
  finally { sending = false; unsent = null; }
}
$('text').oninput = () => { if (field) sendText(); };
$('textForm').onsubmit = async (e) => {
  e.preventDefault();
  if (!field && !await tell('text', { text: $('text').value })) return;
  for (let i = 0; i < 40 && sending; i++) await nap(50);
  $('text').blur();
  if (field && !await tell('key', { key: 'enter' })) return;
  $('text').value = ''; writing(false);
};
// an iPhone lays its keyboard over the page: the page is what is left of the screen then
const room = window.visualViewport;
room?.addEventListener('resize', () => {
  document.documentElement.style.setProperty('--room', room.height + 'px');
  const typing = document.activeElement === $('text') && room.height < screen.height - 180;
  document.documentElement.toggleAttribute('data-typing', typing);
  if (typing || room.height > innerHeight - 50) window.scrollTo(0, 0);
});

/* ---------- icons and photos (an <img> cannot carry the token) ---------- */
const pictures = new Map();
function picture(path) {
  if (!pictures.has(path)) pictures.set(path, way.request(path, { headers: { Authorization: 'Bearer ' + token } })
    .then((r) => (r.ok ? r.blob() : null)).then((b) => b && URL.createObjectURL(b)).catch(() => { pictures.delete(path); return null; }));
  return pictures.get(path);
}
const icon = (pkg) => picture('icon?pkg=' + encodeURIComponent(pkg));
/** Fetched when it is about to be seen: some lists are long, and each picture is work for the box. */
const whenSeen = (node, f) => new IntersectionObserver((seen, watch) => { if (seen.some((s) => s.isIntersecting)) { watch.disconnect(); f(); } }).observe(node);

/* ---------- drawing ---------- */
let savingTheme = false, themeRevision = 0;
function drawTheme() {
  const available = Number.isInteger(state.theme) && state.theme >= 1 && state.theme <= THEMES.length;
  const theme = available ? state.theme : 9;
  $('themePicker').hidden = !state.owner || !available;
  const root = document.documentElement;
  if (root.dataset.theme !== String(theme)) {
    root.dataset.theme = theme;
    document.querySelector('meta[name="theme-color"]').content = getComputedStyle(root).getPropertyValue('--night').trim();
  }
  if ($('themePicker').hidden) return;
  if (!$('themes').childElementCount) {
    THEMES.forEach((name, i) => {
      const id = i + 1;
      const button = el('button', { textContent: digits(String(id)) + '٫ ' + name, onclick: () => chooseTheme(id) });
      button.dataset.theme = id;
      $('themes').append(button);
    });
  }
  $('themeName').textContent = THEMES[theme - 1];
  for (const b of $('themes').children) b.setAttribute('aria-pressed', String(+b.dataset.theme === theme));
}

async function chooseTheme(theme) {
  if (!state?.owner || savingTheme || state.theme === theme) return;
  savingTheme = true;
  $('themes').setAttribute('aria-busy', 'true');
  try {
    if (await tell('theme', { theme })) {
      // A poll already on its way may still have the previous theme.
      themeRevision++;
      state.theme = theme;
      drawTheme();
    }
  } finally {
    savingTheme = false;
    $('themes').removeAttribute('aria-busy');
  }
}

function symbol(t) {
  if (t.kind === 'photos') return 3;
  if (t.kind === 'link') return 5;
  if (/^yt$|youtube|smarttube/i.test(t.target)) return 0;
  if (/filimo/i.test(t.target)) return 1;
  if (/telewebion/i.test(t.target)) return 2;
  return 6;
}

let drawnTiles = '';
function drawTiles() {
  const now = JSON.stringify(state.tiles);
  if (now === drawnTiles) return;
  drawnTiles = now;
  $('tiles').replaceChildren(...state.tiles.map((t) => {
    const b = el('button', { className: 'tile', onclick: () => (t.kind === 'link' ? tell('link', { url: t.target }) : t.kind === 'photos' ? tell('photos/show', {}) : tell('open', { pkg: t.target })) }, el('span', { textContent: t.label }));
    b.dataset.color = t.color;
    const id = symbol(t);
    const img = el('img', { src: 'symbol-' + id + '.png', alt: '' });
    b.prepend(img);
    if (id === 6) icon(t.target).then((src) => {
      if (src) { img.className = 'installed'; img.src = src; }
    });
    return b;
  }));
}

/** Every app of the TV, for each phone: the same names, icons and order as on the TV itself. Read again when the box says they are others. */
let drawnApps = null;
async function loadApps() {
  const now = String(state.apps);                        // an older box does not say, and is asked once
  if (now === drawnApps) return;
  const before = drawnApps; drawnApps = now;
  try { apps = (await ask('apps')).apps; } catch { drawnApps = before; return; }
  if (before) for (const k of [...pictures.keys()]) if (k.startsWith('icon')) pictures.delete(k);
  $('all').hidden = !apps.length;
  $('allApps').replaceChildren(...apps.map((a) => {
    const img = el('img', { src: 'symbol-6.png', alt: '' }), b = el('button', { onclick: () => tell('open', { pkg: a.pkg }) }, img, el('span', { textContent: a.label }));
    whenSeen(b, () => icon(a.pkg).then((src) => { if (src) { img.className = 'installed'; img.src = src; } }));
    return b;
  }));
  if (tab === 'more') drawApps();
}

function trouble() {
  const v = state.vpn;
  if (!state.network) return 'تلویزیون به اینترنت وصل نیست';
  if (v.wanted && v.config && !v.allowed) return 'فیلترشکن روی تلویزیون یک اجازه می‌خواهد. در تنظیمات روشنش کن و روی تلویزیون تأیید کن.';
  if (v.wanted && v.state === 'connecting') return 'اینترنت آزاد دارد وصل می‌شود';
  if (v.wanted && v.state !== 'connected') return 'اینترنت آزاد وصل نیست، تلویزیون دوباره امتحان می‌کند';
  return '';
}

function need(text, button, what) {
  return el('div', { className: 'need' }, el('p', { textContent: text }), el('button', { className: 'small', textContent: button, onclick: () => tell('setup', { what }, 'روی تلویزیون باز شد') }));
}

let drawnSetup = '';
function drawMore() {
  const v = state.vpn;
  $('vpnText').textContent = !v.config ? 'هنوز کانفیگی ندارد' : v.state === 'connected' ? 'روشن است: ' + v.label : v.state === 'connecting' ? 'دارد وصل می‌شود' : v.state === 'error' && v.wanted ? 'وصل نشد: ' + v.error : 'خاموش است';
  $('vpnSwitch').setAttribute('aria-checked', String(v.wanted));
  $('installSaid').textContent = state.install; $('installSaid').hidden = !state.install;
  $('version').textContent = 'نسخه‌ی ' + state.version;
  $('autoRow').hidden = !('autoUpdate' in state); $('autoUpdate').setAttribute('aria-checked', String(!!state.autoUpdate));
  drawAway();
  const now = [state.home, state.keys, state.realKeys, state.screen, state.fast, state.volume.fixed].join();
  if (now === drawnSetup) return;
  drawnSetup = now;
  const needs = [];
  if (!state.home || !state.keys || !state.realKeys || state.screen === false || state.fast === false) needs.push(el('div', { className: 'need' },
    el('p', { textContent: 'راه سریع: در تنظیمات تلویزیون، بخش Developer options، «USB debugging» را روشن کن (اگر «Network debugging» هم بود، آن را هم). بعد این دکمه را بزن و روی تلویزیون «Allow» را با تیک Always بزن. تصویر تلویزیون هم روی گوشی روان می‌شود. همه‌ی اجازه‌ها با همین یکی داده می‌شود و تصویر تلویزیون هم روی گوشی می‌آید.' }),
    el('button', { className: 'small', textContent: 'تنظیم خودکار', onclick: async () => { toast('روی تلویزیون را نگاه کن'); if (await tell('setup', { what: 'auto' }, 'همه‌ی اجازه‌ها داده شد', 65)) refresh(); } })));
  if (!state.home) needs.push(need('تا بعد از هر روشن شدن همین صفحه بیاید، «کاشی» را به‌عنوان صفحه‌ی اصلی انتخاب کن.', 'انتخاب صفحه‌ی اصلی روی تلویزیون', 'home'));
  if (!state.keys) needs.push(need('برای کار کردن دکمه‌ها داخل یوتیوب و بقیه‌ی برنامه‌ها، یک بار «دکمه‌های کاشی» را روی تلویزیون روشن کن.', 'باز کردن تنظیمات روی تلویزیون', 'keys'));
  if (!state.realKeys) needs.push(el('div', { className: 'need' }, el('p', { textContent: 'اندروید این باکس ' + state.android + ' است. تا «تنظیم خودکار» انجام نشود، جهت‌نما در بعضی برنامه‌ها، مثل یوتیوب تلویزیون، کار نمی‌کند.' })));
  if (state.volume.fixed) needs.push(el('div', { className: 'need' }, el('p', { textContent: 'صدای این باکس ثابت است. صدا با کنترل خود تلویزیون کم و زیاد می‌شود.' })));
  $('setup').replaceChildren(...needs);
}

const toggle = (label, on, onclick) => { const b = el('button', { className: 'small', textContent: label, onclick }); b.setAttribute('aria-pressed', String(on)); return b; };

async function loadMore() {
  try {
    const [a, d, r, p, l] = await Promise.all(['apps', 'devices', 'reminders', 'photos', 'links'].map((x) => ask(x)));
    apps = a.apps; reminders = r.reminders; photos = p.photos;
    drawApps(); drawReminders(); drawPhotos(); drawLinks(l.links);
    $('devices').replaceChildren(...d.devices.map((p) => el('li', {}, el('span', { textContent: p.name + (p.me ? ' (همین گوشی)' : p.owner ? ' (مدیر)' : '') }),
      ...(p.me ? [] : [el('button', { className: 'small', textContent: 'قطع کن', onclick: async () => { if (await tell('devices/remove', { id: p.id })) loadMore(); } })]))));
  } catch (e) { toast(e instanceof Refused ? e.message : 'تلویزیون جواب نمی‌دهد'); }
}

function drawApps() {
  $('apps').replaceChildren(...apps.map((a) => {
    const onHome = state.tiles.some((t) => t.target === a.pkg);
    return el('li', {}, el('span', { textContent: a.label }),
      el('button', { className: 'small', textContent: 'باز کن', onclick: () => tell('open', { pkg: a.pkg }) }),
      toggle('روی صفحه', onHome, () => putOnHome(a, !onHome)),
      toggle('بدون فیلترشکن', a.bypass, async () => { if (await tell('vpn/bypass', { pkg: a.pkg, bypass: !a.bypass })) { a.bypass = !a.bypass; drawApps(); } }));
  }));
}

async function putOnHome(a, on, kind = 'app') {
  const rest = state.tiles.filter((t) => t.target !== a.pkg);
  if (on && rest.length >= MAX_TILES) return toast('صفحه پر است. اول یکی را بردار.');
  const used = new Set(rest.map((t) => t.color));
  const color = Math.max(0, GLAZE.findIndex((_, i) => !used.has(i)));
  const tiles = on ? [...rest, { kind, label: a.label, target: a.pkg, color }] : rest;
  if (await tell('tiles', { tiles })) { state.tiles = tiles; drawTiles(); drawApps(); drawPhotos(); }
}

/* ---------- installing ---------- */
form('installForm', 'apkUrl', (v) => tell('install', { url: v }, 'باکس دارد دانلودش می‌کند'));
$('update').onclick = () => tell('update', {}, 'نسخه‌ی تازه دارد دانلود می‌شود', 30);
$('autoUpdate').onclick = async () => { await tell('update/auto', { on: !state.autoUpdate }); refresh(); };
$('apk').onchange = async () => {
  const file = $('apk').files[0]; if (!file) return;
  if (APP) {
    toast('فایل دارد می‌رود. این صفحه را نبند.');
    try { const r = await way.request('install/file', { method: 'POST', headers: { Authorization: 'Bearer ' + token }, body: file }); toast(r.ok ? 'فایل رسید. اگر تلویزیون پرسید، «نصب» را بزن' : (await r.json()).error); }
    catch { toast('فایل نرسید'); }
    $('apk').value = ''; return refresh();
  }
  const x = new XMLHttpRequest();
  x.open('POST', 'api/install/file'); x.setRequestHeader('Authorization', 'Bearer ' + token);
  x.onloadend = () => {
    let out = {}; try { out = JSON.parse(x.responseText); } catch { /* the line was cut */ }
    toast(x.status === 200 ? 'فایل رسید. اگر تلویزیون پرسید، «نصب» را بزن' : out.error || 'فایل نرسید'); $('apk').value = ''; refresh();
  };
  toast('فایل دارد می‌رود. این صفحه را نبند.'); x.send(file);
};

/* ---------- reminders ---------- */
let reminders = [];
const hour = (ms) => new Date(ms).toLocaleTimeString('fa-IR', { hour: '2-digit', minute: '2-digit' });
const digits = (s) => s.replace(/\d/g, (d) => '۰۱۲۳۴۵۶۷۸۹'[d]);
function drawReminders() {
  $('reminders').replaceChildren(...reminders.map((r) => el('li', {}, el('span', { textContent: digits(r.time) + '  ' + r.text }),
    el('span', { className: 'hint', textContent: r.seen ? 'امروز ساعت ' + hour(r.seen) + ' «دیدم» را زد' : r.shown ? 'امروز هنوز «دیدم» زده نشده' : '' }),
    el('button', { className: 'small', textContent: 'بردار', onclick: () => saveReminders(reminders.filter((x) => x !== r)) }))));
}
async function saveReminders(list) {
  if (!await tell('reminders', { reminders: list })) return false;
  reminders = (await ask('reminders')).reminders; drawReminders(); return true;
}
$('remindForm').onsubmit = async (e) => {
  e.preventDefault();
  if (await saveReminders([...reminders, { text: $('remindText').value, time: $('remindTime').value }])) $('remindForm').reset();
};

/* ---------- photos ---------- */
let photos = [];
const PHOTOS = { pkg: 'photos', label: 'عکس‌ها' };
const photosOnHome = () => state.tiles.some((t) => t.kind === 'photos');
function drawPhotos() {
  $('photosTile').setAttribute('aria-pressed', String(photosOnHome()));
  $('photos').replaceChildren(...photos.map((name) => {
    const b = el('button', { onclick: async () => { if (confirm('این عکس از تلویزیون پاک شود؟') && await tell('photos/remove', { name })) { photos = photos.filter((n) => n !== name); b.remove(); } } });
    b.setAttribute('aria-label', 'پاک کردن این عکس');
    whenSeen(b, () => picture('photo?small=1&name=' + name).then((src) => src && b.append(el('img', { src, alt: '' }))));
    return b;
  }));
}
$('photosTile').onclick = () => putOnHome(PHOTOS, !photosOnHome(), 'photos');
$('photosShow').onclick = () => tell('photos/show', {}, 'روی تلویزیون است');
/** At most a TV's size, so it is quick to send and light on the box. */
async function smaller(file) {
  const img = el('img', { src: URL.createObjectURL(file) });
  try {
    await img.decode();
    const k = Math.min(1, 1920 / Math.max(img.naturalWidth, img.naturalHeight));
    const c = el('canvas', { width: Math.round(img.naturalWidth * k), height: Math.round(img.naturalHeight * k) });
    c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
    return await new Promise((r) => c.toBlob(r, 'image/jpeg', 0.85));
  } finally { URL.revokeObjectURL(img.src); }
}
$('photoFiles').onchange = async () => {
  const files = [...$('photoFiles').files]; let sent = 0, wrong = '';
  for (const f of files) {
    toast('عکس ' + digits(String(sent + 1)) + ' از ' + digits(String(files.length)));
    try {
      const r = await way.request('photo', { method: 'POST', headers: { Authorization: 'Bearer ' + token, 'Content-Type': 'image/jpeg' }, body: await smaller(f) });
      if (r.ok) sent++; else { wrong = (await r.json()).error; break; }
    } catch { wrong = 'یکی از عکس‌ها نرفت'; }
  }
  $('photoFiles').value = '';
  toast(wrong || 'همه فرستاده شد');
  photos = (await ask('photos')).photos; drawPhotos();
};

/* ---------- another city ---------- */
function drawAway() {
  const w = state.away;
  $('awayText').textContent = !w.url ? 'با یک رله روی سرور خودت، این صفحه از هر جایی کار می‌کند. راهنما در README است.' : w.up ? 'رله وصل است.' : 'رله جواب نمی‌دهد، باکس دوباره امتحان می‌کند.';
  $('awayForm').hidden = !!w.url; $('awayOff').hidden = !w.url || way.away; $('linkMaker').hidden = !w.url;
  $('fromPhone').hidden = way.away;                      // too large for the relay
  const a = state.app || {};
  // the app opens on any network and goes by the relay itself; the relay's own page is for where the app cannot be opened
  $('appOffer').hidden = APP || !a.url || !a.here; $('appLink').href = a.url + '#k=' + token + '-' + a.here;
  $('anywhere').hidden = APP || !w.url || way.away || !$('appOffer').hidden;
  $('anywhereLink').href = w.url + '#k=' + token;
}
$('awayForm').onsubmit = async (e) => { e.preventDefault(); if (await tell('away', { url: $('awayUrl').value.trim(), key: $('awayKey').value.trim() }, 'رله وصل شد', 25)) refresh(); };
$('awayOff').onclick = async () => { if (confirm('رله قطع شود؟ لینک‌ها و نشانی بیرون از خانه از کار می‌افتند.') && await tell('away', { url: '' })) refresh(); };

const HINTS = { link: 'https://…', message: 'متن پیام' };
$('makeKind').onchange = () => {
  const k = $('makeKind').value;
  $('makeValue').hidden = !HINTS[k]; $('makeValue').placeholder = HINTS[k] || ''; $('makeApp').hidden = k !== 'app'; $('makeVpnRow').hidden = !['link', 'app'].includes(k);
  $('makeApp').replaceChildren(...apps.map((a) => el('option', { value: a.pkg, textContent: a.label })));
};
$('makeForm').onsubmit = async (e) => {
  e.preventDefault();
  const kind = $('makeKind').value, [days, once] = $('makeFor').value.split(',');
  const steps = [{ kind, value: kind === 'app' ? $('makeApp').value : HINTS[kind] ? $('makeValue').value : '' }];
  if (!$('makeVpnRow').hidden && $('makeVpn').checked) steps.unshift({ kind: 'vpn' });
  try {
    const { code } = await ask('links', { label: $('makeLabel').value, steps, days: Number(days), once: !!once });
    $('makeLabel').value = ''; $('makeValue').value = '';
    drawLinks((await ask('links')).links); share(code);
  } catch (err) { toast(err instanceof Refused ? err.message : 'تلویزیون جواب نمی‌دهد'); }
};
function drawLinks(links) {
  $('links').replaceChildren(...links.map((l) => el('li', {}, el('span', { textContent: l.label }),
    el('span', { className: 'hint', textContent: (l.once ? 'یک بار، ' : '') + 'تا ' + new Date(l.until).toLocaleDateString('fa-IR', { day: 'numeric', month: 'long' }) }),
    el('button', { className: 'small', textContent: 'بفرست', onclick: () => share(l.code, l.label) }),
    el('button', { className: 'small', textContent: 'بردار', onclick: async () => { if (await tell('links/remove', { code: l.code })) drawLinks((await ask('links')).links); } }))));
}
async function share(code) {
  const url = state.away.url + 'l#' + code;
  if (navigator.share) { try { return await navigator.share({ url }); } catch (e) { if (e.name === 'AbortError') return; } }
  // the page of the home network is plain http, where the clipboard is not given
  const box = el('textarea', { value: url }); document.body.append(box); box.select();
  const done = document.execCommand('copy'); box.remove();
  toast(done ? 'لینک کپی شد. برایش بفرست.' : url);
}

$('vpnScreen').onclick = () => tell('setup', { what: 'vpn' }, 'روی تلویزیون باز شد');
$('leave').onclick = () => tell('setup', { what: 'leave' }, 'صفحه‌ی خود باکس آمد');
$('tvSettings').onclick = () => tell('setup', { what: 'settings' }, 'روی تلویزیون باز شد');
$('remove').onclick = () => { if (confirm('کاشی از باکس حذف شود؟ کانفیگ فیلترشکن، کاشی‌ها، عکس‌ها و گوشی‌های وصل‌شده هم پاک می‌شوند.')) tell('setup', { what: 'remove' }, 'روی تلویزیون تأیید کن'); };
$('vpnSwitch').onclick = async () => { await tell('vpn', { on: !state.vpn.wanted }); refresh(); };

/* ---------- screens ---------- */
let tab = 'home';
function go(name) {
  if (name === 'more' && !state?.owner) return;
  if (name !== 'keys') { writing(false); grow(false); }
  tab = name;
  $('masthead').hidden = !state || tab === 'more' || misses >= 2;
  for (const t of ['home', 'keys', 'more']) $(t).hidden = t !== name;
  for (const b of document.querySelectorAll('nav button')) b.toggleAttribute('aria-current', b.dataset.tab === name);
  if (name === 'more') loadMore();
  showLive();
  if (name === 'keys') look();
}
document.querySelector('nav').onclick = (e) => { const b = e.target.closest('[data-tab]'); if (b) go(b.dataset.tab); };

let misses = 0;
/** The app goes over to another box: nothing of the one before stays on the page. [seen]: what this one said last, or null. */
function another(seen) {
  grow(false); writing(false);
  for (const p of pictures.values()) p.then((src) => src && URL.revokeObjectURL(src));
  pictures.clear();
  token = way.token; state = seen; apps = []; reminders = []; photos = [];
  drawnTiles = drawnSetup = ''; drawnApps = null; shot = fieldId = misses = 0; field = null; black = false; showLive(false);
  $('tiles').replaceChildren(); $('all').hidden = true; $('allApps').replaceChildren(); $('status').hidden = true;
  if (state) { drawTheme(); drawTiles(); }
}
async function refresh() {
  if (!token || document.hidden) return;
  const revision = themeRevision, asked = token;
  try {
    const next = await ask('state');
    if (asked !== token) return;                         // the answer of the box before this one
    if (revision !== themeRevision) next.theme = state.theme;
    // the box has a newer page than this one
    if (!APP && state && state.version !== next.version) return location.reload();
    state = next;
    misses = 0;
    if (APP) { way.saw(state); way.lost(false); }
    drawTheme(); drawTiles(); drawMore(); loadApps();
    $('moreTab').hidden = !state.owner;
    if (!state.owner && tab === 'more') go('home');
    $('status').textContent = trouble();
    look();
  } catch (e) {
    if (e instanceof Refused || asked !== token || Date.now() - way.woke < 1000) return;
    if (++misses >= 2) grow(false);
    if (APP) return way.lost(true);
    if (misses < 2) return;
    $('status').textContent = way.away ? 'به تلویزیون نمی‌رسم. شاید باکس خاموش است یا اینترنت ندارد.' : 'به تلویزیون وصل نیستم. گوشی باید به وای‌فای خانه وصل باشد. اگر وصل است، دوباره QR تلویزیون را اسکن کن.';
  }
  $('status').hidden = !$('status').textContent;
  $('masthead').hidden = tab === 'more' || misses >= 2;
}

function show() {
  if (navigator.standalone === false) history.replaceState(null, '', location.pathname + (APP ? way.address(token) : token ? '#k=' + token : ''));
  // without a code of the TV's there is nothing to pair with: it is looked for again
  if (APP && !token && !(way.box && $('code').value)) return way.find();
  $('pair').hidden = !!token;
  $('app').hidden = !token;
  if (token) { go('home'); refresh(); }
}

// An iPhone gives a page on the home screen its own empty storage: without the key in the address
// it saves, the phone would have to pair again there, and no longer as the owner's.
const saved = /^#k=([0-9a-f]{64})$/.exec(location.hash);
if (saved && !token) keepToken(saved[1]);
const scanned = saved || APP ? '' : latin(location.hash);
if (scanned.length === 6) {
  $('code').value = scanned;
  history.replaceState(null, '', location.pathname);
  // the QR of a box this phone is already paired with just opens it
}
if (!APP) show();                                        // the app begins in shell.js
if (!token && scanned) $('phoneName').focus();
setInterval(refresh, 2500);
document.addEventListener('visibilitychange', refresh);
