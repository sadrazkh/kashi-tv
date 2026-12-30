'use strict';
// How heavy the phones' page is, in a real Chrome slowed down to an older phone, with the simulator as the box:
//   node tools/weigh.js [far] [en] [app] [quick]
// How long until the home page can be used, and what it takes to bring; then what each page costs while nothing happens on the TV.
// far: a line of 1.6 Mbit/s with 150 ms on the way, else one of 20 Mbit/s with 10 ms. en: the phone reads English. app: the phones'
// app as GitHub Pages has it (tools/site.js), which its own worker keeps on the phone, instead of the box's page.
// quick: without the quarter of a minute on each page. PAGES: only these. FILES: each file, and when it came.
const { spawn } = require('child_process'), fs = require('fs'), http = require('http'), os = require('os'), path = require('path'), zlib = require('zlib'), root = path.join(__dirname, '..');
const { browser, sleep, until } = require('../tests/chrome.js'), { site } = require('./site.js');
const FAR = process.argv.includes('far'), EN = process.argv.includes('en'), SLOW = Number(process.env.SLOW || 4), APP = process.argv.includes('app');
const PORT = 8691, DEBUG = 9291, BOX = `http://localhost:${PORT}`, PRINT = 'ab'.repeat(32), PAGE = APP ? `http://localhost:${PORT + 1}/kashi-tv/` : BOX + '/';
const line = FAR ? { latency: 150, downloadThroughput: 2e5, uploadThroughput: 1e5 } : { latency: 10, downloadThroughput: 2.5e6, uploadThroughput: 2.5e6 };
const PAGES = (process.env.PAGES || 'home,keys,youtube,channels,films,archive,more,sayPage,vpnPage,filesPage,usagePage').split(','), SECONDS = 15;

/** In the page ahead of its own scripts: when it can be used, how long anything held it up, and whether it is looked at. */
const BEFORE = (ready) => `${EN ? "if (location.protocol !== 'about:') localStorage.setItem('kashi-lang', 'en');" : ''} window.weighed = { long: [], changes: 0 };
  Object.defineProperty(Document.prototype, 'hidden', { get: () => !!window.away });
  new PerformanceObserver((l) => { for (const e of l.getEntries()) weighed.long.push(Math.round(e.duration)); }).observe({ type: 'longtask', buffered: true });
  new MutationObserver((l) => { weighed.changes += l.length; if (!weighed.ready && (${ready})) requestAnimationFrame(() => setTimeout(() => { weighed.ready ??= Math.round(performance.now()); })); }).observe(document, { subtree: true, childList: true, attributes: true, characterData: true });`;
const HOME = `document.querySelectorAll('.tile').length === 4 && !document.getElementById('app').hidden`;

/** GitHub Pages, near enough: packed as it packs them. What went out is counted, for the worker's own requests are in no tab. */
const TYPES = { html: 'text/html', js: 'text/javascript', css: 'text/css', json: 'application/manifest+json', png: 'image/png', webp: 'image/webp', ttf: 'font/ttf', txt: 'text/plain' }, sent = [];
function pages() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), `kashi-page-${process.pid}-`)), out = path.join(dir, 'site'); fs.writeFileSync(path.join(dir, 'none.js'), ''); site(out, path.join(dir, 'none.js'), '0.0.1');
  // its line to the box is another matter: here it is a plain one
  fs.writeFileSync(path.join(out, 'line.js'), `class Line { static async open() { const l = new Line(); l.up = true; l.moved = l.queued = 0; return l; } async call(p, o) { return fetch('/box/' + p, o); } close() { this.up = false; } }`);
  return http.createServer((q, r) => {
    if (q.url.startsWith('/box/')) return void q.pipe(http.request(BOX + q.url.slice(4), { method: q.method, headers: q.headers }, (a) => { r.writeHead(a.statusCode, a.headers); a.pipe(r); }));
    const name = q.url.replace(/\?.*/, '').replace('/kashi-tv/', '') || 'index.html', f = path.join(out, name); if (!fs.existsSync(f)) { r.writeHead(404); return r.end(); }
    const type = TYPES[name.split('.').pop()], raw = fs.readFileSync(f), packed = /text|json|ttf/.test(type), body = packed ? zlib.gzipSync(raw) : raw; sent.push({ url: name, bytes: body.length });
    r.writeHead(200, { 'Content-Type': type, ...(packed && { 'Content-Encoding': 'gzip' }) }); r.end(body);
  }).listen(PORT + 1);
}

