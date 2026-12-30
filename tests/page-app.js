'use strict';
// How light the phones' app is to open and to keep (tools/site.js, web/app/sw.js), in a real Chrome with the simulator as the box:
//   node tests/page-app.js
// Nothing here is measured in seconds, which are another machine's: only what is asked for, when, and how often. tools/weigh.js has the times.
const { spawn } = require('child_process'), fs = require('fs'), http = require('http'), os = require('os'), path = require('path');
const { browser, check, done, sleep, until, port } = require('./chrome.js'), { site } = require('../tools/site.js');
const root = path.join(__dirname, '..'), PORT = port(8985), DEBUG = port(9555), BOX = `http://127.0.0.1:${PORT + 1}`, PRINT = 'ab'.repeat(32), dir = fs.mkdtempSync(path.join(os.tmpdir(), `kashi-page-${process.pid}-`)), out = path.join(dir, 'site');
const TYPES = { html: 'text/html', js: 'text/javascript', css: 'text/css', json: 'application/manifest+json', png: 'image/png', webp: 'image/webp', ttf: 'font/ttf', txt: 'text/plain' };
/** As line.js, over this test's own server. */
const LINE = `class Line { static async open() { const l = new Line(); l.up = true; l.moved = l.queued = 0; return l; } close() { this.up = false; } async call(p, o) { return fetch('/box/' + p, o); } }`;
/** The app of this version, as it is published. */
function publish(version) { fs.writeFileSync(path.join(dir, 'none.js'), ''); site(out, path.join(dir, 'none.js'), version); }

