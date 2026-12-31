'use strict';
// The relay's panel (relay/panel/) in a real Chrome, with the real relay and pretend TVs:
//   node tests/page-panel.js     It runs beside tests/page.js. SHOTS: a folder for its pictures.
const crypto = require('crypto'), fs = require('fs'), os = require('os'), path = require('path');
const { browser, check, done, sleep, until, port } = require('./chrome.js');
const { createRelay } = require('../relay/server.js');
const root = path.join(__dirname, '..'), PORT = port(9015), DEBUG = port(9605), SHOTS = process.env.SHOTS, KEY = 'a-key-for-this-test', URL_ = `http://localhost:${PORT}`, DAY = 24 * 3600000;
const data = fs.mkdtempSync(path.join(os.tmpdir(), 'kashi-panel-')); let chrome, relay, on = true;
const tv = () => { const secret = crypto.randomBytes(32).toString('hex'); return { secret, id: crypto.createHash('sha256').update(secret).digest('hex').slice(0, 32) }; };
const box = (what, key, b) => fetch(`${URL_}/box/${what}`, { method: 'POST', headers: { Authorization: 'Bearer ' + key, 'X-Box': b.secret }, body: '{}' });
const stay = (key, b) => { (async () => { while (on) { const r = await box('poll', key, b); await r.text(); if (r.status !== 200) await sleep(200); } })().catch(() => {}); };
/** What it copies is kept here: a page of a test has no clipboard. */
const BEFORE = `Object.defineProperty(navigator, 'clipboard', { value: { writeText: async (t) => { window.copied = t; } } });`;
const open = (w, h, mobile) => chrome.page(w, h, mobile ? 2 : 1, mobile, URL_ + '/panel', BEFORE);
const cards = (p) => p.js(`[...document.querySelectorAll('#list > li')].map((l) => l.querySelector('h3').textContent + ' | ' + l.querySelector('.when').textContent)`);
/** Presses a button of one's card, as soon as that is there: a window closes a moment before the list is drawn anew. */
const act = async (p, name, what) => (await p.sees(`[...document.querySelectorAll('#list h3')].some((h) => h.textContent === ${JSON.stringify(name)})`)) && p.js(`(() => { const l = [...document.querySelectorAll('#list > li')].find((l) => l.querySelector('h3').textContent === ${JSON.stringify(name)}); l.querySelector('details').open = true; [...l.querySelectorAll('button')].find((b) => b.textContent === ${JSON.stringify(what)}).click(); })()`);
const day = (p, v) => p.js(`document.querySelector('[name=days][value="${v}"]').click()`), toast = (p, t) => p.sees(`!$('toast').hidden && $('toast').textContent.includes(${JSON.stringify(t)})`);
const wide = (p) => p.js(`document.documentElement.scrollWidth <= innerWidth && [...document.querySelectorAll('button, input, h1, h2, h3, p, span, summary')].filter((e) => e.checkVisibility() && !e.closest('.unseen, #toast')).every((e) => { const r = e.getBoundingClientRect(); return r.left >= -1 && r.right <= innerWidth + 1 && e.scrollWidth <= e.clientWidth + 1 || getComputedStyle(e).display === 'inline'; })`);

