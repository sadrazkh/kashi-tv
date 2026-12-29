'use strict';
// The straight line between a phone's app and the box (link/, web/app/line.js) in a real browser:
//   node tests/line.js <kashilink>          in Chrome
//   node tests/line.js <kashilink> ios      in the Mobile Safari of a booted iOS simulator
// The browser's page is one of https, as the app is; the box is this machine by its home address.
const { spawn, execFileSync } = require('child_process'), fs = require('fs'), os = require('os'), path = require('path'), http = require('http'), https = require('https');
const { browser, check, done, sleep, until } = require('./chrome.js');
const { createRelay, createBridge } = require('../relay/server.js');
const root = path.join(__dirname, '..'), link = path.resolve(process.argv[2]), ios = process.argv[3] === 'ios';
const SIM = 8795, UDP = 8796, PAGE = 8797, SAFE = 8798, WATCHED = 8799, RELAY = 8810, CALLS = 8811, DEBUG = 9395, dir = fs.mkdtempSync(path.join(os.tmpdir(), `kashi-line-${process.pid}-`));
const home = Object.values(os.networkInterfaces()).flat().find((a) => a.family === 'IPv4' && !a.internal && /^(10|192\.168|172\.(1[6-9]|2\d|3[01]))\./.test(a.address))?.address || '127.0.0.1';
process.env.TELL = '1';                                  // the times too

const tv = (o) => fetch(`http://127.0.0.1:${SIM}/sim/tv`, o && { method: 'POST', body: JSON.stringify(o) }).then((r) => r.json());

/** Runs in the page, with nothing but line.js there. Gives [[what, ok, more], …]. */
async function trial(box, code, long, fresh) {
  const out = [], check = (what, ok, more = '') => out.push([what, !!ok, String(more)]);
  const attempt = async (what, f) => { const t = performance.now(); try { const more = await f(); check(what, true, (more || '') + ' ' + Math.round(performance.now() - t) + ' ms'); } catch (e) { check(what, false, `${e} ${e && e.stack || ''}`); } };      // Safari's stack is without the words
  const must = (ok, why) => { if (!ok) throw new Error(why); };
  let line, token;
  const ask = async (path, o, to = line) => { const r = await to.call('api/' + path, { method: o ? 'POST' : 'GET', headers: { Authorization: 'Bearer ' + token, ...(o && { 'Content-Type': 'application/json' }) }, body: o && JSON.stringify(o) }); return { status: r.status, ...(await r.json()) }; };
  // [fresh]: the first page of a simulator that has just started. It may not come to it in time once; the app asks again then, too
  await attempt('the line opens', async () => { try { line = await Line.open(box, 15); } catch (e) { if (!fresh) throw e; line = await Line.open(box, 15); return `at the second try, after «${e.message}»,`; } });
  if (!line) return out;
  await attempt('the box answers on it', async () => { token = 'x'; const r = await ask('state'); must(r.status === 401 && /[آ-ی]/.test(r.error), JSON.stringify(r)); });
  await attempt('pairing', async () => { const r = await ask('pair', { code, name: 'آیفون' }); must(/^[0-9a-f]{64}$/.test(r.token), JSON.stringify(r)); token = r.token; });
  await attempt('one request', async () => { const r = await ask('state'); must(r.owner === true, JSON.stringify(r).slice(0, 200)); });
  await attempt('thirty at once', async () => { const a = await Promise.all(Array.from({ length: 30 }, () => ask('apps'))); must(a.every((r) => r.apps.length > 3), 'some lost'); });
  await attempt('a photo of 2.5 MB there and back', async () => {
    const b = new Uint8Array(2.5e6).map((_, i) => (i * 7919) >> 5); b[0] = 0xff; b[1] = 0xd8;
    let t = performance.now();
    const r = await line.call('api/photo', { method: 'POST', headers: { Authorization: 'Bearer ' + token, 'Content-Type': 'image/jpeg' }, body: new Blob([b]) }); must(r.ok, r.status);
    const up = performance.now() - t; t = performance.now();
    const name = (await ask('photos')).photos[0], got = await line.call('api/photo?name=' + name, { headers: { Authorization: 'Bearer ' + token } });
    must(got.headers.get('Content-Type') === 'image/jpeg', 'type'); const c = new Uint8Array(await got.arrayBuffer());
    must(c.length === b.length && c.every((v, i) => v === b[i]), 'changed on its way');
    return `up ${Math.round(up)} ms, down ${Math.round(performance.now() - t)} ms,`;
  });
  await attempt('a request given up', async () => {
    const ctl = new AbortController(); const p = line.call('api/apps', { signal: ctl.signal, headers: { Authorization: 'Bearer ' + token } }); ctl.abort();
    must(await p.then(() => false, (e) => e.name === 'AbortError'), 'went on'); must((await ask('state')).status === 200, 'the line is hurt');
  });
  await attempt('only the api is reached', async () => { must(await line.call('sim/tv').then(() => false, () => true), 'answered'); });
  await attempt('a box with another certificate is refused', async () => { must(await Line.open({ ...box, print: '00'.repeat(32) }, 4).then(() => false, () => true), 'opened'); });
  await attempt('a second line beside it, by name too', async () => { const two = await Line.open({ ...box, hosts: ['kashi-00000000.local', '192.0.2.1', ...box.hosts] }, 10); must((await ask('state', null, two)).status === 200, 'no'); two.close(); });
  // an answer to its name depends on the network it is asked on: it is told here, and is no failure
  const t = performance.now(); let named = 'found'; await Line.open({ ...box, hosts: ['kashi-' + box.print.slice(0, 8) + '.local'] }, 8).then((l) => l.close(), (e) => { named = 'NOT found: ' + e.message; });
  check('by its name alone', true, named + ', ' + Math.round(performance.now() - t) + ' ms');
  if (long) await attempt('still there after a quiet while', async () => { await new Promise((r) => setTimeout(r, 36000)); must(line.up && (await ask('state')).status === 200, 'gone'); });
  let left = false; line.onclose = () => { left = true; }; line.close();
  check('it closes, and says so', left && !line.up);
  return out;
}

