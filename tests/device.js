'use strict';
// The real app on a real Android (CI: an Android TV emulator), driven as a phone would:
//   node tests/device.js <apk> [folder for screenshots] [android/standin's APK] [1 or 2: one half alone]
// Both halves begin with a new box that is set up; CI gives each an emulator of its own, so that they run beside each other.
// adb must see exactly one device. The runner is 10.0.2.2 to an emulator: the VPN's far end (a small
// SOCKS server) and the relay of another city run here.
const { execFile, execFileSync } = require('child_process');
const fs = require('fs'), net = require('net'), path = require('path'), http = require('http'), os = require('os');
const { Worker } = require('worker_threads');
const { browser } = require('./chrome.js'), { qr } = require('./qr.js');
const [apk, shots = 'shots', standin, PART = ''] = process.argv.slice(2);
fs.mkdirSync(shots, { recursive: true });
const PKG = 'ir.kashi.tv', LIVE = 'ir.kashi.live', KEYS = `${PKG}/${PKG}.RemoteKeys`;
const BOX = 'http://127.0.0.1:18765';          // through adb
let LAN = 'http://127.0.0.1:18766';          // through the emulator's own network card, as a phone on the Wi-Fi comes
const RELAY = 8793, OPEN = 8794, RELAY_KEY = 'a-key-for-this-test';