let sim, chrome, web, heard = [], slow = 0; const now = new Set();
(async () => {
  // what is changed in the site's own files for this test is there before their marks are made
  const read = fs.readFileSync, OWN = path.join(root, 'web', 'app', 'line.js'), copy = fs.copyFileSync; fs.copyFileSync = (from, to) => (from === OWN ? fs.writeFileSync(to, LINE) : copy(from, to)); publish('0.0.1');
  sim = spawn(process.execPath, [path.join(root, 'sim/server.js')], { env: { ...process.env, PORT: PORT + 1, HERE: '192.168.1.5-' + PRINT }, stdio: 'ignore' });
  web = http.createServer(async (q, r) => {
    const who = q.headers.host.split('.')[0]; if (q.url.startsWith('/box/')) heard.push({ who, name: 'the box', url: q.url, beside: [] });
    if (q.url.startsWith('/box/')) return void q.pipe(http.request(BOX + q.url.slice(4), { method: q.method, headers: q.headers }, (a) => { r.writeHead(a.statusCode, a.headers); a.pipe(r); }).on('error', () => r.destroy()));
    const name = q.url.replace(/\?.*/, '').replace('/kashi-tv/', '') || 'index.html', f = path.join(out, name); if (!fs.existsSync(f)) { r.writeHead(404); return r.end(); }
    const mine = who + ' ' + name; now.add(mine); heard.push({ who, name, url: q.url, beside: [...now].filter((x) => x.startsWith(who + ' ') && x.endsWith('.js')).map((x) => x.split(' ')[1]) }); if (slow) await sleep(slow); now.delete(mine);
    r.writeHead(200, { 'Content-Type': TYPES[name.split('.').pop()] }); r.end(read(f));
  }).listen(PORT);
  const tv = (o) => fetch(BOX + '/sim/tv', o && { method: 'POST', body: JSON.stringify(o) }).then((r) => r.json()); await until(tv);
  await tv({ focus: 4 }); const { token } = await fetch(BOX + '/api/pair', { method: 'POST', body: JSON.stringify({ code: (await tv()).code, name: 'x' }) }).then((r) => r.json()); await tv({ key: 'home' });
  chrome = await browser(DEBUG, null);
  const phone = (name, lang) => chrome.page(390, 844, 2, true, `http://${name}.localhost:${PORT}/kashi-tv/#k=${token}-192.168.1.5-${PRINT}`, `localStorage.setItem('kashi-lang', '${lang}')`), HOME = `document.querySelectorAll('.tile').length === 4 && !document.getElementById('app').hidden`;

  // ---- the first time, on a slow line
  for (const lang of ['en', 'fa']) {
    heard = []; slow = 150; const P = await phone('first-' + lang, lang); check(`it opens (${lang})`, await P.sees(HOME, 20)); slow = 0;
    // the worker's own have the version in their address; a browser has six lines to one place
    const of = heard.filter((h) => h.who === 'first-' + lang && !h.url.includes('?kashi-')), all = of.map((h) => `${h.name} ${h.beside.length}`).join(', ');
    check('no script waits for the one before it', Math.max(...of.map((h) => h.beside.length)) >= 5, all);
    if (lang === 'en') check('nor one of the English', of.some((h) => h.beside.filter((f) => f.startsWith('en-')).length > 1), all); else check('and who reads Persian brings no English to open it', of.length > 20 && !of.some((h) => h.name.startsWith('en-')));
    const at = (f) => of.findIndex((h) => h.name === f); check('the letters do not wait until there is something to draw', ['500', '800'].every((w) => at(`vazirmatn_${w}.ttf`) >= 0 && at(`vazirmatn_${w}.ttf`) < at('the box')), all);
    await P.close();
  }

  const P = await phone('kept', 'fa'); await P.sees(HOME, 20);
  // ---- a line that is always a little further (style.css): 0 to 1, from where one begins to read, and a film's from the left
  await P.js(`(() => { const b = el('div', { id: 'try' }); b.style.width = '300px'; for (const c of ['', 'still']) { const s = el('div', { className: c }); s.append(meter(.25)); b.append(s); } document.getElementById('app').prepend(b); })()`); await sleep(600);
  const where = () => P.js(`[...document.querySelectorAll('#try .meter')].map((m) => { const a = m.getBoundingClientRect(), i = m.firstChild.getBoundingClientRect(); return [Math.max(a.left, i.left) - a.left, Math.min(a.right, i.right) - a.left].map((x) => Math.round(x / a.width * 100)).join('-'); }).join()`);
  const right = await where(); await P.js(`document.documentElement.dir = 'ltr'`); await sleep(600); check('a quarter of a line is a quarter of it, on its own side', right === '75-100,0-25' && await where() === '0-25,0-25', right + ' / ' + await where());
  await P.cdp('Performance.enable'); const laid = async () => (await P.cdp('Performance.getMetrics')).result.metrics.find((m) => m.name === 'LayoutCount').value;
  await P.js(`Object.defineProperty(document, 'hidden', { get: () => true, configurable: true }); 1`); const from = await laid(); for (let i = 3; i < 9; i++) { await P.js(`for (const m of document.querySelectorAll('#try .meter')) refill(m, ${i / 10})`); await sleep(450); }
  const n = await laid() - from; check('while it moves the page is not laid out anew for each step', n < 20 && (await where()) === '0-80,0-80', `${n} times, ${await where()}`); await P.js(`delete document.hidden; document.getElementById('try').remove()`);
  // ---- a new version brings what is new, and no more
  const caches = () => P.js(`caches.keys().then((all) => all.filter((n) => n.startsWith('kashi-')))`), had = await until(async () => { const c = await caches(); return c.length === 1 && await P.js(`navigator.serviceWorker.controller?.state === 'activated'`) && c; }, 20); check('all of the app is on the phone', !!had, had);
  const files = fs.readdirSync(out).filter((f) => f !== 'sw.js').length; check('every file of it', await P.js(`caches.open('${had}').then((c) => c.keys()).then((k) => k.length)`) === files, files);
  await P.js(`caches.open('${had}').then((c) => c.put('usage.js', new Response('half of i', { headers: { 'Content-Type': 'text/javascript' } })))`);      // one that did not come whole
  const real = fs.copyFileSync; fs.copyFileSync = (from, to) => { real(from, to); if (path.basename(from) === 'daily.js') fs.appendFileSync(to, '\n// another\n'); }; publish('0.0.2');
  // the workers of the two phones before this one may still be bringing theirs
  heard = []; await P.js(`navigator.serviceWorker.ready.then((r) => r.update()).then(() => 1)`);
  const next = await until(async () => { const c = await caches(); return c.length === 1 && c[0] !== had[0] && c; }, 20); check('the next version takes its place', !!next, await caches());
  const came = heard.filter((h) => h.who === 'kept').map((h) => h.url.replace('/kashi-tv/', '')).filter((u) => u.includes('?')).map((u) => u.replace(/\?.*/, '')).sort(); check('of it only what is new was brought, and what was not whole here', came.join() === ',daily.js,usage.js', came.join());
  const same = await P.js(`caches.open('${next}').then(async (c) => { const out = {}; for (const q of await c.keys()) { const r = await c.match(q), d = new Uint8Array(await crypto.subtle.digest('SHA-256', await r.arrayBuffer())); out[new URL(q.url).pathname.split('/').pop() || 'index.html'] = [...d].map((b) => b.toString(16).padStart(2, '0')).join(''); } return out; })`);
  const wrong = fs.readdirSync(out).filter((f) => f !== 'sw.js' && same[f] !== require('crypto').createHash('sha256').update(read(path.join(out, f))).digest('hex')); check('and each of its files is there, to the letter', !wrong.length, wrong.join());
  web.closeAllConnections(); await new Promise((r) => web.close(r)); await P.js(`location.reload()`); await sleep(500);
  check('it opens without the internet, as the new one', await P.sees(`document.readyState === 'complete' && MINE === '0.0.2' && typeof sawUsage === 'function' && !$('lost').hidden`, 15), await P.js(`document.title + ' ' + MINE`));

  done('page-app', () => { chrome.close(); sim.kill(); });
})().catch((e) => { console.error(e); check('the test came to its end', false, e.stack); done('page-app', () => { chrome?.close(); sim?.kill(); web?.close(); }); });