(async () => {
  const web = APP && pages();
  const sim = spawn(process.execPath, [path.join(root, 'sim/server.js')], { env: { ...process.env, PORT, HERE: '192.168.1.5-' + PRINT }, stdio: 'ignore' });
  const chrome = await browser(DEBUG, null);
  try {
    const tv = (o) => fetch(BOX + '/sim/tv', o && { method: 'POST', body: JSON.stringify(o) }).then((r) => r.json()); await until(tv);
    await tv({ focus: 4 }); const { token } = await fetch(BOX + '/api/pair', { method: 'POST', body: JSON.stringify({ code: (await tv()).code, name: 'phone' }) }).then((r) => r.json()); await tv({ key: 'home' });
    const sum = (l) => Math.round(l.reduce((a, b) => a + b, 0)), kb = (n) => (n / 1024).toFixed(1) + ' KB';
    const P = await chrome.page(390, 844, 2, true, (APP ? PAGE : BOX + '/') + 'link.js', BEFORE(HOME)), heard = [];
    // the tab's own debugging line tells of each request, beside what tests/chrome.js asks of it
    const list = await fetch(`http://127.0.0.1:${DEBUG}/json`).then((r) => r.json()), ws = new WebSocket(list.find((t) => t.url.endsWith('link.js')).webSocketDebuggerUrl); await new Promise((r) => { ws.onopen = r; });
    const urls = new Map(); ws.onmessage = (m) => { const d = JSON.parse(m.data), p = d.params; if (d.method === 'Network.requestWillBeSent') urls.set(p.requestId, p.request.url.replace(PAGE, '').replace(/.*\/box\//, '').replace(BOX + '/', '')); if (d.method === 'Network.loadingFinished') heard.push({ url: urls.get(p.requestId) || '', bytes: p.encodedDataLength }); };
    ws.send(JSON.stringify({ id: 1, method: 'Network.enable' }));
    await P.cdp('Network.enable'); await P.cdp('Performance.enable'); await P.cdp('Network.emulateNetworkConditions', { offline: false, ...line }); await P.cdp('Emulation.setCPUThrottlingRate', { rate: SLOW });
    if (!APP) await P.js(`localStorage.setItem('token', '${token}')`);
    /** Opens it, and says when it could be used, when its words were there, and what came for it. */
    async function opens(hash = '') {
      heard.length = sent.length = 0; await P.cdp('Page.navigate', { url: 'about:blank' }); await sleep(300); await P.cdp('Page.navigate', { url: PAGE + hash }); await P.sees('!!window.weighed?.ready && document.readyState === "complete"', 60); await sleep(1500);
      const w = await P.js(`document.fonts.ready.then(() => ({ ...weighed, fonts: Math.round(Math.max(...performance.getEntriesByType('resource').filter((r) => /ttf/.test(r.name)).map((r) => r.responseEnd))) }))`);
      return { ready: w.ready, words: Math.max(w.ready, w.fonts), long: sum(w.long), files: heard.filter((h) => !h.url.startsWith('api/')), list: process.env.FILES && await P.js(`JSON.stringify([...performance.getEntriesByType('navigation'), ...performance.getEntriesByType('paint')].map((e) => [e.name.slice(-30), ...['workerStart', 'responseEnd', 'domInteractive', 'domContentLoadedEventStart', 'domContentLoadedEventEnd', 'loadEventEnd', 'startTime'].map((k) => k + ' ' + Math.round(e[k]))])) + '\\n' + performance.getEntriesByType('resource').map((r) => [r.name.replace(/.*\\//, ''), Math.round(r.startTime), Math.round(r.responseEnd), r.encodedBodySize].join(' ')).join('\\n')`) };
    }
    const says = (w) => `usable after ${w.ready} ms, its words there after ${w.words}, held up for ${w.long} ms; ${w.files.length} files, ${kb(sum(w.files.map((h) => h.bytes)))}`, sorted = (l) => l.sort((x, y) => x - y);
    const first = await opens(APP ? `#k=${token}-192.168.1.5-${PRINT}` : ''); console.log('the first time: ' + says(first)); if (first.list) console.log(first.list);
    if (APP) { await P.js(`navigator.serviceWorker.ready.then(() => 1)`); await sleep(1500); console.log(`   from the site, its worker's files too: ${sent.length} files, ${kb(sum(sent.map((h) => h.bytes)))}`); }
    const more = []; for (let i = 0; i < 7; i++) more.push(await opens());
    // another program on this machine makes some of them slow, and none of them quick
    const all = (k) => sorted(more.map((w) => w[k])), took = all('ready');
    console.log(`again, ${more.length} times: ` + says({ ...more.at(-1), ready: `${took[0]} to ${took.at(-1)}, most often about ${took[took.length >> 1]}`, words: all('words')[line.length >> 1], long: all('long')[line.length >> 1] })); if (more.at(-1).list) console.log(more.at(-1).list);
    const metrics = async () => Object.fromEntries((await P.cdp('Performance.getMetrics')).result.metrics.map((m) => [m.name, m.value]));
    async function rests(name) {
      heard.length = 0; const a = await metrics(), c = await P.js(`weighed.changes`); await sleep(SECONDS * 1000);
      const b = await metrics(), changes = await P.js(`weighed.changes`) - c, n = 60 / SECONDS, ms = (k) => Math.round((b[k] - a[k]) * 1000 * n), of = {};
      for (const h of heard) { const k = h.url.replace(/^api\//, '').replace(/\?.*/, ''); of[k] = (of[k] || 0) + n; }
      console.log(`${name.padEnd(16)} a minute: ${String(heard.length * n).padStart(4)} requests, ${kb(sum(heard.map((h) => h.bytes)) * n).padStart(9)}, ${String(changes * n).padStart(5)} changes in the page, ${String(ms('TaskDuration')).padStart(5)} ms busy (script ${ms('ScriptDuration')}, style ${ms('RecalcStyleDuration')}, layout ${ms('LayoutDuration')})   ${JSON.stringify(of)}`);
    }
    // from the finger to what it opens, each on a page that was not open before
    const OPEN = (p) => `(async () => { go('home'); await new Promise((r) => setTimeout(r, 1200)); const from = performance.now(), n = weighed.long.length; go('${p}'); await new Promise((r) => requestAnimationFrame(() => setTimeout(r))); const ms = Math.round(performance.now() - from); await new Promise((r) => setTimeout(r, 3500)); return { ms, long: weighed.long.slice(n) }; })()`;
    for (const p of PAGES) { const o = await P.js(OPEN(p)); console.log(`${p.padEnd(16)} there after ${o.ms} ms${o.long.length ? `, then held up for ${o.long.join(', ')} ms` : ''}`); if (!process.argv.includes('quick')) await rests(await P.js('tab')); }
    await P.js(`go('home'); window.away = true; document.dispatchEvent(new Event('visibilitychange'))`); await sleep(3000); await rests('home, hidden');
    const one = await P.js(`(async () => { window.away = false; go('home'); await new Promise((r) => setTimeout(r, 3000)); const s = JSON.stringify(state).length, t = []; const was = request; for (let i = 0; i < 8; i++) { const c = weighed.changes, from = performance.now(); await refresh(); t.push(performance.now() - from); await new Promise((r) => setTimeout(r, 50)); t.changes = weighed.changes - c; } return { s, ms: t.sort((a, b) => a - b)[4], changes: t.changes }; })()`);
    console.log(`one refresh: ${one.s} letters of state, ${one.ms.toFixed(1)} ms with the way there and back, ${one.changes} changes in the page`);
  } finally { chrome.close(); sim.kill(); web?.close?.(); }
  setTimeout(() => process.exit(0), 500);
})().catch((e) => { console.error(e); process.exit(1); });
