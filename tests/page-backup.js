'use strict';
// The backup's page on the phone, in a real Chrome with the simulator as the box:  node tests/page-backup.js
// It runs beside tests/page.js. SHOTS: a folder for its pictures.
const { spawn } = require('child_process'), fs = require('fs'), path = require('path');
const { browser, check, done, sleep, until, port } = require('./chrome.js'), { lock, unlock, pack, unpack } = require('../sim/backup.js');
const root = path.join(__dirname, '..'), PORT = port(8845), DEBUG = port(9441), BOX = `http://localhost:${PORT}`, SHOTS = process.env.SHOTS;

const post = (p, o, t) => fetch(BOX + p, { method: 'POST', headers: t ? { Authorization: 'Bearer ' + t } : {}, body: Buffer.isBuffer(o) ? o : JSON.stringify(o) }).then(async (r) => ({ status: r.status, ...(await r.json()) }));
const tv = () => fetch(BOX + '/sim/tv').then((r) => r.json()), set = (o) => fetch(BOX + '/sim/tv', { method: 'POST', body: JSON.stringify(o) }).then((r) => r.json());
/** Beside Chrome's own: a test that ends meanwhile leaves it alone. */
const file = (name, bytes) => { const f = path.join(chrome.profile, name); fs.writeFileSync(f, bytes); return f; };

