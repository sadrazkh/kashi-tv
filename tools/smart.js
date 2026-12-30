'use strict';
// Makes Kashi for Samsung and LG TVs out of smart/, the phones' page (web/remote) and kashi-live's channels:
//   node tools/smart.js <folder>
// <folder>/tizen is what goes into the .wgt (tools/smart-wgt.js), <folder>/webos/app and /service into the .ipk (ares-package).
// Node 22.13 or newer, for its own SQLite. The submodule live has to be there: git submodule update --init live
const fs = require('fs'), path = require('path'), { version } = require('./version.js');
const ROOT = path.join(__dirname, '..');
const IDS = { tizen: 'KashiTV001.kashi', door: 'KashiTV001.door', webos: 'ir.kashi.tv', service: 'ir.kashi.tv.service' };

/** Both stores take three numbers and nothing else: of v0.5.0-beta.1 they get 0.5.0, and of a commit 0.0.1. Tizen's end at 255.255.65535. */
function numbers(name) {
  const m = /^(\d+)\.(\d+)\.(\d+)(-|$)/.exec(name); if (!m) return '0.0.1';
  const n = m.slice(1, 4).map(Number);
  if (n[0] > 255 || n[1] > 255 || n[2] > 65535) throw new Error(`a Samsung TV takes no version ${name}: 255.255.65535 is the last one`);
  return n.join('.');
}

/** kashi-live's catalogue as the TV's page reads it (smart/app/catalog.js): the words of a channel by its place in the list, not by its id. */
function channels(file, live) {
  let sqlite; try { sqlite = require('node:sqlite'); } catch (e) { throw new Error(`Node 22.13 or newer is needed for the channels, and this is ${process.version}`); }
  if (!fs.existsSync(file)) throw new Error(`${path.relative(ROOT, file)} is not there: git submodule update --init live`);
  const db = new sqlite.DatabaseSync(file, { readOnly: true });
  try {
    const of = new Map(), at = new Map(), terms = new Map();
    for (const s of db.prepare('SELECT id, url, quality, lang, feed FROM stream ORDER BY id, rank').all()) { if (!of.has(s.id)) of.set(s.id, []); of.get(s.id).push([s.url, s.quality, s.lang, s.feed]); }
    const all = db.prepare('SELECT id, name, fa, country, langs, cats, priority FROM channel ORDER BY id').all()
      .map((c, i) => { at.set(c.id, i); return [c.id, c.name, c.fa, c.country, c.langs, c.cats, c.priority, of.get(c.id) || []]; });
    for (const t of db.prepare('SELECT k, kind, id FROM term ORDER BY k, kind, id').all()) {
      const key = t.kind + t.k; if (!at.has(t.id)) continue;
      if (!terms.has(key)) terms.set(key, [t.k, t.kind, []]);
      terms.get(key)[2].push(at.get(t.id));
    }
    if (all.length < 1000 || !terms.size) throw new Error(`only ${all.length} channels in ${file}`);
    return { v: 1, live, channels: all, terms: [...terms.values()] };
  } finally { db.close(); }
}

// JSON may hold two line ends that a script of ES2015 may not
const script = (o) => JSON.stringify(o).replace(/\u2028/g, '\\u2028').replace(/\u2029/g, '\\u2029');
const put = (text, before, after, where) => { if (text.split(before).length !== 2) throw new Error(`${where} has no single ${before}`); return text.replace(before, () => after); };
/** Of the phones' page, what the TV's shows too. */
const SHARED = /^(vazirmatn|theme-\d|symbol-\d|icon\.png|motif\.png)/;

function smart(out, name = version()) {
  const from = (...p) => path.join(ROOT, ...p), to = (...p) => path.join(out, ...p), read = (...p) => fs.readFileSync(from(...p), 'utf8');
  if (fs.existsSync(out) && fs.readdirSync(out).length) throw new Error(`${out} is not empty`);          // what an older build left there would go along
  const copy = (dir, where, fits = () => true) => fs.cpSync(dir, where, { recursive: true, filter: (f) => f === dir || (!path.basename(f).startsWith('.') && fits(path.relative(dir, f))) });
  const live = (/^live=(\S+)/m.exec(read('parts.properties')) || [])[1] || '', n = numbers(name);
  const list = `(window.Kashi = window.Kashi || {}).channels = ${script(channels(from('live/app/src/main/assets/catalog.db'), live))};\n`;
  const about = `(function (K) { K.version = ${script(name)}; K.parts = ${script({ live: live.replace(/^v/, '') })}; })(window.Kashi = window.Kashi || {});\n`;

  const page = (dir) => {
    copy(from('smart/app'), dir);
    copy(from('web/remote'), path.join(dir, 'remote'), (f) => SHARED.test(f));
    fs.writeFileSync(path.join(dir, 'version.js'), about);
    fs.writeFileSync(path.join(dir, 'channels.js'), list);
  };
  const door = (dir, kind) => { copy(from('smart', kind, 'service'), dir); copy(from('smart/service'), dir); };

  page(to('tizen'));
  copy(from('smart/tizen'), to('tizen'), (f) => !f.startsWith('service'));
  fs.writeFileSync(to('tizen/config.xml'), put(read('smart/tizen/config.xml'), 'version="0.0.0"', `version="${n}"`, 'config.xml'));
  door(to('tizen/service'), 'tizen');
  copy(from('web/remote'), to('tizen/web'));

  page(to('webos/app'));
  copy(from('smart/webos'), to('webos/app'), (f) => !f.startsWith('service'));
  door(to('webos/service'), 'webos');
  copy(from('web/remote'), to('webos/service/web'));
  for (const f of ['app/appinfo.json', 'service/package.json']) {
    const o = JSON.parse(fs.readFileSync(to('webos', f), 'utf8'));
    fs.writeFileSync(to('webos', f), JSON.stringify({ ...o, version: n }, null, 2) + '\n');
  }
  return { version: n, wrong: wrong(out) };
}

