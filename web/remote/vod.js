'use strict';
// «کاشی فیلم» (docs/api.md): the films, series and channels of somebody's server, with an app of its own on the TV and a page of its own for
// phones. Here is only the way to both, and where the box is given the server's address. It stands on app.js and films.js.

const VOD = 'ir.kashi.vod';
/** A box that was made without it, or is older, does not say it. Without an address it is there for nobody but who may give one. */
const hasVod = () => !!state?.vod, vodUrl = () => state?.vod?.url || '';
let vodBusy = false, vodAsks = false;
UNSAVED.push(() => vodBusy || (tab === 'vodPage' && !$('vodForm').hidden && $('vodUrl').value !== vodUrl()));

/** Each time the box told how it is (refresh() in app.js). */
function sawVod() {
  rowOf('vodPage').hidden = !hasVod(); $('vodHere').hidden = !vodUrl();
  if (vodUrl()) $('vodPhone').href = vodUrl(); else $('vodPhone').removeAttribute('href');
  sayIn($('vodNow'), vodUrl() ? new URL(vodUrl()).host : tr`هنوز نشانی ندارد`);
  if (tab === 'vodPage') drawVod();
}
function drawVod() {
  const given = !!vodUrl(), form = !given || vodAsks;
  $('vodHow').hidden = given; $('vodForm').hidden = !form; $('vodKnown').hidden = !given; $('vodChange').hidden = form; $('vodOff').hidden = !given;
  sayIn($('vodIs'), given ? new URL(vodUrl()).host : '');
  for (const id of ['vodUrl', 'vodGo', 'vodChange', 'vodOff', 'vodOpen2']) $(id).disabled = vodBusy;
}
/** The app goes over to another box. */
function otherVod() { vodBusy = vodAsks = false; $('vodUrl').value = ''; sayIn($('vodSaid'), ''); $('vodHere').hidden = true; }
OPENS.vodPage = () => { vodAsks = false; $('vodUrl').value = vodUrl(); sayIn($('vodSaid'), ''); drawVod(); };

/** The box looks whether it is one, which takes some seconds. */
async function giveVod(url, done) {
  if (vodBusy) return false;
  const asked = token; let wrong = ''; vodBusy = true; sayIn($('vodSaid'), url ? tr`تلویزیون دارد نگاه می‌کند…` : ''); drawVod();
  try { await ask('vod', { url }, 25); } catch (e) { wrong = why(e); }
  if (asked !== token) return false;
  vodBusy = false; sayIn($('vodSaid'), wrong);
  if (!wrong) { vodAsks = false; toast(done); await refresh(); if (asked === token) $('vodUrl').value = vodUrl(); }
  drawVod(); return !wrong;
}
$('vodForm').onsubmit = (e) => {
  e.preventDefault(); const text = $('vodUrl').value.trim(); if (!text) return $('vodUrl').focus();
  $('vodUrl').blur(); giveVod(text, tr`کاشی فیلم وصل شد`);
};
$('vodChange').onclick = () => { vodAsks = true; drawVod(); $('vodUrl').focus(); };
$('vodOff').onclick = () => { if (confirm(tr`کاشی فیلم از تلویزیون برداشته شود؟ این تلویزیون از حسابش هم بیرون می‌آید.`)) giveVod('', tr`کاشی فیلم برداشته شد`); };
$('vodOpen').onclick = $('vodOpen2').onclick = () => tell('open', { pkg: VOD }, tr`روی تلویزیون باز شد`);