let sim, chrome;
(async () => {
  sim = spawn(process.execPath, [path.join(root, 'sim/server.js')], { env: { ...process.env, PORT, HERE: '192.168.1.5-' + 'ab'.repeat(32) }, stdio: 'inherit' });
  chrome = await browser(DEBUG, null); await until(tv);
  const pair = async (name) => (await post('/api/pair', { code: await until(async () => { await set({ focus: 4 }); return (await tv()).code; }), name })).token, token = await pair('صدرا');
  const open = (w, h, before = '') => chrome.page(w, h, 2, true, `${BOX}/#k=${token}`, `localStorage.setItem('token', '${token}'); window.calls = []; window.asked = []; window.copied = [];
    window.confirm = (t) => { asked.push(t); return !window.no; };
    document.addEventListener('DOMContentLoaded', () => { const go = way.request.bind(way); way.request = async (p, o) => { calls.push(p); if (window.lag) await nap(lag); return go(p, o); }; copy = async (t) => { copied.push(t); return true; };
      keepFile = async (name, blob) => { window.taken = { name, bytes: btoa([...new Uint8Array(await blob.arrayBuffer())].map((c) => String.fromCharCode(c)).join('')) }; return !window.no; }; });` + before);
  const P = await open(390, 844), text = (id) => P.js(`$('${id}').textContent`), size = (w, h) => P.cdp('Emulation.setDeviceMetricsOverride', { width: w, height: h, deviceScaleFactor: 2, mobile: true });
  const step = (name, seconds) => P.sees(`[...document.querySelectorAll('#backupPage > [data-step]')].filter((s) => !s.hidden).every((s) => s.dataset.step === '${name}') && drawnStep === '${name}'`, seconds), says = (words) => P.sees(`!$('backupSorry').hidden && $('backupSorry').textContent.includes('${words}')`);
  const type = async (code) => { await P.js(`$('backupTyped').value = ${JSON.stringify(code)}; $('backupTyped').oninput()`); await P.press('#backupForm .main'); }, pick = async (f) => { await P.files('#backupFiles', [f]); await sleep(150); };

  // ---- the page, and what there is to be taken
  await P.sees('state'); await P.js(`go('more')`); check('its row is there', await P.sees(`!rowOf('backupPage').hidden && rowOf('backupPage').offsetHeight >= 44`)); await P.js(`$('more').scrollTo(0, 9999)`); await P.shot('backup-row.png', SHOTS);
  await P.press('#more [data-page=backupPage]'); check('it says that there is none yet', await P.sees(`tab === 'backupPage' && $('backupLast').textContent.includes('هنوز')`) && await P.js(`$('topName').textContent === 'پشتیبان' && $('backupPhotosRow').hidden`), await text('backupLast')); await P.shot('backup-none.png', SHOTS);
  const jpeg = (n) => Buffer.concat([Buffer.from([0xff, 0xd8]), Buffer.alloc(n, 7)]); for (let i = 0; i < 3; i++) await post('/api/photo', jpeg(9e5), token);
  await P.js(`back(); go('backupPage')`); check('photos are offered, with their size', await P.sees(`!$('backupPhotosRow').hidden && $('backupPhotosSize').textContent === '۳ عکس، ۳ مگابایت' && $('backupPhotos').getAttribute('aria-checked') === 'true'`), await text('backupPhotosSize')); await P.shot('backup-page.png', SHOTS);
  await P.js(`way.away = true; drawBackup()`); check('but not where they would have to go by the relay alone', await P.js(`$('backupPhotosRow').hidden`)); await P.js(`way.away = false; drawBackup()`);

  // ---- one is made; the line breaks on its way
  await set({ cut: 3, backup: { work: 1500 } }); await P.press('#backupMake'); check('it says that the box works at it', await step('work') && await P.js(`$('workSaid').textContent.includes('آماده') && $('workMeter').hidden && unsaved()`), await text('workSaid')); await P.shot('backup-making.png', SHOTS);
  check('and how far it is on the way here', await P.sees(`!$('workMeter').hidden && $('workSaid').textContent.includes('٪')`, 12), await text('workSaid'));
  check('then the code is there, in fours', await step('made', 20) && await P.js(`[...$('backupCode').children].length === 4 && [...$('backupCode').children].every((s) => /^[۰-۹]{4}$/.test(s.textContent)) && document.activeElement?.closest('[data-step=made]')`)); await P.shot('backup-made.png', SHOTS);
  await P.press('#backupCopy'); const code = (await P.js(`copied.at(-1)`)).replace(/ /g, ''); check('it can be copied', /^\d{16}$/.test(code) && await P.js(`latin($('backupCode').textContent) === '${code}'`));
  check('nothing on the phone keeps it', await P.js(`!JSON.stringify([localStorage, sessionStorage, location.href, history.state]).includes('${code}')`)); check('nor does the TV show it', !JSON.stringify(await tv()).includes(code));
  await P.js(`window.no = true`); await P.press('#backupSave'); await sleep(200); check('a share sheet that was shut leaves it to be saved', await P.js(`!newOne.saved && $('backupSave').textContent === 'ذخیره در گوشی'`));
  await P.press('#backupDone'); check('leaving without the file is asked about', await P.js(`asked.at(-1).includes('ذخیره نشده') && !!newOne`)); await P.js(`window.no = false`);
  await P.press('#backupSave'); check('saved, it says so', await P.sees(`newOne.saved && $('backupWhere').textContent.includes('ذخیره شد') && $('backupDone').classList.contains('main')`)); await P.shot('backup-saved.png', SHOTS);
  const saved = await P.js(`taken`), bytes = Buffer.from(saved.bytes, 'base64'), inside = unpack(unlock(code, bytes));
  check('the file is whole, though the line broke, and only that code opens it', /^kashi-\d{4}-\d\d-\d\d\.kashi$/.test(saved.name) && inside.files.length === 3 && inside.what.box.tiles.length === 4 && (() => { try { unlock('0'.repeat(16), bytes); } catch { return true; } })(), saved.name);
  await P.js(`back()`); await P.js(`go('backupPage')`); check('another page and back: the code is still there', await step('made')); await P.press('#backupDone');
  check('done, it is gone, and the page says when the last one was', await step('none') && await P.js(`asked.at(-1).includes('کد را') && !newOne && $('backupCode').childElementCount === 0 && !unsaved()`) && await P.sees(`$('backupLast').textContent.startsWith('آخرین پشتیبان:')`), await text('backupLast'));
  await P.press('#backupPhotos'); await P.press('#backupMake'); await step('made', 12); await P.press('#backupSave'); await P.sees(`newOne.saved`);
  const code2 = (await P.js(`newOne.code`)), small = Buffer.from(await P.js(`taken.bytes`), 'base64'); check('without the photos it is small', small.length < 2e4 && unpack(unlock(code2, small)).files.length === 0, small.length); await P.press('#backupDone');
  await P.press('#backupMake'); await step('work'); await P.press('#workStop'); await sleep(2200); check('given up, nothing comes of it', await step('none') && await P.js(`!newOne && !task && !calls.slice(-2).includes('backup/take?at=0')`));
  await set({ backup: { room: 0, work: 200 } }); await P.press('#backupMake'); check('a full box says so', await says('پر است') && await step('none')); await P.shot('backup-full.png', SHOTS); await set({ backup: { room: 1e9 } });

  // ---- the box becomes another one meanwhile, and gets it back
  const F = file(saved.name, bytes), before = await tv(), apps = before.apps;
  await set({ apps: apps.filter((a) => a.pkg !== 'namava'), phones: [], print: 'cd'.repeat(32), secret: 'another', tunnel: { empty: true } }); const mine = await pair('گوشی تازه'); await post('/api/tiles', { tiles: [{ kind: 'app', label: 'Chrome', target: 'chrome', color: 1 }] }, mine); await post('/api/theme', { theme: 3 }, mine); await post('/api/reminders', { reminders: [] }, mine);
  await P.close(); const N = await chrome.page(390, 844, 2, true, `${BOX}/#k=${mine}`, `localStorage.setItem('token', '${mine}'); window.asked = []; window.confirm = (t) => { asked.push(t); return true; }; window.calls = [];
    document.addEventListener('DOMContentLoaded', () => { const go = way.request.bind(way); way.request = async (p, o) => { calls.push(p); if (window.lag) await nap(lag); return go(p, o); }; });`);
  Object.assign(P, N); await P.sees('state'); await P.js(`go('more'); go('backupPage')`);
  await pick(file('عکس خانه.jpg', jpeg(500))); check('another file is said to be none', await says('پشتیبان کاشی نیست') && await step('none') && await P.js(`!calls.includes('backup/new')`), await text('backupSorry')); await P.shot('backup-wrong-file.png', SHOTS);
  await pick(F); check('the file is taken, and its code is asked for', await step('picked') && await P.js(`$('backupFile').textContent.includes('${saved.name}') && document.activeElement.id === 'backupTyped' && $('backupSorry').hidden`)); await P.shot('backup-code.png', SHOTS);
  await type('1234 5'); check('a code too short is told before anything is sent', await says('این ۵ رقم دارد') && await P.js(`!calls.includes('backup/new') && $('backupTyped').value === '۱۲۳۴ ۵'`), await text('backupSorry'));
  await set({ cut: 1 }); await type('0'.repeat(16)); check('it goes to the box', await step('work')); check('and a wrong code is said to be wrong', await says('نمی‌خورد') && await step('picked') && await P.js(`$('backupTyped').value === '۰۰۰۰ ۰۰۰۰ ۰۰۰۰ ۰۰۰۰'`), await text('backupSorry')); await P.shot('backup-wrong-code.png', SHOTS);
  const pieces = () => P.js(`calls.filter((c) => c === 'backup/new').length`), persian = code.replace(/\d/g, (d) => '۰۱۲۳۴۵۶۷۸۹'[d]);
  await type(persian); check('the right one, in Persian digits, opens it without another sending', await step('opened', 12) && await pieces() === 1);
  const list = await P.js(`[...$('backupList').querySelectorAll('dd')].map((d) => d.textContent).join('|')`); check('it says what is in it', /[۰-۹]{4}\|X96 Max\|صدرا\|۴\|۱\|۹\|۳$/.test(list), list);
  check('and which app is missing here', await P.js(`!$('backupMissing').hidden && $('backupMissing').textContent.includes('نماوا') && !$('backupMissing').textContent.includes('فیلیمو')`)); check('and to leave the old box off', await P.js(`!$('backupTwo').hidden && $('backupTwo').textContent.includes('روشن نکن') && $('backupFar').hidden`)); await P.shot('backup-opened.png', SHOTS); await P.js(`$('backupPage').scrollTo(0, 9999)`); await P.shot('backup-question.png', SHOTS);
  await P.press('#backupNo'); check('no is no', await step('none') && (await tv()).theme === 3 && (await tv()).tiles.length === 1);
  await pick(F); await type(code); await step('opened', 12); await P.press('#backupNo'); await pick(F); await P.sees('oldOne'); await P.js(`oldOne.at = Date.now()`); await set({ backup: { forget: true } }); const n = await pieces(); await type(code); check('one the box has let go of is sent again by itself', await step('opened', 12) && await pieces() === n + 1);

  // ---- a file of another version, and one that is cut
  const R = async (f, c = code) => { await P.press('#backupNo'); await pick(f); await type(c); };
  await R(file('later.kashi', lock(code, pack({ ...inside.what, version: '99.1.0' })))); check('one of a newer Kashi says to bring this one up to date first', await says('به‌روز') && await step('picked')); await P.js(`$('backupLeave').click()`);
  await pick(file('cut.kashi', bytes.subarray(0, bytes.length - 9))); await type(code); check('one that is cut is not taken', await says('سالم نیست') && (await tv()).theme === 3, await text('backupSorry')); await P.press('#backupLeave'); check('and the words go with it', await P.js(`$('backupSorry').hidden`));

  // ---- yes
  await pick(F); await type(code); await step('opened', 12); await P.js(`document.activeElement.blur(); window.stood = 1`); await P.press('#backupYes');
  check('it says that the TV starts anew', await step('turning') && await P.js(`$('backupTurning').textContent.includes('صبر کن') && unsaved()`)); await P.shot('backup-turning.png', SHOTS); await sleep(3500); check('and stays there while nobody answers', await step('turning'));
  await P.js(`turning.late = true; drawBackup()`); check('after long it says what to do', await P.js(`$('backupTurning').textContent.includes('برق')`));
  check('back, the page begins anew and says so', await until(() => P.js(`!window.stood && tab === 'backupPage' && drawnStep === 'back'`), 25)); await sleep(300); await P.shot('backup-back.png', SHOTS);
  const now = await tv(); check('the box is what it was', now.print === 'ab'.repeat(32) && now.theme === before.theme && JSON.stringify(now.tiles) === JSON.stringify(before.tiles) && now.tunnel.servers.length === 9, JSON.stringify([now.print.slice(0, 4), now.theme, now.tiles.length]));
  check('with its phones, and the one that asked', now.phones.join() === 'صدرا,گوشی تازه', now.phones.join()); check('which is still in', await P.js(`!$('app').hidden && $('pair').hidden && document.documentElement.dataset.theme === '9'`));
  check('what is missing is said again, and what Android wants anew', await P.js(`$('backStill').textContent.includes('نماوا') && !$('backAccess').hidden`));
  await P.press('#backAccess'); check('and leads there', await P.sees(`tab === 'accessPage' && trail.join() === 'home,more,accessPage'`), await P.js(`trail.join()`)); await P.js(`back(); go('backupPage')`); check('it says so once', await step('none')); await P.js(`location.reload()`); await sleep(500); check('loaded anew, too', await P.sees(`state && tab === 'home' && !missed`));

  // ---- the answer to it is lost
  await P.js(`go('more'); go('backupPage')`); await P.sees(`seenBackup`); await set({ theme: 5 }); await pick(F); await type(code); await step('opened', 12); check('a backup of this very box warns of no other', await P.js(`$('backupTwo').hidden`));
  await P.js(`{ const go = way.request; way.request = async (p, o) => { const r = await go(p, o); if (p === 'backup/restore' && !window.lost) { window.lost = 1; throw new TypeError('gone'); } return r; }; }`); await P.press('#backupYes');
  check('it is asked for again, and all the same', await until(() => P.js(`!window.lost && drawnStep === 'back'`), 30) && (await tv()).theme === 9); await P.press('#backDone'); check('done leads home', await P.sees(`tab === 'home'`));

  // ---- sizes, looks
  const looks = async (name, w, h) => {
    const poor = await P.js(`[...document.querySelectorAll('#backupPage :is(button, input)')].filter((b) => b.offsetParent).filter((b) => { const r = b.getBoundingClientRect(); return (r.height < 43.5 && !b.classList.contains('switch')) || r.width < 43.5 || r.left < 0 || r.right > innerWidth + 1; }).map((b) => b.id || b.textContent).join()`);
    check(`${name}: its buttons are for a finger, and nothing is wider than ${w} pixels`, !poor && await P.js(`document.documentElement.scrollWidth <= innerWidth && $('backupPage').scrollWidth <= $('backupPage').clientWidth && [...document.querySelectorAll('#backupCode span')].every((s) => { const r = s.getBoundingClientRect(), b = $('backupCode').getBoundingClientRect(); return !s.offsetParent || (r.left >= b.left && r.right <= b.right && b.left >= 0 && b.right <= innerWidth && document.querySelector('[data-step=made]').scrollWidth <= document.querySelector('[data-step=made]').clientWidth && s.scrollHeight <= s.offsetHeight + 2); })`), poor); await P.shot(`backup-${name}-${w}.png`, SHOTS);
  };
  const LONG = { at: Date.now(), version: '0.12.0', model: 'Amlogic S905X4 Android TV Box 4K Ultra HD', phones: ['مامان‌بزرگ', 'iPhone (Sadra) with a rather long name', '<b>علی</b>', 'خاله'], tiles: 5, reminders: 12, servers: 243, photos: 118, missing: ['فیلیمو', 'Namava', 'یک برنامه با نام خیلی خیلی طولانی', 'VLC'].map((name) => ({ pkg: name, name })), print: 'x', away: '' };
  await P.js(`go('more'); go('backupPage')`); await P.sees(`seenBackup`);
  for (const [w, h] of [[320, 568], [360, 640], [375, 667], [390, 844], [430, 932], [844, 390]]) {
    await size(w, h); await P.js(`oldOne = missed = newOne = null; seenBackup = { at: Date.now() - 864e5, photos: 1240, size: 6.4e8 }; drawBackup()`); await sleep(200); await looks('page', w, h);
    await P.js(`newOne = { name: '${saved.name}', code: '8888000088880000', file: new Blob(['x'.repeat(2e6)]), saved: false }; drawBackup()`); await looks('made', w, h); await P.js(`newOne = null; oldOne = { file: new File(['x'], 'kashi-1405-10-07 (نسخه‌ی خانه‌ی مامان‌بزرگ) copy copy.kashi'), at: 0, what: null }; $('backupFile').replaceChildren(el('bdi', { textContent: oldOne.file.name }), '، ' + size(5e6)); $('backupTyped').value = '۸۸۸۸ ۸۸۸۸ ۸۸۸۸ ۸۸۸۸'; drawBackup()`); await looks('code', w, h);
    check(`the whole code can be seen where it is typed, at ${w}`, await P.js(`$('backupTyped').scrollWidth <= $('backupTyped').clientWidth`)); await P.js(`way.away = true; oldOne.what = ${JSON.stringify(LONG)}; drawWhat(oldOne.what); drawBackup()`); await looks('opened', w, h); await P.js(`way.away = false; oldOne = null; missed = []; drawMissing($('backStill'), ${JSON.stringify(LONG.missing)}); drawBackup()`); await looks('back', w, h);
  }
  check('a name is a name, and no HTML', await P.js(`$('backupList').querySelectorAll('b').length === 0 && $('backupList').textContent.includes('<b>علی</b>') && !$('backupFar').hidden`));
  await size(390, 844); check('every button and field has a name', await P.js(`[...document.querySelectorAll('#backupPage :is(button, input)')].every((b) => b.getAttribute('aria-label') || b.getAttribute('aria-labelledby') || b.labels?.length || b.textContent.trim())`));
  if (SHOTS) for (const t of [2, 3, 5, 6, 7]) { await P.js(`document.documentElement.dataset.theme = '${t}'; missed = null; newOne = { name: 'x', code: '1234567890123456', file: new Blob(['x']), saved: false }; drawBackup()`); await P.shot(`backup-theme-${t}.png`, SHOTS); }

  // ---- closed, and going wrong
  await P.js(`newOne = missed = oldOne = null; drawBackup(); back(); calls.length = 0`); await sleep(2600); check('closed, it asks nothing', await P.js(`!calls.some((c) => c.startsWith('backup'))`)); await P.js(`seenBackup = null; const go2 = way.request; way.request = (p, o) => (p === 'backup' ? Promise.reject(new TypeError('x')) : go2(p, o)); go('backupPage')`); check('with no answer it says that', await P.sees(`$('backupLast').textContent === 'تلویزیون جواب نمی‌دهد' && !$('backupMake').disabled`)); await P.close();

  // ---- an older box
  await set({ noBackup: true }); const O = await chrome.page(390, 844, 2, true, `${BOX}/#k=${token}`, `localStorage.setItem('token', '${token}'); window.calls = []; document.addEventListener('DOMContentLoaded', () => { const go = way.request.bind(way); way.request = (p, o) => { calls.push(p); return go(p, o); }; });`);
  await O.sees('state'); await O.js(`go('more')`); check('an older box has no such page', await O.sees(`tab === 'more' && rowOf('backupPage').hidden && !may('backupPage')`)); await O.js(`go('backupPage')`); await sleep(300); check('and is asked for none', await O.js(`tab === 'more' && !calls.some((c) => c.startsWith('backup'))`));
})().catch((e) => check('the test ran to its end', false, e.stack)).finally(() => done('The backup page', () => { sim.kill(); chrome?.close(); }));