/** As trial(), for a phone that is not at home: the relay introduces it. The modems between them are in tests/far.js; here is what this browser makes of it. */
async function abroad(box, token) {
  const out = [], own = RTCPeerConnection.prototype.setRemoteDescription;
  for (const way of ['straight', 'bridge']) {
    // a door that stays shut: only the bridge is left
    if (way === 'bridge') RTCPeerConnection.prototype.setRemoteDescription = function (d) { return own.call(this, { ...d, sdp: d.sdp.replace(/ \S+ (\d+ typ srflx)/, ' 192.0.2.66 $1') }); };
    const t = performance.now(); let line;
    try {
      line = await Line.open(box, 15); const ms = Math.round(performance.now() - t), auth = { Authorization: 'Bearer ' + token };
      let how; for (let i = 0; i < 50 && (how = await line.how()) !== way; i++) await new Promise((r) => setTimeout(r, 100));   // the bridge may answer first
      out.push(['from afar, ' + way + ': the line opens', how === way, `${how} ${ms} ms`]);
      out.push([`from afar, ${way}: the box answers on it`, (await line.call('api/state', { headers: auth })).status === 200]);
      out.push([`from afar, ${way}: six digits pair nobody`, (await line.call('api/pair', { method: 'POST', body: '{"code":"123456"}' })).status === 403]);
      const at = performance.now(), sent = await line.call('api/install/file', { method: 'POST', headers: auth, body: new Blob([new Uint8Array(5e6)]) }); out.push([`from afar, ${way}: a file of 5 MB`, sent.status === 200, Math.round(performance.now() - at) + ' ms']);
      line.close();
    } catch (e) { out.push([`from afar, ${way}`, false, String(e && e.stack || e)]); line?.close(); }
  }
  return out;
}

const kids = []; let chrome, home1;
function startLink() {
  const k = spawn(link, ['-listen', ':' + UDP, '-http', `http://127.0.0.1:${SIM}`, '-key', path.join(dir, 'link.pem')], { stdio: ['pipe', 'pipe', 'inherit'] });
  kids.push(k); k.stdin.write(home + '\n'); home1 = k;
  return new Promise((yes, no) => { k.stdout.once('data', (d) => yes({ k, print: JSON.parse(d).print })); k.once('exit', (c) => no(new Error('the link ended: ' + c))); });
}
const newCode = async () => { await tv({ key: 'home' }); if ((await tv()).code) await tv({ key: 'back' }); const { code } = await tv({ focus: 4 }); return code; };

