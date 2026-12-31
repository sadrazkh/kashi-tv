'use strict';
const $ = (id) => document.getElementById(id);
const THEMES = [tr`لعاب`, tr`غروب`, tr`صبح`, tr`مهتاب`, tr`کویر`, tr`ایوان`, tr`سفر`, tr`کلبه`, tr`شب‌نشینی`];
const MAX_TILES = 5;
/** The way to the box. The phones' app brings its own (web/app/way.js); else this page came from the box itself, or from the relay. */
const way = window.way || { request: (path, opts) => fetch('api/' + path, opts), away: location.pathname.startsWith('/b/') };
/** The box answers in the language it is asked in. */
const request = (path, opts) => way.request(ENGLISH ? path + (path.includes('?') ? '&' : '?') + 'lang=en' : path, opts);
const APP = !!window.way, MINE = document.querySelector('meta[name=version]')?.content || '';
/** This phone's key to the box. The app may know several boxes, and keeps the key of each (web/app/way.js). */
let token = APP ? way.token : localStorage.getItem('token');
let state = null;
inEnglish();
let apps = [];

/* ---------- the box ---------- */
class Refused extends Error {}

async function ask(path, body, seconds = way.away ? 20 : 6, read = (r) => r.json()) {
  const ctl = new AbortController(), asked = token;
  const timer = setTimeout(() => ctl.abort(), seconds * 1000);
  let res;
  try {
    res = await request(path, {
      method: body ? 'POST' : 'GET', signal: ctl.signal,
      headers: Object.assign({ Authorization: 'Bearer ' + (token || '') }, body && { 'Content-Type': 'application/json' }),
      body: body && JSON.stringify(body)
    });
  } finally { clearTimeout(timer); }
  if (res.status === 401) { if (asked === token) forget(); throw new Refused(tr`این گوشی باید دوباره وصل شود`); }
  if (!res.ok) { const o = await res.json(); throw Object.assign(new Refused(o.error), { tv: !!o.tv, gone: !!o.gone, status: res.status }); }      // [tv]: the TV itself can still do it (youtube.js); [gone]: the file sent before is no longer there (backup.js)
  return read(res);
}

const why = (e) => (e instanceof Refused ? e.message : tr`تلویزیون جواب نمی‌دهد`);
/** Ask, and say what went wrong. True when it was done. */
async function tell(path, body, done, seconds) {
  try { await ask(path, body, seconds); if (done) toast(done); return true; }
  catch (e) { toast(why(e)); return false; }
}
/** A box of 0.4 or newer: its clock and its Wi-Fi can be set, and what came along with these. */
const newer = () => !!state && 'clock' in state;

let toastTimer;
function toast(text, seconds = 3.5) {
  $('toast').textContent = text; $('toast').hidden = false;
  clearTimeout(toastTimer); toastTimer = setTimeout(() => { $('toast').hidden = true; }, seconds * 1000);
}

function el(tag, props, ...children) {
  const n = Object.assign(document.createElement(tag), props);
  n.append(...children);
  return n;
}

/* ---------- pairing ---------- */
const latin = (s) => s.replace(/[۰-۹٠-٩]/g, (d) => d.charCodeAt(0) & 15).replace(/\D/g, '');

function keepToken(t) { token = t; if (APP) way.keepToken(t); else if (t) localStorage.setItem('token', t); else localStorage.removeItem('token'); }
function forget() { grow(false); dropTape(); dropMail(token); keepToken(null); show(); }

$('pairForm').onsubmit = async (e) => {
  e.preventDefault();
  try {
    keepToken((await ask('pair', { code: latin($('code').value), name: $('phoneName').value })).token);
    $('code').value = '';
    show();
  } catch (err) { toast(why(err)); }
};

/* ---------- keys ---------- */
let busy = 0;
async function press(key) {
  if (busy > 1) return;                 // a slow line must not go on moving after the finger is gone
  // in a place to write in, OK opens the TV's own keyboard and Back wipes the words: neither is for who writes here
  const writes = field && tab === 'keys';
  if (writes && key === 'ok') { if ($('text').value) written(); else { writing(true); $('text').focus(); } return; }
  if (writes && key === 'back' && $('text').value && !$('textForm').hidden) { $('text').blur(); writing(false); return; }
  busy++;
  try { await sent(); await tell('key', { key }); } finally { busy--; }
}
// the arrows beside the words leave the phone's keyboard where it is
document.addEventListener('mousedown', (e) => { if (document.activeElement === $('text') && e.target.closest('#pad')) e.preventDefault(); });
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
form('ytForm', 'yt', (v) => seek(v));
form('linkForm', 'link', (v) => tell('link', { url: v }, tr`روی تلویزیون باز شد`));
form('importForm', 'config', (v) => (hasServers() ? addServers(v) : tell('vpn/import', { text: v }, tr`روی تلویزیون تأییدش کن`)));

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
      if (r.fieldId !== fieldId) { drawQr(r.qr); drawField(r.field); }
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
  full = on; lay('full', on);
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
  $('textForm').hidden = !open; $('app').classList.toggle('writes', open);
  $('write').setAttribute('aria-expanded', String(open));
  arrange();
  if (open && !field) $('textSaid').textContent = tr`اول روی تلویزیون برو روی جای نوشتن، بعد اینجا بنویس`;
}
$('write').onclick = () => { writing($('textForm').hidden); if (!$('textForm').hidden) $('text').focus(); };

/* ---------- a QR code on the TV: what it leads to is opened by the phone in the hand, and nobody has to scan it ---------- */
/** Whose sign-in page an address is. The button names them, so it goes by their own host. */
const SERVICES = [
  [tr`یوتیوب`, /^(yt\.be|(m\.|tv\.)?youtube\.com)\/(activate|tv|start|pair|link|device|signin|qr\/(activate|sign|log|link|pair))\b/],
  [tr`گوگل`, /^(google\.com\/device|accounts\.google\.com\/)/],
  [tr`نتفلیکس`, /^netflix\.com\/(\w\w(-\w\w)?\/)?(tv\d*|activate)\b/],
  [tr`اسپاتیفای`, /^(spotify\.com\/(\w\w(-\w\w)?\/)?pair\b|accounts\.spotify\.com\/)/],
  [tr`توییچ`, /^twitch\.tv\/activate\b/],
  [tr`دیزنی پلاس`, /^disneyplus\.com\/(\w\w(-\w\w)?\/)?(begin|activate)\b/],
  [tr`پرایم ویدیو`, /^(amazon|primevideo)\.com\/([\w-]+\/)?mytv\b/],
  [tr`پلکس`, /^(plex\.tv\/link|app\.plex\.tv\/auth)\b/]
];
let qr = null, qrAway = false;
/** [url]: where the code on the TV leads to, as the box read it; null: there is none. Any other than a sign-in page is only offered, and a stranger's not to who has no use for more. */
function drawQr(url) {
  let to = null;
  try { const u = new URL(url), at = u.hostname.replace(/^www\./, '') + u.pathname; if (u.protocol === 'https:') to = { url: u.href, host: u.hostname, who: SERVICES.find(([, is]) => is.test(at))?.[0] }; } catch { /* none */ }
  if (to && !to.who && !settings() && !/(^|\.)(youtube\.com|yt\.be|google\.com)$/.test(to.host)) to = null;
  if (to?.url === qr?.url) return;
  qr = to; qrAway = false;
  if (to) {
    $('qr').classList.toggle('known', !!to.who);
    $('qrOpen').href = to.url;
    $('qrOpen').textContent = to.who ? tr`ورود به ${to.who} با این گوشی` : tr`باز کردن \u2068${to.host}\u2069 روی این گوشی`;
    $('qrText').textContent = to.who ? tr`فقط وقتی بزن که خودت روی تلویزیون ورود را زده‌ای. اگر کد خواست، کد روی تلویزیون را بنویس.`
      + (navigator.standalone ? ' ' + tr`اگر حسابت آنجا باز نبود، نشانی را کپی کن و در Safari باز کن.` : '') : tr`روی تلویزیون یک QR هست.`;
    $('qrAway').textContent = to.who ? tr`نشان دادن دکمه‌ها` : tr`نمی‌خواهم`;
    if (to.who) grow(false);
  }
  arrange();
}
/** What stands under the picture: writing, with the arrows in one line, before signing in, and that before the arrows. */
function arrange() {
  const write = !$('textForm').hidden, sign = !write && !!qr && !qrAway;
  $('qr').hidden = !sign; $('pad').hidden = sign && !!qr.who;
}
$('qrAway').onclick = () => { qrAway = true; arrange(); };
$('qrCopy').onclick = async () => toast(await copy(qr.url) ? tr`نشانی کپی شد` : qr.url);

