'use strict';
// The phone's page in a real Chrome, with the simulator as the box and the real relay between them:
//   node tests/page.js              the checks
//   node tests/page.js --pictures   and the README's pictures, taken again
const { spawn } = require('child_process'), fs = require('fs'), path = require('path');
const { browser, check, done, sleep, until } = require('./chrome.js');
const { createRelay } = require('../relay/server.js'), { qr } = require('./qr.js');
const root = path.join(__dirname, '..'), images = process.argv.includes('--pictures') ? path.join(root, 'docs', 'images') : null;
const PORT = 8791, DEBUG = 9391, RELAY = 8792, KEY = 'a-key-for-this-test', HERE = '192.168.1.5-' + 'ab'.repeat(32), SITE = 'https://example.org/kashi-tv/';
const BOX = `http://localhost:${PORT}`;

const post = (p, o, t) => fetch(BOX + p, { method: 'POST', headers: t ? { Authorization: 'Bearer ' + t } : {}, body: JSON.stringify(o) }).then(async (r) => ({ status: r.status, ...(await r.json()) }));
const get = (p, t) => fetch(BOX + p, { headers: { Authorization: 'Bearer ' + t } }).then((r) => r.json());
const tv = () => fetch(BOX + '/sim/tv').then((r) => r.json());