const source = () => fs.readFileSync(path.join(root, 'web/app/line.js'), 'utf8') + ';' + trial + ';' + abroad;
/** A slow phone is asked a second time for a page it still opens: what a page of another run says late is not of this one. */
let results, run = 0;
const serve = async (req, res) => {
  if (req.method === 'POST') { let b = ''; req.on('data', (c) => { b += c; }); const of = new URL(req.url, 'http://x').searchParams.get('run'); req.on('end', () => { if (of === null || Number(of) === run) results?.(JSON.parse(b)); res.end(); }); return; }
  // its code is made as it is opened: one given with the address would be over with the next address
  const q = new URL(req.url, 'http://x').searchParams, code = q.has('box') && !q.has('token') ? await newCode() : '';
  res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
  if (q.has('token')) return res.end(`<!DOCTYPE html><meta charset="utf-8"><title>line</title><p>…</p><script>${source()}
    abroad(${q.get('box')}, '${q.get('token')}').then((r) => fetch('/', { method: 'POST', body: JSON.stringify(r) }));</script>`);
  res.end(q.has('box') ? `<!DOCTYPE html><meta charset="utf-8"><title>line</title><p>…</p><script>${source()}
    trial(${q.get('box')}, ${JSON.stringify(code)}, ${q.get('long')}, ${q.get('fresh')}).catch((e) => [['the page', false, String(e)]]).then((r) => fetch('/?run=${q.get('run')}', { method: 'POST', body: JSON.stringify(r) }));</script>` : '');
};
/** The phone's page itself, with a script of ours behind it that tells how it went: what only that phone's own browser can show. */
const watched = async (req, res) => {
  if (req.url === '/said') return serve(req, res);
  const body = []; for await (const c of req) body.push(c);
  const r = await fetch(`http://localhost:${SIM}${req.url}`, { method: req.method, headers: { Authorization: req.headers.authorization || '' }, body: body.length ? Buffer.concat(body) : undefined });
  let out = Buffer.from(await r.arrayBuffer());
  if (new URL(req.url, 'http://x').pathname === '/') out = out.toString().replace('</body>', `<script>(${remote})().catch((e) => [['the page', false, String(e.stack || e)]]).then((r) => fetch('/said', { method: 'POST', body: JSON.stringify(r) }));</script></body>`);
  res.writeHead(r.status, { 'Content-Type': r.headers.get('content-type') }); res.end(out);
};
async function remote() {
  const out = [], tell = (what, ok, more = '') => out.push([what, !!ok, String(more)]);
  const until = async (f) => { for (let i = 0; i < 100; i++) { if (await f()) return true; await new Promise((r) => setTimeout(r, 150)); } return false; };
  const tv = (o) => fetch('/sim/tv', o && { method: 'POST', body: JSON.stringify(o) }).then((r) => r.json());
  tell('every app of the TV is listed', await until(() => document.querySelectorAll('#allApps button').length === 7));
  go('keys'); const live = $('live');
  tell('the TV\'s picture is drawn', await until(() => !live.hidden && live.dataset.drawn > 0 && live.getContext('2d').getImageData(live.width / 2, live.height / 2, 1, 1).data[3] === 255), `${live.width}x${live.height}`);
  grow(true); await new Promise((r) => setTimeout(r, 900));
  const r = live.getBoundingClientRect(), side = innerHeight > innerWidth, long = side ? r.height : r.width, short = side ? r.width : r.height;
  const part = Math.min(long * 9 / 16, short) ** 2 * 16 / 9 / innerWidth / innerHeight, off = [...document.querySelectorAll('#bar button')].filter((b) => { const q = b.getBoundingClientRect(); return !b.contains(document.elementFromPoint(q.left + q.width / 2, q.top + q.height / 2)); });
  tell('it fills the phone, with its keys', part > 0.6 && !off.length, `${Math.round(part * 100)}% of ${innerWidth}x${innerHeight}, ${off.length} keys out of reach`);
  const k = Math.min(long / live.width, short / live.height) * live.width / 4, x = r.left + r.width / 2 + (side ? 0 : k), y = r.top + r.height / 2 + (side ? k : 0);
  live.setPointerCapture = () => {}; for (const t of ['pointerdown', 'pointerup']) live.dispatchEvent(new PointerEvent(t, { clientX: x, clientY: y, pointerId: 1, bubbles: true }));
  let at; await until(async () => (at = (await tv()).tapped)); tell('a finger on it is there on the TV', at && Math.abs(at.x - 0.75) < 0.02 && Math.abs(at.y - 0.5) < 0.02, JSON.stringify(at));
  const n = Number(live.dataset.drawn); await tv({ key: 'home' }); await tv({ focus: 5 }); tell('it goes on with the TV', await until(() => live.dataset.drawn > n));
  await tv({ field: { id: 9, text: '', hint: 'x', password: false } });
  tell('a place to write in ends it and opens the writing', await until(() => !$('textForm').hidden && !$('app').classList.contains('full'))); await tv({ field: null, key: 'home' });
  // the channels: all of them, on the phone whose browser may forget who looks at the end of a list
  const rows = () => document.querySelectorAll('#channelList li').length; go('channels'); await until(() => groups); pickGroup(''); await until(() => listed?.in === '' && rows() === 30);
  let told = 0; for (const n of document.querySelectorAll('#channelList li')) new IntersectionObserver((seen, w) => { if (seen.some((s) => s.isIntersecting)) { w.disconnect(); told++; } }, { root: null, rootMargin: '0px' }).observe(n);
  const was = told, junk = []; for (let i = 0; i < 40; i++) { junk.length = 0; for (let j = 0; j < 40; j++) junk.push(new Uint8Array(5e5), document.createElement('div')); await new Promise((r) => setTimeout(r, 50)); }
  await until(() => { $('channels').scrollTop = 1e6; return listed && !listed.more; }); const last = rows();
  tell('all of the channels come as one scrolls', last > 60 && $('listMore').hidden && $('listEnd').textContent !== '', last);
  for (let y = 0; y < 30 * 80; y += 300) { $('channels').scrollTop = y; await new Promise((r) => setTimeout(r, 60)); }
  tell('watchers of the first thirty rows that nobody holds', true, `${was} told at once, ${told} of 30 after a while`);
  await tv({ key: 'home' }); hand(true); await new Promise((r) => setTimeout(r, 300)); const q = $('pad').getBoundingClientRect(), s = $('strip').getBoundingClientRect();
  tell('the arrows stand over the bar of that page', $('hand').contains($('pad')) && q.width > 150 && q.bottom <= s.top + 1 && !$('stripBack').hidden, `${Math.round(q.width)} wide, ${Math.round(q.bottom)} over ${Math.round(s.top)}`); hand(false);
  return out;
}
const said = (where, list) => { if (!list) return check(where + ': the page said something', false); for (const [what, ok, more] of list) check(`${where}: ${what}`, ok, more); };

