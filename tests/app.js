'use strict';
// The phones' app as it is published (tools/site.js), in a real Chrome, with the real link and two simulators as the boxes:
//   node tests/app.js <jsQR.js> <kashilink>
//   node tests/app.js                  without the two: a stand-in for the line, and no camera
const { spawn } = require('child_process'), crypto = require('crypto'), fs = require('fs'), os = require('os'), path = require('path'), http = require('http');
const { browser, check, done, sleep, until } = require('./chrome.js'), { film } = require('./qr.js');
const { createRelay, createBridge } = require('../relay/server.js'), { site } = require('../tools/site.js');
const root = path.join(__dirname, '..'), [jsqr, link] = process.argv.slice(2).map((p) => path.resolve(p));
const SITE = 8803, RELAY = 8805, DEBUG = 9398, KEY = 'a-key-for-this-test';
const dir = fs.mkdtempSync(path.join(os.tmpdir(), `kashi-app-${process.pid}-`)), shots = process.env.SHOTS || null, films = path.join(dir, 'tv.y4m');
const home = Object.values(os.networkInterfaces()).flat().find((a) => a.family === 'IPv4' && !a.internal && /^(10|192\.168|172\.(1[6-9]|2\d|3[01]))\./.test(a.address))?.address || '127.0.0.1';
const TYPES = { html: 'text/html', js: 'text/javascript', css: 'text/css', json: 'application/manifest+json', png: 'image/png', webp: 'image/webp', ttf: 'font/ttf', txt: 'text/plain' };
/** The app's page; each name is a phone of its own, with nothing stored. */
const app = (phone = '') => `http://${phone && phone + '.'}localhost:${SITE}/kashi-tv/`;

const kids = []; let chrome, relay, bridge, web;
/** A box: the simulator, and its end of the line; without the program, something that answers as it would. */
class Tv {
  constructor(n, at) { Object.assign(this, { at, sim: 8801 + n * 10, stand: 8804 + n * 10, udp: 8766 + n, print: ['ab', 'cd'][n].repeat(32), pem: path.join(dir, n + '.pem') }); }
  tv(o) { return fetch(`http://127.0.0.1:${this.sim}/sim/tv`, o && { method: 'POST', body: JSON.stringify(o) }).then((r) => r.json()); }
  ask(what, o, token) { return fetch(`http://127.0.0.1:${this.sim}/api/${what}`, { method: o ? 'POST' : 'GET', headers: { Authorization: 'Bearer ' + token }, body: o && JSON.stringify(o) }).then((r) => r.json()); }
  /** What the square on it says now. */
  async square() { await this.tv({ key: 'home' }); if ((await this.tv()).code) await this.tv({ key: 'back' }); return `https://sadrazkh.github.io/kashi-tv/#${(await this.tv({ focus: 4 })).code}-${this.at}-${this.print}`; }
  async plug() {
    await this.start();
    kids.push(spawn(process.execPath, [path.join(root, 'sim/server.js')], { env: { ...process.env, PORT: this.sim, HERE: `${this.at}-${this.print}`, SITE: app(), LINE: link ? `http://127.0.0.1:${this.sim + 5}` : '' }, stdio: 'ignore' }));
    // a phone from afar: the box's app hands its call to the link and its answer back (Link.kt)
    if (link) this.calls = http.createServer((q, r) => { let b = ''; q.on('data', (c) => { b += c; }); q.on('end', () => { if (this.child.exitCode !== null) return r.end('{}'); this.child.stdout.once('data', (l) => r.end(l)); this.child.stdin.write(b + '\n'); }); }).listen(this.sim + 5);
    await until(() => this.tv());
  }
  async start() {
    if (!link) { this.server = http.createServer(async (q, r) => {
      r.setHeader('Access-Control-Allow-Origin', '*'); r.setHeader('Access-Control-Allow-Headers', '*');
      if (q.method === 'OPTIONS') return r.end();
      const body = []; for await (const c of q) body.push(c);
      const a = await fetch(`http://127.0.0.1:${this.sim}${q.url}`, { method: q.method, headers: { Authorization: q.headers.authorization || '' }, body: q.method === 'POST' ? Buffer.concat(body) : undefined }).catch(() => null);
      if (!a) return r.destroy();                            // it starts anew
      r.writeHead(a.status, { 'Content-Type': a.headers.get('content-type') }); r.end(Buffer.from(await a.arrayBuffer()));
    }).listen(this.stand); return; }
    this.child = spawn(link, ['-listen', ':' + this.udp, '-http', `http://127.0.0.1:${this.sim}`, '-key', this.pem], { stdio: ['pipe', 'pipe', 'inherit'] });
    this.child.stdin.write(home + '\n'); this.print = JSON.parse(await new Promise((r) => this.child.stdout.once('data', r))).print;
  }
  /**
   * The same machine with another certificate: a new box, or the one before again. [o]: what else is new on it, by the time that anybody reaches it.
   * No line outlives that: the phones have the time to see that theirs is gone, also where a stand-in for it would go on to the new one.
   */
  async as({ pem, print }, o) { await this.stop(); if (o) await this.tv(o); if (chrome) await sleep(4000); Object.assign(this, { pem, print }); await this.start(); }
  async stop() { if (link) { this.child.stdin.end(); await new Promise((r) => this.child.once('exit', r)); } else { this.server.closeAllConnections(); await new Promise((r) => this.server.close(r)); } }
}
// one machine is both boxes: the aunt's has an address of its own only in the test, see lines()
const A = new Tv(0, home), B = new Tv(1, '10.11.12.13'), OTHERS = '192.0.2.66';

/** Ahead of the app: the page keeps its lines for the test, and the second box is found where it really is. */
const lines = () => `window.pcs = []; { const R = RTCPeerConnection; window.RTCPeerConnection = class extends R { constructor(...a) { super(...a); pcs.push(this); }
  setRemoteDescription(d) { if (window.elsewhere) d = { ...d, sdp: d.sdp.replace(/ \\S+ (\\d+ typ host)/g, ' ${OTHERS} $1') }; return super.setRemoteDescription({ ...d, sdp: d.sdp.replaceAll('${B.at} 8766', '${home} ${B.udp}').replace(/(kashi-(?:${B.print.slice(0, 8)}|${B.other.print.slice(0, 8)})\\.local) 8766/g, '$1 ${B.udp}') }); } }; }`;
