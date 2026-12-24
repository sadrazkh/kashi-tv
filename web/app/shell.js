'use strict';
// What the app has beside the remote itself: it opens on any network and with none (sw.js), finds the
// TV with the phone's camera, and says how to stay on the phone. Loaded after app.js.

/* ---------- finding the TV ---------- */
/** Takes what a QR code or an address says. */
function take(p) {
  if (p.page) { location.href = p.page; return; }
  const same = way.box?.print === p.print;
  way.keep({ ...(same && way.box), ip: p.ip, print: p.print });
  $('code').value = p.code || ''; $('scan').hidden = true;
  // the TV this phone is already paired with has only moved to another address
  if (p.token) { keepToken(p.token); localStorage.setItem('kashi-came', p.token); } else if (!same || p.manager) keepToken(null);
  show();
  if (!token) $('phoneName').focus();
}

let eye = null;
async function lookForTv() {
  $('scanSaid').hidden = true; $('lost').hidden = true; $('app').hidden = true; $('pair').hidden = true; $('scan').hidden = false;
  $('scanStop').hidden = !token;
  const said = (text) => { $('scanSaid').textContent = text; $('scanSaid').hidden = !text; };
  try {
    eye = await navigator.mediaDevices.getUserMedia({ video: { facingMode: 'environment', width: { ideal: 1280 } } });
  } catch (e) {
    return said(e.name === 'NotAllowedError' ? 'این برنامه اجازه‌ی دوربین ندارد. در تنظیمات گوشی اجازه بده، یا با خود برنامه‌ی دوربین گوشی مربع را اسکن کن.' : 'دوربین باز نشد. با خود برنامه‌ی دوربین گوشی مربع را اسکن کن.');
  }
  const mine = eye, video = $('eye');
  video.srcObject = eye; $('finder').hidden = false; $('scanStart').hidden = true;
  await video.play().catch(() => {});
  const read = await reader(), c = document.createElement('canvas'), g = c.getContext('2d', { willReadFrequently: true });
  while (eye === mine) {
    const k = Math.min(1, 800 / Math.max(video.videoWidth, video.videoHeight, 1));
    if (video.videoWidth) {
      c.width = Math.round(video.videoWidth * k); c.height = Math.round(video.videoHeight * k);
      g.drawImage(video, 0, 0, c.width, c.height);
      const text = await read(c, g).catch(() => null), p = text && way.read(text);
      if (p) { closeEye(); return take(p); }
      if (text) said('این مربع مال کاشی نیست. روی تلویزیون «کنترل با گوشی» را بزن.');
    }
    await new Promise((r) => setTimeout(r, 120));
  }
}
function closeEye() { eye?.getTracks().forEach((t) => t.stop()); eye = null; $('eye').srcObject = null; $('finder').hidden = true; $('scanStart').hidden = false; $('scan').hidden = true; }

/** The phone's own reader where the browser lends it, else jsQR. */
async function reader() {
  if ('BarcodeDetector' in window && (await BarcodeDetector.getSupportedFormats()).includes('qr_code')) {
    const d = new BarcodeDetector({ formats: ['qr_code'] });
    return async (c) => (await d.detect(c))[0]?.rawValue;
  }
  if (!window.jsQR) await new Promise((yes, no) => document.head.append(Object.assign(document.createElement('script'), { src: 'jsqr.js', onload: yes, onerror: no })));
  return async (c, g) => jsQR(g.getImageData(0, 0, c.width, c.height).data, c.width, c.height, { inversionAttempts: 'dontInvert' })?.data;
}
$('scanStart').onclick = $('rescan').onclick = lookForTv;
$('scanStop').onclick = () => { closeEye(); show(); };

// a code without the rest of what the square says leads nowhere here: only the name is asked for
$('code').closest('label').hidden = true;
$('pairText').textContent = 'تلویزیون پیدا شد. اسم این گوشی را بنویس.';
$('pair').append(el('button', { className: 'small', textContent: 'اسکن دوباره', onclick: lookForTv }));
way.find = () => { $('pair').hidden = $('app').hidden = $('lost').hidden = true; $('scan').hidden = false; };

/* ---------- no way to the TV ---------- */
way.lost = (lost) => {
  if (lost) $('lostWhy').textContent = state?.install === 'دارد نصب می‌شود' ? 'تلویزیون دارد نسخه‌ی تازه را نصب می‌کند. یک دقیقه صبر کن.' : way.away ? 'شاید باکس خاموش است یا اینترنت ندارد.' : 'وای‌فای این گوشی باید همان وای‌فای تلویزیون باشد. اگر هست، شاید باکس خاموش است.';
  if (lost === !$('lost').hidden || !token || !$('scan').hidden) return;
  $('lost').hidden = !lost; $('app').hidden = lost;
};
$('again').onclick = async () => { $('again').disabled = true; way.keep(way.box); await refresh(); $('again').disabled = false; };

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
      if (fresh) location.reload();                            // before the hand is on it, not under it
      else if (Date.now() - asked > 3.6e6) { asked = Date.now(); r.update().catch(() => {}); }
    });
  }, () => {});
  navigator.serviceWorker.addEventListener('controllerchange', () => { fresh = had; });
}

/* ---------- the start ---------- */
/** Takes what this page's address says, if it is news. */
function arrived() {
  const p = way.read(location.href);
  // the address of an iPhone's icon stays as it was made, while the box may have moved since, or this phone been paired anew
  if (!p || p.page || (p.token && (p.token === localStorage.getItem('kashi-came') || p.token === token))) return false;
  if (token && way.box.print !== p.print && !confirm('این لینک مال تلویزیون دیگری است. به‌جای تلویزیون خودت به آن وصل شوم؟')) return false;
  take(p); return true;
}
{
  // what was last seen is there at once; the box's word follows
  try { state = token && JSON.parse(localStorage.getItem('kashi-state')); if (state) { drawTheme(); drawTiles(); } } catch { state = null; }
  if (!arrived()) show();
}
window.addEventListener('hashchange', arrived);