(async () => {
  kids.push(spawn(process.execPath, [path.join(root, 'sim/server.js')], { env: { ...process.env, PORT: SIM, FRESH: '', LINE: `http://127.0.0.1:${CALLS}/` }, stdio: 'ignore' }));
  await until(() => tv());
  const first = await startLink(), { print } = first, box = { hosts: [home], port: UDP, print };
  check('the box has a certificate', /^[0-9a-f]{64}$/.test(print), home);
  http.createServer(serve).listen(PAGE);
  http.createServer((req, res) => { watched(req, res).catch(() => res.destroy()); }).listen(WATCHED);
  const key = async () => (await (await fetch(`http://localhost:${SIM}/api/pair`, { method: 'POST', body: JSON.stringify({ code: await newCode(), name: 'x' }) })).json()).token;
  // a certificate of our own, that the simulator is told to trust
  const ssl = (...a) => execFileSync('openssl', a, { cwd: dir, stdio: 'ignore' });
  fs.writeFileSync(path.join(dir, 'v3.cnf'), 'basicConstraints=CA:FALSE\nextendedKeyUsage=serverAuth\nsubjectAltName=DNS:localhost\n');
  ssl('req', '-x509', '-newkey', 'rsa:2048', '-nodes', '-keyout', 'ca.key', '-out', 'ca.pem', '-days', '30', '-subj', '/CN=Kashi test');
  ssl('req', '-newkey', 'rsa:2048', '-nodes', '-keyout', 'web.key', '-out', 'web.csr', '-subj', '/CN=localhost');
  ssl('x509', '-req', '-in', 'web.csr', '-CA', 'ca.pem', '-CAkey', 'ca.key', '-CAcreateserial', '-out', 'web.pem', '-days', '30', '-sha256', '-extfile', 'v3.cnf');
  https.createServer({ key: fs.readFileSync(path.join(dir, 'web.key')), cert: fs.readFileSync(path.join(dir, 'web.pem')) }, serve).listen(SAFE);
  // a relay, and the box's app that hands its calls to the link
  http.createServer((q, r) => { let b = ''; q.on('data', (c) => { b += c; }); q.on('end', () => { home1.stdout.once('data', (l) => r.end(l)); home1.stdin.write(b + '\n'); }); }).listen(CALLS);
  const bridge = createBridge(), token = await key(), asked = (what, o) => fetch(`http://localhost:${SIM}/api/${what}`, { method: o ? 'POST' : 'GET', headers: { Authorization: 'Bearer ' + token }, body: o && JSON.stringify(o) }).then((r) => r.json());
  bridge.socket.bind(RELAY); createRelay({ key: 'a-key-for-this-test', web: path.join(root, 'web/remote'), bridge }).listen(RELAY);
  await asked('away', { url: `http://${home}:${RELAY}`, key: 'a-key-for-this-test' }); const relay = await until(async () => { const { away } = await asked('state'); return away.up && away.url; });
  check('the box has joined a relay', relay, relay);
  const fromAfar = `http://localhost:${PAGE}/?token=${token}&box=${encodeURIComponent(JSON.stringify({ relay, print }))}`;
  const address = (base, long) => `${base}/?box=${encodeURIComponent(JSON.stringify(box))}&run=${run}&long=${long}&fresh=${ios && run === 1}`;

  if (ios) {
    const sim = (...a) => execFileSync('xcrun', ['simctl', ...a], { encoding: 'utf8' });
    sim('keychain', 'booted', 'add-root-cert', path.join(dir, 'ca.pem'));
    for (const [where, base, long] of [['iPhone, http', `http://localhost:${PAGE}`, false], ['iPhone, https', `https://localhost:${SAFE}`, true]]) {
      run++; const list = new Promise((r) => { results = r; }); let got;
      // a simulator just started may be too busy to open a page in time
      for (let i = 0; i < 4 && !got; i++) {
        try { sim('openurl', 'booted', address(base, long)); } catch (e) { console.log(String(e.message).slice(0, 300)); }
        got = await Promise.race([list, sleep(i < 3 ? 100000 : 150000)]);
      }
      said(where, got);
      try { sim('io', 'booted', 'screenshot', path.join(process.env.SHOTS || dir, where.replace(/\W+/g, '-') + '.png')); } catch { /* only a picture */ }
    }
    run++; const list = new Promise((r) => { results = r; }), page = `http://localhost:${WATCHED}/#k=${await key()}`; let got;
    for (let i = 0; i < 3 && !got; i++) { try { sim('openurl', 'booted', page); } catch (e) { console.log(String(e.message).slice(0, 300)); } got = await Promise.race([list, sleep(70000)]); }
    said('iPhone, the remote', got);
    const more = new Promise((r) => { results = r; }); got = null;
    for (let i = 0; i < 3 && !got; i++) { try { sim('openurl', 'booted', fromAfar); } catch (e) { console.log(String(e.message).slice(0, 300)); } got = await Promise.race([more, sleep(60000)]); }
    said('iPhone', got);
    return;
  }

  chrome = await browser(DEBUG, dir);
  const { name, page } = chrome;
  let list = new Promise((r) => { results = r; });
  await page(390, 844, 2, true, `http://localhost:${WATCHED}/#k=${await key()}`); said(name + ', the remote', await Promise.race([list, sleep(60000)]));
  list = new Promise((r) => { results = r; });
  await page(390, 844, 2, true, address(`http://localhost:${PAGE}`, true)); said(name + ', this machine\'s page', await Promise.race([list, sleep(120000)]));
  list = new Promise((r) => { results = r; });
  await page(390, 844, 2, true, fromAfar); said(name, await Promise.race([list, sleep(60000)]));
  // the app's real case: a page from the internet on https, and a box at a home address
  const far = await page(390, 844, 2, true, 'https://example.com/');
  check('a page from the internet is open', await far.js('isSecureContext && location.host') === 'example.com');
  said(name + ', a page of the internet', await far.js(`${source()}; trial(${JSON.stringify(box)}, '${await newCode()}', false)`));
  // the box's program ends and begins again: the page hears of it, and the next line works
  await far.js(`(async () => { window.t = 0; window.line = await Line.open(${JSON.stringify(box)}, 10); line.onclose = () => { window.t = performance.now(); }; })()`);
  first.k.removeAllListeners('exit'); first.k.stdin.end();
  check('it ends with the app', await until(() => first.k.exitCode === 0, 5));
  const t = Date.now(), gone = await until(() => far.js('window.t > 0'), 30); check('the page hears that the line is gone', gone, `${Date.now() - t} ms`);
  const again = await startLink(); check('its certificate is the same', again.print === print);
  check('and a new line opens', await far.js(`Line.open(${JSON.stringify(box)}, 10).then((l) => l.call('api/state')).then((r) => r.status === 401)`));
})().catch((e) => check('the run finished', false, e.stack)).finally(() => done('Line', () => { kids.forEach((k) => k.kill()); chrome?.close(); }));
