'use strict';
const $ = (id) => document.getElementById(id);
const GLAZE = [['#b8324f', '#fff4df'], ['#167c80', '#fff4df'], ['#f0b23e', '#15201f'], ['#2f5fb8', '#fff4df'], ['#8fb65a', '#15201f'], ['#d9693a', '#15201f']];
const MAX_TILES = 5;
let token = localStorage.getItem('token');
let state = null;
let apps = [];

/* ---------- the box ---------- */
class Refused extends Error {}

async function ask(path, body) {
  const ctl = new AbortController();
  const timer = setTimeout(() => ctl.abort(), 6000);
  let res;
  try {
    res = await fetch('/api/' + path, {
      method: body ? 'POST' : 'GET', signal: ctl.signal,
      headers: Object.assign({ Authorization: 'Bearer ' + (token || '') }, body && { 'Content-Type': 'application/json' }),
      body: body && JSON.stringify(body)
    });
  } finally { clearTimeout(timer); }
  if (res.status === 401) { forget(); throw new Refused('این گوشی باید دوباره وصل شود'); }
  const out = await res.json();
  if (!res.ok) throw new Refused(out.error);
  return out;
}

/** Ask, and say what went wrong. True when it was done. */
async function tell(path, body, done) {
  try { await ask(path, body); if (done) toast(done); return true; }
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

function forget() { token = null; localStorage.removeItem('token'); show(); }

$('pairForm').onsubmit = async (e) => {
  e.preventDefault();
  try {
    token = (await ask('pair', { code: latin($('code').value), name: $('phoneName').value })).token;
    localStorage.setItem('token', token);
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
form('textForm', 'text', (v) => tell('text', { text: v }));
form('linkForm', 'link', (v) => tell('link', { url: v }, 'روی تلویزیون باز شد'));
form('msgForm', 'msg', (v) => tell('message', { text: v }, 'پیام روی تلویزیون است'));
form('importForm', 'config', (v) => tell('vpn/import', { text: v }, 'روی تلویزیون تأییدش کن'));

/* ---------- icons (an <img> cannot carry the token) ---------- */
const icons = new Map();
function icon(pkg) {
  if (!icons.has(pkg)) icons.set(pkg, fetch('/api/icon?pkg=' + encodeURIComponent(pkg), { headers: { Authorization: 'Bearer ' + token } })
    .then((r) => (r.ok ? r.blob() : null)).then((b) => b && URL.createObjectURL(b)).catch(() => { icons.delete(pkg); return null; }));
  return icons.get(pkg);
}

/* ---------- drawing ---------- */
let drawnTiles = '';
function drawTiles() {
  const now = JSON.stringify(state.tiles);
  if (now === drawnTiles) return;
  drawnTiles = now;
  $('tiles').replaceChildren(...state.tiles.map((t) => {
    const b = el('button', { className: 'tile', onclick: () => (t.kind === 'link' ? tell('link', { url: t.target }) : tell('open', { pkg: t.target })) }, el('span', { textContent: t.label }));
    [b.style.background, b.style.color] = GLAZE[t.color];
    if (t.kind === 'app') icon(t.target).then((src) => src && b.prepend(el('img', { src, alt: '' })));
    return b;
  }));
}

function trouble() {
  const v = state.vpn;
  if (!state.network) return 'تلویزیون به اینترنت وصل نیست';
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
  const now = [state.home, state.keys, state.realKeys, state.volume.fixed].join();
  if (now === drawnSetup) return;
  drawnSetup = now;
  const needs = [];
  if (!state.home) needs.push(need('تا بعد از هر روشن شدن همین صفحه بیاید، «کاشی» را به‌عنوان صفحه‌ی اصلی انتخاب کن.', 'انتخاب صفحه‌ی اصلی روی تلویزیون', 'home'));
  if (!state.keys) needs.push(need('برای کار کردن دکمه‌ها داخل یوتیوب و بقیه‌ی برنامه‌ها، یک بار «دکمه‌های کاشی» را روی تلویزیون روشن کن.', 'باز کردن تنظیمات روی تلویزیون', 'keys'));
  if (!state.realKeys) needs.push(el('div', { className: 'need' }, el('p', { textContent: 'اندروید این باکس ' + state.android + ' است. پیش از اندروید ۱۳ جهت‌نما در بعضی برنامه‌ها، مثل یوتیوب تلویزیون، کار نمی‌کند.' })));
  if (state.volume.fixed) needs.push(el('div', { className: 'need' }, el('p', { textContent: 'صدای این باکس ثابت است. صدا با کنترل خود تلویزیون کم و زیاد می‌شود.' })));
  $('setup').replaceChildren(...needs);
}

const toggle = (label, on, onclick) => { const b = el('button', { className: 'small', textContent: label, onclick }); b.setAttribute('aria-pressed', String(on)); return b; };

async function loadMore() {
  try {
    const [a, d] = await Promise.all([ask('apps'), ask('devices')]);
    apps = a.apps;
    drawApps();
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

async function putOnHome(a, on) {
  const rest = state.tiles.filter((t) => t.target !== a.pkg);
  if (on && rest.length >= MAX_TILES) return toast('صفحه پر است. اول یکی را بردار.');
  const used = new Set(rest.map((t) => t.color));
  const color = Math.max(0, GLAZE.findIndex((_, i) => !used.has(i)));
  const tiles = on ? [...rest, { kind: 'app', label: a.label, target: a.pkg, color }] : rest;
  if (await tell('tiles', { tiles })) { state.tiles = tiles; drawTiles(); drawApps(); }
}

$('vpnScreen').onclick = () => tell('setup', { what: 'vpn' }, 'روی تلویزیون باز شد');
$('vpnSwitch').onclick = async () => { await tell('vpn', { on: !state.vpn.wanted }); refresh(); };

/* ---------- screens ---------- */
let tab = 'home';
function go(name) {
  tab = name;
  for (const t of ['home', 'keys', 'more']) $(t).hidden = t !== name;
  for (const b of document.querySelectorAll('nav button')) b.toggleAttribute('aria-current', b.dataset.tab === name);
  if (name === 'more') loadMore();
}
document.querySelector('nav').onclick = (e) => { const b = e.target.closest('[data-tab]'); if (b) go(b.dataset.tab); };

let misses = 0;
async function refresh() {
  if (!token || document.hidden) return;
  try {
    state = await ask('state');
    misses = 0;
    drawTiles(); drawMore();
    $('moreTab').hidden = !state.owner;
    $('status').textContent = trouble();
  } catch (e) {
    if (e instanceof Refused || ++misses < 2) return;
    $('status').textContent = 'به تلویزیون وصل نیستم. گوشی باید به وای‌فای خانه وصل باشد. اگر وصل است، دوباره QR تلویزیون را اسکن کن.';
  }
  $('status').hidden = !$('status').textContent;
}

function show() {
  $('pair').hidden = !!token;
  $('app').hidden = !token;
  if (navigator.standalone === false) history.replaceState(null, '', location.pathname + (token ? '#k=' + token : ''));
  if (token) { go('home'); refresh(); }
}

// An iPhone gives a page on the home screen its own empty storage: without the key in the address
// it saves, the phone would have to pair again there, and no longer as the owner's.
const saved = /^#k=([0-9a-f]{64})$/.exec(location.hash);
if (saved && !token) localStorage.setItem('token', token = saved[1]);
const scanned = saved ? '' : latin(location.hash);
if (scanned.length === 6) {
  $('code').value = scanned;
  history.replaceState(null, '', location.pathname);
  // the QR of a box this phone is already paired with just opens it
}
show();
if (!token && scanned) $('phoneName').focus();
setInterval(refresh, 2500);
document.addEventListener('visibilitychange', refresh);
