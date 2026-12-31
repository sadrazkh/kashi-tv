'use strict';
// What is on the TV now, whatever app it is (docs/api.md): the bar under every page, and the same large, in a sheet
// that comes up from below. It stands on app.js and films.js; a press is counted by act() of live.js.

/** A box from before 0.10 does not say it: there the bar stays the volume, play and home. */
const tells = () => !!state && 'now' in state;
/** The last word of state.now, and when it came. [settled]: from then on another app has had the time to do what it was told. */
let on = null, onAt = 0, settled = 0, muted = false, drawnIcon = null;
const PAGE_OF = { film: 'films', live: 'channels' };
/** The page here that has all about what is on. */
const pageOf = (n) => PAGE_OF[n?.from] || (n && isTube(n.pkg) && hasYoutube() ? 'youtube' : null);
const drawnAs = (n) => (n.state === 'paused' ? 'play' : 'pause');
/** Where it is by now: told every few seconds, and going on in between. */
const nowAt = () => Math.min(on.length || Infinity, on.at + (on.state === 'playing' ? Date.now() - onAt : 0));
/** Each time the box told how it is (refresh() in app.js). One that was asked before the last press is of no use. */
function sawNow(asked, sent) { if (!acting && asked === acts && sent >= settled) { on = state.now || null; onAt = Date.now(); muted = !!state.volume.muted; drawNow(); } }
/** How it is with a press, wherever that was: shown at once. */
function nowIs(then) { if (on) { on.at = nowAt(); onAt = Date.now(); Object.assign(on, then); drawNow(); } }

/** One press. The page of the film or of the live TV, which may be open, shows it too. */
async function steer(what, then) {
  if (!on || acting > 1) return;                         // as press(): a slow line must not go on after the finger is gone
  navigator.vibrate?.(12); nowIs(then);
  if (on.from === 'film' && playing) { Object.assign(playing, { at: on.at, paused: on.state === 'paused' }); heardAt = onAt; drawPlaying(); }
  if (on.from === 'live' && air?.channel) { onItsWayThere = false; Object.assign(air, { state: on.state, said: '' }); drawAir(); }
  const slow = on.from === 'app', done = await act('now', { ...what, pkg: on.pkg });
  settled = done && slow ? Date.now() + 1200 : 0;
  setTimeout(refresh, settled ? 1250 : 0);
}
const toggleNow = () => steer({ do: on.state === 'paused' ? 'play' : 'pause' }, { state: on.state === 'paused' ? 'playing' : 'paused' });
const nowBy = (ms) => steer({ do: 'by', ms }, { at: Math.max(0, Math.min(on.length || Infinity, nowAt() + ms)) });
const skip = (what) => steer({ do: what }, { state: 'loading', at: 0 });
$('nowToggle').onclick = $('sheetToggle').onclick = toggleNow;
$('sheetBack').onclick = () => nowBy(-10000);
$('sheetOn').onclick = () => nowBy(10000);
$('sheetPrev').onclick = () => skip('prev');
$('sheetNext').onclick = () => skip('next');
$('sheetMute').onclick = $('handMute').onclick = () => { if (acting > 1) return; navigator.vibrate?.(12); muted = !muted; drawSheet(); drawHere(); act('key', { key: 'mute' }); };

/* ---------- the bar ---------- */
function drawToggle(b) {
  const what = drawnAs(on);
  if (b.dataset.what !== what) { b.dataset.what = what; b.replaceChildren(drawing(what), what === 'play' ? tr`ادامه` : tr`نگه‌دار`); }
}
const nameNow = (node, text) => { sayIn(node, text); node.dir = /[\u0600-\u06ff]/.test(text) ? 'rtl' : 'ltr'; };
function drawNow() {
  const steers = !!on?.can.includes('toggle'), here = drawHere();
  $('strip').classList.toggle('on', !!on); $('loud').disabled = !tells();
  $('nowOpen').hidden = !on || here; $('nowToggle').hidden = !steers; $('nowKey').hidden = steers || (here && tells());
  if (on) { nameNow($('nowTitle'), on.title || on.app); sayIn($('nowApp'), on.state === 'loading' ? tr`دارد باز می‌شود…` : on.title ? on.app : tr`روی تلویزیون`); }
  if (steers) drawToggle($('nowToggle'));
  if (!$('large').hidden) drawSheet();
  if (tab === 'youtube') drawDeck();
  drawOpenNow();
}