/** As line.js: found by an address of the box, or by its name alone; another box at the address is seen by its certificate. */
const STANDIN = () => `class Line {
  static async open({ hosts, print }, seconds, signal) {
    if (!hosts) throw new Error('not introduced');
    const { at, stand } = ${JSON.stringify(Object.fromEntries([A, B, { ...B, ...B.other }].map((b) => [b.print, { at: b.at, stand: b.stand }])))}[print], l = new Line();
    if (hosts[0] === '${OTHERS}') throw new Error('another box');
    await new Promise((yes, no) => { signal.addEventListener('abort', () => no(new Error('closed'))); setTimeout(yes, window.late || 0); if (hosts.length > 1 && !hosts.includes(at)) { setTimeout(no, seconds * 1000, new Error('no answer')); yes = () => {}; } });
    l.base = 'http://localhost:' + stand + '/'; await fetch(l.base + 'api/state'); if ((await (await fetch(l.base + 'sim/tv')).json()).print !== print) throw new Error('another box'); l.up = true; pcs.push(l); return l;
  }
  get connectionState() { return this.up ? 'connected' : 'closed'; }
  closed = new Promise((_, no) => { this.no = no; }); constructor() { this.closed.catch(() => {}); }
  close() { this.up = false; this.no(new Error('the line closed')); }
  async call(p, o) { if (!p.startsWith('api/')) throw new Error('refused'); try { return await Promise.race([fetch(this.base + p, o), this.closed]); } catch (e) { if (e.name !== 'AbortError') this.up = false; throw e; } }
}`;

/** What the site's own server hears of each phone: the address asked for, and the one it was asked from. */
const heard = [];
function serve() {
  web = http.createServer((q, r) => {
    heard.push([q.headers.host, q.url, q.headers.referer].join(' '));
    const f = path.join(dir, 'site', q.url.split('?')[0].replace('/kashi-tv/', '') || 'index.html');
    if (!q.url.startsWith('/kashi-tv/') || !fs.existsSync(f)) { r.writeHead(404); return r.end(); }
    r.writeHead(200, { 'Content-Type': TYPES[f.split('.').pop()] }); r.end(fs.readFileSync(f));
  }).listen(SITE);
}

