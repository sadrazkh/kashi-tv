'use strict';
// The real app on a real Android (CI: an Android TV emulator), driven as a phone would:
//   node tests/device.js <apk> [folder for screenshots]
// adb must see exactly one device. The runner is 10.0.2.2 to an emulator: the VPN's far end (a small
// SOCKS server) runs here.
const { execFileSync } = require('child_process');
const fs = require('fs'), net = require('net'), path = require('path');
const [apk, shots = 'shots'] = process.argv.slice(2);
fs.mkdirSync(shots, { recursive: true });
const PKG = 'ir.kashi.tv', KEYS = `${PKG}/${PKG}.RemoteKeys`;
const BOX = 'http://127.0.0.1:18765';          // through adb
const LAN = 'http://127.0.0.1:18766';          // through the emulator's own network card, as a phone on the Wi-Fi comes

const adb = (...a) => execFileSync('adb', a, { encoding: 'utf8', maxBuffer: 64e6, timeout: 180000, stdio: ['ignore', 'pipe', 'pipe'] });
const sh = (c) => adb('shell', c).trim();
const quiet = (f) => { try { return f(); } catch (e) { return ''; } };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const sdk = Number(sh('getprop ro.build.version.sdk'));
let failed = 0, n = 0;
const check = (what, ok, more = '') => { console.log(`${ok ? 'pass' : 'FAIL'}  ${what}${ok ? '' : '  ' + String(more).slice(0, 600)}`); if (!ok) { failed++; console.log(`::error title=Android ${sdk}::${what} ${String(more).slice(0, 600).replace(/\n/g, ' ')}`); } return ok; };
const shot = (name) => quiet(() => fs.writeFileSync(path.join(shots, `${sdk}-${String(++n).padStart(2, '0')}-${name}.png`), execFileSync('adb', ['exec-out', 'screencap', '-p'], { maxBuffer: 64e6 })));
async function until(f, seconds = 20) { for (let i = 0; i < seconds * 2; i++) { let v; try { v = await f(); } catch (e) { v = null; } if (v) return v; await sleep(500); } return null; }

let token = null;
async function ask(p, body, base = BOX, as = token) {
  const r = await fetch(`${base}/api/${p}`, { method: body ? 'POST' : 'GET', headers: { Authorization: 'Bearer ' + as }, body: body && JSON.stringify(body), signal: AbortSignal.timeout(20000) });
  const out = (r.headers.get('content-type') || '').includes('json') ? await r.json() : await r.arrayBuffer();
  return { status: r.status, ...(out instanceof ArrayBuffer ? { bytes: out.byteLength } : out) };
}
const state = () => ask('state');
/** The screen as text. It takes the accessibility services away while it runs, so their return is waited for. */
async function screen() {
  const had = token && (await state().catch(() => ({}))).keys;
  const x = quiet(() => adb('exec-out', 'uiautomator dump /dev/tty'));
  if (had) await until(async () => (await state()).keys, 15);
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
  check('a phone on the network reaches it', await until(async () => (await fetch(LAN + '/')).ok, 10));
  check('a stranger is refused', (await ask('state')).status === 401);
  await sleep(2000); shot('home');
  const first = await screen();
  check('the TV shows the home screen', first.text.includes('کنترل با گوشی'), first.text);
  for (let i = 0; i < 5 && !(await screen()).text.includes('اسکن کن'); i++) { if (i) sh('input keyevent DPAD_RIGHT DPAD_DOWN'); sh('input keyevent DPAD_CENTER'); await sleep(1200); }
  shot('pair');
  const pairing = await screen();
  const code = (latin(pairing.text).match(/(\d{3}) (\d{3})(?!\d)/) || []).slice(1).join('');
  if (!check('the TV shows a code', code.length === 6, pairing.text)) throw new Error('no code');
  token = (await ask('pair', { code, name: 'صدرا' })).token;
  const s = await state();
  check('the first phone is the manager', s.owner === true, JSON.stringify(s));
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
  sh(`settings put secure enabled_accessibility_services ${KEYS}`); sh('settings put secure accessibility_enabled 1');
  check('the key service starts', await until(async () => (await state()).keys));
  const focus = async () => { const f = (await screen()).nodes.find((d) => d.focused === 'true'); return f && f.bounds; };
  const before = await focus();
  for (let i = 0; i < 2; i++) await ask('key', { key: 'down' });
  await sleep(800);
  const after = await focus();
  check('down moves the focus in another app', before !== after, `${before} → ${after}`);
  shot('in-app');
  check('back is accepted', (await ask('key', { key: 'back' })).status === 200);
  await ask('open', { pkg: app.pkg });
  check('a phone opens an app over the home screen', await until(() => top().startsWith(app.pkg)), top());
  sh(`cmd package set-home-activity ${PKG}/.HomeActivity`);
  await ask('key', { key: 'home' });
  check('Home leads to Kashi', await until(() => top().startsWith(PKG)), top());
  check('and the phone is told so', (await state()).home === true);
  const v0 = (await state()).volume; await ask('key', { key: v0.level < v0.max ? 'volup' : 'voldown' });
  check('volume moves', v0.fixed || await until(async () => (await state()).volume.level !== v0.level, 5), JSON.stringify(v0));

  // ---- a message over another app
  await ask('open', { pkg: app.pkg }); await until(() => top().startsWith(app.pkg));
  await ask('message', { text: 'قرصت را خوردی؟' });
  check('a message comes over another app', await until(async () => (await screen()).text.includes('قرصت را خوردی؟')));
  shot('message');
  await ask('key', { key: 'ok' });
  check('and OK takes it away', await until(async () => !(await screen()).text.includes('قرصت را خوردی؟')));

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
    const got = () => quiet(() => sh(`printf 'GET / HTTP/1.0\\r\\nHost: a\\r\\n\\r\\n' | toybox nc -w 5 203.0.113.9 80`));
    check("another app's traffic goes through it", await until(() => got().includes('hello from 203.0.113.9'), 15), reached.slice(-5).join());
    let ok = 0; for (let i = 0; i < 20; i++) if ((await ask('state', null, LAN).catch(() => ({}))).status === 200) ok++;
    check('the phone keeps its connection while the VPN is on', ok === 20, ok + ' of 20');
  }

  // ---- a power cut
  adb('reboot'); await sleep(5000);
  adb('wait-for-device'); await until(() => sh('getprop sys.boot_completed') === '1', 240);
  forward();
  check('after a restart the box answers by itself', await until(async () => (await state()).status === 200, 90));
  check('its home screen is Kashi', await until(() => top().startsWith(PKG), 40), top());
  check('the keys work', await until(async () => (await state()).keys, 40));
  check('the VPN comes back by itself', await until(async () => (await state()).vpn.state === 'connected', 120), JSON.stringify((await state()).vpn));
  await sleep(1500); shot('after-restart');

  const crash = quiet(() => adb('logcat', '-b', 'crash', '-d')).split('\n').filter((l) => /AndroidRuntime|libc|DEBUG/.test(l)).join('\n');
  check('nothing of ours crashed', !crash.includes(PKG), crash);
})().catch((e) => { check('the run finished', false, e.stack); shot('stopped'); })
  .finally(() => { fs.writeFileSync(path.join(shots, `${sdk}-log.txt`), quiet(() => adb('logcat', '-d', '-t', '3000'))); console.log(failed ? `${failed} failed` : 'all passed'); process.exit(failed ? 1 : 0); });