/* ---------- the page of what is open on the TV: a tab of its own, and on it the TV's own Back and arrows ---------- */
ICONS.aerial = '<rect x="3" y="8" width="18" height="12" rx="2"/><path d="M8 3l4 5 4-5"/>';
const HERE = { channels: ['aerial', tr`زنده`], youtube: ['video', tr`یوتیوب`], films: ['reel', tr`فیلم`], archive: ['reel', tr`فیلم`] };
ICONS.reel = '<rect x="3" y="4" width="18" height="16" rx="2"/><path d="M8 4v16M16 4v16M3 9.500h5M3 14.500h5M16 9.500h5M16 14.500h5"/>';
/** The one of them that was here last: where nothing plays, or the box does not say what is in front, the way back to it stays. */
let lately = null;
const inFront = () => (!state?.front ? null : state.front === LIVE ? 'channels' : isTube(state.front) ? 'youtube' : null);
/** The page that tab leads to; null: there is none, and no tab. */
const hereIs = () => [STAGES.includes(tab) && tab, inFront(), pageOf(on), lately].find((p) => p && may(p)) || null;
/** True: the bar has the Back and the arrows. What is on stands at the top of that page already. Not where something else is on: there the bar says what. */
function drawHere() {
  if (STAGES.includes(tab)) lately = tab; else hand(false);
  const page = state && hereIs(), b = $('hereTab'), here = STAGES.includes(tab) && (!$('hand').hidden || (inFront() ? inFront() === tab : !on || pageOf(on) === tab));
  b.hidden = !page;
  if (page && b.dataset.page !== page) { b.dataset.page = page; b.replaceChildren(drawing(HERE[page][0]).firstChild, HERE[page][1]); }
  $('strip').classList.toggle('stage', here); $('stripBack').hidden = $('stripHand').hidden = !here;
  $('handMute').hidden = !tells(); $('handMute').setAttribute('aria-pressed', String(muted));
  return here;
}
/** The arrows over that page's bar. They are those of the remote's page: one pad, wherever it is. The phone's own back puts them away first. */
function hand(open) {
  if (open === !$('hand').hidden) return;
  if (open && matchMedia('(max-height: 480px)').matches) return toKeys();         // no room for both
  $('hand').hidden = !open; $('stripHand').setAttribute('aria-expanded', String(open));
  if (open) { $('pad').hidden = false; $('hand').prepend($('pad')); } else { $('actions').before($('pad')); arrange(); }
  lay('hand', open); drawNow();
}
OVER.hand = hand;
$('stripHand').onclick = () => hand($('hand').hidden);
$('handSee').onclick = toKeys;
/** What was just opened on the TV is gone on with there, with the arrows: beside the page one is on, where it has them. */
function goOnThere() { if (STAGES.includes(tab)) hand(true); else go('keys'); }

