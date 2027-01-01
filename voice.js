'use strict';
// Voice and video messages for the TV (docs/api.md, «پیام صوتی و تصویری»): recorded here, sent in pieces, and what became of each.
// It stands on app.js, films.js, live.js, carry.js, files.js and care.js. The box never gives one back: what is seen or heard here
// before it goes is this phone's own.

/** An older box has no place for them. */
const hasVoice = () => typeof state?.voice === 'number';
/** Seconds of one, at most: then it ends by itself. */
const LONGEST = { sound: 180, video: 60 };
/** The page of the box itself is plain http, and a browser gives such a page neither microphone nor camera. */
const records = () => !!navigator.mediaDevices?.getUserMedia && !!window.MediaRecorder;
Object.assign(ICONS, {
  mic: '<rect x="9" y="3" width="6" height="11" rx="3"/><path d="M5.500 11.500a6.500 6.500 0 0 0 13 0M12 18v3.500"/>', cam: '<rect x="3" y="6.500" width="12.500" height="11" rx="2.500"/><path d="M15.500 10.500l5.500-3v9l-5.500-3"/>',
  note: '<path d="M4 4.500h16v12h-9.500L6 20.500v-4H4zM8 9h8M8 12.500h5"/>', other_way: '<path d="M4 10a8 8 0 0 1 14.500-2.500M20 4v4.500h-4.500M20 14a8 8 0 0 1-14.500 2.500M4 20v-4.500h4.500"/>', rec: '<circle cx="12" cy="12" r="9" fill="currentColor"/>'
});
/** Recorded or picked and not sent yet, by the key of the TV it is for: { kind, blob, seconds, poster, from }. [from]: the field it was picked in. */
const drafts = new Map();
/** On their way, the newest first: { key, token, kind, file, seconds, got, id, lost, said, asked, at, stop, bin, goes }. [said]: why it did not go; it waits for a tap then. [bin]: it is being taken back. [goes]: its sending. */
let parcels = [], parcelNo = 0;
/** The last word of GET voice, with how far the box's clock is from this phone's in it; and of which state that was. */
const SOME_MAIL = 3;
let mail = null, mailOf = '', askingMail = false, askedMail = 0, allMail = false;
/**
 * What is open for recording: { kind, token, step, facing, several, stream, asks, rec, parts, began, seconds, poster, said, note }. [step]: ready;
 * wait: the phone is being asked; on: it records; ends; done: it can be heard and sent; no: it did not work, and [said] says why.
 */
let tape = null, tapeKind = 'sound', tapeFrom = null;
UNSAVED.push(() => !!tape || drafts.size > 0 || parcels.length > 0);
window.addEventListener('beforeunload', (e) => { if (tape?.step === 'on' || drafts.size || parcels.length) e.preventDefault(); });

/* ---------- recording ---------- */
/**
 * What the phone writes it in. An iPhone's own chips write mp4, and webm only in its newest versions and by hard work. Everywhere else webm is
 * what has been written the longest, and it takes a phone that is turned on its side in the middle.
 */
