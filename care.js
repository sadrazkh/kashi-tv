'use strict';
// «مراقبت» (docs/api.md): the box looked after from afar: how it is, what went wrong with it, news of that on this phone, and what
// helps when it is stuck. It stands on app.js, films.js and live.js; the news themselves come by the app alone (web/app/bell.js).

/** An older box cannot be looked after. */
const hasCare = () => !!state?.care;
/** The last word of GET care, with how far the box's clock is from this phone's in it; and which of its news that was. */
let cared = null, caredFor = null, askingCare = false, drawnNews = '', allNews = false, bellWaits = false;
/** A start anew that this phone asked for: { at, late, asks }. And what the page says when it is over. */
let starting = null, startSaid = '';
/** A tap on a news leads to [headTo], as soon as the box is known to have it: till when. */
let heading = 0, headTo = '';
UNSAVED.push(() => !!starting);

/* ---------- how it is said ---------- */
/** By this phone's own clock, whatever the TV's is: «دیروز ۲۱:۴۰». */
function whenWas(ms) {
  const d = new Date(ms), at = clockOf(ms), days = Math.round((new Date().setHours(12, 0, 0, 0) - new Date(ms).setHours(12, 0, 0, 0)) / 864e5);
  return days === 0 ? tr`امروز ${at}` : days === 1 ? tr`دیروز ${at}` : tr`${d.toLocaleDateString(LOCALE, { weekday: 'long', day: 'numeric', month: 'long' })}، ${at}`;
}
const clockOf = (ms) => { const d = new Date(ms); return digits([d.getHours(), d.getMinutes()].map((n) => String(n).padStart(2, '0')).join(':')); };
const isToday = (ms) => new Date(ms).toDateString() === new Date().toDateString();
const lasted = (ms) => (ms < 1728e5 ? about(ms) : tr`${number(Math.round(ms / 864e5))} روز`);
/** What each is called: while it lasts, and after it. One that is not here is from a newer box, and is left out. */
const NEWS = {
  dark: { icon: 'plug', is: () => tr`برق باکس قطع شد` },
  // off for so short a time is no more than a start anew
  off: { icon: 'power', is: ({ ms }) => (ms !== null && ms < 18e4 ? tr`از خود تلویزیون از نو روشن شد` : tr`از خود تلویزیون خاموش شد`) },
  restart: { icon: 'again', is: ({ by }) => (by ? tr`${quoted(by)} از گوشی از نو روشنش کرد` : tr`از گوشی از نو روشن شد`) },
  net: { icon: 'globe', is: ({ ms }) => (ms === null ? tr`اینترنت ندارد` : tr`اینترنت نداشت`) },
  vpn: { icon: 'guard', is: ({ ms }) => (ms === null ? tr`فیلترشکن وصل نمی‌شود` : tr`فیلترشکن وصل نمی‌شد`) },
  full: { icon: 'box', is: ({ ms }) => (ms === null ? tr`حافظه‌اش تقریباً پر است` : tr`حافظه‌اش تقریباً پر بود`) }
};
Object.assign(ICONS, {
  plug: '<path d="M9 3v5M15 3v5M6 8h12v3a6 6 0 0 1-12 0zM12 17v4"/>', power: '<path d="M12 3v9M7 6.500a8 8 0 1 0 10 0"/>', again: '<path d="M20 12a8 8 0 1 1-2.500-5.800M20 3v4.500h-4.500"/>',
  globe: '<circle cx="12" cy="12" r="9"/><path d="M3 12h18M12 3c5 5 5 13 0 18M12 3c-5 5-5 13 0 18"/>', guard: '<path d="M12 3l8 3v6c0 5-3.500 7.800-8 9-4.500-1.200-8-4-8-9V6zM9.500 9.500l5 5M14.500 9.500l-5 5"/>'
});
/** Of the last word of it: what watches over the box while it is silent. */
const WATCHES = {
  on: tr`اگر ده دقیقه خبری از باکس نشود، همان موقع خبر می‌آید. گیر کردن فیلترشکن و پر شدن حافظه هم خبر دارد.`,
  lost: tr`چیزی که از دور مراقب باکس است، الان جواب نمی‌دهد. تا برنگردد، از قطع شدن همان موقع باخبر نمی‌شوی؛ فقط وقتی باکس برگشت.`,
  old: tr`از قطع شدن همان موقع باخبر نمی‌شوی، فقط وقتی باکس برگشت. رله قدیمی است و باید به‌روز شود.`,
  none: tr`از قطع شدن همان موقع باخبر نمی‌شوی، فقط وقتی باکس برگشت. برای آن، باکس یک رله می‌خواهد: «گوشی‌ها و راه دور».`
};