/* ---------- the sheet ---------- */
let slidingNow = false, opener = null;
function drawSheet() {
  const can = (what) => !!on?.can.includes(what);
  nameNow($('sheetTitle'), on ? on.title || on.app : tr`الان چیزی پخش نمی‌شود`);
  sayIn($('sheetApp'), on?.title ? on.app : ''); sayIn($('sheetBy'), on?.by || '');
  if (drawnIcon !== (on?.pkg || '')) drawIcon();
  $('sheetLine').hidden = !on?.length || !can('seek'); drawTime();
  $('sheetToggle').hidden = !can('toggle'); $('sheetKey').hidden = can('toggle');
  if (can('toggle')) drawToggle($('sheetToggle'));
  // an app may go back and forth without telling its place: then there is no line to drag
  $('sheetBack').hidden = $('sheetOn').hidden = !can('seek') && !can('by');
  // in the order of its own page: a film's from left to right, as its time runs; the channels' as they are read
  $('sheetKeys').dir = on?.from === 'live' && !ENGLISH ? 'rtl' : 'ltr';
  $('sheetPrev').hidden = !can('prev'); $('sheetNext').hidden = !can('next');
  $('sheetMute').setAttribute('aria-pressed', String(muted));
  $('sheetWay').hidden = !pageOf(on) || !may(pageOf(on));
  sayIn($('sheetWay'), on?.from === 'film' ? tr`زیرنویس، صدا و فیلم‌های دیگر` : on?.from === 'live' ? tr`همه‌ی شبکه‌ها` : tr`ویدیوهای دیگر`);
  // the state says how many are missing, not which: only what the page of them was told, if that still holds, knows better than "perhaps"
  const lacks = allowed?.list.filter((x) => !x.ok);
  $('sheetBlind').hidden = !!on || !may('accessPage') || !state.access || (lacks?.length === state.access && !lacks.some((x) => x.id === 'now'));
}
/** The app's own drawing, or that of our page. */
function drawIcon() {
  const { pkg = '', from } = on || {}, i = $('sheetIcon'), ours = { film: 'symbol-7.png', live: 'symbol-8.png' }[from];
  drawnIcon = pkg; i.hidden = !ours; if (ours) i.src = ours; else if (pkg) icon(pkg).then((src) => { if (src && drawnIcon === pkg) { i.src = src; i.hidden = false; } });
}
function drawTime() { if (!$('sheetLine').hidden) rails.sheet(); }
/** A line of time that can be dragged: here, and on the card of YouTube's page. */
function rail(slide, start, end) {
  const slid = (at) => {
    sayIn($(start), timeIn(at)); sayIn($(end), timeIn(on.length));
    $(slide).style.setProperty('--at', at / on.length * 100 + '%'); $(slide).setAttribute('aria-valuetext', timeIn(at));
  };
  $(slide).oninput = () => { if (on) { slidingNow = true; slid(Number($(slide).value)); } };
  $(slide).onchange = () => { slidingNow = false; const to = Math.round(Number($(slide).value)); if (on) steer({ do: 'seek', to }, { at: to }); };
  return () => { if (slidingNow || !on?.length) return; $(slide).max = on.length; $(slide).value = nowAt(); slid(nowAt()); };
}
const rails = { sheet: rail('sheetSlide', 'sheetAt', 'sheetLeft'), tube: rail('tubeSlide', 'tubeAt', 'tubeLong') };
setInterval(() => { if (!on || document.hidden) return; if (!$('large').hidden) drawTime(); if (tab === 'youtube') rails.tube(); }, 1000);

/** One of what lies over a page (OVER in app.js): what is under it can be neither pressed nor reached with the keyboard. */
OVER.now = (open) => {
  if (open) opener = document.activeElement;
  $('large').hidden = !open; slidingNow = false; $('sheet').style.transform = '';
  for (const n of $('app').children) if (n.id !== 'large') n.inert = open;
  if (open) { drawSheet(); $('sheet').classList.toggle('long', $('sheet').scrollHeight > $('sheet').clientHeight); $('sheet').scrollTop = 0; $('sheet').focus({ preventScroll: true }); } else { opener?.focus({ preventScroll: true }); opener = null; }
};
const shutSheet = () => { if (!$('large').hidden) back(); };
$('nowOpen').onclick = $('loud').onclick = () => go('now');
$('sheetShut').onclick = shutSheet;
$('large').onclick = (e) => { if (e.target === $('large')) shutSheet(); };
$('large').onkeydown = (e) => { if (e.key === 'Escape') shutSheet(); };
$('sheetWay').onclick = () => { const page = pageOf(on); if (page) { go(page); $(page).scrollTo({ top: 0 }); } };
$('sheetAccess').onclick = () => go('accessPage');
/** A drag down puts it away; it follows the finger. The slider's own drag is not one, nor is that of a sheet that is scrolled. */
let pulled = null;
$('sheet').onpointerdown = (e) => { pulled = e.isPrimary && !e.target.closest('input, [data-repeat]') && !$('sheet').scrollTop ? { y: e.clientY, by: 0 } : null; };
$('sheet').onpointermove = (e) => {
  if (!pulled) return;
  pulled.by = Math.max(0, e.clientY - pulled.y);
  // from here on it is no press of the button under the finger
  if (pulled.by > 10) { if (!$('sheet').hasPointerCapture(e.pointerId)) $('sheet').setPointerCapture(e.pointerId); $('sheet').style.transform = `translateY(${pulled.by}px)`; }
};
$('sheet').onpointerup = $('sheet').onpointercancel = (e) => {
  const far = pulled?.by > 80 && e.type === 'pointerup'; pulled = null;
  if (far) shutSheet(); else $('sheet').style.transform = '';
};

/** The app goes over to another box. */
function otherNow() { on = drawnIcon = lately = null; hand(false); settled = 0; if (!$('large').hidden) { lay('now', false); OVER.now(false); } drawNow(); }