function writes(kind) {
  const webm = { sound: ['audio/webm;codecs=opus', 'audio/webm'], video: ['video/webm;codecs=vp8,opus', 'video/webm'] }[kind], mp4 = { sound: ['audio/mp4;codecs=mp4a.40.2', 'audio/mp4'], video: ['video/mp4;codecs=avc1.42E01F,mp4a.40.2', 'video/mp4'] }[kind];
  return ('standalone' in navigator ? [...mp4, ...webm] : [...webm, ...mp4]).find((t) => MediaRecorder.isTypeSupported(t)) || '';
}
/** Microphone and camera are let go of. What was still being asked for is not taken any more. */
function shutEar(t) { t.asks++; t.stream?.getTracks().forEach((x) => x.stop()); t.stream = null; if (tape === t) $('tapeEye').srcObject = null; }
const CUT = tr`ضبط قطع شد. تا همین‌جایش هست.`;
/** Whatever is going on ends here: the page is out of sight, or closed. What was recorded so far is kept. */
function hush() {
  const t = tape; if (!t) return;
  shown?.p.pause();
  if (t.step === 'on') return endTaking(CUT);
  shutEar(t); if (t.step === 'wait') { t.step = 'ready'; drawTape(); }
}
/** Opens them for [t]. False: it was closed meanwhile, or the phone said no. */
async function openEar(t) {
  shutEar(t); const mine = t.asks, ears = { echoCancellation: true, noiseSuppression: true, autoGainControl: true };
  t.step = 'wait'; t.said = ''; drawTape();
  try {
    const stream = await navigator.mediaDevices.getUserMedia(t.kind === 'sound' ? { audio: ears } : { audio: ears, video: { facingMode: t.facing, width: { ideal: 1280 }, height: { ideal: 720 }, frameRate: { ideal: 30 } } });
    if (tape !== t || mine !== t.asks || document.hidden) { stream.getTracks().forEach((x) => x.stop()); if (tape === t && mine === t.asks) hush(); return false; }
    t.stream = stream; t.step = 'ready';
    // a call comes in, or another app takes it: this page has no other word of that. An iPhone only makes it deaf, and would record nothing
    for (const x of stream.getTracks()) x.addEventListener('mute', async () => { await nap(700); if (x.muted && t.stream === stream && tape === t && t.step === 'on') endTaking(CUT); });
    for (const x of stream.getTracks()) x.addEventListener('ended', () => { if (t.stream !== stream || tape !== t) return; if (t.step === 'on') return endTaking(CUT); shutEar(t); t.step = 'no'; t.said = cannot(t.kind, 'NotReadableError'); drawTape(); });
    if (t.kind === 'video') {
      $('tapeEye').srcObject = stream; $('tapeEye').play().catch(() => {});
      navigator.mediaDevices.enumerateDevices().then((all) => { t.several = all.filter((x) => x.kind === 'videoinput').length > 1; if (tape === t) drawTape(); }).catch(() => {});
    }
    drawTape(); return true;
  } catch (e) { if (tape === t && mine === t.asks) { t.step = 'no'; t.said = cannot(t.kind, e.name); drawTape(); } return false; }
}
/** Why it did not open, and what helps. */
function cannot(kind, name) {
  const sound = kind === 'sound';
  if (name === 'NotAllowedError' || name === 'SecurityError') return sound ? tr`گوشی اجازه‌ی میکروفون نداد. در تنظیمات گوشی، میکروفون را برای این برنامه روشن کن و دوباره بزن.` : tr`گوشی اجازه‌ی دوربین و میکروفون نداد. در تنظیمات گوشی، هر دو را برای این برنامه روشن کن و دوباره بزن.`;
  if (name === 'NotFoundError') return sound ? tr`میکروفونی پیدا نشد. اگر هدفون یا سیمی به گوشی وصل است، جدایش کن و دوباره بزن.` : tr`دوربین یا میکروفون پیدا نشد. می‌توانی یک ویدیوی آماده از گالری بفرستی.`;
  if (name === 'NotReadableError') return sound ? tr`برنامه‌ی دیگری میکروفون را گرفته، شاید یک تماس. آن را ببند و دوباره بزن.` : tr`برنامه‌ی دیگری دوربین یا میکروفون را گرفته، شاید یک تماس. آن را ببند و دوباره بزن.`;
  return sound ? tr`میکروفون باز نشد. کمی بعد دوباره بزن.` : tr`دوربین باز نشد. کمی بعد دوباره بزن.`;
}
async function startTaking() {
  const t = tape; if (!t || (!t.stream && !await openEar(t))) return;
  const type = writes(t.kind), stream = t.stream, deaf = () => stream.getAudioTracks().some((x) => x.muted);
  // in the middle of a call an iPhone gives a microphone that hears nothing
  if (deaf()) {
    t.step = 'wait'; drawTape(); for (let i = 0; i < 10 && deaf(); i++) await nap(100);
    if (tape !== t || t.stream !== stream) return;
    if (deaf()) { shutEar(t); t.step = 'no'; t.said = cannot(t.kind, 'NotReadableError'); return drawTape(); }
  }
  try {
    t.rec = new MediaRecorder(stream, { ...(type && { mimeType: type }), audioBitsPerSecond: 64000, ...(t.kind === 'video' && { videoBitsPerSecond: 1500000 }) });
    t.parts = []; t.type = type;
    t.rec.ondataavailable = (e) => { if (e.data.size) t.parts.push(e.data); };
    t.rec.onstop = () => { endTaking(CUT); keepTape(t); }; t.rec.onerror = () => endTaking(CUT);
    // a second at a time: should the phone never give the end of it, there is the rest
    t.rec.start(1000);
  } catch { shutEar(t); t.step = 'no'; t.said = cannot(t.kind, ''); return drawTape(); }
  t.step = 'on'; t.said = t.note = ''; t.began = performance.now(); clearInterval(t.tick); t.tick = setInterval(() => tick(t), 200); stayOn(); drawTape();
}
function tick(t) {
  const s = (performance.now() - t.began) / 1000;
  if (t.step !== 'on') return clearInterval(t.tick);
  if (s >= LONGEST[t.kind]) return endTaking(tr`${about(LONGEST[t.kind] * 1000)} پر شد و خودش تمام شد.`);
  if (tape === t) { sayIn($('tapeTime'), timeIn(s * 1000)); if (s > LONGEST[t.kind] - 10) sayIn($('tapeHint'), tr`چند ثانیه‌ی دیگر خودش تمام می‌شود.`); }
}
/** The recording is over; the file comes a moment later, to keepTape(). [note]: why, where nobody pressed. */
function endTaking(note = '') {
  const t = tape; if (t?.step !== 'on') return;
  t.step = 'ends'; t.seconds = (performance.now() - t.began) / 1000; t.note = note; clearInterval(t.tick);
  if (t.kind === 'video') t.poster = stillOf($('tapeEye'));
  try { t.rec.stop(); } catch { /* it stopped by itself */ }
  shutEar(t); stayOn(); drawTape(); setTimeout(() => keepTape(t), 3000);
}
/** What the camera sees now: an iPhone shows a video black until it plays. */
function stillOf(v) {
  if (!v.videoWidth) return '';
  const k = Math.min(1, 640 / Math.max(v.videoWidth, v.videoHeight)), c = el('canvas', { width: Math.round(v.videoWidth * k), height: Math.round(v.videoHeight * k) });
  c.getContext('2d').drawImage(v, 0, 0, c.width, c.height); return c.toDataURL('image/jpeg', .7);
}
async function keepTape(t) {
  if (t.step !== 'ends') return;
  t.step = 'taken'; const blob = new Blob(t.parts, { type: (t.rec.mimeType || t.type).split(';')[0] });
  if (t.seconds >= 1 && blob.size) {
    drafts.set(t.token, { kind: t.kind, blob, seconds: Math.round(t.seconds), poster: t.poster || '', from: '' }); drawVoice();
    if (tape === t) { t.step = 'done'; drawTape(); } else if (token === t.token) toast(tr`ضبطت این‌جاست و هنوز نرفته.`, 5);
  } else if (tape === t && t.seconds >= 2) { t.step = 'no'; t.said = cannot(t.kind, 'NotReadableError'); drawTape();       // all that time, and the phone gave nothing
  } else if (tape === t) {
    // a finger that was too quick
    t.step = 'ready'; if (t.kind === 'video' && !document.hidden && !await openEar(t)) return;
    if (tape === t) { t.said = tr`خیلی کوتاه بود. دکمه را بزن، حرف بزن و آخرش دوباره بزن.`; drawTape(); }
  }
}

