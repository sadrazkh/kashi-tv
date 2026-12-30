'use strict';
// «به من زنگ بزن», the written messages that stay until they are seen, and the reminders that tell when nobody saw them (calls.js), in a
// real Chrome with the simulator as the box:
//   node tests/page-calls.js     It runs beside tests/page.js. SHOTS: a folder for its pictures.
const { spawn } = require('child_process'), path = require('path');
const { browser, check, done, sleep, until, port } = require('./chrome.js');
const root = path.join(__dirname, '..'), PORT = port(8930), DEBUG = port(9510), SHOTS = process.env.SHOTS, box = `http://localhost:${PORT}`, MINUTE = 6e4, HOUR = 36e5;
let chrome, sim;
const post = (p, o, t) => fetch(box + p, { method: 'POST', headers: t ? { Authorization: 'Bearer ' + t } : {}, body: JSON.stringify(o) }).then(async (r) => ({ status: r.status, ...(await r.json()) }));
const tv = (o) => fetch(box + '/sim/tv', o && { method: 'POST', body: JSON.stringify(o) }).then((r) => r.json()), calls = (o) => tv(o && { calls: o }).then((s) => s.calls);
const pair = async (name) => (await post('/api/pair', { code: await until(async () => { await tv({ focus: 4 }); return (await tv()).code; }), name })).token;
/** What is cut off, beside the screen, or too small for a finger, in [ids]. */
const POOR = (...ids) => `(() => [${ids.map((i) => `$('${i}'), ...$('${i}').querySelectorAll('*')`)}].filter((e) => { const r = e.getBoundingClientRect(); return r.width && e.checkVisibility() && !e.closest('svg') && (r.left < -1 || r.right > document.documentElement.clientWidth + 1
  || (e.matches('button, .tick') && r.height < 43) || (e.children.length === 0 && e.textContent && e.scrollWidth > e.clientWidth + 1 && getComputedStyle(e).display !== 'inline')); }).map((e) => e.tagName + '#' + (e.id || e.textContent.trim().slice(0, 30))).join('; '))()`;

