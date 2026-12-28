'use strict';
// What the app has beside the remote itself: it opens on any network and with none (sw.js), finds a TV
// with the phone's camera, keeps several of them, and says how to stay on the phone. Loaded after app.js.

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

/* ---------- pairing ---------- */
/** Takes what a QR code or an address says. */
function take(p) {
  if (p.page) { location.href = p.page; return; }
  const more = way.tvs.length && !way.tvs.some((b) => b.print === p.print);
  way.take(p); $('code').value = p.code || '';
  $('pairText').textContent = p.invited ? 'برای کنترل این تلویزیون دعوت شده‌ای. اسم این گوشی را بنویس.' : 'تلویزیون پیدا شد. اسم این گوشی را بنویس.';
  $('pairSaid').hidden = true; $('pairBack').hidden = !way.tvs.length;
  $('tvName').value = ''; $('tvName').placeholder = way.box.name; $('tvName').parentNode.hidden = !more;
  goOver();
  if (token) bareAddress(); else if (!$('phoneName').value) $('phoneName').focus();
}
// a code without the rest of what the square says leads nowhere here: only the name is asked for
$('code').closest('label').hidden = true;
$('pairText').after(el('div', { id: 'pairSaid', className: 'need', hidden: true }));
$('pairSaid').setAttribute('role', 'status');
$('phoneName').value = localStorage.getItem('kashi-me') || '';      // the next TV knows this phone by the same name
$('pairForm').querySelector('button').before(el('label', { hidden: true, textContent: 'اسم این تلویزیون، اگر خواستی' }, el('input', { id: 'tvName', maxLength: 24 })));
$('pair').append(el('button', { className: 'small', textContent: 'اسکن دوباره', onclick: () => lookForTv() }),
  el('button', { id: 'pairBack', className: 'small', textContent: 'برگشت', onclick: () => openTv() }));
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
    $('pairSaid').replaceChildren(el('b', { textContent: no ? err.message : 'تلویزیون جواب نمی‌دهد' }), el('span', { textContent: !no ? whyLost()
      : code.length > 6 ? 'از کسی که لینک را فرستاد یکی دیگر بخواه. اگر کنار تلویزیون هستی، مربع رویش را اسکن کن.' : 'روی تلویزیون «کنترل با گوشی» را بزن و مربع تازه را اسکن کن.' }));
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
      if (!p) return said('این مربع مال کاشی نیست. روی تلویزیون «کنترل با گوشی» را بزن.');
      closeEye(); take(p);
    });
  } catch (e) {
    said(e.name === 'NotAllowedError' ? 'این برنامه اجازه‌ی دوربین ندارد. در تنظیمات گوشی اجازه بده، یا با خود برنامه‌ی دوربین گوشی مربع را اسکن کن.' : 'دوربین باز نشد. با خود برنامه‌ی دوربین گوشی مربع را اسکن کن.');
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
  $('scanSaid').textContent = 'این لینک مال کاشی نیست.'; $('scanSaid').hidden = false;
};

/* ---------- the TVs of this phone ---------- */
/** Opens one of them; without one named, the last. */
function openTv(print) { $('code').value = ''; way.open(print); bareAddress(); goOver(); }
function removeTv(b) {
  if (!confirm(`«${b.name}» از این گوشی برداشته شود؟ برای برگشتنش باید دوباره وصل شوی.`)) return false;
  way.remove(b.print); return true;
}
/** With one TV this only says its name; the list behind it is for who looks for it. */
function drawWhich() {
  if (!way.box) return;
  const { name } = way.box, several = way.tvs.length > 1;
  $('app').classList.toggle('several', several);
  const b = el('button', { textContent: several ? name : 'متصل به ' + name, onclick: () => go('own') });
  b.setAttribute('aria-label', name + '، فهرست تلویزیون‌ها'); $('which').replaceChildren(b);
}
const tvRow = (b) => { const r = el('button', { className: 'tv', onclick: () => openTv(b.print) }, el('span', { textContent: b.name })); r.toggleAttribute('aria-current', b.print === way.box?.print); return r; };
function drawTvs(edit = false) {
  $('tvs').querySelector('.tvs').replaceChildren(...way.tvs.map((b) => {
    if (!edit) return tvRow(b);
    const name = el('input', { value: b.name, maxLength: 24, onchange: () => { name.value = name.value.trim() || b.name; way.rename(b.print, name.value); drawWhich(); } });
    name.setAttribute('aria-label', 'اسم این تلویزیون');
    return el('div', { className: 'line' }, name, el('button', { textContent: 'بردار', onclick: () => {
      const open = b.print === way.box?.print; if (!removeTv(b)) return;
      if (open) goOver(); else drawWhich();
      if (way.box) { lay('own', true); drawTvs(true); ownScreen('tvs'); }
    } }));
  }));
  $('tvScan').hidden = $('tvBack').hidden = edit;
  $('tvEdit').textContent = edit ? 'تمام شد' : 'تغییر اسم یا برداشتن'; $('tvEdit').onclick = () => drawTvs(!edit);
}
$('tvBack').onclick = goBack;
// where the page has no room for the name at its top, and for who looks for it here
$('hideMore').closest('section').before(el('section', {}, el('button', { id: 'moreTvs', className: 'small', textContent: 'تلویزیون‌های این گوشی', onclick: () => go('own') })));
$('lostTvs').onclick = () => go('own');