const adb = (...a) => execFileSync('adb', a, { encoding: 'utf8', maxBuffer: 64e6, timeout: /^(install|reboot|wait)/.test(a[0]) ? 180000 : 40000, stdio: ['ignore', 'pipe', 'pipe'] });
const sh = (c) => adb('shell', c).trim();
/** Not waited for with everything stopped: the far end it speaks to is in this very process. */
const shLater = (c) => new Promise((r) => execFile('adb', ['shell', c], { timeout: 40000 }, (e, out) => r(String(out || ''))));
const quiet = (f) => { try { return f(); } catch (e) { return ''; } };
const pidOf = (p) => quiet(() => sh('pidof ' + p));
const note = (text) => { keep('      ' + text); return console.log(`${text}\n::notice title=Android ${sdk}::${text}`); };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const sdk = Number(sh('getprop ro.build.version.sdk')), NAME = PART ? `${sdk}-${PART}` : String(sdk);
let failed = 0, n = 0;
const began = Date.now(), results = [];
/** Written as it goes: a run that is stopped tells how far it came, and when. */
const keep = (line) => { results.push(`${line}   [${Math.round((Date.now() - began) / 1000)} s]`); fs.writeFileSync(path.join(shots, `${NAME}-result.txt`), results.join('\n') + '\n'); };
const check = (what, ok, more = '') => { keep(`${ok ? 'pass' : 'FAIL'}  ${what}${ok ? '' : '  ' + more}`); console.log(`${ok ? 'pass' : 'FAIL'}  ${what}${ok ? '' : '  ' + String(more).slice(0, 600)}`); if (!ok) { failed++; console.log(`::error title=Android ${sdk}::${what} ${String(more).slice(0, 600).replace(/\n/g, ' ')}`); } return ok; };
const shot = (name) => quiet(() => fs.writeFileSync(path.join(shots, `${NAME}-${String(++n).padStart(2, '0')}-${name}.png`), execFileSync('adb', ['exec-out', 'screencap', '-p'], { maxBuffer: 64e6 })));
/** The same by the clock: [until] looks so and so often, which takes long where each look does. */
async function within(f, seconds) { const end = Date.now() + seconds * 1000; for (;;) { try { const v = await f(); if (v) return v; } catch (e) { } if (Date.now() > end) return null; await sleep(500); } }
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
  let nodes = [];
  // the reader comes back with nothing now and then, mostly on Android 9; there is no such screen
  for (let i = 0; i < 4 && !nodes.length; i++) {
    if (i) await sleep(700);
    const x = quiet(() => adb('exec-out', 'uiautomator dump /dev/tty'));
    nodes = [...x.matchAll(/<node ([^>]*)>/g)].map((m) => Object.fromEntries([...m[1].matchAll(/([\w-]+)="([^"]*)"/g)].map((a) => [a[1], a[2]])));
  }
  if (had) await keyService(true);
  return { nodes, text: nodes.map((d) => d.text || d['content-desc']).filter(Boolean).join(' | ') };
}
/** One thing on the screen. The reader may come back with nothing: then it looks again. */
const seek = (is) => until(async () => (await screen()).nodes.find(is), 25);
const top = () => (sh('dumpsys activity activities').match(/(?:topResumedActivity|mResumedActivity|ResumedActivity)[=:].*? ([\w.]+\/[\w.$]+)/) || [])[1] || '';
const latin = (s) => s.replace(/[۰-۹]/g, (d) => d.charCodeAt(0) & 15);
async function tap(re) {
  // Android puts marks that nobody sees around a Persian name in its own questions
  const node = await until(async () => (await screen()).nodes.find((d) => re.test(d.text.replace(/[\u200e\u200f\u202a-\u202e\u2066-\u2069]/g, ''))), 25);
  if (!node) return false;
  press(node); return true;
}
function press(node) { const [x1, y1, x2, y2] = node.bounds.match(/\d+/g).map(Number); sh(`input tap ${(x1 + x2) >> 1} ${(y1 + y2) >> 1}`); }
/** Until Kashi's ADB line is there: says OK to each question for it. Kashi waits 8 seconds for one, so it is found and touched by one look. */
async function allowLine(seconds) {
  const had = (await state()).keys; if (had) await keyService(false);
  const there = await within(async () => {
    if ((await state()).realKeys) return true;
    const { nodes } = await screen(), ok = nodes.some((d) => /USB debugging/i.test(d.text)) && nodes.find((d) => /^(OK|ALLOW)$/i.test(d.text)); if (ok) press(ok);
  }, seconds);
  if (had) await keyService(true); return there;
}
const keyService = async (on) => {
  sh('settings put secure enabled_accessibility_services ' + (on ? KEYS : 'null')); if (on) sh('settings put secure accessibility_enabled 1');
  return until(async () => (await state()).keys === on, 15);
};
/** Where the focus is, by the app's own list of its views: reading the screen would push the key service aside. */
function focused(pkg) {
  // only what is in front is asked: "top" asks the apps behind it too, and one that Android 14 has frozen answers nothing for five seconds
  const front = quiet(top); if (!front.startsWith(pkg)) return null;
  const own = quiet(() => sh(`dumpsys activity '${front}'`)).split(/^\s*ACTIVITY /m).find((x) => x.startsWith(pkg)) || '';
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
const forward = () => { adb('forward', 'tcp:18765', 'tcp:8765'); quiet(() => adb('emu', 'redir', 'add', 'tcp:18766:8765')); quiet(() => adb('emu', 'redir', 'add', 'udp:18767:8766')); };

/** A film site on this machine: a film, a page with a link to it, and one that comes slowly until [site.fast]. */
const FILM = fs.readFileSync(path.join(__dirname, 'film.mkv')), FOUR = fs.readFileSync(path.join(__dirname, 'live.ts')), BIG = Buffer.alloc(24 << 20), SITE = 8795, site = { fast: false, asked: [], mute: false, gone: false, half: false, open: new Set() }, HALF = 200000;
const ARCHIVE = { name: 'آرشیو آزمایش', items: [
  { id: 'rain', title: 'فیلم بارانی', year: 2001, group: 'فیلم', about: 'یک فیلم کوتاه.', poster: 'photo.jpg', url: 'rain.mkv' },
  { id: 'house', title: 'سریال خانه', group: 'سریال', poster: 'photo.jpg', seasons: [{ episodes: [{ url: 'h1.mkv' }, { url: 'h2.mkv' }] }, { episodes: [{ url: 'h3.mkv' }] }] },
  { title: 'بی نشانی' }, ...Array.from({ length: 70 }, (_, i) => ({ title: `فیلم شماره ${i + 1}`, group: 'فیلم', url: `n${i + 1}.mkv` }))] };
// nc closes its own half as soon as it has asked, and then Node hangs up behind the last byte, whatever the answer means to do: not here
Object.assign(http.createServer((q, res) => {
  site.asked.push(`${q.url} ${q.headers.range || ''}`);
  if (q.url === '/page.html') { res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' }); return res.end('<a href="/The.Link.2021.1080p.mkv">1080p</a> <a href="/about">x</a>'); }
  if (q.url.startsWith('/sub?')) { res.writeHead(200, { 'Subscription-Userinfo': 'upload=1; download=2; total=1000; expire=1900000000' }); return res.end('socks://10.0.2.2:11081#از اشتراک\nsocks://10.0.2.2:11083'); }
  if (q.url === '/my/archive.json?key=hidden-one') { res.writeHead(200, { 'Content-Type': 'application/json' }); return res.end(JSON.stringify(ARCHIVE)); }
  if (q.url === '/my/photo.jpg') { res.writeHead(200, { 'Content-Type': 'image/jpeg' }); return res.end(fs.readFileSync(path.join(__dirname, 'photo.jpg'))); }
  // to be counted. This end does not hang up on nc: see bigBy
  if (q.url.startsWith('/big')) { res.writeHead(200, { 'Content-Type': 'application/octet-stream', 'Content-Length': BIG.length, Connection: 'close' }); return q.url === '/big' ? res.write(BIG, () => setTimeout(() => res.end(), 60000).unref()) : res.end(BIG); }
  if (site.gone) return q.socket.destroy();                    // the internet is away
  // a channel that is live: the same four seconds over and over, each in its turn by the clock
  if (q.url === '/own1.m3u8') {
    const n = Math.floor(Date.now() / 4000) - 6; res.writeHead(200, { 'Content-Type': 'application/vnd.apple.mpegurl', Connection: 'close' });
    return res.end(`#EXTM3U\n#EXT-X-VERSION:3\n#EXT-X-TARGETDURATION:4\n#EXT-X-MEDIA-SEQUENCE:${n}\n#EXT-X-DISCONTINUITY-SEQUENCE:${n}\n` + [0, 1, 2, 3, 4, 5].map((i) => `#EXT-X-DISCONTINUITY\n#EXTINF:4.0,\n/own-${n + i}.ts\n`).join(''));
  }
  if (/^\/own-\d+\.ts$/.test(q.url)) { res.writeHead(200, { 'Content-Type': 'video/mp2t', 'Content-Length': FOUR.length, Connection: 'close' }); return res.end(FOUR); }
  if (!q.url.endsWith('.mkv')) { res.writeHead(404); return res.end(); }
  if (site.mute) { site.mute = false; return; }                // a line that carries nothing, and does not say so
  const from = Number((q.headers.range || '').match(/bytes=(\d+)-/)?.[1] || 0), body = FILM.subarray(from);
  res.writeHead(206, { 'Content-Type': 'application/octet-stream', 'Content-Length': body.length, 'Content-Range': `bytes ${from}-${FILM.length - 1}/${FILM.length}`, ETag: '"film"' });
  // the film is so small that a player has all of it at once: here the rest is a while in coming, and the line goes before it came
  if (site.half && from < HALF) { res.write(FILM.subarray(from, HALF)); site.open.add(res); return res.on('close', () => site.open.delete(res)); }
  if (!q.url.startsWith('/slow') || site.fast) return res.end(body);
  let at = 0; const t = setInterval(() => { res.write(body.subarray(at, at += 3000)); if (at >= body.length) { clearInterval(t); res.end(); } }, 100); res.on('close', () => clearInterval(t));
}), { httpAllowHalfOpen: true }).listen(SITE);
const films = async () => (await ask('films')).films || [], film = async (id) => (await films()).find((f) => f.id === id) || {};
const playing = async () => (await state()).films.playing;
/** Sent as a phone sends it. */
async function send(name, body, more, piece = 200000) {
  const f = await ask('films/new', { name, size: body.length, ...more });
  let at = f.got; while (f.id && at < body.length) { const r = await ask(`films/piece?id=${f.id}&at=${at}`, body.subarray(at, at + piece)); if (r.status !== 200 || !(r.got > at)) return { ...f, ...r }; at = r.got; }
  return f;
}

/**
 * A thread of its own for what the phones' lines go through: adb is waited for with this one stopped, for ten seconds
 * and more while the TV's picture moves, and Chrome gives a line up after five that nothing came on.
 */
const aside = (code, data) => new Promise((ok, no) => { const w = new Worker(`const { parentPort, workerData } = require('worker_threads'); ${code}`, { eval: true, workerData: data }); w.once('message', () => { w.unref(); ok(); }); w.once('error', no); });

/** The phones' app in a real Chrome, with nothing but its line: the emulator lends its port to this machine alone, so it is passed on. */
const LINE = 18768, PAGE = 18769, home = Object.values(os.networkInterfaces()).flat().find((a) => a.family === 'IPv4' && !a.internal)?.address;
let chrome = null, phone = null;
async function openPhone() {
  await aside(`const dgram = require('dgram'), ways = new Map(), here = dgram.createSocket('udp4');
    here.on('message', (m, from) => {
      const k = from.address + ' ' + from.port;
      if (!ways.has(k)) { const w = dgram.createSocket('udp4'); w.on('error', () => {}); w.on('message', (a) => here.send(a, from.port, from.address)); ways.set(k, w); }
      ways.get(k).send(m, 18767, '127.0.0.1');
    });
    here.bind(workerData, () => parentPort.postMessage('up'));`, LINE);
  http.createServer((q, res) => { res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' }); res.end(`<!DOCTYPE html><script>${fs.readFileSync(path.join(__dirname, '../web/app/line.js'), 'utf8')}</script>`); }).listen(PAGE);
  chrome = await browser(9401, shots); phone = await chrome.page(390, 844, 1, true, `http://localhost:${PAGE}/`);
}
/** Runs in that page; [line] there stays open between two of these. */
const onPhone = (code) => phone.js(`(async () => { const ask = async (p) => { const r = await line.call('api/' + p, { headers: { Authorization: 'Bearer ${token}' }, signal: AbortSignal.timeout(20000) }); return r.json(); }; ${code} })().catch((e) => 'no: ' + e.message)`);
const openLine = (print) => onPhone(`window.line?.close(); const t = performance.now(); window.line = await Line.open({ hosts: ['${home}'], port: ${LINE}, print: '${print}' }, 12); const s = await ask('state'); return s.tiles ? Math.round(performance.now() - t) : JSON.stringify(s);`);

/**
 * The same from another country: the relay on this machine introduces the two, and the line stays open as [distant].
 * The box knows this machine as 10.0.2.2 only. By any other address the emulator's network card would take what comes
 * from the phones at home for that one's: it remembers a single far end for each port of the box.
 */
const fromAfar = (relay, print) => onPhone(`if (!window.ownPeers) { const own = window.ownPeers = RTCPeerConnection.prototype.setRemoteDescription; RTCPeerConnection.prototype.setRemoteDescription = function (d) { return own.call(this, { ...d, sdp: d.sdp.replaceAll(' 10.0.2.2 ', ' ${home} ') }); }; }
  window.distant?.close(); const t = performance.now(); window.distant = await Line.open({ relay: '${relay}/', print: '${print}' }, 15);
  const to = async (p, o) => { const r = await distant.call('api/' + p, { method: o ? 'POST' : 'GET', headers: { Authorization: 'Bearer ${token}' }, body: o && JSON.stringify(o) }); return r.status; };
  const s = await to('state'), ms = Math.round(performance.now() - t); return [s, await to('pair', { code: '123456', name: 'x' }), await distant.how(), ms + ' ms'].join(' ');`);

/** How much internet it says it has used these days: {what: [past the VPN, by it]}, in MB. */
const spent = async () => Object.fromEntries(((await ask('usage')).sums?.['7'] || []).map((x) => [x.id, [x.direct / 1048576, x.vpn / 1048576]]));
/** How much more it is after [bring], once it has counted: every ten seconds. [again]: and has looked once more, which is when it knows what the VPN had been holding. */
async function costs(bring, again) {
  await sleep(11000); const before = await spent(); await bring(); let now = {}; const sum = (o) => Object.values(o).reduce((a, [d, v]) => a + d + v, 0);
  await until(async () => { now = await spent(); return sum(now) - sum(before) > BIG.length / 1048576 * .97; }, 24); if (again) { await sleep(11000); now = await spent(); }
  return Object.fromEntries(Object.entries(now).map(([k, v]) => [k, v.map((n, i) => Math.round((n - (before[k]?.[i] || 0)) * 10) / 10)]).filter(([, v]) => v[0] || v[1]));
}
/** The 24 MB, and how many bytes came. nc of Android 9 reads once more when the other end hangs up, and drops the rest that has come (pollinate() of toybox, mended later): it is nc that leaves, when nothing came for four seconds (-q). */
const bigBy = (host, port) => shLater(`printf 'GET /big HTTP/1.0\\r\\n\\r\\n' | toybox nc -w 8 -q 4 ${host} ${port} | wc -c`), about24 = (n) => n > 23.5 && n < 28.5;

/** The width and height a JPEG says it has; null: it is none. */
function jpegSize(b) {
  if (b.readUInt16BE(0) !== 0xffd8) return null;
  for (let i = 2; i < b.length - 9; i += 2 + b.readUInt16BE(i + 2)) if (b[i] === 0xff && b[i + 1] >= 0xc0 && b[i + 1] <= 0xc2) return [b.readUInt16BE(i + 7), b.readUInt16BE(i + 5)];
  return null;
}
const look = (after = 0, field = 0) => ask(`screen?after=${after}&field=${field}`, null, BOX, token, 40);
/** As the phones ask for it: one line about the picture, and the picture. A box from before 0.3 has both in JSON. */
async function lookRaw(after = 0, field = 0, base = BOX) {
  const r = await fetch(`${base}/api/screen?after=${after}&field=${field}&raw=1`, { headers: { Authorization: 'Bearer ' + token }, signal: AbortSignal.timeout(40000) });
  if ((r.headers.get('content-type') || '').includes('json')) { const o = await r.json(); return { ...o, jpeg: Buffer.from(o.jpeg, 'base64') }; }
  const b = Buffer.from(await r.arrayBuffer()), end = b.indexOf(10);
  return { ...JSON.parse(b.subarray(0, end)), raw: true, jpeg: b.subarray(end + 1) };
}
/** How often a new picture comes while something on the TV keeps moving, as in a film: per second, from the fourth second on. */
async function whileMoving() {
  let on = true, sent = 0; const seen = [];
  const moves = (async () => { while (on) { await ask('key', { key: sent++ % 2 ? 'right' : 'left' }); await sleep(60); } })();
  const began = Date.now(); let n = 0, field = 0;
  while (Date.now() - began < 9000) { const r = await lookRaw(n, field); if (r.jpeg.length && r.n !== n) seen.push([Date.now() - began, r.jpeg.length]); n = r.n; field = r.fieldId; }
  on = false; await moves;
  const late = seen.filter(([t]) => t > 4000), gaps = late.slice(1).map(([t], i) => t - late[i][0]).sort((a, b) => a - b);
  return { rate: late.length / 5, gap: gaps[gaps.length >> 1], longest: gaps.at(-1), kb: Math.round(late.reduce((a, [, k]) => a + k, 0) / late.length / 1024), keys: sent };
}
/** The picture after the last one that moved by itself. */
async function still(how = look) {
  let r = await how();
  for (let i = 0; i < 12; i++) { const next = how(r.n, r.fieldId), got = await Promise.race([next, sleep(1500)]); if (!got) return { r, next }; r = got; }
  return { r, next: how(r.n, r.fieldId) };
}
const kashi = async () => { sh(`am start -n ${PKG}/.HomeActivity`); return until(() => top().startsWith(PKG), 10); };
/** The app, opened over Kashi: from there Android lets it be opened whatever Kashi may do else. */
const cover = async (pkg) => { await kashi(); await ask('open', { pkg }); return until(() => top().startsWith(pkg), 10); };
/** Whether this sentence is over the whole TV within these seconds. */
const says = async (text, seconds) => { let read = ''; const there = await until(async () => top().startsWith(PKG) && (read = (await screen()).text).includes(text), seconds); if (!there) note(`not on the TV: ${text}; ${top()} read: ${read}`); return !!there; };
/** The box's own hour, [m] minutes from now; and how the last turn of the programme of this name ended. */
const hour = async (m = 0) => { const { clock } = await state(), t = Math.floor(clock.now / 60000 + clock.offset) + m; return [Math.floor(t / 60) % 24, t % 60].map((x) => String(x).padStart(2, '0')).join(':'); };
const went = async (label) => ((await ask('daily')).programs || []).find((p) => p.label === label)?.went || {};
/** A finger on the phone's picture, at the middle of what the TV has there. */
async function touch(node) {
  const [w, h] = sh('wm size').match(/(\d+)x(\d+)/).slice(1).map(Number), [x1, y1, x2, y2] = node.bounds.match(/\d+/g).map(Number);
  return ask('tap', { x: (x1 + x2) / 2 / w, y: (y1 + y2) / 2 / h });
}

/**
 * The VPN's far end: SOCKS5 without a password; every address answers "hello from <host>". Only what the VPN asks to see
 * whether anything goes through ([REAL]) is carried on to where it really is, and a subscription to this machine's own site.
 */
const reached = [], REAL = 'cp.cloudflare.com';
/** The ports of those that work no more. */
const broken = new Set();
const socks = (port) => net.createServer((c) => {
  c.on('error', () => {}); if (broken.has(port)) return c.destroy();
  c.once('data', () => {
    c.write(Buffer.from([5, 0]));
    c.once('data', (d) => {
      const host = d[3] === 1 ? [...d.subarray(4, 8)].join('.') : d[3] === 3 ? d.subarray(5, 5 + d[4]).toString() : 'v6';
      c.write(Buffer.from([5, d[1] === 1 ? 0 : 7, 0, 1, 0, 0, 0, 0, 0, 0]));
      reached.push(host);
      c.once('data', (first) => {
        const to = host === REAL || first.includes(REAL) ? [443, REAL] : /GET \/(sub\?|big)/.test(first) ? [SITE, '127.0.0.1'] : null, b = 'hello from ' + host;
        if (!to) return c.end(`HTTP/1.1 200 OK\r\nContent-Length: ${b.length}\r\nConnection: close\r\n\r\n${b}`);
        const on = net.connect(...to); on.on('error', () => c.destroy()); c.on('close', () => on.destroy()); on.write(first); on.pipe(c); c.pipe(on);
      });
    });
  });
});

const light = require('./light.js').light({ sh, quiet, ask, until, sleep, note, top, apk, BOX, PKG });

(async () => {
  console.log(`Android ${sh('getprop ro.build.version.release')} (${sdk}), ${sh('getprop ro.product.cpu.abi')}`);
  for (const port of [11080, 11081]) socks(port).listen(port, '0.0.0.0');
  net.createServer((c) => c.on('error', () => {})).listen(11082, '0.0.0.0');        // a server that is there and carries nothing
  adb('logcat', '-b', 'all', '-c');
  adb('install', '-r', '-g', apk);
  quiet(() => sh(`pm revoke ${PKG} android.permission.WRITE_SECURE_SETTINGS`));      // -g gives this one, too, and no box does
  forward();
  if (sdk >= 29) sh(`appops set ${PKG} SYSTEM_ALERT_WINDOW deny`);

  // what the last release brings, as a release says it (whatsnew.json). It is put there by root, before the start, which not every emulator lends: the last one may be from before it was said
  let brings = false;
  try {
    const last = (await fetch('https://github.com/sadrazkh/kashi-tv/releases/latest', { redirect: 'manual' })).headers.get('location').split('/tag/v')[1], own = `/data/data/${PKG}`, there = '/data/local/tmp/whatsnew.json', file = path.join(shots, 'whatsnew.json');
    fs.writeFileSync(file, JSON.stringify({ [last]: { fa: ['خط تازه‌ی یک', 'خط تازه‌ی دو'], en: ['new line one', 'new line two'] } })); adb('push', file, there); fs.rmSync(file);
    const whose = sh(`su 0 stat -c %u:%g ${own}`), label = /\S*:object_r:\S+/.exec(sh(`su 0 ls -Zd ${own}`))[0];
    sh(`su 0 mkdir -p ${own}/files && su 0 cp ${there} ${own}/files/whatsnew.json && su 0 chown -R ${whose} ${own}/files && su 0 chmod 700 ${own}/files && su 0 chcon -R ${label} ${own}/files && su 0 rm -f ${there}`); brings = true;
  } catch (e) { note('what a version brings is not put there: ' + String(e.stderr || e.message).slice(0, 200)); }

  // ---- opens, and a phone pairs
  if (PART !== '1') { light.size(); await light.start('as it was put on'); }
  sh(`am start -W -n ${PKG}/.HomeActivity`);
  check('the web server answers', await until(async () => (await fetch(BOX + '/')).ok, 40), quiet(() => adb('logcat', '-d', '-t', '80', '*:E')));
  check('the page has its font and script', (await Promise.all(['app.js', 'style.css', 'vazirmatn_500.ttf'].map((f) => fetch(`${BOX}/${f}`)))).every((r) => r.ok));
  const lan = await until(async () => (await fetch(LAN + '/')).ok, 10);
  // Android 9's emulator keeps its Wi-Fi in a network of its own, out of this runner's reach
  if (lan || sdk > 28) check('a phone on the network reaches it', lan); else { LAN = BOX; note('its network card cannot be reached from here'); }
  check('a stranger is refused', (await ask('state')).status === 401);
  sh('input keyevent WAKEUP');
  // ---- the launcher of these emulators is ranked above any app, so Kashi cannot be the home screen: from Android 10 on it asks for what else lets it come after a start
  if (sdk >= 29) {
    const asksOver = async () => (await screen()).text.includes('کاشی بعد از روشن شدن خودش بیاید؟');
    check('the TV asks for what brings Kashi after a start', await within(asksOver, 40), (await screen()).text); await sleep(1200); shot('ask-over');
    sh('input keyevent DPAD_CENTER'); check('its «بله» opens the page for that', await until(() => /settings/i.test(top()), 10), top()); await sleep(1500); shot('over-page'); note(`the page for it: ${top()} ${(await screen()).text.slice(0, 200)}`);
    sh('input keyevent BACK'); check('back from there it still asks', await within(asksOver, 20), top()); await tap(/^بعداً$/);
    check('and «بعداً» ends that', await within(async () => !(await asksOver()), 15), (await screen()).text);
  }
  // ---- a newer Kashi: this one calls itself 0.1.0, and GitHub has a later one. It is asked about at once, and answered with the TV's own keys
  const asks = async () => { const t = (await screen()).text; return t.includes('نصب کن') && t.replace(/[\u2066-\u2069]/g, ''); };
  // GitHub now and then has no answer: then Kashi asks again after two minutes, and that has to be seen as well
  const deaf = () => sh('logcat -d -s Installer').includes('no word from GitHub');
  let asked1 = await within(asks, 120); if (!asked1 && deaf()) { note('GitHub had no answer; Kashi has to ask again by itself'); asked1 = await within(asks, 260); } await sleep(1200); shot('newer');
  check('soon after the start the TV asks about the newer version', /نسخه‌ی \d+\.\d+\.\d+ کاشی آمده/.test(asked1) && asked1.includes('بعداً'), `${asked1 || (await screen()).text} ${quiet(() => sh('logcat -d -s Installer').slice(-300))}`);
  if (asked1) check('and says which one is here now', asked1.includes('الان 0.1.0 را داری'), asked1);
  if (asked1 && brings) {
    check('what it brings waits behind a button', asked1.includes('چی تازه شده؟') && !asked1.includes('خط تازه'), asked1);
    for (const k of ['DPAD_LEFT', 'DPAD_LEFT', 'DPAD_CENTER']) { sh('input keyevent ' + k); await sleep(500); }
    const told = await within(async () => { const t = (await screen()).text; return t.includes('خط تازه‌ی یک') && t; }, 15); await sleep(800); shot('newer-brings'); check('which shows it in a few lines', told && told.includes('خط تازه‌ی دو') && told.includes('نصب کن'), told || (await screen()).text);
    sh('input keyevent BACK'); check('and one is back at the question', await within(async () => { const t = await asks(); return t && t.includes('بعداً') && !t.includes('خط تازه'); }, 15), (await screen()).text); await sleep(800);
  }
  if (asked1) { sh('input keyevent DPAD_LEFT'); await sleep(500); sh('input keyevent DPAD_CENTER'); check('«بعداً» brings the tiles', await until(async () => !(await asks()) && (await screen()).text.includes('کنترل با گوشی'), 10)); }
  await sleep(2000); shot('home');
  const first = await screen();
  check('the version stands on the home screen', first.text.replace(/[\u2066-\u2069]/g, '').includes('کاشی 0.1.0'), first.text);
  check('the TV shows the home screen', first.text.includes('کنترل با گوشی'), first.text);
  await tap(/کنترل با گوشی/); await until(async () => (await screen()).text.includes('اسکن کن')); shot('pair');
  const pairing = await screen();
  const code = (latin(pairing.text).match(/(\d{3}) (\d{3})(?!\d)/) || []).slice(1).join('');
  if (!check('the TV shows a code', code.length === 6, pairing.text)) throw new Error('no code');
  token = (await ask('pair', { code, name: 'صدرا' })).token;
  const s = await state();
  check('the TV\'s Wi-Fi can be set from there too', pairing.text.includes('تنظیم وای‌فای'), pairing.text);
  check('the phone is let in, to everything', s.owner === true && s.clock?.now > 0 && typeof s.wifi?.wired === 'boolean' && Array.isArray(s.app?.all), JSON.stringify(s));
  check('the newer version is known, and not asked about any more', /^\d+\.\d+\.\d+$/.test(s.update?.latest) && s.update.ask === false && s.update.own === 'no', JSON.stringify(s.update));
  check('the parts have their versions', /^\d+\.\d+\.\d+/.test(s.parts?.vpn) && /^\d+\.\d+\.\d+/.test(s.parts?.live) && s.version === '0.1.0', JSON.stringify([s.version, s.parts]));
  check('the phone is told what is missing for the next start', s.start === (sdk >= 29 ? 'over' : 'nothing'), JSON.stringify([s.start, s.home]));
  check('the initial theme is night gathering', s.theme === 9);
  check('the themed page has its assets', (await Promise.all(['themes.css', 'header-9.webp', 'previews.webp', 'theme-9.webp'].map((f) => fetch(BOX + '/' + f)))).every((r) => r.ok));
  check('the TV went back to its home screen', await until(async () => (await screen()).text.includes('کنترل با گوشی')));

  // ---- the home screen and its keys
  const apps = (await ask('apps')).apps;
  const settings = apps.find((a) => /settings/i.test(a.pkg));
  check('apps are listed', apps.length > 0, JSON.stringify(apps));
  // one with a plain list to walk through: the first of all may be Live TV, whose welcome page has a single thing to press
  const app = settings || apps.find((a) => a.pkg === 'com.android.traceur') || apps[0]; note('the app it opens: ' + app.pkg);
  check('an app has an icon', (await ask('icon?pkg=' + app.pkg)).bytes > 100);
  await ask('tiles', { tiles: [{ kind: 'app', label: 'تنظیمات تلویزیون', target: app.pkg, color: 0 }, { kind: 'link', label: 'اخبار', target: 'https://example.com', color: 2 }] });
  await sleep(1500); shot('tiles');

  // ---- every app, on the TV as on the phones
  const labels = apps.map((a) => a.label), listed = async () => (await screen()).nodes.map((d) => d.text).filter((t) => labels.includes(t));
  await tap(/^همه‌ی برنامه‌ها$/); const onTv = await until(async () => { const l = await listed(); return l.length >= Math.min(2, labels.length) && l; }) || []; shot('apps');
  check('the TV lists the phones\' apps, in their order', onTv.length && onTv.join() === labels.slice(0, onTv.length).join(), `${onTv} / ${labels}`);
  sh('input keyevent BACK'); check('and Back leads home', await until(async () => (await screen()).text.includes('کنترل با گوشی')));
  const gone = apps.findLast((a) => a.pkg !== app.pkg && a.pkg !== LIVE && !/youtube|gms|vending/.test(a.pkg)), had = (await state()).apps, there = async () => (await ask('apps')).apps.some((a) => a.pkg === gone.pkg);
  if (gone) {
    note(`taking ${gone.pkg} off: ` + quiet(() => sh(`pm uninstall -k --user 0 ${gone.pkg}`)).trim());
    check('an app taken off is off the list', await until(async () => (await state()).apps !== had && !await there(), 10), JSON.stringify(gone));
    quiet(() => sh(`cmd package install-existing ${gone.pkg}`));
    check('and on it again with the app', await until(async () => (await state()).apps === had && await there(), 10), quiet(() => sh(`pm path ${gone.pkg}`)));
  }
  await ask('key', { key: 'left' }); await ask('key', { key: 'right' }); await ask('key', { key: 'ok' });
  check('OK on a tile opens its app', await until(() => top().startsWith(app.pkg)), top());

  // ---- before any permission is given
  if (sdk >= 29) {
    sh(`appops set ${PKG} SYSTEM_ALERT_WINDOW deny`);
    const no = await ask('message', { text: 'این نباید بیاید' });
    check('a message with no way onto the TV is said to have none', no.status === 409 && no.error && top().startsWith(app.pkg), JSON.stringify(no) + top());
    await kashi(); const later = (await screen()).text;
    check('and does not come later, unasked', later.includes('کنترل با گوشی') && !later.includes('نباید'), later);
    await cover(app.pkg);
  }

  // ---- what it may do here, and what another app plays: first with nothing of it given
  const SELF = 'ir.kashi.standin', access = () => ask('access'), may = async (id) => (await access()).list?.find((a) => a.id === id)?.ok, nowOn = async () => (await state()).now;
  const hears = !(sdk <= 29 && quiet(() => sh('getprop ro.config.low_ram')) === 'true'); if (!hears) note('low on memory: this Android lets no app know what others play');
  {
    const a = await access(), lacks = (a.list || []).filter((x) => !x.ok).map((x) => x.id); note('may not yet: ' + lacks.join());
    check('what it may do here is told, one by one', a.list?.map((x) => x.id).join() === ['keys', sdk < 33 && 'arrows', 'home', 'over', hears && 'now', 'files', 'install', 'vpn', 'wifi', 'stay'].filter(Boolean).join() && a.usb === true && typeof a.dev === 'boolean' && a.adb === 'none', JSON.stringify(a));
    check('and how much is missing', (await state()).access === lacks.length && ['keys', hears && 'now', 'stay'].every((x) => !x || lacks.includes(x)) && (await ask('about', null, BOX, token, 40)).heals === false, `${(await state()).access} ${lacks}`);
  }
  if (standin) {
    adb('install', '-r', standin); sh(`am start -n ${SELF}/.Plays`); await until(() => top().startsWith(SELF), 10); await sleep(1000);
    const no = await ask('now', { do: 'toggle', pkg: SELF });
    check('without the permission nothing is told of what another app plays', await nowOn() === null && no.status === 409 && no.error, JSON.stringify([await nowOn(), no])); await cover(app.pkg);
  }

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
  let asked = false;
  const setUpAll = async (from) => {
    const setUp = ask('setup', { what: 'auto' }, from, token, 70).catch((e) => ({ status: 0, error: String(e.cause || e) })); asked = false;
    // as long as it waits: a question of an earlier try may still be there, and the next one comes after it
    for (let i = 0; i < 12 && (await Promise.race([setUp, sleep(asked ? 1500 : 4000)])) === undefined; i++) {
      const s = await screen(); if (!/USB debugging/i.test(s.text)) continue;
      if (!asked) shot('allow'); await tap(/^Always allow/i); asked = await tap(/^(OK|ALLOW)$/i) || asked;
    }
    return setUp;
  };
  const quick = await setUpAll(LAN);
  fs.writeFileSync(path.join(shots, `${NAME}-log-0.txt`), quiet(() => adb('logcat', '-d', '-t', '4000', '*:I')));
  note(`the quick way: ${quick.status === 200 ? 'worked' : quick.error}, ${asked ? 'asked on the TV' : 'no question on the TV'}`);
  check('one "Allow" gives every permission', quick.status === 200, JSON.stringify(quick) + ' ' + quiet(() => sh('getprop service.adb.tcp.port; getprop ro.adb.secure; logcat -d -s ShellKeys').replace(/\n/g, ' ')));
  // the last permission comes ten seconds later, and Android 11 restarts the app for it
  await sleep(12000); check('apps may be installed after it', /allow/.test(await until(() => sh(`appops get ${PKG} REQUEST_INSTALL_PACKAGES`), 5)), quiet(() => sh(`appops get ${PKG}`)));
  // the Android 11 emulator cannot write down the key that "Always" gave it (its log says so): there the app's next line asks again
  const forgets = sdk < 33 && /Error writing key/.test(quiet(() => sh('logcat -d -s AdbDebuggingManager')));
  if (forgets) {
    note('this emulator cannot keep the ADB key: ' + quiet(() => sh('ls -lZ /data/misc/adb 2>&1')).replace(/\n/g, ' '));
    await allowLine(60);
  }
  check('the keys work after it', await until(async () => { const s = await state(); return s.keys && s.realKeys; }, 40), JSON.stringify(await state()));
  check('and nothing is missing any more', await within(async () => (await state()).access === 0, 20), JSON.stringify(await access()));
  // Android keeps a changed setting in memory for up to two seconds, and this restart is as sudden as a power cut
  // [byPhone] asks the box for it instead, which has it done two seconds after its answer: until then the old start is still there
  const restart = async (byPhone) => {
    const start = () => quiet(() => sh('cat /proc/sys/kernel/random/boot_id')), was = start(); quiet(() => sh('appops write-settings')); await sleep(2500);
    const said = byPhone && await byPhone(); if (said?.status !== 200) adb('reboot');
    await sleep(5000); adb('wait-for-device'); await until(() => (!was || start() !== was) && sh('getprop sys.boot_completed') === '1', 240); forward(); return said;
  };
  /** What happened to the box, by its own word: one such news once it is there. */
  const care = () => ask('care'), happened = (what) => within(async () => (await care()).news.find((x) => x.what === what), 60), ENDED = /^(dark|off|restart)$/;
  /** How the last start went, told once Kashi was there and Android had said its own word. */
  const started = () => within(async () => { const a = (await ask('about', null, BOX, token, 40)).start; return a.told && a.came && a.booted && a; }, 60).then((a) => { note('that start: ' + JSON.stringify(a)); return a || {}; });
  const inTime = (a) => check('Kashi is there soon after it was told', a.began <= a.told && a.came - a.told < 30000 && Object.values(a.waited || {}).every((ms) => ms >= 0) && a.front, JSON.stringify(a));
  // its services and Android's own word come within a few ms of each other, and either may be the first
  const atOnce = (a) => check('and that was with the first sign there is', (a.by === 'BOOT_COMPLETED' ? a.told === a.booted : /^(RemoteKeys|NowListener)$/.test(a.by) && a.told <= a.booted) && a.told - a.began < 5000, JSON.stringify(a));
  const launcher = (await ask('about', null, BOX, token, 40)).homes.find((h) => h.above).pkg;
  /** Android 14 gives the home to another app by itself when a launcher goes, and says nothing to a command that comes meanwhile: it is asked again until it is so. */
  const homeIs = async (which) => {
    let said = ''; const is = () => sdk < 29 || quiet(() => sh('cmd package resolve-activity --brief -a android.intent.action.MAIN -c android.intent.category.HOME')).includes(which.split('/')[0]);
    for (let i = 0; i < 6; i++) { said = quiet(() => sh('cmd package set-home-activity ' + which)); if (/Success/.test(said) && is()) break; await sleep(1500); }
    return said || 'no answer';
  };
  const itsOwnHome = async () => { const home = sh('cmd package query-activities --brief -a android.intent.action.MAIN -c android.intent.category.HOME').match(new RegExp(launcher.replace(/\./g, '\\.') + '/[\\w.$]+'))?.[0]; note(`the box's own: ${home} ${await homeIs(home)}`); };

  if (PART !== '2') {
  if (standin) {
    const other = () => sh(`dumpsys activity services ${SELF}`).includes('.Tunnel');
    sh(`appops set ${SELF} ACTIVATE_VPN allow`); sh(`am start -n '${SELF}/.Tunnel$On'`); const came = await until(other, 10); await cover(app.pkg);
    for (let i = 0; i < 6; i++) { await sleep(1500); await ask('access'); } check('the VPN of another app is left alone while Kashi\'s is not wanted', came && other(), `${came} ${sh('dumpsys activity services ' + SELF).slice(0, 300)}`);
    sh(`am force-stop ${SELF}`);
  }
  if (standin && hears) {
    sh(`am force-stop ${SELF}`); await ask('open', { pkg: SELF });
    const told = (is, seconds = 6) => until(async () => { const w = await nowOn(); return w && is(w) && w; }, seconds), hit = async (what, more) => (await ask('now', { do: what, pkg: SELF, ...more })).status, more = async () => JSON.stringify(await nowOn()) + top();
    // Android 9 may begin an app anew within its first seconds: the film is measured once it plays, and again if it began meanwhile
    let n1, n2; for (let i = 0; i < 3 && !(n2?.at > n1?.at); i++) { const first = await told((w) => w.pkg === SELF, 15); n1 = await told((w) => w.pkg === SELF && w.state === 'playing', 15) || first; if (i || first?.state !== 'playing') note(`the film began anew: ${JSON.stringify(first)} ${n2?.at}`); await sleep(2000); n2 = await nowOn(); }
    check('what another app plays is told', n1 && [n1.from, n1.app, n1.title, n1.by, n1.state, n1.length, n1.can.join()].join('|') === 'app|Stand-in|Film 1|Somebody|playing|3600000|toggle,seek,next', JSON.stringify(n1) + await more());
    check('and how it goes on', n1?.at >= 600000 && n2?.at - n1.at > 1500 && n2.at - n1.at < 8000, `${n1?.at} ${n2?.at}`);
    const s1 = [await hit('pause')], n3 = await told((w) => w.state === 'paused'); s1.push(await hit('pause')); await sleep(1000); const n4 = await nowOn();
    check('the phone stops it, where it is', s1.join() === '200,200' && n3 && n4?.state === 'paused' && n4.at === n3.at, `${s1} ${n3?.at} ${await more()}`);
    check('and lets it go on', await hit('toggle') === 200 && await told((w) => w.state === 'playing'), await more());
    await ask('key', { key: 'play' }); check('the play key is for the same thing', await told((w) => w.state === 'paused'), await more());
    check('it goes to a place', await hit('seek', { to: 1200000 }) === 200 && await told((w) => w.at === 1200000), await more());
    check('and on and back from there', await hit('by', { ms: 30000 }) === 200 && await told((w) => w.at === 1230000) && await hit('by', { ms: -5000000 }) === 200 && await told((w) => w.at === 0), await more());
    check('a button for something else is refused', await hit('toggle', { pkg: LIVE }) === 409 && (await nowOn())?.state === 'paused', await more());
    check('the next one comes', await hit('next') === 200 && await told((w) => w.title === 'Film 2' && w.can.join() === 'toggle'), await more());
    check('one that does not say what it takes can be stopped and let go on all the same', await hit('toggle') === 200 && await told((w) => w.state === 'playing') && await hit('toggle') === 200 && await told((w) => w.state === 'paused') && await hit('next') === 409, await more());
    await hit('play'); await ask('key', { key: 'home' }); check('left alone it has stopped, and is told so', await until(() => top().startsWith(PKG), 10) && await told((w) => w.pkg === SELF && w.state === 'paused'), await more());
    sh(`am force-stop ${SELF}`); check('and is gone with its app', await until(async () => await nowOn() === null, 6), await more()); await cover(app.pkg);
  }
  await require('./net.js').net({ sh, adb, quiet, ask, state, until, sleep, check, note, shot, top, tap, screen, sdk, PKG }).catch((e) => check('the clock and Wi-Fi part finished', false, e.stack));
  if (sdk < 33 && quick.status === 200) {
    await keyService(false);
    await ask('open', { pkg: app.pkg }); sh(`am start -n ${PKG}/.HomeActivity`); await until(() => top().startsWith(PKG));
    await ask('open', { pkg: app.pkg }); await until(() => top().startsWith(app.pkg)); await sleep(1500);
    await goesDown('ADB keys alone move the focus in another app', app.pkg);
  }
  // a message needs no key service: the app may draw over others now, and where even that is taken away the ADB line opens Kashi
  if (quick.status === 200) {
    await keyService(false);
    for (const [way, how] of [['allow', 'by its permission to be over other apps'], ['deny', 'by its ADB line']]) {
      if (way === 'deny' && (sdk < 29 || forgets)) continue;
      sh(`appops set ${PKG} SYSTEM_ALERT_WINDOW ${way}`); await cover(app.pkg);
      const text = way === 'allow' ? 'چای حاضر است' : 'شام حاضر است', t = Date.now(), sent = await ask('message', { text }), ms = Date.now() - t;
      check('with no key service a message comes over another app, ' + how, sent.status === 200 && await says(text, 10), JSON.stringify(sent) + top()); note(`${how}: ${ms} ms`);
      await ask('key', { key: 'ok' }); check('and OK leads back to it', await until(() => top().startsWith(app.pkg), 10), top());
    }
    sh(`appops set ${PKG} SYSTEM_ALERT_WINDOW allow`);
  }
  // an app that hung while it was away shows nothing any more, however often it is opened: Kashi ends it and opens it anew. One that is well is left as it is
  if (standin && quick.status === 200) {
    const takesKeys = () => (quiet(() => sh('dumpsys window | grep mCurrentFocus=')).split('\n').pop() || '').includes(SELF + '/');
    sh(`am force-stop ${SELF}`); await kashi(); sh(`am start -n ${SELF}/.Plays --ez hangs true`); await until(takesKeys, 15); await kashi(); await sleep(3000);
    const hung = pidOf(SELF), t = Date.now(), sent = await ask('open', { pkg: SELF }); await sleep(1500); const nothing = !takesKeys() && pidOf(SELF) === hung;
    const came = await until(() => takesKeys() && pidOf(SELF) !== hung, 25), ms = Date.now() - t; check('an app that hung while it was away is ended and opened anew', hung && sent.status === 200 && nothing && came, `${hung} ${pidOf(SELF)} ${nothing} ${JSON.stringify(sent)} ${top()} ${sh('dumpsys window | grep -E "mCurrentFocus=|mFocusedApp="')} ${quiet(() => sh('logcat -d | grep "opened anew"'))}`);
    note(`an app that hung is there again after ${ms} ms`);
    const well = pidOf(SELF); await kashi(); await sleep(3000); await ask('open', { pkg: SELF }); await until(takesKeys, 10); let stays = true; for (let i = 0; i < 9; i++) { await sleep(1000); stays = stays && top().startsWith(SELF); }
    check('and one that is well stays in front, and is not begun anew', well && stays && pidOf(SELF) === well, `${well} ${pidOf(SELF)} ${top()}`);
    sh(`am force-stop ${SELF}`); await kashi();
  }
  check('the key service starts', await keyService(true));
  // one that Kashi did not open itself: nobody ends it unasked, but the phone knows which one it is, and closes it
  if (standin && quick.status === 200) {
    sh(`am force-stop ${SELF}`); await kashi(); sh(`am start -n ${SELF}/.Plays --ez hangs true`); await until(() => top().startsWith(SELF), 15); await sleep(1500); await kashi(); await sleep(3000);
    const hung = pidOf(SELF); sh(`am start -n ${SELF}/.Plays`); const told = await until(async () => (await state()).front === SELF, 15); check('an app that hangs in front is known to the phone', hung && told && pidOf(SELF) === hung, `${hung} ${pidOf(SELF)} ${JSON.stringify((({ front, now }) => ({ front, now }))(await state()))} ${top()} ${quiet(() => sh('dumpsys window | grep -E "mCurrentFocus=|mFocusedApp="'))}`);
    const t = Date.now(), shut = await ask('care/close', { pkg: SELF }), gone = await until(() => !pidOf(SELF), 10), away = Date.now() - t, back = await until(() => top().startsWith(PKG), 10), home = Date.now() - t;
    // Android 9 may start it anew in the moment it ends: a while later there is still nothing of it
    await sleep(1500); const left = pidOf(SELF); check('and is closed from there', shut.status === 200 && gone && back && !left, `${JSON.stringify(shut)} ${hung} ${left} ${top()}`); note(`closed after ${away} ms, and Kashi there after ${home} ms`);
  }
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

  // ---- out of Kashi, and back
  const away = () => { const t = top(); return t && !t.startsWith(PKG) && t; }, homeKey = async () => { sh('input keyevent HOME'); await sleep(3500); };
  await tap(/کنترل با گوشی/); await tap(/^خروج از کاشی$/);
  check('the TV has a way out', await until(async () => (await screen()).text.includes('حذف کاشی'), 10)); shot('leave');
  await tap(/^صفحه‌ی خود باکس$/); await until(away, 10); await sleep(3500);
  check('it leads to the box\'s own home screen', away(), top()); note('its own home screen: ' + top());
  await homeKey(); check('and Home stays there', away(), top());
  await ask('key', { key: 'home' }); check('a phone\'s Home brings Kashi back', await until(() => top().startsWith(PKG)), top());
  await homeKey(); check('and Home leads to Kashi again', await until(() => top().startsWith(PKG)), top());
  const out = await ask('setup', { what: 'leave' }); await sleep(3500); check('the phone leads out too', out.status === 200 && away(), JSON.stringify(out) + top());
  sh(`am start -a android.intent.action.MAIN -c android.intent.category.LAUNCHER -n ${PKG}/.HomeActivity`); await until(() => top().startsWith(PKG)); await homeKey();
  check('and opening Kashi ends that', await until(() => top().startsWith(PKG)), top());
  const st = await ask('setup', { what: 'settings' }); check('the phone opens the TV\'s settings', st.status === 200 && await until(() => /settings/i.test(top()), 10), JSON.stringify(st) + top());
  for (const what of ['wifi', 'clock']) {
    await ask('key', { key: 'home' }); await until(() => top().startsWith(PKG));
    const o = await ask('setup', { what }); check(`and its page for the ${what}`, o.status === 200 && await until(() => /settings/i.test(top()), 10), JSON.stringify(o) + top()); note(`${what}: ${top()}`);
  }
  const asksFor = Object.fromEntries((await access()).list.map((a) => [a.id, a.ask]));
  for (const what of ['dev', 'usb', ...(hears ? ['now'] : []), 'install']) {
    await ask('key', { key: 'home' }); await until(() => top().startsWith(PKG));
    const o = await ask('setup', { what }), page = asksFor[what] !== false;
    check(page ? `its page for "${what}" opens` : `that there is no page for "${what}" is said`, page ? o.status === 200 && await until(() => /settings/i.test(top()), 10) : o.status === 409 && /همه را بده/.test(o.error), JSON.stringify(o) + top()); note(`${what}: ${page ? top() : 'no page'}`);
  }
  await ask('key', { key: 'home' }); await until(() => top().startsWith(PKG));
  const rm = await ask('setup', { what: 'remove' });
  check('removing it is asked on the TV', rm.status === 200 && await until(() => /install/i.test(top()), 10) && await until(async () => (await screen()).text.includes('کاشی'), 10), JSON.stringify(rm) + top()); shot('remove');
  sh('input keyevent BACK'); await sleep(1500); await ask('key', { key: 'home' });
  check('and Back leaves it installed', sh(`pm path ${PKG}`).includes('package:') && await until(() => top().startsWith(PKG)), top());

  const v0 = (await state()).volume; await ask('key', { key: v0.level < v0.max ? 'volup' : 'voldown' });
  check('volume moves', v0.fixed || await until(async () => (await state()).volume.level !== v0.level, 5), JSON.stringify(v0));

  // ---- the TV's picture on the phone, and a finger on it
  await ask('key', { key: 'home' }); await until(() => top().startsWith(PKG));
  check('the box can show its screen', (await state()).screen === true);
  {
    let { r, next } = await still();
    const jpeg = Buffer.from(r.jpeg || '', 'base64'), size = jpeg.length > 100 && jpegSize(jpeg);
    check('the phone gets the TV\'s picture', size && Math.abs(size[0] / size[1] - 16 / 9) < 0.02, JSON.stringify({ ...r, jpeg: jpeg.length, size }));
    if (size) fs.writeFileSync(path.join(shots, `${NAME}-phone.jpg`), jpeg);
    const alone = [];
    for (const [name, how] of [['as an older phone app asks for it', look], ['as the phones do', lookRaw]]) {
      const times = []; next.catch(() => {}); ({ r, next } = await still(how));
      for (const key of ['left', 'right', 'left', 'right', 'left', 'right']) {      // an arrow at the edge moves nothing, and is no picture
        const t = Date.now(); await ask('key', { key }); alone.push(Date.now() - t); const moved = await next; if (moved.n !== r.n) times.push(Date.now() - t);
        ({ r, next } = await still(how));
      }
      note(`picture ${size && size.join('x')}, ${Math.round(jpeg.length / 1024)} KB; ${name}, after a key it came in ${times.join(', ')} ms, of which the key at most ${Math.max(...alone)}`);
      check('a key is seen on it, ' + name, times.length >= 2 && Math.max(...times) < 5000, times.join());
    }
    next.catch(() => {});
  }
  {
    const m = await whileMoving(); note(`while it moves: ${m.rate} pictures a second of ${m.kb} KB, ${m.gap} ms between two and ${m.longest} at most, ${m.keys} keys`);
    check('the picture keeps up with a film', m.rate >= 5, JSON.stringify(m));
    const last = await lookRaw(); check('and comes to the phones as it is', last.raw && jpegSize(last.jpeg), JSON.stringify({ ...last, jpeg: last.jpeg.length }));
  }
  const tile = await seek((d) => /تنظیمات تلویزیون/.test(d.text)); await until(async () => (await state()).keys, 15);
  const touched = tile ? (await touch(tile)).status : 'the tile was not found';
  check('a finger on a tile opens it', touched === 200 && await until(() => top().startsWith(app.pkg)), `${touched} ${top()}`);
  check('nobody writes where there is no place for it', (await ask('text', { text: 'x' })).status === 409 && (await look()).field === null);
  check('a finger beside the TV is refused', (await ask('tap', { x: 1.2, y: 0.5 })).status === 400);
  await ask('key', { key: 'home' }); await until(() => top().startsWith(PKG));

  // ---- another app's sign-in page: the phone is told where its QR code leads to
  if (standin) {
    adb('install', '-r', standin);
    const SIGN = 'https://yt.be/activate?c=ABCD-EFGH', rows = qr(SIGN).flat().map(Number).join('');
    const page = async (...extra) => { sh(`am start -f 0x10008000 -n ir.kashi.standin/.SignIn --es rows ${rows} ${extra.join(' ')}`); await until(() => top().startsWith('ir.kashi.standin'), 10); return Date.now(); };
    let seen = null; const told = (url, seconds) => until(async () => (seen = await lookRaw()).qr === url, seconds), more = () => JSON.stringify({ ...seen, jpeg: seen?.jpeg.length }) + top();
    await lookRaw(); let t = await page();
    if (check('a QR code on the TV is told to the phone', await told(SIGN, 15), more())) note(`a QR code was read within ${Date.now() - t} ms`);
    shot('sign-in'); check('and a waiting phone has another number for it', seen.fieldId !== 0);
    await ask('key', { key: 'home' }); check('and it goes with the page', await told(null, 10), more());
    t = await page('--ez moves true'); if (check('so is one beside something that never rests', await told(SIGN, 15), more())) note(`beside something that moves it took ${Date.now() - t} ms`);
    await page('--ez plays true'); await told(null, 5); check('one in a film is not', !await told(SIGN, 6), more());
    await ask('key', { key: 'home' }); await until(() => top().startsWith(PKG)); quiet(() => adb('uninstall', 'ir.kashi.standin'));
  }

  // ---- the straight line, as the phones' app takes it
  const me = (await until(async () => { const a = (await state()).app; return a?.here && a; }, 10)) || {}, print = (me.here || '').split('-')[1] || '';
  check('the box tells its address and certificate', /^\d+\.\d+\.\d+\.\d+-[0-9a-f]{64}$/.test(me.here) && /^(https:\/\/.+)?$/.test(me.url), JSON.stringify(me));
  const byLine = LAN !== BOX;
  if (byLine) {
    await openPhone();
    const ms = await openLine(print); check('the app reaches the box by the straight line', typeof ms === 'number', ms); note(`the straight line opened in ${ms} ms`);
    check('the picture comes on it', (await onPhone(`return (await ask('screen?after=0&field=0')).jpeg.length`)) > 2000);
  }

  // ---- the nightly update
  check('it is on, and a phone may turn it off', (await state()).autoUpdate === true && (await ask('update/auto', { on: false })).status === 200 && (await state()).autoUpdate === false);
  await ask('update/auto', { on: true });
  const about = await ask('about', null, BOX, token, 40); note('about: ' + JSON.stringify(about));
  check('and that Kashi can put back what a start takes from it', about.heals === true && about.now === hears, JSON.stringify([about.heals, about.now]));
  check('which box this is can be told', about.model && about.sdk === sdk && about.ram > 1e8 && about.diskFree > 0 && ['shell', 'own', 'asking', 'none'].includes(about.wifiHand) && ['up', 'known', 'none'].includes(about.adb), JSON.stringify(about));
  check('and its last start and its other home screens', about.start?.way === 'hand' && about.start.came > 0 && about.homes?.some((h) => h.above && h.pkg !== PKG), JSON.stringify([about.start, about.homes]));
  check('with nothing of this home in it', !/\d+\.\d+\.\d+\.\d+|https?:|AndroidWifi|[0-9a-f]{16}/i.test(JSON.stringify(about)), JSON.stringify(about));

  // ---- a message over another app
  await cover(app.pkg);
  const told = await ask('message', { text: 'قرصت را خوردی؟', ring: true });
  // reading the screen cuts the accessibility line for a moment; done while a window is just opening, that window is never told of again
  await sleep(2000);
  check('a message comes over another app', told.status === 200 && await says('قرصت را خوردی؟', 20), JSON.stringify(told));
  shot('message');
  await ask('key', { key: 'ok' });
  check('and OK goes back to that app', await until(() => top().startsWith(app.pkg)), top());

  // ---- the clock: three hours ahead and back, and nothing else goes with it
  const rest = async () => { const { theme, tiles, autoUpdate, vpn, clock } = await state(); return JSON.stringify([theme, tiles, autoUpdate, vpn, clock.zone, clock.offset, (await ask('reminders')).reminders]); };
  const before = await rest(), off = async () => (await state()).clock.now - Date.now(), dated = () => Math.abs(Number(sh('date +%s')) * 1000 - Date.now());
  const moved = await ask('clock', { now: Date.now() + 3 * 3600e3 });
  check('a phone puts the clock three hours ahead', moved.status === 200 && Math.abs(await off() - 3 * 3600e3) < 5000, JSON.stringify([moved, await off()]));
  check('and nothing else', await rest() === before, `${await rest()} / ${before}`);
  await sleep(4000);                                      // the box's own clock goes after it where it may
  await ask('clock', { now: Date.now() }); await until(async () => Math.abs(await off()) < 35000 && dated() < 35000, 10);
  if (dated() > 35000) quiet(() => sh('cmd alarm set-time ' + Date.now()));
  check('and back again', Math.abs(await off()) < 35000 && await rest() === before, `${await off()} ${await rest()}`);

  // ---- reminders, over the same app: for this very minute, for the next, and when a phone asks
  const { clock } = await state(), minute = Math.floor(clock.now / 60000 + clock.offset) % 1440, at = (m) => [m % 1440 / 60 | 0, m % 60].map((x) => String(x).padStart(2, '0')).join(':');
  const EYE = 'قطره‌ی چشم', reminder = async (text) => (await ask('reminders')).reminders.find((r) => r.text === text) || {};
  check('reminders are kept', (await ask('reminders', { reminders: [{ text: 'قرص فشار', time: at(minute), once: true }, { text: EYE, time: at(minute + 1) }] })).status === 200);
  check('one for this very minute comes at once', await says('قرص فشار', 15)); shot('reminder');
  await ask('key', { key: 'ok' });
  check('and the phones see that it was seen', await until(async () => { const r = await reminder('قرص فشار'); return r.once && r.shown && r.seen > 0; }, 10), JSON.stringify(await reminder('قرص فشار')));
  await until(() => top().startsWith(app.pkg), 5);
  check('the other comes at its time', await says(EYE, 90)); await ask('key', { key: 'ok' });
  const once = await until(async () => { const r = await reminder(EYE); return r.seen > 0 && r; }, 10) || {}; await until(() => top().startsWith(app.pkg), 10);
  const again = await ask('reminders/now', { id: once.id });
  check('a phone shows it once more, this moment', again.status === 200 && await says(EYE, 10) && (await reminder(EYE)).seen === 0, JSON.stringify([again, await reminder(EYE)]));
  await ask('key', { key: 'ok' }); check('and it is seen anew', await until(async () => (await reminder(EYE)).seen > once.seen, 10), JSON.stringify([once, await reminder(EYE)]));
  await ask('reminders', { reminders: [] }); await cover(app.pkg);

  // ---- photos
  check('a photo is taken', (await ask('photo', fs.readFileSync(path.join(__dirname, 'photo.jpg')))).status === 200);
  check('what is no photo is not', (await ask('photo', Buffer.from('hello'))).status === 409);
  const photos = (await ask('photos')).photos || [];
  check('it has a small picture for the phone', photos.length === 1 && (await ask('photo?small=1&name=' + photos[0])).bytes > 200, photos.join());
  check('photos show over another app', (await ask('photos/show', {})).status === 200 && await until(() => top().startsWith(PKG)), top());
  await sleep(1500); shot('photos'); await ask('key', { key: 'left' }); await ask('key', { key: 'back' });
  check('and Back leads to the home screen', await until(async () => (await screen()).text.includes('کنترل با گوشی')));

  // ---- films: from a phone, by a link, and off a flash
  const shelf = await ask('films'), store = shelf.places?.[0] || {};
  note(`films: may see the files: ${shelf.may}; free ${Math.round(store.free / 1e6)} of ${Math.round(store.total / 1e6)} MB`);
  check('the automatic set-up let it see the files', shelf.may === true && store.box === true && store.free > 0, JSON.stringify(shelf).slice(0, 300));
  const sent1 = await send('The.Film.2020.1080p.BluRay.mkv', FILM, { keep: 'seen' });
  const got1 = await film(sent1.id); check('a film comes from the phone in pieces', got1.state === 'ready' && got1.title === 'The Film (2020)' && got1.size === FILM.length, JSON.stringify([sent1, got1]));
  check('what is no film is not taken', (await ask('films/new', { name: 'a.exe', size: 5, keep: 'seen' })).status === 409);
  // «سلام» as Windows writes it
  const srt = Buffer.concat([Buffer.from('1\r\n00:00:00,500 --> 00:01:29,000\r\n'), Buffer.from([0xd3, 0xe1, 0xc7, 0xe3]), Buffer.from(' 123\r\n\r\n')]);
  await send('other.srt', srt, { film: sent1.id }); check('and a subtitle for it', (await film(sent1.id)).subs === 1, JSON.stringify(await film(sent1.id)));
  check('it has a picture', (await ask('films/picture?id=' + sent1.id)).bytes > 500);
  await ask('open', { pkg: app.pkg }); await until(() => top().startsWith(app.pkg));
  const on = await ask('films/play', { id: sent1.id }); check('the phone plays it over another app', on.status === 200 && await until(() => top().startsWith(PKG)), JSON.stringify(on) + top());
  const p1 = await until(async () => { const p = await playing(); return p && p.at > 1500 && !p.waiting && p; }, 30); check('it runs', p1 && p1.length > 85000 && p1.length < 95000, JSON.stringify(p1 || await playing()) + quiet(() => sh('logcat -d -s Player ExoPlayerImplInternal').slice(-500)));
  check('of its two sounds the Persian one is heard, which is AC3, and it has the subtitle', p1 && p1.sounds.length === 2 && p1.sounds[p1.sound] === 'فارسی' && p1.subs.length === 1 && p1.sub === 0, JSON.stringify(p1));
  await sleep(1500); shot('film');
  await ask('key', { key: 'ok' }); const p2 = await until(async () => { const p = await playing(); return p?.paused && p; }, 5); check('OK stops it', p2, JSON.stringify(await playing())); await sleep(700); shot('film-paused');
  await ask('key', { key: 'right' }); await sleep(900); const p3 = await playing(); check('right goes on ten seconds', p3 && p2 && Math.abs(p3.at - p2.at - 10000) < 1500, `${p2?.at} → ${p3?.at}`);
  const f1 = await nowOn(), f2 = await ask('now', { do: 'toggle', pkg: SELF }), f3 = await ask('now', { do: 'by', ms: -10000, pkg: PKG }), f4 = await until(async () => { const w = await nowOn(); return w && Math.abs(w.at - p2?.at) < 1500 && w; }, 5);
  check('it is what is on now, with the same buttons', f1 && [f1.from, f1.pkg, f1.app, f1.title, f1.state, f1.can.join()].join('|') === `film|${PKG}|کاشی|The Film (2020)|paused|toggle,seek` && f1.length > 85000 && f2.status === 409 && f3.status === 200 && f4?.state === 'paused', JSON.stringify([f1, f2, f3, f4]));
  await ask('key', { key: 'down' }); await sleep(900); shot('film-menu'); await ask('key', { key: 'back' }); await sleep(500); check('its choices open and close', !!(await playing()));
  const english = p1 ? 1 - p1.sound : 0; await ask('player', { do: 'sound', n: english }); await ask('player', { do: 'sub', n: -1 }); await ask('player', { do: 'seek', to: 40000 }); await ask('key', { key: 'play' });
  const p4 = await until(async () => { const p = await playing(); return p && !p.paused && p.at > 40500 && p.at < 60000 && p; }, 15); check('the phone chooses sound, subtitle and place', p4 && p4.sound === english && p4.sub === -1, JSON.stringify(p4 || await playing()));
  // the box's decoder dies under it, as where Android takes it for another app
  const decoders = quiet(() => sh('ps -A -o PID,NAME')).split('\n').filter((l) => /media\.(sw)?codec|hardware\.media\.(omx|c2)/.test(l)).map((l) => parseInt(l)), dead = decoders.length && quiet(() => sh(`su 0 kill -9 ${decoders.join(' ')} && echo killed`)).includes('killed');
  if (dead) {
    const was = p4?.at || 40000, p = await until(async () => { const p = await playing(); return p && !p.waiting && !p.paused && p.at > was + 4000 && p; }, 30), said = quiet(() => sh('logcat -d -s Player')).split('\n').filter((l) => /PlaybackException/.test(l)).length;
    check('a film whose decoder died goes on by itself', p && p.at < 85000, JSON.stringify(p || await playing()) + quiet(() => sh('logcat -d -s Player')).slice(-500)); note(`its decoder died; it broke off ${said} times and is at ${p?.at}, from ${was}`);
  } else note('no decoder here that may be stopped: ' + decoders.join());
  await ask('message', { text: 'شام حاضر است' }); const p5 = await until(async () => { const p = await playing(); return p?.paused && p; }, 8); check('it waits under a message', p5 && (await screen()).text.includes('شام'), JSON.stringify(await playing()));
  await ask('key', { key: 'ok' }); check('and goes on after it', await until(async () => { const p = await playing(); return p && !p.paused && p.at > p5?.at; }, 10), JSON.stringify(await playing()));
  // something else has its hour meanwhile: it asks, and leaves the film to those who watch it
  const d0 = await ask('daily', { programs: [{ time: await hour(), kind: 'app', value: app.pkg, label: 'سر ساعت' }] }); check('what has its hour asks over a film', d0.status === 200 && await says('سر ساعت', 30), JSON.stringify(d0)); shot('daily-film');
  const under = await playing(); check('which waits meanwhile', under?.paused === true, JSON.stringify(under));
  check('and without an answer the film goes on', await until(async () => { const p = await playing(); return p && !p.paused && p.at > under?.at; }, 40) && top().startsWith(PKG) && (await went('سر ساعت')).how === 'stayed', JSON.stringify([await playing(), await went('سر ساعت')])); await ask('daily', { programs: [] });
  await ask('key', { key: 'back' }); check('Back ends it', await until(async () => !(await playing()), 5)); const left = await film(sent1.id); check('and it knows where it was', left.at > 40000 && !left.seen && left.until === null, JSON.stringify(left));
  await ask('films/play', { id: sent1.id }); const p6 = await until(async () => { const p = await playing(); return p && !p.waiting && p; }, 15); check('it goes on from there', p6?.at > 30000, JSON.stringify(p6));
  await ask('player', { do: 'seek', to: 89000 }); const seen = await until(async () => { const f = await film(sent1.id); return f.seen && f; }, 20); check('watched to its end, it goes in half an hour', seen && seen.until > Date.now() + 20 * 60000 && seen.until < Date.now() + 40 * 60000, JSON.stringify(seen || await playing()));
  await sleep(1000); shot('film-end'); await ask('key', { key: 'ok' }); check('and the TV leaves it', await until(async () => !(await playing()), 5));

  const choice = await ask('films/link', { url: `http://10.0.2.2:${SITE}/page.html`, keep: '2d' }, BOX, token, 40); check('a page tells what films it has', choice.choose?.length === 1 && choice.choose[0].name === 'The.Link.2021.1080p.mkv', JSON.stringify(choice));
  const brought = await ask('films/link', { url: choice.choose?.[0].url, keep: '2d' }, BOX, token, 40), here2 = await until(async () => { const f = await film(brought.id); return f.state === 'ready' && f; }, 30);
  check('the box brings one by its link', here2 && here2.size === FILM.length && here2.until > Date.now() + 47 * 3600e3, JSON.stringify([brought, here2 || await films()]));

  // a flash: Android can make itself one
  const volume = () => (sh('sm list-volumes public').match(/public:\S+ mounted (\S+)/) || [])[1];
  sh('sm set-virtual-disk true'); const disk = await until(() => (sh('sm list-disks').match(/disk:\S+/) || [])[0], 20);
  if (disk) quiet(() => sh(`sm partition ${disk} public`));
  const uuid = disk && await until(volume, 40);
  if (!uuid) check('Android makes itself a flash', false, sh('sm list-volumes all'));
  else {
    const vol = sh('sm list-volumes public').match(/public:\S+/)[0], at = `/storage/${uuid}`;
    adb('push', path.join(__dirname, 'film.mkv'), '/data/local/tmp/film.mkv');
    note('the flash: ' + sh(`(mkdir -p ${at}/Series ${at}/Old && cp /data/local/tmp/film.mkv ${at}/Series/S01E02.mkv && cp /data/local/tmp/film.mkv ${at}/Series/S01E10.mkv && cp /data/local/tmp/film.mkv ${at}/Old/Old.Film.1979.avi.mkv && echo x > ${at}/note.txt; ls ${at}) 2>&1`).replace(/\s+/g, ' '));
    await ask('key', { key: 'home' }); sh(`sm unmount ${vol}`); check('a flash pulled out is gone', await until(async () => (await ask('films')).places.length === 1, 15));
    await sleep(1000); sh(`sm mount ${vol}`);
    const onScreen = () => within(async () => { const t = (await screen()).text; return t.includes('Old Film (1979)') && t; }, 45); let seenFlash = await onScreen();
    // Android 11 takes all storage away for a moment now and then, and may bring back only its own. What Android itself has not got is not plugged in: once more then
    if (!seenFlash && !volume()) { note('Android itself lost the flash: ' + sh('sm list-volumes all').replace(/\s+/g, ' ')); await ask('key', { key: 'home' }); sh(`sm mount ${vol}`); seenFlash = await onScreen(); }
    check('plugged in, its films are on the TV by themselves', seenFlash && seenFlash.includes('Series') && !seenFlash.includes('Android'), (await screen()).text + sh('sm list-volumes all')); shot('flash');
    const places = (await ask('films')).places, flash = places.find((x) => !x.box); check('the phone knows it', flash?.id === uuid, JSON.stringify(places));
    const list = await ask('files?place=' + uuid); check('and what is on it', list.entries?.map((e) => e.kind + ' ' + e.path).join() === 'folder Series,video Old/Old.Film.1979.avi.mkv,other note.txt', JSON.stringify(list));
    check('nothing outside it', (await ask(`files?place=${uuid}&path=../../data`)).status === 409 && (await ask(`files?place=${uuid}&path=Android`)).status === 409);
    // with the remote alone: the folder, its first film, play
    for (const k of ['ok', 'ok', 'ok']) { await ask('key', { key: k }); await sleep(1800); }
    const p7 = await until(async () => { const p = await playing(); return p && p.at > 500 && p; }, 20); check('three times OK plays the first of a series', p7?.title === 'فصل ۱ قسمت ۲', JSON.stringify(p7) + (await screen()).text.slice(0, 300));
    check('and that one has a next one', (await nowOn())?.can?.includes('next'), JSON.stringify(await nowOn()));
    await ask('player', { do: 'seek', to: 89000 }); await sleep(3500); shot('film-next'); await ask('key', { key: 'ok' }); check('and after it the next one', await until(async () => (await playing())?.title === 'فصل ۱ قسمت ۱۰', 15), JSON.stringify(await playing()));
    note(`the flash can be written to: ${flash?.write}`);
    if (flash?.write) {
      check('a file on it can be deleted', (await ask('files/remove', { place: uuid, path: 'note.txt' })).status === 200 && !(await ask('files?place=' + uuid)).entries.some((e) => e.name === 'note.txt'));
      check('and is in its bin', (await ask('files/bin')).bin?.some((x) => x.name === 'note.txt' && x.place === uuid && x.from === 'note.txt'), JSON.stringify(await ask('files/bin')));
      const onIt = await send('On.Flash.mkv', FILM, { keep: 'never', place: uuid }); check('a film can be put on it', (await film(onIt.id)).place === uuid && (await film(onIt.id)).state === 'ready', JSON.stringify(onIt));
    }
    // put in order from the phone, with the bytes compared: made, sent, named, over to the flash and back, away and back
    const PAPER = require('crypto').randomBytes(3e6), put = (what, o) => ask('files/' + what, o), on = async (place, at = '') => (await ask(`files/list?place=${place}&path=${encodeURIComponent(at)}`)).entries?.map((e) => e.name) || [], over = () => until(async () => !(await state()).files?.job, 30);
    const same = async (place, at) => { const all = []; for (let n = 0; ;) { const r = await fetch(`${BOX}/api/files/take?place=${place}&path=${encodeURIComponent(at)}&at=${n}`, { headers: { Authorization: 'Bearer ' + token } }), b = Buffer.from(await r.arrayBuffer()); if (r.status !== 200) return false; if (!b.length) return Buffer.concat(all).equals(PAPER); all.push(b); n += b.length; } };
    const made = await put('folder', { place: 'box', path: '', name: 'کاغذها' }), sheet = await put('new', { place: 'box', path: 'کاغذها', name: 'a.pdf', size: PAPER.length });
    for (let n = sheet.got, was = -1; n > was && n < PAPER.length;) { was = n; n = (await ask(`files/piece?id=${encodeURIComponent(sheet.id)}&at=${n}`, PAPER.subarray(n, n + 1e6))).got; }
    check('any file comes from the phone, into a new folder', made.status === 200 && await same('box', 'کاغذها/a.pdf'), JSON.stringify([made, sheet, await on('box', 'کاغذها')]));
    const named = await put('name', { place: 'box', path: 'کاغذها/a.pdf', name: 'قبض برق.pdf' }); check('it is given another name', named.status === 200 && (await on('box', 'کاغذها')).join() === 'قبض برق.pdf', JSON.stringify(named));
    if (flash?.write) {
      const there = await put('move', { place: 'box', paths: ['کاغذها'], to: uuid, into: 'Series' }); await over(); check('its folder goes to the flash, every byte of it', there.status === 200 && await same(uuid, 'Series/کاغذها/قبض برق.pdf') && !(await on('box')).includes('کاغذها'), JSON.stringify([there, (await state()).files, await on(uuid, 'Series')]));
      const back = await put('move', { place: uuid, paths: ['Series/کاغذها'], to: 'box', into: '' }); await over(); check('and back', back.status === 200 && await same('box', 'کاغذها/قبض برق.pdf') && !(await on(uuid, 'Series')).includes('کاغذها'), JSON.stringify([back, (await state()).files, await on('box')]));
    } else {
      const no = await put('folder', { place: uuid, path: '', name: 'x' }), copy = await put('move', { place: uuid, paths: ['Series/S01E02.mkv'], to: 'box', into: 'کاغذها', copy: true }); await over();
      check('where Android lets nothing be written on it, it says so, and what is on it can be copied', no.status === 409 && no.error.includes('اندروید') && copy.status === 200 && (await on('box', 'کاغذها')).includes('S01E02.mkv'), JSON.stringify([no, copy, await on('box', 'کاغذها')]));
    }
    const away = await put('throw', { place: 'box', paths: ['کاغذها'] }), bin = (await ask('files/bin')).bin || [], it = bin.find((x) => x.name === 'کاغذها');
    check('thrown away it is in the bin, for a week', away.status === 200 && !(await on('box')).includes('کاغذها') && it?.from === 'کاغذها' && Math.abs(it.until - Date.now() - 7 * 864e5) < 36e5, JSON.stringify([away, bin]));
    const again = await put('back', { ids: [it?.id] }); check('and comes back as it was', again.status === 200 && await same('box', 'کاغذها/قبض برق.pdf'), JSON.stringify(again));
    await put('throw', { place: 'box', paths: ['کاغذها'] }); await put('empty', { all: true }); check('emptied, nothing of it is left, nor of the bin', await until(() => !sh('ls -a /sdcard').includes('.kashi'), 10), quiet(() => sh('ls -aR /sdcard/.kashi')));
    // it is pulled out in the middle of the next one. Android may end Kashi for the files it had open there, and Android 11 takes its own storage away for a moment, too
    const before = pidOf(PKG), whole = () => quiet(() => sh('stat -c %s /sdcard/Large.bin')) === String(400 * 1048576);
    if (flash?.write) { sh('dd if=/dev/zero of=/sdcard/Large.bin bs=1048576 count=400'); await put('move', { place: 'box', paths: ['Large.bin'], to: uuid, into: '' }); const half = await until(async () => { const j = (await state()).files?.job; return j?.done > 0 && j; }, 10); note('pulled out at ' + JSON.stringify(half)); }
    // what it ended it brings back one after another, ten seconds between them: with the storage's own services before Kashi's that is half a minute
    sh(`sm unmount ${vol}`); const wentAt = Date.now(), ended = flash?.write && pidOf(PKG) !== before;
    check('pulled out under a film, the film ends', await within(async () => !(await playing()), ended ? 60 : 15), await playing().then(JSON.stringify, String)); if (ended) note(`Kashi was back ${Math.round((Date.now() - wentAt) / 1000)} s after Android had ended it`);
    if (flash?.write) {
      const job = await until(async () => (await state()).files?.job?.said, 40); check('and a move to it says so, and has lost nothing', job?.includes('گم نشده') && await until(whole, 40), JSON.stringify([job, (await state()).files, quiet(() => sh('ls -l /sdcard/')) + quiet(() => sh('logcat -d -s Files').slice(-900))]));
      await put('stop', {}); check('that can be put away', (await state()).files.job === null); quiet(() => sh('rm -f /sdcard/Large.bin'));
      if (pidOf(PKG) !== before) { note('Android ended Kashi for the flash that went'); if (forgets) await allowLine(60); if (byLine) { const ms = await openLine(print); check('the app has a line to it again', typeof ms === 'number', ms); } }
    }
    quiet(() => sh('sm set-virtual-disk false'));
  }
  await ask('tiles', { tiles: [...(await state()).tiles, { kind: 'films', label: 'فیلم‌ها', target: 'films', color: 1 }] });
  await ask('key', { key: 'home' }); await sleep(1500); shot('films-tile'); await tap(/^فیلم‌ها$/); await sleep(2500); shot('films'); const mineOn = (await screen()).text; check('the films have their place on the home screen', mineOn.includes('The Link (2021)') && mineOn.includes('فیلم‌های من'), mineOn);
  check('a film can be deleted', (await ask('films/remove', { id: brought.id })).status === 200 && !(await film(brought.id)).id);

  // ---- the user's own archive: one address, and it is a shelf of films with posters
  {
    const wrong = await ask('archive', { url: `http://10.0.2.2:${SITE}/nothing.json?key=hidden-one` }); check('a wrong address of an archive is said so', wrong.status === 409 && wrong.error.includes('۴۰۴') && !(await state()).films.archive, JSON.stringify(wrong));
    const given = await ask('archive', { url: `http://10.0.2.2:${SITE}/my/archive.json?key=hidden-one` }, BOX, token, 40); check('the archive is read', given.status === 200 && given.name === ARCHIVE.name && given.items === 72 && given.skipped === 1, JSON.stringify(given));
    const books = await ask('archive?from=0'), [rain, house] = books.items || [], houseOf = () => ask('archive/item?id=' + encodeURIComponent(house.id));
    check('the phone gets it in pages', books.total === 72 && books.items.length === 60 && (await ask('archive?from=60')).items.length === 12 && (await ask('archive?q=' + encodeURIComponent('باراني'))).items[0].id === rain.id, JSON.stringify(books).slice(0, 400));
    check('and never its key', !JSON.stringify([books, await houseOf(), await state()]).includes('hidden-one'));
    const poster = await fetch(`${BOX}/api/archive/picture?id=${encodeURIComponent(rain.id)}`, { headers: { Authorization: 'Bearer ' + token } }); check('with a poster', poster.status === 200 && poster.headers.get('content-type') === 'image/jpeg' && (await poster.arrayBuffer()).byteLength > 500, String(poster.status));
    await ask('tiles', { tiles: [...(await state()).tiles, { kind: 'films', label: 'آرشیو من', target: 'archive', color: 1 }] });
    await ask('key', { key: 'home' }); await sleep(1500); await tap(/^آرشیو من$/); const stands = await until(async () => { const t = (await screen()).text; return t.includes('سریال خانه') && t; }, 20); await sleep(1500); shot('archive');
    check('and its own tile, that opens it on the TV', stands && stands.includes(ARCHIVE.name) && stands.includes('فیلم بارانی'), stands || (await screen()).text);
    await ask('key', { key: 'ok' }); const near = await until(async () => { const t = (await screen()).text; return t.includes('یک فیلم کوتاه') && t; }, 15); await sleep(800); shot('archive-film'); check('OK shows the first film from near', !!near, near || (await screen()).text);
    await ask('key', { key: 'ok' }); const ran = await until(async () => { const p = await playing(); return p && p.at > 500 && p; }, 20); check('and OK again plays it', ran?.title === 'فیلم بارانی' && ran.id === rain.id, JSON.stringify(ran));
    await ask('films/play', { id: house.id }); check('a phone puts on a series, and it is its first part', !!await until(async () => (await playing())?.title === 'سریال خانه · فصل ۱ · قسمت ۱', 20), JSON.stringify(await playing()));
    await until(async () => (await playing())?.at > 500, 15); await ask('player', { do: 'seek', to: 89000 }); await sleep(3500); shot('archive-next'); await ask('key', { key: 'ok' }); check('after it comes the second', !!await until(async () => (await playing())?.title === 'سریال خانه · فصل ۱ · قسمت ۲', 20), JSON.stringify(await playing()));
    await until(async () => (await playing())?.at > 500, 15); await ask('player', { do: 'seek', to: 70000 }); await sleep(2500); await ask('player', { do: 'stop' }); const later = await houseOf(), [one, two] = later.seasons?.[0]?.parts || [];
    check('it knows how far each was seen', one?.seen === true && two?.at >= 60000 && !two.seen && later.next === two.id, JSON.stringify(later));
    await ask('key', { key: 'home' }); await sleep(1000); await tap(/^آرشیو من$/); const offers = await until(async () => { const t = (await screen()).text; return t.includes('ادامه بده') && t; }, 20); await sleep(1200); shot('archive-on'); check('and the TV offers to go on with it', offers && offers.includes('قسمت ۲'), offers || (await screen()).text);
    await ask('key', { key: 'ok' }); const went = await until(async () => { const p = await playing(); return p && p.at > 60000 && p; }, 20); check('from where it was left', went?.id === two?.id, JSON.stringify(went));
    await ask('player', { do: 'seek', to: 89000 }); await until(async () => (await playing())?.at >= 89000, 10); await sleep(3000); shot('archive-goes-on'); if (!check('nobody presses anything, and the next season begins by itself', !!await until(async () => (await playing())?.title === 'سریال خانه · فصل ۲ · قسمت ۱', 30), JSON.stringify(await playing()))) note(quiet(() => sh('logcat -d -s Player ExoPlayerImplInternal MediaCodecRenderer MediaCodec CCodec CCodecBufferChannel')).slice(-1800)); await ask('player', { do: 'stop' });
    site.mute = true; const hung = Date.now(); await ask('films/play', { id: house.id }); const freed = await until(async () => { const p = await playing(); return p && !p.waiting && p; }, 25), secs = Math.round((Date.now() - hung) / 1000); check('a line that hangs is let go of, and the film comes', freed && !site.mute, JSON.stringify([freed, await playing(), site.mute])); note(`the line hung, and the film came after ${secs} s; begun anew in all: ${quiet(() => sh('logcat -d -s Player')).split('begun anew').length - 1}`); await ask('player', { do: 'stop' });

    // the internet goes in the middle of a film, and comes back: nobody presses anything
    site.half = true; await ask('films/play', { id: rain.id, start: true }); await until(async () => (await playing())?.at > 500, 20); site.gone = true; site.half = false; const cut = site.open.size; for (const x of [...site.open]) x.destroy(); await ask('player', { do: 'seek', to: 80000 });
    const awaySaid = await until(async () => { const t = (await screen()).text; return t.includes('خودش ادامه') && t; }, 25), awayNow = await playing(); shot('film-away'); check('with no internet a film waits, and says so', cut > 0 && awaySaid && awayNow?.waiting === true, `${cut} ${awaySaid || (await screen()).text} ${JSON.stringify(awayNow)}`);
    site.gone = false; const awaySince = Date.now(), awayOn = await until(async () => { const p = await playing(); return p && !p.waiting && p.at > 80500 && p; }, 40); check('and goes on by itself where it was', !!awayOn, `${JSON.stringify(await playing())} ${quiet(() => sh('logcat -d -s Player')).slice(-900)}`); note(`it went on ${Date.now() - awaySince} ms after the internet was back`); await ask('player', { do: 'stop' });

    // ---- kept on the box, a film of it plays with nobody asked for it
    const rainOf = () => ask('archive/item?id=' + encodeURIComponent(rain.id)); check('one can be kept on the box', (await rainOf()).keeps === true && (await rainOf()).kept === null && (await ask('archive/keep', { id: rain.id })).added === 1); const stays = await until(async () => { const x = (await rainOf()).kept; return x?.state === 'ready' && x; }, 40); check('and it comes', !!stays, JSON.stringify((await rainOf()).kept)); const stands2 = (await films()).find((f) => f.id === stays?.film); check('it stands with the films of the box', stands2?.title === 'فیلم بارانی' && stands2.from === 'archive' && stands2.keep === 'seen' && stands2.size === FILM.length, JSON.stringify(stands2));
    site.asked.length = 0; await ask('films/play', { id: rain.id, start: true }); const kept1 = await until(async () => { const p = await playing(); return p && p.at > 500 && p; }, 20); check('it plays from there, and its site is not asked', kept1?.id === rain.id && !site.asked.some((u) => u.includes('rain.mkv')), JSON.stringify([kept1, site.asked])); await ask('films/play', { id: stays?.film, start: true }); check('from the list of the films it is the same one', !!await until(async () => { const p = await playing(); return p?.id === rain.id && p.at > 500; }, 20), JSON.stringify(await playing()));
    check('deleted while it plays, it ends', (await ask('films/remove', { id: stays?.film })).status === 200 && !!await until(async () => !(await playing()), 10) && (await rainOf()).kept === null, JSON.stringify([await playing(), (await rainOf()).kept]));
    const season = await ask('archive/keep', { id: one?.id, season: 0 }), both = async () => (await houseOf()).seasons[0].parts.map((p) => p.kept?.state); check('a season comes one after another', season.added >= 1 && !!await until(async () => (await both()).filter((s) => s === 'ready').length === season.added, 60), JSON.stringify([season, await both()])); for (const f of (await films()).filter((x) => x.from === 'archive')) await ask('films/remove', { id: f.id });
    check('taken away it is gone from the box', (await ask('archive', { url: '' })).status === 200 && (await state()).films.archive === null && !(await ask('archive')).set); await ask('tiles', { tiles: (await state()).tiles.filter((t) => t.target !== 'archive') });
  }
  await ask('key', { key: 'home' });
  const slow = await ask('films/link', { url: `http://10.0.2.2:${SITE}/slow.mkv`, keep: '7d' }, BOX, token, 40);
  check('a slow one is on its way', await until(async () => { const f = await film(slow.id); return f.state === 'coming' && f.got > 0; }, 20), JSON.stringify([slow, await film(slow.id)]));

  // ---- another city: a relay on this runner, and a link for somebody who was never paired
  await aside(`const { createRelay, createBridge } = require(workerData.server), bridge = createBridge(); bridge.socket.bind(workerData.port);
    createRelay({ key: workerData.key, web: workerData.web, bridge }).listen(workerData.port, '0.0.0.0', () => parentPort.postMessage('up'));`,
    { server: path.join(__dirname, '..', 'relay', 'server.js'), web: path.join(__dirname, '..', 'web', 'remote'), key: RELAY_KEY, port: RELAY });
  const noKey = await ask('away', { url: `http://10.0.2.2:${RELAY}`, key: '' }); check('a relay that wants a key says so', noKey.status === 409 && noKey.error.includes('کلید می‌خواهد'), JSON.stringify(noKey));
  check('a wrong relay key is refused', (await ask('away', { url: `http://10.0.2.2:${RELAY}`, key: 'not-the-key-at-all' })).status === 409);
  check('the relay is joined', (await ask('away', { url: `http://10.0.2.2:${RELAY}`, key: RELAY_KEY })).status === 200 && await until(async () => (await state()).away.up), JSON.stringify((await state()).away));
  const outside = (await state()).away.url.replace(/\/$/, '').replace('10.0.2.2', home);
  check('a paired phone reaches the box from outside', (await ask('state', null, outside)).owner === true);
  check('a stranger does not', (await ask('state', null, outside, 'x')).status === 401);
  // from somebody without a key, by both ways: thousands of brackets, which Android's reader follows until it falls
  const runs = () => sh(`pidof ${PKG}`).trim(), pid = runs(), deep = await Promise.all([BOX, outside].flatMap((at) => ['pair', 'state'].map((p) => fetch(`${at}/api/${p}`, { method: 'POST', body: '['.repeat(60000), signal: AbortSignal.timeout(20000) }).then((r) => r.status, String))));
  check('a request made to bring Kashi down does not', deep.join() === '400,401,400,400' && runs() === pid && (await ask('state')).status === 200, JSON.stringify([deep, pid, runs()]));
  // where no line of its own comes about, the app sends it locked (web/app/seal.js): here the very same before the box
  globalThis.window = globalThis; require('vm').runInThisContext(fs.readFileSync(path.join(__dirname, '..', 'web', 'app', 'seal.js'), 'utf8')); delete globalThis.window; const seal = new Seal();
  const locked = async (p, o, key = token) => { const t = Date.now(), { r, sealed } = await seal.fetch(outside + '/', p, { method: o ? 'POST' : 'GET', headers: { Authorization: 'Bearer ' + key }, body: o && JSON.stringify(o), signal: AbortSignal.timeout(30000) }, true); return { sealed, status: r.status, ms: Date.now() - t, ...(await r.json()) }; };
  await locked('state'); const s3 = await locked('state'); check('by the relay itself it is locked', s3.sealed && s3.status === 200 && s3.owner === true && s3.seals === 1, JSON.stringify([s3.sealed, s3.status, s3.ms])); note(`a locked request by the relay: ${s3.ms} ms`);
  check('a message goes so, too', (await locked('message', { text: 'قفل‌شده از لندن' })).sealed && await until(async () => (await screen()).text.includes('قفل‌شده از لندن'), 10)); await ask('key', { key: 'ok' });
  const shown = await seal.fetch(outside + '/', 'screen?w=480&raw=1', { headers: { Authorization: 'Bearer ' + token } }, true), picture = Buffer.from(await shown.r.arrayBuffer()); check('and the TV\'s picture', shown.sealed && shown.r.status === 200 && picture.length > 100, `${shown.r.status} ${picture.length}`);
  const inv2 = (await ask('invite', {})).code, guest = await locked('pair', { code: inv2, name: 'خاله' }, ''); check('an invitation is taken locked, once', guest.sealed && guest.status === 200 && guest.token?.startsWith('5ea1') && (await locked('pair', { code: inv2 }, '')).status === 401 && (await locked('state', null, guest.token)).status === 200, JSON.stringify({ ...guest, token: !!guest.token }));
  await ask('devices/remove', { id: (await ask('devices')).devices.find((d) => d.name === 'خاله').id }); check('and who was taken off is out here as well', (await locked('state', null, guest.token)).status === 401);
  const six = await ask('pair', { code: '123456' }, outside); check('six digits pair nobody from outside', six.status === 403 && /فقط در خانه/.test(six.error), JSON.stringify(six));
  const far = await lookRaw(0, 0, outside); check('the TV\'s picture gets there as it is', far.raw && far.jpeg.length > 100 && jpegSize(far.jpeg), JSON.stringify({ ...far, jpeg: far.jpeg.length }));
  if (!phone) await openPhone();
  // the emulator stands still for seconds at times, and Chrome gives up every line through it: whether something leaves a line alone
  // is asked right after it, of a line that was there right before
  if (byLine && !await onPhone(`return line.up`)) note('the line at home was gone, and is opened anew: ' + await openLine(print));
  const line = await fromAfar(outside, print); check('from another country the app has a line of its own to the box, and six digits pair nobody on it', /^200 403 (straight|bridge) /.test(line), line); note('from afar: ' + line);
  if (byLine) { const alone = await onPhone(`return line.up ? 'up' : 'gone'`); check('the line from another country leaves the one at home alone', alone === 'up', alone); }
  const { code: invited } = await ask('invite', {}), second = await ask('pair', { code: invited, name: 'مامان' }, outside, '');
  check('a phone in another city pairs by an invitation', /^[0-9a-f]{32}$/.test(invited) && second.status === 200 && second.token, JSON.stringify(second));
  check('and that works once', (await ask('pair', { code: invited }, outside, '')).status === 403);
  check('it may do all that the first may', (await ask('theme', { theme: 4 }, outside, second.token)).status === 200 && (await state()).theme === 4 && (await ask('devices', null, outside, second.token)).devices?.length === 2); await ask('theme', { theme: 9 });
  const other = (await ask('devices')).devices.find((d) => !d.me); check('and be taken off by it', (await ask('devices/remove', { id: other?.id })).status === 200 && (await ask('state', null, outside, second.token)).status === 401);
  const link = await ask('links', { label: 'سلام', steps: [{ kind: 'message', value: 'سلام از شیراز' }], days: 1, once: true });
  check('a one-tap link says what it does', (await ask('go?c=' + link.code, null, outside, '')).label === 'سلام', JSON.stringify(link));
  check('and does it', (await ask('go', { c: link.code }, outside, '')).status === 200 && await until(async () => (await screen()).text.includes('سلام از شیراز')));
  check('once', (await ask('go', { c: link.code }, outside, '')).status === 404);
  await ask('key', { key: 'ok' });
  // one for everybody, on a host without UDP: no key, and nothing passes that is not locked
  await aside(`const { createRelay } = require(workerData.server); createRelay({ open: true, web: workerData.web }).listen(workerData.port, '0.0.0.0', () => parentPort.postMessage('up'));`,
    { server: path.join(__dirname, '..', 'relay', 'server.js'), web: path.join(__dirname, '..', 'web', 'remote'), port: OPEN });
  const joined = await ask('away', { url: `http://10.0.2.2:${OPEN}`, key: '' }), all = await until(async () => { const { away: a } = await state(); return a.up && a.url.includes(':' + OPEN) && a; }, 15);
  check('a relay for everybody is joined without a key, and the box knows what it is', joined.status === 200 && all.open === true && all.udp === false, JSON.stringify([joined, all]));
  const there = (all.url || '').replace('10.0.2.2', home), lone = await ask('links', { label: 'از لندن', steps: [{ kind: 'message', value: 'قفل‌شده با یک ضربه' }], days: 1, once: true });
  const through = async (p, o) => { const { r, sealed } = await seal.fetch(there, p, { method: o ? 'POST' : 'GET', headers: {}, body: o && JSON.stringify(o), signal: AbortSignal.timeout(30000) }, true); return { sealed, status: r.status, ...(await r.json()) }; };
  const what = await through('go?c=' + lone.code); check('a one-tap link goes locked there', lone.code?.startsWith('5ea1') && what.sealed && what.label === 'از لندن', JSON.stringify(what));
  check('does its one thing', (await through('go', { c: lone.code })).status === 200 && await until(async () => (await screen()).text.includes('قفل‌شده با یک ضربه'))); check('and is over', (await through('go?c=' + lone.code)).status === 401);
  check('in the clear nothing gets through', (await fetch(there + 'api/state')).status === 404 && (await fetch(there + 'api/go?c=' + lone.code)).status === 404);
  // the world outside is not ours to check: said, and no failure
  const meet = await fetch(there + 'api/line', { method: 'POST', body: JSON.stringify({ line: 'kashi' + 'a'.repeat(27), at: ['203.0.113.7:5000'] }) }).then(async (r) => `${r.status} ${(await r.json()).at?.length ?? 0} address`, String); note('without UDP at the relay, a STUN server tells the box how it looks from outside: ' + meet);
  await ask('key', { key: 'ok' }); check('and the relay before it is taken again', (await ask('away', { url: `http://10.0.2.2:${RELAY}`, key: RELAY_KEY })).status === 200 && await until(async () => { const { away: a } = await state(); return a.up && a.url.includes(':' + RELAY) && !a.open && a.udp === true; }, 15), JSON.stringify((await state()).away));

  // ---- looking after it from afar: its news, a stuck app, sleep and wake. A push that arrives needs a real phone; here is what the box lets in
  {
    const { generateKeyPairSync, randomBytes } = require('crypto'), b64 = (b) => b.toString('base64url');
    const greeted = await (await fetch(`http://127.0.0.1:${RELAY}/box/hello`, { method: 'POST', headers: { Authorization: 'Bearer ' + RELAY_KEY, 'X-Box': '0'.repeat(64) }, body: '{}' })).json(), watch = greeted.watch ? 'on' : 'old';
    const c1 = await within(async () => { const c = await care(); return c.watch === watch && c; }, 30) || await care(), s1 = await state();
    check('the box has its news, and none of a start of its own so far', c1.status === 200 && Array.isArray(c1.news) && !c1.news.some((x) => ENDED.test(x.what)) && c1.push === false && c1.up > 60000 && Math.abs(c1.now - Date.now()) < 3600000, JSON.stringify(c1));
    check('it says whether the relay minds it', c1.watch === watch, `${c1.watch}, the relay: ${watch}`);
    check('and what can be done from afar', Number.isInteger(s1.care?.n) && (s1.care.restart === true || forgets) && s1.care.sleep === true && s1.awake === true, JSON.stringify([s1.care, s1.awake]));
    check('nothing of it is for a stranger', (await Promise.all([ask('care', null, BOX, 'x'), ...['care/push', 'care/restart', 'care/close', 'power'].map((p) => ask(p, {}, BOX, 'x'))])).every((r) => r.status === 401));

    const pair = () => { const j = generateKeyPairSync('ec', { namedCurve: 'prime256v1' }).privateKey.export({ format: 'jwk' }), of = (x) => Buffer.from(x, 'base64url'); return { d: j.d, pub: Buffer.concat([Buffer.from([4]), of(j.x), of(j.y)]) }; };
    const mine = pair(), hers = pair(), off = Buffer.from(hers.pub); off[64] ^= 1;
    const right = { endpoint: 'https://fcm.googleapis.com/fcm/send/nobody-has-this-one', p256dh: b64(hers.pub), auth: b64(randomBytes(16)), d: mine.d, pub: b64(mine.pub), sub: 'https://example.com', name: 'خانه', tv: '0a1b2c3d' };
    const wrong = [{ endpoint: 'https://example.com/x' }, { endpoint: right.endpoint.replace('https', 'http') }, { endpoint: `https://10.0.2.2:${RELAY}/x` }, { endpoint: 'https://fcm.googleapis.com@10.0.2.2/x' }], bad = [{ p256dh: b64(off) }, { p256dh: 'AA' }, { d: hers.d }, { auth: 'AA' }, { tv: '../x' }], statuses = async (all) => { const out = []; for (const o of all) out.push((await ask('care/push', { ...right, ...o })).status); return out.join(); };
    const w1 = await statuses(wrong), b1 = await statuses(bad); check('news go to the services of the browsers alone', w1 === '400,400,400,400', w1); check('and to nobody with a bad key', b1 === '400,400,400,400,400', b1);
    // with right keys it is asked for; that service knows no such phone, or the box does not reach it from here
    const nobody = await ask('care/push', right, BOX, token, 40); note('a phone that nobody has: ' + nobody.error);
    check('a phone that its service does not know is not kept', nobody.status === 409 && /[آ-ی]{2}/.test(nobody.error) && (await care()).push === false, JSON.stringify(nobody));
    const log = quiet(() => adb('logcat', '-d')), leaks = ['endpoint', 'p256dh', 'auth', 'd', 'pub'].filter((k) => log.includes(right[k])); check('nothing of its address and keys is in the log', log.length > 1000 && !leaks.length, leaks.join() || 'the log is empty');

    if (standin) {
      adb('install', '-r', standin); await cover(SELF); const runs = await until(() => pidOf(SELF), 10), own = pidOf(PKG), shut = await ask('care/close', { pkg: SELF });
      check('an app is closed from afar', runs && shut.status === 200 && await until(() => !pidOf(SELF), 10), JSON.stringify([runs, shut, pidOf(SELF)])); check('and the TV is at home', await until(() => top().endsWith('.HomeActivity'), 15), top());
      const not = []; for (const pkg of [PKG, launcher, 'com.android.systemui', 'nobody.has.this', 'a.b;reboot', '$(reboot).b', '../x', '']) not.push((await ask('care/close', { pkg })).status);
      check('but not Kashi, the home screen, Android\'s own, or what is no app', not.join() === '409,409,409,409,400,400,400,400' && pidOf(PKG) === own, `${not} ${own} ${pidOf(PKG)}`); quiet(() => adb('uninstall', SELF));
    }

    const sleeps = await ask('power', { on: false }), dark = await until(async () => (await state()).awake === false, 10); check('the TV is put to sleep', sleeps.status === 200 && dark, JSON.stringify(sleeps) + quiet(() => sh('dumpsys power | grep mWakefulness=')));
    const wakes = await ask('power', { on: true }), light = await until(async () => (await state()).awake === true, 10); check('and woken', wakes.status === 200 && light, JSON.stringify(wakes) + quiet(() => sh('dumpsys power | grep mWakefulness=')));
    if (!light) sh('input keyevent WAKEUP'); await kashi(); await ask('key', { key: 'home' });
  }

  // ---- YouTube: what this box says by itself; whether YouTube answers a build machine is no matter of ours
  const yt = await ask('youtube'), persian = (r) => r.status >= 400 && /[آ-ی]{2}/.test(r.error || '');
  check('YouTube\'s page has its answer, with no key and no channel', yt.status === 200 && (await state()).youtube === 2 && yt.key === false && ['channels', 'fresh', 'seen', 'kept'].every((k) => Array.isArray(yt[k]) && !yt[k].length) && yt.busy === false && yt.failed === false, JSON.stringify(yt));
  const search0 = await ask('youtube/search?q=' + encodeURIComponent('باران')); check('a search without a key is sent to the TV', search0.status === 409 && search0.tv === true && persian(search0), JSON.stringify(search0));
  const keys0 = [await ask('youtube/key', { key: 'short' }), await ask('youtube/key', { key: 'a-key-that-nobody-ever-made' }, BOX, token, 40)]; note('a made-up key: ' + keys0[1].error);
  check('a wrong key is not kept, and it is said why', keys0.every(persian) && (await ask('youtube')).key === false, JSON.stringify(keys0));
  const odd = [await ask('youtube/play', { id: '../../etc/x' }), await ask('youtube/play', { id: '' }), await ask('youtube/channels', { id: 'UC/../x', name: 'x', on: true }), await ask('youtube/channel?id=x'), await ask('youtube/keep', { id: 'never-heard', on: true })], odd1 = await ask('youtube/picture?id=..%2F..%2Fshared_prefs');
  check('what is no video and no channel is refused', odd.every(persian) && odd1.status === 404, JSON.stringify([odd, odd1]));
  const told0 = () => quiet(() => sh('logcat -d | grep "START u0" | grep "dat=https://www.youtube.com"')).trim(), play0 = await ask('youtube/play', { id: 'kashi-tests' }), seen0 = (await ask('youtube')).seen.map((v) => v.id).join();
  if (play0.status === 200) { check('a video is opened on the TV by its address, and is the last one seen', await until(told0, 10) && seen0 === 'kashi-tests', `${told0()} ${seen0} ${top()}`); note('it is shown by ' + top()); await sleep(2000);
    check('and can be put by for later', (await ask('youtube/keep', { id: 'kashi-tests', on: true })).status === 200 && (await ask('youtube')).kept[0]?.id === 'kashi-tests' && (await ask('youtube/keep', { id: 'kashi-tests', on: false })).status === 200 && !(await ask('youtube')).kept.length); shot('youtube'); await ask('key', { key: 'home' }); await until(() => top().endsWith('.HomeActivity'), 15); }
  else { check('with no app for it that is said, and it was not seen', persian(play0) && !seen0, JSON.stringify(play0) + seen0); note('no app here opens YouTube: ' + play0.error); }

  // ---- the live TV: a part of Kashi, in a process of its own
  const liveOn = () => top().includes(`${LIVE}.MainActivity`), atHome = () => top().endsWith('.HomeActivity');
  const liveState = () => (/state=(?:PlaybackState \{state=)?(\w+)/.exec(quiet(() => sh('dumpsys media_session')).split('KashiLive').slice(1).join()) || [])[1];      // 3 or PLAYING: there is a picture
  const mine = (await ask('apps')).apps.filter((a) => a.pkg === LIVE);
  check('the live TV is among the apps, once', mine.length === 1 && mine[0].label === 'کاشی لایو', JSON.stringify(mine));
  check('it has its icon', (await ask('icon?pkg=' + LIVE)).bytes > 500);
  const first0 = pidOf(PKG), opened = await ask('open', { pkg: LIVE });
  if (check('it opens', opened.status === 200 && await until(liveOn, 20), JSON.stringify(opened) + ' ' + top())) {
    let read = ''; const full = await until(async () => /کشورها/.test(read = (await screen()).text) && !/در حال آماده‌سازی/.test(read), 25); shot('live');
    check('its channels are there', full, read);
    check('its process is not Kashi\'s', pidOf(PKG + ':live') && pidOf(PKG) === first0, `${first0} ${pidOf(PKG)} ${pidOf(PKG + ':live')}`);
    await until(async () => (await state()).keys, 15);
    const wrote = await ask('text', { text: 'بی بی سی فارسی' });
    check('what the phone writes is looked for in it', wrote.status === 200 && await until(async () => /نتایج جست.?وجو.*بی\u200cبی\u200cسی فارسی/s.test(read = (await screen()).text), 15), JSON.stringify(wrote) + read); shot('live-search');
    check('and Android\'s own keyboard is not over it', !/mInputShown=true/.test(quiet(() => sh('dumpsys input_method'))));
    const typing = focused(`${PKG}/${LIVE}`), wrote1 = await ask('key', { key: 'enter' }); await sleep(800); const after1 = focused(`${PKG}/${LIVE}`);
    check('the phone\'s last key goes to what was found, and opens no keyboard', wrote1.status === 200 && after1 && !/^EditText/.test(after1) && !/دیدن نتایج/.test(read = (await screen()).text) && /بی\u200cبی\u200cسی فارسی/.test(read), `${typing} → ${after1} ${read}`); await until(async () => (await state()).keys, 15);
    await ask('key', { key: 'ok' }); await sleep(12000); shot('live-channel'); note('a channel is on: ' + liveState());
    await ask('key', { key: 'home' }); check('the phone\'s Home key leads out of it', await until(atHome, 15), top());

    // its own page on the phone: from the home screen, and with no key of the remote
    const tv = (p, body) => ask('live/' + p, body, BOX, token, 25), turn = (what) => tv('do', { what }), on = async () => { const s = await tv('now'); return s.channel?.id || s.state; }, BBC = 'BBCPersian.uk', words = encodeURIComponent('بی بی سی فارسی');
    const own = await tv('groups'), fas = await tv('channels?in=fas'), fas2 = await tv('channels?in=fas&from=30'), hits = await tv('channels?q=' + words), at = (fas.channels || []).findIndex((c) => c.id === BBC);
    check('the phone has its groups and countries', own.groups?.length === 22 && own.groups[0].id === '' && ['GB', 'IR'].every((c) => own.countries.includes(c)), JSON.stringify(own));
    check('and its channels, page after page', fas.channels?.length === 30 && fas.more === true && at > 0 && fas2.channels?.length && !fas.channels.some((c) => c.id === fas2.channels[0].id), JSON.stringify(fas));
    const every = []; for (let from = 0, more = true; more && from < 3000; from += 30) { const r = await tv('channels?in=fas&from=' + from); more = r.more; every.push(...(r.channels || [{ id: 'none at ' + from }]).map((c) => c.id)); }
    note(`${every.length} Persian channels`); check('to the last of them, each once', every.length > 60 && new Set(every).size === every.length && !every.some((id) => id.startsWith('none')), every.length + ' ' + every.slice(-3));
    check('a search finds the channel', hits.channels?.[0]?.id === BBC && hits.channels[0].name === 'بی\u200cبی\u200cسی فارسی' && hits.channels[0].country === 'GB', JSON.stringify(hits));
    check('and so does its country', (await tv('channels?in=country:GB&q=' + words)).channels?.[0]?.id === BBC);
    const sharp = await tv('channels?in=sports&q=' + encodeURIComponent('کیفیت بالا')), allSports = await tv('channels?in=sports'); check('those with a sharp picture can be asked for', sharp.channels?.length > 0 && sharp.channels.map((c) => c.id).join() !== allSports.channels.map((c) => c.id).join(), JSON.stringify(sharp).slice(0, 300));
    const logo = await tv('logo?id=' + BBC), shows = await tv('programmes?id=' + BBC); note(`its logo: ${logo.status} ${logo.bytes || ''}, programmes: ${shows.programmes?.length}`); check('a logo comes, or it is said that there is none', [200, 404].includes(logo.status) && Array.isArray(shows.programmes));
    const from0 = Date.now(), chosen = await tv('play', { id: BBC, in: 'fas', q: '' }), is = await tv('now');
    if (check('a channel chosen on the phone comes on over the home screen', chosen.status === 200 && liveOn() && is.open === true && is.channel?.id === BBC && is.source >= 1, `${JSON.stringify(chosen)} ${JSON.stringify(is)} ${top()}`)) {
      note(`after ${Date.now() - from0} ms: ${is.state} ${is.said}, ${is.sources} sources`);
      const next = await turn('next'), n1 = await on(), prev = [await turn('prev'), await turn('prev')], n2 = await on();
      check('the next and the previous one are its neighbours in that list', next.status === 200 && n1 === fas.channels[at + 1].id && prev.every((r) => r.status === 200) && n2 === fas.channels[at - 1].id, `${n1} ${n2} ${JSON.stringify([next, prev])}`);
      const back = await turn('last'); check('and back to the one before', back.status === 200 && await on() === BBC, `${await on()} ${JSON.stringify(back)}`);
      const some = (await tv('channels?q=bbc')).channels.map((c) => c.id), sought = await tv('play', { id: some[8], in: '', q: 'bbc' }), after = await turn('next'), n3 = await on();
      check('after a search the next one is the next found', sought.status === 200 && after.status === 200 && some[9] && n3 === some[9], `${n3} ${JSON.stringify([sought, after, some])}`);
      const l1 = await until(async () => { const w = await nowOn(); return w?.title && w; }, 10), l2 = await ask('now', { do: 'prev', pkg: LIVE }), n4 = await on();
      check('it is what is on now, with the same buttons', l1 && [l1.from, l1.pkg, l1.app, l1.length, l1.can.join()].join('|') === `live|${LIVE}|کاشی لایو|0|toggle,next,prev` && l2.status === 200 && n4 === some[8], `${n4} ${JSON.stringify([l1, l2, some])}`);
      await tv('play', { id: BBC, in: 'fas', q: '' }); const runs = await until(async () => { const s = await tv('now'); return s.state === 'playing' && s; }, 20) || await tv('now'); shot('live-phone'); note(`the picture: ${runs.state} ${runs.said}`);
      const halt = await turn('toggle'), held = await tv('now'); if (runs.state === 'stopped') note('there was nothing to pause'); else check('it is paused', halt.status === 200 && held.state === 'paused' && await until(async () => (await nowOn())?.state === 'paused', 10), JSON.stringify([halt, held, await nowOn()]));
      // of the channels that were on, those with a sound: only one that really played is known to have it
      const heard = await tv('channels?q=' + encodeURIComponent('صدا')); check('a search among the sounds heard here answers, with what was on', Array.isArray(heard.channels) && (runs.state !== 'playing' || heard.channels.some((c) => c.id === BBC)), JSON.stringify(heard));
      check('a favourite of the phone\'s is one on the TV', (await tv('fav', { id: BBC, on: true })).status === 200 && (await tv('now')).channel?.fav === true && (await tv('channels?in=favorites')).channels?.[0]?.id === BBC);
      const over = () => (/mCurrentFocus=Window\{(\w+)/.exec(sh('dumpsys window | grep mCurrentFocus')) || [])[1], picture = over(), rec = await turn('record'), asks1 = await until(() => over() && over() !== picture, 6); shot('live-record');
      const past = await turn('next'); check('its question about recording is on the TV, and gone with the next channel', rec.status === 200 && asks1 && past.status === 200 && await until(() => over() === picture, 6), `${JSON.stringify([rec, past])} ${picture} ${over()}`);
      const stop = await turn('stop'), idle = await tv('now'); check('stop leads back to its list', stop.status === 200 && idle.open === true && idle.state === 'stopped' && idle.channel === null && liveOn() && await until(async () => await nowOn() === null, 10), JSON.stringify([stop, idle, await nowOn()]));
      check('and then there is no next one', (await turn('next')).status === 409); await goesDown('the arrows move in it', `${PKG}/${LIVE}`);
      // what really played here comes first among equals from now on, on the TV and on the phone alike
      const ids = async (p) => ((await tv('channels?' + p)).channels || []).map((c) => c.id), then = await ids('q=bbc'), a1 = await tv('play', { id: then[1], in: '', q: 'bbc' }), a2 = await turn('next'), n5 = await on();
      if (then.join() === some.join()) note('nothing that was watched has moved up in the search');
      check('the same search after some were watched is one list on both', [a1, a2].every((r) => r.status === 200) && then.length === some.length && n5 === then[2], `${n5} ${JSON.stringify([a1, a2, then, some])}`);
      const safeWords = 'خبری با پشتیبان', safe = await ids('q=' + encodeURIComponent(safeWords)), news = await ids('q=' + encodeURIComponent('خبری')), b1 = await tv('play', { id: safe[1], in: '', q: safeWords }), b2 = await turn('next'), n6 = await on();
      check('those with more than one source can be asked for, and the TV has the same ones', safe.length > 2 && safe.join() !== news.join() && [b1, b2].every((r) => r.status === 200) && n6 === safe[2], `${n6} ${JSON.stringify([b1, b2, safe])}`); await turn('stop');
      // a list of the viewer's own, as kashi-live keeps it (Playlist.kt). It is put there by root, which not every emulator lends
      const last = await ids('q=bbc'), mine3 = [1, 2, 3].map((i) => 'm3u:KashiOwnChannelNumber' + i), store = `/data/data/${PKG}/no_backup`, ownDb = store + '/playlist-v1.db', there = '/data/local/tmp/own.db';
      try {
        const file = path.join(shots, 'own.db'); fs.rmSync(file, { force: true });
        execFileSync('python3', ['-c', `import sqlite3, sys
db = sqlite3.connect(sys.argv[1])
db.execute('CREATE TABLE item(id TEXT PRIMARY KEY,name TEXT,category TEXT,guide TEXT,url TEXT,n TEXT,g TEXT)')
for i, id in enumerate(sys.argv[2:]): db.execute('INSERT INTO item VALUES(?,?,?,?,?,?,?)', (id, 'BBC own %d' % (i + 1), '', '', ('http://10.0.2.2:${SITE}/own%d.m3u8' if i == 0 else 'https://example.org/own%d.m3u8') % (i + 1), 'bbcown%d' % (i + 1), ''))
db.commit()`, file, ...mine3]);
        adb('push', file, there); fs.rmSync(file);
        const whose = sh(`su 0 stat -c %u:%g ${store}`), label = /\S*:object_r:\S+/.exec(sh(`su 0 ls -Zd ${store}`))[0];
        sh(`su 0 cp ${there} ${ownDb} && su 0 chown ${whose} ${ownDb} && su 0 chmod 600 ${ownDb} && su 0 chcon ${label} ${ownDb}`);
      } catch (e) { note('no list of one\'s own here: ' + String(e.stderr || e.message).slice(0, 200)); }
      const listed = await ids('in=mine');
      if (listed.join() !== mine3.join()) note('the list of one\'s own is not read here: ' + listed.join());
      else {
        const all = await ids('q=bbc'), rest = await ids('q=bbc&from=30');
        check('a search has one\'s own channels first, and then the others as before', all.join() === [...mine3, ...last].slice(0, 30).join() && rest[0] === last[27], JSON.stringify([all, rest[0], last]));
        const first = await tv('play', { id: last[0], in: '', q: 'bbc' }), m1 = await on(), before = await turn('prev'), m2 = await on();
        check('and the TV\'s own list is the same one', first.status === 200 && m1 === last[0] && before.status === 200 && m2 === mine3[2], `${m1} ${m2} ${JSON.stringify([first, before])}`);
        // its page of one's own channels is there, and one from another list is chosen on the phone
        const o1 = await tv('play', { id: mine3[0], in: 'mine', q: '' }), m3 = await on(), o2 = await turn('stop'), o3 = await tv('play', { id: fas.channels[1].id, in: 'fas', q: '' }), m4 = await on();
        check('after one\'s own list the channel that was chosen comes on, and no other', [o1, o2, o3].every((r) => r.status === 200) && m3 === mine3[0] && m4 === fas.channels[1].id, `${m3} ${m4} ${JSON.stringify([o1, o2, o3])}`);
        // the internet goes away for longer than its quick attempts take, with the Wi-Fi still there, and comes back: nobody presses anything
        await tv('play', { id: mine3[0], in: 'mine', q: '' }); const plays = async () => { const n = await tv('now'); return n.channel?.id === mine3[0] && n.state === 'playing'; };
        if (check('a channel of one\'s own plays', await until(plays, 40), JSON.stringify(await tv('now')))) {
          await sleep(15000); check('and goes on', await plays(), JSON.stringify(await tv('now')));              // only one that has played for ten seconds is waited for that long
          site.gone = true; await sleep(30000); const gone1 = await until(async () => { const n = await tv('now'); return n.state === 'loading' && n.said.includes('خودش دوباره وصل') && n; }, 40), gone2 = await tv('now'); shot('live-away'); check('with no internet it goes on trying, and says so', !!gone1, JSON.stringify([gone1, gone2]));
          site.gone = false; const since1 = Date.now(), back1 = await until(plays, 60); check('and it is there again by itself', back1, JSON.stringify(await tv('now'))); note(`the channel was there ${Date.now() - since1} ms after the internet`);
        }
        site.gone = false; await turn('stop');
      }
      quiet(() => sh(`su 0 rm -f ${ownDb} ${there}`));
      const pages = [await turn('guide'), await turn('settings'), await turn('recordings')]; check('the phone is told that the live TV is open, though it plays nothing', await until(async () => { const s = await state(); return s.front === LIVE && s.now?.from !== 'live'; }, 15), JSON.stringify([(await state()).front, (await state()).now])); check('its own pages open', pages.every((r) => r.status === 200) && await until(() => top().includes('RecordingsActivity'), 10), JSON.stringify(pages) + top());
      check('and a channel comes on over them', (await tv('play', { id: BBC, in: 'favorites', q: '' })).status === 200 && liveOn() && await on() === BBC, top());
    }
    await ask('open', { pkg: LIVE }); await until(liveOn, 15);
    for (let i = 0; i < 6 && !atHome(); i++) { await ask('key', { key: 'back' }); await sleep(1500); }
    check('and so does Back', atHome(), top());
    await ask('open', { pkg: LIVE }); await until(liveOn, 15);
    light.memory('with the live TV open');
    const it = pidOf(PKG + ':live'); quiet(() => sh('am crash ' + it));
    if (await until(() => pidOf(PKG + ':live') !== it, 10)) check('when it falls over, Kashi and the phone\'s line stay', pidOf(PKG) === first0 && (await state()).status === 200, `${first0} ${pidOf(PKG)}`); else note('the live TV could not be brought down here');
    shot('live-fallen'); if (!atHome()) await tap(/^(Close app|بستن برنامه|OK)$/i);
    await ask('key', { key: 'home' }); await until(atHome, 15);
    const pid = pidOf(PKG + ':live'), off = await tv('now'); check('what is on is told without starting it', off.status === 200 && off.open === false && off.state === 'stopped' && off.channel === null && pidOf(PKG + ':live') === pid, `${pid} ${pidOf(PKG + ':live')} ${JSON.stringify(off)}`);
    const liked = await tv('channels?in=favorites'); check('its page on the phone answers after the fall, with the favourite', liked.channels?.some((c) => c.id === BBC && c.fav), JSON.stringify(liked));
    check('and it is taken off again', (await tv('fav', { id: BBC, on: false })).status === 200 && !(await tv('channels?in=favorites')).channels.length);
  }

  // ---- the VPN
  let onTrial = null;                                                                // a server that carries nothing, and the one in use
  check('no config yet is said', (await ask('vpn', { on: true })).status === 409);
  check('a config is taken', (await ask('vpn/import', { text: 'socks://10.0.2.2:11080#آزمایش' })).status === 200);
  await sleep(2500); shot('import');
  check('and asks on the TV', await tap(/^(افزودن|Add)$/), (await screen()).text);
  check('the config is there', await until(async () => (await state()).vpn.config), JSON.stringify((await state()).vpn));
  // ---- writing: IRNetFree's own list has a place to search in
  const list = await seek((d) => d.text === 'سرورها'); await until(async () => (await state()).keys, 15);
  check('a finger works in an app too', list && (await touch(list)).status === 200); await sleep(2500);
  const search = await seek((d) => /EditText/.test(d.class)); await until(async () => (await state()).keys, 15);
  if (check('there is a place to write in', search, (await screen()).text)) {
    await touch(search);
    let f = await until(async () => { const r = await look(0, 0); return r.field && r; }, 15);
    if (!check('the phone is told of it', f, JSON.stringify(f))) note(quiet(() => sh('dumpsys accessibility')).slice(0, 2500));
    shot('field');
    check('what the phone writes is there', (await ask('text', { text: 'سلام دنیا' })).status === 200 && await until(async () => (f = await look(0, 0)).field?.text === 'سلام دنیا', 10), JSON.stringify(f?.field)); shot('written');
    const enter = await ask('key', { key: 'enter' }); check('its last key is pressed', enter.status === 200, JSON.stringify(enter));
    await ask('text', { text: '' });
  }
  await ask('key', { key: 'home' });

  // ---- two languages: the TV's, with the live TV and the VPN in it, and each phone's own
  {
    const FA = /[\u0600-\u06ff]/, english = (p, body) => ask(p + '?lang=en', body), wrong = { url: 'nowhere' }, theirs = (await state()).tiles.map((t) => t.label);
    const said = [await ask('link', wrong), await english('link', wrong)]; check('it begins in Persian, and answers each phone in that phone\'s language', (await state()).lang === 'fa' && FA.test(said[0].error) && said[1].status === 400 && !FA.test(said[1].error), JSON.stringify(said));
    check('a third language is refused', (await ask('language', { lang: 'de' })).status === 400 && (await state()).lang === 'fa');
    const now = await ask('language', { lang: 'en' }); let texts = [], left = [];
    const read = async () => { texts = (await screen()).nodes.map((d) => d.text || d['content-desc']).filter(Boolean); left = texts.filter((t) => FA.test(t) && !theirs.includes(t) && !['کاشی', 'Kashi کاشی', 'فارسی'].includes(t)); return texts.join(' | '); };
    check('the TV is in English at once', now.status === 200 && await until(async () => /Phone remote/.test(await read()), 15) && !left.length, texts.join(' | ')); shot('english-home');
    check('a Persian phone is still answered in Persian', (await state()).lang === 'en' && FA.test((await ask('link', wrong)).error));
    await tap(/^Phone remote$/); check('so is the page that a phone scans, which offers Persian', await until(async () => { const t = await read(); return /فارسی/.test(t) && /Leave Kashi/.test(t); }, 15) && !left.length, texts.join(' | ')); shot('english-pair');
    await tap(/^Leave Kashi$/); check('and the ways out', await until(async () => /Remove Kashi|Uninstall Kashi/.test(await read()), 15) && !left.length, texts.join(' | ')); shot('english-leave');
    await ask('key', { key: 'home' });
    if ((await ask('open', { pkg: LIVE })).status === 200) { check('the live TV goes along', await until(async () => /Countries/.test(await read()) && !/کشورها/.test(texts.join()), 30), texts.join(' | ')); shot('english-live'); await ask('key', { key: 'home' }); }
    await ask('language', { lang: 'fa' }); check('and all of it back', await until(async () => /کنترل با گوشی/.test(await read()) && !/Phone remote/.test(texts.join()), 15), texts.join(' | '));
    if ((await ask('open', { pkg: LIVE })).status === 200) { check('the live TV, too', await until(async () => /کشورها/.test(await read()), 30), texts.join(' | ')); await ask('key', { key: 'home' }); }
  }

  // ---- how much internet it uses: what passed its own line, given to what was on. The box's own store brings its updates (50 MB and more) when it likes,
  // which is internet too and would be counted here with the rest: it is off while this is measured
  const googles = (on) => quiet(() => sh(`pm ${on ? 'enable' : 'disable-user'} --user 0 com.android.vending`)).trim(); note(`the store is off: ${googles(false)}`);
  {
    const how = (await ask('about')).usage; if (!check('it counts what it uses', how && (await state()).usage?.today > 0, JSON.stringify([how, (await state()).usage]))) note(quiet(() => sh('logcat -d -s Kashi | grep usage')).slice(-600));
    await cover(app.pkg); let got = ''; const its = await costs(async () => { got = await bigBy('10.0.2.2', SITE); }); shot('usage-app');
    check('what an app in front brings is that app\'s, past the VPN', Number(got) > BIG.length && about24(its[app.pkg]?.[0]) && !(its[app.pkg][1] > 0), JSON.stringify([got, app.pkg, top(), its]));
    let id = ''; const film24 = await costs(async () => { id = (await ask('films/link', { url: `http://10.0.2.2:${SITE}/big.mkv`, keep: '2d' }, BOX, token, 40)).id; await until(async () => (await film(id)).state === 'ready', 30); });
    check('a film it brings itself is the films\', whatever is in front', about24(film24.films?.[0]) && !(film24[app.pkg]?.[0] > 3), JSON.stringify([id, film24])); if (id) await ask('films/remove', { id });
    let sent = 0; const home = await costs(async () => { while (sent < 24 << 20) sent += (await Promise.all(Array.from({ length: 6 }, () => fetch(LAN + '/previews.webp').then((r) => r.arrayBuffer())))).reduce((a, b) => a + b.byteLength, 0); });
    check('what goes to a phone at home is none', Object.values(home).every(([d, v]) => d + v < 3), JSON.stringify([sent, home]));
    note(`24 MB each (counted by «${how}»): an app ${JSON.stringify(its)}, a film ${JSON.stringify(film24)}, to a phone at home ${JSON.stringify(home)}`);
  }
  sh(`appops set ${PKG} ACTIVATE_VPN allow`);
  if (!await onPhone(`return distant.up`)) note('the line from another country was gone before the VPN, and is opened anew: ' + await fromAfar(outside, print));
  if (byLine && !await onPhone(`return line.up`)) note('the line at home was gone before the VPN, and is opened anew: ' + await openLine(print));
  await ask('vpn', { on: true });
  const up = await until(async () => (await state()).vpn.state === 'connected', 60);
  check('the VPN connects', up, JSON.stringify((await state()).vpn));
  if (up) {
    const got = () => shLater(`printf 'GET / HTTP/1.0\\r\\nHost: kashi.test\\r\\n\\r\\n' | toybox nc -w 5 203.0.113.9 80`);
    check("another app's traffic goes through it", await until(async () => (await got()).includes('hello from kashi.test'), 15), reached.slice(-5).join());
    let big = ''; await cover(app.pkg); const byIt = await costs(async () => { big = await bigBy('198.51.100.7', 80); }, true);
    check('and is counted as that, once', Number(big) > BIG.length && about24(byIt[app.pkg]?.[1]) && Object.values(byIt).reduce((a, [d, v]) => a + d + v, 0) < 31, JSON.stringify([big, byIt])); note(`24 MB by the VPN: ${JSON.stringify(byIt)}`); googles(true);
    await ask('key', { key: 'home' }); await until(atHome, 15);
    // Kashi's own traffic stays outside of the tunnel, and the live TV is a part of Kashi: it goes in by the VPN's own door
    const catalog = execFileSync('unzip', ['-p', apk, 'assets/catalog.db'], { maxBuffer: 64e6 }).toString('latin1'), ofLive = () => reached.filter((h) => /[a-z]/i.test(h) && catalog.includes(`://${h}`));
    check('no channel was asked for by it before', ofLive().length === 0, ofLive().join());
    await sleep(3000); await ask('open', { pkg: LIVE }); await until(liveOn, 20); await until(async () => (await state()).keys, 15); await sleep(3000);
    await ask('text', { text: 'بی بی سی فارسی' }); await sleep(2500); await goesDown('the arrows move there beside the VPN too', `${PKG}/${LIVE}`); await ask('key', { key: 'ok' });
    check('a channel of the live TV goes through the VPN', await until(() => ofLive().length, 30), 'reached: ' + [...new Set(reached)].slice(-25).join()); note('by the VPN: ' + [...new Set(ofLive())].join());
    // no picture can come out of this far end: with one the channel would have gone past the VPN, as Android does by itself where a proxy does not get through
    let past = ''; for (let i = 0; i < 5; i++) { await sleep(2000); past = liveState(); if (/^(3|PLAYING)$/.test(past)) break; } shot('live-vpn');
    check('and not past it where the VPN does not get through', !/^(3|PLAYING)$/.test(past), past);
    await ask('key', { key: 'home' }); await until(atHome, 15);
    let ok = 0; for (let i = 0; i < 20; i++) if ((await ask('state', null, LAN).catch(() => ({}))).status === 200) ok++;
    check('the phone keeps its connection while the VPN is on', ok === 20, ok + ' of 20');
    const lives = await onPhone(`return distant.up && (await distant.call('api/state', { headers: { Authorization: 'Bearer ${token}' }, signal: AbortSignal.timeout(20000) })).status`); check('the line from another country outlives the VPN\'s start', lives === 200, lives);
    const beside = await fromAfar(outside, print); check('and a new one opens beside the VPN', beside.startsWith('200 403 '), beside);
    if (byLine) {
      const same = await onPhone(`if (!line.up) return 'gone'; for (let i = 0; i < 20; i++) if ((await ask('state')).vpn.state !== 'connected') return 'no answer'; return 'ok'`);
      check('the app\'s line outlives the VPN\'s start', same === 'ok', same);
      const ms = await openLine(print); check('and a new one opens beside the VPN', typeof ms === 'number', ms);
    }
    check('so does a phone in another city', (await ask('state', null, outside)).status === 200);

    // ---- its servers: added, measured and changed by a phone, with nobody at the TV
    const told = [], vpn = async (what = '', body) => { const a = await ask('vpn' + (what && '/' + what), body); told.push(a); return a; }, now = async () => JSON.stringify([await vpn(), await vpn('servers')]);
    const lines = async () => [await onPhone(`return distant.up && (await distant.call('api/state', { headers: { Authorization: 'Bearer ${token}' }, signal: AbortSignal.timeout(20000) })).status`), byLine ? await onPhone(`return line.up && !!(await ask('state')).vpn`) : true];
    const added = await vpn('add', { text: 'socks://10.0.2.2:11081#دومی\nsocks://10.0.2.2:11082' }); shot('server-added');
    const asked = (await screen()).text; check('a phone adds servers, and nothing is asked on the TV', added.status === 200 && added.added === 2 && !/افزودن|Add/.test(asked) && atHome(), JSON.stringify(added) + asked);
    const list = (await vpn('servers')).servers || [], [first, second, dead] = list;
    if (check('one without a name is not called by its address', list.length === 3 && second.name === 'دومی' && dead.name === 'سرور ۳', JSON.stringify(list))) {
    check('what is there already is not added again', (await vpn('add', { text: 'socks://10.0.2.2:11081#دومی' })).added === 0); check('and none of them took the place of the one in use', (await vpn()).chosen?.id === first.id, await now());
    const starred = [await vpn('fav', { id: second.id, on: true }), await vpn('name', { id: dead.id, name: 'خراب' }), await vpn('name', { id: second.id, name: 'socks://10.0.2.2:11081' })], after = (await vpn('servers')).servers;
    check('one gets a star, and one a name of the family\'s own, which is no address', starred.map((r) => r.status).join() === '200,200,409' && after.map((x) => x.fav).join() === 'false,true,false' && after[2].name === 'خراب' && after[1].name === 'دومی', JSON.stringify(starred) + JSON.stringify(after));
    const sub = await vpn('add', { text: 'http://10.0.2.2:8795/sub?key=secret#خانه' }), own = await until(async () => { const l = await vpn('servers'); return !(await vpn()).busy && l.subs[0]?.count === 2 && l; }, 30);
    check('a subscription brings its servers', sub.sub && own && own.subs[0].name === 'خانه' && own.subs[0].used === 3 && own.subs[0].total === 1000 && own.subs[0].until === 19e11 && own.servers.filter((x) => x.sub === sub.sub).length === 2, JSON.stringify(sub) + await now());
    check('and goes with them', (await vpn('remove', { sub: sub.sub })).status === 200 && (await vpn('servers')).servers.length === 3, await now());
    // whether anything goes through is asked of a real address: without it no server could be told from a dead one here
    const real = await fetch(`https://${REAL}/generate_204`, { signal: AbortSignal.timeout(10000) }).then((r) => r.status === 204, () => false);
    if (!real) note(`${REAL} cannot be reached from this machine: a trial and a measuring are NOT checked`);
    else {
      check('it says that something goes through', await until(async () => (await vpn()).works === true, 40), await now());
      const t0 = Date.now(), going = await vpn('fastest', {}); check('the measuring is told as it goes', going.status === 200 && (await vpn()).finding?.of === 3, await now());
      const best = await until(async () => { const v = await vpn(); return !v.finding && !v.trying && v.state === 'connected' && v; }, 100), ms = Object.fromEntries(((await vpn('servers')).servers || []).map((x) => [x.id, x.ms]));
      check('it finds one that is alive', best && [first.id, second.id].includes(best.chosen.id) && ms[first.id] >= 0 && ms[second.id] >= 0 && ms[dead.id] === -1, JSON.stringify(ms) + await now()); note(`the fastest was found in ${Date.now() - t0} ms: ${best?.said}`);
      check('and the phones\' lines are still there', String(await lines()) === '200,true', String(await lines()));
      const other = best?.chosen.id === first.id ? second : first, went = await vpn('choose', { id: other.id }), there = await until(async () => { const v = await vpn(); return !v.trying && v.chosen?.id === other.id && v.state === 'connected' && v; }, 40);
      check('another one is taken', went.status === 200 && there?.works === true && there.up > 0, JSON.stringify(went) + await now());
      check('and the one before it is remembered', !best || there?.last?.id === best.chosen.id, JSON.stringify(there?.last));
      const only = await vpn('measure', { of: [other.id, dead.id] }), of2 = (await vpn()).finding, over = await until(async () => { const v = await vpn(); return !v.finding && v; }, 60);
      check('some of them are measured, and nothing is changed by it', only.status === 200 && of2?.of === 2 && of2.only && over?.chosen.id === other.id && !over.trying && over.said, JSON.stringify([only, of2, over]));
      check('the one in use is not taken away', (await vpn('remove', { id: other.id })).status === 409);
      const t1 = Date.now(), tried = await vpn('choose', { id: dead.id }), v1 = await vpn(); check('a dead one is tried', tried.status === 200 && v1.trying?.id === dead.id && v1.trying.left > 20, JSON.stringify([tried, v1]));
      const back = await until(async () => { const v = await vpn(); return !v.trying && v.chosen?.id === other.id && v.state === 'connected' && v; }, 55), took = Date.now() - t1;
      check('and the box is back on the one before by itself', back && took < 50000 && /جواب نداد/.test(back.said), `${took} ms ` + await now()); note(`back in ${took} ms: ${back?.said}`);
      check('something goes through it again', await until(async () => (await vpn()).works === true, 25), await now());
      check('the phones\' lines outlived all of it', String(await lines()) === '200,true', String(await lines()));
      if (sdk === 34) {                                                              // two minutes and more: on one of them alone
        const t2 = Date.now(); check('the box may look for another one by itself', (await vpn('self', { on: true })).status === 200 && (await vpn()).self === true);
        broken.add(other.id === first.id ? 11080 : 11081);
        const moved = await until(async () => { const v = await vpn(); return v.chosen?.id !== other.id && !v.trying && !v.finding && v.state === 'connected' && v; }, 260);
        check('and does where the one in use dies, with nobody there', moved?.chosen.id === best.chosen.id, await now()); note(`it went on to another server after ${Math.round((Date.now() - t2) / 1000)} seconds`);
        broken.clear(); await vpn('self', { on: false }); await vpn('choose', { id: other.id }); check('and back at a word', await until(async () => { const v = await vpn(); return v.chosen?.id === other.id && !v.trying && v.works === true; }, 45), await now());
      }
      onTrial = { dead: dead.id, good: other.id };
    }
    }
    told.push((await state()).vpn); const leak = told.map((a) => JSON.stringify(a, (k, v) => k === 'up' || k === 'n' ? undefined : v)).find((a) => /10\.0\.2\.2|:1108\d|:8795|socks|secret|:\/\//.test(a));   // a time may look like a port
    check('no answer says where a server is', !leak, leak);
  }

  // ---- a phone says yes to the newer version. What is published has another key than this one, so Android does not take it: all but the last step
  await kashi(); const yes = await ask('update', {}, BOX, token, 40), going = (await state()).update; shot('newer-going');
  check('a yes is taken, and it is on its way', yes.status === 200 && going.own === 'going', JSON.stringify([yes, going]));
  const seen2 = await within(async () => { const t = (await screen()).text; return t.includes('به‌روز می‌شود') && t; }, 8); note('the TV while it comes: ' + (seen2 || 'it was too quick to be seen'));
  const end2 = await until(async () => { const s = await state(); return s.update.own === 'stopped' && s; }, 240); note('and then: ' + end2?.install); shot('newer-refused');
  check('one that is not taken says why', end2 && /امضای دیگری|برای این باکس نیست/.test(end2.install), JSON.stringify([(await state()).update, (await state()).install]));
  check('the TV has its tiles, as it was said «بعداً» before', await until(async () => (await screen()).text.includes('کنترل با گوشی'), 10));

  // ---- an app from the phone: Kashi itself, which is also how it is brought up to date
  const updated = () => (sh(`dumpsys package ${PKG}`).match(/lastUpdateTime=(.*)/) || [])[1], was = updated();
  const sent = await ask('install/file', fs.readFileSync(apk), LAN, token, 120);
  check('an APK is taken', sent.status === 200, JSON.stringify(sent));
  // by the box's own ADB nothing is asked on the TV; without it Android 11 and older ask
  const alone = await until(() => updated() !== was, 90);
  if (!alone) { shot('install'); note('it asks: ' + (await screen()).text.slice(0, 200)); await tap(/^(install|update)$/i); }
  check('it is installed, and nothing is asked', alone, JSON.stringify((await state().catch(() => ({}))).install) + ' ' + quiet(() => sh('logcat -d -s Installer ShellKeys').slice(-400)));
  check('and Kashi is back by itself', await until(async () => (await state()).status === 200, 60));
  check('with its VPN', await until(async () => (await state()).vpn.state === 'connected', 60), JSON.stringify((await state()).vpn));
  fs.writeFileSync(path.join(shots, `${NAME}-log-1.txt`), quiet(() => adb('logcat', '-d', '-t', '6000', '*:I')));

  // ---- a power cut, on a box whose own launcher is the home screen; only the key service may open Kashi
  check('a phone can switch themes', (await ask('theme', { theme: 8 })).status === 200);
  await itsOwnHome(); if (sdk >= 29) sh(`appops set ${PKG} SYSTEM_ALERT_WINDOW deny`);
  // two of its permissions are gone, as some boxes lose them. Kashi does not touch that while it runs, and what is off for a minute it forgets (AccessTest): this one is quicker
  await keyService(false); if (hears) sh(`cmd notification disallow_listener ${PKG}/${PKG}.NowListener`); await sleep(25000);
  check('what is turned off while it runs stays off', !await may('keys') && !await may('now'), JSON.stringify(await access()));
  if (onTrial) { const on = await ask('vpn/choose', { id: onTrial.dead }); check('the power goes while a dead server is on trial', on.status === 200 && (await ask('vpn')).trying?.id === onTrial.dead, JSON.stringify(on)); }
  const used1 = await spent(), all1 = Object.values(used1).reduce((a, [d, v]) => a + d + v, 0), card = sh('cat /proc/net/dev').split('\n').map((l) => l.trim().split(/[:\s]+/)).filter((w) => /^(wlan|eth)\d/.test(w[0])).reduce((a, w) => a + Number(w[1]) + Number(w[9]), 0) / 1048576;
  check('no more in all than its own line has carried', all1 > 70 && all1 <= card + 1, JSON.stringify([used1, card])); note(`${Math.round(all1)} MB in all, of ${Math.round(card)} MB its line has carried: ${JSON.stringify(used1, (k, v) => typeof v === 'number' ? Math.round(v * 10) / 10 : v)}`);
  const cut = await care(), n0 = (await state()).care.n; check('an update of Kashi is no news', cut.news && !cut.news.some((x) => ENDED.test(x.what)), JSON.stringify(cut));
  // Kashi Film, where it is built in: there for nobody until it has an address. One is put there by root, as a phone's would be: no server of ours has a certificate this emulator trusts
  const VOD = 'ir.kashi.vod', AT = 'https://films.kashi.test', hasFilm = async () => (await ask('apps')).apps.some((a) => a.pkg === VOD); let filmAt = false;
  if ((await state()).vod) {
    const s = await state(), shut = await ask('open', { pkg: VOD }); check('without an address Kashi Film is there for nobody', s.vod.url === '' && s.parts.film && !await hasFilm() && !s.tiles.some((t) => t.target === VOD) && shut.status === 409, JSON.stringify([s.vod, s.parts, shut]));
    const no = [await ask('vod', { url: 'http://films.kashi.test' }), await ask('vod', { url: `https://10.0.2.2:${SITE}` }, BOX, token, 40), await ask('vod', { url: AT }, BOX, null)];
    check('an address that is none, or leads to no such server, is refused with its reason, and a stranger\'s too', no[0].status === 409 && persian(no[0]) && no[1].status === 409 && persian(no[1]) && no[2].status === 401 && (await state()).vod.url === '', JSON.stringify(no));
    try {
      const own = `/data/data/${PKG}/shared_prefs`, there = '/data/local/tmp/film.xml', file = path.join(shots, 'film.xml');
      fs.writeFileSync(file, `<?xml version='1.0' encoding='utf-8' standalone='yes' ?>\n<map>\n    <string name="url">${AT}</string>\n</map>\n`); adb('push', file, there); fs.rmSync(file);
      const whose = sh(`su 0 stat -c %u:%g ${own}`), label = /\S*:object_r:\S+/.exec(sh(`su 0 ls -Zd ${own}`))[0];
      sh(`su 0 cp ${there} ${own}/film.xml && su 0 chown ${whose} ${own}/film.xml && su 0 chmod 660 ${own}/film.xml && su 0 chcon ${label} ${own}/film.xml && su 0 rm -f ${there}`); filmAt = true;
    } catch (e) { note('no address of Kashi Film is put there: ' + String(e.stderr || e.message).slice(0, 200)); }
  } else note('this Kashi is made without Kashi Film');
  await restart();
  check('after a restart the box answers by itself', await until(async () => (await state()).status === 200, 90));
  // its last sign of life is up to a minute old by then, and it was away for as long as the start took
  const dark = await happened('dark'); check('it knows that its power was gone, since when and for how long', dark && dark.by === '' && Math.abs(dark.at - cut.now) < 90000 && dark.ms > 0 && dark.ms < 400000 && (await state()).care.n !== n0, JSON.stringify([cut.now, (await care()).news]));
  check('the chosen theme survived the restart', (await state()).theme === 8);
  const used2 = await spent(); check('and what it has used so far', used1.films?.[0] > 23 && used2.films?.[0] >= used1.films[0] - .1 && used2[app.pkg]?.[1] >= used1[app.pkg]?.[1] - .1, JSON.stringify([used1, used2]));
  const news = await until(async () => { const u = (await state()).update; return u.latest && u; }, 90); check('«بعداً» is good over a restart', news && news.ask === false, JSON.stringify((await state()).update));
  check('Kashi is in front, by its key service alone', await until(() => top().startsWith(PKG), 60), top());
  check('which was gone before it, and is back', await until(async () => (await state()).keys, 40));
  const began1 = await started(); inTime(began1);
  check('and it knows how that start went', began1.by === 'BOOT_COMPLETED' && began1.booted === began1.told && began1.came > 0 && (sdk < 29 ? /^(keys|free)$/ : /^keys$/).test(began1.way), JSON.stringify([began1, (await state()).start]));
  if (sdk >= 29) sh(`appops set ${PKG} SYSTEM_ALERT_WINDOW allow`);
  site.fast = true; const whole = await until(async () => { const f = await film(slow.id); return f.state === 'ready' && f; }, 60); check('the film that was on its way is brought to its end', whole && whole.size === FILM.length, JSON.stringify([await film(slow.id), site.asked.slice(-4)]));
  check('where the films were left is still known', (await film(sent1.id)).seen === true, JSON.stringify(await films()));
  check('the VPN comes back by itself', await until(async () => (await state()).vpn.state === 'connected', 120), JSON.stringify((await state()).vpn));
  if (onTrial) { const v = await ask('vpn'); check('on the server from before the trial', v.chosen?.id === onTrial.good && !v.trying, JSON.stringify(v)); }
  check('the relay comes back by itself', await until(async () => (await ask('state', null, outside)).status === 200, 60));
  if (byLine) {
    // an emulator that has started again may keep its network card from this runner, which is not the box's doing
    const reach = await within(async () => (await fetch(LAN + '/', { signal: AbortSignal.timeout(3000) })).ok, 8);
    let ms = null; for (let i = 0; i < 3 && typeof ms !== 'number'; i++) ms = await openLine(print);
    const now = (await state()).app; check('its certificate is the same', now.here?.endsWith(print), JSON.stringify(now));
    if (reach) check('the app finds it again', typeof ms === 'number', ms); else note('after the restart its network card cannot be reached from here; the line: ' + ms);
  }
  await sleep(1500); shot('after-restart');

  if (filmAt) {
    check('Kashi Film is there again after the power cut', (await state()).vod.url === AT && await hasFilm() && (await ask('icon?pkg=' + VOD)).bytes > 500, JSON.stringify([(await state()).vod, (await ask('apps')).apps.map((a) => a.pkg)]));
    const own = pidOf(PKG), on = await ask('open', { pkg: VOD }), came = await until(() => top().includes(VOD + '.MainActivity'), 20); let read = ''; await until(async () => /کد/.test(read = (await screen()).text), 15); shot('film-app');
    check('it opens, and asks for the code of an account', on.status === 200 && came && /کد/.test(read), JSON.stringify(on) + top() + read.slice(0, 300)); check('the phone is told that it is on', await until(async () => (await state()).front === VOD, 15), (await state()).front);
    await ask('key', { key: 'home' }); check('and Home leads out of it', await until(() => top().endsWith('.HomeActivity'), 15), top());
    const away = await ask('vod', { url: '' }, BOX, token, 40), shut = await ask('open', { pkg: VOD }); check('taken away, nothing of it is left, and Kashi runs on', away.status === 200 && (await state()).vod.url === '' && !await hasFilm() && shut.status === 409 && !pidOf(PKG + ':film') && pidOf(PKG) === own, JSON.stringify([away, shut, pidOf(PKG + ':film'), own, pidOf(PKG)]));
    const left = quiet(() => sh(`su 0 cat /data/data/${PKG}/shared_prefs/vod_store.xml`)); check('its address and its account least of all', !left.includes('films.kashi.test') && !/name="(token|user|device)"/.test(left), left);
  }

  // ---- the backup: by one of another box this one becomes that, and by its own it is itself again
  {
    const crypto = require('crypto'), { lock, unlock, pack, unpack } = require('../sim/backup.js'), OTHERS = '0123456789012345', tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'kashi-backup-'));
    const hour = String((new Date().getUTCHours() + 9) % 24).padStart(2, '0'); await ask('reminders', { reminders: [{ text: 'قرص صبح', time: hour + ':44' }] });
    const whole = async () => { const s = await state(); return JSON.stringify([s.theme, s.tiles.map((t) => [t.kind, t.label, t.target]), (await ask('reminders')).reminders.map((r) => [r.text, r.time]), ((await ask('vpn/servers')).servers || []).map((x) => x.name).sort(), (await ask('vpn')).chosen?.name, s.away.url]); };
    const names = async () => ((await ask('devices')).devices || []).map((d) => d.name).join(), ours = () => sh('ps -A -o PID,NAME').split('\n').filter((l) => l.trim().split(/\s+/)[1]?.startsWith(PKG)).map((l) => l.trim().split(/\s+/)[0]);
    const was = await whole(), phones = await names();
    const t0 = Date.now(), made = await ask('backup/make', { photos: false }, BOX, token, 90); check('a backup is made', made.status === 200 && /^kashi-14\d\d-\d\d-\d\d\.kashi$/.test(made.name) && /^\d{16}$/.test(made.code) && made.size > 1000, JSON.stringify({ ...made, code: '' })); note(`the backup: ${made.size} bytes in ${Date.now() - t0} ms`);
    let own = Buffer.alloc(0); while (own.length < made.size) { const r = await fetch(`${BOX}/api/backup/take?at=${own.length}`, { headers: { Authorization: 'Bearer ' + token }, signal: AbortSignal.timeout(20000) }), b = Buffer.from(await r.arrayBuffer()); if (r.status !== 200 || !b.length) break; own = Buffer.concat([own, b]); }
    const { what, files } = unpack(unlock(made.code, own)), secret = what.prefs.kashi.secret[1];
    check('it is locked, and opens by its code', own.length === made.size && !own.includes('prefs') && files.some(([name]) => name === 'link.pem'), `${own.length} of ${made.size}`);
    check('nor what happened to this box, and who is told', !what.prefs.care); check('no Wi-Fi and no ADB key is in it', !what.prefs.wifi && files.every(([name]) => /^(link\.pem|playlist-v1\.db)$/.test(name)), Object.keys(what.prefs).join() + ' ' + files.map(([name]) => name).join()); note('in it: ' + Object.keys(what.prefs).sort().join(', '));

    // another box's: a certificate and a name at the relay of its own, and nobody's phone
    execFileSync('openssl', ['req', '-x509', '-newkey', 'ec', '-pkeyopt', 'ec_paramgen_curve:prime256v1', '-nodes', '-days', '3650', '-subj', '/CN=kashi', '-keyout', path.join(tmp, 'key'), '-out', path.join(tmp, 'cert')], { stdio: 'ignore' });
    const cert = fs.readFileSync(path.join(tmp, 'cert')), print2 = new crypto.X509Certificate(cert).fingerprint256.replace(/:/g, '').toLowerCase(), secret2 = crypto.randomBytes(32).toString('hex');
    const kashi2 = { ...what.prefs.kashi, theme: ['i', '2'], secret: ['s', secret2], tiles: ['s', '[]'], reminders: ['s', '[]'], devices: ['s', '[]'] };
    const theirs = lock(OTHERS, pack({ ...what, prefs: { ...what.prefs, kashi: kashi2 } }, files.map(([name, b]) => [name, name === 'link.pem' ? Buffer.concat([cert, fs.readFileSync(path.join(tmp, 'key'))]) : b]))); fs.rmSync(tmp, { recursive: true, force: true });
    const bring = async (file, as) => { const n = await ask('backup/new', { size: file.length }, BOX, as); for (let at = 0; n.status === 200 && at < file.length; at += 200000) { const p = await ask('backup/piece?at=' + at, file.subarray(at, at + 200000), BOX, as); if (p.status !== 200) return p; } return n; };
    /** Puts it in place of everything; [what the box said to it, whether it came back]. */
    const become = async (as) => { const before = ours(), said = await ask('backup/restore', {}, BOX, as), t = Date.now(); await sleep(8000); const up = await until(async () => (await ask('state', null, BOX, as)).status === 200, 90); note(`the box was back after ${Date.now() - t} ms`); return [said, up && !ours().some((p) => before.includes(p))]; };
    check('it comes to the box', (await bring(theirs, token)).status === 200); const t1 = Date.now(), wrong = await ask('backup/open', { code: '1111 1111 1111 1111' }, BOX, token, 60); check('a wrong code opens nothing', wrong.status === 409 && /این کد به این فایل نمی‌خورد/.test(wrong.error), JSON.stringify(wrong)); note(`one code is tried in ${Date.now() - t1} ms`);
    const seen = await ask('backup/open', { code: '۰۱۲۳ ۴۵۶۷ ۸۹۰۱ ۲۳۴۵' }, BOX, token, 60); check('by its code it says what is in it, and changes nothing', seen.status === 200 && seen.print === print2 && seen.phones.length === 0 && seen.tiles === 0 && await whole() === was, JSON.stringify({ ...seen, away: '' }));
    const [said, up] = await become(token); check('it takes the place of everything, and every process of Kashi is a new one', said.status === 200 && said.print === print2 && up, JSON.stringify(said));
    const s2 = await until(async () => { const s = await state(); return s.app?.here && s; }, 20) || await state(); check('it is the other box now', s2.theme === 2 && s2.app?.here?.endsWith(print2) && s2.away.url !== JSON.parse(was).pop() && !(await ask('reminders')).reminders.length, JSON.stringify([s2.theme, s2.app?.here?.endsWith(print2)]));
    check('the phone that asked is in, though that box did not know it', await names() === 'صدرا', await names()); check('Kashi is in front by itself', await until(() => top().startsWith(PKG), 60), top()); shot('another-box');

    // and back, asked for by a phone that is not in it
    const { code: invited } = await ask('invite', {}), late = await ask('pair', { code: invited, name: 'تازه' }, BOX, '');
    check('its own comes to it', late.status === 200 && (await bring(own, late.token)).status === 200); const seen2 = await ask('backup/open', { code: made.code }, BOX, late.token, 60); check('and is the one it made', seen2.print === print && seen2.phones.join() === phones && seen2.tiles === JSON.parse(was)[1].length && seen2.servers === JSON.parse(was)[3].length && seen2.reminders === 1, JSON.stringify({ ...seen2, away: '' }));
    const [said2, up2] = await become(late.token); check('by it the box is itself again', said2.print === print && up2 && await within(async () => await whole() === was, 30), `${JSON.stringify(said2)} ${(await whole()).slice(0, 300)}`);
    check('its phones are in without a scan, and the one that asked', (await state()).status === 200 && await names() === phones + ',تازه', await names()); check('Kashi is in front again', await until(() => top().startsWith(PKG), 60), top());
    check('and its VPN is up', await until(async () => (await state()).vpn.state === 'connected', 120), JSON.stringify((await state()).vpn)); check('and it is at the relay by its old name', await until(async () => (await ask('state', null, outside)).status === 200, 60));
    if (byLine) { const ms = await within(async () => { const m = await openLine(print); return typeof m === 'number' && m; }, 40), reach = await within(async () => (await fetch(LAN + '/', { signal: AbortSignal.timeout(3000) })).ok, 8); if (reach) check('the app finds it by its old certificate', ms, String(ms)); else note('its network card cannot be reached from here; the line: ' + ms); }
    const log = quiet(() => adb('logcat', '-b', 'main,system,crash', '-d')), told = { code: made.code, 'code in fours': made.code.replace(/(\d{4})(?=\d)/g, '$1 '), "another box's code": OTHERS, secret, "another box's secret": secret2, 'a phone\'s key': token, 'the relay\'s key': RELAY_KEY, 'a certificate\'s key': 'PRIVATE KEY' };
    const ends = (await care()).news.filter((x) => ENDED.test(x.what)); check('it still knows its own news, and to become another was none', ends.length === 1 && ends[0].what === 'dark', JSON.stringify(ends));
    const leaks = Object.keys(told).filter((k) => log.includes(told[k])); check('no code and no key is in the log', log.length > 1000 && !leaks.length, leaks.join() || 'the log is empty'); shot('itself-again');
  }
  }

  if (PART !== '1') {
  // ---- how heavy it is on the box
  await light.all(app.pkg).catch((e) => note('light: ' + e.stack));

  // ---- the family's own voices and pictures, as phones record them: they play by themselves, and stay until «دیدم»
  const voiceOf = async (id) => ((await ask('voice')).messages || []).find((v) => v.id === id) || {};
  const speak = async (file, kind, seconds) => {
    const body = fs.readFileSync(path.join(__dirname, file)), v = await ask('voice/new', { kind, size: body.length, seconds }); let at = v.got;
    while (v.id && at < body.length) { const r = await ask(`voice/piece?id=${v.id}&at=${at}`, body.subarray(at, at + 30000)); if (!(r.got > at)) return JSON.stringify(r); at = r.got; }
    return v.id || JSON.stringify(v);
  };
  const heard = (what) => within(() => new RegExp(`state:started[^\\n]*CONTENT_TYPE_${what}`).test(sh('dumpsys audio')), 15), becomes = (id, what, seconds = 15) => within(async () => (await voiceOf(id)).state === what, seconds), AGAIN = 'دوباره پخش کن';
  check('a phone is told of the messages', Number.isInteger((await state()).voice)); await cover(app.pkg);
  const v1 = await speak('voice.webm', 'sound', 6); check('a voice from a phone comes over another app', await becomes(v1, 'there') && await until(() => top().startsWith(PKG), 5), v1 + top() + JSON.stringify(await voiceOf(v1)));
  check('and is heard by itself', await heard('SPEECH'), quiet(() => sh('dumpsys audio | grep -A12 PlaybackActivityMonitor'))); shot('voice');
  check('after it one may hear it again', await says(AGAIN, 20)); shot('voice-after'); const s1 = await voiceOf(v1); check('its phone sees that it is there and not seen yet', s1.state === 'there' && s1.shown > 0 && s1.seen === 0, JSON.stringify(s1));
  await ask('key', { key: 'ok' }); check('OK goes back to that app', await until(() => top().startsWith(app.pkg)), top()); const s2 = await voiceOf(v1); check('and its phone sees when it was seen', s2.state === 'seen' && s2.seen >= s2.shown, JSON.stringify(s2));
  // an iPhone's voice, and a video behind it
  const v2 = await speak('voice.mp4', 'sound', 6), v3 = await speak('voice-video.mp4', 'video', 5); check('of two the first comes, and the other waits', await becomes(v2, 'there') && (await voiceOf(v3)).state === 'waiting', JSON.stringify(await ask('voice')));
  check('it is played to its end', await says(AGAIN, 25), JSON.stringify(await voiceOf(v2))); await ask('key', { key: 'ok' }); check('the video follows at once', await becomes(v3, 'there', 6) && top().startsWith(PKG) && (await voiceOf(v2)).state === 'seen', top() + JSON.stringify(await ask('voice')));
  const seen3 = await heard('MOVIE'); shot('voice-video'); check('and plays', seen3, quiet(() => sh('dumpsys audio | grep -A12 PlaybackActivityMonitor'))); check('to its end', await says(AGAIN, 20), JSON.stringify(await voiceOf(v3)));
  await ask('key', { key: 'ok' }); check('after the last one the app is there again', await until(() => top().startsWith(app.pkg)) && (await voiceOf(v3)).state === 'seen', top());
  await ask('key', { key: 'home' }); await says('کنترل با گوشی', 10);           // one that comes before the TV is there goes back to the app it came over
  const v4 = await speak('voice-video.webm', 'video', 5); check('an Android phone\'s video plays, too', await becomes(v4, 'there') && await says(AGAIN, 25), JSON.stringify(await voiceOf(v4)));
  check('one that is there may be taken back', (await ask('voice/remove', { id: v4 })).status === 200 && await says('کنترل با گوشی', 10) && !(await voiceOf(v4)).id, JSON.stringify(await ask('voice')));
  check('what is no message is refused', (await ask('voice/again', { id: v4 })).status === 409 && (await ask('voice', null, BOX, 'x')).status === 401 && (await ask('voice/new', { kind: 'film', size: 5 })).status === 400);

  // ---- a written one is kept like them, on a TV that somebody had turned off the sound of; and its sender is asked to call
  const loud = async () => (await state()).volume, quietly = async () => { for (let i = 0; i < 40 && (await loud()).level > 1; i++) await ask('key', { key: 'voldown' }); };
  await quietly(); const low = await loud(); await cover(app.pkg);
  const t1 = (await ask('voice/new', { kind: 'text', text: 'شام خوردی؟' })).id; check('a written message comes in the same way', t1 && await becomes(t1, 'there') && await says('شام خوردی؟', 10), JSON.stringify(await ask('voice'))); shot('message-call');
  const up = await loud(); check('and is heard on a TV that was turned down', low.fixed || low.level >= low.max * 0.4 || up.level >= up.max * 0.4, JSON.stringify([low, up]));
  check('nobody is asked to call yet', (await state()).call === null); await tap(/^به من زنگ بزن$/);
  // no phone gets news here: that is said, and not that they know
  check('under it one asks to be called, and hears that nobody was reached', await says('خبرم به گوشی‌ای نرسید', 20)); shot('call-nobody'); const c1 = (await state()).call; check('its sender finds it, for them alone', c1?.mine === true && (await voiceOf(t1)).state === 'seen', JSON.stringify([c1, await voiceOf(t1)]));
  const ans = await ask('call/answer', { id: c1?.id }); check('who answers is named on the TV', ans.status === 200 && await says('الان زنگ می‌زند', 10), JSON.stringify(ans)); shot('call-answered'); check('and it is asked of nobody any more', (await state()).call === null && (await care()).calls?.[0]?.done > 0 && (await ask('call/answer', { id: 'x' })).status === 409, JSON.stringify((await care()).calls));
  await ask('key', { key: 'ok' }); check('after that the app is there again', await until(() => top().startsWith(app.pkg)), top()); const after0 = await loud(); check('as low as it was', after0.level === low.level && after0.muted === low.muted, JSON.stringify([low, after0]));
  // muted, it is heard too, and muted again afterwards: as loud as it had been, which it does not tell while it is mute
  if (!low.fixed && Number.isFinite(low.level)) {
    for (let i = 0; i < 40 && (await loud()).level < low.max * 0.6; i++) await ask('key', { key: 'volup' });
    const was = await loud(); await ask('key', { key: 'mute' }); const mute = await until(async () => { const v = await loud(); return v.muted && v; }, 5);
    await ask('message', { text: 'چای حاضر است' }); await says('چای حاضر است', 10); const heard = await loud(); await ask('key', { key: 'ok' }); await until(() => top().startsWith(app.pkg), 10); const now = await until(async () => { const v = await loud(); return v.muted && v; }, 5);
    await ask('key', { key: 'mute' }); const back = await loud(); check('a muted TV is heard, and as it was after that', mute && !heard.muted && heard.level > 0 && now && !back.muted && back.level === was.level, JSON.stringify([was, mute, heard, now, back]));
    await quietly();
  }
  // the tile of the home screen, which asks first
  const had = (await state()).tiles; await ask('tiles', { tiles: [{ kind: 'call', label: 'به من زنگ بزن', target: 'call', color: 3 }, ...had.slice(0, 4)] }); await ask('key', { key: 'home' }); await sleep(1500); shot('call-tile');
  await tap(/^به من زنگ بزن$/); check('the tile asks first', await says('بگویم به تو زنگ بزنند؟', 10) && (await state()).call === null); shot('call-asks'); await tap(/^نه$/); check('and no is no', await says('کنترل با گوشی', 10) && (await state()).call === null);
  await tap(/^به من زنگ بزن$/); await tap(/^بله، بگو$/); const c2 = await within(async () => (await state()).call, 20); check('yes is for everybody', c2 && c2.mine === false, JSON.stringify(c2)); await says('خبرم به گوشی‌ای نرسید', 20); await ask('key', { key: 'ok' }); await ask('call/answer', { id: c2?.id }); await says('الان زنگ می‌زند', 10); await ask('key', { key: 'ok' }); await ask('tiles', { tiles: had });
  check('who says it twice has said it, and nothing comes on the TV again', (await ask('call/answer', { id: c2?.id })).status === 200 && await says('کنترل با گوشی', 10), JSON.stringify(await state()));

  // ---- what comes on by itself at its hour
  check('nothing does yet', Number.isInteger((await state()).daily) && (await ask('daily')).programs?.length === 0 && (await ask('daily')).rest?.after === 0, JSON.stringify(await ask('daily')));
  await ask('photo', fs.readFileSync(path.join(__dirname, 'photo.jpg'))); await ask('key', { key: 'home' }); await says('کنترل با گوشی', 10);
  const d1 = await ask('daily', { programs: [{ time: await hour(), kind: 'app', value: app.pkg, label: 'برنامه‌ی سر ساعت', days: [] }] });
  check('at its hour it asks first', d1.status === 200 && await says('برنامه‌ی سر ساعت', 30), JSON.stringify(d1)); shot('daily-asks');
  check('and where nobody answers it comes by itself', await until(() => top().startsWith(app.pkg), 40) && await until(async () => (await went('برنامه‌ی سر ساعت')).how === 'played', 10), top() + JSON.stringify(await went('برنامه‌ی سر ساعت')));
  await ask('daily', { programs: [{ time: await hour(), kind: 'photos', label: 'عکس‌های خانواده' }] }); check('over an app it asks, too', await says('عکس‌های خانواده', 30)); await tap(/^نه$/);
  check('and no leads back to that app', await until(() => top().startsWith(app.pkg), 10) && (await went('عکس‌های خانواده')).how === 'no', top() + JSON.stringify(await went('عکس‌های خانواده')));
  const d2 = (await ask('daily')).programs[0], d3 = await ask('daily/now', { id: d2.id }, BOX, token, 60); check('a phone brings it this moment, unasked', d3.status === 200 && await until(() => top().startsWith(PKG), 10) && (await went(d2.label)).how === 'played', top() + JSON.stringify(d3)); await ask('key', { key: 'home' });
  // Android's own pictures lie over everything, and make way for it
  const dreams = () => /mWakefulness=Dreaming/.test(sh('dumpsys power | grep mWakefulness=')); quiet(() => sh('am start -n com.android.systemui/.Somnambulator'));
  if (await until(dreams, 10)) {
    await sleep(3000); await ask('daily', { programs: [{ time: await hour(), kind: 'app', value: app.pkg, label: 'وقت برنامه' }] });
    check('it comes over the screensaver', await says('وقت برنامه', 40) && !dreams(), sh('dumpsys power | grep mWakefulness=')); await tap(/^نه$/); check('and no leads to the tiles that were under it, not to the app before them', await says('کنترل با گوشی', 10), top());
  } else note('no screensaver here: ' + quiet(() => sh('dumpsys power | grep mWakefulness=')).trim());
  if (sdk === 28) {                                                              // half a minute: on one of them alone
    await ask('daily', { programs: [{ time: await hour(), kind: 'photos', label: 'عکس‌ها دوباره' }] }); const asks = await says('عکس‌ها دوباره', 30); await ask('open', { pkg: app.pkg }); await until(() => top().startsWith(app.pkg), 10); await sleep(24000);
    check('what somebody opens while it counts stays', asks && top().startsWith(app.pkg) && (await went('عکس‌ها دوباره')).how === 'stayed', top() + JSON.stringify(await went('عکس‌ها دوباره'))); await ask('key', { key: 'home' }); await says('کنترل با گوشی', 10);
  }
  // and at its hour the TV goes off, when nobody says that they still watch: a minute, on one of them alone
  if (sdk === 34 && (await state()).care.sleep) {
    await ask('daily', { programs: [{ time: await hour(), kind: 'sleep', label: 'خاموش شدن' }] }); check('it asks before it goes off', await says('تلویزیون را خاموش کنم؟', 30)); shot('daily-sleep');
    check('and goes off', await until(async () => (await state()).awake === false, 80) && await until(async () => (await went('خاموش شدن')).how === 'played', 10), JSON.stringify([(await state()).awake, await went('خاموش شدن')])); await ask('power', { on: true }); await until(async () => (await state()).awake !== false, 10);
    await sleep(12000); check('turned on again it stays on', (await state()).awake !== false && await says('کنترل با گوشی', 10), JSON.stringify(await ask('daily')));
  }
  // very large letters, on every kind of home screen and on what is asked: the pictures are looked at
  if (sdk === 30) {
    const was = await state(); check('the TV is told to write very large', (await ask('letters', { size: 2 })).status === 200 && (await state()).letters === 2 && was.letters === 0 && (await ask('letters', { size: 3 })).status === 400);
    await ask('key', { key: 'home' }); await says('کنترل با گوشی', 10); for (let t = 1; t <= 9; t++) { await ask('theme', { theme: t }); await sleep(900); shot(`letters-${t}`); }
    await ask('theme', { theme: was.theme }); await ask('message', { text: 'سلام مامان جون، ساعت دو برای ناهار می‌آییم. نان نخر، خودمان می‌آوریم.' }); check('a message in them', await says('ساعت دو برای ناهار', 10)); await sleep(500); shot('letters-message'); await ask('key', { key: 'ok' });
    await ask('daily', { programs: [{ time: await hour(), kind: 'app', value: app.pkg, label: 'وقت برنامه' }] }); check('and a question', await says('وقت برنامه', 40)); await sleep(500); shot('letters-asks'); await tap(/^نه$/); check('that can be answered', await says('کنترل با گوشی', 10), top());
    await ask('letters', { size: 0 });
  }
  await ask('daily', { programs: [] });
  // the photos with a large clock, once nobody has touched anything for a while
  check('only for so many minutes', (await ask('daily/rest', { after: 61 })).status === 400 && (await ask('daily/rest', { after: 1 })).status === 200 && (await ask('daily')).rest.after === 1); await ask('key', { key: 'home' });
  check('left alone, the TV shows the photos', await until(async () => { const t = (await screen()).text; return top().startsWith(PKG) && !t.includes('کنترل با گوشی') && /[۰-۹]{1,2}:[۰-۹]{2}/.test(t); }, 100), (await screen()).text); await sleep(1500); shot('rest');
  await ask('key', { key: 'ok' }); check('and any key brings the tiles back, and opens none', await says('کنترل با گوشی', 10), top()); await ask('daily/rest', { after: 0 });

  // nobody is there to see this one, and the box is started anew below
  const v6 = await speak('voice.webm', 'sound', 6); check('one is left unseen', await becomes(v6, 'there'));
  // a medicine has its hour, and that message is on the TV with nobody in the room: two minutes, on one of them alone
  if (sdk === 34) {
    const { clock } = await state(), m = Math.floor(clock.now / 60000 + clock.offset); await ask('reminders', { reminders: [{ text: 'قرص شب', time: [Math.floor(m / 60) % 24, m % 60].map((x) => String(x).padStart(2, '0')).join(':'), once: true }] });
    await sleep(20000); check('a reminder leaves the message its time', top().startsWith(PKG) && !(await screen()).text.includes('قرص شب')); check('and comes over it then', await says('قرص شب', 140), JSON.stringify(await ask('voice')));
    await ask('key', { key: 'ok' }); check('after which the message is there again', await until(async () => (await screen()).text.includes('پیام صوتی'), 20) && (await voiceOf(v6)).state === 'there', JSON.stringify(await voiceOf(v6))); await ask('reminders', { reminders: [] });
  }

  // ---- a restart that takes the box's own ADB away, and one of the permissions with it
  if (hears) { await sleep(22000); sh(`cmd notification disallow_listener ${PKG}/${PKG}.NowListener`); }       // seen by Kashi as given, and then gone
  await ask('language', { lang: 'en' }); await itsOwnHome();
  // a film is on, under the message that nobody has seen, when the box goes
  const f7 = await send('Shab.2021.mkv', FILM, { keep: 'seen' }); check('a film is on before it', (await ask('films/play', { id: f7.id })).status === 200 && await until(playing, 10), JSON.stringify(await film(f7.id))); await sleep(17000);
  // this one is asked for from afar; where the ADB key cannot be kept the box may have to refuse, and says so
  const again = await restart(() => ask('care/restart', {}, BOX, token, 40).catch((e) => ({ status: 0, error: String(e) }))), afar = again.status === 200; note(`a restart from afar: ${afar ? 'done' : again.error}`);
  check('a phone has the box restarted', afar || forgets && again.status === 409, JSON.stringify(again));
  check('set up and started again, the box answers and its keys work', await until(async () => (await state()).keys, 120) && await until(() => top().startsWith(PKG), 60), top());
  check('and it still speaks what it was told to', await until(async () => (await state()).lang === 'en', 10)); await ask('language', { lang: 'fa' });
  const why = await happened(afar ? 'restart' : 'dark'); check('and it knows who had it restarted', why && why.by === (afar ? 'صدرا' : '') && why.ms > 0 && (await care()).news.filter((x) => ENDED.test(x.what)).length === 1, JSON.stringify((await care()).news));
  check('the voice nobody had seen is there again', await within(async () => /پیام صوتی از|Voice message from/.test((await screen()).text), 90), (await screen()).text + JSON.stringify(await voiceOf(v6)));
  check('until it is', await within(async () => { await ask('key', { key: 'ok' }); await sleep(2500); return (await voiceOf(v6)).state === 'seen'; }, 60), JSON.stringify(await voiceOf(v6)));
  check('and then what was on when the box went', await says('پیش از خاموش شدن', 40), (await screen()).text); shot('again');
  check('goes on by itself', await until(playing, 45), top() + (await screen()).text); await ask('player', { do: 'stop' }); await ask('films/remove', { id: f7.id }); await ask('key', { key: 'home' }); await says('کنترل با گوشی', 10);

  // ---- its Wi-Fi: set by a phone, gone back to by itself, and the first one of a box that is on nothing
  // Android 9 and 11 are on a Wi-Fi here and on no cable; Android 14 is on a cable that nobody can pull out, so what comes without one is not seen there
  const nets = () => ask('wifi', null, BOX, token, 40).catch(() => ({})), HOME_NET = 'AndroidWifi', bare = async () => (await screen()).text.replace(/[\u2066-\u2069]/g, '');
  const radio = () => ' ' + quiet(() => sh('dumpsys wifi | head -1')) + quiet(() => sh('logcat -d -s Wifi Hotspot WifiShell').slice(-500));
  const w1 = await within(async () => { const w = await nets(); return w.nets?.some((x) => x.ssid === HOME_NET) && w; }, 60); check('the nets around are seen', w1, JSON.stringify(await nets()) + radio());
  const wired = w1?.wired; note(`the restarted box is on ${wired ? 'a cable' : `"${w1?.ssid}"`}`);
  if (sdk === 30 && !wired) {
    // the start took the box's own ADB away: this is a box that was never set up, which asks on the TV, once
    for (const m of quiet(() => sh('cmd wifi list-networks')).matchAll(/^(\d+)\s+AndroidWifi/gm)) quiet(() => sh('cmd wifi forget-network ' + m[1]));
    check('a box can be without any net', await within(async () => !(await nets()).ssid, 30), JSON.stringify(await nets())); await kashi();
    const joining = ask('wifi', { ssid: HOME_NET, pass: '' }, BOX, token, 60).catch((e) => ({ status: 0, error: String(e) }));
    const question = await within(async () => { const t = (await screen()).text; return /suggested/i.test(t) && t; }, 30); if (question) {
      shot('wifi-allow');
      // Kashi begins anew under that question, as after an update or with a backup, and the box's own home is what comes up behind it: that is nobody's app
      adb('install', '-r', apk); await within(async () => (await state()).status === 200, 60);
      const there = await until(() => top().startsWith(PKG), 40), asksOn = /suggested/i.test((await screen()).text); check('a question of Android\'s own keeps Kashi away from nothing', there && asksOn, `${top()} ${asksOn}`); shot('wifi-allow-anew');
      await tap(/^allow$/i);
    }
    let j = await joining; if (j.status !== 200 && !await within(async () => (await nets()).ssid === HOME_NET, 20)) { await kashi(); j = await ask('wifi', { ssid: HOME_NET, pass: '' }, BOX, token, 60).catch((e) => ({ status: 0, error: String(e) })); }
     note(`without the automatic set-up: ${j.status} ${j.error || ''}, ${question ? 'asked on the TV' : 'no question on the TV'}`);
    check('without the automatic set-up one "Allow" is enough', j.status === 200 || await within(async () => (await nets()).ssid === HOME_NET, 40), JSON.stringify([j, await nets()]) + radio());
  }
  if (sdk < 34) {
    // as on a box whose ADB over the network is on, where that stays on: an emulator forgets it with each start
    quiet(() => adb('tcpip', '5555')); await sleep(3000); quiet(() => adb('wait-for-device')); forward(); adb('reverse', 'tcp:5555', 'tcp:5555');
    await until(async () => (await state()).status === 200);
    // the one that cannot write its key down asks again after each start, and waits for the answer only while a person sets it up
    if (forgets) { const again = await setUpAll(BOX); if (again.status !== 200) fs.writeFileSync(path.join(shots, `${NAME}-log-2.txt`), quiet(() => adb('logcat', '-d', '-t', '4000', '*:I'))); note(`set up again: ${again.status} ${again.error || ''}, ${asked ? 'asked on the TV' : 'no question on the TV'}`); await sleep(12000); await allowLine(60); }
    check('its own ADB line is back', await within(async () => (await state()).realKeys, 40), quiet(() => sh('logcat -d -s ShellKeys').slice(-300)));
  }
  if (hears) check('what others play may be known again, too', await within(() => may('now'), 60), JSON.stringify(await access()) + quiet(() => sh('logcat -d -s Access ShellKeys').slice(-300)));

  await ask('key', { key: 'home' }); await tap(/کنترل با گوشی/); await tap(/^تنظیم وای‌فای$/);
  const seen1 = await within(async () => { const t = await bare(); return t.includes(HOME_NET) && t; }, 40); check('the TV lists them for its remote', seen1 && seen1.includes('وای‌فای خانه کدام است'), await bare()); shot('wifi-remote');
  await tap(/^یکی دیگر، اسمش را می‌نویسم$/); await sleep(1500); shot('wifi-keys');
  for (const k of ['right', 'ok', 'down', 'ok']) { await ask('key', { key: k }); await sleep(400); }
  const typed = await bare(); check('its keyboard writes with the arrows', /[a-z]▏/.test(typed), typed); shot('wifi-typed');
  await ask('key', { key: 'back' }); await sleep(800); await ask('key', { key: 'back' }); await ask('key', { key: 'home' });
  const j1 = await ask('wifi', { ssid: HOME_NET, pass: '' }, BOX, token, 60), w2 = await nets(); check('a phone puts it on one', j1.status === 200 && w2.ssid === HOME_NET && w2.given?.[0] === HOME_NET, JSON.stringify([j1, w2]) + radio());
  await ask('wifi', { ssid: 'Casa Abuela', pass: '87654321', later: true }); const w3 = await nets(); check('one is kept for later', w3.given?.join() === 'Casa Abuela,' + HOME_NET && w3.ssid === HOME_NET, JSON.stringify(w3));
  await ask('wifi/forget', { ssid: 'Casa Abuela' }); check('and forgotten', (await nets()).given?.join() === HOME_NET);
  const forget = () => ask('wifi/forget', { ssid: HOME_NET }, BOX, token, 30);
  if (wired) { const f = await forget(), w = await nets(); check('beside the cable the one it is on may be forgotten too', f.status === 200 && w.given.length === 0 && w.wired, JSON.stringify([f, w])); }
  else {
    const no = await forget(); check('the one it lives on is not forgotten', no.status === 409, JSON.stringify(no));
    // it is only looked at, not asked: a phone that asks for the nets turns the Wi-Fi on
    const on = () => quiet(() => sh('settings get global wifi_on')) !== '0', address = async () => (await state()).app?.all?.length > 0;
    sh('svc wifi disable'); await sleep(3000); const off = !on(), cut = Date.now();
    check('its Wi-Fi off, it is back on it by itself', off && await within(async () => on() && await address(), 100), `${off} ${on()} ` + JSON.stringify(await nets()) + radio()); note(`back on its Wi-Fi after ${Math.round((Date.now() - cut) / 1000)} s`);
    check('on the same one', await within(async () => (await nets()).ssid === HOME_NET, 20), JSON.stringify(await nets()));

    // on nothing, and nothing it knows
    sh('svc wifi disable'); await sleep(3000); const gone = await forget(); check('off it, it can be forgotten', gone.status === 200, JSON.stringify(gone));
    await ask('key', { key: 'home' }); await tap(/کنترل با گوشی/); check('the TV says that it is on no net', await within(async () => (await bare()).includes('به شبکه وصل نیست'), 20), await bare()); shot('no-network'); await tap(/^تنظیم وای‌فای$/);
    const offered = () => within(async () => { const t = await bare(); return (/8767/.test(t) || t.includes('از این راه نشد') || t.includes('از اینجا نشد')) && t; }, 80);
    const first1 = await offered(); shot('wifi-own'); note('the first Wi-Fi: ' + String(first1 || await bare()).slice(0, 260)); if (!/8767/.test(first1 || '')) note(radio().slice(-300));
    check('a box on nothing offers a phone a way in, or says that it cannot', first1, await bare() + radio());
    await tap(/^با هات‌اسپات گوشی$/); check('the phone\'s own net is a way too', await within(async () => /Kashi-\d{4}/.test(await bare()), 40), await bare()); shot('wifi-hotspot');
    if (/8767/.test(first1 || '')) {
      await tap(/^با وای‌فای موقت تلویزیون$/); const again1 = await offered() || ''; check('and back', /8767/.test(again1), (again1 || await bare()) + quiet(() => sh('logcat -d -s Hotspot Tethering')).slice(-300));
      if (/8767/.test(again1)) {
      adb('forward', 'tcp:18768', 'tcp:8767'); const door = async (p, o) => (await fetch('http://127.0.0.1:18768' + p, { method: 'POST', body: JSON.stringify(o), signal: AbortSignal.timeout(8000) })).json(), code = latin(again1.match(/کد: ([۰-۹ ]+)/)?.[1] || '').replace(/ /g, '');
      check('its page asks for the code on the TV', (await door('/look', { code: '000000' })).code === true); const l = await door('/look', { code }); check('and lists the nets with it', l.nets?.some((x) => x.ssid === HOME_NET), JSON.stringify(l) + again1);
      check('it takes one', (await door('/join', { code, ssid: HOME_NET, pass: '' })).ok === true); await sleep(4000); shot('wifi-joining');
      check('and the box goes there', await within(async () => (await nets()).ssid === HOME_NET, 90), JSON.stringify(await nets()) + radio());
      }
    } else { await ask('key', { key: 'home' }); const j = await ask('wifi', { ssid: HOME_NET, pass: '' }, BOX, token, 60); check('and a phone that reaches it still can put it on one', j.status === 200, JSON.stringify(j) + radio()); }
  }
  await ask('key', { key: 'home' });

  // ---- another one, with no key service: up to Android 9 any app may open its screen, later ones with the permission to be over others
  // nor with what would put it back; Android writes that down ten seconds later
  quiet(() => sh(`pm revoke ${PKG} android.permission.WRITE_SECURE_SETTINGS`)); await until(async () => (await state()).status === 200, 60);
  await keyService(false); await sleep(11000);
  await restart();
  check('with no key service Kashi is in front after a restart, too', await within(() => top().startsWith(PKG), 150), top());
  const began2 = await started(); inTime(began2); shot('restart-over');
  atOnce(began2);
  check('by that way', began2.way === (sdk < 29 ? 'free' : 'over'), JSON.stringify(began2));
  // the box's launcher comes over it again and again: Android tells up to 11 that it is one
  // Android names it in front before a slow box has drawn it: only its window there counts, or Home is pressed on nothing
  const drawn = () => top().startsWith(PKG) && sh('dumpsys window | grep mCurrentFocus').includes(PKG + '/');
  await within(drawn, 30); let backs = 0; const most = (sdk < 31 ? 3 : 1) - ((await ask('about', null, BOX, token, 40)).start.covered || 0);
  for (let i = 0; i < 5 && backs === i; i++) { sh('input keyevent HOME'); await within(() => !top().startsWith(PKG), 15); if (await within(drawn, 14)) backs++; }
  check('it comes back over a launcher that comes late, and leaves one that insists', backs === most && !top().startsWith(PKG), `${backs} of ${most}, ${top()} ${JSON.stringify((await ask('about', null, BOX, token, 40)).start)}`);

  // ---- a box whose own launcher is an app like any other: one answer on the TV makes Kashi the home screen
  if (standin) {
    adb('install', '-r', standin); sh(`am start -n ${SELF}/.Launcher`); await until(() => top().startsWith(SELF), 10);
    note(`the other launcher: ${quiet(() => sh(`pm disable-user --user 0 ${launcher}`))} ${sdk < 29 ? 'none is chosen' : await homeIs(`${SELF}/.Home`)}`);
    // a start with the key service on, which Android brings up before it tells of the start. Up to Android 9 its own question for the home screen stands there then, with nobody to answer it
    await keyService(true); await sleep(11000);
    await restart();
    check('with its key service Kashi is in front after a restart, whatever the home screen is', await within(() => top().startsWith(PKG), 150), top());
    const began3 = await started(); inTime(began3); shot('restart-keys');
    atOnce(began3);
    await keyService(false); sh(`am start -n ${SELF}/.Launcher`); await until(() => top().startsWith(SELF), 10); if (sdk < 29) note(await homeIs(`${SELF}/.Home`));
    await kashi(); const asksHome = async () => (await screen()).text.includes('کاشی صفحه‌ی اصلی این باکس باشد؟');
    check('there the TV asks whether Kashi is to be the home screen', await within(asksHome, 20), (await screen()).text + JSON.stringify((await ask('about', null, BOX, token, 40)).homes)); await sleep(1200); shot('ask-home');
    check('and so does the phone', (await state()).start === 'home', JSON.stringify((await state()).start));
    // and it may fall over in that same moment, by Android's own fault («adapter has changed»): Kashi's question is there again then, and is answered again
    let which; for (let i = 0; i < 3 && !which; i++) { await tap(/^بله$/); which = await within(async () => { const s = await screen(); return !s.text.includes('این باکس باشد') && s.text; }, 15); if (!which) note('Android\'s question did not stay'); } shot('which-home'); note(`Android asks: ${top()} ${String(which).slice(0, 200)}`);
    // Android 9 renews the list in its own question when an app has changed, and a touch at that very moment is lost: a person sees the question still there, and touches again
    const answer = async (re) => { for (let i = 0; i < 3; i++) { await tap(re); if (sdk >= 29 || await within(() => !quiet(top).includes('ResolverActivity'), 5)) return; note('Android\'s question is still there after a touch'); } };
    await answer(/^(Kashi )?کاشی$/); await sleep(1500);
    if (sdk < 29) {                                         // with another one chosen the last time, that opens it for this once only
      const left = await within(async () => { const { text } = await screen(); return text.includes('باکس باشد؟') && text; }, 12); shot('once-only');
      check('where Android took it for once, the TV says what is left to do', /یک قدم مانده/.test(left), `${top()} ${left}`); await tap(/^بله$/); await sleep(1500); shot('always');
    }
    await answer(/^(always|set as default)$/i);
    check('the answer to Android\'s own question makes it that', await within(async () => (await ask('about', null, BOX, token, 40)).home === true, 20), top() + (await screen()).text);
    check('and nothing is asked any more', await within(async () => top().startsWith(PKG) && (await screen()).text.includes('کنترل با گوشی'), 15) && (await state()).start === 'nothing', (await screen()).text); shot('is-home');
    const out2 = await ask('setup', { what: 'leave' }); check('the way out is still there', out2.status === 200 && await until(() => top().startsWith(SELF), 10), JSON.stringify(out2) + top());
    // Kashi is the home screen and leads on from there; up to Android 9 the system may hold back what an app opens in the five seconds after that key
    sh('input keyevent HOME'); await sleep(1500); const leads = await within(() => top().startsWith(SELF), 9); await sleep(2500); check('and Home stays out there', leads && top().startsWith(SELF), top());
    await ask('key', { key: 'home' }); check('until Kashi is opened again', await until(() => top().startsWith(PKG), 10), top()); quiet(() => adb('uninstall', SELF));
  }
  }
})().catch((e) => { check('the run finished', false, e.stack); shot('stopped'); })
  .finally(() => {
    // the live TV is brought down once on purpose: what its process of that moment left is not counted
    const all = quiet(() => adb('logcat', '-b', 'crash', '-d')).split('\n').filter((l) => /AndroidRuntime|libc|DEBUG/.test(l)), pid = (l) => l.trim().split(/\s+/)[2], ours = new Set(all.filter((l) => l.includes('shell-induced crash')).map(pid)), crash = all.filter((l) => !ours.has(pid(l))).join('\n');
    check('nothing of ours crashed', !crash.includes(PKG), crash.slice(crash.indexOf(PKG) - 200));
    fs.writeFileSync(path.join(shots, `${NAME}-log.txt`), quiet(() => adb('logcat', '-d', '-t', '3000'))); chrome?.close(); console.log(failed ? `${failed} failed` : 'all passed'); process.exit(failed ? 1 : 0); });