/** [now]: the place on the TV one can write in, as the box tells it; null: there is none. */
function drawField(now) {
  const was = field; field = now;
  if (!now) { if (was) { $('text').value = ''; writing(false); } return; }
  $('textSaid').textContent = tr`همان لحظه روی تلویزیون می‌آید`;
  $('text').type = now.password ? 'password' : 'text';
  $('text').placeholder = now.hint || tr`اینجا بنویس`;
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
/** The last letters are there, or are not coming. */
async function sent() { for (let i = 0; i < 40 && sending; i++) await nap(50); }
$('text').oninput = () => { if (field) sendText(); };
/** All is written: it is looked for, and the arrows have their place again. */
async function written() {
  if (!field && !await tell('text', { text: $('text').value })) return;
  await sent();
  $('text').blur();
  if (field && !await tell('key', { key: 'enter' })) return;
  if (!field) $('text').value = '';
  writing(false);
}
$('textForm').onsubmit = (e) => { e.preventDefault(); written(); };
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
  if (!pictures.has(path)) pictures.set(path, request(path, { headers: { Authorization: 'Bearer ' + token } })
    .then((r) => (r.ok ? r.blob() : null)).then((b) => b && URL.createObjectURL(b)).catch(() => { pictures.delete(path); return null; }));
  return pictures.get(path);
}
const icon = (pkg) => picture('icon?pkg=' + encodeURIComponent(pkg));
/** Fetched when it is about to be seen: some lists are long, and each picture is work for the box. */
const whenSeen = (node, f) => { const w = new IntersectionObserver((seen, watch) => { if (seen.some((s) => s.isIntersecting)) { watch.disconnect(); eyes.delete(node); f(); } }); eyes.set(node, w); w.observe(node); };
/** Held as long as what they look at: Safari may drop one that nothing else holds (WebKit bug 190235), and then it never tells. */
const eyes = new WeakMap();

/* ---------- drawing ---------- */
/** This phone's language, and the TV's: a box from before 0.13 has Persian only. */
function drawTongue() {
  $('tvTongue').hidden = !state.lang; $('tongueNow').textContent = ENGLISH ? 'English' : 'فارسی';       // fa
  for (const b of document.querySelectorAll('[data-speak]')) b.setAttribute('aria-pressed', String(b.dataset.speak === (ENGLISH ? 'en' : 'fa')));
  for (const b of document.querySelectorAll('[data-tv-speaks]')) b.setAttribute('aria-pressed', String(b.dataset.tvSpeaks === state.lang));
}
for (const b of document.querySelectorAll('[data-speak]')) b.onclick = () => { if (b.dataset.speak !== (ENGLISH ? 'en' : 'fa') && (!unsaved() || confirm(tr`زبان که عوض شود، این صفحه از نو باز می‌شود و چیزی که هنوز نرفته یا ذخیره نشده از دست می‌رود. عوض شود؟`))) speak(b.dataset.speak); };
for (const b of document.querySelectorAll('[data-tv-speaks]')) b.onclick = async () => {
  const lang = b.dataset.tvSpeaks;
  if (lang !== state.lang && await tell('language', { lang }, tr`زبان تلویزیون عوض شد`)) { state.lang = lang; drawTongue(); }
};

let savingTheme = false, themeRevision = 0;
function drawTheme() {
  const available = Number.isInteger(state.theme) && state.theme >= 1 && state.theme <= THEMES.length;
  const theme = available ? state.theme : 9;
  rowOf('themePage').hidden = !state.owner || !available;
  const root = document.documentElement;
  if (root.dataset.theme !== String(theme)) {
    root.dataset.theme = theme;
    document.querySelector('meta[name="theme-color"]').content = getComputedStyle(root).getPropertyValue('--night').trim();
  }
  if (rowOf('themePage').hidden) return;
  if (!$('themes').childElementCount) {
    THEMES.forEach((name, i) => {
      const id = i + 1;
      const button = el('button', { textContent: tr`${digits(id)}٫ ${name}`, onclick: () => chooseTheme(id) });
      button.dataset.theme = id;
      $('themes').append(button);
    });
  }
  $('themeName').textContent = THEMES[theme - 1];
  // a box from before v0.20 writes in one size
  $('lettersPart').hidden = !Number.isInteger(state.letters); if (!sizing) for (const b of document.querySelectorAll('[data-letters]')) b.setAttribute('aria-pressed', String(+b.dataset.letters === state.letters));
  for (const b of $('themes').children) b.setAttribute('aria-pressed', String(+b.dataset.theme === theme));
}

let sizing = 0;
for (const b of document.querySelectorAll('[data-letters]')) b.onclick = async () => {
  if (b.getAttribute('aria-pressed') === 'true') return;
  for (const o of document.querySelectorAll('[data-letters]')) o.setAttribute('aria-pressed', String(o === b)); sizing++;
  await tell('letters', { size: +b.dataset.letters }, tr`نوشته‌های تلویزیون: ${b.textContent}`); sizing--; refresh();
};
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
  if (t.kind === 'films') return 7;
  if (t.kind === 'call') return 9;
  if (/^yt$|youtube|smarttube|teamsmart/i.test(t.target)) return 0;
  if (/filimo/i.test(t.target)) return 1;
  if (/telewebion/i.test(t.target)) return 2;
  if (t.target === 'ir.kashi.live') return 8;
  return 6;
}

/** The live TV and YouTube have a page of their own here (live.js, youtube.js), where the box knows of it. */
const openApp = (pkg) => (pkg === LIVE && hasLive() ? openLive() : isTube(pkg) && hasYoutube() ? go('youtube') : tell('open', { pkg }));

let drawnTiles = '';
function drawTiles() {
  const now = JSON.stringify(state.tiles);
  if (now === drawnTiles) return;
  drawnTiles = now;
  // «به من زنگ بزن» is for who stands before the TV, and nothing to press here
  $('tiles').replaceChildren(...state.tiles.filter((t) => t.kind !== 'call').map((t) => {
    const b = el('button', { className: 'tile', onclick: () => (t.kind === 'link' ? tell('link', { url: t.target }) : t.kind === 'photos' ? tell('photos/show', {}) : t.kind === 'films' ? go(t.target === 'archive' && mayArchive() ? 'archive' : 'films') : openApp(t.target)) }, el('span', { textContent: t.label }));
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

/** What has a page here and no tile on the TV has a way of its own. */
function drawWays() {
  const live = !hasLive() || state.tiles.some((t) => t.target === LIVE), films = !hasFilms() || (filmsOnHome() && !onItsWay());
  const tube = !hasYoutube() || state.tiles.some((t) => isTube(t.target));
  $('liveWay').hidden = live; $('filmsWay').hidden = films; $('tubeWay').hidden = tube; $('vpnWay').hidden = !settings() || !hasServers(); $('ways').hidden = live && films && tube && $('vpnWay').hidden;
}
$('tubeWay').onclick = () => go('youtube');
$('vpnWay').onclick = () => go('vpnPage');
$('liveWay').onclick = () => go('channels');
$('filmsWay').onclick = () => go('films');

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
    const img = el('img', { src: 'symbol-6.png', alt: '' }), b = el('button', { onclick: () => openApp(a.pkg) }, img, el('span', { textContent: a.label }));
    whenSeen(b, () => icon(a.pkg).then((src) => { if (src) { img.className = 'installed'; img.src = src; } }));
    return b;
  }));
  if (tab === 'appsPage') drawApps();
}

function trouble() {
  const v = state.vpn;
  if (!state.network) return tr`تلویزیون به اینترنت وصل نیست`;
  if (v.wanted && v.config && !v.allowed) return tr`فیلترشکن روی تلویزیون یک اجازه می‌خواهد. در «بیشتر»، «فیلترشکن» روشنش کن و روی تلویزیون تأیید کن.`;
  if (v.wanted && v.state === 'connecting') return tr`اینترنت آزاد دارد وصل می‌شود`;
  if (v.wanted && v.state !== 'connected') return tr`اینترنت آزاد وصل نیست، تلویزیون دوباره امتحان می‌کند`;
  return '';
}

function need(text, button, what) {
  return el('div', { className: 'need' }, el('p', { textContent: text }), el('button', { className: 'small', textContent: button, onclick: () => tell('setup', { what }, tr`روی تلویزیون باز شد`) }));
}