async function all() {
  const mine = await pair('صدرا'), hers = await pair('سارا');
  const open = (token, w = 390, h = 844, lang = 'fa') => chrome.page(w, h, 2, true, `${box}/#k=${token}`, `localStorage.setItem('token', '${token}'); localStorage.setItem('kashi-lang', '${lang}'); window.toldMe = []; window.confirm = (t) => { toldMe.push(t); return true; };`);
  const P = await open(mine), H = await open(hers), shot = async (name, p = P) => { await p.cdp('Page.bringToFront'); await p.shot(name, SHOTS); }, text = (id, p = P) => p.js(`$('${id}').textContent`), says = (id, t, p = P, s) => p.sees(`$('${id}').checkVisibility() && $('${id}').textContent.includes(${JSON.stringify(t)})`, s), gone = (p, s) => p.sees(`$('calling').hidden`, s);
  await P.sees('state'); await H.sees('state'); check('nobody is asked for anything', await P.js(`$('calling').hidden`));

  // ---- the button for the TV
  await P.js(`go('more'); go('sayPage')`); await P.press('#callTile');
  check('the button is put on the TV from here', await until(async () => (await tv()).tiles.some((t) => t.kind === 'call' && t.target === 'call' && t.label === 'به من زنگ بزن')) && await P.sees(`$('callTile').getAttribute('aria-pressed') === 'true'`), JSON.stringify((await tv()).tiles));
  await P.js(`go('home')`); check('and is no button on a phone', await P.js(`state.tiles.some((t) => t.kind === 'call') && $('tiles').childElementCount === state.tiles.length - 1 && !$('tiles').textContent.includes('زنگ')`));
  const at = (await tv()).tiles.findIndex((t) => t.kind === 'call'); await tv({ focus: at }); check('before the TV one is asked first', (await calls()).screen?.step === 'asks' && !(await calls()).list.length); await tv({ key: 'ok' });

  // ---- everybody is asked
  check('then every phone says it, on the page it is on', await says('callText', 'خواسته‌اند زنگ بزنی') && await says('callText', 'خواسته‌اند زنگ بزنی', H) && (await text('callWhen')).startsWith('امروز') && !(await text('callWhen')).includes('پیامت'), await text('calling'));
  await shot('call-home.png'); await P.press('#callLater'); check('one can put it aside', await gone(P) && await H.js(`!$('calling').hidden`)); await sleep(1800); check('and it stays so', await P.js(`$('calling').hidden && !!state.call`));
  await calls({ ask: '' }); check('asked for once more it is there again', await says('callText', 'زنگ بزنی')); await P.press('#callYes');
  check('who answers is named on the TV', await until(async () => { const s = (await calls()).screen; return s?.step === 'answered' && s.name === 'صدرا'; }) && await says('toast', 'روی تلویزیون آمد'), JSON.stringify(await calls())); check('and nobody else is asked any more', await gone(P) && await gone(H, 6));
  // two at once: the page of the second has not heard of the first yet
  await calls({ ask: '' }); await says('callText', 'زنگ بزنی', H); await H.js(`refresh = async () => {}`); const { id } = await P.js(`ask('state').then((s) => s.call)`); await post('/api/call/answer', { id }, mine); await H.press('#callYes');
  check('who comes second hears who was first', await says('toast', 'صدرا زودتر جواب داد', H), await text('toast', H)); check('and one may say yes twice', (await post('/api/call/answer', { id }, mine)).status === 200 && (await post('/api/call/answer', { id: 'x' }, mine)).status === 409);

  // ---- a written message stays until it is seen, and may bring a call of its own
  await P.js(`go('home'); go('more'); go('sayPage')`); await P.js(`$('say').value = 'شام خوردی؟'`); await P.press('#sayNow');
  check('a written message is kept on the TV', await says('toast', 'می‌ماند') && await P.js(`$('say').value === ''`) && await until(async () => (await tv()).voice.all[0]?.text === 'شام خوردی؟') && await says('voices', 'شام خوردی؟'), await text('voices'));
  check('and says where it is', await says('voices', 'روی تلویزیون است و هنوز «دیدم» زده نشده', P, 8) && await P.js(`$('voices').innerText.includes('دوباره نشان بده') && !$('voices').innerText.includes('پخش')`), await text('voices')); await shot('call-written.png');
  await tv({ voice: { pressed: true }, calls: { ask: 'صدرا' } }); check('on another page it is said once, and where to answer', await says('toast', 'در صفحه‌ی «خانه» جواب بده')); check('it says that it was seen', await says('voices', 'دیده شد', P, 8)); await P.js(`go('home')`); check('under it only its sender is asked', await says('callWhen', 'بعد از دیدن پیامت'), await text('calling')); check('nobody else', await H.js(`ask('state').then((s) => s.call === null)`));
  await P.js(`go('more'); go('sayPage')`); await P.press('#voices .does button'); check('it can be shown once more', await says('toast', 'دوباره روی تلویزیون می‌آید') && await until(async () => ['waiting', 'there'].includes((await tv()).voice.all[0].state))); await tv({ voice: { off: true, put: [{ kind: 'text', text: '<img src=x onerror=boom()>', state: 'waiting' }] } });
  check('while the TV is off it says that it waits', await says('voices', 'تلویزیون خاموش است', P, 12) && await P.js(`!$('voices').querySelector('img')`), await text('voices')); await tv({ voice: { off: false, put: [] } });

  // the box has it, and only the answer is lost
  await P.js(`window.real = ask; ask = async (path, ...o) => { const r = await real(path, ...o); if (path === 'voice/new') throw new TypeError('gone'); return r; }; $('say').value = 'فردا می‌آییم'`); await P.press('#sayNow'); check('without an answer the sentence stays in its field', await says('toast', 'جواب نمی‌دهد') && await P.js(`$('say').value === 'فردا می‌آییم'`));
  await P.js(`$('toast').textContent = ''; ask = async (path, ...o) => { if (path === 'voice') throw Object.assign(new Refused('later'), { status: 503 }); return real(path, ...o); }`); await P.sees(`!$('sayNow').disabled`); await P.press('#sayNow'); check('nor does a relay that has no line to the TV make it forget that it went', await P.sees(`$('toast').textContent && !$('sayNow').disabled`) && await P.js(`$('say').value === 'فردا می‌آییم' && wrote?.text === 'فردا می‌آییم'`));
  await P.js(`ask = real`); await P.press('#sayNow'); check('and sent again it is not there twice', await says('toast', 'می‌ماند') && await P.js(`$('say').value === ''`) && (await tv()).voice.all.filter((m) => m.text === 'فردا می‌آییم').length === 1, JSON.stringify((await tv()).voice.all));
  await P.js(`$('say').value = 'فردا می‌آییم'`); await P.press('#sayNow'); check('but who means it twice may say it twice', await until(async () => (await tv()).voice.all.filter((m) => m.text === 'فردا می‌آییم').length === 2)); await tv({ voice: { put: [] } });

  // ---- a reminder that nobody saw
  await P.js(`$('say').value = 'قرص شب'; $('sayTime').value = '21:30'`); check('who hears of it is said once it is wished for', await P.js(`$('sayTellHow').hidden`)); await P.press('#sayTellRow'); check('and where that is turned on', await says('sayTellHow', 'مراقبت')); await P.press('#sayLater');
  const reminders = () => fetch(box + '/api/reminders', { headers: { Authorization: 'Bearer ' + mine } }).then((r) => r.json()).then((r) => Object.fromEntries(r.reminders.map((x) => [x.text, x.tell])));
  check('the box is told', await until(async () => (await reminders())['قرص شب'] === true) && (await reminders())['قرص فشار'] === false, JSON.stringify(await reminders()));
  const pressed = (i) => P.sees(`[...$('reminders').querySelectorAll('button')].filter((b) => b.textContent === 'ندید خبر بده')[${i}]?.getAttribute('aria-pressed')`); await pressed(0); check('each says whether it does', await P.js(`[...$('reminders').querySelectorAll('[aria-pressed]')].map((b) => b.getAttribute('aria-pressed')).join() === 'false,true'`));
  await P.js(`$('reminders').querySelector('[aria-pressed]').click()`); check('and can be told to', await until(async () => (await reminders())['قرص فشار'] === true) && (await reminders())['قرص شب'] === true, JSON.stringify(await reminders()));

  // ---- who called, on «مراقبت»
  const now = Date.now(); await calls({ put: [{ at: now - 26 * HOUR, by: 'سارا', done: now - 25 * HOUR }, { at: now - 3 * HOUR, by: '<b>x', done: now - 2 * HOUR }, { to: 'سارا', at: now - 2 * HOUR }, { at: now - 5 * MINUTE }] }); await P.js(`go('home'); go('more'); go('carePage')`);
  check('who called is told there, the newest first', await says('careCallList', 'هنوز کسی جواب نداده') && await P.js(`$('careCallList').childElementCount === 3 && $('careCallList').children[1].textContent.includes('<b>x') && $('careCallList').lastChild.textContent.includes('سارا') && $('careCallList').firstChild.className === 'lasts'`), await text('careCallList')); await P.js(`$('careCalls').scrollIntoView()`); await shot('call-care.png');

  // ---- held in every hand, in both languages
  await tv({ voice: { put: [{ kind: 'text', text: 'سلام عزیزم، فردا ساعت پنج می‌آییم پیشت و شام هم با ماست، چیزی درست نکن', state: 'seen', shown: now, seen: now }] } });
  for (const [name, p] of [['', P], ['-en', await open(mine, 390, 844, 'en')]]) for (const [w, h, big] of [[320, 568, 18], [844, 390, 18], [390, 844, 24], [320, 568, 26]]) {
    await p.sees('state'); await p.cdp('Emulation.setDeviceMetricsOverride', { width: w, height: h, deviceScaleFactor: 2, mobile: true }); const poor = [];
    for (const [page, ...ids] of [['home', 'calling'], ['sayPage', 'sayForm', 'voices', 'remindersPart', 'callPart'], ['carePage', 'careCalls']]) {
      await p.js(`document.documentElement.style.fontSize = '${big}px'; go('home'); if ('${page}' !== 'home') { go('more'); go('${page}'); }`); await p.sees(`tab === '${page}' && !moving && (tab !== 'home' || $('calling').checkVisibility()) && (tab !== 'sayPage' || $('voices').childElementCount) && (tab !== 'carePage' || !$('careCalls').hidden)`); await sleep(120);
      const s = await p.js(POOR(...ids)); if (s) poor.push(page + ': ' + s); await p.js(`$('${ids[ids.length - 1]}').scrollIntoView()`); await shot(`call-${w}-${big}-${page}${name}.png`, p);
    }
    const bar = await p.js(`(() => { const w = document.documentElement.clientWidth; return [...$('strip').querySelectorAll('button')].filter((b) => { if (!b.checkVisibility()) return false; const r = b.getBoundingClientRect(); return r.left < -1 || r.right > w + 1 || b.scrollWidth > b.clientWidth + 1; }).map((b) => b.id || b.textContent).join(', '); })()`); if (bar) poor.push('the bar below: ' + bar);
    check(`it fits ${w}×${h} with letters of ${big}${name}`, !poor.length, poor.join('\n'));
    if (name && big === 26) { const left = await p.js(`['calling', 'sayTellRow', 'sayTellHow', 'callPart', 'careCalls'].map((i) => $(i).textContent.replaceAll(state.name, '').replaceAll('سارا', '')).filter((t) => /[\\u0600-\\u06ff]/.test(t)).join(' | ')`); check('no word of it is left in Persian', !left, left); }
  }

  // ---- a box from before
  await tv({ noCalls: true }); check('an older box has none of it', await P.sees(`$('calling').hidden && $('callPart').hidden && $('sayTellRow').hidden && !('call' in state)`)); await P.js(`go('home'); go('more'); go('sayPage'); $('say').value = 'سلام'`); await P.press('#sayNow');
  check('and gets a sentence as it always did', await until(async () => (await tv()).message?.text === 'سلام'));
}

(async () => {
  sim = spawn(process.execPath, [path.join(root, 'sim/server.js')], { env: { ...process.env, PORT }, stdio: 'inherit' }); await until(() => tv().catch(() => null)); chrome = await browser(DEBUG); await all();
})().catch((e) => check('all of it was gone through', false, e.stack)).finally(() => done('Calls and written messages', () => { chrome?.close(); sim?.kill(); }));
