'use strict';
// The phone's page in a real Chrome, with the simulator as the box and the real relay between them:
//   node tests/page.js              the checks
//   node tests/page.js --pictures   and the README's pictures, taken again
const { spawn } = require('child_process'), fs = require('fs'), path = require('path');
const { browser, check, done, sleep, until } = require('./chrome.js');
const { createRelay } = require('../relay/server.js');
const root = path.join(__dirname, '..'), images = process.argv.includes('--pictures') ? path.join(root, 'docs', 'images') : null;
const PORT = 8791, DEBUG = 9391, RELAY = 8792, KEY = 'a-key-for-this-test';
const BOX = `http://localhost:${PORT}`;

const post = (p, o, t) => fetch(BOX + p, { method: 'POST', headers: t ? { Authorization: 'Bearer ' + t } : {}, body: JSON.stringify(o) }).then(async (r) => ({ status: r.status, ...(await r.json()) }));
const get = (p, t) => fetch(BOX + p, { headers: { Authorization: 'Bearer ' + t } }).then((r) => r.json());
const tv = () => fetch(BOX + '/sim/tv').then((r) => r.json());

const kids = []; let relay, chrome;
(async () => {
  kids.push(spawn(process.execPath, [path.join(root, 'sim/server.js')], { env: { ...process.env, PORT }, stdio: 'inherit' }));
  chrome = await browser(DEBUG, images);
  const { page, profile } = chrome;
  relay = createRelay({ key: KEY, web: path.join(root, 'web', 'remote') }).listen(RELAY);
  await until(tv);

  // ---- pairing, and who the manager is
  const T = await page(960, 540, 1.5, false, BOX + '/tv');
  await T.shot('tv-home.png');
  await T.js(`send({ focus: 5 })`); check('the TV has a screen with every app', await T.sees(`document.querySelectorAll('#apps button').length === 6`)); await T.shot('tv-apps.png'); await T.js(`send({ key: 'back' })`);
  await T.js(`send({ focus: 4 })`);
  check('the first pairing says it makes a manager', await T.sees(`document.getElementById('owner')?.textContent.includes('می‌شود')`));
  const P = await page(390, 844, 2, true, `${BOX}/#${(await tv()).code}`);
  await P.fill({ phoneName: 'صدرا' }); await P.press('#pairForm button');
  await P.sees(`localStorage.getItem('token')`);
  const old = await P.js(`localStorage.getItem('token')`);
  check('the QR address pairs', /^[0-9a-f]{64}$/.test(old), old);
  await P.sees(`document.querySelectorAll('.tile').length === 4`); await P.shot('phone-apps.png');
  const names = () => P.js(`[...document.querySelectorAll('#allApps span')].map((s) => s.textContent).join()`);
  check('the phone lists every app of the TV, in the TV\'s order', await until(async () => await names() === (await tv()).apps.map((a) => a.label).join()), await names());
  await P.js(`document.getElementById('all').scrollIntoView()`); check('with the icons the TV has', await P.sees(`document.querySelectorAll('#allApps .installed').length === 6`));
  await P.shot('phone-all-apps.png', process.env.SHOTS);
  await P.press('#allApps button:nth-child(5)'); check('and opens them', await until(async () => (await tv()).showing === 'VLC')); await T.js(`send({ key: 'home' })`);
  const every = (await tv()).apps, some = (o) => fetch(BOX + '/sim/tv', { method: 'POST', body: JSON.stringify(o) });
  await some({ apps: every.filter((a) => a.pkg !== 'filimo').concat({ pkg: 'aparat', label: 'آپارات' }) });
  check('an app put on or taken off shows at once', await P.sees(`document.getElementById('allApps').textContent.includes('آپارات') && document.querySelectorAll('.tile').length === 3`) && await T.sees(`document.querySelectorAll('#grid button').length === 5`));
  await T.shot('tv-three.png', process.env.SHOTS); await some({ apps: every }); check('and its tile comes back with it', await P.sees(`document.querySelectorAll('.tile').length === 4`));
  await P.js(`go('keys')`); check('without the picture there are the arrows', await P.js(`document.getElementById('pad').getBoundingClientRect().width > 200`));
  await T.js(`send({ focus: 4 })`); await until(async () => (await tv()).code);
  check('a later pairing does not', !(await tv()).ownerNext);
  await T.sees(`document.getElementById('owner')`); await T.press('#owner'); await until(async () => (await tv()).ownerNext);
  const token = (await post('/api/pair', { code: (await tv()).code, name: 'صدرا' })).token;
  check('unless the TV says so', (await get('/api/state', token)).owner === true);
  await T.js(`send({ focus: 4 })`); await until(async () => (await tv()).code);
  const family = (await post('/api/pair', { code: (await tv()).code, name: 'مامان‌بزرگ' })).token;
  check('the next phone is family', (await get('/api/state', family)).owner === false);
  await P.js('localStorage.clear()'); await P.close();

  // ---- an iPhone's page on its home screen: nothing stored, the key in the address
  const I = await page(390, 844, 2, true, `${BOX}/#k=${token}`);
  check('the key in the address is taken', (await I.js(`localStorage.getItem('token')`)) === token);
  check('and the remote shows', await I.sees(`!document.getElementById('app').hidden && document.getElementById('pair').hidden`));
  const S = await page(390, 844, 2, true, BOX + '/', `Object.defineProperty(navigator, 'standalone', { value: false })`);
  check('Safari carries the key in the address', (await S.js('location.hash')) === '#k=' + token);
  await S.js('forget()'); check('a refused phone drops it', (await S.js('location.hash')) === ''); await S.close();
  await I.js(`localStorage.setItem('token', '${token}'); location.reload()`); await sleep(800);

  // ---- the settings
  await I.js(`go('more')`);
  check('the phones are listed', await I.sees(`document.querySelectorAll('#devices li').length === 3`));
  await I.shot('phone-settings.png');
  check('night gathering is the default', (await tv()).theme === 9 && await I.js("document.documentElement.dataset.theme === '9'"));
  check('only a manager can set the theme', (await post('/api/theme', { theme: 5 }, family)).status === 403);
  check('invalid theme is refused', (await post('/api/theme', { theme: 10 }, token)).status === 400);
  await I.press('#themePicker summary');
  check('all nine previews are available', await I.js("document.querySelectorAll('#themes button').length === 9"));
  for (let id = 1; id <= 9; id++) {
    await I.press('#themes button[data-theme="' + id + '"]');
    check('theme ' + id + ' reaches the TV and phone', await I.sees("document.querySelector('#themes [aria-pressed=true]').dataset.theme === '" + id + "'") &&
      await T.sees("document.getElementById('tv').dataset.theme === '" + id + "'"));
  }
  await I.press('#themePicker summary');
  await I.js(`[...document.querySelectorAll('#devices li')].find((l) => l.innerText.includes('(مدیر)') || l.textContent.includes('(مدیر)')).querySelector('button').click()`);
  check('an old entry goes, the phone in the hand cannot', await I.sees(`document.querySelectorAll('#devices li').length === 2 && document.querySelectorAll('#devices button').length === 1`));

  await I.js(`document.querySelectorAll('details').forEach((d) => { d.open = true; })`);
  await I.fill({ remindText: 'قطره‌ی چشم', remindTime: '21:30' }); await I.press('#remindForm button');
  check('a reminder is added', await I.sees(`document.querySelectorAll('#reminders li').length === 2`));
  check('and the one of the morning was seen', (await I.js(`document.querySelector('#reminders li').textContent`)).includes('«دیدم» را زد'));
  const soon = '07:45';
  await post('/api/reminders', { reminders: [...(await get('/api/reminders', token)).reminders, { text: 'قرص قند', time: soon }] }, token);
  await sleep(1200); check('a reminder waits for its time', !(await tv()).message); await fetch(BOX + '/sim/tv', { method: 'POST', body: JSON.stringify({ clock: soon }) });      // the pretend TV's own clock: nobody waits for the next minute
  check('it comes on the TV at its time', await until(async () => (await tv()).message?.text === 'قرص قند')); await T.shot('tv-reminder.png');
  await post('/api/key', { key: 'ok' }, token);
  check('and the manager sees when it was seen', (await get('/api/reminders', token)).reminders.find((r) => r.text === 'قرص قند').seen > 0);

  // two pictures of this very test, one larger than a TV
  const big = path.join(profile, 'big.png'), jpg = path.join(profile, 'wide.png');
  await T.shot('big.png', profile); await I.shot('wide.png', profile);
  await I.files('#photoFiles', [big, jpg]);
  await I.sees(`document.querySelectorAll('#photos button').length === 2`, 15); await I.js(`document.getElementById('photos').scrollIntoView()`);   // a small one is fetched when it is to be seen
  check('photos reach the box', await I.sees(`document.querySelectorAll('#photos img').length === 2`), await I.js(`document.getElementById('toast').textContent`));
  check('no larger than a TV', await I.js(`Promise.all([...document.querySelectorAll('#photos img')].map((i) => i.decode().then(() => Math.max(i.naturalWidth, i.naturalHeight) <= 1920))).then((a) => a.every(Boolean))`));
  await I.press('#photosShow'); check('and show on the TV', await until(async () => (await tv()).showing === 'عکس‌های خانواده'));
  await I.press('#photos button'); check('one is taken away', await I.sees(`document.querySelectorAll('#photos button').length === 1`));

  fs.writeFileSync(path.join(profile, 'app.apk'), Buffer.alloc(3e5, 7));
  await I.files('#apk', [path.join(profile, 'app.apk')]);
  check('an APK is sent', await I.sees(`document.getElementById('installSaid').textContent.includes('نصب')`, 12));

  // ---- the TV's picture on the phone, a finger on it, and writing
  await I.js(`go('keys')`);
  check('the TV shows on the phone', await I.sees(`!document.getElementById('live').hidden && document.getElementById('live').dataset.drawn > 0 && document.getElementById('live').width > 900`));
  await I.js(`document.getElementById('toast').hidden = true`); await I.shot('phone-live.png');
  // everything one steers with is there at once: on a small iPhone in its browser, an older one's app, and any of them turned sideways
  for (const [w, h] of [[375, 548], [320, 568], [375, 667], [390, 664], [844, 390], [667, 331]]) {
    await I.cdp('Emulation.setDeviceMetricsOverride', { width: w, height: h, deviceScaleFactor: 2, mobile: true }); await sleep(150);
    const out = await I.js(`(() => { const at = (q) => { const e = document.querySelector(q), r = e.getBoundingClientRect(); return r.width < 40 || r.top < -1 || r.bottom > innerHeight + 1 || r.left < -1 || r.right > innerWidth + 1 || !e.contains(document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2)) ? q + ' ' + [r.left, r.top, r.right, r.bottom].map(Math.round) : ''; };
      return ['#live', '#grow', '#back', '#write', '#strip [data-key=home]', '#strip [data-key=volup]', 'nav [data-tab=home]', ...(innerWidth > innerHeight ? [] : ['#pad [data-key=up]', '#pad [data-key=ok]', '#pad [data-key=down]'])].map(at).filter(Boolean).join('; '); })()`);
    check(`all of it is on a ${w}×${h} screen`, !out, out); await I.shot(`keys-${w}x${h}.png`, process.env.SHOTS);
  }
  await I.cdp('Emulation.setDeviceMetricsOverride', { width: 390, height: 844, deviceScaleFactor: 2, mobile: true });
  await I.js(`go('home')`); check('the other pages are without it', await I.js(`document.getElementById('live').hidden`));
  await I.js(`go('keys')`); check('and it is back at once', await I.js(`!document.getElementById('live').hidden`));
  // [side]: the picture lies on its side, and right on the TV is down on the phone
  const finger = (dx, dy, side) => I.js(`{ const l = document.getElementById('live'), r = l.getBoundingClientRect(), side = ${!!side}, k = Math.min((side ? r.height : r.width) / l.width, (side ? r.width : r.height) / l.height), q = l.width * k / 4, x = r.left + r.width / 2 + (side ? 0 : q), y = r.top + r.height / 2 + (side ? q : 0);
    l.setPointerCapture = () => {}; const go = (t, a, b) => l.dispatchEvent(new PointerEvent(t, { clientX: a, clientY: b, pointerId: 1, bubbles: true })); go('pointerdown', x, y); go('pointermove', x + ${dx}, y + ${dy}); go('pointerup', x + ${dx}, y + ${dy}); }`);
  await finger(0, 0); const at = await until(async () => (await tv()).tapped);
  check('a finger on it is one on the TV', at && Math.abs(at.x - 0.75) < 0.02 && Math.abs(at.y - 0.5) < 0.02, JSON.stringify(at));
  await finger(0, 60); check('a stroke is an arrow', await until(async () => (await tv()).last === 'down'));
  const set = (o) => fetch(BOX + '/sim/tv', { method: 'POST', body: JSON.stringify(o) });
  // ---- the picture on the whole phone, held upright and turned
  for (const [w, h] of [[390, 844], [375, 667], [375, 549], [844, 390], [667, 375], [549, 375]]) {
    await I.cdp('Emulation.setDeviceMetricsOverride', { width: w, height: h, deviceScaleFactor: 2, mobile: true });
    await I.press('#grow'); await sleep(250); const side = h > w;
    const r = await I.js(`(() => { const l = document.getElementById('live'), r = l.getBoundingClientRect(), long = ${side} ? r.height : r.width, short = ${side} ? r.width : r.height;
      const out = [...document.querySelectorAll('#bar button')].filter((b) => { const q = b.getBoundingClientRect(); return Math.min(q.width, q.height) < 40 || q.left < -1 || q.top < -1 || q.right > innerWidth + 1 || q.bottom > innerHeight + 1 || !b.contains(document.elementFromPoint(q.left + q.width / 2, q.top + q.height / 2)); }).map((b) => b.textContent.trim() || b.dataset.key);
      return { area: Math.min(long * 9 / 16, short) ** 2 * 16 / 9 / innerWidth / innerHeight, out }; })()`);
    check(`the picture fills a ${w}×${h} phone, with its keys beside it`, r.area > 0.7 && !r.out.length, JSON.stringify(r)); await I.shot(`full-${w}x${h}.png`, process.env.SHOTS); if (w === 844) await I.shot('phone-full.png');
    if (side && w === 390) {
      await set({ tapped: null }); await finger(0, 0, true); const at = await until(async () => (await tv()).tapped);
      check('a finger on it is still where it is on the TV', at && Math.abs(at.x - 0.75) < 0.02 && Math.abs(at.y - 0.5) < 0.02, JSON.stringify(at));
      await finger(0, 60, true); check('and down on the phone is right on the TV', await until(async () => (await tv()).last === 'right'), (await tv()).last);
      await finger(60, 0, true); check('and right on the phone is up', await until(async () => (await tv()).last === 'up'), (await tv()).last);
      await set({ dark: true }); check('its keys stay when a film is not shown', await I.sees(`document.getElementById('live').hidden && getComputedStyle(document.getElementById('unseen')).display !== 'none' && document.querySelector('#bar .go').getBoundingClientRect().width > 0`));
      await I.shot('full-dark.png', process.env.SHOTS); await set({ dark: false }); await I.sees(`!document.getElementById('live').hidden`);
    }
    await I.press('#shrink');
  }
  await I.cdp('Emulation.setDeviceMetricsOverride', { width: 390, height: 844, deviceScaleFactor: 2, mobile: true });
  check('and it is small again', await I.sees(`document.getElementById('live').getBoundingClientRect().height < 300 && !document.getElementById('app').classList.contains('full')`));
  await set({ old: true }); const had = Number(await I.js(`document.getElementById('live').dataset.drawn`)); await post('/api/message', { text: 'سلام' }, token);
  check('an older box\'s picture shows too', await I.sees(`document.getElementById('live').dataset.drawn > ${had}`)); await set({ old: false }); await post('/api/key', { key: 'back' }, token);
  await set({ dark: true }); check('a film that is not shown gives its place back', await I.sees(`document.getElementById('live').hidden`)); await set({ dark: false });
  await I.sees(`!document.getElementById('live').hidden`); await I.press('#grow');
  await set({ field: { id: 5, text: 'سل', hint: 'جست‌وجو', password: false } });
  check('a place to write in opens the writing', await I.sees(`!document.getElementById('textForm').hidden && document.getElementById('text').value === 'سل' && document.getElementById('text').placeholder === 'جست‌وجو' && document.getElementById('pad').hidden && !document.getElementById('app').classList.contains('full')`));
  await I.js(`{ const t = document.getElementById('text'); t.focus(); for (const v of ['سلا', 'سلام', 'سلام د', 'سلام دنیا']) { t.value = v; t.dispatchEvent(new Event('input')); } }`);
  check('each letter is on the TV at once', await until(async () => (await tv()).field?.text === 'سلام دنیا'));
  await I.shot('phone-writing.png'); await I.press('#textForm button');
  check('and the last key searches', await until(async () => (await tv()).showing === 'جست‌وجو: سلام دنیا') && await I.sees(`document.getElementById('textForm').hidden && !document.getElementById('pad').hidden`));
  await set({ field: { id: 6, text: '', hint: '', password: true } });
  check('a password is not read out', await I.sees(`document.getElementById('text').type === 'password'`)); await set({ field: null });
  check('and it closes when the TV is elsewhere', await I.sees(`document.getElementById('textForm').hidden`));
  await I.js(`go('more')`); await I.press('#autoUpdate'); check('the nightly update is turned off', await until(async () => (await tv()).autoUpdate === false));
  await I.js(`document.getElementById('leaving').open = true`);
  await I.press('#leave'); check('the box\'s own home screen is one press away', await until(async () => (await tv()).showing === 'صفحه‌ی خود باکس'));
  await I.press('#tvSettings'); check('so are the TV\'s settings', await until(async () => (await tv()).showing === 'تنظیمات'));
  await I.js(`window.confirm = (q) => { window.asked = q; return false; }`); await I.press('#remove'); await new Promise((r) => setTimeout(r, 400));
  check('Kashi is not removed without a yes', (await I.js(`window.asked`))?.includes('حذف شود') && (await tv()).showing === 'تنظیمات');
  await I.js(`window.confirm = () => true`); await I.press('#remove'); check('and with one the TV asks too', await until(async () => (await tv()).showing === 'حذف کاشی؟'));
  await post('/api/key', { key: 'home' }, token);
  await I.js(`window.old = true`); await set({ version: '0.3.1' }); check('a newer box gives a newer page', await I.sees(`!window.old && state?.version === '0.3.1'`));
  await I.js(`go('more')`); await I.sees(`document.querySelectorAll('#devices li').length === 2`); await I.js(`document.querySelectorAll('details').forEach((d) => { d.open = true; })`);
  await post('/api/key', { key: 'home' }, token);

  // ---- the relay
  await I.fill({ awayUrl: `http://127.0.0.1:${RELAY}`, awayKey: 'not-the-key-at-all' }); await I.press('#awayForm button');
  check('a wrong relay key is said', await I.sees(`document.getElementById('toast').textContent.includes('کلید رله')`));
  await I.fill({ awayKey: KEY }); await I.press('#awayForm button');
  check('the relay is joined', await I.sees(`state.away.up && !document.getElementById('linkMaker').hidden`, 12));
  const outside = await I.js(`document.getElementById('anywhereLink').href`);
  check('the address for everywhere carries the key after the #', outside.endsWith('#k=' + token), outside);

  const O = await page(390, 844, 2, true, outside);
  check('the remote works from another city', await O.sees(`document.querySelectorAll('.tile').length === 4 && document.getElementById('status').hidden`, 12));
  check('a remote theme change syncs with the phone at home', await O.js("chooseTheme(6).then(() => state.theme === 6)") && await I.sees("state.theme === 6", 12));
  await O.js("chooseTheme(9)");
  await O.press('.tile'); check('a tile opens its app from there', await until(async () => (await tv()).showing === 'YouTube'));
  check('every app is listed there too', await O.sees(`document.querySelectorAll('#allApps button').length > 3`));
  await O.js(`go('keys')`); check('the TV\'s picture goes that far', await O.sees(`!document.getElementById('live').hidden && document.getElementById('live').dataset.drawn > 0`, 12));
  await O.js(`go('more')`); await O.sees(`document.querySelectorAll('#devices li').length === 2`);
  check('its photos show there', await O.js(`document.querySelectorAll('details').forEach((d) => { d.open = true; }); document.getElementById('photos').scrollIntoView(); 1`) && await O.sees(`document.querySelectorAll('#photos img').length === 1`));
  check('sending a file is not offered there', await O.js(`document.getElementById('fromPhone').hidden`));
  check('nor cutting the line it came by', await O.js(`document.getElementById('awayOff').hidden`));

  // ---- a one-tap link, made there and tapped on a phone that was never paired
  await O.js(`navigator.share = (o) => { window.shared = o.url; return Promise.resolve(); }`);
  await O.fill({ makeValue: 'https://www.youtube.com/watch?v=abc', makeLabel: 'دیدن سریال', makeFor: '1,once' }); await O.press('#makeForm button');
  const link = await O.sees('window.shared');
  check('a link is made', /\/b\/[0-9a-f]{32}\/l#[0-9a-f]{32}$/.test(link), link);
  await O.js(`document.getElementById('linkMaker').scrollIntoView()`); await O.shot('phone-links.png');
  await post('/api/key', { key: 'home' }, token); await post('/api/vpn', { on: false }, token);
  const G = await page(390, 844, 2, true, link, `localStorage.clear()`);
  check('it shows one button with its name', await G.sees(`!document.getElementById('do').hidden && document.getElementById('do').textContent === 'دیدن سریال'`));
  check('and has done nothing yet', (await tv()).showing === null); await G.shot('phone-one-tap.png');
  await G.press('#do');
  check('one tap does it', await until(async () => { const s = await tv(); return s.showing === 'https://www.youtube.com/watch?v=abc' && s.vpn.wanted; }));
  check('and says so', await G.sees(`document.getElementById('said').textContent.includes('انجام شد')`));
  await G.press('#do'); check('a link for one time works once', await G.sees(`document.getElementById('said').textContent.includes('دیگر کار نمی‌کند')`));
  const pair = await fetch(outside.split('#')[0] + 'api/pair', { method: 'POST', body: '{}' });
  check('nobody pairs from outside', pair.status === 403);
  await I.press('#awayOff'); check('the relay is left', await I.sees(`!state.away.url && !document.getElementById('awayForm').hidden`));
})().catch((e) => check('the run finished', false, e.stack))
  .finally(() => done('Page', () => { kids.forEach((k) => k.kill()); chrome?.close(); relay?.closeAllConnections(); relay?.close(); }));
