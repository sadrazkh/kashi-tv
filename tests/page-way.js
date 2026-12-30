'use strict';
// The pages of what is open on the TV (the live TV, YouTube, the films): one tab for whichever it is, the TV's own Back and
// arrows on them, and all of the channels.  node tests/page-way.js     It runs beside tests/page.js. SHOTS: a folder for its pictures.
const { spawn } = require('child_process'), path = require('path');
const { browser, check, done, sleep, until, port } = require('./chrome.js');
const root = path.join(__dirname, '..'), PORT = port(8847), DEBUG = port(9447), BOX = `http://localhost:${PORT}`, SHOTS = process.env.SHOTS, LIVE = 'ir.kashi.live';

const post = (p, o, t) => fetch(BOX + p, { method: 'POST', headers: t ? { Authorization: 'Bearer ' + t } : {}, body: JSON.stringify(o) }).then(async (r) => ({ status: r.status, ...(await r.json()) }));
const tv = () => fetch(BOX + '/sim/tv').then((r) => r.json()), set = (o) => fetch(BOX + '/sim/tv', { method: 'POST', body: JSON.stringify(o) }).then((r) => r.json());

let sim, chrome;
(async () => {
  sim = spawn(process.execPath, [path.join(root, 'sim/server.js')], { env: { ...process.env, PORT }, stdio: 'inherit' });
  chrome = await browser(DEBUG, null); await until(tv);
  const { token } = await post('/api/pair', { code: await until(async () => { await set({ focus: 4 }); return (await tv()).code; }), name: 'صدرا' }), api = (p, o) => post('/api/' + p, o, token);
  const P = await chrome.page(390, 844, 2, true, `${BOX}/#k=${token}`, `window.keys = []; document.addEventListener('DOMContentLoaded', () => { const go = way.request.bind(way); window.fails = 0; way.request = async (p, o) => { if (p === 'key') keys.push(JSON.parse(o.body).key); if (p.startsWith('live/channels') && !p.endsWith('from=0') && fails) { fails--; throw new Error('no line'); } return go(p, o); }; });`);
  const here = `$('hereTab')`, tabIs = (page, name) => P.sees(`!${here}.hidden && ${here}.dataset.page === '${page}' && ${here}.textContent === '${name}'`), at = (page) => P.sees(`!moving && tab === '${page}' && !$('${page}').hidden`), trail = () => P.js(`trail.join('>')`);
  const size = (w, h) => P.cdp('Emulation.setDeviceMetricsOverride', { width: w, height: h, deviceScaleFactor: 2, mobile: true }), rows = () => P.js(`document.querySelectorAll('#channelList li').length`);
  await P.sees(`document.querySelectorAll('.tile').length === 4`);

  // ---- the tab
  check('with nothing open on the TV there is no fourth tab', await P.sees(`${here}.hidden && !$('moreTab').hidden`) && await P.js(`!$('strip').classList.contains('stage') && $('stripBack').hidden`));
  await api('open', { pkg: LIVE }); check('opened with another remote, the live TV has its tab, though nothing plays yet', await tabIs('channels', 'زنده') && await P.js(`tab === 'home' && !on`));
  await P.shot('way-home.png', SHOTS);
  await P.press('#hereTab'); check('one press leads to its page, which the tab names', await at('channels') && await P.js(`$('top').hidden && ${here}.hasAttribute('aria-current') && document.querySelectorAll('nav [aria-current]').length === 1 && document.activeElement === $('channels')`), await trail());
  await P.sees(`listed?.more`); await P.js(`$('channels').scrollTop = 500`);
  await P.press('nav [data-tab=keys]'); check('from there to the remote', await at('keys') && await trail() === 'home>channels>keys', await trail());
  await P.press('#hereTab'); check('and with one press back, where one was', await at('channels') && await trail() === 'home>channels' && await P.sees(`Math.abs($('channels').scrollTop - 500) < 3`), `${await trail()} ${await P.js(`$('channels').scrollTop`)}`);
  await P.press('nav [data-tab=keys]'); await at('keys'); await P.js('history.back()'); check('the phone\'s own back does the same', await at('channels'), await trail());
  await P.press('#hereTab'); check('pressed on its own page it leads to the top of it', await P.sees(`$('channels').scrollTop === 0`));

  // ---- the TV's own Back and arrows, on the page
  const pad = `$('hand').contains($('pad')) && $('pad').getBoundingClientRect().width > 150`;
  check('its bar has the TV\'s Back and arrows', await P.sees(`$('strip').classList.contains('stage')`) && await P.js(`['stripBack', 'stripHand'].every((i) => $(i).getBoundingClientRect().height >= 44) && $('nowOpen').hidden && $('nowKey').hidden && $('hand').hidden`));
  await P.press('#stripHand'); check('the arrows come over the bar, and the page stays', await P.sees(pad) && await P.js(`tab === 'channels' && $('stripHand').getAttribute('aria-expanded') === 'true' && $('channels').getBoundingClientRect().bottom <= $('hand').getBoundingClientRect().top + 1`));
  await P.shot('way-arrows.png', SHOTS);
  await P.js('history.back()'); check('the phone\'s own back puts them away first', await P.sees(`!moving && $('hand').hidden && tab === 'channels' && trail.join() === 'home,channels' && $('keys').contains($('pad'))`), await trail()); await P.press('#stripHand'); await P.sees(pad);
  await P.js(`field = { id: 1 }; keys.length = 0`); for (const k of ['#pad [data-key=down]', '#pad [data-key=ok]', '#stripBack']) { await P.press(k); await sleep(250); }
  check('they are the TV\'s own keys, whatever was being written before', await P.sees(`keys.join() === 'down,ok,back'`) && await P.js(`$('textForm').hidden`), await P.js(`keys.join()`)); await P.js(`field = null`);
  await P.press('#handSee'); check('the picture is a press away', await at('keys') && await P.js(`!$('hand').contains($('pad')) && $('keys').contains($('pad')) && $('pad').nextElementSibling === $('actions') && $('hand').hidden`));
  await P.press('#hereTab'); await at('channels'); await api('open', { pkg: LIVE }); await P.press('#liveSettings');
  check('what opens on the TV is gone on with from the same page', await until(async () => (await tv()).showing?.includes('تنظیمات')) && await P.sees(pad) && await P.js(`tab`) === 'channels'); await P.press('#stripHand');
  await P.press('#handMute'); check('the sound goes off from there, too', await until(async () => (await tv()).volume.muted === true || (await tv()).muted === true || await P.js(`muted`))); await P.press('#handMute');

  // ---- all of the channels
  await api('open', { pkg: LIVE }); await P.js(`$('channels').scrollTop = 0; pickGroup('')`); await P.sees(`listed?.in === '' && listed.more`); const first = await rows();
  check('under the first of them it says that there are more', first === 30 && await P.js(`!$('listMore').hidden && $('listMore').getBoundingClientRect().height >= 44 && $('listMore').textContent === 'شبکه‌های بیشتر' && !$('listEnd').textContent`), first);
  await P.press('#listMore'); check('a press brings the next ones', await P.sees(`document.querySelectorAll('#channelList li').length > 30`), await rows());
  await P.js(`pickGroup('fas')`); await P.sees(`listed?.in === 'fas'`); await P.js(`pickGroup('')`); await P.sees(`listed?.in === ''`); await P.js(`fails = 1; window.had = 0`);
  // a part that was on its way by itself must be here first: with it the end is out of sight again, and nothing more is asked for. A list that still moves does not take the word away
  check('a line that broke is said', await P.sees(`(fails && !listed.asks && $('listMore').scrollIntoView(), $('listMore').textContent === 'نیامد. دوباره بزن' && (had = document.querySelectorAll('#channelList li').length) > 0 && (document.dispatchEvent(new Event('scroll')), $('listMore').textContent === 'نیامد. دوباره بزن'))`)); await P.shot('way-more.png', SHOTS);
  check('and it asks again by itself', await P.sees(`document.querySelectorAll('#channelList li').length > had`, 6));
  for (let i = 0; i < 30 && await P.js(`listed.more`); i++) { await P.js(`$('channels').scrollTop = 1e6`); await sleep(150); }
  const all = await rows(); let told = 0; for (let from = 0, more = true; more; from += 30) { const r = await fetch(`${BOX}/api/live/channels?in=&q=&from=${from}`, { headers: { Authorization: 'Bearer ' + token } }).then((x) => x.json()); told += r.channels.length; more = r.more; }
  check('scrolled on, all the box has are there, each once, and it says that was all', all === told && await P.js(`new Set([...document.querySelectorAll('#channelList li')].map((n) => n.dataset.id)).size`) === all && await P.js(`$('listMore').hidden && $('listEnd').textContent.includes(number(${all}))`), `${all} of ${told}`);

  // ---- the others
  await P.js(`go('home')`); await api('key', { key: 'home' }); await sleep(300); await P.js('refresh()'); check('the TV at home, the way back to that page stays', await tabIs('channels', 'زنده'));
  await api('link', { url: 'https://www.youtube.com/watch?v=abc' }); check('YouTube takes its place', await tabIs('youtube', 'یوتیوب'));
  await P.press('#hereTab'); await at('youtube'); await P.sees(`tube && shelved.length`); check('and has the same Back and arrows', await P.js(`$('top').hidden && !$('stripBack').hidden`));
  await P.js(`onTheTV('https://www.youtube.com/results?search_query=x')`); check('what is looked for on the TV is chosen from the same page', await P.sees(pad) && await P.js(`tab`) === 'youtube'); await P.shot('way-youtube.png', SHOTS);
  await P.press('nav [data-tab=home]'); check('another page has none of it', await at('home') && await P.js(`$('hand').hidden && $('stripBack').hidden && $('keys').contains($('pad'))`));

  // ---- small phones, and sideways
  for (const [w, h] of [[320, 568], [375, 667], [844, 390]]) {
    await size(w, h); await P.js(`go('channels'); $('channels').scrollTop = 0`); await api('open', { pkg: LIVE }); await P.sees(`!$('stripHand').hidden`); await sleep(250); await P.press('#stripHand'); await sleep(200);
    if (h < 480) { check('sideways there is no room for both: the arrows have their page', await at('keys') && await P.js(`$('hand').hidden`)); await P.shot(`way-${w}.png`, SHOTS); continue; }
    const poor = await P.js(`[...document.querySelectorAll('#strip button, #hand button, nav button')].filter((b) => b.offsetParent && !b.closest('#volume')).filter((b) => { const r = b.getBoundingClientRect(); return r.height < 43.5 || r.width < 43.5 || b.scrollWidth > b.clientWidth + 1 || r.left < 0 || r.right > innerWidth; }).map((b) => (b.id || b.textContent) + ' ' + b.scrollWidth + '>' + b.getBoundingClientRect().width).join()`);
    check(`all of it is for a finger on ${w}×${h}, and the page has room`, !poor && await P.js(pad) && await P.js(`$('channels').getBoundingClientRect().height`) > 150, poor + ' ' + await P.js(`$('channels').getBoundingClientRect().height`)); await P.shot(`way-${w}.png`, SHOTS); await P.press('#stripHand');
  }
  await size(390, 844);
  const E = await chrome.page(320, 568, 2, true, `${BOX}/#k=${token}`, `localStorage.setItem('kashi-lang', 'en')`); await api('open', { pkg: LIVE }); await E.sees(`state && !$('hereTab').hidden`); await E.press('#hereTab'); await E.press('#stripHand'); await sleep(400);
  const wide = await E.js(`[...document.querySelectorAll('#strip button, #hand button, nav button')].filter((b) => b.offsetParent && b.scrollWidth > b.clientWidth + 1).map((b) => b.textContent).join()`); check('in English it fits a small phone, too', !wide && await E.js(`$('hereTab').textContent`) === 'Live TV', wide); await E.shot('way-english.png', SHOTS);

  // ---- a box from before
  await set({ noFront: true, key: 'home' }); await P.js(`go('home'); refresh()`); await P.sees(`!('front' in state)`); await api('open', { pkg: LIVE }); await P.js(`otherNow(); refresh()`); await sleep(1500); check('an older box does not say what is open: no tab before something plays', await P.js(`$('hereTab').hidden`));
  await api('live/play', { id: 'BBCPersian.uk', in: 'fas', q: '' }); check('and then there is one', await tabIs('channels', 'زنده'));
})().catch((e) => check('all of it was gone through', false, e.stack)).finally(() => done('The way between the pages', () => { chrome?.close(); sim?.kill(); }));
