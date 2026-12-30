'use strict';
// How heavy Kashi is on this box: a part of tests/device.js. All of it is told and none of it is a check, as a build machine is
// quick one day and slow the next: a run before a change and one after it are held against each other.
const fs = require('fs'), path = require('path'), http = require('http'), { execFileSync } = require('child_process');

exports.light = ({ sh, quiet, ask, until, sleep, note, top, apk, BOX, PKG, shots, NAME }) => {
  const mb = (n, digits = 1) => (n / 1048576).toFixed(digits), sorted = (a) => [...a].sort((x, y) => x - y), at = (a, p) => sorted(a)[Math.min(a.length - 1, Math.floor(a.length * p))];
  /** Every process of Kashi's: its own, the live TV's, and the line's, which is no app's. */
  const ours = () => { const all = quiet(() => sh('ps -A -o PID,USER,NAME')).split('\n').map((l) => l.trim().split(/\s+/)), us = all.find(([, , name]) => name === PKG)?.[1]; return all.filter(([, user]) => user === us).map(([pid, , name]) => [pid, name]); };
  const main = () => ours().find(([, name]) => name === PKG)?.[0];

  /** What the APK is made of, as it is packed. */
  function size() {
    const parts = {}; for (const m of quiet(() => execFileSync('unzip', ['-v', apk], { encoding: 'utf8', maxBuffer: 64e6 })).matchAll(/^\s*\d+\s+\S+\s+(\d+)\s+\S+\s+\S+\s+\S+\s+[0-9a-f]{8}\s+(.+)$/gm)) {
      const what = /\.dex$/.test(m[2]) ? 'code' : m[2].startsWith('lib/') ? 'libraries' : m[2].startsWith('assets/remote/') ? 'the phones\' page' : m[2].startsWith('assets/') ? 'other assets' : 'the rest'; parts[what] = (parts[what] || 0) + Number(m[1]);
    }
    note(`light: the APK: ${mb(fs.statSync(apk).size)} MB: ${Object.entries(parts).map(([k, v]) => `${k} ${mb(v)}`).join(', ')}`);
  }

  /** From nothing of it running to the first picture of its home screen, [times] in a row. */
  async function start(what, times = 5) {
    const all = [];
    for (let i = 0; i < times; i++) { sh(`am force-stop ${PKG}`); await sleep(1500); all.push(Number((sh(`am start -W -n ${PKG}/.HomeActivity`).match(/TotalTime: (\d+)/) || [])[1])); await sleep(2500); }
    note(`light: ${what}, from nothing to its first picture: ${at(all, .5)} ms (${all.join(', ')})`);
  }

  /** The same start once more, for who looks at what it is made of. */
  async function begins() {
    const file = '/data/local/tmp/kashi-start.trace'; sh(`am force-stop ${PKG}`); await sleep(1500); const said = quiet(() => sh(`am start -W -P ${file} --sampling 1000 -n ${PKG}/.HomeActivity 2>&1`)); await sleep(9000);
    quiet(() => execFileSync('adb', ['pull', file, path.join(shots, `${NAME}-start.trace`)], { stdio: 'ignore' })); quiet(() => sh(`rm -f ${file}`)); if (!/Status: ok/.test(said)) note(`light: trace of the start: ${said.slice(0, 300)}`);
  }

  /** The processor's time of each thread, in ms, and how often it woke. */
  function work(pid) {
    const out = {}; for (const l of quiet(() => sh(`cat /proc/${pid}/task/*/stat`)).split('\n')) { const m = l.match(/^(\d+) \((.*)\) (.*)$/); if (m) { const f = m[3].split(' '); out[m[1]] = { name: m[2], ms: (Number(f[11]) + Number(f[12])) * 10, woke: 0 }; } }
    for (const m of quiet(() => sh(`grep voluntary /proc/${pid}/task/*/status`)).matchAll(/task\/(\d+)\/status:voluntary_ctxt_switches:\s+(\d+)/g)) if (out[m[1]]) out[m[1]].woke = Number(m[2]);
    return out;
  }
  const drawn = () => Number((quiet(() => sh(`dumpsys gfxinfo ${PKG}`)).match(/Total frames rendered: (\d+)/) || [])[1] || 0);
  /** What the main process does in half a minute in which nothing is asked of the TV. [beside]: what a phone does meanwhile. */
  async function rest(what, beside) {
    const pid = main(), line = ours().find(([, name]) => /kashilink/.test(name))?.[0], pictures = drawn(), t = Date.now(), lineWas = line && work(line), before = work(pid); let on = true; const other = beside && (async () => { while (on) { await beside().catch(() => {}); await sleep(2500); } })();
    await sleep(30000); const after = work(pid), s = (Date.now() - t) / 1000, lineNow = line && work(line); on = false; await other; const more = drawn() - pictures, by = {};
    let ms = 0, woke = 0; for (const [id, a] of Object.entries(after)) { const b = before[id] || { ms: 0, woke: 0 }, name = a.name.replace(/[-_ ]?\d+$/, ''); ms += a.ms - b.ms; woke += a.woke - b.woke; const o = by[name] ||= [0, 0]; o[0] += a.ms - b.ms; o[1] += a.woke - b.woke; }
    note(`light: ${what}: ${(ms / s / 10).toFixed(2)}% of one core, wakes ${(woke / s).toFixed(1)} times a second, ${more} pictures drawn in ${Math.round(s)} s; ${Object.entries(by).sort((a, b) => b[1][0] - a[1][0] || b[1][1] - a[1][1]).slice(0, 7).map(([k, [m, w]]) => `${k} ${m} ms/${w}`).join(', ')}${line ? `; the line's own process ${Object.entries(lineNow).reduce((a, [id, x]) => a + x.ms - (lineWas[id]?.ms || 0), 0)} ms/${Object.entries(lineNow).reduce((a, [id, x]) => a + x.woke - (lineWas[id]?.woke || 0), 0)}` : ''}`);
  }
  /** Where that time goes, for who looks at the file: only an Android made for tests lets it be asked of an app that is made for people. */
  async function trace(what, seconds = 20) {
    const file = `/data/local/tmp/kashi-${what}.trace`, said = quiet(() => sh(`am profile start --sampling 1000 ${main()} ${file} 2>&1`)); await sleep(seconds * 1000); quiet(() => sh(`am profile stop ${main()} 2>&1`)); await sleep(2500);
    quiet(() => execFileSync('adb', ['pull', file, path.join(shots, `${NAME}-${what}.trace`)], { stdio: 'ignore' })); quiet(() => sh(`rm -f ${file}`)); if (said) note(`light: trace: ${said.slice(0, 200)}`);
  }

  /** The memory that is there for each of its processes alone, and its share of what it has together with others. */
  function memory(what) {
    for (const [pid, name] of ours()) {
      const x = quiet(() => sh(`dumpsys meminfo ${pid}`)), one = (re) => Number((x.match(re) || [])[1] || 0) / 1024, part = (n) => one(new RegExp(`^\\s*${n}:\\s+(\\d+)`, 'm')).toFixed(0);
      note(`light: memory ${what}, ${name === PKG ? 'main' : name.replace(PKG, '')}: ${one(/TOTAL(?: PSS)?:?\s+(\d+)/).toFixed(0)} MB: Java ${part('Java Heap')}, native ${part('Native Heap')}, code ${part('Code')}, graphics ${part('Graphics')}, stacks ${part('Stack')}, private ${part('Private Other')}, system ${part('System')}`);
    }
  }

  /** The keys of a phone through the tiles: how long each picture takes, all of it and the app's own part before the drawing itself. */
  async function moves(what, keys = 60) {
    quiet(() => sh(`dumpsys gfxinfo ${PKG} reset`)); const way = ['left', 'down', 'right', 'down', 'left', 'up', 'right', 'up'];
    for (let i = 0; i < keys; i++) { await ask('key', { key: way[i % way.length] }); await sleep(120); }
    const x = quiet(() => sh(`dumpsys gfxinfo ${PKG} framestats`)), n = (re) => (x.match(re) || [])[1], all = [], own = [];
    for (const part of x.split('---PROFILEDATA---').filter((_, i) => i % 2)) {
      const [head, ...lines] = part.trim().split('\n').map((l) => l.split(',')); const col = Object.fromEntries(head.map((h, i) => [h.trim(), i]));
      for (const l of lines) if (l[0] === '0') { all.push((l[col.FrameCompleted] - l[col.IntendedVsync]) / 1e6); own.push((l[col.SyncQueued] - l[col.HandleInputStart]) / 1e6); }
    }
    const say = (a) => a.length ? `${at(a, .5).toFixed(1)} / ${at(a, .9).toFixed(1)} / ${Math.max(...a).toFixed(1)} ms` : 'not told';
    note(`light: ${what}: ${n(/Total frames rendered: (\d+)/)} pictures, late ${n(/Janky frames: (\d+ \([\d.]+%\))/)}; each (half, nine of ten, longest) ${say(all)}, of it Kashi's own work ${say(own)}`);
  }

  /** The phones' page as a browser brings it: the first time, and the next one with what it has kept of it. */
  async function page() {
    const kept = {}, get = (f) => new Promise((ok, no) => http.get(`${BOX}/${f}`, { headers: { 'Accept-Encoding': 'gzip, deflate', ...(kept[f] ? { 'If-None-Match': kept[f] } : {}) }, agent: new http.Agent({ keepAlive: false }) }, (r) => {
      const b = []; r.on('data', (x) => b.push(x)); r.on('end', () => { if (r.headers.etag) kept[f] = r.headers.etag; const all = Buffer.concat(b); ok({ status: r.statusCode, bytes: r.socket.bytesRead, body: r.headers['content-encoding'] === 'gzip' ? require('zlib').gunzipSync(all) : all }); });
    }).on('error', no));
    const said = []; for (const time of ['the first time', 'the next time']) {
      const t = Date.now(), index = await get(''), files = [...new Set([...index.body.toString().matchAll(/(?:src|href)="([\w-]+(?:\.[\w-]+)*\.(?:js|css|png|webp|ttf|json))"/g)].map((m) => m[1]))]; if (time.includes('next') && index.status === 304) files.push(...said[0].files);
      let bytes = index.bytes; for (const f of files) bytes += (await get(f)).bytes; said.push({ files, text: `${time} ${files.length + 1} files, ${Math.round(bytes / 1024)} KB in ${Date.now() - t} ms` });
    }
    note(`light: the phones' page: ${said.map((s) => s.text).join('; ')}`);
  }

  /** On its tiles, over another app, and with a phone. All is as it was after it. */
  async function all(app) {
    const had = (await ask('state')).tiles; await ask('key', { key: 'home' });
    await ask('tiles', { tiles: [{ kind: 'films', label: 'فیلم‌ها', target: 'films', color: 0 }, { kind: 'app', label: 'تنظیمات', target: app, color: 1 }, { kind: 'link', label: 'اخبار', target: 'https://example.com', color: 2 }, { kind: 'photos', label: 'عکس‌ها', target: 'photos', color: 3 }] });
    await sleep(6000); await page(); memory('on its tiles'); await moves('through the tiles'); await moves('through the tiles again'); await sleep(3000);
    await rest('on its tiles, no phone'); await rest('on its tiles, one phone', () => ask('state')); await trace('tiles');
    await ask('open', { pkg: app }); await until(() => top().startsWith(app), 10); await sleep(4000); await rest('behind another app, no phone'); await trace('behind'); memory('behind another app');
    await ask('key', { key: 'home' }); await until(() => top().startsWith(PKG), 10); await sleep(1500); await ask('tiles', { tiles: [{ kind: 'films', label: 'فیلم‌ها', target: 'films', color: 0 }] }); await sleep(1500);
    await ask('key', { key: 'ok' }); await sleep(5000); memory('on the films\' screen'); await moves('through the films', 24); await ask('key', { key: 'home' }); await ask('tiles', { tiles: had }); await sleep(1500);
  }
  return { size, start, begins, memory, all };
};