/* ---------- the sheet ---------- */
/** One of what lies over a page (OVER in app.js), as the sheet of now.js. Closed in any way, nothing recorded is lost: it waits on the page. */
OVER.tape = (open) => {
  $('tapeOver').hidden = !open;
  for (const n of $('app').children) if (n.id !== 'tapeOver') n.inert = open;
  if (open) {
    const d = drafts.get(token); tapeFrom = document.activeElement;
    tape = { kind: d?.kind || tapeKind, token, step: d ? 'done' : records() ? 'ready' : 'no', facing: 'user', several: false, stream: null, asks: 0, said: d || records() ? '' : NOT_HERE, note: '' };
    drawTape(); $('tape').scrollTop = 0; $('tape').focus({ preventScroll: true });
    if (tape.step === 'ready' && tape.kind === 'video') openEar(tape);
  } else {
    hush(); hideShown(); tape = null; drawVoice();
    (tapeFrom?.offsetParent ? tapeFrom : $('voiceDraft').hidden ? $('voiceName') : $('draftOpen')).focus({ preventScroll: true }); tapeFrom = null;
  }
};
const NOT_HERE = tr`ضبط صدا فقط در برنامه‌ی کاشی می‌شود، نه در این صفحه.`;
const shutTape = () => { if (tape) back(); };
/** Without the way back through the pages: the phone goes over to another TV, or has none any more. */
function dropTape() { if (tape) { lay('tape', false); OVER.tape(false); } }
function openTape(kind) { tapeKind = kind; $('voiceSaid').hidden = true; go('tape'); }
function drawTape() {
  const t = tape; if (!t) return;
  const sound = t.kind === 'sound', { step } = t, d = step === 'done' ? drafts.get(t.token) : null, is = (...s) => s.includes(step);
  $('tape').dataset.step = step; $('tape').dataset.kind = t.kind;
  sayIn($('tapeName'), sound ? tr`با صدای خودت` : tr`با ویدیو`);
  $('tapeSaid').hidden = !t.said; sayIn($('tapeSaid'), t.said);
  $('tapeView').hidden = sound || step === 'no'; $('tapeEye').hidden = !!d; $('tapeEye').classList.toggle('mirror', t.facing === 'user');
  if (d) showTape(d); else hideShown();
  $('tapeTime').hidden = is('no'); if (!is('on', 'ends')) d ? drawTapeTime() : sayIn($('tapeTime'), timeIn(0));
  const long = about(LONGEST[t.kind] * 1000);
  sayIn($('tapeHint'), step === 'no' ? '' : step === 'wait' ? tr`اگر گوشی اجازه خواست، قبول کن.` : step === 'on' ? tr`دارد ضبط می‌شود. آخرش دکمه را بزن.` : step === 'ends' ? tr`چند لحظه صبر کن…`
    : d ? [t.note, shown?.deaf ? tr`این گوشی نمی‌تواند پخشش کند، ولی می‌شود فرستاد.` : sound ? tr`یک بار گوشش کن، بعد بفرست.` : tr`یک بار ببینش، بعد بفرست.`].filter(Boolean).join(' ') : tr`دکمه را بزن و حرف بزن. تا ${long} می‌شود.`);
  $('tapeGo').hidden = !!d || !records(); $('tapeGo').disabled = is('wait', 'ends');
  if ($('tapeGo').dataset.is !== step) { $('tapeGo').dataset.is = step; $('tapeGo').replaceChildren(drawing(is('on', 'ends') ? 'stop' : is('no') ? 'again' : sound ? 'mic' : 'rec'), el('span', { textContent: is('on', 'ends') ? tr`تمام شد` : is('no') ? tr`دوباره امتحان کن` : tr`شروع کن` })); }
  $('tapeTurn').hidden = sound || step !== 'ready' || !t.several || !t.stream;
  $('tapePhone').hidden = sound || step !== 'no'; $('tapeGallery').hidden = sound || !is('ready', 'wait', 'no');
  $('tapeOld').hidden = is('on', 'ends', 'done') || !drafts.has(t.token);
  $('tapePlay').hidden = !d || !!shown?.deaf; $('tapeSend').hidden = $('tapeAnew').hidden = !d; drawPlay();
  if (d) sayIn($('tapeAnew'), d.from && d.from !== 'voiceCam' ? tr`یکی دیگر` : tr`از نو`);
  // the button under a finger or a keyboard may have gone: what takes its place is next
  const at = document.activeElement; if ($('tape').contains(at) ? !at.offsetParent || at.disabled : at === document.body) (d ? ($('tapePlay').hidden ? $('tapeSend') : $('tapePlay')) : $('tapeGo').disabled || $('tapeGo').hidden ? $('tape') : $('tapeGo')).focus({ preventScroll: true });
}
$('voiceSound').onclick = () => openTape('sound');
$('voiceVideo').onclick = () => (records() ? openTape('video') : $('voiceCam').click());
$('tapeShut').onclick = shutTape;
$('tapeOver').onclick = (e) => { if (e.target === $('tapeOver') && tape?.step !== 'on') shutTape(); };
$('tapeOver').onkeydown = (e) => { if (e.key === 'Escape') shutTape(); };
// the second tap of a hand that taps twice ends nothing
$('tapeGo').onclick = () => { if (tape?.step === 'on') { if (performance.now() - tape.began > 700) endTaking(); } else startTaking(); };
$('tapeTurn').onclick = async () => { const t = tape; t.facing = t.facing === 'user' ? 'environment' : 'user'; await openEar(t); };
/** The recording before stays until there is another: a tap here loses nothing. */
$('tapeAnew').onclick = () => {
  const t = tape, d = drafts.get(token); if (d?.from) return $(d.from).click();
  t.step = 'ready'; t.note = ''; drawTape(); if (t.kind === 'video') openEar(t);
};
$('tapeOld').onclick = () => { const t = tape; shutEar(t); t.kind = drafts.get(t.token).kind; t.step = 'done'; t.said = t.note = ''; drawTape(); };

