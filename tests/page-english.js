'use strict';
// The phone's page in English, in a real Chrome with the simulator as the box:  node tests/page-english.js
// Every page is opened, and nothing Persian may stand on it but what people wrote themselves. SHOTS: a folder for its pictures.
const { spawn } = require('child_process'), path = require('path');
const { browser, check, done, sleep, until, port } = require('./chrome.js');
const root = path.join(__dirname, '..'), PORT = port(8855), DEBUG = port(9461), BOX = `http://localhost:${PORT}`, SHOTS = process.env.SHOTS;
const post = (p, o, t) => fetch(BOX + p, { method: 'POST', headers: t ? { Authorization: 'Bearer ' + t } : {}, body: JSON.stringify(o) }).then(async (r) => ({ status: r.status, ...(await r.json()) }));
const tv = () => fetch(BOX + '/sim/tv').then((r) => r.json()), set = (o) => fetch(BOX + '/sim/tv', { method: 'POST', body: JSON.stringify(o) }).then((r) => r.json());

/** What the box said is kept: a name in there is somebody's own. */
const HEARD = `window.fromBox = ''; window.toldMe = []; window.confirm = (t) => { toldMe.push(t); return false; };
  document.addEventListener('DOMContentLoaded', () => { const go = way.request.bind(way), show = toast;
    way.request = async (p, o) => { const r = await go(p, o); if ((r.headers.get('Content-Type') || '').includes('json')) { const said = await r.clone().text(); fromBox += said; } return r; };          // two may answer at once
    toast = (t) => { toldMe.push(t); show(t); }; });`;
/** The Persian that somebody can see or hear on the page; the letters in a channel's picture are its own name's, and the page of the languages is called so in both. */
const PERSIAN = `(() => {
  const out = [], own = (s) => (s.match(/[\\u0600-\\u06ff][\\u0600-\\u06ff\\u200c\\s]*/g) || []).every((w) => fromBox.includes(w.trim()));
  const look = (e, s) => { if (/[\\u0600-\\u06ff]/.test(s) && !e.closest('[lang=fa], script, .logo') && e.checkVisibility() && s.trim() !== 'زبان Language' && !own(s)) out.push(tab + ': ' + s.trim().slice(0, 60)); };
  const all = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT); while (all.nextNode()) look(all.currentNode.parentElement, all.currentNode.data);
  for (const e of document.querySelectorAll('[aria-label], [placeholder], [alt], [title]')) for (const a of ['aria-label', 'placeholder', 'alt', 'title']) if (e.hasAttribute(a)) look(e, e.getAttribute(a));
  return out; })()`;
/** What is cut off or stands beside the screen. */
const OUTSIDE = `(() => [...document.querySelectorAll('#top *, nav *, #' + tab + ' *')].filter((e) => { const r = e.getBoundingClientRect(); return r.width && e.checkVisibility() && !e.closest('.chips, #groups, svg') && (r.left < -1 || r.right > innerWidth + 1 || (e.matches('button') && e.scrollWidth > e.clientWidth + 2)); })
  .map((e) => tab + ' ' + e.tagName + '#' + (e.id || e.textContent.trim().slice(0, 30))).concat($(tab).scrollWidth > innerWidth ? tab + ' is too wide' : []))()`;