const autoUndone = () => !state.home || !state.keys || !state.realKeys || state.screen === false || state.fast === false;
let drawnSetup = '';
function drawMore() {
  const v = state.vpn;
  $('vpnNow').textContent = !v.config ? tr`هنوز کانفیگی ندارد` : v.state === 'connected' ? tr`روشن است: ${v.label}` : v.state === 'connecting' ? tr`دارد وصل می‌شود` : v.state === 'error' && v.wanted ? tr`وصل نشد: ${v.error}` : tr`خاموش است`;
  sawVpn();
  rowOf('filesPage').hidden = !hasFiles();
  $('installSaid').textContent = state.install; $('installSaid').hidden = !state.install;
  $('autoRow').hidden = !('autoUpdate' in state); $('autoUpdate').setAttribute('aria-checked', String(!!state.autoUpdate));
  drawAway(); drawClock(); drawWifiState(); drawNews();
  const now = [state.home, state.start, state.keys, state.realKeys, state.screen, state.fast, state.volume.fixed, knowsAccess()].join();
  if (now === drawnSetup) return;
  drawnSetup = now;
  const needs = [], fixed = state.volume.fixed ? [el('div', { className: 'need' }, el('p', { textContent: tr`صدای این باکس ثابت است. صدا با کنترل خود تلویزیون کم و زیاد می‌شود.` }))] : [];
  // a newer box has a page for what it is not allowed yet (access.js)
  if (knowsAccess()) { $('accessPage').append($('setup')); return $('setup').replaceChildren(...fixed); }
  $('more').prepend($('setup'));
  if (autoUndone()) needs.push(el('div', { className: 'need' },
    el('p', { textContent: tr`راه سریع: در تنظیمات تلویزیون، بخش «گزینه‌های برنامه‌نویسان» (\u2068Developer options\u2069)، «اشکال‌زدایی \u2068USB\u2069» (\u2068USB debugging\u2069) را روشن کن (اگر «\u2068Network debugging\u2069» هم بود، آن را هم). بعد این دکمه را بزن و روی تلویزیون «Allow» را با تیک Always بزن. همه‌ی اجازه‌ها با همین یکی داده می‌شود و تصویر تلویزیون روان روی گوشی می‌آید.` }),
    el('button', { className: 'small', textContent: tr`تنظیم خودکار`, onclick: async () => { toast(tr`روی تلویزیون را نگاه کن`); if (await tell('setup', { what: 'auto' }, tr`همه‌ی اجازه‌ها داده شد`, 65)) refresh(); } })));
  const start = state.start || (state.home ? '' : 'home');                    // an older box does not say what is missing
  if (start === 'home') needs.push(need(tr`هنوز وقتی باکس روشن می‌شود، صفحه‌ی خودش می‌آید. دکمه را بزن و روی تلویزیون «کاشی» را به‌عنوان صفحه‌ی اصلی انتخاب کن.`, tr`انتخاب صفحه‌ی اصلی روی تلویزیون`, 'home'));
  if (start === 'over') needs.push(need(tr`هنوز وقتی باکس روشن می‌شود، صفحه‌ی خودش می‌آید و کاشی اجازه ندارد روی آن بیاید. دکمه را بزن و روی تلویزیون «کاشی» را روشن کن.`, tr`دادن اجازه روی تلویزیون`, 'over'));
  if (!state.keys) needs.push(need(tr`برای کار کردن دکمه‌ها داخل یوتیوب و بقیه‌ی برنامه‌ها، یک بار «دکمه‌های کاشی» را روی تلویزیون روشن کن.`, tr`باز کردن تنظیمات روی تلویزیون`, 'keys'));
  if (!state.realKeys) needs.push(el('div', { className: 'need' }, el('p', { textContent: tr`اندروید این باکس ${state.android} است. تا «تنظیم خودکار» انجام نشود، جهت‌نما در بعضی برنامه‌ها، مثل یوتیوب تلویزیون، کار نمی‌کند.` })));
  $('setup').replaceChildren(...needs, ...fixed);
}

const toggle = (label, on, onclick) => { const b = el('button', { className: 'small', textContent: label, onclick }); b.setAttribute('aria-pressed', String(on)); return b; };

/** What a page shows is asked for each time it is opened. */
async function fetchFor(what, draw) {
  const asked = token;
  try { const r = await ask(what); if (asked === token) draw(r); } catch (e) { toast(why(e)); }
}
const loadPhones = () => fetchFor('devices', (d) => $('devices').replaceChildren(...d.devices.map((p) => el('li', {}, el('span', { textContent: p.me ? tr`${p.name} (همین گوشی)` : p.owner && !newer() ? tr`${p.name} (مدیر)` : p.name }),
  ...(p.me ? [] : [el('button', { className: 'small', textContent: tr`قطع کن`, onclick: async () => { if (confirm(tr`${quoted(p.name)} دیگر به این تلویزیون راه نداشته باشد؟ دعوت‌هایی که هنوز کسی بازشان نکرده هم از کار می‌افتند. لینک‌های یک‌ضربه‌ای می‌مانند.`) && await tell('devices/remove', { id: p.id })) loadPhones(); } })])))));

function drawApps() {
  $('apps').replaceChildren(...apps.map((a) => {
    const onHome = state.tiles.some((t) => t.target === a.pkg);
    return el('li', {}, el('span', { textContent: a.label }),
      el('button', { className: 'small', textContent: tr`باز کن`, onclick: () => tell('open', { pkg: a.pkg }) }),
      toggle(tr`روی صفحه`, onHome, () => putOnHome(a, !onHome)),
      toggle(tr`بدون فیلترشکن`, a.bypass, async () => { if (await tell('vpn/bypass', { pkg: a.pkg, bypass: !a.bypass })) { a.bypass = !a.bypass; drawApps(); } }));
  }));
}

async function putOnHome(a, on, kind = 'app') {
  const rest = state.tiles.filter((t) => t.target !== a.pkg);
  if (on && rest.length >= MAX_TILES) return toast(tr`صفحه پر است. اول یکی را بردار.`);
  const used = new Set(rest.map((t) => t.color));
  const color = [0, 1, 2, 3, 4, 5].find((i) => !used.has(i)) ?? 0;
  const tiles = on ? [...rest, { kind, label: a.label, target: a.pkg, color }] : rest;
  if (await tell('tiles', { tiles })) { state.tiles = tiles; drawTiles(); drawWays(); drawApps(); drawPhotos(); drawFilmsTile(); drawArchiveTile(); }
}

/* ---------- installing ---------- */
form('installForm', 'apkUrl', (v) => tell('install', { url: v }, tr`باکس دارد دانلودش می‌کند`));
const update = async () => { await tell('update', {}, tr`نسخه‌ی تازه دارد دانلود می‌شود`, 30); refresh(); };
$('update').onclick = $('newerYes').onclick = update;
$('newerNo').onclick = async () => { await tell('update/later', {}, tr`تا فردا نمی‌پرسد`); refresh(); };
$('autoUpdate').onclick = async () => { await tell('update/auto', { on: !state.autoUpdate }); refresh(); };
$('apk').onchange = async () => {
  const file = $('apk').files[0]; if (!file) return;
  if (APP) {
    toast(tr`فایل دارد می‌رود. این صفحه را نبند.`);
    try { const r = await request('install/file', { method: 'POST', headers: { Authorization: 'Bearer ' + token }, body: file }); toast(r.ok ? tr`فایل رسید. اگر تلویزیون پرسید، «نصب» را بزن` : (await r.json()).error); }
    catch { toast(tr`فایل نرسید`); }
    $('apk').value = ''; return refresh();
  }
  const x = new XMLHttpRequest();
  x.open('POST', 'api/install/file' + (ENGLISH ? '?lang=en' : '')); x.setRequestHeader('Authorization', 'Bearer ' + token);
  x.onloadend = () => {
    let out = {}; try { out = JSON.parse(x.responseText); } catch { /* the line was cut */ }
    toast(x.status === 200 ? tr`فایل رسید. اگر تلویزیون پرسید، «نصب» را بزن` : out.error || tr`فایل نرسید`); $('apk').value = ''; refresh();
  };
  toast(tr`فایل دارد می‌رود. این صفحه را نبند.`); x.send(file);
};

