'use strict';
// What the app has beside the remote itself: it opens on any network and with none (sw.js), finds a TV
// with the phone's camera, keeps several of them, brings there what another app shares, and says how to stay
// on the phone. Loaded after app.js.

/**
 * What another app shares: YouTube, «Share», and this one. The phone opens it with that in the address (manifest.json).
 * It is taken out before anything more is asked for: no server hears of it, and neither a reload nor the way back
 * brings it again. Null: opened without.
 */
const handedOver = (() => {
  const said = new URLSearchParams(location.search), all = ['shared-url', 'shared-text', 'shared-title'];
  if (!all.some((k) => said.has(k))) return null;
  history.replaceState(history.state, '', location.pathname + location.hash);
  return all.map((k) => said.get(k) || '').join('\n').trim();
})();

/* ---------- the app's own screens ---------- */
/** One of them; with null, the remote or the pairing, which are for show() to choose. */
function ownScreen(id) {
  for (const s of ['scan', 'lost', 'tvs']) $(s).hidden = s !== id;
  if (id) $('app').hidden = $('pair').hidden = true;
}
/** The page goes over to the TV that is open now: what it said last is there at once, and its live word follows. */
function goOver() {
  closeEye(); noWay = false; lay('own', false);
  try { another(way.box?.state || null); } catch { another(null); }
  drawWhich(); ownScreen(null); show();
}
/** Back from one of them to what is behind it. */
function goBack() { closeEye(); lay('own', false); ownScreen(null); if (!token) show(); else if (noWay) way.lost(true); else $('app').hidden = false; }
/** The list of TVs, and the camera behind it, lie over the remote: the phone's own back leaves them, too. */
OVER.own = (on) => { if (on) { drawTvs(); ownScreen('tvs'); } else if (!$('tvs').hidden || !$('scan').hidden) goBack(); };
/** This page's address was read: opened again later, it must not go back to that TV. An iPhone's is seen to by show(). */
const bareAddress = () => { if (!('standalone' in navigator)) history.replaceState(history.state, '', location.pathname); };

/**
 * What this phone calls a TV. The name way.js gave it, «تلویزیون» and then «تلویزیون ۲», is kept as it is and said in the phone's
 * language here; one that somebody typed is only that.
 */
const NAMELESS = 'تلویزیون';                              // fa
function tvCalled({ name }) {
  if (name === NAMELESS) return tr`تلویزیون`;
  const n = /^تلویزیون ([۰-۹]+)$/.exec(name)?.[1];
  return n ? tr`تلویزیون ${digits(latin(n))}` : name;
}

/* ---------- pairing ---------- */
/** Takes what a QR code or an address says. */
function take(p) {
  if (p.page) { location.href = p.page; return; }
  const more = way.tvs.length && !way.tvs.some((b) => b.print === p.print);
  way.take(p); $('code').value = p.code || '';
  $('pairText').textContent = p.invited ? tr`برای کنترل این تلویزیون دعوت شده‌ای. اسم این گوشی را بنویس.` : tr`تلویزیون پیدا شد. اسم این گوشی را بنویس.`;
  $('pairSaid').hidden = true; $('pairBack').hidden = !way.tvs.length;
  $('tvName').value = ''; $('tvName').placeholder = tvCalled(way.box); $('tvName').parentNode.hidden = !more;
  goOver();
  if (token) bareAddress(); else if (!$('phoneName').value) $('phoneName').focus();
}
// a code without the rest of what the square says leads nowhere here: only the name is asked for
$('code').closest('label').hidden = true;
$('pairText').after(el('div', { id: 'pairSaid', className: 'need', hidden: true }));
$('pairSaid').setAttribute('role', 'status');
$('phoneName').value = localStorage.getItem('kashi-me') || '';      // the next TV knows this phone by the same name
$('pairForm').querySelector('button').before(el('label', { hidden: true, textContent: tr`اسم این تلویزیون، اگر خواستی` }, el('input', { id: 'tvName', maxLength: 24 })));
$('pair').append(el('button', { className: 'small', textContent: tr`اسکن دوباره`, onclick: () => lookForTv() }),
  el('button', { id: 'pairBack', className: 'small', textContent: tr`برگشت`, onclick: () => openTv() }));