document.addEventListener('visibilitychange', () => {
  if (document.hidden) return hush();
  if (tape?.kind === 'video' && tape.step === 'ready' && !tape.stream) openEar(tape);
  stayOn();
});
window.addEventListener('pagehide', hush);
/** The phone would sleep in the middle of it, and with the page out of sight the recording ends. A page on plain http is not given this. */
let voiceLock = null;
function stayOn() {
  const on = () => tape?.step === 'on' || parcels.some((p) => p.token === token && !p.said && !p.bin);
  if (!on()) { voiceLock?.release().catch(() => {}); voiceLock = null; } else if ((!voiceLock || voiceLock.released) && !document.hidden) navigator.wakeLock?.request('screen').then((l) => { if (on() && (!voiceLock || voiceLock.released)) voiceLock = l; else l.release(); }).catch(() => {});
}

/* ---------- heard and seen before it goes ---------- */
/** { d, p, url, deaf }: the draft that is shown, what plays it, and whether this phone cannot. */
let shown = null;
function showTape(d) {
  if (shown?.d === d) return;
  hideShown();
  const url = URL.createObjectURL(d.blob), p = el(d.kind === 'sound' ? 'audio' : 'video', { src: url + (d.from ? '#t=0.1' : ''), preload: 'auto', playsInline: true, onclick: playTape }), mine = shown = { d, p, url, deaf: false };
  if (d.poster) p.poster = d.poster;
  p.onplay = p.onpause = p.onended = () => { drawPlay(); drawTapeTime(); }; p.ontimeupdate = drawTapeTime;
  p.onloadedmetadata = () => { if (d.from && Number.isFinite(p.duration)) d.seconds = Math.round(p.duration); d.known = true; if (shown === mine) drawTapeTime(); };
  p.onerror = () => { d.known = true; if (shown === mine) { mine.deaf = true; drawTape(); } };
  (d.kind === 'sound' ? $('tape') : $('tapeView')).append(p);
}
function hideShown() { if (!shown) return; const { p, url } = shown; shown = null; p.onerror = p.onpause = null; p.pause(); p.remove(); p.removeAttribute('src'); URL.revokeObjectURL(url); }
function playTape() { const p = shown?.p; if (!p) return; if (p.paused || p.ended) { shutEar(tape); p.play().catch(() => {}); } else p.pause(); }
$('tapePlay').onclick = playTape;
function drawPlay() {
  const plays = !!shown && !shown.p.paused && !shown.p.ended, is = `${plays} ${shown?.d.kind}`; if (!shown || $('tapePlay').dataset.is === is) return;
  $('tapePlay').dataset.is = is; $('tapePlay').replaceChildren(drawing(plays ? 'pause' : 'play'), el('span', { textContent: plays ? tr`نگه‌دار` : shown.d.kind === 'sound' ? tr`گوش کن` : tr`ببین` }));
}
/** How long it is, and while it plays where in it. What Chrome records does not say its own length. */
function drawTapeTime() {
  if (!shown || tape?.step !== 'done') return;
  const { p, d } = shown, long = d.seconds ? timeIn(d.seconds * 1000) : ''; sayIn($('tapeTime'), p.paused || p.ended || p.currentTime < .2 ? long : [timeIn(p.currentTime * 1000), long].filter(Boolean).join(' / '));
}