(async () => {
  await Promise.all([A.plug(), B.plug()]);
  B.other = { pem: path.join(dir, 'other.pem'), print: 'ef'.repeat(32) }; if (link) { const { pem, print } = B; await B.as(B.other); B.other.print = B.print; await B.as({ pem, print }); }
  fs.writeFileSync(path.join(dir, 'none.js'), ''); site(path.join(dir, 'site'), jsqr || path.join(dir, 'none.js'), '0.8.2');
  if (!link) fs.writeFileSync(path.join(dir, 'site', 'line.js'), STANDIN());
  for (const f of ['index.html', 'l.html'].map((x) => path.join(dir, 'site', x))) fs.writeFileSync(f, fs.readFileSync(f, 'utf8').replace("connect-src 'self' https:", link ? `connect-src 'self' http://${home}:${RELAY}` : 'connect-src *'));
  serve();
  chrome = await browser(DEBUG, shots, '--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream', '--use-file-for-fake-video-capture=' + films);
  const phone = (name, hash = '', before = '') => chrome.page(390, 844, 2, true, app(name) + hash, lines() + before);
  const HOME = `document.querySelectorAll('.tile').length === 4 && !document.getElementById('app').hidden && document.getElementById('pair').hidden`;
  /** Another app shares this with the installed one: the phone opens its address (manifest.json) with it. */
  const shares = async (p, what, name = '') => { await p.cdp('Page.navigate', { url: `${app(name)}?${new URLSearchParams(what)}` }); await sleep(400); };
  // youtube.js has the real one: here only what it is given, and whether it is (it stays for the next page of the same tab)
  const PLAYS = `addEventListener('DOMContentLoaded', () => Object.assign(window, { playLink: async (text) => { if (!/youtu/.test(text)) return false; sessionStorage.played = (sessionStorage.played || '') + text + '|'; return true; } }));`;
  const played = (p) => p.js(`sessionStorage.played || ''`), says = (text) => `!$('toast').hidden && $('toast').textContent === '${text}'`, SONG = 'https://youtu.be/dQw4w9WgXcQ?si=a_b&t=1';
  const pair = async (p, names) => { await p.sees(`!document.getElementById('pair').hidden`); await p.fill(names); await p.press('#pairForm button'); };

  // ---- the first time: the TV is found by the camera, and only a name is asked for
  const P = await phone('');
  // what became of each line, for a failure to tell
  const tells = () => P.js(`(async () => { const out = [document.getElementById('toast')?.textContent, JSON.stringify({ ...way.box, state: undefined, token: undefined }), document.getElementById('code').value];
    for (const p of pcs) { const s = p.getStats ? [...(await p.getStats()).values()] : [], c = Object.fromEntries(s.map((x) => [x.id, x])); out.push([p.connectionState, p.iceConnectionState, p.sctp?.transport?.state, p.sctp?.state,
      ...s.filter((x) => x.type === 'candidate-pair').map((x) => { const l = c[x.localCandidateId] || {}, r = c[x.remoteCandidateId] || {}; return [l.address, l.port, l.networkType, '>', r.address, r.port, x.state, x.nominated, x.requestsSent, x.responsesReceived, x.bytesSent, x.bytesReceived].join(' '); })].join(' | ')); }
    return out.join(' // '); })()`).catch(String);
  check('it opens and asks for the TV', await P.sees(`!document.getElementById('scan').hidden && document.getElementById('app').hidden && document.getElementById('pair').hidden && document.getElementById('pasteForm').hidden`)); await P.shot('app-scan.png');
  const square = await A.square(), take = (p, text) => p.js(`take(way.read(${JSON.stringify(text)}))`);
  if (jsqr) {
    fs.writeFileSync(films, film('https://example.com/')); await P.press('#scanStart');
    check('a square that is no TV is said to be none', await P.sees(`document.getElementById('scanSaid').textContent.includes('مال کاشی نیست')`, 15)); await P.shot('app-camera.png');
    await P.js(`closeEye()`); fs.writeFileSync(films, film(square)); await P.press('#scanStart');
  } else await take(P, square);
  check('the TV is found, and only this phone\'s name is asked for', await P.sees(`!document.getElementById('pair').hidden && document.getElementById('scan').hidden && document.getElementById('code').closest('label').hidden && document.getElementById('tvName').parentNode.hidden && document.getElementById('pairBack').hidden`, 15)); await P.shot('app-name.png');
  await pair(P, { phoneName: 'مامان‌بزرگ' });
  check('it is paired, and the remote shows', await P.sees(`${HOME} && !state.vpn.error && document.getElementById('which').textContent === 'متصل به تلویزیون'`), await tells());
  const first = await P.js(`way.token`);
  await P.press('#tiles .tile:nth-child(2)'); check('a tile opens its app', await until(async () => (await A.tv()).showing === 'فیلیمو'));
  await P.js(`go('keys')`); check('the TV shows on it', await P.sees(`!document.getElementById('live').hidden`)); await P.shot('app-live.png');
  await P.js(`go('home')`); await P.press('[data-key=home]');

  // ---- a server of the VPN is read off another screen by the same camera, which is let go of after it
  await P.js(`go('more'); go('vpnPage')`); check('the servers have a camera here', await P.sees(`!$('serverScan').hidden && document.querySelectorAll('#serverList .server').length === 9`));
  if (jsqr) {
    const eye = `$('serverEye')`, let_go = `${eye}.hidden && !eye && !${eye}.firstElementChild.srcObject && $('serverScan').getAttribute('aria-expanded') === 'false'`;
    fs.writeFileSync(films, film('سلام')); await P.press('#serverScan');
    check('a square that is no server is said to be none, and it looks on', await P.sees(`$('toast').textContent.includes('مال فیلترشکن نیست') && !${eye}.hidden`, 15)); await P.shot('app-server.png');
    check('what the camera sees is on the screen', await P.js(`(() => { const r = ${eye}.getBoundingClientRect(); return r.height > 100 && r.top >= 0 && r.bottom <= innerHeight; })()`), await P.js(`JSON.stringify(${eye}.getBoundingClientRect())`));
    await P.press('#serverScan'); check('closed, the camera is let go of', await P.js(let_go));
    fs.writeFileSync(films, film('vless://a@b.example:443#scanned')); await P.press('#serverScan');
    check('a server is added from its square', await P.sees(`${let_go} && [...document.querySelectorAll('.server b')].some((b) => b.textContent === 'scanned')`, 15), await P.js(`$('toast').textContent`));
    await P.press('#serverScan'); await P.sees(`!${eye}.hidden && eye`); await P.js(`back()`); check('and with the page the camera goes too', await P.sees(let_go));
  }
  await P.js(`go('home')`);

  // ---- a film goes over the line, in pieces, and on from where it was when the line is gone in the middle
  const hers = path.join(dir, 'Dar.Barouye.Elly.2009.mkv'), bytes = crypto.randomBytes(7e6), sum = crypto.createHash('md5').update(bytes).digest('hex'), sent = async (name) => (await A.tv()).films.find((f) => f.name === name); fs.writeFileSync(hers, bytes);
  await P.js(`go('films')`); await P.sees(`document.querySelectorAll('#filmList li').length === 4`); check('a film\'s picture comes over the line', await P.sees(`$('filmList').querySelector('img')?.naturalWidth > 0`)); await P.shot('app-films.png');
  await P.js(`{ const r = way.request.bind(way); window.pieces = []; way.request = async (p, o) => { if (!p.startsWith('films/piece')) return r(p, o); pieces.push(Number(/at=(\\d+)/.exec(p)[1])); if (pieces.length === 2) { const sent = r(p, o); pcs.at(-1).close(); return sent; } return r(p, o); }; }`);
  await P.files('#filmFiles', [hers]); await P.sees(`!$('newFilm').hidden`); await P.press('#newGo');
  check('a film is sent over the line, though it broke', await until(async () => (({ state, sum: s }) => state === 'ready' && s === sum)(await sent('Dar.Barouye.Elly.2009.mkv') || {}), 40), JSON.stringify([await sent('Dar.Barouye.Elly.2009.mkv'), await P.js(`[pieces, jobs.length, !!way.line?.up]`)]));
  check('and went on where it was', await P.js(`pieces[1] === 2097152 && pieces.slice(2).every((at) => at >= 2097152) && !onItsWay()`), await P.js(`pieces.join()`)); await P.js(`go('home')`); await P.sees(`misses === 0 && way.line?.up`);

  // ---- a voice is recorded, heard and sent: the page's own content policy (tools/site.js) must let it be played
  await P.js(`window.blocked = []; document.addEventListener('securitypolicyviolation', (e) => blocked.push(e.violatedDirective)); go('more'); go('sayPage')`); await P.press('#voiceSound'); await P.press('#tapeGo'); await P.sees(`tape?.step === 'on' && performance.now() - tape.began > 1500`); await P.press('#tapeGo');
  await P.sees(`tape?.step === 'done'`); await P.cdp('Runtime.evaluate', { expression: `$('tapePlay').click()`, userGesture: true });          // no page may make a sound before a finger
  check('a recording can be heard in the app before it goes', await P.sees(`shown.p.currentTime > .3 && !shown.p.error && !blocked.length`), await P.js(`blocked.join() + ' ' + shown?.p.error?.message`));
  await P.press('#tapeSend'); check('and goes over the line', await until(async () => (await A.tv()).voice.all.some((m) => m.got === m.size && m.size > 3000)), JSON.stringify((await A.tv()).voice)); await A.tv({ voice: { put: [] } }); await P.js(`go('home')`); await P.sees(`!parcels.length`);

  // ---- it opens with no internet at all
  const icons = await P.js(`fetch('manifest.json').then((r) => r.json()).then((m) => Promise.all(m.icons.map((i) => fetch(i.src).then((r) => r.blob()).then(createImageBitmap).then((b) => b.width + 'x' + b.height === i.sizes)))).then((a) => a.every(Boolean), String)`);
  check('its icons are there, so that it can be installed', icons === true, icons);
  check('all of it is kept on the phone', await P.js(`navigator.serviceWorker.ready.then(async () => { const c = await caches.open((await caches.keys())[0]); return (await c.keys()).length; })`) > 20);
  web.closeAllConnections(); await new Promise((r) => web.close(r));
  await P.js(`location.reload()`); await sleep(500);
  check('it opens without the internet', await P.sees(`${HOME} && way.line?.up`, 15));

  // ---- a video is shared with it in YouTube: also that address opens without the internet, and the TV gets it once
  await P.cdp('Page.addScriptToEvaluateOnNewDocument', { source: PLAYS });
  await shares(P, { 'shared-title': 'آواز', 'shared-text': `این را ببین:\n${SONG} خیلی خوب است` });
  check('what is shared goes to the TV, without the internet too', await P.sees(`${HOME} && sessionStorage.played`, 15) && await played(P) === `این را ببین:\n${SONG} خیلی خوب است\nآواز|`, await played(P));
  check('the address is clean after it', await P.js(`location.href`) === app(), await P.js(`location.href`)); const once = await played(P);
  await P.js(`location.reload()`); await sleep(500); await P.sees(`${HOME} && spoke`, 15); await sleep(600); check('and opened anew it plays nothing', await played(P) === once && await P.js(`handedOver === null && $('toast').hidden`), await played(P));

  // ---- another network: it says so, a new scan is right there, and it finds its way back alone
  await A.stop();
  const LOST = `!document.getElementById('lost').hidden && document.getElementById('app').hidden`;
  let t = Date.now(); check('without the TV it says so', await P.sees(`${LOST} && document.getElementById('lostWhat').textContent === 'به تلویزیون وصل نیستم' && document.getElementById('others').hidden`, 25), `${Date.now() - t} ms`); await P.shot('app-lost.png');
  check('it can be scanned again from there', await P.js(`(() => { $('rescan').click(); const open = !$('scan').hidden && $('lost').hidden; $('scanStop').click(); return open && $('scan').hidden && !$('lost').hidden; })()`));
  await P.js(`location.reload()`); await sleep(500);
  check('and opens on a wrong network too', await P.sees(LOST, 12));
  await A.start(); t = Date.now();
  check('it comes back by itself', await P.sees(`document.getElementById('lost').hidden && !document.getElementById('app').hidden && way.line?.up`, 20), `${Date.now() - t} ms`);
  serve();

  // ---- shared before the TV is there: it waits for it, but not for long
  await P.js(`sessionStorage.clear()`); await A.stop(); await shares(P, { 'shared-text': SONG });
  check('shared while the TV is not there, it says that it waits', await P.sees(`${LOST} && ${says('به تلویزیون که وصل شدم، می‌فرستمش')} && unsaved()`, 15) && await played(P) === '', await P.js(`$('toast').textContent`)); await P.shot('app-share-waits.png'); await sleep(4000);
  check('and goes on saying it', await P.js(says('به تلویزیون که وصل شدم، می‌فرستمش'))); await A.start();
  check('then it goes there', await P.sees(`!$('app').hidden && sessionStorage.played && $('toast').hidden`, 28) && await played(P) === SONG + '|', await played(P));
  // a phone whose TV never comes; meanwhile the others go on
  const W = await phone('waits', '?shared-text=' + encodeURIComponent(SONG), PLAYS + `localStorage.getItem('kashi-tvs') || localStorage.setItem('kashi-tvs', '${JSON.stringify({ open: '0'.repeat(64), came: [], tvs: [{ print: '0'.repeat(64), name: 'تلویزیون', ips: ['10.11.12.14'], away: '', token: 'a'.repeat(64), state: null }] })}');`), waited = Date.now();
  check('it waits for a TV that is not there', await W.sees(says('به تلویزیون که وصل شدم، می‌فرستمش')));

  // ---- other things that are shared
  await P.js(`sessionStorage.clear()`); await shares(P, { 'shared-title': 'خبر', 'shared-text': 'این خبر (https://example.com/a?b=1&c=2).' });
  check('another site\'s link opens on the TV', await P.sees(says('روی تلویزیون باز شد'), 15) && (await A.tv()).showing === 'https://example.com/a?b=1&c=2' && await played(P) === '', (await A.tv()).showing);
  await P.cdp('Page.addScriptToEvaluateOnNewDocument', { source: `if (sessionStorage.no) window.confirm = (t) => { sessionStorage.no = t; return false; };` });
  await P.js(`sessionStorage.no = 1`); await shares(P, { 'shared-text': 'https://example.com/not-this' });
  check('but not before it is asked for', await P.sees(`/example\\.com.* روی تلویزیون باز شود؟$/.test(sessionStorage.no)`, 15) && (await sleep(500), (await A.tv()).showing !== 'https://example.com/not-this'), await P.js(`sessionStorage.no`)); await P.js(`sessionStorage.clear()`);
  await P.js(`localStorage.setItem('kashi-lang', 'en')`); await shares(P, { 'shared-url': 'https://example.com/en' });
  check('and says so in English', await P.sees(says('Opened on the TV'), 15) && (await A.tv()).showing === 'https://example.com/en', await P.js(`$('toast').textContent`));
  await shares(P, { 'shared-text': 'Hello' }); check('without a link it says that', await P.sees(says('I found no link in what you shared. Share the video or the page itself from that app.')), await P.js(`$('toast').textContent`));
  await P.shot('app-share-english.png'); await P.js(`localStorage.removeItem('kashi-lang')`);
  for (const bad of ['سلام', 'javascript:alert(1)', 'file:///sdcard/a.mp4', '']) {
    await shares(P, { 'shared-text': bad }); check(`«${bad}» opens nothing`, await P.sees(says('در چیزی که فرستادی لینکی پیدا نکردم. خود ویدیو یا صفحه را از همان برنامه بفرست.')) && await P.sees(`${HOME} && spoke`, 15) && (await A.tv()).showing === 'https://example.com/en' && await P.js(`location.href`) === app(), await P.js(`$('toast').textContent`));
  } await P.shot('app-share-none.png');
  const FOUND = { 'ببین: https://a.ir/x?y=1، خوب است': 'https://a.ir/x?y=1', 'لینک:HTTP://a.ir/b': 'HTTP://a.ir/b', '«https://a.ir/»': 'https://a.ir/', 'https://fa.wikipedia.org/wiki/شب_(فیلم)!': 'https://fa.wikipedia.org/wiki/شب_(فیلم)',
    'javascript:open("https://a.ir")': '', 'intent://a.ir#Intent;scheme=https;end': '', 'view-source:https://a.ir': '', 'https://': '', 'a.ir/b https://a.ir/c\nhttps://a.ir/d': 'https://a.ir/c' };
  const got = await P.js(`${JSON.stringify(Object.keys(FOUND))}.map(addressIn)`); check('the first web address in a text is taken, and nothing that only holds one', JSON.stringify(got) === JSON.stringify(Object.values(FOUND)), got.join(' | '));
  await A.tv({ key: 'home' });

  // ---- the same TV at another address
  const moved = (...ips) => P.js(`way.saw({ ...state, app: { here: '${ips[0]}-' + way.box.print, all: ${JSON.stringify(ips)} } }); way.again(); way.box.ips.join()`);
  check('it learns every address of the TV', await moved('192.0.2.7', '192.0.2.8') === '192.0.2.7,192.0.2.8'); if (link) await A.stop();
  await take(P, await A.square()); if (link) await A.start();
  check('scanned again, it only takes the new address', await P.sees(`${HOME} && way.box.ips[0] === '${home}' && way.line?.up`, 20) && (await P.js(`way.token`)) === first);
  if (!link) { await moved(OTHERS); check('where another TV has its address now, it is found by its name', await P.sees(`way.line?.up && way.box.ips[0] === '${home}'`)); }

  // ---- a box before 0.4 was told on the TV to pair this phone anew
  const anew = (await A.square()).replace('#', '#m');
  await take(P, anew); check('a square for pairing anew asks again', await P.sees(`!document.getElementById('pair').hidden && document.getElementById('tvName').parentNode.hidden`));
  await P.press('#pairBack'); check('given up, the key before is still there', await P.sees(HOME) && (await P.js(`way.token`)) === first);
  await take(P, anew); await pair(P, { phoneName: 'صدرا' });
  const token = await P.sees(`${HOME} && way.token !== '${first}' && way.token`); check('done, there is a new one', token);

  // ---- a second TV: added, never in place of the first
  await B.tv({ version: '0.4.2' }); const VERSION = { [A.print]: (await A.ask('state', null, token)).version, [B.print]: '0.4.2' };
  const on = (box) => `${HOME} && way.box.print === '${box.print}' && way.line?.up && state.version === '${VERSION[box.print]}'`;
  await take(P, await B.square());
  check('another TV is asked a name for', await P.sees(`!document.getElementById('pair').hidden && !document.getElementById('tvName').parentNode.hidden && document.getElementById('tvName').placeholder === 'تلویزیون ۲' && document.getElementById('phoneName').value === 'صدرا'`)); await P.shot('app-second.png');
  await pair(P, { tvName: 'خانه‌ی خاله' });
  check('it is added and open, and the first keeps its key', await P.sees(`${on(B)} && document.getElementById('which').textContent === 'خانه‌ی خاله' && way.tvs.length === 2 && way.tvs[0].token === '${token}'`, 15), await tells());
  await P.js(`ask('theme', { theme: 3 }).then(refresh)`); await P.sees(`document.documentElement.dataset.theme === '3'`); await P.shot('app-several.png');
  const loud = async () => [(await A.tv()).volume, (await B.tv()).volume], was = (await loud()).join(); await P.js(`press('volup')`);
  check('its keys go to the open one only', await until(async () => { const [a, b] = await loud(); return `${a},${b - 1}` === was; }), was);
  await shares(P, { 'shared-text': 'https://example.com/two' });
  check('what is shared goes to the open one only, by its name', await P.sees(`${on(B)} && ${says('روی «خانه‌ی خاله» باز شد')}`, 15) && (await B.tv()).showing === 'https://example.com/two' && (await A.tv()).showing !== 'https://example.com/two', await P.js(`$('toast').textContent`)); await B.tv({ key: 'home' });
  check('a TV that never came gets nothing: that is said, and it is dropped', await W.sees(`$('toast').textContent === 'به تلویزیون نرسیدم و نفرستادمش. وقتی وصل شد، دوباره بفرست.' && !unsaved()`, 40) && await played(W) === '', `${Date.now() - waited} ms`); await W.shot('app-share-lost.png'); await W.close();

  // ---- what is on one TV is not said of the other, and the phone's own back works here too
  await A.tv({ media: { pkg: 'yt', title: 'آواز', state: 'playing', at: 6e4, length: 6e5, can: ['toggle', 'seek'] } }); await P.js(`openTv('${A.print}')`); await P.sees(`${on(A)} && $('nowTitle').textContent === 'آواز' && !$('nowOpen').hidden`, 15);
  await P.js(`go('more'); go('vpnPage'); go('now')`); await P.sees(`!moving && !$('large').hidden`); await P.js(`openTv('${B.print}')`);
  check('another TV begins at home, without what is on the one before', await P.sees(`${on(B)} && !moving && tab === 'home' && $('large').hidden && $('nowOpen').hidden && !$('strip').inert && history.state.trail.join() === 'home'`, 15), await P.js(`JSON.stringify([tab, trail, history.state])`));
  await A.tv({ media: null });
  await P.press('[data-tab=more]'); await P.press('#moreTvs'); await P.sees(`!moving && !$('tvs').hidden && history.state.trail.join() === 'home,more,own'`); await P.js(`history.back()`);
  check('the phone\'s back leaves the list for the page before it', await P.sees(`!moving && $('tvs').hidden && !$('app').hidden && tab === 'more' && trail.join() === 'home,more'`)); await P.js(`history.back()`); await P.sees(`!moving && tab === 'home'`);

  // ---- the list of them
  await P.press('#which button'); check('the list has both, and says which is open', await P.js(`!$('tvs').hidden && $('app').hidden && [...document.querySelectorAll('#tvs .tv')].map((r) => r.textContent + r.hasAttribute('aria-current')).join() === 'تلویزیونfalse,خانه‌ی خالهtrue'`)); await P.shot('app-tvs.png');
  check('one opens at once, as it was last seen', await P.js(`window.late = 400; document.querySelector('#tvs .tv').click(); ${HOME} && state.version === '${VERSION[A.print]}' && document.documentElement.dataset.theme === '9'`));
  check('and then live, on the only line there is', await P.sees(`${on(A)} && misses === 0 && pcs.filter((p) => p.connectionState === 'connected').length === 1`, 15), await tells());
  // answers and lines of the one before come late
  check('what was asked of one is not answered to another', await P.js(`(async () => { const { n, fieldId } = await ask('screen?after=0&field=0'), asked = ask('screen?after=' + n + '&field=' + fieldId, null, 30).then(() => 'answered', () => 'let go'); await new Promise((r) => setTimeout(r, 300)); openTv('${B.print}'); return Promise.race([asked, new Promise((r) => setTimeout(r, 1500, 'waits'))]); })()`) === 'let go');
  const mixed = await P.js(`(async () => { const bad = []; for (const p of ['${A.print}', '${B.print}', '${A.print}', '${B.print}', '${A.print}']) { openTv(p); await new Promise((r) => setTimeout(r, 120)); }
    for (let i = 0; i < 40; i++) { if (state && state.version !== '${VERSION[A.print]}') bad.push(state.version); await new Promise((r) => setTimeout(r, 50)); } return bad.join(); })()`);
  check('with taps back and forth it stays with the last one', mixed === '' && await P.sees(`${on(A)} && pcs.filter((p) => p.connectionState === 'connected').length === 1`, 15), mixed); await P.js(`window.late = 0`);
  await P.press('#which button'); await P.press('#tvEdit'); await P.shot('app-edit.png');
  await P.js(`{ const i = document.querySelector('#tvs input'); i.value = 'مامان'; i.dispatchEvent(new Event('change')); }`); await P.press('#tvEdit'); await P.press('#tvBack');
  check('it can be given another name', await P.sees(`${HOME} && document.getElementById('which').textContent === 'مامان' && way.tvs[1].name === 'خانه‌ی خاله'`));

  // ---- one of them is out of reach, or no longer takes this phone
  await B.stop(); await P.js(`openTv('${B.print}')`);
  check('it says which one is out of reach, with the other beside it', await P.sees(`${LOST} && document.getElementById('lostWhat').textContent.includes('«خانه‌ی خاله»') && document.querySelector('#others .tv').textContent === 'مامان'`, 12)); await P.shot('app-lost-one.png');
  await shares(P, { 'shared-text': SONG }); check('shared now, it names the one it is for', await P.sees(`${LOST} && ${says('به «خانه‌ی خاله» که وصل شدم، می‌فرستمش')}`, 15), await P.js(`$('toast').textContent`)); await P.shot('app-share-one.png');
  check('and leaves the other TV free to be tapped', await P.js(`(() => { const r = document.querySelector('#others .tv').getBoundingClientRect(); return !!document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2)?.closest('.tv'); })()`));
  await P.press('#others .tv'); check('and that opens the other', await P.sees(on(A), 15)); await B.start();
  check('which does not get what was for the first', await P.sees(says('به «خانه‌ی خاله» نرسیدم و نفرستادمش. وقتی وصل شد، دوباره بفرست.')) && await played(P) === '', await P.js(`$('toast').textContent`));
  const other = (await B.ask('pair', { code: /#(\d+)/.exec(await B.square())[1], name: 'خاله' })).token, { devices } = await B.ask('devices', null, other);
  await B.ask('devices/remove', { id: devices.find((d) => !d.me).id }, other); await P.js(`openTv('${B.print}')`);
  check('taken off a TV, the phone says so', await P.sees(`${LOST} && document.getElementById('lostWhat').textContent.includes('دیگر') && document.getElementById('again').hidden && !document.getElementById('rescan').hidden && !way.token`)); await P.shot('app-removed.png');
  check('the other TV keeps its key', await P.js(`way.tvs[0].token === '${token}'`));
  await P.press('#lostRemove'); check('that one is taken off the phone, and the other opens', await P.sees(`${on(A)} && way.tvs.length === 1 && document.getElementById('which').textContent === 'متصل به مامان'`, 15));

  // ---- shared on a phone that has no TV yet; and nobody but the phone hears what is shared
  const N = await phone('none', '?shared-text=' + encodeURIComponent(SONG), PLAYS);
  check('without a TV it says to connect one first', await N.sees(`!$('scan').hidden && ${says('این گوشی هنوز به تلویزیونی وصل نیست. اول وصلش کن، بعد دوباره بفرست.')}`) && await N.js(`location.href`) === app('none'), await N.js(`$('toast').textContent`)); await N.shot('app-share-no-tv.png');
  await take(N, await A.square()); await pair(N, { phoneName: 'خاله' }); await N.sees(`${on(A)} && spoke`, 15); await sleep(600); check('and once there is one, nothing plays by itself', await played(N) === '', await played(N));
  const manifest = (await P.cdp('Page.getAppManifest')).result; check('Chrome takes the manifest as it is', manifest.url === app() + 'manifest.json' && !manifest.errors.length && /shared-text/.test(manifest.data), JSON.stringify([manifest.url, manifest.errors]));
  check('the link was never heard of outside the phone', heard.some((h) => h.startsWith('localhost')) && !heard.some((h) => h.startsWith('localhost') && h.includes('shared-')), heard.find((h) => h.startsWith('localhost') && h.includes('shared-')));
  await N.js(`navigator.serviceWorker.ready.then(() => caches.keys()).then((all) => Promise.all(all.map((n) => caches.delete(n))))`); const from = heard.length;
  await shares(N, { 'shared-text': SONG }, 'none'); check('nor where the phone has thrown the app\'s files away', await N.sees(`!$('app').hidden && sessionStorage.played`, 15) && heard.length > from && !heard.slice(from).some((h) => h.includes('shared-')), heard.slice(from).join(' / ')); await N.close();

  // ---- from another city, by the relay
  bridge = createBridge(); bridge.socket.bind(RELAY);
  relay = createRelay({ key: KEY, version: '0.8.1', web: path.join(root, 'web', 'remote'), bridge }).listen(RELAY);
  await P.js(`ask('away', ${JSON.stringify({ url: `http://${home}:${RELAY}`, key: KEY })}, 25)`);
  const away = await P.sees(`way.box.away.includes('/b/') && way.box.away`); check('it learns of the relay', away);
  check('it knows its own version and the relay\'s', await P.sees(`/برنامه‌ی گوشی .?0\\.8\\.2.? · رله .?0\\.8\\.1/.test(document.getElementById('partsText').textContent)`), await P.js(`document.getElementById('partsText').textContent`));
  check('where it is on no TV too', await P.js(`[...document.querySelectorAll('.alone bdi')].map((b) => b.textContent).join()`) === '0.8.2,0.8.2,0.8.2');
  if (link) {
    // tests/far.js has the real modems; here is what the app makes of such a line
    await P.js(`window.elsewhere = true; way.again(); 1`);
    check('from afar it has a line of its own to the TV', await P.sees(`way.away && way.line?.far && way.line.up && misses === 0 && way.how().then((h) => h === 'straight')`, 20), await P.js(`way.how()`));
    await P.js(`go('phonesPage')`); check('and says so', await P.sees(`document.getElementById('awayText').textContent === FAR.straight && !document.getElementById('fromPhone').hidden && document.getElementById('awayOff').hidden`)); await P.shot('app-far.png');
    await P.js(`go('home'); window.elsewhere = false; dispatchEvent(new Event('online'))`);
    check('back home it takes the way at home, and no request is lost', await P.sees(`!way.away && way.line?.up && !way.line.far && misses === 0`, 20));
  }
  // ---- «امتحانش کن»: whether it will work from another city, asked before anybody travels
  const tries = async (p, end) => { await p.js(`$('awayTrial').replaceChildren(); $('awayTry').onclick(); 1`); const good = await p.sees(`!$('awayTry').disabled && [...$('awayTrial').children].at(-1)?.textContent.includes('${end}') && $('awayTrial').children.length`, 20); return [good, await p.js(`[...$('awayTrial').children].map((l) => l.className + ' ' + l.textContent).join(' / ')`)]; };
  await P.js(`go('phonesPage')`); let [ran, told] = await tries(P, 'وای‌فای گوشی را خاموش کن'); await P.js(`$('awayTry').scrollIntoView()`); await P.shot('app-try.png');
  check('at home the way from afar is tried, step by step, and it says how to try it in earnest', ran === (link ? 3 : 2) && !told.includes('bad') && /جواب داد، در [۰-۹٬]+ هزارم/.test(told) && (!link || told.includes('راه مستقیم هم باز شد')) && !(await P.js('way.away')), told); await P.js(`go('home')`);
  await A.stop();
  check('away from home it goes by the relay', await P.sees(`way.away && document.getElementById('lost').hidden && misses === 0`, 25));
  const passed = async () => { const { locked, unlocked } = await A.tv(); return [locked > 0, unlocked].join(); };
  await P.js(`go('phonesPage')`); check('locked, and that is said', await P.sees(`$('awayText').textContent === FAR.sealed`, 12) && await passed() === 'true,0', await passed() + ' ' + await P.js(`$('awayText').textContent`));
  await P.js(`go('films')`); check('by the relay alone a film can only be fetched by a link', await P.sees(`$('filmFromPhone').hidden && !$('sendNot').hidden && !$('filmByLink').hidden && document.querySelectorAll('#filmList li').length > 3`, 12)); await P.js(`go('home')`);
  await P.js(`press('volup')`); const before = (await A.tv()).volume; await P.js(`press('volup')`); check('and its keys work there', await until(async () => (await A.tv()).volume > before));

  await P.js(`go('phonesPage')`); [ran, told] = await tries(P, 'از همین‌جا که هستی'); check('tried from there, it says what works and what does not', ran === 3 && /^good .* \/ bad راه مستقیم .* \/ good /.test(told), told);

  // ---- a one-tap link: this site's own page, with nothing for the relay to read
  const { code: lone } = await P.js(`ask('links', { label: 'سلام از لندن', steps: [{ kind: 'message', value: 'سلام' }], days: 1, once: true })`), tap = await P.js(`quick('${lone}')`); await P.js(`go('home')`);
  const Tap = await chrome.page(390, 844, 2, true, tap.replace('//localhost', '//tap.localhost'), `Object.defineProperty(navigator, 'language', { get: () => 'fa-IR' });`);
  check('a one-tap link opens on a phone that never saw Kashi', tap === `${app()}l.html#${lone}-${encodeURIComponent(away)}` && await Tap.sees(`!document.getElementById('do').hidden && document.getElementById('do').textContent === 'سلام از لندن'`, 12) && !(await A.tv()).message, tap + ' ' + await Tap.js(`document.body.innerText`)); await Tap.shot('app-one-tap.png');
  await Tap.press('#do'); check('and does its one thing, locked', await until(async () => (await A.tv()).message) && await Tap.sees(`document.getElementById('said').textContent.includes('انجام شد')`) && await passed() === 'true,0', await passed()); await Tap.close();
  const Tap2 = await chrome.page(390, 844, 2, true, tap, `Object.defineProperty(navigator, 'language', { get: () => 'fa-IR' });`); check('where the app is kept on the phone it is this page too, and says that the link is over', await Tap2.sees(`document.getElementById('said')?.textContent === 'این لینک دیگر کار نمی‌کند'`, 12), await Tap2.js(`document.body.innerText.slice(0, 200)`)); await Tap2.close();

  // ---- an invitation, for a phone that never saw the TV
  const { code } = await P.js(`ask('invite', {})`), invited = `#i=${code}-${home}-${A.print}-${encodeURIComponent(away)}`;
  const F = await phone('far', invited);
  check('who is invited is asked for a name only', await F.sees(`!document.getElementById('pair').hidden && document.getElementById('pairText').textContent.includes('دعوت') && document.getElementById('code').closest('label').hidden && document.getElementById('tvName').parentNode.hidden`)); await F.shot('app-invited.png');
  await pair(F, { phoneName: 'دایی' }); check('and is paired from another city, with nothing for the relay to read', await F.sees(`${HOME} && way.away && location.hash === ''`, 12) && await passed() === 'true,0', await passed() + ' ' + await F.js(`document.getElementById('pairSaid').textContent`));
  const L = await phone('late', invited); await pair(L, { phoneName: 'همسایه' });
  check('a used one says so, and how to go on', await L.sees(`!document.getElementById('pairSaid').hidden && document.getElementById('pairSaid').textContent.includes('دعوت') && document.getElementById('pairSaid').textContent.includes('یکی دیگر') && !way.tvs.length`, 12), await L.js(`document.getElementById('pairSaid').textContent`)); await L.shot('app-used.png');
  const nobody = away.replace(/[0-9a-f]{32}/, '0'.repeat(32));
  await take(L, `#i=${'a'.repeat(32)}-${home}-${A.print}-${encodeURIComponent(nobody)}`); await pair(L, {});
  check('with the box off it says that, and not that the link is used', await L.sees(`document.getElementById('pairSaid').textContent.includes('باکس خاموش است')`, 12), await L.js(`document.getElementById('pairSaid').textContent`)); await L.close();
  await F.js(`way.saw({ ...state, away: { url: '${nobody}' } })`);
  check('the relay is there and the box is not: it says that', await F.sees(`${LOST} && document.getElementById('lostWhy').textContent.includes('باکس خاموش است')`, 12)); await F.js(`way.saw({ ...state, away: { url: '${away}' } }); way.again()`);

  // a TV from before 0.21 takes nothing locked: it is answered as ever, and once it is brought up to date, the same phone goes by the locked way
  await A.tv({ noSeals: true }); const { code: plain } = await A.ask('invite', {}, token), O2 = await phone('older', `#i=${plain}-${home}-${A.print}-${encodeURIComponent(away)}`); await pair(O2, { phoneName: 'دایی' });
  check('with an older TV it works as ever, and says that the relay could read it', !plain.startsWith('5ea1') && await O2.sees(`${HOME} && way.away && way.how().then((h) => h === 'relay')`, 12) && (await A.tv()).unlocked > 0 && await O2.js(`go('phonesPage'); 1`) && await O2.sees(`$('awayText').textContent === FAR.relay`, 12), JSON.stringify([plain.slice(0, 4), await O2.js(`way.how()`), await O2.js(`$('awayText').textContent`)]));
  await A.tv({ noSeals: false }); check('and is locked as soon as the TV can', await O2.sees(`way.how().then((h) => h === 'sealed') && $('awayText').textContent === FAR.sealed`, 12), await O2.js(`way.how()`)); const then = (await A.tv()).unlocked; await sleep(1500); check('from then on all of it', (await A.tv()).unlocked === then); await O2.close();

  // what the relay says for itself takes no phone's key away: only the TV's own word does
  const { devices: all } = await A.ask('devices', null, token), uncle = all.filter((d) => d.name === 'دایی');
  for (const d of uncle) await A.ask('devices/remove', { id: d.id }, token);
  check('taken off meanwhile, it says so and keeps its key until the TV itself says it', uncle.length > 0 && await F.sees(`${LOST} && $('lostWhy').textContent.includes('رله می‌گوید') && way.token`, 15), await F.js(`$('lostWhy').textContent`)); await F.close();

  // ---- an iPhone's icon: nothing stored, all of it in the address it was made with
  const ICON = `#k=${token}-${home}-${A.print}-${encodeURIComponent(away)}`, STANDS = `Object.defineProperty(navigator, 'standalone', { value: true });`;
  const I = await phone('icon', ICON, STANDS), again = async () => { await I.js(`location.reload()`); await sleep(400); await I.sees(`document.readyState === 'complete'`); };
  check('an address with the key is enough, from another city too', await I.sees(`${HOME} && way.away && location.hash === '${ICON}'`, 12));
  await A.start(); check('at home it takes the straight way again', await P.sees(`!way.away && way.line?.up`, 30)); await P.close();
  await I.js(`ownScreen('scan')`); check('a link can be put into it by hand', await I.sees(`!document.getElementById('pasteForm').hidden`));
  await I.js(`closeEye(); $('paste').value = ${JSON.stringify(await B.square())}; $('pasteForm').requestSubmit()`); await pair(I, { phoneName: 'صدرا' }); await I.sees(on(B), 15); await again();
  check('opened again, it stays with the TV opened last', await I.sees(`${on(B)} && way.box.name === 'تلویزیون ۲' && way.tvs[0].token === '${token}'`, 15));
  await I.js(`openTv('${A.print}'); keepToken('${'0'.repeat(64)}')`); await again();
  check('an icon made before a new pairing does not bring the old key back', await I.sees(`way.box.print === '${A.print}' && !way.token && ${LOST}`));
  await I.press('#lostRemove'); await again(); check('nor a TV that was taken off', await I.sees(`${on(B)} && way.tvs.length === 1`, 15));
  await I.js(`location.hash = '#k=${other}-${B.at}-${B.print}'`); await sleep(300); check('nor does an address change the key it has', await I.js(`way.token !== '${other}'`)); await I.close();

  // ---- Safari carries the open TV in its address, for the icon that is made there; this one comes from 0.3
  const S = await phone('safari', '', `Object.defineProperty(navigator, 'standalone', { value: false }); if (!localStorage.getItem('kashi-tvs')) { localStorage.setItem('kashi-token', '${token}'); localStorage.setItem('kashi-box', '${JSON.stringify({ ip: home, print: A.print })}'); }`);
  check('what 0.3 kept is taken over', await S.sees(`${on(A)} && !localStorage.getItem('kashi-token')`, 15));
  check('Safari carries it in the address, with the relay', await S.sees(`location.hash === '${ICON}'`), await S.js(`location.hash.slice(-90)`));
  check('and says how to keep the app', await S.sees(`!document.getElementById('install').hidden && !document.getElementById('installIos').hidden && !document.querySelector('link[rel=manifest]')`)); await S.shot('app-iphone.png');
  await take(S, await B.square()); await pair(S, { phoneName: 'صدرا' });
  check('always that of the open TV', await S.sees(`${on(B)} && location.hash === '#k=' + way.token + '-${B.at}-${B.print}'`, 15) && await S.js(`openTv('${A.print}'); location.hash === '${ICON}'`));
  // a manifest there, whenever it comes, has the icon open at the address of before the pairing: no key, no TV
  check('and nothing on the page has the icon open anywhere else', await S.js(`!document.querySelector('link[rel=manifest]')`));
  const S2 = await phone('safari'); await S2.js(`way.remove('${A.print}')`); check('a TV taken off in another tab is gone here too', await S.sees(`${on(B)} && way.tvs.length === 1`, 15)); await S2.close();
  await S.js(`forget()`); check('and none without a key', await S.sees(`${LOST} && document.getElementById('pair').hidden && location.hash === ''`)); await S.close();

  // ---- the second box is another one now, and becomes the one before by its backup: no phone of that one has to scan
  const X = await phone('twice'), G = await phone('hers'), one = { pem: B.pem, print: B.print }; VERSION[B.other.print] = VERSION[B.print]; const tile = JSON.stringify((await B.tv()).tiles);
  await take(X, await A.square()); await pair(X, { phoneName: 'صدرا' }); await X.sees(on(A), 15);
  await take(X, await B.square()); await pair(X, { phoneName: 'صدرا', tvName: 'خانه' }); await X.sees(on(B), 15); await take(G, await B.square()); await pair(G, { phoneName: 'مامان' }); await G.sees(on(B), 15);
  const hersKey = await G.js(`way.token`), xKey = await X.js(`way.token`); await B.ask('away', { url: `http://${home}:${RELAY}`, key: KEY }, xKey); const known = await X.sees(`way.box.away.includes('/b/') && way.box.away`, 12);
  /** Makes one on the phone's page, and leaves it in a file: [the file, its code]. */
  const backup = async (name) => {
    await X.js(`trail = ['home']; turn(); go('more'); go('backupPage')`); await X.sees(`seenBackup`); await X.press('#backupMake'); await X.sees(`newOne`, 25);
    const [bytes, code] = await X.js(`newOne.file.arrayBuffer().then((b) => [btoa(String.fromCharCode(...new Uint8Array(b))), newOne.code])`), f = path.join(dir, name); fs.writeFileSync(f, Buffer.from(bytes, 'base64')); await X.js(`newOne = null; go('home')`); return [f, code];
  };
  const restore = async ([f, code], before = '') => {
    await X.js(`trail = ['home']; turn(); go('more'); go('backupPage')`); await X.files('#backupFiles', [f]); await X.sees(`oldOne`); await X.js(`$('backupTyped').value = '${code}'; $('backupForm').requestSubmit(); ${before}`); await X.sees(`oldOne?.what`, 20); await X.press('#backupYes');
  };
  const old = await backup('one.kashi'); check('a backup goes over the line', fs.statSync(old[0]).size > 1000);
  await B.ask('away', { url: '' }, xKey); await B.as(B.other, { print: B.other.print, secret: 'a new box', phones: [], theme: 2 });
  check('a new box in its place is not the one before', await X.sees(LOST, 25) && await G.sees(LOST, 25));
  await take(X, await B.square()); await pair(X, { phoneName: 'صدرا' }); check('it is scanned as another TV', await X.sees(`${on(B)} && way.tvs.length === 3 && way.box.name !== 'خانه'`, 15), await X.js(`way.tvs.map((b) => b.name).join()`)); const young = await X.js(`way.token`), newer = await backup('new.kashi');
  await restore(old); check('while it starts anew the page says so, and not that the TV is gone', await X.sees(`turning && way.box.print === '${one.print}' && $('lost').hidden && !$('backupPage').hidden`, 10)); await X.cdp('Page.bringToFront'); await X.shot('app-backup.png');
  await until(async () => (await B.tv()).backup.gone, 15); await B.as(one);
  check('the phone goes over to it with no scan', await X.sees(`${on(B).replace(HOME, `!$('app').hidden && $('pair').hidden`)} && drawnStep === 'back' && way.token === '${young}'`, 40), await X.js(`JSON.stringify([way.box?.print?.slice(0, 4), way.line?.up, misses, drawnStep])`)); await X.shot('app-backup-back.png');
  check('two entries for one TV are one again, by its old name and in its old place', await X.js(`JSON.stringify(way.tvs.map((b) => [b.name, b.print, 'next' in b]))`) === JSON.stringify([[await X.js(`way.tvs[0].name`), A.print, false], ['خانه', one.print, false]]), await X.js(`way.tvs.map((b) => b.name).join()`));
  check('its name at the relay is the one before, too', await X.sees(`way.box.away === '${known}'`, 12) && await until(() => fetch(`${known}api/state`).then((r) => r.status === 401), 12), await X.js(`way.box.away === '${known}'`));
  check('and the other phone is back by itself', await G.sees(`${on(B)} && way.token === '${hersKey}' && $('lost').hidden`, 40) && JSON.stringify((await B.tv()).tiles) === tile, await G.js(`JSON.stringify([way.box?.print?.slice(0, 4), way.line?.up, misses, $('app').hidden, $('pair').hidden, $('lost').hidden, state?.version])`)); await G.close();

  // ---- the page is closed before the answer comes: the phone looks for it as both
  await restore(newer, `{ const go = way.request.bind(way); way.request = async (p, o) => { const r = await go(p, o); if (p === 'backup/restore') { location.reload(); await new Promise(() => {}); } return r; }; }`);
  await until(async () => (await B.tv()).backup.gone, 15); await B.as(B.other);
  check('a phone that missed the answer finds it all the same', await X.sees(`${on(B)} && way.tvs.length === 2 && way.box.name === 'خانه' && !way.box.next`, 60), await X.js(`JSON.stringify([way.box?.print?.slice(0, 4), way.box?.next?.print?.slice(0, 4), way.line?.up, misses])`)); await X.close();

  // ---- the box's own page leads a phone that was paired there to the app
  const O = await chrome.page(390, 844, 2, true, `http://localhost:${A.sim}/#k=${token}`);
  check('the old page offers the app', await O.sees(`!document.getElementById('appOffer').hidden`) && (await O.js(`document.getElementById('appLink').href`)).startsWith(`${app()}#k=${token}-${home}-${A.print}`));
})().catch((e) => check('the run finished', false, e.stack))
  .finally(() => done('App', () => { kids.forEach((k) => k.kill()); for (const b of [A, B]) { b.child?.kill(); b.server?.closeAllConnections(); b.server?.close(); b.calls?.close(); } bridge?.socket.close(); chrome?.close(); for (const s of [web, relay]) { s?.closeAllConnections(); s?.close(); } }));