/* ---------- a newer Kashi, and which box this is ---------- */
/** A version as its tag has it, in the middle of a sentence. */
const tag = (v) => '\u2066' + v + '\u2069';
const relayIs = () => (state.away.version ? tag(state.away.version) : tr`نمی‌گوید، پس قدیمی است`);
const versions = () => [[tr`کاشی`, state.version], ['VPN', state.parts?.vpn], [tr`کاشی لایو`, state.parts?.live], [tr`کاشی فیلم`, state.parts?.film], [tr`برنامه‌ی گوشی`, MINE], [tr`رله`, state.away.version]].filter(([, v]) => v);
function drawNews() {
  const u = state.update, going = u?.own === 'going', said = u && u.own !== 'no' ? state.install : '';
  $('newer').hidden = !u || !(u.ask || going); $('newerKeys').hidden = going;
  $('newerText').textContent = !u ? '' : going ? tr`کاشی دارد به‌روز می‌شود. ${said}` : tr`نسخه‌ی ${tag(u.latest)} کاشی آمده. ${said || tr`الان روی تلویزیون نصب شود؟`}`;
  const brings = (!going && u?.brings) || [], is = brings.join('\n'), list = $('newerList'); $('newerWhat').hidden = !brings.length;
  if (list.dataset.is !== is) { list.dataset.is = is; list.replaceChildren(...brings.map((t) => el('li', { textContent: t }))); }
  $('version').textContent = u?.latest ? tr`نسخه‌ی ${tag(u.latest)} آمده` : tr`نسخه‌ی ${tag(state.version)}`; $('partsText').replaceChildren(...versions().flatMap(([k, v], i) => [i ? ' · ' : '', el('bdi', { textContent: k + ' ' + tag(v), dir: 'auto' })]));
  $('newsText').textContent = said; $('newsText').hidden = !said;
  $('latest').textContent = !u ? '' : u.latest ? tr`نسخه‌ی ${tag(u.latest)} آمده` : tr`نسخه‌ی تازه‌ای پیدا نشده`; $('update').disabled = going;
  if (!u) $('autoText').textContent = tr`کاشی خودش شب‌ها به‌روز شود`;          // a box from before 0.8 asks nobody
  $('about').hidden = !u;
}
const WAYS = { home: tr`صفحه‌ی اصلی است`, keys: tr`با «دکمه‌های کاشی»`, over: tr`با اجازه‌ی آمدن روی برنامه‌ها`, free: tr`خودش`, adb: tr`از راه ADB`, hand: tr`کسی بازش کرد`, open: tr`از قبل باز بود` };
const FRONTS = { kashi: tr`خود کاشی`, question: tr`سؤالی روی کاشی`, launcher: tr`صفحه‌ی اصلی خود باکس`, app: tr`یک برنامه‌ی دیگر`, unknown: tr`معلوم نشد` };
const WAITS = { app: tr`برنامه‌ی دیگری باز بود`, sound: tr`چیزی پخش می‌شد`, way: tr`اجازه‌ی آمدن نداشت`, coming: tr`داشت باز می‌شد` };
/** How the box's last start went, and whose home screen may have been in the way. Older boxes do not tell. */
function startLines({ start: s, homes }) {
  if (!s) return [];
  const after = (ms) => (ms < 12e4 ? tr`${tag(Math.round(ms / 1e3))} ثانیه بعد از روشن شدن` : tr`${tag(Math.round(ms / 6e4))} دقیقه بعد از روشن شدن`);
  return [
    [tr`صفحه‌ی اصلی دیگر`, homes.map((h) => (h.above ? tr`${tag(h.pkg)} (جلوتر از بقیه)` : tag(h.pkg))).join(tr`، `) || tr`ندارد`],
    [tr`خبر روشن شدن`, s.by ? tr`${after(s.told)}، ${tag(s.by)}` : tr`به کاشی نرسید`],
    ...(s.booted > s.told ? [[tr`خبر خود اندروید`, after(s.booted)]] : []),
    ...(s.front ? [[tr`آن موقع جلو بود`, FRONTS[s.front] || s.front]] : []),
    ...Object.entries(s.waited || {}).filter(([, ms]) => ms >= 1000).map(([k, ms]) => [tr`کاشی منتظر ماند`, tr`${tag(Math.round(ms / 1e3))} ثانیه، ${WAITS[k] || k}`]),
    [tr`کاشی آمد`, s.way ? tr`${after(s.came)}، ${WAYS[s.way] || s.way}` : tr`نه`],
    ...(s.covered ? [[tr`صفحه‌ی دیگری رویش آمد`, tr`${tag(s.covered)} بار`]] : [])
  ];
}
/** What «کپی گزارش» copies, too: line by line as it is seen. */
function aboutLines(a) {
  const gb = (n) => tag((n / 1e9).toFixed(1) + ' GB'), yes = (b) => (b ? tr`بله` : tr`نه`), hours = a.up / 36e5;
  return [
    [tr`مدل`, tag(`${a.maker} ${a.model}`)],
    [tr`اندروید`, `${tag(a.android)} (${tag('API ' + a.sdk)})`],
    [tr`پردازنده`, tr`${tag(a.abis.join(', '))}، برنامه‌ی ${tag(a.bits)} بیتی`],
    ...versions().map(([k, v]) => [tr`نسخه‌ی ${k}`, tag(v)]),
    [tr`رم`, tr`${gb(a.ram)}، خالی ${gb(a.ramFree)}`],
    [tr`حافظه`, tr`${gb(a.disk)}، خالی ${gb(a.diskFree)}`],
    [tr`تصویر`, tag(a.picture)],
    [tr`وصل با`, [a.cable && tr`کابل`, a.wifi && tr`وای‌فای`].filter(Boolean).join(tr` و `) || tr`هیچ‌کدام`],
    [tr`تنظیم وای‌فای`, { shell: tr`از راه ADB`, own: tr`خود کاشی`, asking: tr`با یک «Allow» روی تلویزیون`, none: tr`فقط از تنظیمات تلویزیون` }[a.wifiHand] || a.wifiHand],
    [tr`ADB (همه با یک اجازه)`, { up: tr`وصل`, known: tr`انجام شده، الان وصل نیست`, none: tr`انجام نشده` }[a.adb] || a.adb],
    [tr`دکمه‌های کاشی`, a.keys ? tr`روشن` : tr`خاموش`],
    [tr`صفحه‌ی اصلی است`, yes(a.home)],
    ...startLines(a),
    [tr`روی برنامه‌های دیگر می‌آید`, yes(a.over)],
    [tr`فایل‌ها را می‌بیند`, yes(a.files)],
    [tr`برنامه نصب می‌کند`, yes(a.installs)],
    [tr`ساعت باکس درست است`, yes(a.clockOk)],
    [tr`فیلترشکن`, { connected: tr`وصل`, connecting: tr`دارد وصل می‌شود`, error: tr`وصل نشد` }[a.vpn] || tr`خاموش`],
    [tr`رله`, { up: tr`وصل`, down: tr`وصل نیست` }[a.relay] || tr`ندارد`],
    [tr`این گوشی`, tr`${APP ? tr`با برنامه` : tr`با صفحه‌ی مرورگر`}، ${way.away ? tr`از دور` : tr`در خانه`}`],
    [tr`روشن است از`, hours < 1 ? tr`${tag(Math.round(a.up / 6e4))} دقیقه پیش` : tr`${tag(Math.round(hours))} ساعت پیش`]
  ];
}
let report = '';
$('about').ontoggle = async () => {
  report = ''; $('aboutCopy').disabled = true; $('aboutList').replaceChildren();
  if (!$('about').open) return;
  const asked = token;
  try {
    const lines = aboutLines(await ask('about', null, 25));
    if (asked !== token) return;
    report = lines.map((l) => l.join(': ')).join('\n').replace(/[\u2066\u2069]/g, '');
    $('aboutList').replaceChildren(...lines.flatMap(([k, v]) => [el('dt', { textContent: k }), el('dd', { textContent: v })])); $('aboutCopy').disabled = false;
  } catch (e) { toast(why(e)); }
};
$('aboutCopy').onclick = async () => toast(await copy(report) ? tr`گزارش کپی شد` : tr`کپی نشد. از صفحه عکس بگیر.`);

/* ---------- the TV's clock ---------- */
/** In English a city is called what its zone is. */
const CITIES = { 'Asia/Tehran': 'تهران', 'Asia/Kabul': 'کابل', 'Asia/Dubai': 'دبی', 'Europe/Istanbul': 'استانبول', 'Europe/Berlin': 'برلین', 'Europe/London': 'لندن', 'America/Toronto': 'تورنتو', 'America/Los_Angeles': 'لس‌آنجلس', 'Australia/Sydney': 'سیدنی' }; // fa
const ZONE = Intl.DateTimeFormat().resolvedOptions().timeZone;
const cityOf = (zone) => (!ENGLISH && CITIES[zone]) || zone.split('/').pop().replaceAll('_', ' ');
/** As it reads on the TV's own clock. */
const there = (ms) => new Date(ms + (newer() ? state.clock.offset : -new Date().getTimezoneOffset()) * 6e4);
const hour = (ms) => digits(there(ms).toISOString().slice(11, 16));
const date = (ms) => there(ms).toLocaleDateString(LOCALE, { weekday: 'long', day: 'numeric', month: 'long', timeZone: 'UTC' });
/** What it shows now, as a reminder's time is written. */
const minute = () => there(Date.now() + ahead).toISOString().slice(11, 16);
/** The TV and this phone go by the clocks of two places. */
const abroad = () => newer() && state.clock.offset !== -new Date().getTimezoneOffset();

let ahead = 0, clockSent = 0;                            // how far the TV's clock is from this phone's, in ms
const wrongClock = () => Math.abs(ahead) > 6e4;
/** After a power cut many boxes wake in the past, and reminders go by this clock: it is put right without asking. [sent]: when state was asked for; the way it took is not the clock's fault. */
function readClock(sent) {
  const { now } = state.clock, came = Date.now();
  ahead = now < sent ? now - sent : now > came ? now - came : 0;
  // a phone too old to know that Iran has no summer time any more is often put an hour off by hand
  const old = /Tehran|Iran/.test(ZONE) && new Date().getTimezoneOffset() !== -210;
  if (!wrongClock() || old || came - clockSent < 3e5) return;
  clockSent = came; ask('clock', { now: came }, 20).then(refresh, () => {});
}
function drawClock() {
  $('clock').hidden = !newer(); $('sayAbroad').hidden = !newer() || !(abroad() || wrongClock());
  if (!newer()) return;
  const now = Date.now(), { zone } = state.clock, day = date(now);
  $('clockNow').classList.toggle('left', wrongClock()); $('clockNow').textContent = wrongClock() ? tr`ساعت اشتباه است` : (abroad() ? cityOf(zone) + ' ' : '') + hour(now);
  $('clockTime').textContent = hour(now + ahead); $('clockDay').textContent = date(now + ahead);
  $('clockSaid').textContent = wrongClock() ? (day === date(now + ahead) ? tr`این ساعت اشتباه است. الان ساعت ${hour(now)} است.` : tr`این ساعت اشتباه است. الان ${day}، ساعت ${hour(now)} است.`)
    : abroad() ? tr`تلویزیون به وقت ${cityOf(zone)} است، نه به وقت این گوشی. اگر خودش هم آنجاست، درست است؛ وگرنه دکمه‌ی پایین را بزن.` : tr`درست است.`;
  $('sayAbroad').textContent = tr`به ساعت تلویزیون، که الان ${hour(now + ahead)} است. اگر این درست نیست، در «بیشتر»، «وای‌فای و ساعت» درستش کن.`;
  if ($('clockZone').dataset.at === zone) return;
  $('clockZone').dataset.at = zone;
  $('clockZone').replaceChildren(...[...new Set([...Object.keys(CITIES), zone, ZONE])].map((z) => el('option', { value: z, textContent: z === ZONE ? tr`${cityOf(z)} (این گوشی)` : cityOf(z), selected: z === zone })));
}
$('clockSame').onclick = async () => { if (await tell('clock', { now: Date.now(), zone: ZONE }, tr`ساعت تلویزیون با این گوشی یکی شد`, 20)) refresh(); };
$('clockZone').onchange = async () => {
  const zone = $('clockZone').value;
  await tell('clock', { zone }, tr`تلویزیون به وقت ${cityOf(zone)} شد`, 20);
  $('clockZone').dataset.at = ''; refresh();
};
$('clockByHand').onclick = () => tell('setup', { what: 'clock' }, tr`روی تلویزیون باز شد`);