$('pairForm').onsubmit = async (e) => {
  e.preventDefault();
  const button = $('pairForm').querySelector('button'), code = $('code').value, { print } = way.box, name = $('tvName').value.trim(), me = $('phoneName').value;
  button.disabled = true; $('pairSaid').hidden = true;             // an invitation is good for one time only
  try {
    const { token: key } = await ask('pair', { code, name: me }, 25);
    if (way.box?.print !== print) return;
    if (name) way.rename(print, name);
    keepToken(key); localStorage.setItem('kashi-me', me); $('code').value = ''; bareAddress(); goOver();
  } catch (err) {
    if (way.box?.print !== print) return;
    const no = err instanceof Refused;
    $('pairSaid').replaceChildren(el('b', { textContent: no ? err.message : tr`تلویزیون جواب نمی‌دهد` }), el('span', { textContent: !no ? whyLost()
      : code.length > 6 ? tr`از کسی که لینک را فرستاد یکی دیگر بخواه. اگر کنار تلویزیون هستی، مربع رویش را اسکن کن.` : tr`روی تلویزیون «کنترل با گوشی» را بزن و مربع تازه را اسکن کن.` }));
    $('pairSaid').hidden = false;
  } finally { button.disabled = false; }
};

/* ---------- finding the TV ---------- */
let eye = null, looks = 0;
/** The camera in [video], and what it reads to [found], until closeEye(). Throws where there is none to open. */
async function openEye(video, opened, found) {
  closeEye();
  const mine = looks, stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: 'environment', width: { ideal: 1280 } } });
  if (mine !== looks) return stream.getTracks().forEach((t) => t.stop());          // closed while the phone still asked about it
  eye = video.srcObject = stream; opened();
  await video.play().catch(() => {});
  const read = await reader(), c = document.createElement('canvas'), g = c.getContext('2d', { willReadFrequently: true });
  while (mine === looks) {
    const k = Math.min(1, 800 / Math.max(video.videoWidth, video.videoHeight, 1));
    if (video.videoWidth) {
      c.width = Math.round(video.videoWidth * k); c.height = Math.round(video.videoHeight * k);
      g.drawImage(video, 0, 0, c.width, c.height);
      const text = await read(c, g).catch(() => null);
      if (text && mine === looks) found(text);
    }
    await new Promise((r) => setTimeout(r, 120));
  }
}
function closeEye() {
  looks++; eye?.getTracks().forEach((t) => t.stop()); eye = null;
  for (const v of document.querySelectorAll('video')) v.srcObject = null;
  $('finder').hidden = true; $('scanStart').hidden = false;
}
way.camera = (video, found) => openEye(video, () => {}, found);
way.closeCamera = closeEye;

async function lookForTv() {
  $('scanSaid').hidden = true; $('scanStop').hidden = !way.box; ownScreen('scan'); if (token) lay('own', true);
  const said = (text) => { $('scanSaid').textContent = text; $('scanSaid').hidden = !text; };
  try {
    await openEye($('eye'), () => { if ($('scan').hidden) return closeEye(); $('finder').hidden = false; $('scanStart').hidden = true; }, (text) => {
      const p = way.read(text);
      if (!p) return said(tr`این مربع مال کاشی نیست. روی تلویزیون «کنترل با گوشی» را بزن.`);
      closeEye(); take(p);
    });
  } catch (e) {
    said(e.name === 'NotAllowedError' ? tr`این برنامه اجازه‌ی دوربین ندارد. در تنظیمات گوشی اجازه بده، یا با خود برنامه‌ی دوربین گوشی مربع را اسکن کن.` : tr`دوربین باز نشد. با خود برنامه‌ی دوربین گوشی مربع را اسکن کن.`);
  }
}

