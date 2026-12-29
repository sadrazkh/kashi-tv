'use strict';
// «دسترسی‌ها» (docs/api.md): what Kashi is still not allowed on the TV, and the shortest way to it: three steps that
// tick themselves while the page is open. It stands on app.js.

/** An older box does not say it: there the few that matter are told on the page of settings (drawMore() in app.js). */
const knowsAccess = () => !!state && 'access' in state;
/** What each is called, and what does not work without it. One that is not here is from a newer box, and is left out. */
const ALLOWS = {
  keys: [tr`دکمه‌ها و نوشتن`, tr`کنترل و نوشتن با گوشی در برنامه‌های دیگر کار نمی‌کند`],
  arrows: [tr`دکمه‌های واقعی کنترل`, tr`بعضی برنامه‌ها جهت‌های گوشی را نمی‌فهمند`],
  home: [tr`صفحه‌ی خانه`, tr`بعد از روشن شدن، کاشی خودش نمی‌آید`],
  over: [tr`آمدن روی برنامه‌های دیگر`, tr`پیام و یادآور روی فیلم و برنامه‌ها دیده نمی‌شود`],
  now: [tr`دیدن چیزی که پخش می‌شود`, tr`اسم و زمان برنامه‌های دیگر پایین این صفحه نمی‌آید`],
  files: [tr`فایل‌ها`, tr`فیلم‌های حافظه و فلش باز نمی‌شود`],
  install: [tr`نصب برنامه`, tr`برنامه و نسخه‌ی تازه نصب نمی‌شود`],
  vpn: [tr`فیلترشکن`, tr`فیلترشکن روشن نمی‌شود`],
  wifi: [tr`عوض کردن وای‌فای`, tr`وای‌فای تلویزیون از گوشی عوض نمی‌شود`],
  stay: [tr`بیدار ماندن`, tr`شاید تلویزیون کاشی را ببندد و گوشی قطع شود`]
};
/** The last word of GET access; null: it was not asked yet. */
let allowed = null, drawnAccess = '', watchingAccess = false, giving = false;
/** One question at a time, and only while the page is open. */
async function watchAccess() {
  if (watchingAccess) return;
  watchingAccess = true;
  while (tab === 'accessPage' && token && !document.hidden && knowsAccess()) {
    const asked = token;
    try { const r = await ask('access'); if (asked === token) { allowed = r; drawAccess(); } } catch (e) { if (asked === token && !allowed) sayIn($('accessSaid'), why(e)); }
    await nap(2000);
  }
  watchingAccess = false;
}
function drawAccess() {
  const now = JSON.stringify(allowed);
  if (now === drawnAccess) return;                       // a button under the finger, or under the keyboard, stays
  drawnAccess = now;
  const list = allowed.list.filter((x) => ALLOWS[x.id]), all = list.every((x) => x.ok);
  const next = [allowed.dev || allowed.usb, allowed.usb].indexOf(false);
  sayIn($('accessSaid'), all ? '' : tr`${number(list.filter((x) => !x.ok).length)} تا از ${number(list.length)} دسترسی مانده.`);
  $('accessAll').hidden = !all; $('steps').hidden = all; $('each').hidden = false;
  $('giveAsk').hidden = allowed.adb !== 'none';
  [...$('steps').children].forEach((li, i) => {
    const is = next < 0 || i < next ? (i < 2 ? 'done' : 'next') : i === next ? 'next' : '';
    if (li.className !== is) { li.className = is; if (is === 'next') li.setAttribute('aria-current', 'step'); else li.removeAttribute('aria-current'); }
  });
  $('accessList').replaceChildren(...list.map(({ id, ok, ask: page }) => {
    const [name, without] = ALLOWS[id];
    return el('li', { className: ok ? 'ok' : '' }, drawing(ok ? 'tick' : 'not'), el('span', {}, el('b', { textContent: name }), el('small', { textContent: ok ? tr`داده شده` : without })),
      ...(ok || !page ? [] : [el('button', { className: 'small', textContent: tr`باز کن`, ariaLabel: tr`${name}: باز کردن روی تلویزیون`, onclick: () => tell('setup', { what: id }, tr`صفحه‌اش روی تلویزیون باز شد`) })]));
  }));
}
ICONS.tick = '<path d="M5 12.500l4.500 4.500L19 7.500"/>'; ICONS.not = '<circle cx="12" cy="12" r="8"/>';
$('steps').onclick = (e) => { const b = e.target.closest('[data-setup]'); if (b) tell('setup', { what: b.dataset.setup }, tr`صفحه‌اش روی تلویزیون باز شد`); };
$('giveAll').onclick = async () => {
  if (giving) return;
  const mine = giving = token; drawGiving();
  const done = await tell('setup', { what: 'auto' }, tr`همه‌ی اجازه‌ها داده شد`, 65);
  if (giving === mine) { giving = false; drawGiving(); }
  if (done) refresh();
};
function drawGiving() { $('giveAll').disabled = !!giving; $('giveAll').textContent = giving ? tr`صبر کن… به تلویزیون نگاه کن` : tr`همه را بده`; }
/** Each time the box told how it is (refresh() in app.js). */
function sawAccess() {
  rowOf('accessPage').hidden = !knowsAccess();
  $('accessNow').textContent = state.access ? tr`${number(state.access)} تا مانده` : tr`همه داده شده`; $('accessNow').classList.toggle('left', !!state.access);
  if (tab === 'accessPage') watchAccess();
}
/** The app goes over to another box. */
function otherAccess() { allowed = null; drawnAccess = ''; giving = false; drawGiving(); $('accessAll').hidden = $('steps').hidden = $('each').hidden = true; $('accessSaid').textContent = ''; }