/* ---------- a sentence on the TV: now, or at its hour ---------- */
let reminders = [], drawnReminders = '';
function today(r) {
  if (r.seen) return tr`امروز ساعت ${hour(r.seen)} «دیدم» را زد`;
  if (r.shown) return tr`امروز آمد، هنوز «دیدم» زده نشده`;
  return newer() && r.time < minute() ? (r.once ? tr`فردا می‌آید` : tr`امروز نیامده`) : '';
}
function drawReminders() {
  const now = JSON.stringify([newer(), reminders, reminders.map(today)]);
  if (now === drawnReminders) return;
  drawnReminders = now;
  $('remindersPart').hidden = !reminders.length;
  $('reminders').replaceChildren(...reminders.map((r) => el('li', {}, el('span', { textContent: digits(r.time) + '  ' + r.text }),
    el('span', { className: 'hint', textContent: [newer() && (r.once ? tr`فقط یک بار` : tr`هر روز`), today(r)].filter(Boolean).join(tr`، `) }),
    ...(newer() ? [el('button', { className: 'small', textContent: tr`الان بفرست`, onclick: async () => { if (await tell('reminders/now', { id: r.id }, RINGS, 20)) readReminders().catch(() => {}); } })] : []),
    ...('tell' in r ? [toggle(tr`ندید خبر بده`, r.tell, () => saveReminders((all) => all.map((x) => (x.id === r.id ? { ...x, tell: !r.tell } : x))))] : []),
    el('button', { className: 'small', textContent: tr`بردار`, onclick: () => saveReminders((all) => all.filter((x) => x.id !== r.id)) }))));
}
async function readReminders() {
  const asked = token, all = (await ask('reminders')).reminders;
  if (asked === token) { reminders = all; drawReminders(); }
}
/** The box takes the whole list: it is read anew first, for another phone may have added to it. */
async function saveReminders(change) {
  try { await readReminders(); await ask('reminders', { reminders: change(reminders) }); } catch (e) { toast(why(e)); return false; }
  readReminders().catch(() => {}); return true;
}
const RINGS = tr`روی تلویزیون آمد و صدا می‌دهد، تا «دیدم» را بزند`;
function sentence() {
  const text = $('say').value.trim();
  if (!text) { toast(tr`اول بنویس چه روی تلویزیون بیاید`); $('say').focus(); }
  return text;
}
$('sayForm').onsubmit = async (e) => {
  e.preventDefault();
  const text = sentence(); if (!text) return;
  $('sayNow').disabled = true;
  if (hasCalls() ? await writeTo(text) : await tell('message', newer() ? { text, ring: true } : { text }, newer() ? RINGS : tr`پیام روی تلویزیون است`, 20)) $('say').value = '';
  $('sayNow').disabled = false;
};
$('sayLater').onclick = async () => {
  const text = sentence(), time = $('sayTime').value, now = minute();
  if (!text) return;
  if (!time) { toast(tr`ساعتش را هم بگذار`); return $('sayTime').focus(); }
  if (text.length > 120) return toast(tr`برای یادآور کوتاه‌تر بنویس`);
  $('sayLater').disabled = true;
  if (await saveReminders((all) => [...all, newer() ? { text, time, once: $('sayOnce').checked, ...(hasCalls() && { tell: $('sayTell').checked }) } : { text, time }])) {
    toast(newer() && time === now ? tr`همین حالا می‌آید` : newer() && time < now ? tr`از فردا ساعت ${digits(time)} روی تلویزیون می‌آید` : tr`ساعت ${digits(time)} روی تلویزیون می‌آید`); $('sayForm').reset();
  }
  $('sayLater').disabled = false;
};

