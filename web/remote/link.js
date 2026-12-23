'use strict';
// The page of a one-tap link: <address>/l#<code>. The code stays behind the #, so no server's log and
// no messenger's preview has it, and nothing is done before the button.
const said = document.getElementById('said'), button = document.getElementById('do'), c = location.hash.slice(1);
const say = (text) => { said.textContent = text; };

fetch('api/go?c=' + encodeURIComponent(c)).then(async (r) => {
  const out = await r.json();
  if (!r.ok) return say(out.error);
  say('با این دکمه، روی تلویزیون:'); button.textContent = out.label; button.hidden = false;
}).catch(() => say('اینترنت این گوشی وصل نیست. وصل کن و صفحه را دوباره باز کن.'));

button.onclick = async () => {
  button.disabled = true; say('صبر کن، دارد انجام می‌شود…');
  try {
    const r = await fetch('api/go', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ c }) });
    say(r.ok ? 'انجام شد. تلویزیون را نگاه کن.' : (await r.json()).error);
  } catch { say('نشد. دوباره بزن.'); }
  button.disabled = false;
};