/** The phone's own reader where the browser lends it, else jsQR. */
async function reader() {
  if ('BarcodeDetector' in window && (await BarcodeDetector.getSupportedFormats()).includes('qr_code')) {
    const d = new BarcodeDetector({ formats: ['qr_code'] });
    return async (c) => (await d.detect(c))[0]?.rawValue;
  }
  if (!window.jsQR) await new Promise((yes, no) => document.head.append(Object.assign(document.createElement('script'), { src: 'jsqr.js', onload: yes, onerror: no })));
  return async (c, g) => jsQR(g.getImageData(0, 0, c.width, c.height).data, c.width, c.height, { inversionAttempts: 'dontInvert' })?.data;
}
$('scanStart').onclick = $('rescan').onclick = $('tvScan').onclick = lookForTv;
$('scanStop').onclick = goBack;
// an iPhone opens every link in Safari, never in the app on its home screen
$('pasteForm').hidden = !navigator.standalone;
$('pasteForm').onsubmit = (e) => {
  e.preventDefault();
  const p = way.read($('paste').value.trim()); $('paste').value = '';
  if (p) return take(p);
  $('scanSaid').textContent = tr`این لینک مال کاشی نیست.`; $('scanSaid').hidden = false;
};

/* ---------- the TVs of this phone ---------- */
/** Opens one of them; without one named, the last. */
function openTv(print) { $('code').value = ''; way.open(print); bareAddress(); goOver(); }
function removeTv(b) {
  const ask = tr`«${tvCalled(b)}» از این گوشی برداشته شود؟ برای برگشتنش باید دوباره وصل شوی.`;
  if (!confirm(unsentTo(b.token) ? ask + ' ' + tr`پیامی که برایش هنوز نرفته هم پاک می‌شود.` : ask)) return false;
  dropMail(b.token); way.remove(b.print); way.bell.leaves(b); return true;
}
/** With one TV this only says its name; the list behind it is for who looks for it. */
function drawWhich() {
  if (!way.box) return;
  const name = tvCalled(way.box), several = way.tvs.length > 1;
  $('app').classList.toggle('several', several);
  const b = el('button', { textContent: several ? name : way.box.name === NAMELESS ? tr`متصل به تلویزیون` : tr`متصل به ${name}`, onclick: () => go('own') });
  b.setAttribute('aria-label', tr`${name}، فهرست تلویزیون‌ها`); $('which').replaceChildren(b);
}
const tvRow = (b) => { const r = el('button', { className: 'tv', onclick: () => openTv(b.print) }, el('span', { textContent: tvCalled(b) })); r.toggleAttribute('aria-current', b.print === way.box?.print); return r; };
function drawTvs(edit = false) {
  $('tvs').querySelector('.tvs').replaceChildren(...way.tvs.map((b) => {
    if (!edit) return tvRow(b);
    const own = tvCalled(b), name = el('input', { value: own, maxLength: 24, onchange: () => { name.value = name.value.trim() || own; way.rename(b.print, name.value === own ? b.name : name.value); drawWhich(); } });
    name.setAttribute('aria-label', tr`اسم این تلویزیون`);
    return el('div', { className: 'line' }, name, el('button', { textContent: tr`بردار`, onclick: () => {
      const open = b.print === way.box?.print; if (!removeTv(b)) return;
      if (open) goOver(); else drawWhich();
      if (way.box) { lay('own', true); drawTvs(true); ownScreen('tvs'); }
    } }));
  }));
  $('tvScan').hidden = $('tvBack').hidden = edit;
  $('tvEdit').textContent = edit ? tr`تمام شد` : tr`تغییر اسم یا برداشتن`; $('tvEdit').onclick = () => drawTvs(!edit);
}
$('tvBack').onclick = goBack;
// where the page has no room for the name at its top, and for who looks for it here
$('hideMore').closest('section').before(el('section', {}, el('button', { id: 'moreTvs', className: 'small', textContent: tr`تلویزیون‌های این گوشی`, onclick: () => go('own') })));
$('lostTvs').onclick = () => go('own');

