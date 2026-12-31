'use strict';
// The phone's page in a real Chrome, with the simulator as the box and the real relay between them:
//   node tests/page.js              the checks
//   node tests/page.js --pictures   and the README's pictures, taken again
// PART: only this part of them (1 to 5), after the pairing, with ports of its own: they can run beside each other. Without it all, one after the other.
const { spawn } = require('child_process'), crypto = require('crypto'), fs = require('fs'), os = require('os'), path = require('path');
const { browser, check, done, sleep, until, port } = require('./chrome.js');
const { createRelay } = require('../relay/server.js'), { qr } = require('./qr.js');
const root = path.join(__dirname, '..'), images = process.argv.includes('--pictures') ? path.join(root, 'docs', 'images') : null;
const PART = Number(process.env.PART || 0), runs = (n) => !PART || PART === n;
const PORT = port(PART ? 8860 + PART * 2 : 8791), DEBUG = port(PART ? 9450 + PART : 9391), RELAY = PORT + 1, KEY = 'a-key-for-this-test', HERE = '192.168.1.5-' + 'ab'.repeat(32), SITE = 'https://example.org/kashi-tv/';
const BOX = `http://localhost:${PORT}`;

const post = (p, o, t) => fetch(BOX + p, { method: 'POST', headers: t ? { Authorization: 'Bearer ' + t } : {}, body: JSON.stringify(o) }).then(async (r) => ({ status: r.status, ...(await r.json()) }));
const get = (p, t) => fetch(BOX + p, { headers: { Authorization: 'Bearer ' + t } }).then((r) => r.json());
const tv = () => fetch(BOX + '/sim/tv').then((r) => r.json());

