'use strict';
// The box's backup (docs/api.md): one locked file on the phone, and a box made of it. It stands on app.js, films.js, live.js and carry.js.

const hasBackup = () => !!state?.backup;
/** The last word of GET backup. */
let seenBackup = null, withPhotos = true;
/** One of these at a time is what the page is about: what is going on; { name, size, code, file, saved }, just made; { file, at, what }, to be brought back; a TV that starts anew for it; and the apps still missing after that. */
let task = null, newOne = null, oldOne = null, turning = null, missed = null;
/** So long after its answer the TV may still be the one it was (BackupBox.leave). And so long it may take to be back. */
const LEAVES_IN = 8000, BACK_IN = 180000;
UNSAVED.push(() => !!(task || newOne || turning));

const sorry = (text) => { $('backupSorry').textContent = text; $('backupSorry').hidden = !text; if (text) $('backupPage').scrollTop = 0; };
const longDate = (ms) => there(ms).toLocaleDateString(LOCALE, { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' });
const inBdi = (list) => list.flatMap((name, i) => [...(i ? [tr`، `] : []), el('bdi', { textContent: name })]);

/** As ask(); where the relay has no word of the box, that is no answer of the box's. */
const askOnce = (path, body, seconds) => ask(path, body, seconds).catch((e) => { throw e.status >= 502 ? new Error('later') : e; });

let drawnStep = 'none';
function drawBackup() {
  const step = task ? 'work' : turning ? 'turning' : missed ? 'back' : newOne ? 'made' : oldOne?.what ? 'opened' : oldOne ? 'picked' : 'none';
  for (const s of document.querySelectorAll('#backupPage > [data-step]')) s.hidden = s.dataset.step !== step;
  ({ none: drawNone, work: drawWork, made: drawMade, picked: () => {}, opened: () => {}, turning: drawTurning, back: () => {} })[step]();
  if (step === drawnStep) return;
  drawnStep = step; $('backupPage').scrollTop = 0;
  // who hears the page is told where it is by now
  const h = document.querySelector(`#backupPage > [data-step=${step}] h2`); h.tabIndex = -1; if (tab === 'backupPage') h.focus({ preventScroll: true });
}
function drawNone() {
  const photos = seenBackup?.photos > 0 && canSend();
  $('backupLast').textContent = !seenBackup ? tr`دارد از تلویزیون می‌پرسد…` : seenBackup.at ? tr`آخرین پشتیبان: ${longDate(seenBackup.at)}` : tr`هنوز پشتیبانی از این باکس گرفته نشده.`;
  $('backupPhotosRow').hidden = !photos; if (photos) $('backupPhotosSize').textContent = tr`${number(seenBackup.photos)} عکس، ${size(seenBackup.size)}`;
  $('backupPhotos').setAttribute('aria-checked', String(withPhotos));
}
OPENS.backupPage = async () => {
  drawBackup();
  if (task || newOne || oldOne || turning || missed) return;
  const asked = token;
  try { const r = await ask('backup'); if (asked === token) { seenBackup = r; drawBackup(); } } catch (e) { if (asked === token && !seenBackup) $('backupLast').textContent = why(e); }
};
$('backupPhotos').onclick = () => { withPhotos = !withPhotos; drawNone(); };

/* ---------- what takes a while ---------- */
/** [f] is told how to say how far it is. Stopped, or with another TV open, nothing of it is heard any more. */
async function busyWith(title, f) {
  if (task) return;
  const ctl = new AbortController(), w = task = { title, said: '', part: null, away: false, signal: ctl.signal, stop: () => ctl.abort(), says: (said, part = null) => { w.said = said; w.part = part; drawWork(); }, lost: (on) => { w.away = on; drawWork(); } };
  const lamp = navigator.wakeLock?.request('screen').catch(() => null);
  sorry(''); drawBackup();
  try { await f(w); } catch (e) { if (task === w && !w.signal.aborted) { task = null; sorry(why(e)); } }
  if (task === w) task = null;
  drawBackup(); lamp?.then((l) => l?.release());
}
function drawWork() {
  if (!task) return;
  sayIn($('workTitle'), task.title); sayIn($('workSaid'), task.away ? tr`خط قطع شد. وقتی برگردد، خودش ادامه می‌دهد.` : task.said);
  $('workSaid').classList.toggle('works', task.part === null && !task.away); $('workMeter').hidden = task.part === null; if (task.part !== null) refill($('workMeter'), task.part);
}
$('workStop').onclick = () => { task?.stop(); task = null; drawBackup(); };
/** [says]: the sentence with a number in it. */
const soFar = (w, says, all) => (got) => w.says(says(number(Math.floor(got / all * 100))), got / all);

/* ---------- a new one ---------- */
$('backupMake').onclick = () => busyWith(tr`پشتیبان تازه`, async (w) => {
  w.says(tr`باکس دارد آماده‌اش می‌کند. شاید یک دقیقه طول بکشد.`);
  const { name, size: all, code } = await ask('backup/make', { photos: withPhotos && seenBackup?.photos > 0 && canSend() }, 120), tell = soFar(w, (n) => tr`دارد به گوشی می‌آید: ${n}٪`, all);
  tell(0);
  const file = await bring('backup/take', all, { tell, lost: w.lost, signal: w.signal });
  if (!w.signal.aborted) newOne = { name, code, file, saved: false };
});
function drawMade() {
  $('backupCode').replaceChildren(...newOne.code.match(/.{4}/g).map((four) => el('span', { textContent: digits(four) })));
  $('backupSave').textContent = newOne.saved ? tr`دوباره ذخیره کن` : tr`ذخیره در گوشی`; $('backupSave').classList.toggle('main', !newOne.saved); $('backupSave').classList.toggle('small', newOne.saved);
  $('backupDone').classList.toggle('main', newOne.saved); $('backupDone').classList.toggle('small', !newOne.saved);
  $('backupWhere').replaceChildren(...(newOne.saved ? [tr`ذخیره شد: `, el('bdi', { textContent: newOne.name }), tr`. اگر گوشی را هم عوض می‌کنی، این فایل را جای دیگری هم بگذار.`]
    : /iP(hone|ad|od)/.test(navigator.userAgent) ? [tr`بعد از زدنش «`, el('bdi', { textContent: 'Save to Files' }), tr`» را انتخاب کن.`] : [tr`حجمش ${size(newOne.file.size)} است و در «دانلودها»ی گوشی می‌ماند.`]));
}
$('backupCopy').onclick = async () => toast(await copy(newOne.code.match(/.{4}/g).join(' ')) ? tr`کد کپی شد. جایی بیرون از این گوشی بگذارش.` : tr`کپی نشد. از رویش بنویس.`);
$('backupSave').onclick = async () => {
  const m = newOne; sorry('');
  try { if (await keepFile(m.name, m.file) && newOne === m) { m.saved = true; drawBackup(); } } catch { sorry(tr`گوشی نگذاشت فایل ذخیره شود. دوباره بزن.`); }
};
$('backupDone').onclick = () => {
  if (!confirm(newOne.saved ? tr`کد را جایی نوشتی؟ دیگر نشان داده نمی‌شود.` : tr`فایل هنوز در گوشی ذخیره نشده و از دست می‌رود. بسته شود؟`)) return;
  newOne = null; $('backupCode').replaceChildren(); OPENS.backupPage();
};

/* ---------- one that is brought back ---------- */
$('backupPick').onclick = $('backupOther').onclick = () => $('backupFiles').click();
$('backupLeave').onclick = $('backupNo').onclick = () => { oldOne = null; sorry(''); OPENS.backupPage(); };
$('backupFiles').onchange = async () => {
  const file = $('backupFiles').files[0]; $('backupFiles').value = '';
  if (!file) return;
  let head; try { head = await file.slice(0, 5).text(); } catch { return sorry(tr`گوشی این فایل را نمی‌دهد. دوباره انتخابش کن.`); }
  if (head !== 'KASHI') return sorry(tr`${quoted(file.name)} پشتیبان کاشی نیست. فایلی را انتخاب کن که اسمش با kashi شروع می‌شود.`);
  if (!canSend() && file.size > 2e7) return sorry(tr`این پشتیبان عکس هم دارد و از این راه دور به باکس نمی‌رسد. در خانه، روی وای‌فای تلویزیون، برش گردان.`);
  oldOne = { file, at: 0, what: null }; sorry(''); $('backupTyped').value = '';
  $('backupFile').replaceChildren(el('bdi', { textContent: file.name }), tr`، ${size(file.size)}`); drawBackup(); $('backupTyped').focus();
};
// in fours, as it was shown, where it is written on at its end
$('backupTyped').oninput = () => { const i = $('backupTyped'); if (i.selectionStart === i.value.length) i.value = digits(latin(i.value)).slice(0, 16).replace(/(.{4})(?=.)/g, '$1 '); };
$('backupForm').onsubmit = (e) => {
  e.preventDefault();
  const p = oldOne, code = latin($('backupTyped').value);
  if (code.length !== 16) { sorry(code ? tr`کد شانزده رقم است. این ${number(code.length)} رقم دارد.` : tr`کد را بنویس.`); return $('backupTyped').focus(); }
  busyWith(tr`برگرداندن پشتیبان`, async (w) => {
    const key = token, tell = soFar(w, (n) => tr`دارد به باکس می‌رسد: ${n}٪`, p.file.size);
    for (;;) {
      // the box keeps it for ten minutes: another code needs no other sending
      if (!p.at) { tell(0); await surely(key, () => askOnce('backup/new', { size: p.file.size }, 25), w); await give('backup/piece', p.file, 0, { tell, lost: w.lost, signal: w.signal }); }
      const sent = !p.at; p.at = Date.now(); w.says(tr`باکس دارد بازش می‌کند…`);
      try { const what = await surely(key, () => askOnce('backup/open', { code }, 240), w); if (!w.signal.aborted) { p.what = what; $('backupTyped').value = ''; drawWhat(what); } return; }
      catch (e) { if (!e.gone || sent) throw e; p.at = 0; }
    }
  });
};
function drawWhat(r) {
  const rows = [[tr`تاریخ`, [longDate(r.at)]], [tr`از باکس`, inBdi([r.model])], [tr`گوشی‌ها`, r.phones.length ? inBdi(r.phones) : [tr`ندارد`]], [tr`کاشی‌ها`, [number(r.tiles)]], [tr`یادآورها`, [number(r.reminders)]], [tr`سرورهای فیلترشکن`, [number(r.servers)]], [tr`عکس‌ها`, [r.photos ? number(r.photos) : tr`ندارد`]]];
  $('backupList').replaceChildren(...rows.flatMap(([k, v]) => [el('dt', { textContent: k }), el('dd', {}, ...v)]));
  drawMissing($('backupMissing'), r.missing);
  $('backupTwo').hidden = r.print === state?.app?.here?.split('-')[1]; $('backupFar').hidden = !way.away || !!r.away;
}
function drawMissing(p, list) {
  p.hidden = !list.length;
  p.replaceChildren(tr`روی این باکس نصب نیست: `, ...inBdi(list.map((a) => a.name)), tr`. تا نصبشان نکنی، کاشی‌شان هم روی تلویزیون نمی‌آید.`);
}

$('backupYes').onclick = async () => {
  const r = oldOne.what, key = token, before = seenBackup?.at, mine = turning = { at: Infinity, missing: r.missing, away: r.away, late: false };
  oldOne = null; drawBackup(); way.next?.(r.print, r.away);
  setTimeout(() => { if (turning === mine) { mine.late = true; drawBackup(); } }, BACK_IN);
  try { await surely(key, () => askOnce('backup/restore', {}, 25)); } catch (e) {
    // asked again because its answer was lost, a box that has become the other one by now knows of no file
    const is = e.gone && before !== r.at && await ask('backup').then((b) => b.at === r.at, () => false);
    if (turning !== mine) return;
    if (!is) { turning = null; way.next?.(null); sorry(why(e)); return OPENS.backupPage(); }
  }
  if (turning !== mine) return;
  mine.at = Date.now(); way.becomes?.();
  // this page came from the relay, under a name the box has no more
  if (!APP && way.away && r.away) setTimeout(() => { sessionStorage.setItem('kashi-back', JSON.stringify(mine.missing)); location.replace(r.away + '#k=' + token); }, 20000);
};
function drawTurning() {
  $('backupTurning').textContent = turning.late ? tr`هنوز برنگشته. باکس را یک بار از برق بکش و دوباره بزن.` : tr`یکی دو دقیقه صبر کن. وقتی برگشت، همین‌جا می‌گوید.`;
}
/** While the page says so itself, there is no need to say that the TV is gone (web/app/shell.js). */
const stillTurns = () => !!turning && !turning.late && tab === 'backupPage';
/** With each word of the TV; [sent]: when it was asked. */
function sawBackup(sent) {
  rowOf('backupPage').hidden = !hasBackup();
  // everything this page knows is of the box before: it begins anew
  if (turning && sent - turning.at > LEAVES_IN) { sessionStorage.setItem('kashi-back', JSON.stringify(turning.missing)); turning = null; return location.reload(); }
  const back = sessionStorage.getItem('kashi-back');
  if (!back || !may('backupPage')) return;
  sessionStorage.removeItem('kashi-back'); missed = JSON.parse(back); drawMissing($('backStill'), missed); $('backAccess').hidden = !knowsAccess(); drawBackup(); go('more'); go('backupPage');
}
$('backAccess').onclick = () => { missed = null; back(); drawBackup(); go('accessPage'); };
$('backDone').onclick = () => { missed = null; go('home'); drawBackup(); };

/** The app goes over to another box. What was made is the phone's by now, and its code is nowhere else. */
function otherBackup() { task?.stop(); seenBackup = task = oldOne = turning = missed = null; sorry(''); drawBackup(); }
