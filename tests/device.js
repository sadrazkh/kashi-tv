'use strict';
// The real app on a real Android (CI: an Android TV emulator), driven as a phone would:
//   node tests/device.js <apk> [folder for screenshots]
// adb must see exactly one device. The runner is 10.0.2.2 to an emulator: the VPN's far end (a small
// SOCKS server) and the relay of another city run here.
const { execFile, execFileSync } = require('child_process');
const fs = require('fs'), net = require('net'), path = require('path');
const { createRelay } = require('../relay/server.js');
const [apk, shots = 'shots'] = process.argv.slice(2);
fs.mkdirSync(shots, { recursive: true });
const PKG = 'ir.kashi.tv', KEYS = `${PKG}/${PKG}.RemoteKeys`;
const BOX = 'http://127.0.0.1:18765';          // through adb
let LAN = 'http://127.0.0.1:18766';          // through the emulator's own network card, as a phone on the Wi-Fi comes
const RELAY = 8793, RELAY_KEY = 'a-key-for-this-test';

const adb = (...a) => execFileSync('adb', a, { encoding: 'utf8', maxBuffer: 64e6, timeout: /^(install|reboot|wait)/.test(a[0]) ? 180000 : 40000, stdio: ['ignore', 'pipe', 'pipe'] });
const sh = (c) => adb('shell', c).trim();
/** Not waited for with everything stopped: the far end it speaks to is in this very process. */
const shLater = (c) => new Promise((r) => execFile('adb', ['shell', c], { timeout: 40000 }, (e, out) => r(String(out || ''))));
const quiet = (f) => { try { return f(); } catch (e) { return ''; } };
const note = (text) => { results.push('      ' + text); return console.log(`${text}\n::notice title=Android ${sdk}::${text}`); };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const sdk = Number(sh('getprop ro.build.version.sdk'));
let failed = 0, n = 0, relay = null;
const results = [];
const check = (what, ok, more = '') => { results.push(`${ok ? 'pass' : 'FAIL'}  ${what}${ok ? '' : '  ' + more}`); console.log(`${ok ? 'pass' : 'FAIL'}  ${what}${ok ? '' : '  ' + String(more).slice(0, 600)}`); if (!ok) { failed++; console.log(`::error title=Android ${sdk}::${what} ${String(more).slice(0, 600).replace(/\n/g, ' ')}`); } return ok; };
const shot = (name) => quiet(() => fs.writeFileSync(path.join(shots, `${sdk}-${String(++n).padStart(2, '0')}-${name}.png`), execFileSync('adb', ['exec-out', 'screencap', '-p'], { maxBuffer: 64e6 })));
async function until(f, seconds = 20) { for (let i = 0; i < seconds * 2; i++) { let v; try { v = await f(); } catch (e) { v = null; } if (v) return v; await sleep(500); } return null; }