/* ---------- the page ---------- */
async function askCare() {
  if (askingCare) return;
  const asked = token, sent = Date.now(), n = state.care.n; askingCare = true;
  try {
    const r = await ask('care'), came = Date.now(); if (asked !== token) return;
    // in whole minutes, as the news are said: the moments that the answer took would make 21:39 of 21:40, and another time at each look
    cared = { ...r, off: Math.round((r.now - (sent + came) / 2) / 6e4) * 6e4, came }; caredFor = n;
    if (!bellWaits) way.bell?.heard(r.push).then((gave) => { if (asked !== token) return; if (gave && cared) cared.push = true; drawCare(); });
  } catch (e) { if (asked === token && !cared) $('careNews').replaceChildren(el('li', { textContent: why(e) })); } finally { askingCare = false; }
  if (asked === token) drawCare();
}
OPENS.carePage = () => { allNews = false; drawCare(); if (!starting && hasCare()) askCare(); };
LEAVES.carePage = () => { startSaid = ''; };

/** The app in front, if it is one that can be closed: the live TV is a part of Kashi itself. While something plays the box names it there. */
const stuckApp = () => { const pkg = state.front || (state.now?.from === 'app' && state.now.pkg); return !pkg || pkg === LIVE ? null : { pkg, name: apps.find((a) => a.pkg === pkg)?.label || state.now?.app || '' }; };
function drawCare() {
  for (const s of $('carePage').children) s.hidden = (s.id === 'careStart') === !starting;
  if (starting) return sayIn($('careStarting'), starting.late ? tr`هنوز برنگشته. اگر کسی کنارش است، بگو باکس را یک بار از برق بکشد و دوباره بزند.` : tr`یکی دو دقیقه صبر کن. وقتی برگشت، همین‌جا می‌گوید.`);
  if (!hasCare()) return;
  const { care, awake: lit, network: net } = state, front = stuckApp();
  sayIn($('careSaid'), startSaid); $('careSaid').hidden = !startSaid;
  sayIn($('careUp'), cared ? tr`باکس از ${whenWas(cared.came - cared.up)} روشن است` : tr`باکس روشن است`);
  sayIn($('careNet'), net ? tr`اینترنت دارد` : tr`اینترنت ندارد`); $('careNet').parentNode.classList.toggle('bad', !net);
  sayIn($('careLit'), lit ? tr`تصویر تلویزیون روشن است` : tr`تلویزیون خواب است`);
  $('carePower').hidden = !care.sleep; sayIn($('carePower'), lit ? tr`تلویزیون را بخوابان` : tr`تلویزیون را بیدار کن`);
  $('careClose').hidden = !care.restart || !front; sayIn($('careClose'), front?.name ? tr`${quoted(front.name)} را ببند` : tr`برنامه‌ای را که باز است ببند`);
  $('careRestart').hidden = !care.restart; $('careMay').hidden = care.restart && care.sleep;
  sayIn($('careMayText'), !care.restart && !care.sleep ? tr`کاشی هنوز اجازه ندارد باکس را از نو روشن کند، برنامه‌ی گیرکرده را ببندد یا تلویزیون را بخواباند.`
    : !care.restart ? tr`کاشی هنوز اجازه ندارد باکس را از نو روشن کند یا برنامه‌ی گیرکرده را ببندد.` : tr`کاشی هنوز اجازه ندارد تلویزیون را بخواباند.`);
  drawBell(); drawNewsOf(); drawCalls();
}
function drawBell() {
  // by the box itself the page has no way to a phone that is asleep: the app has
  const not = APP ? way.bell.not : tr`خبر فقط با برنامه‌ی کاشی می‌آید، نه در این صفحه.`, on = !!way.bell?.rings(cared?.push), watch = cared?.watch;
  $('careBellRow').hidden = !!not; $('careHow').hidden = !not; sayIn($('careHowText'), not);
  $('careApp').hidden = APP || $('appOffer').hidden; $('careApp').href = $('appLink').href;
  $('careBell').setAttribute('aria-checked', String(on)); $('careBell').disabled = !cared || bellWaits;
  sayIn($('careBellSays'), bellWaits ? tr`چند لحظه صبر کن…` : ['none', 'old'].includes(watch) ? tr`وقتی برق یا اینترنتش برگشت` : tr`وقتی برق یا اینترنتش قطع شد، و وقتی برگشت`);
  $('careWatch').hidden = !!not || !WATCHES[watch]; sayIn($('careWatch'), WATCHES[watch] || '');
}
const FEW = 4;
function drawNewsOf() {
  if (!cared) { if (!$('careNews').childElementCount) $('careNews').replaceChildren(el('li', { textContent: tr`دارد از تلویزیون می‌پرسد…` })); return; }
  const all = cared.news.filter((x) => Object.hasOwn(NEWS, x.what)), some = allNews ? all : all.slice(0, FEW);
  // «امروز» is another day tomorrow
  const now = JSON.stringify([some, cared.off, new Date().toDateString()]); $('careAll').hidden = some.length === all.length;
  if (now === drawnNews) return;
  drawnNews = now;
  $('careNews').replaceChildren(...some.map((x) => {
    const { icon, is } = NEWS[x.what], when = whenWas(x.at - cared.off), still = x.ms === null;
    return el('li', { className: still ? 'lasts' : '' }, drawing(icon), el('span', {}, el('b', { textContent: is(x) }), el('small', { textContent: still ? tr`از ${when} تا حالا` : x.ms < 6e4 ? when : tr`${when}، ${lasted(x.ms)}` })));
  }));
  if (!some.length) $('careNews').replaceChildren(el('li', { textContent: tr`این چند روز همه چیز خوب بوده.` }));
}
$('careAll').onclick = () => { allNews = true; drawNewsOf(); };
$('careAccess').onclick = () => go('accessPage');