/* ---------- the TV's Wi-Fi ---------- */
let wifi = null, looksForWifi = null;                    // the TV that is looking, by its token
function drawWifiState() {
  $('wifi').hidden = !('wifi' in state); rowOf('netPage').hidden = $('wifi').hidden && $('clock').hidden;
  $('wifiNow').textContent = state.wifi?.wired ? tr`با کابل` : wifi?.ssid ? '\u2068' + wifi.ssid : '';
}
async function lookForWifi() {
  if (looksForWifi === token || $('wifiAll').disabled) return;
  const asked = looksForWifi = token; $('wifiAgain').disabled = true;
  $('wifiSaid').textContent = tr`تلویزیون دارد دنبال وای‌فای می‌گردد…`;
  try { const w = await ask('wifi', null, 25); if (asked === token) { wifi = w; state.wifi = { wired: w.wired }; drawWifi(); } }
  catch (e) { if (asked === token) $('wifiSaid').textContent = why(e); }
  if (looksForWifi === asked) { looksForWifi = null; $('wifiAgain').disabled = false; }
}
const WAVES = ['M12 19.5h.01', 'M8.5 15.8a5 5 0 0 1 7 0', 'M5.2 12.2a9.7 9.7 0 0 1 13.6 0', 'M2 8.7a14.3 14.3 0 0 1 20 0'];
const LOCK = `<svg viewBox="0 0 24 24" role="img" aria-label="${tr`رمز می‌خواهد`}"><rect x="5" y="11" width="14" height="10" rx="2"/><path d="M8 11V7a4 4 0 0 1 8 0v4"/></svg>`;
const quoted = (ssid) => (ENGLISH ? `“\u2068${ssid}\u2069”` : `«\u2068${ssid}\u2069»`);     // each name keeps its own direction
function drawWifi() {
  const { on, ssid, wired, can, nets } = wifi, list = can === 'list';
  const how = ssid ? (wired ? tr`تلویزیون به وای‌فای ${quoted(ssid)} وصل است، با کابل هم.` : tr`تلویزیون به وای‌فای ${quoted(ssid)} وصل است.`) : wired ? tr`تلویزیون با کابل وصل است.` : on ? tr`تلویزیون به هیچ وای‌فایی وصل نیست.` : tr`وای‌فای تلویزیون خاموش است.`;
  const then = !can ? tr`این تلویزیون نمی‌گذارد وای‌فایش را از اینجا تنظیم کنی. روی خود تلویزیون تنظیمش کن.` + (!autoUndone() ? '' : ' ' + (knowsAccess() ? tr`اگر در «دسترسی‌ها» «همه را بده» را بزنی، از اینجا هم می‌شود.` : tr`اگر «تنظیم خودکار» را بزنی، از اینجا هم می‌شود.`))
    : !list ? tr`فهرست وای‌فای‌ها نیامد. اسم و رمزش را بنویس.` : nets.length ? (ssid ? tr`برای عوض کردنش یکی را بزن.` : tr`برای وصل شدن به وای‌فای، یکی را بزن.`) : tr`هیچ وای‌فایی پیدا نشد.`;
  $('wifiSaid').textContent = how + ' ' + then;
  $('wifiAgain').hidden = !can;
  $('nets').replaceChildren(...(list ? nets.map(network) : can ? [el('li', {}, joinForm(null, true))] : []));
  drawGiven(); drawWifiState();
}
/** Those it goes back to by itself; one can be told of before the TV is there. */
function drawGiven() {
  const { given, can } = wifi;
  $('wifiKept').hidden = !given || !can;
  if ($('wifiKept').hidden) return;
  $('wifiLater').hidden = false;
  $('given').replaceChildren(...given.map((ssid) => el('li', {}, el('span', { textContent: ssid, dir: 'auto' }), el('button', { className: 'small', textContent: tr`فراموش کن`, ariaLabel: tr`فراموش کردن ${ssid}`, onclick: async () => {
    if (!confirm(tr`${quoted(ssid)} از یاد تلویزیون برود؟`)) return;
    if (await tell('wifi/forget', { ssid }, tr`از یادش رفت`, 20)) { wifi.given = wifi.given.filter((x) => x !== ssid); for (const n of wifi.nets) if (n.ssid === ssid) n.known = false; drawWifi(); }
  } }))));
}
$('wifiLater').onclick = () => { $('wifiLater').hidden = true; const row = el('li', {}, joinForm(null, true, true)); $('given').append(row); row.querySelector('input').focus(); };
function network(n) {
  const b = el('button', { className: 'net' }), here = n.ssid === wifi.ssid;
  b.innerHTML = `<svg viewBox="0 0 24 24" role="img" aria-label="${tr`آنتن ${digits(Number(n.level) || 0)} از ۴`}">${WAVES.map((d, i) => `<path d="${d}"${i < n.level ? '' : ' opacity=".25"'}/>`).join('')}</svg>`;
  b.append(el('span', { textContent: n.ssid, dir: 'auto' }), el('small', { textContent: here ? tr`وصل است` : n.known ? tr`رمزش را دارد` : n.lock ? '' : tr`بی‌رمز` }));
  if (n.lock && !n.known) b.insertAdjacentHTML('beforeend', LOCK);
  const row = el('li', {}, b);
  b.onclick = () => {
    const was = row.childElementCount > 1;
    for (const f of document.querySelectorAll('#nets form')) f.remove();
    if (here || was) return;
    const f = joinForm(n, n.lock && !n.known); row.append(f);
    // known or open, and nothing to say before: that tap was all of it
    if (!f.querySelector('input') && !leaves()) f.onsubmit(); else f.querySelector('input')?.focus();
    f.scrollIntoView({ block: 'nearest' });
  };
  return row;
}
/** The TV may go where this phone cannot see it. */
const leaves = () => !state.wifi.wired && !!wifi.ssid && !way.away;
/** Under the network one tapped: its password, as it is typed, and how it goes. [n]: null: its name is asked for too. [later]: it is only to be kept. */
function joinForm(n, secret, later) {
  const input = (label) => {
    const i = el('input', { type: 'text', dir: 'ltr' });
    for (const [k, v] of Object.entries({ autocomplete: 'off', autocapitalize: 'none', autocorrect: 'off', spellcheck: 'false', enterkeyhint: 'go' })) i.setAttribute(k, v);
    return el('label', { textContent: label }, i);
  };
  const said = el('p', { className: 'hint' }); said.setAttribute('role', 'status');
  if (later) said.textContent = tr`مثلاً وای‌فای خانه‌ای که تلویزیون قرار است برود آنجا. رمزش را درست بنویس: تا آنجا نرود امتحان نمی‌شود.`;
  else if (leaves()) said.textContent = tr`اگر بعد از آن تلویزیون پیدا نشد، این گوشی را هم به همین وای‌فای وصل کن.`;
  const name = !n && input(tr`اسم وای‌فای، درست همان‌طور که هست`), pass = secret && input(n ? tr`رمز این وای‌فای` : tr`رمز (اگر ندارد خالی بگذار)`);
  const f = el('form', { className: 'join' }, ...[name, pass, said, el('button', { className: 'small', textContent: later ? tr`یادش بماند` : tr`وصل کن` })].filter(Boolean));
  f.onsubmit = async (e) => {
    e?.preventDefault();
    const ssid = n ? n.ssid : name.lastChild.value.trim(), all = $('wifiAll');
    if (all.disabled || !ssid) return;
    if (n && pass && !pass.lastChild.value) { said.textContent = tr`رمز را بنویس.`; return pass.lastChild.focus(); }
    if (later) {
      if (await tell('wifi', { ssid, pass: pass.lastChild.value, later: true }, tr`یادش ماند`)) { wifi.given = [ssid, ...wifi.given.filter((x) => x !== ssid)]; drawWifi(); }
      return;
    }
    all.disabled = true; said.textContent = tr`تلویزیون دارد وصل می‌شود. تا یک دقیقه صبر کن…`;
    const left = leaves(), asked = token;
    let wrong = '', refused = false;
    try { await ask('wifi', { ssid, pass: pass ? pass.lastChild.value : '' }, 50); }
    catch (e) { refused = e instanceof Refused; wrong = refused ? e.message : left ? tr`جوابی نیامد. شاید تلویزیون رفته روی ${quoted(ssid)}: این گوشی را هم به همان وصل کن.` : tr`تلویزیون جواب نداد. کمی بعد «دوباره بگرد» را بزن.`; }
    all.disabled = false;
    if (asked !== token) return;
    if (!wrong) { toast(tr`تلویزیون به ${quoted(ssid)} وصل شد`); wifi.ssid = ssid; wifi.on = true; if (n) n.known = true; if (wifi.given) wifi.given = [ssid, ...wifi.given.filter((x) => x !== ssid)]; return drawWifi(); }
    // the password it knew may be an old one
    if (refused && n?.lock && !secret) { const again = joinForm(n, true); f.replaceWith(again); again.querySelector('p').textContent = wrong; return again.querySelector('input').focus(); }
    said.textContent = wrong;
  };
  return f;
}
/** Its page is closed: a password is not left behind. */
function leaveWifi() {
  for (const i of $('wifiAll').querySelectorAll('input')) i.value = '';
  if (!$('wifiAll').disabled) { $('nets').replaceChildren(); $('wifiKept').hidden = true; $('given').replaceChildren(); }
}
$('wifiAgain').onclick = lookForWifi;
$('wifiThere').onclick = () => tell('setup', { what: 'wifi' }, tr`روی تلویزیون باز شد`);

/* ---------- photos ---------- */
let photos = [];
const PHOTOS = { pkg: 'photos', label: 'عکس‌ها' };         // fa: the tile's name, which goes to the box
const photosOnHome = () => state.tiles.some((t) => t.kind === 'photos');
function drawPhotos() {
  $('photosTile').setAttribute('aria-pressed', String(photosOnHome()));
  $('photos').replaceChildren(...photos.map((name) => {
    const b = el('button', { onclick: async () => { if (confirm(tr`این عکس از تلویزیون پاک شود؟`) && await tell('photos/remove', { name })) { photos = photos.filter((n) => n !== name); b.remove(); } } });
    b.setAttribute('aria-label', tr`پاک کردن این عکس`);
    whenSeen(b, () => picture('photo?small=1&name=' + name).then((src) => src && b.append(el('img', { src, alt: '' }))));
    return b;
  }));
}
$('photosTile').onclick = () => putOnHome(PHOTOS, !photosOnHome(), 'photos');
$('photosShow').onclick = () => tell('photos/show', {}, tr`روی تلویزیون است`);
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
    toast(tr`عکس ${digits(sent + 1)} از ${digits(files.length)}`);
    try {
      const r = await request('photo', { method: 'POST', headers: { Authorization: 'Bearer ' + token, 'Content-Type': 'image/jpeg' }, body: await smaller(f) });
      if (r.ok) sent++; else { wrong = (await r.json()).error; break; }
    } catch { wrong = tr`یکی از عکس‌ها نرفت`; }
  }
  $('photoFiles').value = '';
  toast(wrong || tr`همه فرستاده شد`);
  photos = (await ask('photos')).photos; drawPhotos();
};