/** What a TV would only say with a black page: a file that is asked for and not there, one that nobody asks for, and names that do not fit each other. */
function wrong(out) {
  const said = [], bare = (s) => s.replace(/<!--[\s\S]*?-->/g, '');
  for (const dir of ['tizen', 'webos/app']) {
    const at = path.join(out, dir), has = (f) => fs.existsSync(path.join(at, f)), text = (f) => fs.readFileSync(path.join(at, f), 'utf8');
    const asked = [...bare(text('index.html')).matchAll(/\b(?:src|href)="([^"#]+)"/g)].map((m) => m[1]);
    for (const f of asked) if (/^(https?:)?\/\//.test(f)) said.push(`${dir}: index.html loads ${f} from elsewhere`); else if (!has(f)) said.push(`${dir}: index.html asks for ${f}, which is not there`);
    const own = fs.readdirSync(at).filter((f) => /\.(css|js)$/.test(f) && f !== 'channels.js');
    for (const f of own) if (f.endsWith('.js') && !asked.includes(f)) said.push(`${dir}: nobody loads ${f}`);
    if (asked.find((f) => f.endsWith('.js')) !== 'version.js') said.push(`${dir}: version.js is not the first script`);
    for (const f of own) for (const [, a, b] of text(f).matchAll(/url\(["']?(?!data:)([\w./-]+\.\w+)["']?\)|["'](remote\/[\w./-]+\.\w+)["']/g)) if (!has(a || b)) said.push(`${dir}: ${f} asks for ${a || b}, which is not there`);
  }
  const config = bare(fs.readFileSync(path.join(out, 'tizen/config.xml'), 'utf8')), json = (f) => JSON.parse(fs.readFileSync(path.join(out, 'webos', f), 'utf8'));
  const tag = (re, what) => { const m = re.exec(config); if (!m) said.push(`config.xml has no ${what}`); return m ? m[1] : ''; };
  const same = (what, is, wanted) => { if (is !== wanted) said.push(`${what} is ${is}, not ${wanted}`); };
  const there = (dir, f) => { if (f && !fs.existsSync(path.join(out, dir, f))) said.push(`${dir}/${f} is not there`); };
  same('the application of config.xml', tag(/<tizen:application [^>]*\bid="([^"]*)"/, 'application'), IDS.tizen);
  same('its package', tag(/<tizen:application [^>]*\bpackage="([^"]*)"/, 'package'), IDS.tizen.split('.')[0]);
  same('its service', tag(/<tizen:service [^>]*\bid="([^"]*)"/, 'service'), IDS.door);
  same('its profile', tag(/<tizen:profile name="([^"]*)"/, 'profile'), 'tv-samsung');
  for (const f of [tag(/<content src="([^"]*)"/, 'content'), tag(/<icon src="([^"]*)"/, 'icon'), tag(/<tizen:content src="([^"]*)"/, 'content of its service'), 'service/door.js', 'web/index.html']) there('tizen', f);
  // an element left open is noticed by the TV alone, when it refuses the app
  const open = [];
  for (const [, end, name, , self] of config.replace(/<\?[\s\S]*?\?>/g, '').matchAll(/<(\/?)([\w:.-]+)((?:\s+[\w:.-]+="[^"<]*")*)\s*(\/?)>/g)) {
    if (end) { if (open.pop() !== name) said.push(`config.xml: </${name}> closes another element`); } else if (!self) open.push(name);
  }
  if (open.length) said.push(`config.xml: <${open.pop()}> is not closed`);
  const app = json('app/appinfo.json'), service = json('service/package.json'), offers = json('service/services.json');
  same('the id of appinfo.json', app.id, IDS.webos); same('the name in package.json', service.name, IDS.service); same('the id of services.json', offers.id, IDS.service);
  same('the service of services.json', (offers.services || []).map((s) => s.name).join(), IDS.service);
  for (const f of [app.main, app.icon, app.largeIcon]) there('webos/app', f);
  for (const f of [service.main, 'door.js', 'web/index.html']) there('webos/service', f);
  return said;
}

module.exports = { smart, numbers, channels, wrong };
if (require.main === module) {
  const out = process.argv[2]; if (!out) { console.error('node tools/smart.js <folder>'); process.exit(1); }
  try {
    const r = smart(path.resolve(out)); for (const w of r.wrong) console.error('✗ ' + w);
    if (r.wrong.length) process.exitCode = 1; else console.log(`${out}: Kashi ${r.version} for Samsung and LG TVs`);
  } catch (e) { console.error('✗ ' + e.message); process.exitCode = 1; }
}