/* ---------- no way to the TV ---------- */
let noWay = false, spoke = 0;
way.lost = (lost) => {
  noWay = lost; if (!lost) { spoke = Date.now(); $('code').value = ''; }         // its key is good: what the square said is of no more use
  if (!token || !$('scan').hidden || !$('tvs').hidden || (lost && (stillTurns() || stillStarts() || tape))) return;       // the hand is on something else
  if (lost) { if ($('lost').hidden) drawLost(); $('lostWhy').textContent = whyLost(); }
  else if (!$('lost').hidden) { ownScreen(null); $('app').hidden = false; }
};
/** The box puts a new version on: it says so by a code, and one that does not yet by its words for it, in either language. */
const installs = () => state?.installing ?? /^(دارد نصب می‌شود|Installing)/.test(state?.install || '');
/** A relay that is lent, and its time is over or its owner closed it (relay/customers.js). At home nothing changes. */
const LENT_OVER = {
  over: () => tr`اشتراک رله‌ی این تلویزیون تمام شده، پس از راه دور وصل نمی‌شود. از کسی که رله را ازش گرفته‌ای بخواه تمدیدش کند. در خانه مثل قبل کار می‌کند.`,
  off: () => tr`صاحب رله آن را برای این تلویزیون بسته است، پس از راه دور وصل نمی‌شود. در خانه مثل قبل کار می‌کند.`
};
/** What may be in the way, as far as a phone can tell. */
function whyLost() {
  if (turning) return tr`تلویزیون دارد با پشتیبان از نو بالا می‌آید. یکی دو دقیقه صبر کن.`;
  if (starting && !starting.late) return tr`باکس دارد از نو روشن می‌شود. یکی دو دقیقه صبر کن.`;
  if (installs()) return tr`تلویزیون دارد نسخه‌ی تازه را نصب می‌کند. یک دقیقه صبر کن.`;
  if (!navigator.onLine) return tr`این گوشی به هیچ شبکه‌ای وصل نیست. وای‌فای گوشی را روشن کن.`;
  if (way.away && way.unknown) return tr`رله می‌گوید تلویزیون این گوشی را نمی‌شناسد. اگر کسی آن را از «گوشی‌ها» برداشته، یک دعوت تازه بخواه. در خانه خودش معلوم می‌شود.`;
  if (way.away && way.over) return LENT_OVER[way.over]();
  if (way.off) return tr`باکس خاموش است یا اینترنت ندارد.` + sinceGone();
  if (way.box?.away) return tr`نه در خانه پیدایش کردم، نه از راه دور. اینترنت این گوشی را نگاه کن.`;
  if (navigator.connection?.type === 'cellular') return tr`این گوشی الان به وای‌فای وصل نیست. به وای‌فای خانه‌ی تلویزیون وصلش کن.`;
  return tr`وای‌فای این گوشی باید همان وای‌فای تلویزیون باشد. اگر هست و باکس هم روشن است، مربع روی تلویزیون را دوباره اسکن کن.`;
}
/** Since when the relay has heard nothing of it. The news that it is back comes after ten minutes, and not where somebody turned it off (docs/api.md). */
function sinceGone() {
  const at = way.goneAt; if (!at) return '';
  return ' ' + (isToday(at) ? tr`از ساعت ${clockOf(at)} خبری ازش نیست.` : tr`از ${whenWas(at)} خبری ازش نیست.`)
    + (way.box?.bell && way.bell.rings(true) && Date.now() - at > 6e5 ? ' ' + tr`اگر کسی خاموشش نکرده باشد، وقتی برگردد به این گوشی خبر می‌دهد.` : '');
}
/** The TV that is open is out of reach, or no longer takes this phone. */
function drawLost() {
  const b = way.box, bare = b.name === NAMELESS, name = tvCalled(b), others = way.tvs.filter((x) => x.print !== b.print);
  $('lostWhat').textContent = b.token ? (bare ? tr`به تلویزیون وصل نیستم` : tr`به «${name}» وصل نیستم`) : bare ? tr`این گوشی دیگر به تلویزیون وصل نیست` : tr`این گوشی دیگر به «${name}» وصل نیست`;
  $('lostWhy').textContent = b.token ? whyLost() : b.away ? tr`روی تلویزیون «کنترل با گوشی» را بزن و مربعش را اسکن کن. اگر کنارش نیستی، از کسی که گوشی‌اش وصل است لینک دعوت بخواه.` : tr`روی تلویزیون «کنترل با گوشی» را بزن و مربعش را اسکن کن.`;
  $('again').hidden = $('lostTrying').hidden = !b.token; $('lostRemove').hidden = !!b.token;
  $('others').hidden = !others.length; $('others').querySelector('.tvs').replaceChildren(...others.map(tvRow));
  ownScreen('lost');
}
way.find = () => { if (way.box) drawLost(); else { $('scanStop').hidden = true; ownScreen('scan'); } };
$('again').onclick = async () => { $('again').disabled = true; $('again').textContent = tr`دارم می‌گردم…`; way.again(); await refresh(); $('again').disabled = false; $('again').textContent = tr`دوباره امتحان کن`; };
$('lostRemove').onclick = () => { if (removeTv(way.box)) goOver(); };

