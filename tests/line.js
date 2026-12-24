'use strict';
// The straight line between a phone's app and the box (link/, web/app/line.js) in a real browser:
//   node tests/line.js <kashilink>          in Chrome
//   node tests/line.js <kashilink> ios      in the Mobile Safari of a booted iOS simulator
// The browser's page is one of https, as the app is; the box is this machine by its home address.
const { spawn, execFileSync } = require('child_process'), fs = require('fs'), os = require('os'), path = require('path'), http = require('http'), https = require('https');
const { browser, check, done, sleep, until } = require('./chrome.js');
const root = path.join(__dirname, '..'), link = path.resolve(process.argv[2]), ios = process.argv[3] === 'ios';
const SIM = 8795, UDP = 8796, PAGE = 8797, SAFE = 8798, WATCHED = 8799, DEBUG = 9395, dir = fs.mkdtempSync(path.join(os.tmpdir(), 'kashi-line-'));
const home = Object.values(os.networkInterfaces()).flat().find((a) => a.family === 'IPv4' && !a.internal && /^(10|192\.168|172\.(1[6-9]|2\d|3[01]))\./.test(a.address))?.address || '127.0.0.1';
process.env.TELL = '1';                                  // the times too

const tv = (o) => fetch(`http://127.0.0.1:${SIM}/sim/tv`, o && { method: 'POST', body: JSON.stringify(o) }).then((r) => r.json());

/** Runs in the page, with nothing but line.js there. Gives [[what, ok, more], …]. */
async function trial(box, code, long) {
  const out = [], check = (what, ok, more = '') => out.push([what, !!ok, String(more)]);
  const attempt = async (what, f) => { const t = performance.now(); try { const more = await f(); check(what, true, (more || '') + ' ' + Math.round(performance.now() - t) + ' ms'); } catch (e) { check(what, false, e && e.stack || e); } };
  const must = (ok, why) => { if (!ok) throw new Error(why); };
  let line, token;
  const ask = async (path, o, to = line) => { const r = await to.call('api/' + path, { method: o ? 'POST' : 'GET', headers: { Authorization: 'Bearer ' + token, ...(o && { 'Content-Type': 'application/json' }) }, body: o && JSON.stringify(o) }); return { status: r.status, ...(await r.json()) }; };
  await attempt('the line opens', async () => { line = await Line.open(box, 15); });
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

const kids = []; let chrome;
function startLink() {
  const k = spawn(link, ['-listen', ':' + UDP, '-http', `http://127.0.0.1:${SIM}`, '-key', path.join(dir, 'link.pem')], { stdio: ['pipe', 'pipe', 'inherit'] });
  kids.push(k); k.stdin.write(home + '\n');
  return new Promise((yes, no) => { k.stdout.once('data', (d) => yes({ k, print: JSON.parse(d).print })); k.once('exit', (c) => no(new Error('the link ended: ' + c))); });
}
const newCode = async () => { await tv({ key: 'home' }); if ((await tv()).code) await tv({ key: 'back' }); const { code } = await tv({ focus: 4 }); await tv({ ownerNext: true }); return code; };

const source = () => fs.readFileSync(path.join(root, 'web/app/line.js'), 'utf8') + ';' + trial;
let results;
const serve = (req, res) => {
  if (req.method === 'POST') { let b = ''; req.on('data', (c) => { b += c; }); req.on('end', () => { results?.(JSON.parse(b)); res.end(); }); return; }
  const q = new URL(req.url, 'http://x').searchParams;
  res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
  res.end(q.has('box') ? `<!DOCTYPE html><meta charset="utf-8"><title>line</title><p>…</p><script>${source()}
    trial(${q.get('box')}, ${JSON.stringify(q.get('code'))}, ${q.get('long')}).catch((e) => [['the page', false, String(e)]]).then((r) => fetch('/', { method: 'POST', body: JSON.stringify(r) }));</script>` : '');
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
  tell('every app of the TV is listed', await until(() => document.querySelectorAll('#allApps button').length === 6));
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
  return out;
}
const said = (where, list) => { if (!list) return check(where + ': the page said something', false); for (const [what, ok, more] of list) check(`${where}: ${what}`, ok, more); };

(async () => {
  kids.push(spawn(process.execPath, [path.join(root, 'sim/server.js')], { env: { ...process.env, PORT: SIM, FRESH: '' }, stdio: 'ignore' }));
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
  const address = async (base, long) => `${base}/?box=${encodeURIComponent(JSON.stringify(box))}&code=${await newCode()}&long=${long}`;

  if (ios) {
    const sim = (...a) => execFileSync('xcrun', ['simctl', ...a], { encoding: 'utf8' });
    sim('keychain', 'booted', 'add-root-cert', path.join(dir, 'ca.pem'));
    for (const [where, base, long] of [['iPhone, http', `http://localhost:${PAGE}`, false], ['iPhone, https', `https://localhost:${SAFE}`, true]]) {
      const list = new Promise((r) => { results = r; }); let got;
      // a simulator just started may be too busy to open a page in time
      for (let i = 0; i < 4 && !got; i++) {
        try { sim('openurl', 'booted', await address(base, long)); } catch (e) { console.log(String(e.message).slice(0, 300)); }
        got = await Promise.race([list, sleep(i < 3 ? 100000 : 150000)]);
      }
      said(where, got);
      try { sim('io', 'booted', 'screenshot', path.join(process.env.SHOTS || dir, where.replace(/\W+/g, '-') + '.png')); } catch { /* only a picture */ }
    }
    const list = new Promise((r) => { results = r; }), page = `http://localhost:${WATCHED}/#k=${await key()}`; let got;
    for (let i = 0; i < 3 && !got; i++) { try { sim('openurl', 'booted', page); } catch (e) { console.log(String(e.message).slice(0, 300)); } got = await Promise.race([list, sleep(70000)]); }
    said('iPhone, the remote', got);
    return;
  }

  chrome = await browser(DEBUG, dir);
  const { name, page } = chrome;
  let list = new Promise((r) => { results = r; });
  await page(390, 844, 2, true, `http://localhost:${WATCHED}/#k=${await key()}`); said(name + ', the remote', await Promise.race([list, sleep(60000)]));
  list = new Promise((r) => { results = r; });
  await page(390, 844, 2, true, await address(`http://localhost:${PAGE}`, true)); said(name + ', this machine\'s page', await Promise.race([list, sleep(120000)]));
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