/* ---------- one that is there already ---------- */
/** The way this phone goes now may be too small for what the box would take. */
function tooLarge(file) {
  if (!canSend() && file.size > BY_RELAY) return tr`این گوشی الان از راه رله وصل است و از آن فقط فایل تا ${size(BY_RELAY)} رد می‌شود.`;
  return mail && file.size > mail.most ? tr`این ${size(file.size)} است و تا ${size(mail.most)} می‌شود. در گالری گوشی کوتاهش کن، یا یکی دیگر انتخاب کن.` : '';
}
for (const id of ['voiceCam', 'voiceGal', 'voiceEar']) {
  const kind = id === 'voiceEar' ? 'sound' : 'video';
  $(id).onchange = async () => {
    const file = $(id).files[0], asked = token; $(id).value = ''; if (!file) return;
    if (!mail) await askMail(); if (asked !== token) return;
    const wrong = !file.size ? tr`این فایل خالی است. یکی دیگر انتخاب کن.` : tooLarge(file), say = tape ? $('tapeSaid') : $('voiceSaid');
    if (wrong) { if (tape) { tape.said = wrong; drawTape(); eyeAgain(); } else { sayIn(say, wrong); say.hidden = false; say.scrollIntoView({ block: 'nearest' }); } return; }
    drafts.set(token, { kind, blob: file, seconds: 0, poster: '', from: id });
    if (!tape) return openTape(kind);
    shutEar(tape); Object.assign(tape, { kind, step: 'done', said: '', note: '' }); drawTape();
  };
  // nothing was picked, and the camera had been let go of for it
  $(id).oncancel = eyeAgain;
}
function eyeAgain() { const t = tape; if (t?.kind === 'video' && t.step === 'ready' && !t.stream && !document.hidden && records()) { const { said } = t; openEar(t).then((is) => { if (is && said && tape === t) { t.said = said; drawTape(); } }); } }
/** The phone's own camera, or its pictures: only one at a time has the camera. */
const pickFor = (id) => { if (tape && tape.step !== 'done') { shutEar(tape); if (tape.step === 'wait') tape.step = 'ready'; drawTape(); } $(id).click(); };
$('tapePhone').onclick = () => pickFor('voiceCam'); $('tapeGallery').onclick = $('voiceGallery').onclick = () => pickFor('voiceGal');
$('voiceFile').onclick = () => pickFor('voiceEar');
$('draftOpen').onclick = () => openTape(drafts.get(token)?.kind || tapeKind);
$('draftBin').onclick = () => { if (confirm(tr`این هنوز فرستاده نشده. پاک شود؟`)) { drafts.delete(token); drawVoice(); $('voiceName').focus({ preventScroll: true }); } };