/* ---------- another city ---------- */
const FAR = {
  straight: tr`این گوشی همین حالا مستقیم و رمزشده به تلویزیون وصل است. رله فقط این دو را به هم معرفی کرده.`,
  bridge: tr`این گوشی همین حالا رمزشده وصل است. بسته‌ها از رله رد می‌شوند، ولی رله نمی‌تواند آن‌ها را بخواند.`,
  sealed: tr`این گوشی همین حالا از خود رله وصل است، چون راه مستقیم از این‌جا باز نشد. همه چیز قفل‌شده رد می‌شود و رله نمی‌تواند آن را بخواند.`,
  relay: tr`این گوشی همین حالا از خود رله وصل است. برای راه مستقیم و رمزشده، رله و باکس باید نسخه‌ی ۰.۶ یا تازه‌تر باشند و پورت UDP 443 سرور باز.`
};
/** Why the relay lets this TV in no more, and in how many words there is room for (Away.kt). */
const NO_RELAY = {
  over: [tr`اشتراک رله تمام شده`, tr`اشتراک این رله تمام شده. لازم نیست چیزی را عوض کنی: تمدید که شد، تلویزیون خودش دوباره وصل می‌شود.`],
  off: [tr`رله بسته است`, tr`صاحب رله آن را برای این تلویزیون بسته است. باز که کرد، تلویزیون خودش دوباره وصل می‌شود.`],
  many: [tr`رله جا ندارد`, tr`این خط رله روی تلویزیون دیگری است و جای تازه ندارد. از صاحب رله بخواه یکی را جدا کند.`],
  key: [tr`رله خط تازه می‌خواهد`, tr`رله این خط را دیگر نمی‌شناسد. رله را قطع کن و خط تازه را بگذار.`]
};
/** Of a relay that is lent: until when. In its last week it is said outside, too. */
const relayTill = (w) => (w.up && w.until ? tr`تا ${day(w.until)} اشتراک دارد.` : ''), relaySoon = (w) => w.up && w.until > 0 && w.until - nowThere() < 7 * 86400000;
function drawAway() {
  const w = state.away, not = !w.up && NO_RELAY[w.no], till = relayTill(w) && ' ' + relayTill(w);
  if (APP && w.up && way.away) way.how().then((how) => { if (FAR[how] && way.away) $('awayText').textContent = FAR[how] + till; }).catch(() => {});
  else $('awayText').textContent = !w.url ? $('awayShared').dataset.url ? tr`با یک رله، تلویزیون از هر شهری کنترل می‌شود. همین دکمه کافی است؛ یا اگر رله‌ی خودت را داری، خطش را پایین بگذار.` : tr`با یک رله، تلویزیون از هر شهری کنترل می‌شود. خطی را که نصب رله آخر کار می‌نویسد اینجا بگذار.`
    : not ? not[1] : !w.up ? tr`رله جواب نمی‌دهد. تلویزیون خودش دوباره امتحان می‌کند.` : (way.away ? tr`رله وصل است و این گوشی همین حالا از همان راه وصل است.` : tr`رله وصل است. از شهر دیگر هم کار می‌کند.`) + till;
  $('awayVersion').hidden = !('version' in w) || !w.up; $('awayVersion').textContent = tr`نسخه‌ی رله: ${relayIs()}`;
  $('awayNow').textContent = w.url ? (not ? not[0] : !w.up ? tr`رله جواب نمی‌دهد` : relaySoon(w) ? tr`رله تا ${day(w.until)}` : tr`رله وصل است`) : tr`دعوت گوشی دیگر، کنترل از شهر دیگر`;
  $('awayForm').hidden = !!w.url; $('awayOff').hidden = !w.url || way.away; $('linkMaker').hidden = !w.url || (w.open && !appAddress());
  $('awayShared').hidden = !!w.url || !$('awayShared').dataset.url; $('awayTry').hidden = !APP || !w.url || !state.owner; if ($('awayTry').hidden) $('awayTrial').replaceChildren();
  $('fromPhone').hidden = way.away && !way.line?.up;     // too large for the relay itself
  const a = state.app || {};
  // the app opens on any network and goes by the relay itself; the relay's own page is for where the app cannot be opened
  $('appOffer').hidden = APP || !a.url || !a.here; $('appLink').href = a.url + '#k=' + token + '-' + a.here + (w.url && '-' + encodeURIComponent(w.url));
  $('anywhere').hidden = APP || !w.url || w.open || way.away || !$('appOffer').hidden;
  $('anywhereLink').href = w.url + '#k=' + token;
  $('invite').hidden = !newer() || !a.here || !appAddress();
  $('inviteText').hidden = $('invite').hidden;
  $('inviteText').textContent = tr`لینکش فقط یک بار و تا یک روز کار می‌کند.` + (w.url ? '' : ' ' + tr`تا رله نداری، آن گوشی باید در خانه و روی وای‌فای تلویزیون باشد.`);
}
/** Where the phones' app is, for a phone that does not have it yet. */
const appAddress = () => (APP ? location.origin + location.pathname : state.app?.url);
$('invite').onclick = async () => {
  try { const { code } = await ask('invite', {}); share(`${appAddress()}#i=${code}-${state.app.here}-${encodeURIComponent(state.away.url)}`); } catch (e) { toast(why(e)); }
};
$('awayForm').onsubmit = async (e) => {
  e.preventDefault();
  // the address and the key are one line, as the relay prints them; who has only the address is asked for the key
  const [url, key = $('awayKey').value] = $('awayUrl').value.split('#').map((x) => x.trim());
  if (!url) return $('awayUrl').focus();
  // a relay for everybody wants none, and only the relay knows whether it is one
  try { await ask('away', { url, key: key.trim() }, 25); toast(tr`رله وصل شد`); $('awayForm').reset(); $('awayKeyRow').hidden = true; refresh(); }
  catch (err) { toast(why(err)); if (/کلید|key/.test(err.message)) { $('awayKeyRow').hidden = false; $('awayKey').focus(); } }
};
$('awayShared').dataset.url = document.querySelector('meta[name=relay]')?.content || '';
$('awayShared').onclick = async () => { if (await tell('away', { url: $('awayShared').dataset.url, key: '' }, tr`رله وصل شد`, 25)) refresh(); };
$('awayOff').onclick = async () => { if (confirm(tr`رله قطع شود؟ لینک‌ها و نشانی بیرون از خانه از کار می‌افتند.`) && await tell('away', { url: '' })) refresh(); };

const HINTS = { link: 'https://…', message: tr`متن پیام` };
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
    drawLinks((await ask('links')).links); share(quick(code));
  } catch (err) { toast(why(err)); }
};
function drawLinks(links) {
  const till = (l) => new Date(l.until).toLocaleDateString(LOCALE, { day: 'numeric', month: 'long' });
  $('links').replaceChildren(...links.map((l) => el('li', {}, el('span', { textContent: l.label }),
    el('span', { className: 'hint', textContent: l.once ? tr`یک بار، تا ${till(l)}` : tr`تا ${till(l)}` }),
    el('button', { className: 'small', textContent: tr`بفرست`, onclick: () => share(quick(l.code)) }),
    el('button', { className: 'small', textContent: tr`بردار`, onclick: async () => { if (await tell('links/remove', { code: l.code })) drawLinks((await ask('links')).links); } }))));
}
/** Where it leads: to the app's own site, from where all goes locked; with a TV from before that, to its relay's page. */
const quick = (code) => (code.startsWith('5ea1') && appAddress() ? `${new URL('l.html', appAddress())}#${code}-${encodeURIComponent(state.away.url)}` : state.away.url + 'l#' + code);
async function share(url) {
  if (navigator.share) { try { return await navigator.share({ url }); } catch (e) { if (e.name === 'AbortError') return; } }
  toast(await copy(url) ? tr`لینک کپی شد. برایش بفرست.` : url);
}
async function copy(text) {
  try { await navigator.clipboard.writeText(text); return true; } catch { /* the page of the home network is plain http, where the clipboard is not given */ }
  const box = el('textarea', { value: text }); document.body.append(box); box.select();
  const done = document.execCommand('copy'); box.remove();
  return done;
}

$('vpnScreen').onclick = () => tell('setup', { what: 'vpn' }, tr`روی تلویزیون باز شد`);
$('leave').onclick = () => tell('setup', { what: 'leave' }, tr`صفحه‌ی خود باکس آمد`);
$('tvSettings').onclick = () => tell('setup', { what: 'settings' }, tr`روی تلویزیون باز شد`);
$('remove').onclick = () => { if (confirm(tr`کاشی از باکس حذف شود؟ کانفیگ فیلترشکن، کاشی‌ها، عکس‌ها و گوشی‌های وصل‌شده هم پاک می‌شوند.`)) tell('setup', { what: 'remove' }, tr`روی تلویزیون تأیید کن`); };

/* ---------- pages ---------- */
/** The settings are everybody's; who has no use for them hides them on the phone in the hand. */
const settings = () => !!state?.owner && !localStorage.getItem('kashi-plain');
function drawTabs() {
  if (state) drawWays();
  $('moreTab').hidden = !settings(); $('showMore').hidden = !state?.owner || settings();
  if (!may(tab)) go('home');
}
$('hideMore').onclick = () => { localStorage.setItem('kashi-plain', '1'); drawTabs(); toast(tr`تنظیمات روی این گوشی پنهان شد`); };
$('showMore').onclick = () => { localStorage.removeItem('kashi-plain'); drawTabs(); go('more'); };

const TABS = ['home', 'keys', 'more'];
/** The pages of what can be open on the TV: they share one tab (drawHere in now.js). [INNER]: what one of them has in it, with a way back of its own. */
const STAGES = ['channels', 'youtube', 'films', 'archive'], INNER = ['tubeFound', 'tubeChannel', 'archive', 'archiveItem', 'archiveSet'];
/** What a page asks the box for when it is opened, and what it does when it is left. */
const OPENS = { keys: () => look(), films: () => { loadFilms(); loadArchive(); }, channels: () => loadLive(), sayPage: () => { readReminders().catch((e) => toast(why(e))); openVoice(); }, photosPage: () => { fetchFor('photos', (r) => { photos = r.photos; drawPhotos(); }); loadDaily(); },
  accessPage: () => watchAccess(), netPage: () => { if ('wifi' in state) lookForWifi(); }, appsPage: () => fetchFor('apps', (r) => { apps = r.apps; drawApps(); }), phonesPage: () => { loadPhones(); fetchFor('links', (r) => drawLinks(r.links)); } };
const LEAVES = { keys: () => writing(false), netPage: () => leaveWifi() };
/** What can lie over a page: the picture on the whole phone, and what now.js and the app (shell.js) add. */
const OVER = { full: (on) => grow(on) }, lies = new Set();
/** Besides a film on its way, what a page would lose if it were loaded anew: each says whether it has such a thing. */
const UNSAVED = [], unsaved = () => onItsWay() || UNSAVED.some((f) => f());
const may = (p) => (p === 'films' ? hasFilms() : p === 'archive' ? mayArchive() : p === 'channels' ? hasLive() : p === 'youtube' ? hasYoutube() : p === 'filesPage' ? settings() && hasFiles() : p === 'backupPage' ? settings() && hasBackup() : p === 'accessPage' ? settings() && knowsAccess() : p === 'carePage' ? hasCare() : p === 'dailyPage' ? settings() && hasDaily() : p === 'usagePage' ? settings() && hasUsage() : p === 'vodPage' ? settings() && hasVod() : p === 'now' ? tells() : ['home', 'keys'].includes(p) || p in OVER || settings());
const rowOf = (page) => document.querySelector(`#more [data-page="${page}"]`);