/** Nothing is awaited here before bell.on(): Safari asks its question in the tap itself, or never. */
$('careBell').onclick = async () => {
  const on = $('careBell').getAttribute('aria-checked') !== 'true', asked = token, done = on ? way.bell.on() : way.bell.off();
  bellWaits = true; drawBell();
  try {
    const may = await done; if (asked !== token) return;
    if (on && !may) { if (!way.bell.not) toast(tr`تا اجازه ندهی، خبری نمی‌آید.`); return; }
    cared.push = on; toast(on ? tr`از این به بعد خبر می‌آید. یک خبر امتحانی هم همین حالا فرستاده شد.` : tr`دیگر خبری نمی‌آید`, on ? 6 : undefined);
  } catch (e) { if (asked === token) toast(e.phone ? tr`گوشی نگذاشت خبرها روشن شود. اینترنتش را نگاه کن و دوباره بزن.` : why(e), 6); }
  finally { if (asked === token) { bellWaits = false; drawBell(); } }
};

/* ---------- what helps ---------- */
$('carePower').onclick = async () => {
  const on = !state.awake; $('carePower').disabled = true;
  if (await tell('power', { on }, on ? tr`تلویزیون بیدار شد` : tr`تلویزیون خوابید`, 20)) { state.awake = on; drawCare(); }
  $('carePower').disabled = false;
};
/**
 * The same at hand: over the bar of the pages one is on when an app hangs. Only for one that has a name here: the TV's own screens have none.
 * And only for what is in front: one that was held and left is still told of for half an hour, behind the home screen or behind another.
 */
