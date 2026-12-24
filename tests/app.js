'use strict';
// The phones' app as it is published (tools/site.js), in a real Chrome, with the real link and the simulator as the box:
//   node tests/app.js <jsQR.js> <kashilink>
//   node tests/app.js                  without the two: a stand-in for the line, and no camera
const { spawn } = require('child_process'), fs = require('fs'), os = require('os'), path = require('path'), http = require('http');
const { browser, check, done, sleep, until } = require('./chrome.js'), { film } = require('./qr.js');
const { createRelay } = require('../relay/server.js'), { site } = require('../tools/site.js');
const root = path.join(__dirname, '..'), [jsqr, link] = process.argv.slice(2).map((p) => path.resolve(p));
const SIM = 8801, UDP = 8766, SITE = 8803, STAND = 8804, RELAY = 8805, DEBUG = 9398, KEY = 'a-key-for-this-test', CODE = /./;
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'kashi-app-')), shots = process.env.SHOTS || null, films = path.join(dir, 'tv.y4m');
const home = Object.values(os.networkInterfaces()).flat().find((a) => a.family === 'IPv4' && !a.internal && /^(10|192\.168|172\.(1[6-9]|2\d|3[01]))\./.test(a.address))?.address || '127.0.0.1';
const TYPES = { html: 'text/html', js: 'text/javascript', css: 'text/css', json: 'application/manifest+json', png: 'image/png', webp: 'image/webp', ttf: 'font/ttf', txt: 'text/plain' };
const tv = (o) => fetch(`http://127.0.0.1:${SIM}/sim/tv`, o && { method: 'POST', body: JSON.stringify(o) }).then((r) => r.json());
const APP = `http://localhost:${SITE}/kashi-tv/`;

const kids = []; let chrome, relay, web, stand, print = 'ab'.repeat(32);
/** The box's end of the line; without the program, something that answers as it would. */
const line = {
  async start() {
    if (!link) { stand = http.createServer(async (q, r) => {
      r.setHeader('Access-Control-Allow-Origin', '*'); r.setHeader('Access-Control-Allow-Headers', '*');
      if (q.method === 'OPTIONS') return r.end();
      const body = []; for await (const c of q) body.push(c);
      const a = await fetch(`http://127.0.0.1:${SIM}${q.url}`, { method: q.method, headers: { Authorization: q.headers.authorization || '' }, body: q.method === 'POST' ? Buffer.concat(body) : undefined });
      r.writeHead(a.status, { 'Content-Type': a.headers.get('content-type') }); r.end(Buffer.from(await a.arrayBuffer()));
    }).listen(STAND); return; }
    this.child = spawn(link, ['-listen', ':' + UDP, '-http', `http://127.0.0.1:${SIM}`, '-key', path.join(dir, 'link.pem')], { stdio: ['pipe', 'pipe', 'inherit'] });
    this.child.stdin.write(home + '\n'); print = JSON.parse(await new Promise((r) => this.child.stdout.once('data', r))).print;
  },
  async stop() { if (link) { this.child.stdin.end(); await new Promise((r) => this.child.once('exit', r)); } else { stand.closeAllConnections(); await new Promise((r) => stand.close(r)); } }
};
const STANDIN = `class Line { static async open() { await fetch('http://localhost:${STAND}/api/state'); const l = new Line(); l.up = true; return l; }
  close() { this.up = false; } async call(p, o) { if (!p.startsWith('api/')) throw new Error('refused'); try { return await fetch('http://localhost:${STAND}/' + p, o); } catch (e) { if (e.name !== 'AbortError') this.up = false; throw e; } } }`;

function serve() {
  web = http.createServer((q, r) => {
    const f = path.join(dir, 'site', q.url.split('?')[0].replace('/kashi-tv/', '') || 'index.html');
    if (!q.url.startsWith('/kashi-tv/') || !fs.existsSync(f)) { r.writeHead(404); return r.end(); }
    r.writeHead(200, { 'Content-Type': TYPES[f.split('.').pop()] }); r.end(fs.readFileSync(f));
  }).listen(SITE);
}

