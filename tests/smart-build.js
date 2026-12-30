'use strict';
// What tools/smart.js makes for Samsung and LG TVs: whether it is whole, and whether the oldest of those TVs can read it.
//   ACORN=<acorn.js> node tests/smart-build.js
// acorn (npm, one file) reads the scripts as those TVs do. GitHub's run has it; without it that part is left out, and says so.
// The app: Chrome 53 (webOS TV 4) and 56 (Tizen 4), ES2015. The door: webOS TV 4 runs services with Node 0.12, so ES5.
const fs = require('fs'), os = require('os'), path = require('path'), vm = require('vm');
const { smart, numbers, wrong } = require('../tools/smart.js'), { entries, scrambled } = require('../tools/smart-wgt.js');
let failed = 0;
const check = (what, ok, more = '') => { console.log(`${ok ? 'pass' : 'FAIL'}  ${what}  ${ok ? '' : String(more).slice(0, 1500)}`.trim()); if (!ok) failed++; };
const throws = (f) => { try { f(); return ''; } catch (e) { return e.message; } };

// newer than those browsers, and no error until the line is reached
const APP = [
  ['Object.entries, values or fromEntries', /\bObject\.(entries|values|fromEntries|getOwnPropertyDescriptors)\b/], ['padStart or padEnd', /\.pad(Start|End)\(/], ['trimStart or trimEnd', /\.trim(Start|End)\(/],
  ['flat or flatMap', /\.flat(Map)?\(/], ['matchAll or replaceAll', /\.(matchAll|replaceAll)\(/], ['Promise.finally', /\.finally\(/], ['Promise.allSettled or any', /\bPromise\.(allSettled|any)\b/],
  ['AbortController', /\bAbort(Controller|Signal)\b/], ['globalThis', /\bglobalThis\b/], ['structuredClone', /\bstructuredClone\b/], ['queueMicrotask', /\bqueueMicrotask\b/], ['ResizeObserver', /\bResizeObserver\b/],
  ['replaceChildren', /\.replaceChildren\(/], ['an element\'s append, prepend or replaceWith', /(?<!\b(?:form|params|query|headers|data)\w*)\.(append|prepend|replaceWith)\(/i]
];
const CSS = [
  ['grid', /display\s*:\s*(inline-)?grid|\bgrid-(template|area|row|column)/], ['gap', /(^|[;{\s])(row-|column-)?gap\s*:/], ['inset', /(^|[;{\s])inset(-\w+)*\s*:/], ['aspect-ratio', /aspect-ratio\s*:/],
  [':is, :where, :has or :focus-visible', /:(is|where|has)\(|:focus-(visible|within)/], ['min, max or clamp', /[:\s(](min|max|clamp)\(/], ['backdrop-filter', /backdrop-filter\s*:/], ['a logical margin, padding or border', /(margin|padding|border)-(inline|block)(?!-(start|end)\s*:)/]
];
// Node 0.12 has none of these; Buffer.from and Buffer.alloc are made up for by smart/webos/service/service.js
const DOOR = [
  ['Object.assign, entries or values', /\bObject\.(assign|entries|values)\b/], ['Array.from or of', /\bArray\.(from|of)\b/], ['includes', /\.includes\(/], ['startsWith, endsWith or repeat', /\.(startsWith|endsWith|repeat|padStart|padEnd)\(/],
  ['find or findIndex', /\.find(Index)?\(/], ['URL', /\bnew URL\(|\bURLSearchParams\b/], ['timingSafeEqual', /\btimingSafeEqual\b/], ['fetch', /(^|[^.\w])fetch\(/]
];
const bare = (s) => s.replace(/\/\*[\s\S]*?\*\//g, (c) => c.replace(/[^\n]/g, '')).replace(/(^|[\s;{}(,])\/\/.*$/gm, '$1');
function newer(file, list) {
  const said = [];
  bare(fs.readFileSync(file, 'utf8')).split('\n').forEach((l, i) => { for (const [what, re] of list) if (re.test(l)) said.push(`${path.basename(file)}:${i + 1} ${what}: ${l.trim().slice(0, 120)}`); });
  return said;
}

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'kashi-smart-')), out = path.join(dir, 'out');
process.on('exit', () => fs.rmSync(dir, { recursive: true, force: true }));

check('a tag\'s version is three numbers', numbers('0.26.1') === '0.26.1' && numbers('1.2.3-beta.4') === '1.2.3', [numbers('0.26.1'), numbers('1.2.3-beta.4')]);
check('a commit has one too', numbers('dev') === '0.0.1' && numbers('main@abc1234') === '0.0.1');
check('one a Samsung TV would refuse is refused here', /255\.255\.65535/.test(throws(() => numbers('256.0.0'))));

const made = smart(out, '9.8.7-beta.6'), at = (...p) => path.join(out, ...p), text = (...p) => fs.readFileSync(at(...p), 'utf8');
check('it is whole', !made.wrong.length, made.wrong.join('\n'));
check('both know their version', /<widget [^>]*\bversion="9\.8\.7"/.test(text('tizen/config.xml')) && JSON.parse(text('webos/app/appinfo.json')).version === '9.8.7' && JSON.parse(text('webos/service/package.json')).version === '9.8.7');
check('a folder with something in it is left alone', /not empty/.test(throws(() => smart(out))));

const world = { window: {} }; vm.runInNewContext(text('tizen/version.js') + text('tizen/channels.js'), world);
const K = world.window.Kashi, c = K.channels;
check('the page says the whole version', K.version === '9.8.7-beta.6' && /^\d+\.\d+/.test(K.parts.live), JSON.stringify([K.version, K.parts]));
check('the channels are all there, each with an address', c.v === 1 && c.channels.length > 5000 && c.channels.every((x) => x.length === 8 && x[0] && x[7].length && x[7].every((s) => s.length === 4 && /^https?:/.test(s[0]))), c.channels.find((x) => !x[7].length));
check('their words lead to channels', c.terms.length > 5000 && c.terms.every(([k, kind, of]) => k && typeof kind === 'number' && of.length && of.every((i) => i in c.channels)));
check('both TVs have the same page', ['index.html', 'ui.js', 'channels.js', 'remote/vazirmatn_500.ttf'].every((f) => fs.readFileSync(at('tizen', f)).equals(fs.readFileSync(at('webos/app', f)))));

// what the check of it is worth
const first = 'tizen/words.js', kept = fs.readFileSync(at(first)); fs.renameSync(at(first), at('tizen/wordz.js'));
const gone = wrong(out); check('a script that is missing, and one too many, are noticed', gone.some((w) => /asks for words\.js/.test(w)) && gone.some((w) => /nobody loads wordz\.js/.test(w)), gone.join('\n'));
fs.unlinkSync(at('tizen/wordz.js')); fs.writeFileSync(at(first), kept);
check('what is no zip is no .wgt', /no zip/.test(throws(() => entries(Buffer.alloc(100)))));

check('a password is written as Tizen Studio does it', scrambled('tizenpkcs12passfordsigner') === 'Vy63flx5JBMc5GA4iEf8oFy+8aKE7FX/+arrDcO4I5k=');

const list = (d, end) => fs.readdirSync(at(d)).filter((f) => f.endsWith(end) && f !== 'channels.js').map((f) => at(d, f));
const app = list('tizen', '.js'), doors = [at('webos/service/door.js'), at('webos/service/service.js'), at('tizen/service/service.js')].filter((f) => fs.existsSync(f));
const late = app.flatMap((f) => newer(f, APP)); check('the app asks a browser of 2018 for nothing newer', !late.length, late.join('\n'));
const styles = list('tizen', '.css').flatMap((f) => newer(f, CSS)); check('nor does its style', !styles.length, styles.join('\n'));
const old = doors.flatMap((f) => newer(f, DOOR)); check('nor the door Node 0.12', !old.length, old.join('\n'));

const acorn = process.env.ACORN && path.resolve(process.env.ACORN);
if (!acorn) { if (process.env.GITHUB_ACTIONS) check('acorn is here', false); else console.log('----  without acorn.js the scripts are not read as ES2015 and ES5'); } else {
  const { parse } = require(acorn), read = (files, year) => files.map((f) => { const e = throws(() => parse(fs.readFileSync(f, 'utf8'), { ecmaVersion: year, sourceType: 'script' })); return e && `${path.relative(out, f)}: ${e}`; }).filter(Boolean);
  const inline = [...text('tizen/index.html').matchAll(/<script>([\s\S]*?)<\/script>/g)].map((m, i) => { const f = path.join(dir, `inline${i}.js`); fs.writeFileSync(f, m[1]); return f; });
  const es6 = read([...app, at('tizen/channels.js'), ...inline], 2015); check('the app is ES2015', !es6.length, es6.join('\n'));
  const es5 = read(doors, 5); check('the door is ES5', !es5.length, es5.join('\n'));
}
if (failed) console.log(failed + ' failed');
process.exitCode = failed ? 1 : 0;