const kids = [], picked = fs.mkdtempSync(path.join(os.tmpdir(), 'kashi-picked-')); let relay, chrome;
const lent = fs.mkdtempSync(path.join(os.tmpdir(), 'kashi-lent-'));          // the relay's list of those it is lent to
(async () => {
  kids.push(spawn(process.execPath, [path.join(root, 'sim/server.js')], { env: { ...process.env, PORT, HERE, SITE }, stdio: 'inherit' }));
  chrome = await browser(DEBUG, images);
  const { page, profile } = chrome;
  relay = createRelay({ key: KEY, version: '0.8.1', data: lent, lasting: true, hold: 2000, web: path.join(root, 'web', 'remote') }).listen(RELAY);
  await until(tv);

  // ---- pairing
  const T = await page(960, 540, 1.5, false, BOX + '/tv');
  await T.shot('tv-home.png');
  await T.js(`send({ focus: 5 })`); check('the TV has a screen with every app', await T.sees(`document.querySelectorAll('#apps button').length === 7`)); await T.shot('tv-apps.png'); await T.js(`send({ key: 'back' })`);
  await T.js(`send({ focus: 4 })`);
  const P = await page(390, 844, 2, true, `${BOX}/#${(await tv()).code}`);
  await P.fill({ phoneName: 'صدرا' }); await P.press('#pairForm button');
  await P.sees(`localStorage.getItem('token')`);
  const old = await P.js(`localStorage.getItem('token')`);
  check('the QR address pairs', /^[0-9a-f]{64}$/.test(old), old);
  await P.sees(`document.querySelectorAll('.tile').length === 4`); await P.shot('phone-apps.png');
  const names = () => P.js(`[...document.querySelectorAll('#allApps span')].map((s) => s.textContent).join()`);
  check('the phone lists every app of the TV, in the TV\'s order', await until(async () => await names() === (await tv()).apps.map((a) => a.label).join()), await names());
  await P.js(`document.getElementById('all').scrollIntoView()`); check('with the icons the TV has', await P.sees(`document.querySelectorAll('#allApps .installed').length === 7`));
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
  check('an older box keeps them for its owner', !(await get('/api/state', family)).owner && await P.js(`tab === 'more'`)); await P.js(`go('sayPage')`);
  check('and is asked for nothing it does not know', await P.sees(`document.querySelectorAll('#reminders li').length === 1 && document.querySelectorAll('#reminders button').length === 1 && ['clock', 'wifi', 'invite', 'sayAbroad', 'ways', 'nowOpen', 'nowToggle'].every((id) => document.getElementById(id).hidden) && ['netPage', 'accessPage'].every((p) => rowOf(p).hidden)`));
  check('its bar is the volume, play and home', await P.js(`[...document.querySelectorAll('#strip button')].filter((b) => b.offsetParent && !b.disabled).map((b) => b.dataset.key).join() === 'voldown,volup,play,home'`));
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
  await I.js(`localStorage.setItem('token', '${token}'); setTimeout(() => location.reload())`); await sleep(800);

  const LONG = { pkg: 'yt', title: 'طرز تهیه‌ی قورمه‌سبزی خوش‌رنگ و جاافتاده به روش مادربزرگ، قسمت دوازدهم', by: 'آشپزخانه‌ی ایرانی', state: 'playing', at: 754e3, length: 1834e3, can: ['toggle', 'seek', 'next', 'prev'] };
  const clock = (id) => I.js(`document.getElementById('${id}').textContent`);
  const set = (o) => fetch(BOX + '/sim/tv', { method: 'POST', body: JSON.stringify(o) }), toast = (text) => I.sees(`document.getElementById('toast').textContent.includes('${text}')`);

  if (runs(1)) {
  // ---- the settings
  await I.js(`go('more')`); await I.shot('phone-settings.png'); await I.js(`go('phonesPage')`);
  check('the phones are listed', await I.sees(`document.querySelectorAll('#devices li').length === 3`));
  check('night gathering is the default', (await tv()).theme === 9 && await I.js("document.documentElement.dataset.theme === '9'"));
  check('no phone is said to be above the others', !(await I.js(`document.body.textContent`)).includes('مدیر'));
  check('any phone can set the theme', (await post('/api/theme', { theme: 9 }, family)).status === 200);
  check('invalid theme is refused', (await post('/api/theme', { theme: 10 }, token)).status === 400);
  await I.js(`go('themePage')`); check('the TV writes as it was drawn', await I.sees(`$('lettersPart').checkVisibility() && document.querySelector('[data-letters][aria-pressed=true]').dataset.letters === '0'`));
  await I.press('[data-letters="2"]'); check('and larger where it is told to', await I.sees(`$('toast').textContent === 'نوشته‌های تلویزیون: خیلی درشت' && state.letters === 2`) && (await tv()).letters === 2 && await T.sees(`document.getElementById('tv').dataset.letters === '2'`)); await post('/api/letters', { size: 1 }, family); check('another phone hears of it', await I.sees(`document.querySelector('[data-letters][aria-pressed=true]').dataset.letters === '1'`, 8)); await I.js(`$('themePage').scrollTo(0, 0)`); await I.shot('phone-look.png', process.env.SHOTS);
  check('there is no fourth size', (await post('/api/letters', { size: 3 }, token)).status === 400); await set({ letters: null }); check('a box from before has one size', await I.sees(`$('lettersPart').hidden`, 8)); await set({ letters: 0 });
  check('all nine previews are available', await I.js("document.querySelectorAll('#themes button').length === 9"));
  for (let id = 1; id <= 9; id++) {
    await I.press('#themes button[data-theme="' + id + '"]');
    check('theme ' + id + ' reaches the TV and phone', await I.sees("document.querySelector('#themes [aria-pressed=true]').dataset.theme === '" + id + "'") &&
      await T.sees("document.getElementById('tv').dataset.theme === '" + id + "'"));
  }
  await I.js(`go('more')`);
  // hidden by whom they are too much for, on that phone only
  await I.press('#hideMore'); check('the settings can be hidden on this phone', await I.sees(`document.getElementById('moreTab').hidden && document.getElementById('more').hidden && !document.getElementById('home').hidden`));
  await I.js(`setTimeout(() => location.reload())`); await sleep(500); check('and stay so', await I.sees(`document.querySelectorAll('.tile').length === 4 && document.getElementById('moreTab').hidden && !document.getElementById('showMore').hidden`));
  await I.js(`document.getElementById('showMore').scrollIntoView()`); await I.shot('show-settings.png', process.env.SHOTS);
  check('a small button at the very end brings them back', await I.js(`document.getElementById('home').lastElementChild.id === 'showMore'`)); await I.press('#showMore');
  check('at once', await I.sees(`!document.getElementById('moreTab').hidden && !document.getElementById('more').hidden && document.getElementById('showMore').hidden`)); await I.js(`go('phonesPage')`); await I.sees(`document.querySelectorAll('#devices li').length === 3`);

  await I.js(`[...document.querySelectorAll('#devices li')].find((l) => l.querySelector('button')).querySelector('button').click()`);
  check('an old entry goes, the phone in the hand cannot', await I.sees(`document.querySelectorAll('#devices li').length === 2 && document.querySelectorAll('#devices button').length === 1`));

  // ---- a sentence on the TV: now, or at its hour
  const line = (text) => I.js(`[...document.querySelectorAll('#reminders li')].find((l) => l.textContent.includes('${text}'))?.textContent`), under = (text, n) => I.js(`[...document.querySelectorAll('#reminders li')].find((l) => l.textContent.includes('${text}')).querySelectorAll('button')[${n}].click()`);
  await I.js(`go('sayPage')`); await I.press('#sayNow'); check('nothing written is said', await toast('اول بنویس') && !(await tv()).message);
  // a box from before 0.17: a sentence is shown at once, or not at all (what stays until it is seen: page-calls.js)
  await set({ noCalls: true }); await I.sees(`!('call' in state)`); await I.fill({ say: 'ناهار حاضر است' }); await I.press('#sayNow');
  check('a message comes this moment, with its sound', await until(async () => { const m = (await tv()).message; return m?.text === 'ناهار حاضر است' && m.ring; }) && await I.sees(`document.getElementById('say').value === ''`)); await post('/api/key', { key: 'ok' }, token);
  await set({ deaf: true }); await I.fill({ say: 'سلام' }); await I.press('#sayNow');
  check('one that did not come is not said to have', await toast('نیامد') && await I.js(`document.getElementById('say').value === 'سلام'`)); await set({ deaf: false, noCalls: false }); await I.sees(`'call' in state`);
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
  await under('دکتر', 2); check('one is taken off, and that of another phone stays', await I.sees(`!document.getElementById('reminders').textContent.includes('دکتر') && document.getElementById('reminders').textContent.includes('قطره‌ی چشم')`));

  // ---- the TV's clock
  const zone = await I.js('ZONE'); await set({ zone });
  check('it says it is on a cable', (await clock('wifiNow')) === 'با کابل'); check('the networks are not looked for before one asks', await I.js(`wifi === null`));
  await I.js(`go('netPage'); document.getElementById('clock').scrollIntoView(); refresh()`); check('the TV\'s clock is told', await I.sees(`document.getElementById('clockSaid').textContent === 'درست است.'`));
  await I.shot('settings-clock.png', process.env.SHOTS);
  check('what the answer took is not its fault', await I.js(`(() => { const { now } = state.clock; state.clock.now = Date.now() - 9e4; readClock(Date.now() - 1e5); state.clock.now = now; return ahead === 0; })()`));
  await I.js(`clockSent = Date.now()`); await set({ slow: -26 * 36e5 }); check('a wrong one is said to be wrong', await I.sees(`document.getElementById('clockSaid').textContent.includes('اشتباه است') && document.getElementById('clockNow').textContent === 'ساعت اشتباه است'`), await clock('clockSaid'));
  await I.shot('settings-clock-wrong.png', process.env.SHOTS); check('and is not set over and over', !await right());
  await I.press('#clockSame'); check('one press puts it right', await until(right) && await I.sees(`document.getElementById('clockSaid').textContent === 'درست است.'`));
  await I.js(`{ const z = document.getElementById('clockZone'); z.value = 'Asia/Kabul'; z.dispatchEvent(new Event('change')); }`);
  check('a TV in another country keeps its own', await until(async () => (await tv()).zone === 'Asia/Kabul') && await I.sees(`document.getElementById('clockSaid').textContent.includes('کابل') && !document.getElementById('sayAbroad').hidden`)); await I.shot('settings-clock-abroad.png', process.env.SHOTS);
  await I.press('#clockSame'); check('or takes the phone\'s', await until(async () => (await tv()).zone === zone) && await I.sees(`document.getElementById('sayAbroad').hidden && document.getElementById('clockZone').value === '${zone}'`));
  await I.press('#clockByHand'); check('or is set on the TV itself', await until(async () => (await tv()).showing === 'تنظیمات ساعت'));

  // ---- its Wi-Fi
  const net = (name) => I.js(`[...document.querySelectorAll('.net')].find((b) => b.textContent.includes('${name}')).click()`), said = (text) => I.sees(`document.querySelector('#nets [role=status]')?.textContent.includes('${text}')`);
  const again = async (o) => { await set(o); await I.js(`go('more'); document.getElementById('wifiSaid').textContent = ''; setTimeout(() => go('netPage'), 60)`); await I.sees(`/تلویزیون (به|با)/.test(document.getElementById('wifiSaid').textContent)`); };
  await again({}); check('then they are listed, the strongest first', await I.js(`document.querySelectorAll('.net').length === 4 && document.querySelector('.net').textContent.includes('Khaneh') && document.querySelectorAll('.net [aria-label="رمز می‌خواهد"]').length === 2`));
  await net('Mehman'); check('one with a lock asks for its password, as it is typed', await I.js(`(() => { const i = document.querySelector('.join input'); return i.type === 'text' && i.getAttribute('autocomplete') === 'off' && i.getAttribute('autocapitalize') === 'none' && document.activeElement === i; })()`));
  await I.js(`document.getElementById('wifi').scrollIntoView()`); await I.shot('settings-wifi.png', process.env.SHOTS);
  const password = (v) => I.js(`document.querySelector('.join input').value = '${v}'; document.querySelector('.join button').click(); document.getElementById('wifiAll').disabled`);
  check('while it connects nothing else can be pressed', await password('12345687') && await said('دارد وصل می‌شود'));
  check('a wrong password is said, and stays to be mended', await said('رمز درست نیست') && await I.js(`document.querySelector('.join input').value === '12345687' && !document.getElementById('wifiAll').disabled`)); await I.shot('settings-wifi-wrong.png', process.env.SHOTS);
  await password('12345678'); check('the right one connects', await until(async () => (await tv()).ssid === 'Mehman 5G') && await I.sees(`document.getElementById('wifiSaid').textContent.includes('Mehman 5G') && !document.querySelector('.join')`));
  await net('Khaneh'); check('one it knows needs one tap', await until(async () => (await tv()).ssid === 'Khaneh'));
  // for a home it is not in yet
  const given = () => I.js(`[...document.querySelectorAll('#given li > span')].map((x) => x.textContent).join()`);
  check('it tells which ones it goes back to', await given() === 'Khaneh,Mehman 5G', await given());
  await I.press('#wifiLater'); await I.js(`{ const [n, p] = document.querySelectorAll('#given input'); n.value = 'Casa Abuela'; p.value = '87654321'; }`); await I.js(`document.getElementById('wifiKept').scrollIntoView()`); await I.shot('settings-wifi-later.png', process.env.SHOTS);
  await I.press('#given .join button'); check('one can be told beforehand', await I.sees(`document.querySelectorAll('#given li').length === 3 && !document.querySelector('#given input')`) && await given() === 'Casa Abuela,Khaneh,Mehman 5G' && (await tv()).ssid === 'Khaneh', await given()); await I.shot('settings-wifi-given.png', process.env.SHOTS);
  await I.js(`window.confirm = () => true; document.querySelector('#given button').click()`); check('and be forgotten', await I.sees(`document.querySelectorAll('#given li').length === 2`) && await given() === 'Khaneh,Mehman 5G');
  await again({ wired: false }); check('without the cable its name is there', (await clock('wifiNow')).includes('Khaneh'));
  await net('Cafe'); check('a phone that may lose the TV is told before', await said('این گوشی را هم') && (await tv()).ssid === 'Khaneh'); await I.shot('settings-wifi-move.png', process.env.SHOTS);
  await I.press('.join button'); check('and it goes', await until(async () => (await tv()).ssid === 'Cafe Bagh'), (await tv()).ssid); await I.sees(`!document.querySelector('.join')`);
  await net('Khaneh'); await I.js(`{ const was = way.request; way.request = (p, o) => (p === 'wifi' && o.method === 'POST' ? Promise.reject(new TypeError('gone')) : was(p, o)); document.querySelector('.join button').click(); way.request = was; }`);
  check('no answer from there is no failure, and is explained', await said('شاید تلویزیون رفته'));
  await again({ can: 'name', wired: true, ssid: '' }); check('a TV that cannot list them asks for the name', await I.js(`document.querySelectorAll('.net').length === 0 && document.querySelectorAll('.join input').length === 2`)); await I.shot('settings-wifi-name.png', process.env.SHOTS);
  await I.js(`{ const [n, p] = document.querySelectorAll('.join input'); n.value = 'Mehman 5G'; p.value = '12345678'; document.querySelector('.join button').click(); }`); check('and takes it', await until(async () => (await tv()).ssid === 'Mehman 5G')); await I.sees(`!document.getElementById('wifiAll').disabled`);
  await I.js(`document.querySelectorAll('.join input')[1].value = '12345678'; go('home')`); check('no password is left behind', await I.js(`[...document.querySelectorAll('#nets input')].every((i) => !i.value) && !JSON.stringify(localStorage).includes('12345678')`));
  await I.sees(`!document.getElementById('wifiAgain').disabled`); await set({ setup: false, noNow: true }); await I.sees(`document.getElementById('setup').textContent.includes('تنظیم خودکار')`); await again({ can: '' });
  check('one from before 0.10 that does not allow it says what would', await I.sees(`document.getElementById('wifiSaid').textContent.includes('نمی‌گذارد') && document.getElementById('wifiSaid').textContent.includes('تنظیم خودکار')`));
  await set({ noNow: false }); await I.sees(`'access' in state`); await again({});
  check('one that does not allow it says what would', await I.sees(`document.getElementById('wifiSaid').textContent.includes('نمی‌گذارد') && document.getElementById('wifiSaid').textContent.includes('همه را بده') && document.getElementById('wifiAgain').hidden`)); await I.shot('settings-wifi-cannot.png', process.env.SHOTS);
  await I.press('#wifiThere'); check('and opens its own page of it', await until(async () => (await tv()).showing === 'تنظیمات وای‌فای'));
  await again({ setup: true, can: 'list', ssid: '' }); await post('/api/key', { key: 'home' }, token);

  // ---- all of the settings on small phones; the parts of a list are in a line that is moved by itself
  await I.js(`document.querySelectorAll('details').forEach((d) => { d.open = true; })`); await set({ sees: false, usb: false, dev: false });
  for (const [w, h] of [[320, 568], [375, 549]]) {
    await I.cdp('Emulation.setDeviceMetricsOverride', { width: w, height: h, deviceScaleFactor: 2, mobile: true }); await sleep(150); const out = [];
    for (const p of ['more', ...await I.js(`[...document.querySelectorAll('#more [data-page]')].map((b) => b.dataset.page)`)]) {
      await I.js(`go('more'); go('${p}')`); await (p === 'accessPage' ? I.sees(`!$('steps').hidden`) : p === 'netPage' ? I.sees(`document.querySelector('.net')`) : sleep(120)); if (p === 'netPage') await net('Mehman');
      out.push(...await I.js(`[...document.querySelectorAll('#top *, #${p} *')].filter((e) => { const r = e.getBoundingClientRect(); return r.width && ((!e.parentNode.closest('.chips') && (r.left < 0 || r.right > innerWidth)) || (e.matches('button, select, summary, input:not([type=checkbox], [type=radio])') && r.height < 42)); }).map((e) => '${p} ' + e.tagName + '#' + (e.id || e.textContent.trim().slice(0, 30))).concat($('${p}').scrollWidth > innerWidth ? '${p} too wide' : [])`)); await I.js(`$('toast').hidden = true`); await I.shot(`settings-${w}-${p}.png`, process.env.SHOTS);
    }
    check(`the settings fit a ${w}×${h} phone, with large targets`, !out.length, out.join('; '));
  }
  await set({ sees: true, usb: true, dev: true });
  await I.cdp('Emulation.setDeviceMetricsOverride', { width: 390, height: 844, deviceScaleFactor: 2, mobile: true });

  // two pictures of this very test, one larger than a TV
  const big = path.join(profile, 'big.png'), jpg = path.join(profile, 'wide.png');
  await T.shot('big.png', profile); await I.shot('wide.png', profile);
  await I.js(`go('photosPage')`); await I.files('#photoFiles', [big, jpg]);
  await I.sees(`document.querySelectorAll('#photos button').length === 2`, 15); await I.js(`document.getElementById('photos').scrollIntoView()`);   // a small one is fetched when it is to be seen
  check('photos reach the box', await I.sees(`document.querySelectorAll('#photos img').length === 2`), await I.js(`document.getElementById('toast').textContent`));
  check('no larger than a TV', await I.js(`Promise.all([...document.querySelectorAll('#photos img')].map((i) => i.decode().then(() => Math.max(i.naturalWidth, i.naturalHeight) <= 1920))).then((a) => a.every(Boolean))`));
  await I.press('#photosShow'); check('and show on the TV', await until(async () => (await tv()).showing === 'عکس‌های خانواده'));
  await I.press('#photos button'); check('one is taken away', await I.sees(`document.querySelectorAll('#photos button').length === 1`));

  fs.writeFileSync(path.join(profile, 'app.apk'), Buffer.alloc(3e5, 7));
  await I.js(`go('appsPage')`); await I.files('#apk', [path.join(profile, 'app.apk')]);
  check('an APK is sent', await I.sees(`document.getElementById('installSaid').textContent.includes('نصب')`, 12));

  // ---- the TV's picture on the phone, a finger on it, and writing
  await I.js(`go('keys')`);
  check('the TV shows on the phone', await I.sees(`!document.getElementById('live').hidden && document.getElementById('live').dataset.drawn > 0 && document.getElementById('live').width > 900`));
  await I.js(`document.getElementById('toast').hidden = true`); await I.shot('phone-live.png');
  const tall = [];
  // everything one steers with is there at once: on a small iPhone in its browser, an older one's app, and any of them turned sideways
  for (const [w, h] of [[375, 548], [320, 568], [375, 667], [390, 664], [844, 390], [667, 331]]) {
    await I.cdp('Emulation.setDeviceMetricsOverride', { width: w, height: h, deviceScaleFactor: 2, mobile: true }); await sleep(150);
    for (const media of [null, LONG]) {
      await set({ media }); await I.js('refresh()'); await I.sees(`${media ? '' : '!'}$('strip').classList.contains('on')`); await sleep(100);
      const out = await I.js(`(() => { const at = (q) => { const e = document.querySelector(q), r = e.getBoundingClientRect(); return r.width < 40 || r.height < 40 || r.top < -1 || r.bottom > innerHeight + 1 || r.left < -1 || r.right > innerWidth + 1 || !e.contains(document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2)) ? q + ' ' + [r.left, r.top, r.right, r.bottom].map(Math.round) : ''; };
        return ['#live', '#grow', '#back', '#write', '#strip [data-key=home]', '#strip [data-key=volup]', '#strip [data-key=voldown]', ...(${!!media} ? ['#nowOpen', '#nowToggle'] : ['#nowKey']), 'nav [data-tab=home]', ...(innerWidth > innerHeight ? [] : ['#pad [data-key=up]', '#pad [data-key=ok]', '#pad [data-key=down]'])].map(at).filter(Boolean).concat($('keys').scrollHeight > $('keys').clientHeight + 1 ? 'it scrolls' : []).join('; '); })()`);
      check(`all of it is on a ${w}×${h} screen${media ? ', with something on' : ''}`, !out, out); await I.shot(`keys-${w}x${h}${media ? '-on' : ''}.png`, process.env.SHOTS); tall.push(await I.js(`$('strip').offsetHeight`));
    }
    const [bare, full] = tall.splice(0); if (h > w) check('what is on takes no more height than nothing', full <= bare, `${bare} ${full}`);
  }
  await set({ media: null }); await I.cdp('Emulation.setDeviceMetricsOverride', { width: 390, height: 844, deviceScaleFactor: 2, mobile: true });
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
  check('a place to write in opens the writing', await I.sees(`!document.getElementById('textForm').hidden && document.getElementById('text').value === 'سل' && document.getElementById('text').placeholder === 'جست‌وجو' && !document.getElementById('app').classList.contains('full')`));
  await I.js(`{ const t = document.getElementById('text'); t.focus(); for (const v of ['سلا', 'سلام', 'سلام د', 'سلام دنیا']) { t.value = v; t.dispatchEvent(new Event('input')); } }`);
  check('each letter is on the TV at once', await until(async () => (await tv()).field?.text === 'سلام دنیا'));
  // the arrows stay beside the words, on every phone, and with its keyboard up: what is left of the screen then is --room
  for (const [w, h, room] of [[390, 844, 0], [375, 548, 0], [320, 568, 0], [375, 667, 330], [390, 844, 470], [320, 568, 300]]) {
    await I.cdp('Emulation.setDeviceMetricsOverride', { width: w, height: h, deviceScaleFactor: 2, mobile: true }); await sleep(150);
    await I.js(`{ const r = document.documentElement; r.style.setProperty('--room', '${room}px'); r.toggleAttribute('data-typing', ${!!room}); }`); await sleep(150);
    const out = await I.js(`(() => { const bottom = ${room} || innerHeight; return ['#live', '#text', '#textForm button', ...['up', 'down', 'left', 'right'].map((k) => '#pad [data-key=' + k + ']')].filter((q) => { const e = document.querySelector(q), r = e.getBoundingClientRect(); return r.width < 40 || r.height < 40 || r.top < -1 || r.bottom > bottom + 1 || r.left < -1 || r.right > innerWidth + 1 || !e.contains(document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2)); }).join('; '); })()`);
    check(`the arrows are beside the words on a ${w}×${h} screen${room ? ' with its keyboard' : ''}`, !out, out); await I.shot(`writing-${w}x${h}-${room}.png`, process.env.SHOTS);
  }
  await I.js(`document.documentElement.toggleAttribute('data-typing', false)`); await I.cdp('Emulation.setDeviceMetricsOverride', { width: 390, height: 844, deviceScaleFactor: 2, mobile: true });
  await I.shot('phone-writing.png'); await I.press('#back');
  check('Back ends the writing, and the words stay', await I.sees(`document.getElementById('textForm').hidden && document.querySelector('#pad [data-key=ok]').getBoundingClientRect().width > 60`) && (await tv()).field?.text === 'سلام دنیا', JSON.stringify((await tv()).field));
  await I.press('#pad [data-key=ok]'); check('OK looks for them, and opens no keyboard on the TV', await until(async () => (await tv()).showing === 'جست‌وجو: سلام دنیا'), (await tv()).showing);
  await post('/api/key', { key: 'home' }, token); await set({ field: { id: 8, text: '', hint: '', password: false } }); await I.sees(`!document.getElementById('textForm').hidden`);
  await I.press('#pad [data-key=left]'); await I.js(`press('ok')`); await sleep(300); check('with no word yet OK is for the phone\'s keyboard', await I.js(`document.activeElement.id === 'text'`) && (await tv()).field && !(await tv()).showing, (await tv()).showing);
  await I.js(`{ const t = document.getElementById('text'); t.value = 'خبر'; t.dispatchEvent(new Event('input')); }`); await I.press('#pad [data-key=down]');
  check('an arrow leads from the words to what was found', await until(async () => !(await tv()).field) && await I.sees(`document.getElementById('textForm').hidden && document.getElementById('text').value === ''`));
  await set({ field: { id: 9, text: '', hint: '', password: false } }); await I.sees(`!document.getElementById('textForm').hidden`);
  await I.js(`{ const t = document.getElementById('text'); t.value = 'سلام دنیا'; t.dispatchEvent(new Event('input')); }`); await until(async () => (await tv()).field?.text === 'سلام دنیا'); await I.press('#textForm button');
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
  }

  if (runs(2)) {
  // ---- films and files
  {
    const film = async (name) => (await tv()).films.find((f) => f.title.includes(name)), change = (title, o) => set({ film: { title, set: o } });
    const row = (name) => `[...$('filmList').children].find((l) => l.textContent.includes('${name}'))`, text = (e) => I.js(`${e}?.textContent`), shown = (id) => `!$('${id}').hidden`;
    const button = (name, label) => I.js(`[...${row(name)}.querySelectorAll('button')].find((b) => b.textContent.includes('${label}')).click()`);
    const pick = (id, value) => I.js(`$('${id}').value = '${value}'; $('${id}').dispatchEvent(new Event('change'))`);
    await I.js(`go('home')`); await I.press('#filmsWay'); check('the films have a page, a press away from home', await I.sees(`tab === 'films' && $('topName').textContent === 'فیلم' && document.querySelectorAll('#filmList li').length === 4`));
    check('one half seen says how much is left', await I.sees(`${row('Matrix')}.textContent.includes('۱ ساعت و ۳۵ دقیقه مانده') && ${row('Matrix')}.textContent.includes('زیرنویس دارد')`), await text(row('Matrix')));
    check('one that failed says why', /سایت دیگر جواب نمی‌دهد/.test(await text(row('Khane')))); check('one that was seen says that it goes soon', /دیده شده.*به‌زودی پاک می‌شود/.test(await text(row('Bacheha'))));
    check('a film has its own picture, where there is one', await I.sees(`document.querySelectorAll('#filmList img').length === 1 && ${row('Matrix')}.querySelector('img')`)); check('and the line of how far it was seen lies on it', await I.js(`(() => { const p = ${row('Matrix')}.querySelector('.still'), m = p.querySelector('.meter')?.getBoundingClientRect(); return !!m && m.width > 40 && Math.abs(m.bottom - p.getBoundingClientRect().bottom) < 3; })()`));
    const part = async () => (await text(row('Shahrzad'))).match(/[۰-۹]+٪/)?.[0]; await I.js(`window.kept = ${row('Shahrzad')}`); const before = await part(); await change('Shahrzad', { got: 1e9 });
    check('one on its way is seen growing', await until(async () => await part() !== before) && await I.js(`window.kept === ${row('Shahrzad')}`), before);
    await I.shot('phone-films.png'); await I.shot('films-list.png', process.env.SHOTS);

    await I.press('#filmList .ready .film'); check('a tap plays it from where it was left', await until(async () => (({ playing }) => playing?.title === 'The Matrix (1999)' && playing.at > 40 * 6e4 && playing.at < 43 * 6e4)(await tv())));
    check('and the phone shows what plays', await I.sees(`${shown('playing')} && $('playTitle').textContent === 'The Matrix (1999)' && $('playAt').textContent.startsWith('۴۱:') && $('playLeft').textContent === '۲:۱۶:۰۰'`), await text(`$('playLine')`));
    await I.js(`$('films').scrollTo(0, 0)`); await I.shot('phone-film.png'); const at = async () => (await tv()).playing.at / 6e4;
    await I.press('#playPause'); check('it is held', await until(async () => (await tv()).playing.paused) && /ادامه/.test(await text(`$('playPause')`)));
    const held = await at(); await I.press('#playBack'); check('ten seconds back', await until(async () => Math.abs(await at() - held + 1 / 6) < .02)); await I.press('#playOn'); check('and on', await until(async () => Math.abs(await at() - held) < .02));
    await I.js(`{ const s = $('playSlide'); s.value = 60 * 6e4; s.dispatchEvent(new Event('input')); }`); check('a finger on the line shows where that is', await text(`$('playAt')`) === '۱:۰۰:۰۰' && Math.abs(await at() - held) < .02);
    await I.js(`$('playSlide').dispatchEvent(new Event('change'))`); check('and let go, the film is there', await until(async () => Math.abs(await at() - 60) < .05));
    check('its subtitles and sounds can be chosen', await I.js(`[...$('playSub').options].map((o) => o.textContent).join() + $('playSound').options.length`) === 'بدون زیرنویس,فارسی,English2');
    await pick('playSub', 1); await pick('playSound', 1); check('and are', await until(async () => (({ playing }) => playing.sub === 1 && playing.sound === 1)(await tv()))); await pick('playSub', -1); check('also none', await until(async () => (await tv()).playing.sub === -1));
    await I.press('#playPause'); await until(async () => !(await tv()).playing.paused); await I.press('#playStop'); check('it is stopped, and its place is kept', await I.sees(`$('playing').hidden`) && (await tv()).playing === null && Math.abs((await film('Matrix')).at / 6e4 - 60) < .2);
    await I.sees(`${row('Matrix')}.textContent.includes('۱ ساعت و ۱۶ دقیقه')`); await button('Matrix', 'از اول'); check('it can be begun again', await until(async () => (await tv()).playing?.at < 8000)); await post('/api/player', { do: 'stop' }, token);

    await I.js(`{ const s = ${row('Matrix')}.querySelector('select'); s.value = 'never'; s.dispatchEvent(new Event('change')); }`); check('when it goes can be changed', await until(async () => (await film('Matrix')).keep === 'never'));
    await button('Khane', 'دوباره'); check('one that failed is tried again', await until(async () => (await film('Khane')).state === 'coming') && await I.sees(`${row('Khane')}.textContent.includes('دارد دانلود می‌شود')`));
    await I.js(`window.yes = window.confirm; window.confirm = (q) => { window.asked = q; return false; }`); await button('Khane', 'نمی‌خواهم'); await sleep(300); check('nothing goes without a yes', (await I.js('asked')).includes('Khane') && !!(await film('Khane')));
    await I.js(`window.confirm = (q) => { window.asked = q; return true; }`); await button('Khane', 'نمی‌خواهم'); check('and with one it is gone', await until(async () => !(await film('Khane'))) && await I.sees(`!${row('Khane')}`));

    // by a link
    const link1 = async (url) => { await I.press('#filmByLink'); await I.fill({ filmUrl: url }); await I.press('#newGo'); };
    await I.press('#filmByLink'); check('it is asked when a new one is to go', await I.sees(`${shown('newKeep')} && $('newKeep').querySelectorAll('label').length === 4 && $('newKeep').querySelector(':checked').value === 'seen' && ${shown('filmUrlRow')} && $('newWays').hidden`));
    check('and where to keep it, with a flash in', await I.js(`[...$('placePick').querySelectorAll('label')].map((l) => l.textContent).join('|')`) === `خود باکس${await I.js(`size(films.places[0].free)`)} جا دارد|فلش SanDisk۱۷٫۲ گیگابایت جا دارد`); await I.shot('phone-film-link.png');
    await I.fill({ filmUrl: 'https://dl.example/Zire.Derakhtan.Zeytoun.1994.mkv' }); await I.js(`document.querySelector('[name=keep][value="7d"]').click(); document.querySelector('[name=place][value="1A2B-3C4D"]').click()`); await I.press('#newGo');
    check('a film\'s link is fetched by the box', await until(async () => (({ keep, place, from }) => `${keep} ${place} ${from}` === '7d 1A2B-3C4D link')(await film('Zeytoun') || {})) && await I.sees(`$('newFilm').hidden && ${row('Zeytoun')}`));
    await change('Zeytoun', { got: 1.1e9 }); check('and is there', await I.sees(`${row('Zeytoun')}.textContent.includes('۷ روز دیگر پاک می‌شود') && ${row('Zeytoun')}.textContent.includes('روی فلش')`), await text(row('Zeytoun')));
    await link1('dl.example/film/marmoulak.html'); check('a page is answered with its films', await I.sees(`${shown('choose')} && document.querySelectorAll('#chooseList button').length === 3 && $('newFilm').hidden`)); await I.shot('films-choose.png', process.env.SHOTS);
    await I.press('#chooseList button:nth-child(2)'); check('one of them is taken, to stay as the last one did', await until(async () => (({ name, keep }) => name === 'Marmoulak.2004.720p.mkv' && keep === '7d')(await film('Marmoulak') || {})) && await I.sees(`$('choose').hidden && ${shown('newWays')}`));
    await link1('https://dl.example/empty'); check('a page without one says so', await I.sees(`$('newSaid').textContent.includes('پیدا نشد') && ${shown('newFilm')} && !$('newGo').disabled`)); await I.press('#filmCancel');
    await link1('https://youtu.be/abc'); check('a YouTube link is opened on the TV instead', (await I.js('asked')).includes('یوتیوب') && await until(async () => (await tv()).showing === 'https://youtu.be/abc') && await I.sees(`$('newFilm').hidden`)); await post('/api/key', { key: 'home' }, token);
    await set({ flash: 'read' }); await I.js('loadFilms()'); await I.sees(`!films.places[1].write`); await I.press('#filmByLink'); check('a flash that takes nothing is not offered', await I.js(`$('newPlace').hidden`)); await I.press('#filmCancel'); await set({ flash: true });

    // from this phone. The line breaks twice: once with a piece, once with only its answer
    const make = (name, bytes) => { const b = crypto.randomBytes(bytes), p = path.join(picked, name); fs.writeFileSync(p, b); return { path: p, sum: crypto.createHash('md5').update(b).digest('hex') }; };
    const whole = async (name, f) => until(async () => (({ state, sum }) => state === 'ready' && sum === f.sum)(await film(name) || {}), 25);
    const hers = make('Dar.Barouye.Elly.2009.720p.mkv', 5e6), subs = make('Dar.Barouye.Elly.2009.srt', 25e5), slow = (ms) => I.js(`window.asks ||= way.request; window.pieces = []; way.request = async (p, o) => { if (p.startsWith('films/piece')) { pieces.push(p); await nap(${ms}); } return asks(p, o); }`);
    await slow(250); await I.files('#filmFiles', [hers.path, subs.path]);
    check('what was picked is named, and asked about', await I.sees(`$('newWhat').textContent.includes('Dar.Barouye.Elly.2009.720p.mkv') && $('newWhat').querySelector('small').textContent === '۵ مگابایت، با زیرنویس' && $('filmUrlRow').hidden && $('newKeep').querySelector(':checked').value === '7d'`)); await I.shot('films-new.png', process.env.SHOTS);
    await I.js(`document.querySelector('[name=keep][value=seen]').click()`); await set({ cut: 2 }); await I.press('#newGo');
    check('it says how far it is, and that the page is to stay open', await I.sees(`${shown('sending')} && $('sendSaid').textContent.includes('٪ از ۵ مگابایت') && $('sending').textContent.includes('باز نگه دار')`)); await I.js(`$('films').scrollTo(0, 0)`); await I.shot('phone-film-sending.png');
    await I.js(`go('keys')`); check('it goes on under another page, which says so', await I.sees(`!$('sendBadge').hidden && $('sendBadge').textContent.includes('٪') && $('filmsLabel').textContent.includes('٪')`)); check('all of it is there, though the line broke', await whole('Elly', hers), JSON.stringify(await film('Elly')));
    check('its subtitle with it', (({ subs: n, subName, subSum, keep, from }) => `${n} ${subName} ${keep} ${from}` === '1 Dar.Barouye.Elly.2009.srt seen phone' && subSum === subs.sum)(await film('Elly'))); check('and the page is as before', await I.sees(`$('filmsLabel').textContent.trim() === 'فیلم' && $('sendBadge').hidden && $('sending').hidden && !onItsWay()`));
    const two = make('Jodaei.2011.mkv', 9e6); await I.js(`go('films')`); await I.files('#filmFiles', [two.path]); await I.press('#newGo'); await I.sees(`jobs[0]?.got > 0`); await I.press('#sendStop');
    check('it can be held', await I.sees(`$('sending').hidden && ${row('Jodaei')}?.textContent.includes('نیمه‌کاره مانده')`), await text(row('Jodaei'))); const some1 = (await film('Jodaei')).got; await sleep(600); check('and nothing more goes', (await film('Jodaei')).got === some1 && some1 < 9e6, some1); await I.shot('films-half.png', process.env.SHOTS);
    await slow(0); await button('Jodaei', 'ادامه‌ی فرستادن'); check('and goes on from there', await whole('Jodaei', two) && Number(/at=(\d+)/.exec(await I.js('pieces[0]'))[1]) >= some1, await I.js('pieces[0]'));
    const three = make('Barf.2006.mkv', 9e6); await slow(300); await I.files('#filmFiles', [three.path]); await I.press('#newGo'); await I.sees(`jobs[0]?.got > 0`); await I.js(`setTimeout(() => location.reload())`); await sleep(500); await I.sees(`state?.films`); await I.js(`window.confirm = (q) => { window.asked = q; return true; }; go('films')`); await change('Barf', { last: 0 });
    check('one left half way says so in a page that knows nothing of it', await I.sees(`${row('Barf')}?.textContent.includes('نیمه‌کاره مانده: ')`)); await slow(0); await button('Barf', 'ادامه‌ی فرستادن'); check('the same file is asked for', await toast('همان فایل')); const left = (await film('Barf')).got;
    await I.files('#filmFiles', [three.path]); check('and it goes on from there, asking nothing again', left > 0 && await whole('Barf', three) && await I.js('pieces[0]').then((p) => p.endsWith('at=' + left)), left);
    const alone = make('Barf-fa.srt', 3e4); await I.files('#filmFiles', [alone.path]); check('a subtitle alone is asked its film', await I.sees(`${shown('newSubRow')} && $('newKeep').hidden && [...$('newSub').options].some((o) => o.textContent === 'Barf (2006)')`)); await I.js(`$('newSub').value = [...$('newSub').options].find((o) => o.textContent === 'Barf (2006)').value`); await I.press('#newGo'); check('and goes to it', await until(async () => (await film('Barf')).subs === 1));
    const paper = make('faktor.pdf', 1e4); await I.files('#filmFiles', [paper.path]); await I.press('#newGo'); check('what is no film is refused in words', await toast('فیلم یا آهنگ نیست') && await I.sees(`!onItsWay()`));

    // the box's own files, and the flash
    const list = () => I.js(`[...document.querySelectorAll('#entries b')].map((b) => b.textContent).join()`), tapped = (name) => I.js(`[...document.querySelectorAll('#entries .film')].find((b) => b.textContent.includes('${name}')).click()`), gone = (name) => I.js(`[...document.querySelectorAll('#entries li')].find((b) => b.textContent.includes('${name}')).querySelector('.small').click()`);
    check('the box and the flash say how full they are', await I.sees(`document.querySelectorAll('#places button').length === 2 && $('places').textContent.includes('۱۷٫۲ گیگابایت خالی از ۳۱ گیگابایت')`)); await I.press('#places button:nth-child(2)');
    check('the flash opens, folders first, and a folder with one film is that film', await until(async () => await list() === 'Aks,Paytakht.S01,faktor.pdf,filimo.apk,Ghahremanan (2010),golha'), await list()); await I.js(`$('browser').scrollIntoView()`); await I.shot('phone-files.png');
    await tapped('Paytakht'); check('a folder opens', await until(async () => await list() === 'Paytakht · فصل ۱ قسمت ۱,Paytakht · فصل ۱ قسمت ۲') && await text(`$('browseAt')`) === 'Paytakht.S01', await list());
    await tapped('قسمت ۲'); check('a film in it plays', await until(async () => (await tv()).playing?.title === 'Paytakht · فصل ۱ قسمت ۲')); await I.sees(shown('playing')); await I.press('#playStop'); await I.press('#browseUp');
    await until(async () => (await list()).startsWith('Aks')); await tapped('Aks'); await until(async () => await list() === 'IMG_0042.jpg,IMG_0043.jpg'); await tapped('0043'); check('a picture is shown', await until(async () => (await tv()).showing === 'IMG_0043.jpg')); await post('/api/key', { key: 'home' }, token);
    await I.press('#browseUp'); await until(async () => (await list()).startsWith('Aks')); await tapped('filimo'); check('an app is installed', await until(async () => (await tv()).install) && await toast('نصب'));
    await set({ noFiles: true }); await I.sees(`!hasFiles()`); await I.js(`browse('1A2B-3C4D', '')`); await I.sees(`document.querySelector('#entries .small')`);          // a newer box has a page of its own for that (page-files.js)
    await gone('Paytakht.S01'); check('a folder goes with a question that says all of it', (await I.js('asked')).includes('همه‌ی چیزهایی') && await until(async () => !(await list()).includes('Paytakht')), await list());
    await I.press('#browseUp'); check('up from the top is the places again', await I.sees(`${shown('places')} && $('browser').hidden`));
    await set({ flash: 'read' }); await I.js(`browse('1A2B-3C4D', '')`); check('what may not be written on has nothing to delete', await I.sees(`document.querySelectorAll('#entries li').length === 5 && !document.querySelector('#entries .small')`)); await set({ noFiles: false }); await I.sees(`hasFiles()`);
    await set({ flash: false }); await I.js('loadFilms()'); check('a flash that was pulled out closes', await toast('دیگر وصل نیست') && await I.sees(`$('browser').hidden && document.querySelectorAll('#places .place').length === 1`)); await set({ flash: true });
    await set({ may: false }); await I.js('loadFilms()'); check('without leave there is one button for it', await I.sees(`${shown('mayNot')} && !document.querySelector('#places button')`)); await I.js(`$('mayNot').scrollIntoView()`); await I.shot('films-may.png', process.env.SHOTS); await I.press('#mayAsk'); check('and the TV is asked', await I.sees(`$('mayNot').hidden && document.querySelectorAll('#places button').length === 2`));

    // on the TV's home
    await I.press('#filmsTile'); check('the films can be put on the TV\'s home', await until(async () => (await tv()).tiles.some((t) => t.kind === 'films')) && await I.sees(`$('filmsTile').getAttribute('aria-pressed') === 'true'`)); await I.js(`go('home')`); await post('/api/key', { key: 'home' }, token); check('with a drawing of their own there', await T.sees(`document.querySelectorAll('#grid button').length === 7 && document.querySelector('#grid [src*="symbol-7"]')?.naturalWidth === 112`)); await T.shot('tv-films-tile.png', process.env.SHOTS); await I.shot('films-tile.png', process.env.SHOTS);
    await I.js(`[...document.querySelectorAll('.tile')].find((t) => t.textContent.includes('فیلم‌ها')).click()`); check('its tile on the phone is this page, and then home needs no other way to it', await I.js(`tab === 'films' && $('filmsWay').hidden`)); await I.press('#filmsTile'); check('and taken off again', await until(async () => !(await tv()).tiles.some((t) => t.kind === 'films')));

    // on small screens, with everything open
    await post('/api/films/play', { id: (await film('Elly')).id }, token); await I.sees(shown('playing')); await I.js(`browse('1A2B-3C4D', '')`); await I.press('#filmByLink'); await I.sees(`${shown('browser')} && ${shown('newFilm')}`);
    for (const [w, h] of [[390, 844], [320, 568], [844, 390]]) {
      await I.cdp('Emulation.setDeviceMetricsOverride', { width: w, height: h, deviceScaleFactor: 2, mobile: true }); await sleep(200); await I.js(`$('films').scrollTo(0, 0)`); await I.shot(`films-${w}x${h}.png`, process.env.SHOTS);
      const bad = await I.js(`[...document.querySelectorAll('#films button, #films select, #films input:not([type=radio],[type=file]), #films .pick span, nav button')].filter((b) => b.offsetParent).filter((b) => { const r = b.getBoundingClientRect(); return r.left < -1 || r.right > innerWidth + 1 || r.height < 44 && !b.classList.contains('quiet') || b.scrollWidth > b.clientWidth + 1; }).map((b) => b.id + ' ' + b.textContent.slice(0, 40)).join(' | ')`);
      check(`nothing of it is cut off or too small on a ${w}×${h} screen`, bad === '' && await I.js(`$('films').scrollWidth <= $('films').clientWidth`), bad);
    }
    await I.cdp('Emulation.setDeviceMetricsOverride', { width: 390, height: 844, deviceScaleFactor: 2, mobile: true }); await I.press('#filmCancel'); await I.press('#playStop'); await I.sees(`$('playing').hidden`); await I.js(`closeBrowser()`);
  }

  await I.js(`go('appsPage')`); const onHome = async () => (await tv()).tiles.some((t) => t.label === 'VLC'), vlc = () => I.js(`[...$('apps').children].find((l) => l.textContent.includes('VLC')).querySelectorAll('button')[1].click()`);
  await I.sees(`$('apps').textContent.includes('VLC')`); await vlc(); check('an app is put on the TV\'s home', await until(onHome) && await I.sees(`state.tiles.at(-1).label === 'VLC' && new Set(state.tiles.map((t) => t.color)).size === 5`)); await vlc(); check('and taken off it', await until(async () => !(await onHome())));
  await I.press('#autoUpdate'); check('the nightly update is turned off', await until(async () => (await tv()).autoUpdate === false));
  await I.js(`go('aboutPage')`);
  await I.press('#leave'); check('the box\'s own home screen is one press away', await until(async () => (await tv()).showing === 'صفحه‌ی خود باکس'));
  await I.press('#tvSettings'); check('so are the TV\'s settings', await until(async () => (await tv()).showing === 'تنظیمات'));
  await I.js(`window.confirm = (q) => { window.asked = q; return false; }`); await I.press('#remove'); await new Promise((r) => setTimeout(r, 400));
  check('Kashi is not removed without a yes', (await I.js(`window.asked`))?.includes('حذف شود') && (await tv()).showing === 'تنظیمات');
  await I.js(`window.confirm = () => true`); await I.press('#remove'); check('and with one the TV asks too', await until(async () => (await tv()).showing === 'حذف کاشی؟'));
  await post('/api/key', { key: 'home' }, token);

  }

  if (runs(3)) {
  // ---- the live TV: a page of its own
  {
    const L = await page(390, 844, 2, true, `${BOX}/#k=${token}`, `localStorage.setItem('token', '${token}')`), live = async () => (await tv()).live, on = (o) => post('/api/live/do', o, token);
    const text = (id) => L.js(`$('${id}').textContent`), first = () => L.js(`document.querySelector('#channelList li')?.dataset.id`), row = (id) => `document.querySelector('#channelList [data-id="${id}"]')`, times = (p) => L.js(`calls.filter((c) => c.startsWith('${p}')).length`);
    await L.js(`window.calls = []; window.open = 0; window.most = 0; window.lag = 0; { const go = way.request.bind(way); way.request = async (p, o) => { const now = p.startsWith('live/now'); calls.push(p); if (now) most = Math.max(most, ++open); try { if (lag) await nap(lag); return await go(p, o); } finally { if (now) open--; } }; }`);
    await L.sees(`document.querySelectorAll('.tile').length === 4 && !$('liveWay').hidden`);
    check('nothing asks what is on while its page is closed, and the live TV is not begun', await times('live/') === 0 && (await live()).runs === false && JSON.stringify(await get('/api/live/now', token)) === '{"open":false,"state":"stopped","channel":null}');
    for (const [w, h] of [[320, 568], [375, 667], [430, 932]]) {
      await L.cdp('Emulation.setDeviceMetricsOverride', { width: w, height: h, deviceScaleFactor: 2, mobile: true });
      check(`three buttons fit on ${w} pixels`, await L.js(`[...document.querySelectorAll('nav button')].filter((b) => !b.hidden && b.scrollWidth <= b.clientWidth && b.getBoundingClientRect().height >= 44).map((b) => b.dataset.tab).join() === 'home,keys,more' && document.documentElement.scrollWidth <= innerWidth`));
    }
    await L.cdp('Emulation.setDeviceMetricsOverride', { width: 390, height: 844, deviceScaleFactor: 2, mobile: true });
    await L.press('#allApps button:nth-child(' + ((await tv()).apps.findIndex((a) => a.pkg === 'ir.kashi.live') + 1) + ')');
    check('its button opens it on the TV, and its page here', await L.js(`tab === 'channels' && !$('channels').hidden`) && await until(async () => (await tv()).showing === 'کاشی لایو'));
    check('without favourites it begins with the Persian ones', await L.sees(`document.querySelectorAll('#channelList li').length === 30`) && await L.js(`document.querySelector('#groups [aria-pressed=true]').textContent`) === 'فارسی' && await L.js(`$('groups').querySelector('[data-id=favorites]').hidden`));
    check('those used most stand first', await L.js(`[...$('groups').children].slice(0, 4).map((b) => b.dataset.id).join()`) === 'favorites,recent,fas,');
    check('with nothing on it says so', await L.sees(`$('airIdle').textContent.includes('باز است') && $('airOpen').hidden && !$('onAir').classList.contains('on')`));
    await L.shot('live-idle.png', process.env.SHOTS);

    // choosing one
    const under = () => L.js(`$('findForm').getBoundingClientRect().top + $('channels').scrollTop`), was = await under(), third = await L.js(`document.querySelectorAll('#channelList li')[1].dataset.id`);
    await L.js(`window.kept = ${row(third)}; kept.querySelector('.channel').focus(); kept.querySelector('.channel').click()`);
    check('the one pressed says at once that it is on its way', await L.js(`kept.querySelector('small').textContent === 'دارد باز می‌شود…' && kept.querySelector('.channel').hasAttribute('aria-current') && $('onAir').classList.contains('loading') && $('airName').textContent === kept.querySelector('b').textContent`));
    check('the TV plays it', await until(async () => { const l = await live(); return l.state === 'playing' && l.channel.id === third; }));
    check('and the page shows its programme and what is left of it', await L.sees(`!$('onAir').classList.contains('loading') && /مانده$/.test($('airLeft').textContent) && !$('airMeter').classList.contains('none')`), await text('airLeft'));
    check('nothing moved, and the focus and the row are the same ones', await under() === was && await L.js(`kept.isConnected && document.activeElement === kept.querySelector('.channel')`), `${was} ${await under()}`);
    await L.js(`document.activeElement.blur()`); await L.shot('phone-channels.png'); await L.shot('live-on.png', process.env.SHOTS);
    await L.js(`go('home')`); await L.press('#liveWay'); check('the way on the home page opens it as it was left', await L.js(`tab === 'channels' && !$('channels').hidden && $('hereTab').textContent === 'زنده' && $('hereTab').hasAttribute('aria-current') && $('top').hidden && kept.isConnected`));
    await L.js(`$('onAir').scrollIntoView()`); await L.press('#airNext'); const order = await L.js(`[...document.querySelectorAll('#channelList li')].map((n) => n.dataset.id)`);
    check('the next one is its neighbour in the list it was chosen from', await L.sees(`air.channel?.id === '${order[2]}' && air.state === 'playing'`)); await L.press('#airPrev'); await L.sees(`air.channel?.id === '${third}' && air.state === 'playing'`);
    await L.press('#airPrev'); check('so is the one before', await L.sees(`air.channel?.id === '${order[0]}' && air.state === 'playing'`)); await L.press('#airLast'); check('and the last one seen is one press away', await L.sees(`air.channel?.id === '${third}' && air.state === 'playing'`));
    await L.press('#airToggle'); check('it is held', await until(async () => (await live()).paused) && await L.sees(`$('airToggle').textContent === 'ادامه' && $('airSaid').textContent === 'نگه داشته شده'`)); await L.press('#airToggle'); check('and goes on', await until(async () => !(await live()).paused) && await L.sees(`$('airToggle').textContent === 'نگه‌دار'`));
    await L.press('#airSource'); check('another source is counted', await L.sees(`$('airSources').textContent === '۲ از ۲'`) && (await live()).source === 2, await text('airSources'));
    await L.press('#airGuide'); check('its programmes are listed, from the one on now', await L.sees(`document.querySelectorAll('#programmes li:not(.door)').length === 9`) && await L.js(`document.querySelector('#programmes b').textContent === 'الان' && $('airGuide').getAttribute('aria-expanded') === 'true'`)); await L.press('#airGuide'); check('and put away', await L.js(`$('programmes').hidden`));

    // favourites
    await L.press('#airFav'); check('a favourite is kept by the TV, and shows on both stars', await until(async () => (await live()).favs.join() === third) && await L.js(`$('airFav').getAttribute('aria-pressed') === 'true' && ${row(third)}.querySelector('.star').getAttribute('aria-pressed') === 'true'`));
    check('with the first one their group comes', await L.sees(`!$('groups').querySelector('[data-id=favorites]').hidden`));
    await L.js(`pickGroup('favorites')`); check('and has it', await L.sees(`document.querySelectorAll('#channelList li').length === 1`) && await first() === third);
    await L.js(`window.fine = way.request; way.request = (p, o) => (p === 'live/fav' ? Promise.reject(new Error()) : fine(p, o)); ${row(third)}.querySelector('.star').click()`); check('a star that did not reach the TV goes back', await L.sees(`!$('toast').hidden && ${row(third)}.querySelector('.star').getAttribute('aria-pressed') === 'true'`)); await L.js(`way.request = fine`);

    // finding one
    const write = (v) => L.js(`$('channelFind').value = '${v}'; $('channelFind').dispatchEvent(new Event('input'))`);
    await L.js(`calls.length = 0`); for (const v of ['a', 'al', 'alj']) await write(v);
    check('one asks when the writing pauses, in all of them', await until(async () => await first() === 'AlJazeera.qa') && await L.js(`where() === '' && document.querySelectorAll('#channelList li').length === 2`), await first()); check('once', await times('live/channels') === 1, await L.js(`calls.join()`));
    await L.js(`lag = 700`); await write('trt'); await sleep(450); await write('sky'); await sleep(450); await L.js(`lag = 0`); await L.sees(`!filling`); check('the newest words win on a slow line', await first() === 'SkyNews.uk' && await L.js(`document.querySelectorAll('#channelList li').length === 1`), await first());
    await L.js(`$('channelFind').focus()`); await L.cdp('Emulation.setDeviceMetricsOverride', { width: 390, height: 460, screenWidth: 390, screenHeight: 844, deviceScaleFactor: 2, mobile: true });
    check('beside the phone\'s keyboard there is what is found, and no more', await L.sees(`document.documentElement.hasAttribute('data-finding') && $('strip').offsetParent === null && $('findForm').getBoundingClientRect().top < 40 && ${row('SkyNews.uk')}.getBoundingClientRect().bottom < 460`)); await L.shot('live-keyboard.png', process.env.SHOTS);
    await L.js(`$('channelFind').blur()`); await L.cdp('Emulation.setDeviceMetricsOverride', { width: 390, height: 844, deviceScaleFactor: 2, mobile: true }); check('without it all is back', await L.sees(`!document.documentElement.hasAttribute('data-finding') && $('strip').offsetParent !== null`));
    // the one that is on the TV just now says that first, and which one that is goes by the hour
    await write('حیات وحش'); check('the name of a programme finds those that will show it, and says when', await L.sees(`document.querySelectorAll('#channelList li').length > 3 && listed.q === 'حیات وحش' && [...document.querySelectorAll('#channelList li:not(:has([aria-current])) small')].every((s) => s.textContent.includes('حیات وحش البرز'))`)
      && await L.js(`[...strips.values()].filter((r) => r.channel.found.start > nowThere() && r.channel.id !== air?.channel?.id).every((r) => /^(فردا |\\S+شنبه |جمعه )?ساعت [۰-۹]{2}:[۰-۹]{2}: /.test(r.node.querySelector('small').textContent)) && [...strips.values()].some((r) => r.channel.found.start > nowThere())`), await L.js(`JSON.stringify([listed.q, nowThere(), ...[...strips.values()].filter((r) => !r.node.querySelector('small').textContent.includes('حیات وحش البرز') || r.channel.found.start > nowThere() && !/ساعت/.test(r.node.querySelector('small').textContent)).map((r) => [r.channel, r.node.querySelector('small').textContent])]) + $('channelList').innerText`)); await L.shot('live-programme.png', process.env.SHOTS);
    check('of another day it is told by its name', await L.js(`(() => { const n = nowThere(), d = there(n), noon = n - d.getTime() % 864e5 + 432e5; return [0, 1, 3].map((k) => whenIs(noon + k * 864e5)).map((s, k) => (k === 0 ? s === 'ساعت ۱۲:۰۰' : k === 1 ? s === 'فردا ساعت ۱۲:۰۰' : /^(\\S*شنبه|جمعه) ساعت ۱۲:۰۰$/.test(s.replace(/\u200c/g, '')))).every(Boolean); })()`), await L.js(`whenIs(nowThere() + 3 * 864e5)`));
    await write('نیست‌درجهان'); check('nothing found is said', await L.sees(`!document.querySelector('#channelList li') && $('listSaid').textContent.includes('پیدا نشد')`));
    await L.press('#findGo'); check('emptied, the group from before is there again', await L.sees(`document.querySelectorAll('#channelList li').length === 1`) && await first() === third);
    await L.js(`$('channelFind').blur(); $('country').value = 'TR'; $('country').onchange()`); check('those of one country', await L.sees(`document.querySelectorAll('#channelList li').length === 7`) && (await first()).endsWith('.tr'));

    // more of them, and their pictures
    await L.js(`pickGroup('fas')`); await L.sees(`document.querySelectorAll('#channelList li').length === 30`); await L.js(`$('channels').scrollTo(0, 1e6)`);
    const all = await L.sees(`document.querySelectorAll('#channelList li').length > 30 && !listed.more`); const at = await L.js(`$('channels').scrollTop`); await L.js(`fill()`); await sleep(500);
    check('more come as one scrolls, each once', all && await L.js(`new Set([...document.querySelectorAll('#channelList li')].map((n) => n.dataset.id)).size === document.querySelectorAll('#channelList li').length`)); check('news of them leaves the page where it is', at > 1000 && await L.js(`$('channels').scrollTop`) === at);
    check('a channel without a picture has its letters', await L.sees(`document.querySelectorAll('#channelList .logo img').length > 5 && [...document.querySelectorAll('#channelList .logo')].some((n) => !n.firstElementChild && n.textContent)`));
    await L.js(`${row('Silent.tv')}.querySelector('.channel').click()`); check('one that does not play says why', await L.sees(`$('toast').textContent.includes('پخش نمی‌شود') && !$('toast').hidden`, 12)); await L.js(`$('channels').scrollTo(0, 0)`);
    await L.js(`tune(strips.get('${third}').channel, listed)`); await L.sees(`air.channel?.id === '${third}' && air.state === 'playing'`);

    // how often it asks
    await L.js(`calls.length = 0; most = 0; lag = 3000`); await sleep(5000); check('on a slow line one question waits for its answer', await L.js(`most`) === 1 && await times('live/now') <= 2, await times('live/now')); await L.js(`lag = 0`);
    await sleep(3500); await L.js(`go('home'); calls.length = 0`); await sleep(3000); check('and none is asked with the page closed', await times('live/now') <= 1); await L.js(`calls.length = 0`); await sleep(2500); check('not one', await times('live/now') === 0);

    // on the TV itself
    await L.js(`go('channels')`); await L.sees(`air?.channel`); await L.press('#airRecord'); check('to record is asked on the TV, with the arrows at hand', await until(async () => (await tv()).showing?.includes('ضبط کنم؟')) && await L.sees(`tab === 'channels' && $('hand').contains($('pad'))`));
    for (const [id, name] of [['liveRecordings', 'ضبط‌ها'], ['liveGuide', 'جدول پخش'], ['liveSettings', 'تنظیمات']]) { await L.js(`go('channels')`); await L.press('#' + id); check('on the TV: ' + name, await until(async () => (await tv()).showing?.includes(name)) && await L.sees(`tab === 'channels' && $('hand').contains($('pad'))`)); }
    check('the box is as strict as it is written', (await on({ what: 'dance' })).status === 400 && (await on({ what: 'next' })).status === 409 && (await post('/api/live/play', { id: 'none', in: '', q: '' }, token)).status === 404 && (await post('/api/live/fav', { id: third, on: 1 }, token)).status === 400);

    // small phones, all themes
    await L.js(`go('channels'); tune({ id: 'RTA.af', name: 'رادیو تلویزیون ملی افغانستان، بخش فارسی دری', country: 'AF', fav: false, now: null, next: null }, { in: '', q: '' })`); await L.sees(`air?.channel?.id === 'RTA.af' && air.state === 'playing'`);
    for (const [w, h] of [[320, 568], [375, 667], [430, 932], [844, 390]]) {
      await L.cdp('Emulation.setDeviceMetricsOverride', { width: w, height: h, deviceScaleFactor: 2, mobile: true }); await sleep(300);
      const poor = await L.js(`[...document.querySelectorAll('#channels :is(button, input, select)')].filter((b) => b.offsetParent && getComputedStyle(b).visibility !== 'hidden').filter((b) => { const r = b.getBoundingClientRect(); return r.height < 43.5 || r.width < 43.5 || (b.tagName === 'BUTTON' && b.scrollWidth > b.clientWidth + 1); }).map((b) => (b.id || b.className || b.textContent) + ' ' + b.getBoundingClientRect().width + '×' + b.getBoundingClientRect().height).join()`);
      check(`its buttons are for a finger, and nothing is wider than ${w} pixels`, !poor && await L.js(`document.documentElement.scrollWidth <= innerWidth && $('channels').scrollWidth <= $('channels').clientWidth`), poor);
      if (h > 500) { const low = await L.js(`$('channels').scrollTo(0, 0); $('liveRecordings').getBoundingClientRect().bottom - Math.min(document.querySelector('nav').getBoundingClientRect().top, $('findForm').getBoundingClientRect().top)`); check(`the recordings are at hand on ${w}×${h}, however long the list is`, low <= 0, low); }
      await L.shot(`live-${w}.png`, process.env.SHOTS);
    }
    await L.cdp('Emulation.setDeviceMetricsOverride', { width: 390, height: 844, deviceScaleFactor: 2, mobile: true });
    check('every button has a name', await L.js(`[...document.querySelectorAll('#channels :is(button, input, select)')].every((b) => b.getAttribute('aria-label') || b.textContent.trim())`));

    // what is kept, the TV's home, and an older box
    await L.js(`pickGroup('news')`); await L.js(`setTimeout(() => location.reload())`); await sleep(900); await L.js(`go('channels')`); check('the group is kept on the phone', await L.sees(`listed?.in === 'news'`));
    await post('/api/key', { key: 'home' }, token); check('with the TV at home it says that nothing is on', await L.sees(`$('airIdle').textContent.includes('پخش نمی‌شود') && !$('airOpen').hidden`)); await L.press('#airOpen'); check('and opens it again', await until(async () => (await tv()).showing === 'کاشی لایو'));
    await set({ noLive: true }); check('a box without it takes the page away', await L.sees(`$('liveWay').hidden && tab === 'home'`, 12)); await post('/api/key', { key: 'home' }, token);
    await L.press('#allApps button:nth-child(' + ((await tv()).apps.findIndex((a) => a.pkg === 'ir.kashi.live') + 1) + ')'); check('there its button opens it on the TV, as before', await until(async () => (await tv()).showing === 'کاشی لایو') && await L.js(`tab === 'home'`));
    await set({ noLive: false, live: { favs: [], seen: [], at: null, runs: false } }); await post('/api/key', { key: 'home' }, token); await L.js(`localStorage.removeItem('kashi-group')`); await L.close();
  }

  }

  if (runs(4)) {
  // ---- three buttons, the pages behind them, and the phone's own back
  {
    const N = await page(390, 844, 2, true, `${BOX}/#k=${token}`, `localStorage.setItem('token', '${token}'); Object.defineProperty(navigator, 'standalone', { value: false })`);
    const at = (tab, ...before) => N.sees(`!moving && tab === '${tab}' && !document.getElementById('${tab}').hidden && [...document.querySelectorAll('#app > main')].filter((m) => !m.hidden).length === 1 && trail.join() === '${['home', ...before, ...(tab === 'home' ? [] : [tab])].join()}' && history.state.trail.join() === trail.join() && location.hash === '#k=${token}'`);
    const where = () => N.js(`[tab, moving, trail.join('>'), JSON.stringify(history.state), location.hash.length].join(' ')`), phoneBack = () => N.js('history.back()'), marked = () => N.js(`[...document.querySelectorAll('nav [aria-current]')].map((b) => b.dataset.tab).join()`);
    await N.sees(`document.querySelectorAll('.tile').length === 4`); await N.press('[data-tab=more]'); await N.press('[data-page=vpnPage]');
    check('a row of «بیشتر» opens its page, with its name and a way back', await at('vpnPage', 'more') && await N.js(`$('topName').textContent === 'فیلترشکن' && document.activeElement === $('topName') && $('topBack').getBoundingClientRect().height >= 44`) && await marked() === 'more', await where());
    await N.press('#topBack'); check('that way leads to where one came from, on the row that was pressed', await at('more') && await N.js(`document.activeElement.dataset.page === 'vpnPage' && $('top').hidden`), await where());
    await N.press('[data-page=themePage]'); await at('themePage', 'more'); await phoneBack(); check('so does the phone\'s own back', await at('more'), await where()); await phoneBack(); check('and again', await at('home') && await marked() === 'home', await where());
    await N.js('history.forward()'); check('its forward goes there again', await at('more'), await where()); await N.js('history.forward()'); check('all the way', await at('themePage', 'more'), await where());
    await N.press('[data-tab=keys]'); check('another button leaves no page behind it', await at('keys'), await where()); await N.press('[data-tab=home]'); await N.press('#filmsWay'); await at('films'); await N.js(`setTimeout(() => location.reload())`); await sleep(500);
    check('opened anew it begins at home, with the key in the address', await N.sees('state') && await at('home'), await where());
    await N.js(`go('more'); go('vpnPage'); go('home'); go('films'); back(); go('keys'); go('home')`); check('pressed faster than the phone follows, it still ends right', await at('home'), await where());
    const entries = async () => (await N.cdp('Page.getNavigationHistory')).result; check('and from home the next back leaves', await until(async () => { const { currentIndex, entries: e } = await entries(); return e[currentIndex - 1]?.url === 'about:blank'; }), JSON.stringify((await entries()).currentIndex));
    await N.press('[data-tab=keys]'); await N.sees(`!$('live').hidden`); await N.press('#grow'); await N.sees('full'); await phoneBack(); check('the picture on the whole phone goes first', await at('keys') && await N.js('!full'), await where());
    await N.press('[data-tab=more]'); await N.press('[data-page=vpnPage]'); await at('vpnPage', 'more'); await N.press('#hideMore'); check('with the settings hidden only home and the remote are left', await at('home') && await N.js(`$('moreTab').hidden && !may('vpnPage')`)); await N.js('history.forward()'); await sleep(200); check('and no way forward to them', await at('home'), await where()); await N.js(`localStorage.removeItem('kashi-plain')`); await N.close();
  }

  // ---- what is on now: under every page, and large
  {
    const N = await page(390, 844, 2, true, `${BOX}/#k=${token}`, `localStorage.setItem('token', '${token}')`), media = async () => (await tv()).now, text = (id) => N.js(`$('${id}').textContent`);
    const YT = { pkg: 'yt', title: 'قورمه‌سبزی', by: 'آشپزخانه', state: 'playing', at: 6e5, length: 18e5, can: ['toggle', 'seek', 'next', 'prev'] }, play = async (o) => { await set({ media: o && { ...o } }); await N.js('refresh()'); };
    const seen = () => N.js(`[...document.querySelectorAll('#strip button')].filter((b) => b.offsetParent && getComputedStyle(b).pointerEvents !== 'none').map((b) => b.id || b.dataset.key).join()`), sound = async () => (await tv()).volume;
    await N.js(`window.calls = []; window.lag = 0; { const go = way.request.bind(way); way.request = async (p, o) => { calls.push(p); const r = await go(p, o); if (lag) await nap(lag); return r; }; }`);
    await N.sees('state'); check('with nothing on the bar is as it was', await N.sees(`!$('strip').classList.contains('on')`) && await seen() === 'voldown,loud,volup,nowKey,home', await seen());
    await play(YT); check('with something on it says what and in which app', await N.sees(`$('nowTitle').textContent === 'قورمه‌سبزی' && $('nowApp').textContent === 'YouTube'`) && await seen() === 'nowOpen,voldown,volup,nowToggle,home', await seen());
    for (const p of ['home', 'keys', 'more', 'sayPage', 'accessPage', 'channels', 'films']) {
      await N.js(`go('${p}')`); const was = (await media()).state, loud = await sound(); await N.press('#nowToggle'); await N.press('#strip [data-key=volup]');
      check(`from ${p} it is held or goes on, and is louder`, await until(async () => (await media()).state !== was && await sound() === Math.min(15, loud + 1)) && await N.js(`['nowOpen', 'nowToggle'].every((i) => { const r = $(i).getBoundingClientRect(); return r.height >= 44 && r.width >= 44 && $(i).contains(document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2)); })`)); if (await sound() > 12) await set({ volume: 4 });
    }
    await play(YT); await N.sees(`on.state === 'playing' && $('nowToggle').textContent === 'نگه‌دار'`);
    // an answer from before the press, and an app that takes its time
    await N.js(`lag = 500; refresh()`); await sleep(60); await N.press('#nowToggle'); check('a press shows at once', await text('nowToggle') === 'ادامه'); let back = false; for (let i = 0; i < 12; i++) { back ||= await text('nowToggle') !== 'ادامه'; await sleep(80); } check('and an answer from before it does not put it back', !back && (await media()).state === 'paused'); await N.js(`lag = 0`);
    await sleep(1300); await set({ lag: 700 }); await N.press('#nowToggle'); back = false; for (let i = 0; i < 20; i++) { back ||= await text('nowToggle') !== 'نگه‌دار'; await sleep(80); } check('nor does an app that is slow to do it', !back && (await media()).state === 'playing'); await set({ lag: 0 });
    await sleep(1300); await N.js(`lag = 900; calls.length = 0; for (let i = 0; i < 8; i++) $('nowToggle').click()`); check('a slow line queues no presses', await N.js(`calls.filter((c) => c === 'now').length`) === 2, await N.js('calls.join()')); await N.js(`lag = 0`); await sleep(2300);
    await play({ ...YT, pkg: 'filimo', title: 'شهرزاد' }); await N.sees(`on?.pkg === 'filimo'`); await set({ media: YT }); await N.js(`toggleNow()`); check('what is on instead by now is left alone, and the page says so', await N.sees(`$('toast').textContent.includes('چیز دیگری') && !$('toast').hidden && $('nowTitle').textContent === 'قورمه‌سبزی'`) && (await media()).state === 'playing');
    await play({ ...YT, title: '', by: '', can: [] }); check('without a title the app is said, and play is the TV\'s own key', await N.sees(`$('nowTitle').textContent === 'YouTube' && !$('nowKey').hidden && $('nowToggle').hidden`));
    check('no change is read out', await N.js(`!document.querySelector('#strip [aria-live], #strip [role=status], #large [aria-live], #large [role=status]')`));

    // large
    await play(YT); await N.sees(`on?.title`); await N.js(`go('keys'); $('nowOpen').focus(); $('nowOpen').click()`);
    check('its title opens it large, with back on the side where its time begins', await N.sees(`!$('large').hidden && $('sheetTitle').textContent === 'قورمه‌سبزی' && $('sheetApp').textContent === 'YouTube' && $('sheetBy').textContent === 'آشپزخانه' && !$('sheetWay').hidden && $('sheetWay').textContent === 'ویدیوهای دیگر' && $('sheetBlind').hidden && $('sheetBack').getBoundingClientRect().left < $('sheetOn').getBoundingClientRect().left && $('sheetPrev').getBoundingClientRect().left < $('sheetNext').getBoundingClientRect().left`) && await N.sees(`$('sheetIcon').naturalWidth > 0`));
    check('as a dialog with its name, and what is under it out of reach', await N.js(`$('sheet').getAttribute('role') === 'dialog' && $('sheet').getAttribute('aria-modal') === 'true' && $($('sheet').getAttribute('aria-labelledby')).textContent === 'قورمه‌سبزی' && $('sheet').contains(document.activeElement) && [...$('app').children].every((n) => n.id === 'large' || n.inert) && [...$('sheet').querySelectorAll('button, input')].every((b) => b.getAttribute('aria-label') || b.textContent.trim())`));
    const tabbed = []; for (let i = 0; i < 14; i++) { for (const type of ['keyDown', 'keyUp']) await N.cdp('Input.dispatchKeyEvent', { type, key: 'Tab', code: 'Tab', windowsVirtualKeyCode: 9 }); tabbed.push(await N.js(`document.activeElement === document.body || $('sheet').contains(document.activeElement) ? document.activeElement.id : 'OUT ' + document.activeElement.id`)); }
    check('the keyboard stays in it, and comes to every button', !tabbed.join().includes('OUT') && ['sheetShut', 'sheetSlide', 'sheetPrev', 'sheetBack', 'sheetToggle', 'sheetOn', 'sheetNext', 'sheetMute'].every((x) => tabbed.includes(x)), tabbed.join());
    const secs = (id) => N.js(`$('${id}').textContent.replace(/[۰-۹]/g, (d) => d.charCodeAt(0) & 15).split(':').reduce((a, b) => a * 60 + Number(b), 0)`), t0 = await secs('sheetAt'); await N.js(`way.request = ((r) => (p, o) => (p === 'state' ? new Promise(() => {}) : r(p, o)))(window.real = way.request)`); await sleep(3300); /* drawn once a second: what is read may be a second old */ const t1 = await secs('sheetAt');
    check('its time goes on between two answers', t1 - t0 >= 2 && t1 - t0 <= 4 && await secs('sheetLeft') === 1800, `${t0} ${t1}`); await N.js(`way.request = real; refresh()`);
    const from = (await media()).at; await N.press('#sheetOn'); check('ten seconds on', await until(async () => Math.abs((await media()).at - from - 1e4) < 2500), (await media()).at - from); await N.press('#sheetBack'); await sleep(200); await N.press('#sheetBack'); check('and back', await until(async () => Math.abs((await media()).at - from + 1e4) < 3500), (await media()).at - from);
    await N.js(`{ const x = $('sheetSlide'); x.value = 12e5; x.dispatchEvent(new Event('input')); }`); check('a finger on the line shows where that is, and does nothing yet', await text('sheetAt') === '۲۰:۰۰' && (await media()).at < 7e5); await N.js(`$('sheetSlide').dispatchEvent(new Event('change'))`); check('let go, it is there', await until(async () => Math.abs((await media()).at - 12e5) < 3000));
    await N.press('#sheetNext'); check('the next one', await until(async () => (await media()).title === 'بعدی') && await N.sees(`$('sheetTitle').textContent === 'بعدی'`)); await N.press('#sheetPrev'); check('and the one before', await until(async () => (await media()).title === 'قبلی') && await N.sees(`$('sheetTitle').textContent === 'قبلی' && $('sheetToggle').textContent === 'نگه‌دار'`));
    await N.press('#sheetMute'); check('without its sound', await until(async () => (await tv()).muted) && await N.sees(`$('sheetMute').getAttribute('aria-pressed') === 'true'`)); await N.press('#sheetMute'); await until(async () => !(await tv()).muted);
    await play({ ...YT, can: ['toggle', 'by'] }); check('an app that does not tell its place has the ten seconds, and no line to drag', await N.sees(`$('sheetLine').hidden && !$('sheetBack').hidden && !$('sheetOn').hidden && $('sheetNext').hidden`)); const place = (await media()).at; await N.press('#sheetOn'); check('and they work', await until(async () => (await media()).at - place > 9e3));
    await play({ ...YT, can: ['toggle'] }); check('one that does neither has none of it', await N.sees(`$('sheetLine').hidden && $('sheetBack').hidden && $('sheetOn').hidden && !$('sheetToggle').hidden`)); await play(YT); await N.sees(`!$('sheetLine').hidden`);
    // the ways out of it
    const shut = () => N.sees(`!moving && $('large').hidden && tab === 'keys' && trail.join() === 'home,keys' && history.state.trail.join() === 'home,keys' && ![...$('app').children].some((n) => n.inert)`), open = async () => { await N.press('#nowOpen'); await N.sees(`!moving && !$('large').hidden && history.state.trail.at(-1) === 'now'`); await sleep(250); };
    await N.js(`history.back()`); check('the phone\'s own back closes it, and nothing more', await shut() && await N.js(`document.activeElement === $('nowOpen')`), await N.js('trail.join()'));
    await open(); await N.cdp('Input.dispatchKeyEvent', { type: 'keyDown', key: 'Escape', code: 'Escape', windowsVirtualKeyCode: 27 }); check('so does Escape', await shut());
    const touch = async (...ys) => { const x = 195; await N.cdp('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x, y: ys[0] }] }); for (const y of ys.slice(1)) { await N.cdp('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x, y }] }); await sleep(30); } await N.cdp('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] }); };
    await N.cdp('Emulation.setTouchEmulationEnabled', { enabled: true });
    await open(); await touch(60); check('a tap outside', await shut()); await open(); const top = await N.js(`$('sheetHead').getBoundingClientRect().top + 20`); await touch(top, top + 15, top + 40); await sleep(250); check('a short pull lets it stand', await N.js(`!$('large').hidden && $('sheet').getBoundingClientRect().bottom === innerHeight`)); await touch(top, top + 30, top + 70, top + 130); check('a drag down', await shut()); await open(); await N.press('#sheetShut'); check('and its own button', await shut());

    // a film and the live TV have pages of their own
    await play(null); const film = (await tv()).films.find((f) => f.state === 'ready' && f.kind !== 'music'); await post('/api/films/play', { id: film.id }, token); await N.js('refresh()'); await N.sees(`on?.from === 'film'`); await open(); check('a film leads to its page', await N.js(`!$('sheetWay').hidden && $('sheetPrev').hidden && $('sheetIcon').src.endsWith('symbol-7.png')`)); await N.press('#sheetWay');
    check('and the sheet is gone', await N.sees(`!moving && tab === 'films' && $('large').hidden && history.state.trail.join() === 'home,keys,films' && !$('playing').hidden`)); await N.press('#nowToggle'); check('what is pressed under it shows on the page at once', await N.js(`$('playPause').textContent === 'ادامه' && $('nowToggle').textContent === 'ادامه'`) && await until(async () => (await tv()).playing.paused)); await sleep(300); await N.press('#playPause'); check('and the other way round', await N.js(`$('playPause').textContent === 'نگه‌دار' && $('nowToggle').textContent === 'نگه‌دار'`) && await until(async () => !(await tv()).playing.paused));
    await N.js(`window.ask0 = ask; ask = async (p, ...a) => { const r = await ask0(p, ...a); if (p === 'films') await new Promise((d) => { window.letGo = d; }); return r; }; void loadFilms()`); await N.sees(`!!window.letGo`); await N.press('#nowToggle');
    await until(async () => (await tv()).playing.paused); await N.js(`letGo(); ask = ask0; window.redrawn = false; new MutationObserver(() => { window.redrawn = true; }).observe($('playPause'), { childList: true, characterData: true, subtree: true })`); await sleep(400);
    check('and an answer from before the press does not take it back', await N.js(`$('playPause').textContent === 'ادامه' && !redrawn`)); await post('/api/player', { do: 'stop' }, token);
    await post('/api/live/play', { id: 'IRIB3.ir', in: 'fas', q: '' }, token); await N.js('refresh()'); check('of the live TV the channel is said', await N.sees(`on?.from === 'live' && $('nowTitle').textContent === 'شبکه سه' && $('nowApp').textContent === 'کاشی لایو'`)); await N.js(`go('now')`); check('without a time, and with its neighbours where its page has them', await N.js(`$('sheetPrev').getBoundingClientRect().left > $('sheetNext').getBoundingClientRect().left && $('sheetLine').hidden && $('sheetBack').hidden && !$('sheetNext').hidden && !$('sheetPrev').hidden`)); await N.press('#sheetWay'); await N.sees(`tab === 'channels' && $('large').hidden && air?.state === 'playing'`);
    await N.press('#nowToggle'); check('there, too, both say the same', await N.js(`$('airToggle').textContent === 'ادامه' && $('nowToggle').textContent === 'ادامه'`) && await until(async () => (await tv()).live.paused)); await sleep(1500); await N.press('#airToggle'); check('whichever was pressed', await N.js(`$('airToggle').textContent === 'نگه‌دار' && $('nowToggle').textContent === 'نگه‌دار'`)); await post('/api/key', { key: 'home' }, token);

    // where Kashi may not see it
    await N.js(`refresh(); go('home')`); await N.sees(`!on`); await N.press('#loud'); check('with nothing on and nothing missing nobody is sent anywhere', await N.sees(`!$('large').hidden && $('sheetTitle').textContent.includes('چیزی پخش نمی‌شود') && $('sheetBlind').hidden && !$('sheetKey').hidden`)); await N.js('history.back()');
    await set({ media: YT, sees: false }); await N.js('refresh()'); await N.sees(`state.access === 1 && $('large').hidden`); check('what it may not see is nowhere nagged about', await N.js(`!on && !/دسترسی|اجازه/.test($('strip').textContent)`)); await N.press('#loud'); check('large, it says so in one sentence, with the way there', await N.sees(`!$('sheetBlind').hidden`)); await N.press('#sheetAccess'); check('which leads to the page', await N.sees(`tab === 'accessPage' && $('large').hidden && !$('steps').hidden`));
    await N.js(`localStorage.setItem('kashi-plain', '1'); drawTabs()`); await N.sees(`tab === 'home'`); await N.press('#loud'); check('not where the settings are hidden', await N.sees(`!$('large').hidden && $('sheetBlind').hidden`)); await N.js(`history.back(); localStorage.removeItem('kashi-plain'); drawTabs()`); await set({ media: null, sees: true });

    // every size, every theme
    await play({ ...YT, title: LONG.title, at: 3.6e6, length: 1.1e7 }); await N.sees(`on?.length > 1e7`);
    for (const [w, h] of [[375, 548], [320, 568], [375, 667], [390, 844], [844, 390], [667, 331]]) {
      await N.cdp('Emulation.setDeviceMetricsOverride', { width: w, height: h, deviceScaleFactor: 2, mobile: true }); await N.js(`go('home'); go('now')`); await sleep(350);
      const poor = await N.js(`[...$('sheet').querySelectorAll('button, input')].filter((b) => b.offsetParent).filter((b) => { const r = b.getBoundingClientRect(); return r.height < 44 || r.width < 44 || r.left < 0 || r.right > innerWidth || r.top < 0 || r.bottom > innerHeight || (b.tagName === 'BUTTON' && b.scrollWidth > b.clientWidth + 1); }).map((b) => b.id || b.dataset.key).join()`);
      check(`large, all of it is for a finger on a ${w}×${h} screen`, !poor, poor); await N.shot(`sheet-${w}x${h}.png`, process.env.SHOTS); await N.js('history.back()'); await N.sees(`$('large').hidden && !moving`);
    }
    await N.cdp('Emulation.setDeviceMetricsOverride', { width: 390, height: 844, deviceScaleFactor: 2, mobile: true });
    for (let id = 1; id <= 9; id++) {
      await N.js(`document.documentElement.dataset.theme = ${id}; state.theme = ${id}; go('now')`); await sleep(60);
      const pale = await N.js(`(() => { const rgb = (c) => c.match(/[\\d.]+/g).map(Number), lum = (c) => rgb(c).slice(0, 3).map((v) => (v /= 255) <= .03928 ? v / 12.92 : ((v + .055) / 1.055) ** 2.4).reduce((n, v, i) => n + v * [.2126, .7152, .0722][i], 0);
        const under = (n) => { while (n && (rgb(getComputedStyle(n).backgroundColor)[3] ?? 1) < 1) n = n.parentElement; return getComputedStyle(n || document.documentElement).backgroundColor; };
        return [...document.querySelectorAll('#nowTitle, #nowApp, #nowToggle, #loud, #strip [data-key], #top h1, #sheet span, #sheet h2, #sheet button')].filter((n) => n.offsetParent && n.textContent.trim()).map((n) => { const [a, b] = [lum(getComputedStyle(n).color), lum(under(n))].sort((x, y) => y - x); return [(a + .05) / (b + .05), n.id || n.dataset.key]; }).filter(([r]) => r < 4.5).map(([r, i]) => i + ' ' + r.toFixed(1)).join(); })()`);
      check(`all of it can be read in theme ${id}`, !pale, pale); await N.js('history.back()'); await N.sees(`$('large').hidden && !moving`);
    }
    await play(null); await N.close();
  }

  }

  if (runs(5)) {
  // what the first part leaves behind: two phones, and a photo of the family
  if (PART === 5) {
    const { devices } = await get('/api/devices', token), last = devices.find((d) => !d.me && d.name === 'صدرا') || devices.find((d) => !d.me); await post('/api/devices/remove', { id: last.id }, token);
    await I.js(`(async () => { const c = Object.assign(document.createElement('canvas'), { width: 640, height: 360 }), b = await new Promise((r) => c.toBlob(r, 'image/jpeg')); await fetch('api/photo', { method: 'POST', headers: { Authorization: 'Bearer ' + token, 'Content-Type': 'image/jpeg' }, body: b }); })()`);
  }
  // ---- what is allowed
  {
    const N = await page(390, 844, 2, true, `${BOX}/#k=${token}`, `localStorage.setItem('token', '${token}')`), row = (name) => `[...document.querySelectorAll('#accessList li')].find((l) => l.textContent.includes('${name}'))`, steps = () => N.js(`[...$('steps').children].map((l) => l.className).join()`);
    await N.js(`window.calls = []; { const go = way.request.bind(way); way.request = (p, o) => { if (p === 'access') calls.push(Date.now()); return go(p, o); }; }`);
    await set({ keys: true, home: true, setup: true, may: true, dev: true, usb: true, over: true, sees: true, installs: true, stays: true }); await post('/api/setup', { what: 'vpn' }, token); await set({ showing: null }); await N.js(`refresh(); go('more')`); check('with all of it given its row says so', await N.sees(`$('accessNow').textContent === 'همه داده شده'`), await N.js(`JSON.stringify(state.access)`));
    await set({ dev: false, usb: false, setup: false, sees: false, installs: false, stays: false, more: [{ id: 'teleport', ok: false, ask: true }] }); check('what is missing is counted there', await N.sees(`$('accessNow').textContent === '۵ تا مانده'`, 5), await N.js(`$('accessNow').textContent`)); await sleep(2600); check('and nothing is asked with the page closed', await N.js('calls.length') === 0);
    await N.press('[data-page=accessPage]'); check('three steps, with the names a TV in either language has for them, the first of them large', await N.sees(`!$('steps').hidden`) && await steps() === 'next,,' && await N.js(`[...$('steps').children].map((l) => l.querySelector('button').offsetParent !== null).join() === 'true,false,false' && ['شمارهٔ ساخت', 'Build number', 'گزینه‌های برنامه‌نویسان', 'Developer options', 'اشکال‌زدایی USB', 'USB debugging'].every((x) => $('steps').textContent.includes(x)) && $('accessAll').hidden`), await steps());
    check('each one in a line, and one of a newer box is left out', await N.js(`document.querySelectorAll('#accessList li').length === 10 && !$('accessPage').textContent.includes('teleport') && $('accessSaid').textContent.includes('۵ تا از ۱۰') && ${row('دکمه‌ها و نوشتن')}.textContent.includes('داده شده')`));
    check('what is missing says what does not work', await N.js(`${row('نصب برنامه')}.textContent.includes('نصب نمی‌شود') && ${row('بیدار ماندن')}.querySelector('button') === null && ${row('نصب برنامه')}.querySelector('button').getBoundingClientRect().height >= 44`));
    await N.js(`${row('نصب برنامه')}.querySelector('button').focus()`); await sleep(2400); check('news leaves the button under the finger', await N.js(`document.activeElement === ${row('نصب برنامه')}.querySelector('button')`)); await N.js(`document.activeElement.click()`);
    check('one of them alone, on its own page of the TV', await until(async () => (await tv()).showing === 'اجازه‌ی نصب') && await N.sees(`${row('نصب برنامه')}.textContent.includes('داده شده')`));
    await N.press('#steps .next button'); check('the first opens the TV\'s page', await until(async () => (await tv()).showing === 'درباره‌ی دستگاه')); check('and ticks itself', await N.sees(`$('steps').children[0].className === 'done'`) && await steps() === 'done,next,', await steps());
    await N.press('#steps .next button'); check('so does the second', await until(async () => (await tv()).showing === 'Developer options') && await N.sees(`$('steps').children[1].className === 'done'`) && await steps() === 'done,done,next', await steps());
    await N.press('#giveAll'); check('the third says to wait', await N.js(`$('giveAll').disabled && $('giveAll').textContent.includes('صبر کن')`)); check('and then all is given, with no steps left', await N.sees(`!$('accessAll').hidden && $('steps').hidden && [...document.querySelectorAll('#accessList li')].every((l) => l.className === 'ok') && !$('giveAll').disabled`));
    const n = await N.js('calls.length'); await sleep(4300); const more = await N.js('calls.length') - n; check('open, it asks about every two seconds', more >= 1 && more <= 3, more); await N.press('#topBack'); await sleep(200); await N.js('calls.length = 0'); await sleep(4300); check('closed, not once', await N.js('calls.length') === 0);
    await N.js(`document.querySelector('[data-page=accessPage]').click()`); await set({ noNow: true }); check('a box from before 0.10 has no such page', await N.sees(`tab === 'home' && rowOf('accessPage').hidden && !('now' in state)`, 6)); await sleep(2200); await N.js('calls.length = 0'); await sleep(2300); check('and is not asked', await N.js('calls.length') === 0);
    check('nor has it what is on: its bar is as before', await N.js(`$('loud').disabled && [...document.querySelectorAll('#strip button')].filter((b) => b.offsetParent && !b.disabled).map((b) => b.dataset.key).join() === 'voldown,volup,play,home' && getComputedStyle($('loud')).opacity === '1'`)); await set({ noNow: false, more: null }); await N.close();
  }

  // ---- a newer Kashi: the TV and every phone ask, and either may answer
  const T2 = await page(960, 540, 1.5, false, BOX + '/tv'), says = (id) => I.js(`document.getElementById('${id}').textContent`), asks = `!document.getElementById('newer').hidden`;
  check('the version stands on the TV\'s home and in the settings', await T2.sees(`document.querySelector('.version')?.textContent.includes('0.4.0')`) && (await says('version')).includes('0.4.0'));
  check('with those of the parts', /کاشی .?0\.4\.0.? · VPN .?1\.50\.0.? · کاشی لایو .?0\.8\.0/.test(await says('partsText')), await says('partsText'));
  check('with nothing newer nobody is asked', await I.js(`document.getElementById('newer').hidden && document.getElementById('newsText').hidden`)); await I.press('#update'); check('and the button says so', await toast('تازه‌ترین نسخه'));
  await set({ latest: '0.9.0' }); await I.js(`refresh()`); check('a newer one is asked about on the phone', await I.sees(asks) && /0\.9\.0.*نصب شود/.test(await says('newerText')), await says('newerText'));
  check('what it brings waits behind its own word', await I.js(`$('newerWhat').checkVisibility() && !$('newerWhat').open && $('newerList').childElementCount > 0 && !$('newerList').checkVisibility()`)); await I.press('#newerWhat summary'); await I.js(`refresh()`); check('one tap shows it, and it stays open', await I.sees(`$('newerWhat').open && $('newerList').checkVisibility()`), await says('newerList')); await I.shot('newer.png', process.env.SHOTS); await I.press('#newerWhat summary');
  check('and on the TV', await T2.sees(`document.querySelector('.full')?.textContent.includes('0.9.0')`)); await I.js(`go('home')`); await I.shot('newer-phone.png', process.env.SHOTS); await T2.shot('newer-tv.png', process.env.SHOTS);
  await I.press('#newerNo'); check('«بعداً» on the phone takes it off the TV too', await I.sees(`document.getElementById('newer').hidden`) && await T2.sees(`!document.querySelector('.full')`));
  check('and the settings still know it', (await says('latest')).includes('0.9.0'));
  await set({ latest: '0.9.0' }); await T2.sees(`document.querySelector('.full')`); await T2.js(`send({ key: 'left' })`); await T2.sees(`document.querySelectorAll('.keys span')[1]?.className === 'on'`); await T2.js(`send({ key: 'ok' })`);
  await I.js(`refresh()`); check('«بعداً» on the TV takes it off the phone', await I.sees(`document.getElementById('newer').hidden`) && !(await tv()).news);
  await set({ latest: '0.9.0', showing: 'YouTube' }); check('over an app the TV does not ask', (await tv()).news === false); await I.js(`refresh()`); check('the phone does', await I.sees(asks));
  await set({ stuck: true, showing: null }); await I.press('#newerYes'); check('a yes: both say how it goes', await I.sees(`${asks} && document.getElementById('newerKeys').hidden && document.getElementById('newerText').textContent.includes('دانلود')`) && await T2.sees(`document.querySelector('.full')?.textContent.includes('دارد به‌روز می‌شود')`));
  await I.shot('newer-going.png', process.env.SHOTS); check('one that failed says why, and asks again', await I.sees(`!document.getElementById('newerKeys').hidden && document.getElementById('newerText').textContent.includes('دانلود نشد')`, 15), await says('newerText')); await set({ stuck: false }); await I.press('#newerNo');

  // ---- what is missing for Kashi to be there after a start of the box
  const needs = () => I.js(`document.getElementById('setup').textContent`); await I.js(`go('more')`);
  await set({ noNow: true, showing: null, home: false, keys: false, start: 'over' }); await I.js(`refresh()`); check('a box that shows its own page after a start is told of, with what it needs', await I.sees(`document.getElementById('setup').textContent.includes('اجازه ندارد روی آن بیاید')`) && !(await needs()).includes('صفحه‌ی اصلی انتخاب'), await needs()); await I.js(`document.getElementById('setup').scrollIntoView()`); await I.shot('needs-over.png', process.env.SHOTS);
  const give = (label) => I.js(`[...document.querySelectorAll('#setup button')].find((b) => b.textContent.includes('${label}')).click()`);
  await give('دادن اجازه'); check('one press opens that on the TV', await until(async () => (await tv()).showing === 'اجازه‌ی آمدن روی بقیه‌ی برنامه‌ها'));
  await I.js(`refresh()`); check('where it can be the home screen it asks for that', await I.sees(`document.getElementById('setup').textContent.includes('صفحه‌ی اصلی انتخاب کن')`) && !(await needs()).includes('اجازه ندارد'), await needs());
  await give('انتخاب صفحه‌ی اصلی'); check('with one press, too', await until(async () => (await tv()).showing === 'کاشی صفحه‌ی اصلی این باکس باشد؟')); await I.js(`refresh()`); check('and then for nothing of it', await I.sees(`!document.getElementById('setup').textContent.includes('وقتی باکس روشن می‌شود')`), await needs());
  await set({ noNow: false, showing: null, keys: true });

  // ---- which box this is, to be sent to whoever looks for a fault
  await I.js(`go('aboutPage'); document.getElementById('about').open = true`); check('the box is told about', await I.sees(`document.querySelectorAll('#aboutList dt').length > 15 && !document.getElementById('aboutCopy').disabled`)); await I.js(`document.getElementById('about').scrollIntoView()`); await I.shot('about.png', process.env.SHOTS);
  await I.js(`Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText: async (t) => { window.copied = t; } } })`); await I.press('#aboutCopy'); await I.sees('window.copied'); const report = await I.js('window.copied');
  check('its report has the versions, the box and the way in', ['X96 Max', '0.4.0', '1.50.0', 'ADB', 'وصل با'].every((x) => report.includes(x)), report);
  check('and how its last start went', ['خبر روشن شدن: 15 ثانیه بعد از روشن شدن، NowListener', 'خبر خود اندروید: 21 ثانیه بعد', 'آن موقع جلو بود: صفحه‌ی اصلی خود باکس', 'کاشی منتظر ماند: 6 ثانیه، اجازه‌ی آمدن نداشت', 'کاشی منتظر ماند: 3 ثانیه، داشت باز می‌شد', 'کاشی آمد: 24 ثانیه بعد از روشن شدن، با اجازه‌ی آمدن', 'com.google.android.tvlauncher (جلوتر'].every((x) => report.includes(x)), report);
  check('and nothing that is this home\'s own', !/https?:|\d+\.\d+\.\d+\.\d+|[0-9a-f]{16}|[\u2066\u2069]/.test(report) && !report.includes(await I.js('token')) && !report.includes((await I.js('state.name')) || '\0'), report);
  await I.js(`document.getElementById('about').open = false; document.getElementById('versions').scrollIntoView()`); await I.shot('versions.png', process.env.SHOTS); await T2.close();

  await I.js(`window.old = true`); await set({ version: '0.4.1' }); check('a newer box gives a newer page', await I.sees(`!window.old && state?.version === '0.4.1'`));
  await I.js(`go('phonesPage')`); await I.sees(`document.querySelectorAll('#devices li').length === 2`); await I.js(`document.querySelectorAll('details').forEach((d) => { d.open = true; })`);
  await post('/api/key', { key: 'home' }, token);

  // ---- an invitation, for a phone that is not beside the TV
  await I.js(`navigator.share = (o) => { window.shared = o.url; return Promise.resolve(); }`);
  const invite = async () => { await I.js(`window.shared = null; document.getElementById('invite').click()`); return I.sees('window.shared'); };
  const near = await invite(); check('another phone is invited', new RegExp('^' + SITE + '#i=[0-9a-f]{32}-' + HERE + '-$').test(near), near); check('and it says that without a relay that is for home', (await clock('inviteText')).includes('در خانه'));

  // ---- the relay
  await I.fill({ awayUrl: `http://127.0.0.1:${RELAY}` }); await I.press('#awayForm button');
  check('an address alone is asked for its key, where the relay wants one', await toast('این رله کلید می‌خواهد') && await I.js(`!document.getElementById('awayKeyRow').hidden && !state.away.url`));
  await I.fill({ awayKey: 'not-the-key-at-all' }); await I.press('#awayForm button');
  check('a wrong relay key is said', await toast('کلید رله درست نیست'));
  await I.fill({ awayUrl: `http://127.0.0.1:${RELAY}#${KEY}`, awayKey: '' }); await I.press('#awayForm button');
  check('the relay is joined', await I.sees(`state.away.up && !document.getElementById('linkMaker').hidden`, 12));
  check('and named with its version', await I.sees(`!document.getElementById('awayVersion').hidden && document.getElementById('awayVersion').textContent.includes('0.8.1')`), await I.js(`document.getElementById('awayVersion').textContent`));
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
  await O.press('#tiles .tile:nth-child(2)'); check('a tile opens its app from there', await until(async () => (await tv()).showing === 'فیلیمو'));
  check('every app is listed there too', await O.sees(`document.querySelectorAll('#allApps button').length > 3`));
  await O.js(`go('keys')`); check('the TV\'s picture goes that far', await O.sees(`!document.getElementById('live').hidden && document.getElementById('live').dataset.drawn > 0`, 12));
  await O.js(`go('films')`); check('a film cannot be sent by the relay alone, and it says why', await O.sees(`document.querySelectorAll('#filmList li').length > 3 && $('filmFromPhone').hidden && !$('sendNot').hidden`)); await O.shot('films-relay.png', process.env.SHOTS);
  await O.press('#filmByLink'); await O.fill({ filmUrl: 'https://dl.example/Hamoun.1990.mkv' }); await O.press('#newGo'); check('but a link works from there', await until(async () => (await tv()).films.some((f) => f.title === 'Hamoun (1990)')));
  await O.js(`go('phonesPage')`); check('and the phones are listed there', await O.sees(`document.querySelectorAll('#devices li').length === 2`));
  check('its photos show there', await O.js(`go('photosPage'); document.getElementById('photos').scrollIntoView(); 1`) && await O.sees(`document.querySelectorAll('#photos img').length === 1`));
  check('sending a file is not offered there', await O.js(`document.getElementById('fromPhone').hidden`));
  check('nor cutting the line it came by', await O.js(`document.getElementById('awayOff').hidden`));

  // ---- a one-tap link, made there and tapped on a phone that was never paired
  await O.js(`navigator.share = (o) => { window.shared = o.url; return Promise.resolve(); }`);
  const make = async () => { await O.js('window.shared = null'); await O.fill({ makeValue: 'https://www.youtube.com/watch?v=abc', makeLabel: 'دیدن سریال', makeFor: '1,once' }); await O.press('#makeForm button'); return O.sees('window.shared'); };
  const locked = await make(); check('a link leads to the app\'s own site, from where it goes locked (tests/app.js)', new RegExp(`^${SITE}l\\.html#5ea1[0-9a-f]{28}-${encodeURIComponent(at2)}$`).test(locked), locked);
  await set({ noSeals: true }); const link = await make(); await set({ noSeals: false });
  check('that of a TV from before leads to its relay\'s page', /\/b\/[0-9a-f]{32}\/l#[0-9a-f]{32}$/.test(link), link);
  await O.js(`go('phonesPage'); document.getElementById('linkMaker').scrollIntoView()`); await O.shot('phone-links.png');
  await post('/api/key', { key: 'home' }, token); await post('/api/vpn', { on: false }, token);
  const phoneOf = (language) => `localStorage.clear(); Object.defineProperty(navigator, 'language', { get: () => '${language}' })`;
  const foreign = await page(390, 844, 2, true, link, phoneOf('es-ES'));
  check('a phone that is not Persian gets it in English', await foreign.sees(`document.documentElement.lang === 'en' && document.getElementById('said').textContent === 'This button does this on the TV:' && document.getElementById('do').textContent === 'دیدن سریال'`), await foreign.js(`document.body.innerText`));
  check('and keeps no language of its own by that', await foreign.js(`localStorage.getItem('kashi-lang')`) === null);
  const G = await page(390, 844, 2, true, link, phoneOf('fa-IR'));
  check('it shows one button with its name', await G.sees(`!document.getElementById('do').hidden && document.getElementById('do').textContent === 'دیدن سریال'`));
  check('and has done nothing yet', (await tv()).showing === null); await G.shot('phone-one-tap.png');
  await G.press('#do');
  check('one tap does it', await until(async () => { const s = await tv(); return s.showing === 'https://www.youtube.com/watch?v=abc' && s.vpn.wanted; }));
  check('and says so', await G.sees(`document.getElementById('said').textContent.includes('انجام شد')`));
  await G.press('#do'); check('a link for one time works once', await G.sees(`document.getElementById('said').textContent.includes('دیگر کار نمی‌کند')`));
  await T.js(`send({ focus: 4 })`); const six = await until(async () => (await tv()).code);
  check('the TV\'s six figures do not pair from outside', (await fetch(at2 + 'api/pair', { method: 'POST', body: JSON.stringify({ code: six, name: 'x' }) })).status === 403); await post('/api/key', { key: 'back' }, token);
  await I.press('#awayOff'); check('the relay is left', await I.sees(`!state.away.url && !document.getElementById('awayForm').hidden`));

  // ---- a relay that is lent, with an end
  const lend = relay.customers.add({ name: 'x', until: Date.now() + 40 * 86400000 }), say = () => I.js(`$('awayText').textContent + ' | ' + $('awayNow').textContent`);
  await I.fill({ awayUrl: `http://127.0.0.1:${RELAY}#${lend.key}`, awayKey: '' }); await I.press('#awayForm button');
  check('a line of one it is lent to is taken, and until when is said', await I.sees(`state.away.up && $('awayText').textContent.includes('اشتراک دارد') && $('awayNow').textContent === 'رله وصل است'`, 12), await say());
  relay.customers.change(lend.id, { until: Date.now() + 3 * 86400000 }); check('in its last week it is said outside too', await I.sees(`$('awayNow').textContent.startsWith('رله تا ')`, 12), await say());
  relay.customers.change(lend.id, { until: Date.now() - 1000 }); check('when it is over it says so, and that nothing is to be changed', await I.sees(`$('awayNow').textContent === 'اشتراک رله تمام شده' && $('awayText').textContent.includes('لازم نیست چیزی را عوض کنی')`, 12), await say()); await I.shot('phone-relay-over.png');
  relay.customers.change(lend.id, { until: Date.now() + 40 * 86400000 }); check('and renewed it goes on by itself', await I.sees(`state.away.up && $('awayText').textContent.includes('اشتراک دارد')`, 12), await say());
  relay.customers.change(lend.id, { until: 1 }); await I.sees(`!state.away.up`, 12); await I.press('#awayOff'); await I.sees(`!state.away.url`);
  await I.fill({ awayUrl: `http://127.0.0.1:${RELAY}#${lend.key}`, awayKey: '' }); await I.press('#awayForm button'); check('a line that is over is not taken, and no key is asked for', await toast('اشتراک این رله تمام شده') && await I.js(`$('awayKeyRow').hidden && !state.away.url`));
  }
})().catch((e) => check('the run finished', false, e.stack))
  .finally(() => done('Page' + (PART ? ` ${PART}` : ''), () => { kids.forEach((k) => k.kill()); chrome?.close(); fs.rmSync(picked, { recursive: true, force: true }); relay?.closeAllConnections(); relay?.close(() => fs.rmSync(lent, { recursive: true, force: true })); }));