let token = null;
async function ask(p, body, base = BOX, as = token, seconds = 20) {
  const r = await fetch(`${base}/api/${p}`, { method: body ? 'POST' : 'GET', headers: { Authorization: 'Bearer ' + as }, body: body && (Buffer.isBuffer(body) ? body : JSON.stringify(body)), signal: AbortSignal.timeout(seconds * 1000) });
  const out = (r.headers.get('content-type') || '').includes('json') ? await r.json() : await r.arrayBuffer();
  return { status: r.status, ...(out instanceof ArrayBuffer ? { bytes: out.byteLength } : out) };
}
const state = () => ask('state');
/** The screen as text. It takes the accessibility services away while it runs, so their return is waited for. */
async function screen() {
  // the reader and an app's accessibility service push each other aside, and then it often finds no window: the service steps back first
  const had = token && (await state().catch(() => ({}))).keys;
  if (had) await keyService(false);
  const x = quiet(() => adb('exec-out', 'uiautomator dump /dev/tty'));
  if (had) await keyService(true);
  const nodes = [...x.matchAll(/<node ([^>]*)>/g)].map((m) => Object.fromEntries([...m[1].matchAll(/([\w-]+)="([^"]*)"/g)].map((a) => [a[1], a[2]])));
  return { nodes, text: nodes.map((d) => d.text || d['content-desc']).filter(Boolean).join(' | ') };
}
const top = () => (sh('dumpsys activity activities').match(/(?:topResumedActivity|mResumedActivity|ResumedActivity)[=:].*? ([\w.]+\/[\w.$]+)/) || [])[1] || '';
const latin = (s) => s.replace(/[۰-۹]/g, (d) => d.charCodeAt(0) & 15);
async function tap(re) {
  const node = await until(async () => (await screen()).nodes.find((d) => re.test(d.text)), 25);
  if (!node) return false;
  const [x1, y1, x2, y2] = node.bounds.match(/\d+/g).map(Number);
  sh(`input tap ${(x1 + x2) >> 1} ${(y1 + y2) >> 1}`); return true;
}
const keyService = async (on) => {
  sh('settings put secure enabled_accessibility_services ' + (on ? KEYS : 'null')); if (on) sh('settings put secure accessibility_enabled 1');
  return until(async () => (await state()).keys === on, 15);
};
/** Where the focus is, by the app's own list of its views: reading the screen would push the key service aside. */
function focused(pkg) {
  const own = quiet(() => sh('dumpsys activity top')).split(/^\s*ACTIVITY /m).find((x) => x.startsWith(pkg)) || '';
  const m = own.match(/([\w.$]+)\{\w+ [A-Z.]+ .F\S* (-?\d+,-?\d+--?\d+,-?\d+)/);
  return m && `${m[1].split('.').pop()} ${m[2]}`;
}
/** After a touch nothing has the focus until a first key; and an app still filling its list keeps it on the list itself. A person presses again: so does this. But every press must be taken. */
async function goesDown(what, pkg) {
  const said = [], down = async () => { said.push((await ask('key', { key: 'down' })).status); await sleep(700); };
  let from = focused(pkg), to = null;
  for (let i = 0; i < 3 && !from; i++) { await down(); from = focused(pkg); }
  for (let i = 0; i < 6 && from && (!to || to === from); i++) { await down(); to = focused(pkg); }
  note(`${what}: ${from} → ${to} with ${said.length}`);
  check(what, from && to && from !== to && said.every((s) => s === 200), `${from} → ${to}, answers ${said}, top ${top()}`);
}
const forward = () => { adb('forward', 'tcp:18765', 'tcp:8765'); quiet(() => adb('emu', 'redir', 'add', 'tcp:18766:8765')); };

/** The VPN's far end: SOCKS5 without a password; every address answers "hello from <host>". */
const reached = [];
const socks = net.createServer((c) => {
  c.on('error', () => {});
  c.once('data', () => {
    c.write(Buffer.from([5, 0]));
    c.once('data', (d) => {
      const host = d[3] === 1 ? [...d.subarray(4, 8)].join('.') : d[3] === 3 ? d.subarray(5, 5 + d[4]).toString() : 'v6';
      c.write(Buffer.from([5, d[1] === 1 ? 0 : 7, 0, 1, 0, 0, 0, 0, 0, 0]));
      reached.push(host);
      c.on('data', () => { const b = 'hello from ' + host; c.end(`HTTP/1.1 200 OK\r\nContent-Length: ${b.length}\r\nConnection: close\r\n\r\n${b}`); });
    });
  });
});

(async () => {
  console.log(`Android ${sh('getprop ro.build.version.release')} (${sdk}), ${sh('getprop ro.product.cpu.abi')}`);
  socks.listen(11080, '0.0.0.0');
  adb('logcat', '-b', 'all', '-c');
  adb('install', '-r', '-g', apk);
  forward();

  // ---- opens, and a phone pairs
  sh(`am start -W -n ${PKG}/.HomeActivity`);
  check('the web server answers', await until(async () => (await fetch(BOX + '/')).ok, 40), quiet(() => adb('logcat', '-d', '-t', '80', '*:E')));
  check('the page has its font and script', (await Promise.all(['app.js', 'style.css', 'vazirmatn_500.ttf'].map((f) => fetch(`${BOX}/${f}`)))).every((r) => r.ok));
  const lan = await until(async () => (await fetch(LAN + '/')).ok, 10);
  // Android 9's emulator keeps its Wi-Fi in a network of its own, out of this runner's reach
  if (lan || sdk > 28) check('a phone on the network reaches it', lan); else { LAN = BOX; note('its network card cannot be reached from here'); }
  check('a stranger is refused', (await ask('state')).status === 401);
  sh('input keyevent WAKEUP'); await sleep(2000); shot('home');
  const first = await screen();
  check('the TV shows the home screen', first.text.includes('کنترل با گوشی'), first.text);
  await tap(/کنترل با گوشی/); await until(async () => (await screen()).text.includes('اسکن کن')); shot('pair');
  const pairing = await screen();
  const code = (latin(pairing.text).match(/(\d{3}) (\d{3})(?!\d)/) || []).slice(1).join('');
  if (!check('the TV shows a code', code.length === 6, pairing.text)) throw new Error('no code');
  token = (await ask('pair', { code, name: 'صدرا' })).token;
  const s = await state();
  check('the first phone is the manager', s.owner === true, JSON.stringify(s));
  check('the initial theme is night gathering', s.theme === 9);
  check('the themed page has its assets', (await Promise.all(['themes.css', 'header-9.webp', 'previews.webp', 'theme-9.webp'].map((f) => fetch(BOX + '/' + f)))).every((r) => r.ok));
  check('the TV went back to its home screen', await until(async () => (await screen()).text.includes('کنترل با گوشی')));

  // ---- the home screen and its keys
  const apps = (await ask('apps')).apps;
  const settings = apps.find((a) => /settings/i.test(a.pkg));
  check('apps are listed', apps.length > 0, JSON.stringify(apps));
  const app = settings || apps[0];
  check('an app has an icon', (await ask('icon?pkg=' + app.pkg)).bytes > 100);
  await ask('tiles', { tiles: [{ kind: 'app', label: 'تنظیمات تلویزیون', target: app.pkg, color: 0 }, { kind: 'link', label: 'اخبار', target: 'https://example.com', color: 2 }] });
  await sleep(1500); shot('tiles');
  await ask('key', { key: 'left' }); await ask('key', { key: 'right' }); await ask('key', { key: 'ok' });
  check('OK on a tile opens its app', await until(() => top().startsWith(app.pkg)), top());

  // ---- keys inside another app
  // a box with no ADB to turn on: below Android 13 the accessibility service moves the focus by itself
  if (sdk < 33) {
    await keyService(true); await sleep(1000);
    await goesDown('the key service alone moves the focus in another app', app.pkg);
    const here = top();
    check('and its OK presses what has the focus', (await ask('key', { key: 'ok' })).status === 200, String(focused(app.pkg)));
    await sleep(2500); for (let i = 0; i < 4 && top() !== here; i++) { sh('input keyevent BACK'); await sleep(1500); }        // out of whatever it opened
    await keyService(false);
  }
  // the quick way: the box's own ADB, one "Allow" on the TV, and Kashi gives itself every other permission
  // An emulator's adbd answers at its own port 5555 from Android 14 on; before, only at this runner's, so that one is lent to it
  quiet(() => adb('tcpip', '5555')); await sleep(3000); quiet(() => adb('wait-for-device')); forward();
  if (sdk < 34) adb('reverse', 'tcp:5555', 'tcp:5555');
  await until(async () => (await state()).status === 200);
  const setUp = ask('setup', { what: 'auto' }, LAN, token, 70).catch((e) => ({ status: 0, error: String(e.cause || e) }));
  let asked = false;
  for (let i = 0; i < 4 && !asked && (await Promise.race([setUp, sleep(4000)])) === undefined; i++) {
    const s = await screen(); if (!/USB debugging/i.test(s.text)) continue;
    shot('allow'); await tap(/^Always allow/i); asked = await tap(/^(OK|ALLOW)$/i);
  }
  const quick = await setUp;
  fs.writeFileSync(path.join(shots, `${sdk}-log-0.txt`), quiet(() => adb('logcat', '-d', '-t', '4000', '*:I')));
  note(`the quick way: ${quick.status === 200 ? 'worked' : quick.error}, ${asked ? 'asked on the TV' : 'no question on the TV'}`);
  check('one "Allow" gives every permission', quick.status === 200, JSON.stringify(quick) + ' ' + quiet(() => sh('getprop service.adb.tcp.port; getprop ro.adb.secure; logcat -d -s ShellKeys').replace(/\n/g, ' ')));
  // the last permission comes ten seconds later, and Android 11 restarts the app for it
  await sleep(12000); check('apps may be installed after it', /allow/.test(await until(() => sh(`appops get ${PKG} REQUEST_INSTALL_PACKAGES`), 5)), quiet(() => sh(`appops get ${PKG}`)));
  // the Android 11 emulator cannot write down the key that "Always" gave it (its log says so): there the app's next line asks again
  if (sdk < 33 && /Error writing key/.test(quiet(() => sh('logcat -d -s AdbDebuggingManager')))) {
    note('this emulator cannot keep the ADB key: ' + quiet(() => sh('ls -lZ /data/misc/adb 2>&1')).replace(/\n/g, ' '));
    for (let i = 0; i < 6 && !(await state()).realKeys; i++) { if (/USB debugging/i.test((await screen()).text)) await tap(/^(OK|ALLOW)$/i); await sleep(3000); }
  }
  check('the keys work after it', await until(async () => { const s = await state(); return s.keys && s.realKeys; }, 40), JSON.stringify(await state()));
  if (sdk < 33 && quick.status === 200) {
    await keyService(false);
    await ask('open', { pkg: app.pkg }); sh(`am start -n ${PKG}/.HomeActivity`); await until(() => top().startsWith(PKG));
    await ask('open', { pkg: app.pkg }); await until(() => top().startsWith(app.pkg)); await sleep(1500);
    await goesDown('ADB keys alone move the focus in another app', app.pkg);
  }
  check('the key service starts', await keyService(true));
  await ask('open', { pkg: app.pkg }); await until(() => top().startsWith(app.pkg));
  await goesDown('down moves the focus in another app', app.pkg);
  shot('in-app');
  check('back leaves the app', (await ask('key', { key: 'back' })).status === 200 && await until(() => !top().startsWith(app.pkg)), top());
  await ask('open', { pkg: app.pkg });
  check('a phone opens an app over the home screen', await until(() => top().startsWith(app.pkg)), top());
  await ask('key', { key: 'home' });
  check('the phone\'s Home leads to Kashi', await until(() => top().startsWith(PKG)), top());
  await ask('open', { pkg: app.pkg }); await until(() => top().startsWith(app.pkg));
  sh('input keyevent HOME'); await sleep(3000);
  check('so does the remote\'s own', await until(() => top().startsWith(PKG)), top());
  check('and the phone is told so', (await state()).home === true);
  const v0 = (await state()).volume; await ask('key', { key: v0.level < v0.max ? 'volup' : 'voldown' });
  check('volume moves', v0.fixed || await until(async () => (await state()).volume.level !== v0.level, 5), JSON.stringify(v0));

  // ---- a message over another app
  await ask('open', { pkg: app.pkg }); await until(() => top().startsWith(app.pkg));
  await ask('message', { text: 'قرصت را خوردی؟' });
  // reading the screen cuts the accessibility line for a moment; done while a window is just opening, that window is never told of again
  await until(() => top().startsWith(PKG)); await sleep(2000);
  let read = ''; check('a message comes over another app', await until(async () => (read = (await screen()).text).includes('قرصت را خوردی؟')), `${top()} read: ${read}`);
  shot('message');
  await ask('key', { key: 'ok' });
  check('and OK goes back to that app', await until(() => top().startsWith(app.pkg)), top());

  // ---- a reminder, over the same app
  const [h, m] = sh('date +%H:%M').split(':').map(Number), next = (h * 60 + m + 1) % 1440;
  const time = [next / 60 | 0, next % 60].map((x) => String(x).padStart(2, '0')).join(':');
  check('a reminder is kept', (await ask('reminders', { reminders: [{ text: 'قرص فشار', time }] })).status === 200);
  check('it comes at its time', await until(() => top().startsWith(PKG), 80) && (await screen()).text.includes('قرص فشار'), top());
  shot('reminder');
  await ask('key', { key: 'ok' });
  check('and the manager sees that it was seen', await until(async () => (await ask('reminders')).reminders[0].seen > 0, 10));

  // ---- photos
  check('a photo is taken', (await ask('photo', fs.readFileSync(path.join(__dirname, 'photo.jpg')))).status === 200);
  check('what is no photo is not', (await ask('photo', Buffer.from('hello'))).status === 409);
  const photos = (await ask('photos')).photos || [];
  check('it has a small picture for the phone', photos.length === 1 && (await ask('photo?small=1&name=' + photos[0])).bytes > 200, photos.join());
  check('photos show over another app', (await ask('photos/show', {})).status === 200 && await until(() => top().startsWith(PKG)), top());
  await sleep(1500); shot('photos'); await ask('key', { key: 'left' }); await ask('key', { key: 'back' });
  check('and Back leads to the home screen', await until(async () => (await screen()).text.includes('کنترل با گوشی')));

  // ---- another city: a relay on this runner, and a link for somebody who was never paired
  relay = createRelay({ key: RELAY_KEY, web: path.join(__dirname, '..', 'web', 'remote') }).listen(RELAY, '0.0.0.0');
  check('a wrong relay key is refused', (await ask('away', { url: `http://10.0.2.2:${RELAY}`, key: 'not-the-key-at-all' })).status === 409);
  check('the relay is joined', (await ask('away', { url: `http://10.0.2.2:${RELAY}`, key: RELAY_KEY })).status === 200 && await until(async () => (await state()).away.up), JSON.stringify((await state()).away));
  const outside = (await state()).away.url.replace(/\/$/, '').replace('10.0.2.2', '127.0.0.1');
  check('a paired phone reaches the box from outside', (await ask('state', null, outside)).owner === true);
  check('a stranger does not', (await ask('state', null, outside, 'x')).status === 401);
  check('nobody pairs from outside', (await ask('pair', { code: '123456' }, outside)).status === 403);
  const link = await ask('links', { label: 'سلام', steps: [{ kind: 'message', value: 'سلام از شیراز' }], days: 1, once: true });
  check('a one-tap link says what it does', (await ask('go?c=' + link.code, null, outside, '')).label === 'سلام', JSON.stringify(link));
  check('and does it', (await ask('go', { c: link.code }, outside, '')).status === 200 && await until(async () => (await screen()).text.includes('سلام از شیراز')));
  check('once', (await ask('go', { c: link.code }, outside, '')).status === 404);
  await ask('key', { key: 'ok' });

  // ---- the VPN
  check('no config yet is said', (await ask('vpn', { on: true })).status === 409);
  check('a config is taken', (await ask('vpn/import', { text: 'socks://10.0.2.2:11080#آزمایش' })).status === 200);
  await sleep(2500); shot('import');
  check('and asks on the TV', await tap(/^(افزودن|Add)$/), (await screen()).text);
  check('the config is there', await until(async () => (await state()).vpn.config), JSON.stringify((await state()).vpn));
  await ask('key', { key: 'home' });
  sh(`appops set ${PKG} ACTIVATE_VPN allow`);
  await ask('vpn', { on: true });
  const up = await until(async () => (await state()).vpn.state === 'connected', 60);
  check('the VPN connects', up, JSON.stringify((await state()).vpn));
  if (up) {
    const got = () => shLater(`printf 'GET / HTTP/1.0\\r\\nHost: kashi.test\\r\\n\\r\\n' | toybox nc -w 5 203.0.113.9 80`);
    check("another app's traffic goes through it", await until(async () => (await got()).includes('hello from kashi.test'), 15), reached.slice(-5).join());
    let ok = 0; for (let i = 0; i < 20; i++) if ((await ask('state', null, LAN).catch(() => ({}))).status === 200) ok++;
    check('the phone keeps its connection while the VPN is on', ok === 20, ok + ' of 20');
    check('so does a phone in another city', (await ask('state', null, outside)).status === 200);
  }

  // ---- an app from the phone: Kashi itself, which is also how it is brought up to date
  const updated = () => (sh(`dumpsys package ${PKG}`).match(/lastUpdateTime=(.*)/) || [])[1], was = updated();
  const sent = await ask('install/file', fs.readFileSync(apk), LAN, token, 120);
  check('an APK is taken', sent.status === 200, JSON.stringify(sent));
  // from Android 12 on an app may bring itself up to date without the question
  if (sdk < 31) { const yes = await tap(/^(install|update)$/i); if (!yes) shot('install'); check('Android asks on the TV', yes, (await screen()).text); }
  check('it is installed', await until(() => updated() !== was, 60), JSON.stringify((await state().catch(() => ({}))).install));
  check('and Kashi is back by itself', await until(async () => (await state()).status === 200, 60));
  check('with its VPN', await until(async () => (await state()).vpn.state === 'connected', 60), JSON.stringify((await state()).vpn));
  fs.writeFileSync(path.join(shots, `${sdk}-log-1.txt`), quiet(() => adb('logcat', '-d', '-t', '6000', '*:I')));

  // ---- a power cut
  check('the manager can switch themes', (await ask('theme', { theme: 8 })).status === 200);
  adb('reboot'); await sleep(5000);
  adb('wait-for-device'); await until(() => sh('getprop sys.boot_completed') === '1', 240);
  forward();
  check('after a restart the box answers by itself', await until(async () => (await state()).status === 200, 90));
  check('the chosen theme survived the restart', (await state()).theme === 8);
  check('its home screen is Kashi', await until(() => top().startsWith(PKG), 40), top());
  check('the keys work', await until(async () => (await state()).keys, 40));
  check('the VPN comes back by itself', await until(async () => (await state()).vpn.state === 'connected', 120), JSON.stringify((await state()).vpn));
  check('the relay comes back by itself', await until(async () => (await ask('state', null, outside)).status === 200, 60));
  await sleep(1500); shot('after-restart');
})().catch((e) => { check('the run finished', false, e.stack); shot('stopped'); })
  .finally(() => {
    const crash = quiet(() => adb('logcat', '-b', 'crash', '-d')).split('\n').filter((l) => /AndroidRuntime|libc|DEBUG/.test(l)).join('\n');
    check('nothing of ours crashed', !crash.includes(PKG), crash.slice(crash.indexOf(PKG) - 200));
    fs.writeFileSync(path.join(shots, `${sdk}-result.txt`), results.join('\n') + '\n');
    fs.writeFileSync(path.join(shots, `${sdk}-log.txt`), quiet(() => adb('logcat', '-d', '-t', '3000'))); console.log(failed ? `${failed} failed` : 'all passed'); process.exit(failed ? 1 : 0); });