const kids = []; let relay, chrome;
(async () => {
  kids.push(spawn(process.execPath, [path.join(root, 'sim/server.js')], { env: { ...process.env, PORT, HERE, SITE }, stdio: 'inherit' }));
  chrome = await browser(DEBUG, images);
  const { page, profile } = chrome;
  relay = createRelay({ key: KEY, web: path.join(root, 'web', 'remote') }).listen(RELAY);
  await until(tv);

  // ---- pairing
  const T = await page(960, 540, 1.5, false, BOX + '/tv');
  await T.shot('tv-home.png');
  await T.js(`send({ focus: 5 })`); check('the TV has a screen with every app', await T.sees(`document.querySelectorAll('#apps button').length === 6`)); await T.shot('tv-apps.png'); await T.js(`send({ key: 'back' })`);
  await T.js(`send({ focus: 4 })`);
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
  const pair = async (name) => { await T.js(`send({ focus: 4 })`); return (await post('/api/pair', { code: await until(async () => (await tv()).code), name })).token; };
  const token = await pair('صدرا'), family = await pair('مامان‌بزرگ');
  check('every phone has the settings', (await get('/api/state', token)).owner && (await get('/api/state', family)).owner);
  // the TV's clock, put right by any page that sees it wrong
  const right = async () => Math.abs((await tv()).slow) < 5000;
  await P.js(`clockSent = 0`); await some({ slow: -3 * 864e5 }); check('a clock that woke in the past is put right by itself', await until(right));
  // a box from before 0.4
  await some({ old: true }); await P.sees(`!('clock' in state)`); await P.js(`go('more')`);
  check('an older box keeps them for its owner', !(await get('/api/state', family)).owner && await P.js(`tab === 'more'`));
  check('and is asked for nothing it does not know', await P.sees(`document.querySelectorAll('#reminders li').length === 1 && document.querySelectorAll('#reminders button').length === 1 && ['clock', 'wifi', 'invite', 'sayAbroad'].every((id) => document.getElementById(id).hidden)`));
  await P.shot('old-settings.png', process.env.SHOTS);
  await P.fill({ say: 'سلام', sayTime: '23:58' }); await P.press('#sayLater'); check('its reminder is for every day', await P.sees(`document.querySelectorAll('#reminders li').length === 2`) && (await P.js(`document.getElementById('reminders').textContent.includes('هر روز')`)) === false);
  await P.fill({ say: 'سلام' }); await P.press('#sayNow'); check('and its message as before', await until(async () => (await tv()).message?.text === 'سلام') && !(await tv()).message.ring);
  await P.js(`saveReminders((all) => all.filter((r) => r.text !== 'سلام'))`); await some({ old: false }); await T.js(`send({ key: 'home' })`);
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
  check('no phone is said to be above the others', !(await I.js(`document.body.textContent`)).includes('مدیر'));
  check('any phone can set the theme', (await post('/api/theme', { theme: 9 }, family)).status === 200);
  check('invalid theme is refused', (await post('/api/theme', { theme: 10 }, token)).status === 400);
  await I.press('#themePicker summary');
  check('all nine previews are available', await I.js("document.querySelectorAll('#themes button').length === 9"));
  for (let id = 1; id <= 9; id++) {
    await I.press('#themes button[data-theme="' + id + '"]');
    check('theme ' + id + ' reaches the TV and phone', await I.sees("document.querySelector('#themes [aria-pressed=true]').dataset.theme === '" + id + "'") &&
      await T.sees("document.getElementById('tv').dataset.theme === '" + id + "'"));
  }
  await I.press('#themePicker summary');
  // hidden by whom they are too much for, on that phone only
  await I.press('#hideMore'); check('the settings can be hidden on this phone', await I.sees(`document.getElementById('moreTab').hidden && document.getElementById('more').hidden && !document.getElementById('home').hidden`));
  await I.js(`location.reload()`); await sleep(500); check('and stay so', await I.sees(`document.querySelectorAll('.tile').length === 4 && document.getElementById('moreTab').hidden && !document.getElementById('showMore').hidden`));
  await I.js(`document.getElementById('showMore').scrollIntoView()`); await I.shot('show-settings.png', process.env.SHOTS);
  check('a small button at the very end brings them back', await I.js(`document.getElementById('home').lastElementChild.id === 'showMore'`)); await I.press('#showMore');
  check('at once', await I.sees(`!document.getElementById('moreTab').hidden && !document.getElementById('more').hidden && document.getElementById('showMore').hidden && document.querySelectorAll('#devices li').length === 3`));

  await I.js(`[...document.querySelectorAll('#devices li')].find((l) => l.querySelector('button')).querySelector('button').click()`);
  check('an old entry goes, the phone in the hand cannot', await I.sees(`document.querySelectorAll('#devices li').length === 2 && document.querySelectorAll('#devices button').length === 1`));

  // ---- a sentence on the TV: now, or at its hour
  const set = (o) => fetch(BOX + '/sim/tv', { method: 'POST', body: JSON.stringify(o) }), toast = (text) => I.sees(`document.getElementById('toast').textContent.includes('${text}')`);
  const line = (text) => I.js(`[...document.querySelectorAll('#reminders li')].find((l) => l.textContent.includes('${text}'))?.textContent`), under = (text, n) => I.js(`[...document.querySelectorAll('#reminders li')].find((l) => l.textContent.includes('${text}')).querySelectorAll('button')[${n}].click()`);
  await I.press('#sayNow'); check('nothing written is said', await toast('اول بنویس') && !(await tv()).message);
  await I.fill({ say: 'ناهار حاضر است' }); await I.press('#sayNow');
  check('a message comes this moment, with its sound', await until(async () => { const m = (await tv()).message; return m?.text === 'ناهار حاضر است' && m.ring; }) && await I.sees(`document.getElementById('say').value === ''`)); await post('/api/key', { key: 'ok' }, token);
  await set({ deaf: true }); await I.fill({ say: 'سلام' }); await I.press('#sayNow');
  check('one that did not come is not said to have', await toast('نیامد') && await I.js(`document.getElementById('say').value === 'سلام'`)); await set({ deaf: false });
  const wall = (await tv()).wall, shift = (min) => new Date(Date.parse(wall + 'Z') + min * 6e4).toISOString().slice(11, 16), soon = shift(9);
  await I.fill({ say: 'قرص قند', sayTime: soon }); await I.press('#sayLater');
  check('a reminder is added', await I.sees(`document.querySelectorAll('#reminders li').length === 2`) && (await line('قرص قند')).includes('هر روز'));
  check('and the one of the morning was seen', (await line('قرص فشار')).includes('«دیدم» را زد'));
  await I.shot('settings-reminders.png', process.env.SHOTS);
  await sleep(600); check('it waits for its time', !(await tv()).message);
  await I.js(`clockSent = Date.now()`); await set({ clock: soon });      // the pretend TV's own clock: nobody waits for the next minute, nor may the page put it right
  check('it comes on the TV at its time', await until(async () => { const m = (await tv()).message; return m?.text === 'قرص قند' && m.ring; })); await T.shot('tv-reminder.png'); await set({ slow: 0 });
  await I.js(`readReminders()`); check('the phone says it is still there', (await line('قرص قند')).includes('هنوز'));
  await post('/api/key', { key: 'ok' }, token); check('and, by itself, when it was seen', await until(async () => (await line('قرص قند')).includes('«دیدم» را زد')));
  await under('قرص قند', 0); check('it can be sent again this moment', await until(async () => (await tv()).message?.text === 'قرص قند')); await post('/api/key', { key: 'ok' }, token);
  await I.js(`document.getElementById('sayOnce').checked = true`); await I.fill({ say: 'دکتر', sayTime: (await tv()).wall.slice(11) }); await I.press('#sayLater');
  check('one for this very minute comes now', await until(async () => (await tv()).message?.text === 'دکتر') && (await get('/api/reminders', token)).reminders.find((r) => r.text === 'دکتر').once === true); await post('/api/key', { key: 'ok' }, token);
  check('and is for one time', await until(async () => (await line('دکتر')).includes('فقط یک بار')));
  // another phone added one meanwhile
  await post('/api/reminders', { reminders: [...(await get('/api/reminders', family)).reminders, { text: 'قطره‌ی چشم', time: '21:30' }] }, family);
  await under('دکتر', 1); check('one is taken off, and that of another phone stays', await I.sees(`!document.getElementById('reminders').textContent.includes('دکتر') && document.getElementById('reminders').textContent.includes('قطره‌ی چشم')`));

  // ---- the TV's clock
  const clock = (id) => I.js(`document.getElementById('${id}').textContent`), zone = await I.js('ZONE'); await set({ zone });
  await I.js(`document.getElementById('clock').open = true; document.getElementById('clock').scrollIntoView(); refresh()`); check('the TV\'s clock is told', await I.sees(`document.getElementById('clockSaid').textContent === 'درست است.'`));
  await I.shot('settings-clock.png', process.env.SHOTS);
  check('what the answer took is not its fault', await I.js(`(() => { const { now } = state.clock; state.clock.now = Date.now() - 9e4; readClock(Date.now() - 1e5); state.clock.now = now; return ahead === 0; })()`));
  await I.js(`clockSent = Date.now()`); await set({ slow: -26 * 36e5 }); check('a wrong one is said to be wrong', await I.sees(`document.getElementById('clockSaid').textContent.includes('اشتباه است') && document.getElementById('clockNow').textContent === 'اشتباه است'`), await clock('clockSaid'));
  await I.shot('settings-clock-wrong.png', process.env.SHOTS); check('and is not set over and over', !await right());
  await I.press('#clockSame'); check('one press puts it right', await until(right) && await I.sees(`document.getElementById('clockSaid').textContent === 'درست است.'`));
  await I.js(`{ const z = document.getElementById('clockZone'); z.value = 'Asia/Kabul'; z.dispatchEvent(new Event('change')); }`);
  check('a TV in another country keeps its own', await until(async () => (await tv()).zone === 'Asia/Kabul') && await I.sees(`document.getElementById('clockSaid').textContent.includes('کابل') && !document.getElementById('sayAbroad').hidden`)); await I.shot('settings-clock-abroad.png', process.env.SHOTS);
  await I.press('#clockSame'); check('or takes the phone\'s', await until(async () => (await tv()).zone === zone) && await I.sees(`document.getElementById('sayAbroad').hidden && document.getElementById('clockZone').value === '${zone}'`));
  await I.press('#clockByHand'); check('or is set on the TV itself', await until(async () => (await tv()).showing === 'تنظیمات ساعت'));

  // ---- its Wi-Fi
  const net = (name) => I.js(`[...document.querySelectorAll('.net')].find((b) => b.textContent.includes('${name}')).click()`), said = (text) => I.sees(`document.querySelector('#nets [role=status]')?.textContent.includes('${text}')`);
  const again = async (o) => { await set(o); await I.js(`{ const w = document.getElementById('wifi'); w.open = false; document.getElementById('wifiSaid').textContent = ''; setTimeout(() => { w.open = true; }, 60); }`); await I.sees(`/تلویزیون (به|با)/.test(document.getElementById('wifiSaid').textContent)`); };
  check('it says it is on a cable', await clock('wifiNow') === 'با کابل'); check('the networks are not looked for before one asks', await I.js(`wifi === null`));
  await again({}); check('then they are listed, the strongest first', await I.js(`document.querySelectorAll('.net').length === 4 && document.querySelector('.net').textContent.includes('Khaneh') && document.querySelectorAll('.net [aria-label="رمز می‌خواهد"]').length === 2`));
  await net('Mehman'); check('one with a lock asks for its password, as it is typed', await I.js(`(() => { const i = document.querySelector('.join input'); return i.type === 'text' && i.getAttribute('autocomplete') === 'off' && i.getAttribute('autocapitalize') === 'none' && document.activeElement === i; })()`));
  await I.js(`document.getElementById('wifi').scrollIntoView()`); await I.shot('settings-wifi.png', process.env.SHOTS);
  const password = (v) => I.js(`document.querySelector('.join input').value = '${v}'; document.querySelector('.join button').click(); document.getElementById('wifiAll').disabled`);
  check('while it connects nothing else can be pressed', await password('12345687') && await said('دارد وصل می‌شود'));
  check('a wrong password is said, and stays to be mended', await said('رمز درست نیست') && await I.js(`document.querySelector('.join input').value === '12345687' && !document.getElementById('wifiAll').disabled`)); await I.shot('settings-wifi-wrong.png', process.env.SHOTS);
  await password('12345678'); check('the right one connects', await until(async () => (await tv()).ssid === 'Mehman 5G') && await I.sees(`document.getElementById('wifiSaid').textContent.includes('Mehman 5G') && !document.querySelector('.join')`));
  await net('Khaneh'); check('one it knows needs one tap', await until(async () => (await tv()).ssid === 'Khaneh'));
  await again({ wired: false }); check('without the cable its name is there', (await clock('wifiNow')).includes('Khaneh'));
  await net('Cafe'); check('a phone that may lose the TV is told before', await said('این گوشی را هم') && (await tv()).ssid === 'Khaneh'); await I.shot('settings-wifi-move.png', process.env.SHOTS);
  await I.press('.join button'); check('and it goes', await until(async () => (await tv()).ssid === 'Cafe Bagh'), (await tv()).ssid); await I.sees(`!document.querySelector('.join')`);
  await net('Khaneh'); await I.js(`{ const was = way.request; way.request = (p, o) => (p === 'wifi' && o.method === 'POST' ? Promise.reject(new TypeError('gone')) : was(p, o)); document.querySelector('.join button').click(); way.request = was; }`);
  check('no answer from there is no failure, and is explained', await said('شاید تلویزیون رفته'));
  await again({ can: 'name', wired: true, ssid: '' }); check('a TV that cannot list them asks for the name', await I.js(`document.querySelectorAll('.net').length === 0 && document.querySelectorAll('.join input').length === 2`)); await I.shot('settings-wifi-name.png', process.env.SHOTS);
  await I.js(`{ const [n, p] = document.querySelectorAll('.join input'); n.value = 'Mehman 5G'; p.value = '12345678'; document.querySelector('.join button').click(); }`); check('and takes it', await until(async () => (await tv()).ssid === 'Mehman 5G')); await I.sees(`!document.getElementById('wifiAll').disabled`);
  await I.js(`document.querySelectorAll('.join input')[1].value = '12345678'; go('home'); go('more')`); check('no password is left behind', await I.js(`[...document.querySelectorAll('#nets input')].every((i) => !i.value) && !JSON.stringify(localStorage).includes('12345678')`));
  await I.sees(`!document.getElementById('wifiAgain').disabled`); await set({ setup: false }); await I.sees(`document.getElementById('setup').textContent.includes('تنظیم خودکار')`); await again({ can: '' });
  check('one that does not allow it says what would', await I.sees(`document.getElementById('wifiSaid').textContent.includes('نمی‌گذارد') && document.getElementById('wifiSaid').textContent.includes('تنظیم خودکار') && document.getElementById('wifiAgain').hidden`)); await I.shot('settings-wifi-cannot.png', process.env.SHOTS);
  await I.press('#wifiThere'); check('and opens its own page of it', await until(async () => (await tv()).showing === 'تنظیمات وای‌فای'));
  await again({ setup: true, can: 'list', ssid: '' }); await post('/api/key', { key: 'home' }, token);

  // ---- all of the settings on small phones
  await I.js(`document.querySelectorAll('details').forEach((d) => { d.open = true; })`); await net('Mehman');
  for (const [w, h] of [[320, 568], [375, 549]]) {
    await I.cdp('Emulation.setDeviceMetricsOverride', { width: w, height: h, deviceScaleFactor: 2, mobile: true }); await sleep(150);
    const out = await I.js(`[...document.querySelectorAll('#more *')].filter((e) => { const r = e.getBoundingClientRect(); return r.width && (r.left < 0 || r.right > innerWidth || (e.matches('button, select, summary, input:not([type=checkbox], [type=radio])') && r.height < 42)); }).map((e) => e.tagName + '#' + (e.id || e.textContent.trim().slice(0, 30))).join('; ') + (document.getElementById('more').scrollWidth > innerWidth ? ' too wide' : '')`);
    check(`the settings fit a ${w}×${h} phone, with large targets`, !out, out);
    for (const id of ['more', 'wifi', 'clock', 'invite', 'awayForm', 'hideMore']) { await I.js(`document.getElementById('${id}').scrollTop = 0; document.getElementById('${id}').scrollIntoView()`); await I.shot(`settings-${w}-${id}.png`, process.env.SHOTS); }
  }
  await I.cdp('Emulation.setDeviceMetricsOverride', { width: 390, height: 844, deviceScaleFactor: 2, mobile: true });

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
  // ---- a sign-in page's QR code on the TV
  const ACT = 'https://yt.be/activate?c=ABCD-EFGH', card = () => I.js(`(() => { const q = (i) => document.getElementById(i); return { there: !q('qr').hidden, says: q('qrOpen').textContent, to: q('qrOpen').href, arrows: !q('pad').hidden, away: q('qrAway').textContent }; })()`);
  const D = await page(960, 540, 1, false, 'data:text/html,');
  await D.js(`document.body.style = 'margin:0;height:100vh;background:#20242b;color:#fff;font:700 34px sans-serif;display:flex;align-items:center;justify-content:center;gap:70px'; document.body.innerHTML = '<div>Sign in with your phone<p style="font-size:52px;letter-spacing:4px">ABCD-EFGH</p></div><svg viewBox="-4 -4 49 49" width="300" style="background:#fff"><path d="${qr(ACT).flatMap((row, y) => row.map((on, x) => (on ? `M${x} ${y}h1v1h-1z` : ''))).join('')}"/></svg>'`);
  const still = (await D.cdp('Page.captureScreenshot', { format: 'png' })).result.data; await D.close();
  await I.press('#grow'); await set({ still, qr: ACT });
  check('a sign-in page on the TV is a button on the phone', await I.sees(`!document.getElementById('qr').hidden && document.getElementById('pad').hidden && !document.getElementById('app').classList.contains('full')`) && (({ says, to }) => says === 'ورود به یوتیوب با این گوشی' && to === ACT)(await card()), JSON.stringify(await card()));
  check('and a link of its own, that tells nobody where it was', await I.js(`(({ target, rel }) => target === '_blank' && /noopener/.test(rel) && /noreferrer/.test(rel))(document.getElementById('qrOpen'))`));
  await I.sees(`document.getElementById('live').dataset.drawn > 0`); await sleep(400); await I.shot('phone-signin.png');
  for (const [w, h] of [[375, 548], [320, 568], [844, 390], [667, 331]]) {
    await I.cdp('Emulation.setDeviceMetricsOverride', { width: w, height: h, deviceScaleFactor: 2, mobile: true }); await sleep(150);
    await I.js(`document.getElementById('keys').scrollTop = 0`); await I.shot(`signin-${w}x${h}.png`, process.env.SHOTS);
    check(`it can be reached on a ${w}×${h} screen`, await I.js(`['qrOpen', 'back'].every((i) => { const e = document.getElementById(i); e.scrollIntoView({ block: 'nearest' }); const r = e.getBoundingClientRect(); return r.height >= 40 && r.left > -1 && r.right < innerWidth + 1 && e.contains(document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2)); })`));
  }
  await I.cdp('Emulation.setDeviceMetricsOverride', { width: 390, height: 844, deviceScaleFactor: 2, mobile: true });
  await I.press('#qrAway'); check('the arrows can be had back beside it', (({ there, arrows }) => !there && arrows)(await card()));
  await set({ qr: null }); await sleep(400); await set({ qr: ACT }); await I.sees(`!document.getElementById('qr').hidden`);
  await set({ field: { id: 7, text: '', hint: 'ایمیل', password: false } }); check('writing comes before it', await I.sees(`document.getElementById('qr').hidden && !document.getElementById('textForm').hidden`));
  await set({ field: null }); check('and it is back after that', await I.sees(`!document.getElementById('qr').hidden && document.getElementById('textForm').hidden`));
  await set({ qr: null }); check('and it goes with the page on the TV', await I.sees(`document.getElementById('qr').hidden && !document.getElementById('pad').hidden`));
  // whose page it is goes by the address alone
  const named = async (url) => { await I.js(`drawQr(${JSON.stringify(url)})`); const c = await card(); return c.there ? c.says.replace(/[\u2068\u2069]/g, '') : null; };
  for (const [url, says] of [['https://www.youtube.com/activate?user_code=AB', 'ورود به یوتیوب با این گوشی'], ['https://www.google.com/device', 'ورود به گوگل با این گوشی'], ['https://accounts.google.com/o/oauth2/device', 'ورود به گوگل با این گوشی'], ['https://www.netflix.com/tv8', 'ورود به نتفلیکس با این گوشی'],
    ['https://www.youtube.com/qr/tv-devices', 'باز کردن www.youtube.com روی این گوشی'], ['https://www.youtube.com/watch?v=x', 'باز کردن www.youtube.com روی این گوشی'], ['https://yt.be.example.com/activate', 'باز کردن yt.be.example.com روی این گوشی'], ['https://yt.be@example.com/activate', 'باز کردن example.com روی این گوشی'], ['https://example.com/youtube.com/activate', 'باز کردن example.com روی این گوشی'],
    ['http://yt.be/activate', null], ['javascript:alert(1)', null], ['WIFI:S:x;;', null], [null, null]]) { const got = await named(url); check(`${url} → ${says}`, got === says, got); }
  await named('https://example.com/x'); check('any other code leaves the arrows where they are', (await card()).arrows && (await card()).away === 'نمی‌خواهم'); await I.shot('qr-other.png', process.env.SHOTS);
  await I.js(`localStorage.setItem('kashi-plain', '1')`); check('and is not shown where the settings are hidden', await named('https://example.com/y') === null && await named('https://www.youtube.com/x') !== null && await named(ACT) === 'ورود به یوتیوب با این گوشی');
  await I.js(`localStorage.removeItem('kashi-plain'); drawQr(null)`); await set({ still: null });
  await I.js(`go('more')`); await I.press('#autoUpdate'); check('the nightly update is turned off', await until(async () => (await tv()).autoUpdate === false));
  await I.js(`document.getElementById('leaving').open = true`);
  await I.press('#leave'); check('the box\'s own home screen is one press away', await until(async () => (await tv()).showing === 'صفحه‌ی خود باکس'));
  await I.press('#tvSettings'); check('so are the TV\'s settings', await until(async () => (await tv()).showing === 'تنظیمات'));
  await I.js(`window.confirm = (q) => { window.asked = q; return false; }`); await I.press('#remove'); await new Promise((r) => setTimeout(r, 400));
  check('Kashi is not removed without a yes', (await I.js(`window.asked`))?.includes('حذف شود') && (await tv()).showing === 'تنظیمات');
  await I.js(`window.confirm = () => true`); await I.press('#remove'); check('and with one the TV asks too', await until(async () => (await tv()).showing === 'حذف کاشی؟'));
  await post('/api/key', { key: 'home' }, token);
  await I.js(`window.old = true`); await set({ version: '0.4.1' }); check('a newer box gives a newer page', await I.sees(`!window.old && state?.version === '0.4.1'`));
  await I.js(`go('more')`); await I.sees(`document.querySelectorAll('#devices li').length === 2`); await I.js(`document.querySelectorAll('details').forEach((d) => { d.open = true; })`);
  await post('/api/key', { key: 'home' }, token);

  // ---- an invitation, for a phone that is not beside the TV
  await I.js(`navigator.share = (o) => { window.shared = o.url; return Promise.resolve(); }`);
  const invite = async () => { await I.js(`window.shared = null; document.getElementById('invite').click()`); return I.sees('window.shared'); };
  const near = await invite(); check('another phone is invited', new RegExp('^' + SITE + '#i=[0-9a-f]{32}-' + HERE + '-$').test(near), near); check('and it says that without a relay that is for home', (await clock('inviteText')).includes('در خانه'));

  // ---- the relay
  await I.fill({ awayUrl: `http://127.0.0.1:${RELAY}` }); await I.press('#awayForm button');
  check('an address alone is asked for its key', await toast('کلید رله') && await I.js(`!document.getElementById('awayKeyRow').hidden && !state.away.url`));
  await I.fill({ awayKey: 'not-the-key-at-all' }); await I.press('#awayForm button');
  check('a wrong relay key is said', await toast('کلید رله درست نیست'));
  await I.fill({ awayUrl: `http://127.0.0.1:${RELAY}#${KEY}`, awayKey: '' }); await I.press('#awayForm button');
  check('the relay is joined', await I.sees(`state.away.up && !document.getElementById('linkMaker').hidden`, 12));
  const outside = await I.js(`document.getElementById('anywhereLink').href`);
  check('the address for everywhere carries the key after the #', outside.endsWith('#k=' + token), outside);
  const far = await invite(), at2 = outside.split('#')[0], [, code] = /#i=([0-9a-f]{32})-/.exec(far) || [];
  check('an invitation knows the relay too', far.endsWith(`-${HERE}-${encodeURIComponent(at2)}`), far);
  const come = () => fetch(at2 + 'api/pair', { method: 'POST', body: JSON.stringify({ code, name: 'خاله' }) }).then(async (r) => ({ status: r.status, ...(await r.json()) }));
  const aunt = await come(); check('and pairs from another city', /^[0-9a-f]{64}$/.test(aunt.token) && (await get('/api/state', aunt.token)).owner); check('once', (await come()).status === 403);
  await post('/api/devices/remove', { id: (await get('/api/devices', aunt.token)).devices.find((d) => d.me).id }, token);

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
  await T.js(`send({ focus: 4 })`); const six = await until(async () => (await tv()).code);
  check('the TV\'s six figures do not pair from outside', (await fetch(at2 + 'api/pair', { method: 'POST', body: JSON.stringify({ code: six, name: 'x' }) })).status === 403); await post('/api/key', { key: 'back' }, token);
  await I.press('#awayOff'); check('the relay is left', await I.sees(`!state.away.url && !document.getElementById('awayForm').hidden`));
})().catch((e) => check('the run finished', false, e.stack))
  .finally(() => done('Page', () => { kids.forEach((k) => k.kill()); chrome?.close(); relay?.closeAllConnections(); relay?.close(); }));
