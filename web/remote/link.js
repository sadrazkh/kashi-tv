'use strict';
// The page of a one-tap link. The code stays behind the #, so no server's log and no messenger's preview has it, and nothing is
// done before the button. On the site of the phones' app (tools/site.js) it is l.html#<code>-<the TV's address at its relay>: what is
// asked goes locked with the code (seal.js), and the relay reads nothing of it. The relay's own page, <address>/l#<code>, is for a TV from before that.

// Whoever got the link may never have seen Kashi: a phone on which nobody chose a language, and that is not Persian itself, gets this
// one page in English. words.js looks for the choice while it loads, right after this script; then it is taken away again.
const stranger = !localStorage.getItem('kashi-lang') && !/^fa\b/i.test(navigator.language);
if (stranger) localStorage.setItem('kashi-lang', 'en');

document.addEventListener('DOMContentLoaded', () => {
  if (stranger) localStorage.removeItem('kashi-lang');
  inEnglish();
  const said = document.getElementById('said'), button = document.getElementById('do'), [, c, at] = /^#(\w*)-?(\S*)$/.exec(location.hash) || ['', '', ''];
  let relay = ''; try { relay = decodeURIComponent(at); } catch { /* cut short on its way */ }
  const say = (text) => { said.textContent = text; }, lang = ENGLISH ? 'lang=en' : '', seal = window.Seal && new Seal();
  /** What the relay says for itself is not the TV's word: that it knows no such lock is a link that is over. */
  const ask = async (path, o) => {
    if (!seal) return fetch('api/' + path, o);
    const { r, sealed, must } = await seal.fetch(relay, path, o);
    return sealed || !must ? r : { ok: false, json: async () => ({ error: r.status === 401 ? tr`این لینک دیگر کار نمی‌کند` : tr`تلویزیون جواب نمی‌دهد. شاید خاموش است. کمی بعد دوباره باز کن.` }) };
  };
  if (seal && !/^https?:\/\/.+\/$/.test(relay)) return say(tr`این لینک کامل نیست. از کسی که فرستاده دوباره بگیرش.`);

  ask('go?c=' + encodeURIComponent(c) + (lang && '&' + lang)).then(async (r) => {
    const out = await r.json();
    if (!r.ok) return say(out.error);
    say(tr`با این دکمه، روی تلویزیون:`); button.textContent = out.label; button.hidden = false;
  }).catch(() => say(tr`اینترنت این گوشی وصل نیست. وصل کن و صفحه را دوباره باز کن.`));

  button.onclick = async () => {
    button.disabled = true; say(tr`صبر کن، دارد انجام می‌شود…`);
    try {
      const r = await ask('go' + (lang && '?' + lang), { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ c }) });
      say(r.ok ? tr`انجام شد. تلویزیون را نگاه کن.` : (await r.json()).error);
    } catch { say(tr`نشد. دوباره بزن.`); }
    button.disabled = false;
  };
});
