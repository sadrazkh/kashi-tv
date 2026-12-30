'use strict';
// The page's two languages. Persian is what stands in the pages and the scripts; English is EN[the Persian]
// (en-*.js, brought only where it is spoken). tests/words.js looks that nothing is without its twin.
// This phone's own choice: the TV has another of its own (Settings).
const ENGLISH = localStorage.getItem('kashi-lang') === 'en', LOCALE = ENGLISH ? 'en-GB' : 'fa-IR', EN = {};
document.documentElement.lang = ENGLISH ? 'en' : 'fa'; document.documentElement.dir = ENGLISH ? 'ltr' : 'rtl';
if (ENGLISH) {
  const all = ['page', 'app', 'rooms', 'live'].map((f) => `en-${f}.js`);          // asked for at once, and run in this order
  document.write([...all.map((f) => `<link rel="preload" as="script" href="${f}">`), ...all.map((f) => `<script src="${f}"><\/script>`)].join(''));
}

/** Numbers as this phone reads them. */
const digits = (s) => (ENGLISH ? String(s) : String(s).replace(/\d/g, (d) => '۰۱۲۳۴۵۶۷۸۹'[d]));

/**
 * tr`${n} شبکه`: what stands there in Persian, and EN['{} شبکه'] in English. That is a text, with its {}s in the
 * same order or {1} {2} in another, or a function of the values, where the words follow from them (1 film, 2 films).
 */
function tr(parts, ...values) {
  const key = typeof parts === 'string' ? parts : parts.join('{}'), en = ENGLISH ? EN[key] : undefined;
  if (typeof en === 'function') return en(...values);
  let i = 0;
  return (en ?? key).replace(/\{(\d?)\}/g, (_, n) => values[n ? n - 1 : i++]);
}

/**
 * What stands in the page itself: its texts, and what a screen reader or an empty field says. What is marked lang="fa" stays
 * as it is; data-en is the English of one whose Persian means something else in the scripts: there is one EN for all of them.
 */
function inEnglish(root = document.documentElement) {
  if (!ENGLISH) return;
  const word = (s) => { const k = s.trim().replace(/\s+/g, ' '); return k in EN ? s.replace(s.trim(), () => EN[k]) : s; };
  for (const e of root.querySelectorAll('[data-en]')) e.textContent = e.dataset.en;
  const all = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
  while (all.nextNode()) if (all.currentNode.parentNode.tagName !== 'SCRIPT' && all.currentNode.parentNode.lang !== 'fa') { const n = all.currentNode, w = word(n.data); if (w !== n.data) n.data = w; }
  for (const e of root.querySelectorAll('[aria-label], [placeholder], [alt], [title], meta[content]'))
    for (const a of ['aria-label', 'placeholder', 'alt', 'title', 'content']) if (e.hasAttribute(a)) e.setAttribute(a, word(e.getAttribute(a)));
}

/** Another language for this phone: the page is made anew in it. */
function speak(language) { localStorage.setItem('kashi-lang', language); location.reload(); }