/**
 * The page that is seen, and before it those its way back leads through. The phone's own back goes the same way: the
 * browser's history has an entry for each of them, with all up to it in its state. [made]: what that has by now; it moves
 * back a moment after it is told to, [moving].
 */
let tab = 'home', trail = ['home'], made = null, moving = false;
/** One page further; one that was passed on the way here is gone back to. */
function go(name) {
  if (!may(name)) return;
  const i = trail.indexOf(name);
  trail = i < 0 ? [...trail.filter((p) => !OVER[p] || OVER[name]), name] : trail.slice(0, i + 1);
  turn(!OVER[name]);
}
const back = () => { if (trail.length > 1) { trail = trail.slice(0, -1); turn(); } };
/** Something comes to lie over the page, or goes. */
function lay(name, on) {
  if (on) lies.add(name); else lies.delete(name);
  if (trail.includes(name) !== on) { trail = on ? [...trail, name] : trail.filter((p) => p !== name); settle(); }
}
/** Shows where the trail ends. [anew]: the page is opened, though it may be the one that is there. */
function turn(anew) {
  const was = tab; tab = trail.filter((p) => !OVER[p]).pop();
  for (const [name, show] of Object.entries(OVER)) { const on = trail.includes(name); if (on !== lies.has(name)) { lay(name, on); show(on); } }
  if (was !== tab) LEAVES[was]?.();
  $('masthead').hidden = !state || plain() || misses >= 2;
  for (const m of document.querySelectorAll('#app > main')) m.hidden = m.id !== tab;
  const under = STAGES.includes(tab) ? 'here' : trail.filter((p) => TABS.includes(p)).pop();
  for (const b of document.querySelectorAll('nav button')) b.toggleAttribute('aria-current', b.dataset.tab === under);
  $('top').hidden = TABS.includes(tab) || (STAGES.includes(tab) && !trail.some((p) => INNER.includes(p))); $('topName').textContent = { films: tr`فیلم`, archive: tr`آرشیو من`, channels: tr`زنده`, youtube: tr`یوتیوب` }[tab] || rowOf(tab)?.querySelector('b').textContent || '';
  showLive(); drawNow();
  if (was !== tab) { if (rowOf(tab)) $(tab).scrollTop = 0; (rowOf(was) && tab === 'more' ? rowOf(was) : $('top').hidden && STAGES.includes(tab) ? $(tab) : $('topName')).focus({ preventScroll: true }); }
  if (was !== tab || anew) OPENS[tab]?.();
  settle();
}
/** The browser's history is made the same. */
function settle() {
  made ??= history.state?.trail || [];
  if (moving) return;
  let same = 0; while (same < made.length && made[same] === trail[same]) same++;
  const to = Math.min(same + 1, trail.length);
  if (made.length > to) { moving = true; return history.go(to - made.length); }
  if (made.length > same || !made.length) { made = trail.slice(0, to); history.replaceState({ trail: made }, ''); }
  while (made.length < trail.length) { made = trail.slice(0, made.length + 1); history.pushState({ trail: made }, ''); }
}
window.addEventListener('popstate', (e) => {
  made = e.state?.trail || []; keepAddress();
  if (moving) { moving = false; return settle(); }
  if ($('app').hidden && !lies.size) return;
  trail = made.filter(may); if (trail[0] !== 'home') trail = ['home'];
  turn();
});
$('topBack').onclick = back;
$('more').onclick = (e) => { const b = e.target.closest('[data-page]'); if (b) go(b.dataset.page); };
/** To the arrows and the picture, from a page of what is on the TV: the way back leads to it, as it was left. */
function toKeys() { trail = [...trail.filter((p) => p !== 'keys' && (!OVER[p] || INNER.includes(p))), 'keys']; turn(true); }
document.querySelector('nav').onclick = (e) => {
  const b = e.target.closest('[data-tab]'); if (!b) return;
  const page = b.dataset.tab === 'here' ? hereIs() : b.dataset.tab, last = trail.length - 1;
  if (page === 'keys' && STAGES.includes(tab)) return toKeys();
  if (page === tab && trail[last] === page) $(page).scrollTo({ top: 0, behavior: 'smooth' });
  trail = trail[last] === 'keys' && STAGES.includes(page) && trail.includes(page) ? trail.slice(0, last) : page === 'home' ? ['home'] : ['home', page];
  turn(true);
};
/** The long pages need the room of the masthead. */
const plain = () => !['home', 'keys'].includes(tab);

let misses = 0;
/** The app goes over to another box: nothing of the one before stays on the page. [seen]: what this one said last, or null. */
function another(seen) {
  grow(false); writing(false);
  for (const p of pictures.values()) p.then((src) => src && URL.revokeObjectURL(src));
  pictures.clear();
  token = way.token; state = seen; apps = []; reminders = []; photos = []; wifi = null; $('wifiAll').disabled = false; ahead = clockSent = 0;
  drawnTiles = drawnSetup = drawnReminders = ''; drawnApps = null; shot = fieldId = misses = 0; field = null; drawQr(null); black = false; showLive(false);
  otherFilms(); otherLive(); otherNow(); otherAccess(); otherVpn(); otherTube(); otherFiles(); otherBackup(); otherCare(); otherVoice(); otherCalls(); otherDaily(); otherUsage(); otherArchive(); otherVod();
  $('tiles').replaceChildren(); $('all').hidden = true; $('status').hidden = true;
  $('about').open = false; $('newer').hidden = true;
  for (const id of ['allApps', 'reminders', 'devices', 'links', 'nets', 'photos', 'apps']) $(id).replaceChildren();
  if (state) { drawTheme(); drawTiles(); drawWays(); }
}
async function refresh() {
  if (!token || document.hidden) return;
  const revision = themeRevision, asked = token, sent = Date.now(), before = acts;
  try {
    const next = await ask('state');
    if (asked !== token) return;                         // the answer of the box before this one
    if (revision !== themeRevision) next.theme = state.theme;
    // the box has a newer page than this one; what is on its way there goes first
    if (!APP && state && state.version !== next.version && !unsaved()) return location.reload();
    state = next;
    misses = 0;
    if (newer()) readClock(sent);
    if (APP) { way.saw(state); way.lost(false); }
    drawTheme(); drawTongue(); drawTiles(); drawWays(); drawMore(); loadApps();
    drawTabs(); sawNow(before, sent); sawFilms(before); sawLive(); sawAccess();
    sawTube(); sawFiles(); sawBackup(sent); sawCare(); sawVoice(); sawCall(); sawDaily(); sawUsage(); sawArchive(); sawVod();
    // who sent one waits for its «دیدم»
    if (tab === 'sayPage' && reminders.some((x) => x.shown && !x.seen)) readReminders().catch(() => {});
    $('status').textContent = trouble();
    look();
  } catch (e) {
    if (e instanceof Refused || asked !== token || Date.now() - way.woke < 1000) return;
    if (++misses >= 2) grow(false);
    if (APP) return way.lost(true);
    if (misses < 2 || stillStarts()) return;
    $('status').textContent = way.away ? tr`به تلویزیون نمی‌رسم. شاید باکس خاموش است یا اینترنت ندارد.` : tr`به تلویزیون وصل نیستم. گوشی باید به وای‌فای خانه وصل باشد. اگر وصل است، دوباره QR تلویزیون را اسکن کن.`;
  }
  $('status').hidden = !$('status').textContent;
  $('masthead').hidden = plain() || misses >= 2;
}

/** Safari makes a home-screen icon out of the address: this phone's key is in it, on whatever page. */
function keepAddress() {
  const at = APP ? way.address(token) : token ? '#k=' + token : '';
  if (navigator.standalone === false && location.hash !== at) history.replaceState(history.state, '', location.pathname + at);
}
function show() {
  keepAddress();
  // without a code of the TV's there is nothing to pair with: it is looked for again
  if (APP && !token && !(way.box && $('code').value)) return way.find();
  $('pair').hidden = !!token;
  $('app').hidden = !token;
  if (token) { go('home'); refresh(); }
}

// An iPhone gives a page on the home screen its own empty storage: without the key in the address
// it saves, the phone would have to pair again there.
const saved = /^#k=([0-9a-f]{64})$/.exec(location.hash);
if (saved && !token) keepToken(saved[1]);
const scanned = saved || APP ? '' : latin(location.hash);
if (scanned.length === 6) {
  $('code').value = scanned;
  history.replaceState(history.state, '', location.pathname);
  // the QR of a box this phone is already paired with just opens it
}
// once the other scripts are there too; the app begins in shell.js
if (!APP) document.addEventListener('DOMContentLoaded', () => { show(); if (!token && scanned) $('phoneName').focus(); });
setInterval(refresh, 2500);
document.addEventListener('visibilitychange', refresh);