let sim, chrome;
(async () => {
  sim = spawn(process.execPath, [path.join(root, 'sim/server.js')], { env: { ...process.env, PORT, HERE: '192.168.1.5-' + 'ab'.repeat(32) }, stdio: 'inherit' });
  chrome = await browser(DEBUG, null); await until(tv);
  const code = await until(async () => { await set({ focus: 4 }); return (await tv()).code; });

  // ---- a phone that knows no TV yet: its language is chosen before anything has to be read
  const A = await chrome.page(390, 844, 2, true, `${BOX}/#${code}`, HEARD);
  check('it begins in Persian', await A.sees(`!$('pair').hidden && document.documentElement.dir === 'rtl' && document.documentElement.lang === 'fa'`));
  await A.press('#pair [data-speak=en]'); check('one touch makes it English, from left to right', await A.sees(`document.readyState === 'complete' && !$('pair').hidden && document.documentElement.dir === 'ltr' && document.documentElement.lang === 'en'`));
  check('and all of that page is', !(await A.js(PERSIAN)).length, JSON.stringify(await A.js(PERSIAN))); await A.shot('english-pair.png', SHOTS);
  await A.js(`$('code').value = '000000'; $('phoneName').value = 'Emma'; $('pairForm').requestSubmit()`); check('the box says in English that a code is wrong', await A.sees(`toldMe.length`) && !/[\u0600-\u06ff]/.test(await A.js(`toldMe.join()`)), await A.js(`toldMe.join()`));
  await A.close();

  // ---- every page
  const token = (await post('/api/pair', { code: await until(async () => { await set({ focus: 4 }); return (await tv()).code; }), name: 'Emma' })).token;
  const P = await chrome.page(390, 844, 2, true, `${BOX}/#k=${token}`, `localStorage.setItem('token', '${token}'); if (!localStorage.getItem('kashi-lang')) localStorage.setItem('kashi-lang', 'en'); ` + HEARD);
  await P.sees('state'); await sleep(600);
  const pages = ['home', 'keys', 'channels', 'films', 'youtube', 'more', ...await P.js(`[...document.querySelectorAll('#more [data-page]')].map((b) => b.dataset.page)`)];
  for (const [w, h] of [[390, 844], [320, 568]]) {
    await P.cdp('Emulation.setDeviceMetricsOverride', { width: w, height: h, deviceScaleFactor: 2, mobile: true });
    const words = [], out = [];
    for (const p of pages) {
      await P.js(`go('home'); go('${p}')`); await P.sees(`tab === '${p}' && !moving`); await sleep(p === 'accessPage' || p === 'netPage' || p === 'channels' ? 900 : 350);
      words.push(...await P.js(PERSIAN)); out.push(...await P.js(OUTSIDE)); await P.shot(`english-${w}-${p}.png`, SHOTS);
    }
    check(`nothing Persian is left on any page of a ${w}×${h} phone`, !words.length, [...new Set(words)].join('; ')); check('and nothing is cut off or outside', !out.length, [...new Set(out)].join('; '));
  }
  await P.cdp('Emulation.setDeviceMetricsOverride', { width: 390, height: 844, deviceScaleFactor: 2, mobile: true });

  // ---- its numbers and days
  await P.js(`go('netPage')`); check('the TV\'s day and time are English ones', await P.sees(`/\\d\\d:\\d\\d/.test($('netPage').textContent) && /(Mon|Tues|Wednes|Thurs|Fri|Satur|Sun)day/.test($('netPage').textContent)`), await P.js(`$('netPage').textContent.slice(0, 300)`));
  check('digits are Latin', !(await P.js(`/[۰-۹]/.test(document.body.innerText)`)));

  // ---- the TV's own language, and back
  await P.js(`go('home'); go('tonguePage')`); check('the TV\'s is said beside this phone\'s', await P.sees(`document.querySelector('#tonguePage [data-speak=en]').getAttribute('aria-pressed') === 'true' && document.querySelector('[data-tv-speaks=fa]').getAttribute('aria-pressed') === 'true'`));
  await P.press('[data-tv-speaks=en]'); check('it is another one, and this phone\'s stays', await until(async () => (await tv()).lang === 'en') && await P.sees(`document.querySelector('[data-tv-speaks=en]').getAttribute('aria-pressed') === 'true' && ENGLISH`)); await P.shot('english-tongue.png', SHOTS);
  await P.js(`go('home'); go('tonguePage')`); await P.press('#tonguePage [data-speak=fa]'); check('back to Persian, the page is as it was', await P.sees(`document.readyState === 'complete' && state && document.documentElement.dir === 'rtl' && !ENGLISH && $('home').textContent.includes('برنامه')`));
  check('and the TV stays English until it is told', (await tv()).lang === 'en');
  await set({ noLang: true }); await P.js(`go('tonguePage')`); check('with an older box only the phone\'s own is offered', await P.sees(`$('tvTongue').hidden`, 12));
})().catch((e) => check('the test ran to its end', false, e.stack)).finally(() => done('The page in English', () => { sim.kill(); chrome?.close(); }));