/* ---------- no way to the TV ---------- */
let noWay = false;
way.lost = (lost) => {
  noWay = lost; if (!lost) $('code').value = '';                      // its key is good: what the square said is of no more use
  if (!token || !$('scan').hidden || !$('tvs').hidden || (lost && stillTurns())) return;       // the hand is on something else
  if (lost) { if ($('lost').hidden) drawLost(); $('lostWhy').textContent = whyLost(); }
  else if (!$('lost').hidden) { ownScreen(null); $('app').hidden = false; }
};
/** What may be in the way, as far as a phone can tell. */
function whyLost() {
  if (turning) return 'تلویزیون دارد با پشتیبان از نو بالا می‌آید. یکی دو دقیقه صبر کن.';
  if (state?.install === 'دارد نصب می‌شود') return 'تلویزیون دارد نسخه‌ی تازه را نصب می‌کند. یک دقیقه صبر کن.';
  if (!navigator.onLine) return 'این گوشی به هیچ شبکه‌ای وصل نیست. وای‌فای گوشی را روشن کن.';
  if (way.off) return 'باکس خاموش است یا اینترنت ندارد.';
  if (way.box?.away) return 'نه در خانه پیدایش کردم، نه از راه دور. اینترنت این گوشی را نگاه کن.';
  if (navigator.connection?.type === 'cellular') return 'این گوشی الان به وای‌فای وصل نیست. به وای‌فای خانه‌ی تلویزیون وصلش کن.';
  return 'وای‌فای این گوشی باید همان وای‌فای تلویزیون باشد. اگر هست و باکس هم روشن است، مربع روی تلویزیون را دوباره اسکن کن.';
}
/** The TV that is open is out of reach, or no longer takes this phone. */
function drawLost() {
  const b = way.box, name = b.name === 'تلویزیون' ? b.name : `«${b.name}»`, others = way.tvs.filter((x) => x.print !== b.print);
  $('lostWhat').textContent = b.token ? `به ${name} وصل نیستم` : `این گوشی دیگر به ${name} وصل نیست`;
  $('lostWhy').textContent = b.token ? whyLost() : 'روی تلویزیون «کنترل با گوشی» را بزن و مربعش را اسکن کن.' + (b.away ? ' اگر کنارش نیستی، از کسی که گوشی‌اش وصل است لینک دعوت بخواه.' : '');
  $('again').hidden = $('lostTrying').hidden = !b.token; $('lostRemove').hidden = !!b.token;
  $('others').hidden = !others.length; $('others').querySelector('.tvs').replaceChildren(...others.map(tvRow));
  ownScreen('lost');
}
way.find = () => { if (way.box) drawLost(); else { $('scanStop').hidden = true; ownScreen('scan'); } };
$('again').onclick = async () => { $('again').disabled = true; $('again').textContent = 'دارم می‌گردم…'; way.again(); await refresh(); $('again').disabled = false; $('again').textContent = 'دوباره امتحان کن'; };
$('lostRemove').onclick = () => { if (removeTv(way.box)) goOver(); };

/* ---------- staying on the phone ---------- */
const ios = 'standalone' in navigator, kept = navigator.standalone || matchMedia('(display-mode: standalone)').matches;
let offer = null;
function offerInstall() {
  const later = Number(localStorage.getItem('kashi-later') || 0);
  $('install').hidden = kept || Date.now() < later || !(ios || offer);
  $('installIos').hidden = !ios; $('installGo').hidden = !offer;
}
window.addEventListener('beforeinstallprompt', (e) => { e.preventDefault(); offer = e; offerInstall(); });
window.addEventListener('appinstalled', () => { offer = null; $('install').hidden = true; });
$('installGo').onclick = async () => { await offer?.prompt(); offer = null; offerInstall(); };
$('installLater').onclick = () => { localStorage.setItem('kashi-later', Date.now() + 7 * 864e5); offerInstall(); };
offerInstall();
// with a manifest an iPhone would open its icon at the bare address, without this phone's key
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

/* ---------- the start ---------- */
/** Takes what this page's address says, if it is news. */
function arrived() {
  const p = way.read(location.href);
  if (!p || p.page || (p.token && !way.news(p.token))) return false;
  take(p); return true;
}
if (!arrived()) goOver();
window.addEventListener('hashchange', arrived);
// another tab of the app paired this TV anew, or took it off the phone
window.addEventListener('storage', (e) => { if (e.key !== 'kashi-tvs' || !token || way.token === token) return; if (!way.box) way.open(way.tvs[0]?.print || null); goOver(); });
