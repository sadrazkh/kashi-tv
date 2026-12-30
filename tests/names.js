'use strict';
// node tests/names.js   (with the submodules there)
// The VPN, the live TV, Kashi Film (where its closed repository is there) and Kashi are made into one APK, where a picture, a style or a word of the same name is there
// once: Android's build takes one of them without a word, and the other's screens would show it. A newer part may bring such a name.
const fs = require('fs'), path = require('path'), vm = require('vm');
const root = path.join(__dirname, '..'), parts = { vpn: 'vpn/android/app/src/main', live: 'live/app/src/main', ...(fs.existsSync(path.join(__dirname, '../film/android')) && { film: 'film/android/app/src/main' }), kashi: 'android/app/src/main' };
/** Kashi's own is the one meant: neither part's manifest is used, and the live TV does not say it in its code. */
const FINE = new Set(['string/app_name']);

function names(at) {
  const out = new Map(), add = (k, v) => out.set(k, (out.get(k) || '') + v);
  for (const dir of fs.existsSync(at + '/res') ? fs.readdirSync(at + '/res') : []) for (const f of fs.readdirSync(`${at}/res/${dir}`)) {
    const body = fs.readFileSync(`${at}/res/${dir}/${f}`), kind = dir.split('-')[0];
    if (kind !== 'values') { add(`${kind}/${f.replace(/\..*/, '')}`, dir + body.toString('latin1')); continue; }
    for (const m of body.toString().matchAll(/^ {4}<(?:item type="(\w+)"|([\w-]+))[^>]* name="([^"]+)"/gm)) add(`${m[1] || m[2]}/${m[3]}`, dir + m.index + at);
  }
  const files = (d, p = '') => { for (const f of fs.existsSync(d) ? fs.readdirSync(d, { withFileTypes: true }) : []) f.isDirectory() ? files(`${d}/${f.name}`, p + f.name + '/') : add('asset ' + p + f.name, fs.readFileSync(`${d}/${f.name}`, 'latin1')); };
  files(at + '/assets'); if (at.endsWith(parts.kashi)) files(path.join(root, 'web'));
  return out;
}
const all = Object.entries(parts).map(([k, p]) => [k, names(path.join(root, p))]);
let bad = 0;
for (const [k, n] of all) if (!n.size) { bad++; console.log(`::error::${k}: nothing found in ${parts[k]}`); }
for (let i = 0; i < all.length; i++) for (let j = i + 1; j < all.length; j++) for (const [name, body] of all[i][1])
  if (all[j][1].has(name) && all[j][1].get(name) !== body && !FINE.has(name)) { bad++; console.log(`::error title=Two of one name::${name} is in both ${all[i][0]} and ${all[j][0]}, and only one of them would be in the APK`); }

// The page's scripts share one room: of two that declare the same name the later one does not run at all. And what a test puts on the
// window under a name the page has declared is not what the test finds there afterwards. Two functions of one name are no error to anybody:
// the later one is simply called in the place of the other.
const web = (f) => fs.readFileSync(path.join(root, 'web', f), 'utf8'), scripts = (page) => [...web(page).matchAll(/<script src="([\w-]+\.js)"/g)].map((m) => web('remote/' + m[1]));
const fails = (code) => { try { new vm.Script(code); return null; } catch (e) { return e.message; } };
const page = scripts('remote/index.html').join('\n'), app = [page, ...['line', 'way', 'bell', 'shell'].map((f) => web(`app/${f}.js`))].join('\n');
if (page.length < 1e5) { bad++; console.log('::error::the page\'s scripts were not found'); }
const said = new Map(), theirs = [...web('remote/index.html').matchAll(/<script src="([\w-]+\.js)"/g)].map((m) => 'remote/' + m[1]).concat(['line', 'way', 'bell', 'shell'].map((f) => `app/${f}.js`));
for (const f of theirs) for (const [, n] of web(f).matchAll(/^(?:async )?function\*? ?(\w+)/gm)) { if (said.has(n)) { bad++; console.log(`::error title=Two of one name::web/${said.get(n)} and web/${f} both have a function ${n}`); } said.set(n, f); }
const twice = fails(app); if (twice) { bad++; console.log(`::error title=Two of one name::in web/remote and web/app: ${twice}`); }
else for (const f of fs.readdirSync(__dirname).filter((x) => /^(page.*|app|device)\.js$/.test(x))) for (const n of new Set([...fs.readFileSync(path.join(__dirname, f), 'utf8').matchAll(/window\.(\w+) *(?:\|\|)?=(?!=)/g)].map((m) => m[1])))
  if (fails(`${f === 'app.js' ? app : page}\nlet ${n};`)) { bad++; console.log(`::error title=Two of one name::tests/${f} puts ${n} on the window, and the page has declared that name`); }
// A test that calls one of its functions, and has something of its own by that name further down in the same room, falls over at the call:
// late, and on the emulators only.
for (const f of fs.readdirSync(__dirname).filter((x) => x.endsWith('.js'))) {
  const lines = fs.readFileSync(path.join(__dirname, f), 'utf8').split('\n'), own = new Set(lines.map((l) => /^(?:async )?function\*? ?(\w+)/.exec(l)?.[1]).filter(Boolean));
  lines.forEach((l, i) => { if (/^\s/.test(l)) for (const [, some] of l.matchAll(/\b(?:const|let) ([^;]*)/g)) for (const [, n] of some.matchAll(/(?:^|, )(\w+) = /g)) if (own.has(n)) { bad++; console.log(`::error title=Two of one name::tests/${f}:${i + 1} has a ${n} of its own, and that is a function there`); } });
}
console.log(bad ? `${bad} wrong` : `no name is there twice: ${all.map(([k, n]) => `${k} ${n.size}`).join(', ')}`);
process.exit(bad ? 1 : 0);
