'use strict';
// The phone's page in a real Chrome, with the simulator as the box and the real relay between them:
//   node tests/page.js              the checks
//   node tests/page.js --pictures   and the README's pictures, taken again
// CHROME: the browser's path, where it is not one of the usual ones.
const { spawn } = require('child_process'), fs = require('fs'), os = require('os'), path = require('path');
const { createRelay } = require('../relay/server.js');
const root = path.join(__dirname, '..'), images = process.argv.includes('--pictures') ? path.join(root, 'docs', 'images') : null;
const chrome = [process.env.CHROME, '/usr/bin/google-chrome', 'C:/Program Files/Google/Chrome/Application/chrome.exe', '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'].find((p) => p && fs.existsSync(p));
const PORT = 8791, DEBUG = 9391, RELAY = 8792, KEY = 'a-key-for-this-test';
const BOX = `http://localhost:${PORT}`, profile = fs.mkdtempSync(path.join(os.tmpdir(), 'kashi-page-'));

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
async function until(f, seconds = 8) { for (let i = 0; i < seconds * 10; i++) { let v; try { v = await f(); } catch (e) { v = null; } if (v) return v; await sleep(100); } return null; }
let failed = 0;
const check = (what, ok, more = '') => { console.log(`${ok ? 'pass' : 'FAIL'}  ${what}${ok ? '' : '  ' + more}`); if (!ok) { failed++; console.log(`::error title=Page::${what} ${String(more).slice(0, 500)}`); } };
const post = (p, o, t) => fetch(BOX + p, { method: 'POST', headers: t ? { Authorization: 'Bearer ' + t } : {}, body: JSON.stringify(o) }).then(async (r) => ({ status: r.status, ...(await r.json()) }));
const get = (p, t) => fetch(BOX + p, { headers: { Authorization: 'Bearer ' + t } }).then((r) => r.json());
const tv = () => fetch(BOX + '/sim/tv').then((r) => r.json());

/** A tab of its own; [before] runs in it ahead of the page's own script. */
async function page(width, height, scale, mobile, url, before) {
  const tab = await (await fetch(`http://127.0.0.1:${DEBUG}/json/new?about:blank`, { method: 'PUT' })).json();
  const ws = new WebSocket(tab.webSocketDebuggerUrl); await new Promise((r) => { ws.onopen = r; });
  let id = 0; const wait = new Map();
  ws.onmessage = (m) => {
    const d = JSON.parse(m.data);
    if (wait.has(d.id)) { wait.get(d.id)(d); wait.delete(d.id); }
    if (d.method === 'Page.javascriptDialogOpening') cdp('Page.handleJavaScriptDialog', { accept: true });
    if (d.method === 'Runtime.exceptionThrown') check('no error in the page', false, JSON.stringify(d.params.exceptionDetails).slice(0, 500));
  };
  const cdp = (method, params = {}) => new Promise((r) => { wait.set(++id, r); ws.send(JSON.stringify({ id, method, params })); });
  const js = async (e) => {
    const r = await cdp('Runtime.evaluate', { expression: e, awaitPromise: true, returnByValue: true });
    if (r.result.exceptionDetails) throw new Error(e.slice(0, 80) + ': ' + JSON.stringify(r.result.exceptionDetails).slice(0, 500));
    return r.result.result.value;
  };
  await cdp('Page.enable'); await cdp('Runtime.enable');
  await cdp('Emulation.setFocusEmulationEnabled', { enabled: true });          // a tab behind another rests, as a phone's page does
  await cdp('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: scale, mobile });
  if (before) await cdp('Page.addScriptToEvaluateOnNewDocument', { source: before });
  await cdp('Page.navigate', { url });
  await until(() => js(`document.readyState === 'complete' && location.href !== 'about:blank'`)); await sleep(400);
  return {
    js, sees: (e, seconds) => until(() => js(e), seconds),
    fill: (o) => js(Object.entries(o).map(([k, v]) => `document.getElementById('${k}').value = ${JSON.stringify(v)};`).join('')),
    press: (selector) => js(`document.querySelector(${JSON.stringify(selector)}).click()`),
    async shot(name, dir = images) { if (!dir) return; await js('document.fonts.ready.then(() => 1)'); await sleep(300); const r = await cdp('Page.captureScreenshot', { format: 'png' }); fs.writeFileSync(path.join(dir, name), Buffer.from(r.result.data, 'base64')); },
    async files(selector, files) { const { result } = await cdp('Runtime.evaluate', { expression: `document.querySelector('${selector}')` }); await cdp('DOM.setFileInputFiles', { files, objectId: result.result.objectId }); },
    close: () => cdp('Page.close')
  };
}

const kids = []; let relay;
(async () => {
  if (!chrome) throw new Error('no Chrome here; name it in CHROME');
  kids.push(spawn(process.execPath, [path.join(root, 'sim/server.js')], { env: { ...process.env, PORT }, stdio: 'inherit' }));
  kids.push(spawn(chrome, ['--headless=new', '--no-sandbox', `--remote-debugging-port=${DEBUG}`, `--user-data-dir=${profile}`, '--no-first-run', '--hide-scrollbars', 'about:blank'], { stdio: 'ignore' }));
  relay = createRelay({ key: KEY, web: path.join(root, 'web', 'remote') }).listen(RELAY);
  await until(() => fetch(`http://127.0.0.1:${DEBUG}/json/version`), 20); await until(tv);

  // ---- pairing, and who the manager is
  const T = await page(960, 540, 1.5, false, BOX + '/tv');
  await T.shot('tv-home.png');
  await T.js(`send({ focus: 4 })`);
  check('the first pairing says it makes a manager', await T.sees(`document.getElementById('owner')?.textContent.includes('می‌شود')`));
  const P = await page(390, 844, 2, true, `${BOX}/#${(await tv()).code}`);
  await P.fill({ phoneName: 'صدرا' }); await P.press('#pairForm button');
  await P.sees(`localStorage.getItem('token')`);
  const old = await P.js(`localStorage.getItem('token')`);
  check('the QR address pairs', /^[0-9a-f]{64}$/.test(old), old);
  await P.sees(`document.querySelectorAll('.tile').length === 4`); await P.shot('phone-apps.png');
  await P.js(`go('keys')`); await P.shot('phone-keys.png');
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
  const soon = new Date(Date.now() + 1500).toTimeString().slice(0, 5);
  await post('/api/reminders', { reminders: [...(await get('/api/reminders', token)).reminders, { text: 'قرص قند', time: soon }] }, token);
  check('it comes on the TV at its time', await until(async () => (await tv()).message?.text === 'قرص قند', 65)); await T.shot('tv-reminder.png');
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
  .finally(() => {
    kids.forEach((k) => k.kill()); relay?.closeAllConnections(); relay?.close();
    console.log(failed ? `${failed} failed` : 'all passed');
    setTimeout(() => { try { fs.rmSync(profile, { recursive: true, force: true }); } catch { /* Chrome is still letting go of it */ } process.exit(failed ? 1 : 0); }, 500);
  });