(async () => {
  fs.writeFileSync(path.join(dir, 'none.js'), ''); site(path.join(dir, 'site'), jsqr || path.join(dir, 'none.js'));
  if (!link) {
    fs.writeFileSync(path.join(dir, 'site', 'line.js'), STANDIN);
    const f = path.join(dir, 'site', 'index.html'); fs.writeFileSync(f, fs.readFileSync(f, 'utf8').replace("connect-src 'self' https:", 'connect-src *'));
  } else { const f = path.join(dir, 'site', 'index.html'); fs.writeFileSync(f, fs.readFileSync(f, 'utf8').replace("connect-src 'self' https:", `connect-src 'self' http://127.0.0.1:${RELAY}`)); }
  serve(); await line.start();
  kids.push(spawn(process.execPath, [path.join(root, 'sim/server.js')], { env: { ...process.env, PORT: SIM, HERE: `${home}-${print}`, SITE: APP }, stdio: 'ignore' }));
  await until(() => tv());
  chrome = await browser(DEBUG, shots, '--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream', '--use-file-for-fake-video-capture=' + films);
  const { page } = chrome;

  // ---- the first time: the TV is found by the camera, and only a name is asked for
  // what became of each line, for a failure to tell
  const P = await page(390, 844, 2, true, APP, `window.pcs = []; { const R = RTCPeerConnection; window.RTCPeerConnection = class extends R { constructor(...a) { super(...a); pcs.push(this); } }; }`);
  const lines = () => P.js(`(async () => { const out = [document.getElementById('toast')?.textContent, JSON.stringify(way.box), document.getElementById('code').value];
    for (const p of pcs) { const s = [...(await p.getStats()).values()], c = Object.fromEntries(s.map((x) => [x.id, x])); out.push([p.connectionState, p.iceConnectionState, p.sctp?.transport?.state, p.sctp?.state,
      ...s.filter((x) => x.type === 'candidate-pair').map((x) => { const l = c[x.localCandidateId] || {}, r = c[x.remoteCandidateId] || {}; return [l.address, l.port, l.networkType, '>', r.address, r.port, x.state, x.nominated, x.requestsSent, x.responsesReceived, x.bytesSent, x.bytesReceived].join(' '); })].join(' | ')); }
    return out.join(' // '); })()`).catch(String);
  check('it opens and asks for the TV', await P.sees(`!document.getElementById('scan').hidden && document.getElementById('app').hidden && document.getElementById('pair').hidden`)); await P.shot('app-scan.png');
  await tv({ focus: 4 }); const { code } = await tv(), square = `https://sadrazkh.github.io/kashi-tv/#${code}-${home}-${print}`;
  if (jsqr) {
    fs.writeFileSync(films, film('https://example.com/')); await P.press('#scanStart');
    check('a square that is no TV is said to be none', await P.sees(`document.getElementById('scanSaid').textContent.includes('مال کاشی نیست')`, 15)); await P.shot('app-camera.png');
    await P.js(`closeEye()`); fs.writeFileSync(films, film(square)); await P.press('#scanStart');
  } else await P.js(`take(way.read(${JSON.stringify(square)}))`);
  check('the TV is found', await P.sees(`!document.getElementById('pair').hidden && document.getElementById('scan').hidden && document.getElementById('code').closest('label').hidden`, 15)); await P.shot('app-name.png');
  await P.fill({ phoneName: 'مامان‌بزرگ' }); await P.press('#pairForm button');
  check('it is paired, and the remote shows', await P.sees(`document.querySelectorAll('.tile').length === 4 && !document.getElementById('app').hidden && !state.vpn.error`), await lines());
  const first = await P.js(`localStorage.getItem('kashi-token')`);
  await P.press('.tile'); check('a tile opens its app', await until(async () => (await tv()).showing === 'YouTube'));
  await P.js(`go('keys')`); check('the TV shows on it', await P.sees(`!document.getElementById('live').hidden`)); await P.shot('app-live.png');
  await P.js(`go('home')`); await P.press('[data-key=home]');

  // ---- it opens with no internet at all
  const icons = await P.js(`fetch('manifest.json').then((r) => r.json()).then((m) => Promise.all(m.icons.map((i) => fetch(i.src).then((r) => r.blob()).then(createImageBitmap).then((b) => b.width + 'x' + b.height === i.sizes)))).then((a) => a.every(Boolean), String)`);
  check('its icons are there, so that it can be installed', icons === true, icons);
  check('all of it is kept on the phone', await P.js(`navigator.serviceWorker.ready.then(async () => { const c = await caches.open((await caches.keys())[0]); return (await c.keys()).length; })`) > 20);
  web.closeAllConnections(); await new Promise((r) => web.close(r));
  await P.js(`location.reload()`); await sleep(500);
  check('it opens without the internet', await P.sees(`document.querySelectorAll('.tile').length === 4 && !document.getElementById('app').hidden && way.line?.up`));

  // ---- another network: it says so, and finds its way back alone
  await line.stop();
  let t = Date.now(); check('without the TV it says so', await P.sees(`!document.getElementById('lost').hidden && document.getElementById('app').hidden`, 25), `${Date.now() - t} ms`); await P.shot('app-lost.png');
  await P.js(`location.reload()`); await sleep(500);
  check('and opens on a wrong network too', await P.sees(`!document.getElementById('lost').hidden`, 12));
  await line.start(); t = Date.now();
  check('it comes back by itself', await P.sees(`document.getElementById('lost').hidden && !document.getElementById('app').hidden && way.line?.up`, 20), `${Date.now() - t} ms`);
  serve();

  // ---- the same TV at another address: the square again, with no new pairing
  await P.js(`way.keep({ ...way.box, ip: '192.0.2.7' })`); if (link) await line.stop();
  await P.js(`take(way.read(${JSON.stringify(square)}))`); if (link) await line.start();
  check('scanned again, it only takes the new address', await P.sees(`!document.getElementById('app').hidden && way.box.ip === '${home}' && way.line?.up`, 20) && (await P.js(`localStorage.getItem('kashi-token')`)) === first);

  // ---- told on the TV to be the manager, it pairs once more
  if ((await tv()).code) await tv({ key: 'back' }); await tv({ key: 'home' }); const { code: second } = await tv({ focus: 4 }); await tv({ ownerNext: true });
  await P.js(`take(way.read(${JSON.stringify(square.replace('#' + code, '#m' + second))}))`);
  check('to become the manager it pairs again', await P.sees(`!document.getElementById('pair').hidden`));
  await P.fill({ phoneName: 'صدرا' }); await P.press('#pairForm button');
  const token = await P.sees(`document.getElementById('pair').hidden && state?.owner && localStorage.getItem('kashi-token') !== '${first}' && localStorage.getItem('kashi-token')`);
  check('and is it', token);

  // ---- from another city, by the relay
  relay = createRelay({ key: KEY, web: path.join(root, 'web', 'remote') }).listen(RELAY);
  await P.js(`ask('away', ${JSON.stringify({ url: `http://127.0.0.1:${RELAY}`, key: KEY })}, 25)`);
  check('it learns of the relay', await P.sees(`way.box.away?.includes('/b/')`));
  await line.stop();
  check('away from home it goes by the relay', await P.sees(`way.away && document.getElementById('lost').hidden && misses === 0`, 25));
  await P.js(`press('volup')`); const before = (await tv()).volume; await P.js(`press('volup')`); check('and its keys work there', await until(async () => (await tv()).volume > before));
  await line.start(); check('at home it takes the straight way again', await P.sees(`!way.away && way.line?.up`, 30));

  // ---- an iPhone's icon: nothing stored, all of it in the address
  const I = await page(390, 844, 2, true, 'about:blank#', null);
  await I.cdp('Page.navigate', { url: `${APP}#k=${token}-${home}-${print}` });
  await I.js(`localStorage.clear()`).catch(() => {}); await I.cdp('Page.reload');
  check('an address with the key is enough', await I.sees(`document.querySelectorAll('.tile').length === 4 && way.line?.up`, 12));
  const S = await page(390, 844, 2, true, APP, `Object.defineProperty(navigator, 'standalone', { value: false }); localStorage.setItem('kashi-token', '${token}'); localStorage.setItem('kashi-box', '${JSON.stringify({ ip: home, print })}');`);
  check('Safari carries it in the address', (await S.js('location.hash')) === `#k=${token}-${home}-${print}`);
  check('and says how to keep the app', await S.sees(`!document.getElementById('install').hidden && !document.getElementById('installIos').hidden && !document.querySelector('link[rel=manifest]')`)); await S.shot('app-iphone.png');

  // an iPhone's icon always opens at the address it was made with
  await I.js(`keepToken('${'0'.repeat(64)}')`); await I.js(`location.reload()`); await sleep(400);
  check('an icon made before a new pairing does not bring the old key back', await I.sees(`document.readyState === 'complete' && location.hash.includes('${token}') && localStorage.getItem('kashi-token') !== '${token}'`));
  await S.js(`forget()`); check('a phone the manager removed looks for the TV again', await S.sees(`!document.getElementById('scan').hidden && document.getElementById('pair').hidden && location.hash === ''`));

  // ---- the box's own page leads a phone that was paired there to the app
  const B = await page(390, 844, 2, true, `http://localhost:${SIM}/#k=${token}`);
  check('the old page offers the app', await B.sees(`!document.getElementById('appOffer').hidden`) && (await B.js(`document.getElementById('appLink').href`)) === `${APP}#k=${token}-${home}-${print}`);
})().catch((e) => check('the run finished', false, e.stack))
  .finally(() => done('App', () => { kids.forEach((k) => k.kill()); line.child?.kill(); chrome?.close(); for (const s of [web, stand, relay]) { s?.closeAllConnections(); s?.close(); } }));