/* ---------- staying on the phone ---------- */
const ios = 'standalone' in navigator, kept = navigator.standalone || matchMedia('(display-mode: standalone)').matches;
let offer = null;
function offerInstall() {
  const later = Number(localStorage.getItem('kashi-later') || 0);
  $('install').hidden = kept || Date.now() < later || !(ios || offer);
  $('installIos').hidden = !ios; $('installGo').hidden = $('installShare').hidden = !offer;
}
window.addEventListener('beforeinstallprompt', (e) => { e.preventDefault(); offer = e; offerInstall(); });
window.addEventListener('appinstalled', () => { offer = null; $('install').hidden = true; });
$('installGo').onclick = async () => { await offer?.prompt(); offer = null; offerInstall(); };
$('installLater').onclick = () => { localStorage.setItem('kashi-later', Date.now() + 7 * 864e5); offerInstall(); };
offerInstall();
// With a manifest an iPhone would open its icon without this phone's key. One with the key in it is no way out: Safari reads a page's manifest
// once, right after it has opened, and who comes by the TV's square has only its one-time code in the address then (tried on iOS 26.2).
if (!ios) document.head.append(Object.assign(document.createElement('link'), { rel: 'manifest', href: 'manifest.json' }));

/* ---------- opening always, and the newest version ---------- */
if ('serviceWorker' in navigator) {
  const had = !!navigator.serviceWorker.controller; let fresh = false, asked = Date.now();
  navigator.serviceWorker.register('sw.js').then((r) => {
    document.addEventListener('visibilitychange', () => {
      if (document.hidden) return;
      if (fresh && !unsaved()) location.reload();             // before the hand is on it, not under it; nor in the middle of a film it sends
      else if (Date.now() - asked > 3.6e6) { asked = Date.now(); r.update().catch(() => {}); }
    });
  }, () => {});
  navigator.serviceWorker.addEventListener('controllerchange', () => { fresh = had; });
}

