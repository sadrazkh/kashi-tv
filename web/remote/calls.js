'use strict';
// «به من زنگ بزن» (docs/api.md): somebody before the TV asks to be called. Every phone it is for says so on its home page until one
// of them answers: the TV names who that was. It stands on app.js, care.js and voice.js.

/** An older box asks for nobody, and keeps no written message either. */
const hasCalls = () => !!state && 'call' in state;
const CALL = { pkg: 'call', label: 'به من زنگ بزن' }, callOnHome = () => state.tiles.some((t) => t.kind === 'call');  // fa: the tile's name, which goes to the box
/** The one that this phone put aside; asked for once more it is another one, and stands there again. */
let aside = '', heardOf = '', answers = false;

/** With each word of the TV (refresh() in app.js). */
function sawCall() {
  const c = hasCalls() && state.call; $('calling').hidden = !c || c.id === aside;
  $('callPart').hidden = !hasCalls(); $('sayTellRow').hidden = !hasCalls(); drawTellHow();
  if (hasCalls()) { $('callTile').setAttribute('aria-pressed', String(callOnHome())); $('callBell').hidden = !hasCare() || !!way.bell?.rings(cared?.push); }
  if (!c) return;
  const at = whenWas(c.at - Math.round(ahead / 6e4) * 6e4);
  sayIn($('callText'), tr`از ${quoted(state.name)} خواسته‌اند زنگ بزنی`);
  sayIn($('callWhen'), c.mine ? tr`${at}، بعد از دیدن پیامت` : at);
  if (heardOf !== c.id && tab !== 'home') toast(tr`از ${quoted(state.name)} خواسته‌اند زنگ بزنی. در صفحه‌ی «خانه» جواب بده.`, 8);
  heardOf = c.id;
}
$('callYes').onclick = async () => {
  const c = state?.call; if (!c || answers) return;
  const asked = token; answers = true; $('callYes').disabled = true;
  // who was first is said by the box itself, and then there is nothing left to answer
  if (await tell('call/answer', { id: c.id }, tr`روی تلویزیون آمد که الان زنگ می‌زنی`, 20) && asked === token) way.bell?.over('call');
  answers = false; $('callYes').disabled = false; if (asked === token) await refresh();
};
$('callLater').onclick = () => { aside = state?.call?.id || ''; sawCall(); };
$('callTile').onclick = async () => { const on = !callOnHome(); await putOnHome(CALL, on, 'call'); sawCall(); };
$('callBell').onclick = () => go('carePage');

/** Under the time of a reminder: who hears that nobody pressed «دیدم». */
function drawTellHow() { $('sayTellHow').hidden = $('sayTellRow').hidden || !$('sayTell').checked; }
$('sayTell').onchange = drawTellHow;

/** On the page «مراقبت»: the last times, and who called. */
const FEW_CALLS = 3; let drawnCalls = '';
function drawCalls() {
  const all = (cared?.calls || []).slice(0, FEW_CALLS), now = JSON.stringify([all, cared?.off, new Date().toDateString()]); $('careCalls').hidden = !all.length;
  if (now === drawnCalls) return;
  drawnCalls = now;
  $('careCallList').replaceChildren(...all.map((c) => el('li', { className: c.done ? '' : 'lasts' }, drawing('ring'), el('span', {}, el('b', { textContent: whenWas(c.at - cared.off) }),
    el('small', { textContent: c.done ? tr`${quoted(c.by)} جواب داد: ${whenWas(c.done - cared.off)}` : tr`هنوز کسی جواب نداده` })))));
}
ICONS.ring = '<path d="M6.500 3.500l3 1 1.500 4-2.200 1.800a12 12 0 0 0 5 5l1.800-2.200 4 1.500 1 3c-.300 1.600-1.500 2.500-3 2.500A14.500 14.500 0 0 1 4 6.500c0-1.500.900-2.700 2.500-3zM15 3.500a6.500 6.500 0 0 1 5.500 5.500"/>';

/** A sentence for the TV that stays until it is seen, as a recorded one does. True: it is there. */
async function writeTo(text) {
  const asked = token, again = wrote?.token === asked && wrote.text === text ? wrote : null;
  try {
    // the answer that was lost may have been a yes, and nobody is to read the same twice: by the box's own clock, was one written since?
    const r = again && await askOnce('voice', null, 20), there = r?.messages.some((m) => m.kind === 'text' && m.text === text && r.now - m.at <= Date.now() - again.at + 2000);
    if (asked !== token) return false;
    if (!there) { wrote = again || { token: asked, text, at: Date.now() }; await askOnce('voice/new', { kind: 'text', text }, 20); }
    wrote = null; toast(tr`فرستاده شد و تا «دیدم» را نزند، می‌ماند`); askMail(); return true;
  } catch (e) { if (e instanceof Refused) wrote = null; toast(why(e)); return false; }
}
/** { token, text, at }: a sentence that went and was not answered. */
let wrote = null;
/** The app goes over to another box. */
function otherCalls() { aside = heardOf = drawnCalls = ''; answers = false; $('calling').hidden = true; $('callYes').disabled = false; $('sayTell').checked = false; $('careCallList').replaceChildren(); }