/* ---------- sending ---------- */
$('tapeSend').onclick = async () => {
  const d = drafts.get(token); if (!d) return;
  // how long a file is, the player knows a moment after it was picked
  if (d.from) { $('tapeSend').disabled = true; for (let i = 0; i < 30 && !d.known; i++) await nap(50); $('tapeSend').disabled = false; if (drafts.get(token) !== d) return; }
  drafts.delete(token); const p = { key: 'p' + ++parcelNo, token, kind: d.kind, file: d.blob, seconds: d.seconds, got: 0, id: '', lost: false, said: '', asked: false, at: Date.now(), stop: new AbortController(), bin: false, goes: null }; parcels.unshift(p);
  shutTape(); drawVoice(); $('voices').firstElementChild?.scrollIntoView({ block: 'nearest' }); carryAll(token);
};
/** One after another, and those of each TV for themselves: the one that is open does not wait for another. */
const carriers = new Set();
async function carryAll(key) {
  if (carriers.has(key)) return;
  carriers.add(key); stayOn();
  for (;;) { const p = parcels.filter((x) => x.token === key && !x.said && !x.bin).pop(); if (!p) break; await (p.goes = deliver(p)); }
  carriers.delete(key); stayOn();
}
async function deliver(p) {
  const how = { key: p.token, signal: p.stop.signal, tell: (n) => { p.got = n; drawVoice(); }, lost: (on) => { p.lost = on; drawVoice(); } };
  try {
    for (let anew = false; ; anew = true) try {
      if (!p.id) { const { id, got } = await surely(p.token, () => announce(p), how); p.id = id; how.tell(got); }
      await give('voice/piece?id=' + encodeURIComponent(p.id), p.file, p.got, how); break;
    } catch (e) {
      // after an hour without a piece the box has let go of it: from the start
      if (!(e instanceof Refused) || anew || !p.id || (await surely(p.token, () => askOnce('voice'), how)).messages.some((m) => m.id === p.id)) throw e;
      Object.assign(p, { id: '', got: 0, asked: false });
    }
    if (p.bin) return;                                     // thought better of with its last piece on the way: takeBack() has it
    parcels = parcels.filter((x) => x !== p);
    if (token === p.token) {
      // it stands in its place at once; the box's own word follows
      if (mail && !mail.messages.some((m) => m.id === p.id && m.state !== 'coming')) mail.messages = [{ id: p.id, kind: p.kind, at: Date.now() + mail.off, seconds: p.seconds, size: p.file.size, got: p.file.size, state: 'waiting', shown: 0, seen: 0 }, ...mail.messages.filter((m) => m.id !== p.id)];
      if (mailRows.has(p.key)) { mailRows.set(p.id, mailRows.get(p.key)); mailRows.delete(p.key); }
      if (tab !== 'sayPage') toast(tr`پیامت به تلویزیون رسید`);
    }
  } catch (e) {
    if (e.name === 'AbortError' || p.bin) return;
    p.said = e.message; if (token === p.token && tab !== 'sayPage') toast(tr`پیامت نرفت. ${p.said}`, 6);
  }
  drawVoice(); if (token === p.token) await refresh();
}
/** An answer that was lost may have been a yes: what stands there with nothing of it come yet, and is of no other here, is this one. */
async function announce(p) {
  const m = p.asked && await stands(p); if (m) return m;
  p.asked = true; return askOnce('voice/new', oneOf(p), 25);
}
const oneOf = (p) => ({ kind: p.kind, size: p.file.size, seconds: p.seconds });
async function stands(p) { const one = oneOf(p); return (await askOnce('voice')).messages.find((x) => x.state === 'coming' && !x.got && Object.keys(one).every((k) => x[k] === one[k]) && !parcels.some((o) => o.id === x.id)); }
/** One that went, in part or whole, is taken back: it is gone when the box has let go of it, however long the line is away. */
async function takeBack(p) {
  p.bin = true; p.lost = false; p.stop.abort(); drawVoice(); await p.goes;
  try {
    await surely(p.token, async () => { if (!p.id && p.asked) p.id = (await stands(p))?.id || ''; if (p.id) await askOnce('voice/remove', { id: p.id }, 20); }, { lost: (on) => { p.lost = on; drawVoice(); } });
  } catch { /* the box has it no more */ }
  if (!parcels.includes(p)) return;
  parcels = parcels.filter((x) => x !== p); stayOn();
  if (token === p.token) { if (mail) mail.messages = mail.messages.filter((m) => m.id !== p.id); drawVoice(); toast(tr`پاک شد`); askMail(); }
}
const unsentTo = (key) => drafts.has(key) || parcels.some((p) => p.token === key && !p.bin);
/** This phone has no way to that TV any more. */
function dropMail(key) { drafts.delete(key); for (const p of parcels) if (p.token === key) { p.bin = true; p.stop.abort(); } parcels = parcels.filter((p) => p.token !== key); stayOn(); }