/* ---------- what another app shares, on the TV ---------- */
/** The first web address in a text from outside. One inside something else, as in javascript:…, is none. */
function addressIn(text) {
  const [, found = ''] = /(?:^|\s)[^\w\s]*(https?:\/\/[^\s<>"«»]+)/i.exec(text) || [];
  const link = found.replace(found.includes('(') ? /[.,:;!?…،؛؟'’]+$/ : /[.,:;!?…،؛؟'’)\]]+$/, '');
  try { return new URL(link) && link; } catch { return ''; }
}
/** It goes to the TV that is open now, once that answers, and to no other. What takes longer is dropped: nothing plays when nobody expects it any more. */
let bringing = false; UNSAVED.push(() => bringing);
async function bringOver(text) {
  const link = addressIn(text), asked = token, since = Date.now(), late = () => Date.now() - since > 30000;
  if (!link) return toast(tr`در چیزی که فرستادی لینکی پیدا نکردم. خود ویدیو یا صفحه را از همان برنامه بفرست.`, 8);
  if (!way.tvs.length) return toast(tr`این گوشی هنوز به تلویزیونی وصل نیست. اول وصلش کن، بعد دوباره بفرست.`, 8);
  const several = way.tvs.length > 1, name = tvCalled(way.box);
  toast(several ? tr`به «${name}» که وصل شدم، می‌فرستمش` : tr`به تلویزیون که وصل شدم، می‌فرستمش`, 40);
  bringing = true; while (asked && token === asked && spoke < since && !late()) await nap(200);
  bringing = false; $('toast').hidden = true;
  if (!asked || token !== asked || spoke < since || late()) return toast(several ? tr`به «${name}» نرسیدم و نفرستادمش. وقتی وصل شد، دوباره بفرست.` : tr`به تلویزیون نرسیدم و نفرستادمش. وقتی وصل شد، دوباره بفرست.`, 8);
  if (typeof playLink === 'function' && await playLink(text)) return;
  // a link that somebody sends can open the app just so: a video does no harm, any page there is asks first
  if (!confirm(tr`${quoted(new URL(link).hostname)} روی تلویزیون باز شود؟`)) return;
  tell('link', { url: link }, several ? tr`روی «${name}» باز شد` : tr`روی تلویزیون باز شد`);
}

/* ---------- a news that was tapped (sw.js) ---------- */
/** Where the news of messages and calls lead; all else is «مراقبت». */
const NEWS_AT = { call: 'home', seen: 'sayPage', missed: 'sayPage' };
/** [tv]: the first digits of the certificate of the one it tells of. One that is no more on this phone opens nothing but the app. */
function tapped(tv, what) {
  const b = /^[0-9a-f]{8}$/.test(tv) && way.tvs.find((x) => x.print.startsWith(tv));
  if (!b || !b.token) return;
  if (b.print !== way.box?.print) openTv(b.print); else if (!$('tvs').hidden || !$('scan').hidden) goBack();
  toNews(Object.hasOwn(NEWS_AT, what) ? NEWS_AT[what] : 'carePage');
}
navigator.serviceWorker?.addEventListener('message', (e) => { if (e.data?.news) tapped(e.data.news, String(e.data.what || '')); });

/* ---------- the start ---------- */
/** Takes what this page's address says, if it is news. */
function arrived() {
  const [, tv, what = ''] = /#care=(\w+)(?:&(\w+))?$/.exec(location.href) || [];
  if (tv) { history.replaceState(history.state, '', location.pathname); if ($('app').hidden && $('lost').hidden) goOver(); tapped(tv, what); return true; }
  const p = way.read(location.href);
  if (!p || p.page || (p.token && !way.news(p.token))) return false;
  take(p); return true;
}
if (!arrived()) goOver();
if (handedOver !== null) bringOver(handedOver);
window.addEventListener('hashchange', arrived);
// another tab of the app paired this TV anew, or took it off the phone
window.addEventListener('storage', (e) => { if (e.key !== 'kashi-tvs' || !token || way.token === token) return; if (!way.box) way.open(way.tvs[0]?.print || null); goOver(); });
