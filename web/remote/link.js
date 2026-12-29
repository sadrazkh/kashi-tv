'use strict';
// The page of a one-tap link: <address>/l#<code>. The code stays behind the #, so no server's log and
// no messenger's preview has it, and nothing is done before the button.

// Whoever got the link may never have seen Kashi: a phone on which nobody chose a language, and that is not Persian itself, gets this
// one page in English. words.js looks for the choice while it loads, right after this script; then it is taken away again.
const stranger = !localStorage.getItem('kashi-lang') && !/^fa\b/i.test(navigator.language);
if (stranger) localStorage.setItem('kashi-lang', 'en');

document.addEventListener('DOMContentLoaded', () => {
  if (stranger) localStorage.removeItem('kashi-lang');
  inEnglish();
  const said = document.getElementById('said'), button = document.getElementById('do'), c = location.hash.slice(1);
  const say = (text) => { said.textContent = text; }, lang = ENGLISH ? 'lang=en' : '';

  fetch('api/go?c=' + encodeURIComponent(c) + (lang && '&' + lang)).then(async (r) => {
    const out = await r.json();
    if (!r.ok) return say(out.error);
    say(tr`با این دکمه، روی تلویزیون:`); button.textContent = out.label; button.hidden = false;
  }).catch(() => say(tr`اینترنت این گوشی وصل نیست. وصل کن و صفحه را دوباره باز کن.`));

  button.onclick = async () => {
    button.disabled = true; say(tr`صبر کن، دارد انجام می‌شود…`);
    try {
      const r = await fetch('api/go' + (lang && '?' + lang), { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ c }) });
      say(r.ok ? tr`انجام شد. تلویزیون را نگاه کن.` : (await r.json()).error);
    } catch { say(tr`نشد. دوباره بزن.`); }
    button.disabled = false;
  };
});