const SHUTS = ['home', 'keys', 'youtube'];
function drawOpenNow() {
  const app = state?.care?.restart && SHUTS.includes(tab) && $('hand').hidden && (state.front || state.now?.state !== 'paused') ? stuckApp() : null, known = !!app && apps.some((a) => a.pkg === app.pkg);
  $('openNow').hidden = !known; if (known) { sayIn($('openNowName'), tr`${quoted(app.name)} باز است`); $('openNowShut').setAttribute('aria-label', tr`${quoted(app.name)} را ببند`); }
}
$('careClose').onclick = $('openNowShut').onclick = async () => {
  const app = stuckApp(); if (!app || !confirm(app.name ? tr`${quoted(app.name)} روی تلویزیون بسته شود؟ هر چه پخش می‌کند قطع می‌شود.` : tr`برنامه‌ای که روی تلویزیون باز است بسته شود؟ هر چه پخش می‌کند قطع می‌شود.`)) return;
  $('careClose').disabled = $('openNowShut').disabled = true;
  if (await tell('care/close', { pkg: app.pkg }, tr`بسته شد. تلویزیون روی صفحه‌ی خانه است.`, 20)) refresh();
  $('careClose').disabled = $('openNowShut').disabled = false;
};
$('careRestart').onclick = async () => {
  if (starting || !confirm(tr`باکس از نو روشن شود؟ یکی دو دقیقه طول می‌کشد و هر چه پخش می‌شود قطع می‌شود.`)) return;
  const mine = starting = { at: Date.now(), late: false, asks: false }; startSaid = ''; drawCare(); $('carePage').scrollTop = 0; $('careStartName').focus({ preventScroll: true });
  setTimeout(() => { if (starting === mine) { mine.late = true; drawCare(); } }, BACK_IN);
  // an answer that is lost may have been a yes: how long the box is on tells, once it answers again
  try { await ask('care/restart', {}, 20); } catch (e) { if (e instanceof Refused && !(e.status >= 502) && starting === mine) { starting = null; toast(why(e)); drawCare(); } }
};
/** While the page says so itself, there is no need to say that the TV is gone (app.js, web/app/shell.js). */
const stillStarts = () => !!starting && !starting.late && tab === 'carePage';
/** The TV answers: is it back, or not gone yet? Its clock may have changed on the way; how long it is on goes by none. */
async function seeStart() {
  const s = starting; s.asks = true;
  try {
    const { up } = await ask('care'), since = Date.now() - s.at; if (starting !== s) return;
    if (up < since) startSaid = tr`باکس برگشت.`; else if (since > 45000) startSaid = tr`باکس از نو روشن نشد. کمی بعد دوباره امتحان کن.`; else return;
    starting = cared = null; if (tab !== 'carePage') { toast(startSaid, 6); startSaid = ''; }
    drawCare(); askCare();
  } catch { /* gone just now */ } finally { s.asks = false; }
}

/** With each word of the TV (refresh() in app.js). */
function sawCare() {
  const row = rowOf('carePage'); row.hidden = !hasCare(); if (!hasCare()) return;
  sayIn($('careLine'), state.network ? tr`حال باکس و خبرهایش` : tr`اینترنت ندارد`); $('careLine').classList.toggle('left', !state.network);
  if (heading > Date.now()) toNews(headTo);
  if (starting) { if (!starting.asks && Date.now() - starting.at > 3000) seeStart(); return; }
  if (way.bell?.wonders() || (tab === 'carePage' && (state.care.n !== caredFor || Date.now() - cared?.came > 6e4))) askCare();
  if (tab === 'carePage') drawCare();
}
/** To this page or another, from a news that was tapped (web/app/shell.js): to this one also on a phone that hides the settings, for it asked for the news. */
function toNews(page) {
  if (!hasCare()) { heading = Date.now() + 3e4; headTo = page; return; }
  heading = 0; if (page === 'home' || !may(page)) return go('home');
  if (settings()) go('more'); go(page);
}
/** The app goes over to another box. */
function otherCare() { cared = caredFor = starting = null; drawnNews = startSaid = ''; allNews = bellWaits = false; heading = 0; $('careNews').replaceChildren(); $('carePower').disabled = $('careClose').disabled = $('openNowShut').disabled = false; drawCare(); }