/* ---------- what became of them ---------- */
/** What says that the box has news of them. Whether the TV is awake is why one waits. */
const mailMark = () => state.voice + ' ' + state.awake;
async function askMail() {
  if (askingMail || !hasVoice()) return;
  const asked = token, sent = askedMail = Date.now(), of = mailMark(); askingMail = true;
  try {
    const r = await ask('voice'), came = Date.now(); if (asked !== token) return;
    // in whole minutes, as in care.js: or 21:39 would be made of 21:40
    mail = { ...r, off: Math.round((r.now - (sent + came) / 2) / 6e4) * 6e4 }; mailOf = of; drawVoice();
  } catch { /* the page says it when the TV is gone */ } finally { askingMail = false; }
}
function openVoice() { allMail = false; askMail(); drawVoice(); }
/** With each word of the TV (refresh() in app.js). */
function sawVoice() {
  sayIn($('sayLine'), hasVoice() ? tr`نوشته، صدا و ویدیو، و باز کردن لینک` : tr`و باز کردن لینک روی تلویزیون`);
  if (tab !== 'sayPage') return;
  // why one still waits can change without a word in the state
  if (hasVoice() && (mailMark() !== mailOf || (Date.now() - askedMail > 9000 && mail?.messages.some((m) => m.state === 'waiting')))) askMail();
  drawVoice();
}
const mailName = ({ kind, seconds, text }) => { if (kind === 'text') return quoted(text); const long = seconds ? timeIn(seconds * 1000) : ''; return kind === 'sound' ? (long ? tr`پیام صوتی، ${long}` : tr`پیام صوتی`) : long ? tr`ویدیو، ${long}` : tr`ویدیو`; };
function drawVoice() {
  $('voice').hidden = !hasVoice(); if (!hasVoice()) return;
  const d = drafts.get(token), here = records();
  $('voiceDraft').hidden = !d; $('voiceKeys').hidden = !!d; $('voiceSound').hidden = !here; $('voiceHow').hidden = here || !!d; $('voiceGallery').hidden = here || !!d;
  $('voiceApp').hidden = APP || $('appOffer').hidden; $('voiceApp').href = $('appLink').href;
  if (d) { sayIn($('draftName'), mailName(d)); sayIn($('draftOpen'), d.kind === 'sound' ? tr`گوش کن و بفرست` : tr`ببین و بفرست`); }
  const mine = parcels.filter((p) => p.token === token), theirs = (mail?.messages || []).filter((m) => !mine.some((p) => p.id === m.id));
  const all = [...mine, ...theirs], some = allMail ? all : all.slice(0, Math.max(SOME_MAIL, mine.length)); $('voicesAll').hidden = some.length === all.length;
  const nodes = some.map((x) => { const key = x.key || x.id; if (!mailRows.has(key)) mailRows.set(key, mailRow(x.kind)); const r = mailRows.get(key); r.x = x; tellOf(r, x); return r.node; });
  for (const [key, r] of mailRows) if (!nodes.includes(r.node)) mailRows.delete(key);
  if (nodes.length !== $('voices').childElementCount || nodes.some((n, i) => $('voices').children[i] !== n)) $('voices').replaceChildren(...nodes);
}
$('voicesAll').onclick = () => { allMail = true; drawVoice(); };
/** A row lives as long as its message, and only what it says changes: a screen reader hears that, and a finger finds its button. */
const mailRows = new Map();
function mailRow(kind) {
  const text = kind === 'text';
  const r = { x: null, node: el('li'), icon: el('span', { className: 'kind' }), name: el('b'), when: el('small', { className: 'when' }), said: el('small', { className: 'said' }), bar: meter(0), far: el('small', { className: 'far' }), at: 0, of: 0, done: 0, rate: 0 };
  r.said.setAttribute('aria-live', 'polite');
  r.again = sign('again', text ? tr`دوباره نشان بده` : tr`دوباره پخش کن`, async () => { r.again.disabled = true; if (await tell('voice/again', { id: r.x.id }, text ? tr`دوباره روی تلویزیون می‌آید` : tr`دوباره روی تلویزیون پخش می‌شود`, 20)) await askMail(); r.again.disabled = false; });
  r.retry = sign('again', tr`دوباره بفرست`, () => { r.x.said = ''; r.x.at = Date.now(); r.at = 0; drawVoice(); carryAll(token); });
  r.bin = sign('bin', tr`پاک کن`, () => throwAway(r.x));
  r.node.append(r.icon, el('div', { className: 'words' }, r.name, r.when, r.said, r.bar, r.far, el('div', { className: 'does' }, r.again, r.retry, r.bin)));
  return r;
}
function tellOf(r, x) {
  const parcel = !!x.key, lost = parcel && x.lost, wrong = parcel ? !!x.said && !x.bin : ['broken', 'coming'].includes(x.state), goes = parcel && !x.said && !x.bin;
  if (r.icon.dataset.is !== x.kind) { r.icon.dataset.is = x.kind; r.icon.replaceChildren(drawing({ sound: 'mic', text: 'note' }[x.kind] || 'cam')); }
  r.node.className = wrong ? 'wrong' : parcel ? 'goes' : x.state;
  sayIn(r.name, mailName(x)); sayIn(r.when, parcel ? '' : whenWas(x.at - mail.off));
  const next = goes && parcels.filter((p) => p.token === x.token && !p.said).pop() !== x, far = goes && !next ? howFar(r, x.got, x.file.size) : '';
  sayIn(r.said, x.bin ? (lost ? tr`به تلویزیون که وصل شدی، از آن هم پاک می‌شود. تا آن وقت برنامه را نبند.` : tr`دارد پاک می‌شود…`) : x.said && parcel ? tr`نرفت. ${x.said}` : next ? tr`در نوبت است` : parcel ? (lost ? tr`منتظر وصل شدن به تلویزیون…` : tr`دارد می‌رود…`) : saidOf(x));
  r.bar.hidden = !goes || next; sayIn(r.far, goes && !next ? far + (Date.now() - x.at > 3000 ? '. ' + STAY : '') : '');
  r.again.hidden = parcel || !['there', 'seen'].includes(x.state); r.retry.hidden = !parcel || !x.said || x.bin; r.bin.hidden = !!x.bin;
}
/** What the box says of one, in a sentence. */
function saidOf(m) {
  if (m.kind === 'text' && m.state === 'waiting' && !mail.why)
    return mail.messages.some((x) => x.state === 'there') ? tr`رسید. بعد از پیام قبلی می‌آید.` : Date.now() + mail.off - m.at < 12e4 ? tr`رسید. چند لحظه‌ی دیگر روی تلویزیون می‌آید.` : tr`رسید. نوبتش که شد، خودش می‌آید.`;
  switch (m.state) {
    case 'coming': return tr`کامل نرسید (${number(percent(m.got, m.size))}٪) و ضبطش دیگر در این گوشی نیست. پاکش کن و اگر خواستی از نو ضبط کن.`;
    case 'waiting': return mail.why ? tr`رسید و منتظر تلویزیون است. ${mail.why}` : mail.messages.some((x) => x.state === 'there' && x.id !== m.id) ? tr`رسید. بعد از پیام قبلی پخش می‌شود.` : Date.now() + mail.off - m.at < 12e4 ? tr`رسید. چند لحظه‌ی دیگر روی تلویزیون پخش می‌شود.` : tr`رسید. نوبتش که شد، خودش پخش می‌شود.`;
    case 'there': return tr`از ${whenWas(m.shown - mail.off)} روی تلویزیون است و هنوز «دیدم» زده نشده.`;
    case 'seen': return tr`دیده شد: ${whenWas(m.seen - mail.off)}`;
    case 'broken': return tr`این تلویزیون نتوانست پخشش کند. یکی دیگر ضبط کن و بفرست.`;
  }
  return '';                                               // a newer box knows of more
}
async function throwAway(x) {
  if ((x.key || ['waiting', 'there'].includes(x.state)) && !confirm(tr`این هنوز دیده نشده. اگر پاکش کنی، روی تلویزیون هم نشان داده نمی‌شود. پاک شود؟`)) return;
  if (x.key) {
    takeBack(x);
  } else if (await tell('voice/remove', { id: x.id }, tr`پاک شد`, 20)) { if (mail) mail.messages = mail.messages.filter((m) => m.id !== x.id); drawVoice(); askMail(); }
  if (!$('voices').contains(document.activeElement) && document.activeElement === document.body) $('voiceName').focus({ preventScroll: true });
}
/** The app goes over to another box. What waits here for the one before, and what is on its way there, stays with that one. */
function otherVoice() {
  if (parcels.some((p) => p.token !== token && !p.said && !p.bin)) toast(tr`پیامت به تلویزیون قبلی هنوز کامل نرفته. وقتی دوباره بازش کنی، بقیه‌اش می‌رود.`, 7);
  dropTape(); mail = null; mailOf = ''; allMail = false; mailRows.clear(); $('voices').replaceChildren(); $('voiceSaid').hidden = true; drawVoice(); stayOn();
}