(async () => {
  relay = createRelay({ key: KEY, version: '0.27.0', data, lasting: true, web: path.join(root, 'web', 'remote') }).listen(PORT); chrome = await browser(DEBUG, SHOTS);
  const P = await open(390, 844, true);
  check('the first time it asks for the relay\'s own line', await P.sees(`!$('door').hidden && !$('lineRow').hidden && $('doorGo').textContent === 'بساز'`)); await P.shot('panel-first.png');
  await P.fill({ line: 'https://x#wrong', password: 'long enough' }); await P.press('#doorGo'); check('another line is not taken', await P.sees(`$('doorWrong').textContent.includes('خط رله‌ی خودت نیست')`));
  await P.fill({ line: `${URL_}#${KEY}`, password: 'x' }); await P.press('#doorGo'); check('nor a short password', await P.sees(`$('doorWrong').textContent.includes('۸ حرف')`));
  await P.fill({ line: `${URL_}#${KEY}`, password: 'long enough' }); await P.press('#doorGo');
  check('then one is in, with nobody in the list yet', await P.sees(`!$('room').hidden && $('door').hidden && $('none').textContent.includes('هنوز مشتری نداری')`));
  check('neither the line nor the password is in its address', await P.js(`location.href`) === URL_ + '/panel/');

  // ---- a new one
  await P.press('#add'); check('a new one is asked for in a window', await P.sees(`$('edit').open && $('till').textContent.includes('کار می‌کند') && $('stay').checkVisibility() === false`)); await P.shot('panel-new.png');
  await P.press('#save'); check('without a name it says so', await P.sees(`$('editWrong').textContent.includes('اسمش')`));
  await P.fill({ name: 'مریم رضایی', tvs: '2', gb: '3' }); await day(P, 90); await P.press('#save');
  check('it is there, with its days', await P.sees(`!$('edit').open && document.querySelectorAll('#list > li').length === 1`) && (await cards(P))[0] === 'مریم رضایی | ۹۰ روز مانده', await cards(P));
  const c = relay.customers.all()[0], end = new Date(c.until); check('to the end of a day', end.getHours() === 23 && end.getMinutes() === 59 && Math.abs(c.until - Date.now() - 90 * DAY) < DAY && c.tvs === 2 && c.gb === 3, String(end));
  await act(P, 'مریم رضایی', 'پیام آماده'); const sent = await until(() => P.js('window.copied')); check('the message has all that she needs', sent?.includes(`\n${URL_}#${c.key}\n`) && sent.includes('از شهر دیگر') && sent.includes('برای ۲ تلویزیون') && /تا .+ کار می‌کند/.test(sent), sent);
  await act(P, 'مریم رضایی', 'فقط خط'); check('or the line alone', await until(async () => await P.js('window.copied') === `${URL_}#${c.key}`));

  // ---- as it lives
  const a = tv(); stay(c.key, a); await until(() => relay.customers.all()[0].boxes.length); relay.customers.may(relay.customers.of(c.key), 1.2e9); await P.js('load()');
  check('her TV is seen, and what passed today', await P.sees(`(t => t.includes('۱ تلویزیون وصل است') && t.includes('امروز ۱٫۲ گیگابایت از ۳ گیگابایت') && t.includes('تلویزیون ۱: وصل است'))($('list').textContent)`), await P.js(`$('list').textContent`));
  check('what was open stays open', await P.js(`document.querySelector('#list details').open`));
  for (const [name, days, more = {}] of [['علی احمدی', 3], ['خانواده‌ی محمدی با یک اسم خیلی خیلی دراز که دو خط', 40, { tvs: 5 }], ['سارا', -10], ['رضا', null], ['نگار', 200, { on: false }]]) { const x = relay.customers.add({ name, until: days === null ? null : Date.now() + days * DAY, ...more }); if (more.on === false) relay.customers.change(x.id, { on: false }); }
  await P.js('load()'); await P.sees(`document.querySelectorAll('#list > li').length === 6`); const order = (await cards(P)).map((x) => x.split(' ')[0]);
  check('who ends soon stands first, and who is over last', order.join() === 'علی,خانواده‌ی,مریم,نگار,رضا,سارا', order.join()); check('its sum is said', /۴ مشتری فعال، ۱ وصل، ۱ رو به پایان/.test(await P.js(`$('sum').textContent`)), await P.js(`$('sum').textContent`));
  check('nothing is cut off on a phone', await wide(P)); await P.shot('panel-list.png');
  await P.press('[name=which][value=over]'); check('those who are over or closed, by themselves', (await cards(P)).map((x) => x.split(' ')[0]).join() === 'نگار,سارا', await cards(P)); await P.press('[name=which][value=all]');
  await P.js(`$('find').value = 'مریم'; $('find').oninput()`); check('one is found by name', (await cards(P)).length === 1); await P.js(`$('find').value = ''; draw()`);

  // ---- renewed, closed, another line, taken away
  await act(P, 'سارا', 'تمدید'); check('a renewal says until when', await P.sees(`$('edit').open && $('editName').textContent === 'تمدید سارا' && $('till').textContent.includes('کار می‌کند')`)); await day(P, 'own'); await P.js(`$('own').value = '10'; $('own').oninput()`); await P.press('#save');
  check('it begins today where the time was over', await P.sees(`!$('edit').open`) && Math.abs(relay.customers.all().find((x) => x.name === 'سارا').until - Date.now() - 10 * DAY) < DAY);
  const was = c.until; await act(P, 'مریم رضایی', 'تمدید'); await P.press('#save'); await P.sees(`!$('edit').open`); check('and at its end where it was not', Math.abs(relay.customers.all()[0].until - was - 30 * DAY) <= 2 * 3600000 && relay.customers.all()[0].key === c.key, String(new Date(relay.customers.all()[0].until)));
  await act(P, 'مریم رضایی', 'تغییر'); await P.js(`$('name').value = 'مریم'`); const same = relay.customers.all()[0].until; await P.press('#save'); await P.sees(`!$('edit').open`); check('the list says it at once', await P.sees(`$('list').textContent.includes('مریم') && !$('list').textContent.includes('رضایی')`)); check('a change of the name leaves the date', relay.customers.all()[0].name === 'مریم' && relay.customers.all()[0].until === same);
  await act(P, 'مریم', 'ببند'); check('closed, she does not come in', await toast(P, 'بسته شد') && (await box('hello', c.key, a)).status === 403); await act(P, 'مریم', 'باز کن'); await toast(P, 'باز شد');
  await act(P, 'مریم', 'خط تازه'); check('with another line the old one is over', await toast(P, 'خط عوض شد') && (await box('hello', c.key, a)).status === 401);
  await act(P, 'مریم', 'جدا کن'); check('a TV\'s place is free again', await toast(P, 'خالی شد') && relay.customers.all()[0].boxes.length === 0);
  await act(P, 'مریم', 'پاک کن'); check('and she is gone', await toast(P, 'پاک شد') && !relay.customers.all().some((x) => x.name === 'مریم'));

  // ---- another place, another password
  const W = await open(1280, 800, false); check('it opens where one is in', await W.sees(`!$('room').hidden && document.querySelectorAll('#list > li').length === 5`)); check('nothing is cut off on a wide screen', await wide(W)); await W.shot('panel-wide.png');
  await W.press('#newPassword'); await W.fill({ old: 'wrong one', fresh: 'another one' }); await W.js(`$('secretForm').requestSubmit()`); check('a new password wants the old one', await W.sees(`$('secretWrong').textContent.includes('درست نیست')`));
  await W.fill({ old: 'long enough', fresh: 'another one' }); await W.js(`$('secretForm').requestSubmit()`); check('and is taken with it', await toast(W, 'رمز عوض شد') && await W.js(`!$('secret').open`));
  await W.press('#out'); check('out is out, with nothing left to read', await W.sees(`!$('door').hidden && $('lineRow').hidden && !$('forgot').hidden && !$('list').children.length`)); await W.shot('panel-door.png');
  await W.fill({ password: 'long enough' }); await W.press('#doorGo'); check('the old password is none any more', await W.sees(`$('doorWrong').textContent.includes('درست نیست')`));
  await W.fill({ password: 'another one' }); await W.press('#doorGo'); check('the new one is', await W.sees(`!$('room').hidden && document.querySelectorAll('#list > li').length === 5`));
})().catch((e) => check('the run finished', false, e.stack)).finally(() => { on = false; done('Relay panel', () => { chrome?.close(); relay?.closeAllConnections(); relay?.close(); setTimeout(() => fs.rmSync(data, { recursive: true, force: true }), 200); }); });
