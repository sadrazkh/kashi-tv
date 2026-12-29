'use strict';
// Every sentence has its twin: what is Persian in the code stands in tx("…", "…") or Words("…", "…") on the TV (Words.kt), and in
// tr`…` or in the page itself on the phones, where the en-*.js have its English, or the page its own in data-en (web/remote/words.js). Says what has none.
//   node tests/words.js [the beginning of a path]...
// A line that is Persian in both languages (a name, a letter that is looked for) says so at its end: // fa
const fs = require('fs'), path = require('path'), vm = require('vm');
const root = path.join(__dirname, '..'), only = process.argv.slice(2);
const PERSIAN = /[\u0600-\u06ff]/, problems = [], used = new Set();
const read = (f) => fs.readFileSync(path.join(root, f), 'utf8').replace(/\r/g, '');
const list = (dir, end) => fs.readdirSync(path.join(root, dir)).filter((f) => f.endsWith(end)).map((f) => `${dir}/${f}`);
const wanted = (f) => !only.length || only.some((o) => f.startsWith(o));

/**
 * The texts of a source: where each begins, what stood before it, and itself with {} for each value in it. Comments are none.
 * A value's own texts come for themselves.
 */
function texts(code, kotlin) {
  const out = [];
  function run(i, till) {
    let deep = 0;
    while (i < code.length) {
      const c = code[i], two = code.slice(i, i + 2);
      if (two === '//') { i = code.indexOf('\n', i); if (i < 0) return code.length; continue; }
      if (two === '/*') { i = code.indexOf('*/', i + 2) + 2; continue; }
      if (till && c === '{') deep++;
      if (till && c === '}' && deep-- === 0) return i + 1;
      if (c === '"' || c === "'" || (c === '`' && !kotlin)) { i = text(i, c); continue; }
      if (c === '/' && !kotlin && /(^|[=(,:;!&|?{}[\n]|=>|return|typeof)\s*$/.test(code.slice(Math.max(0, i - 12), i))) {        // a pattern, not a division
        const from = i; let set = false;
        for (i++; code[i] !== '\n' && (set || code[i] !== '/'); i++) { if (code[i] === '\\') i++; else if (code[i] === '[') set = true; else if (code[i] === ']') set = false; }
        if (PERSIAN.test(code.slice(from, i))) out.push({ at: from, before: 'pattern', text: '' });
        i++; continue;
      }
      i++;
    }
    return i;
  }
  function text(from, q) {
    const triple = kotlin && code.startsWith('"""', from), end = triple ? '"""' : q, me = { at: from, before: code.slice(Math.max(0, from - 40), from), text: '', quote: q };
    out.push(me);
    let i = from + end.length;
    while (i < code.length && !code.startsWith(end, i)) {
      if (code[i] === '\\' && !triple) { const e = code[i + 1]; me.text += e === 'u' ? String.fromCharCode(parseInt(code.slice(i + 2, i + 6), 16)) : e === 'n' ? '\n' : e; i += e === 'u' ? 6 : 2; continue; }
      if (code.startsWith('${', i) && (kotlin ? q === '"' : q === '`')) { me.text += '{}'; i = run(i + 2, true); continue; }
      const name = kotlin && q === '"' && /^\$[A-Za-z_]\w*/.exec(code.slice(i, i + 60)); if (name) { me.text += '{}'; i += name[0].length; continue; }
      me.text += code[i++];
    }
    me.end = i + end.length;
    return me.end;
  }
  run(0, false);
  return out;
}
const lineOf = (code, at) => code.slice(0, at).split('\n').length;
const bothWays = (code, at) => /\/\/ fa\b/.test(code.slice(at, (code.indexOf('\n', at) + 1 || code.length + 1) - 1));

// ---- the TV
for (const f of ['android/app/src/main/java/ir/kashi/tv', 'android/live/src/main/java/ir/kashi/live'].flatMap((d) => list(d, '.kt')).filter(wanted)) {
  const code = read(f), all = texts(code, true);
  all.forEach((t, i) => {
    const say = (what) => problems.push(`${f}:${lineOf(code, t.at)}: ${what}: ${t.text.slice(0, 90)}`);
    if (/\b(tx|Words)\(\s*$/.test(t.before)) {
      const twin = all.slice(i + 1).find((x) => x.at >= t.end);
      if (!twin || !/^\s*,\s*$/.test(code.slice(t.end, twin.at))) say('has no text beside it');
      else if (!twin.text.trim() || PERSIAN.test(twin.text)) say('its English is not English');
      else if ((t.text.match(/\{\}/g) || []).length !== (twin.text.match(/\{\}/g) || []).length && !bothWays(code, t.at)) say('its English has other values');
    } else if (PERSIAN.test(t.text) && !bothWays(code, t.at)) {
      const first = all.slice(0, i).reverse().find((x) => x.end <= t.at);
      if (!first || !/\b(tx|Words)\(\s*$/.test(first.before) || !/^\s*,\s*$/.test(code.slice(first.end, t.at))) say('has no English');
    }
  });
}

// ---- the phones
const EN = {}; for (const f of ['page', 'app', 'rooms', 'live']) vm.runInNewContext(read(`web/remote/en-${f}.js`), { EN });
const known = (key, where) => { used.add(key); if (!(key in EN)) problems.push(`${where}: has no English: ${key.slice(0, 90)}`); };
for (const [k, v] of Object.entries(EN)) {
  if (typeof v !== 'string') continue;
  if (!v.trim() || PERSIAN.test(v)) problems.push(`en-*.js: its English is not English: ${k.slice(0, 90)}`);
  if ((k.match(/\{\}/g) || []).length !== (v.match(/\{\d?\}/g) || []).length) problems.push(`en-*.js: its English has other values: ${k.slice(0, 90)}`);
}
for (const f of ['web/remote', 'web/app'].flatMap((d) => list(d, '.js')).filter((f) => !/\/(en-\w+|words|sw|line)\.js$/.test(f))) {
  const code = read(f), mine = wanted(f);
  for (const t of texts(code, false)) {
    if (!PERSIAN.test(t.text)) continue;
    if (/\btr\(?\s*$/.test(t.before)) { if (mine) known(t.text, `${f}:${lineOf(code, t.at)}`); else used.add(t.text); }
    else if (mine && !bothWays(code, t.at)) problems.push(`${f}:${lineOf(code, t.at)}: is not in tr: ${t.text.slice(0, 90)}`);
  }
}
for (const f of [...list('web/remote', '.html'), ...list('web/app', '.html')]) {
  const page = read(f).replace(/<!--[\s\S]*?-->/g, (c) => c.replace(/[^\n]/g, ' ')), where = (at) => `${f}:${lineOf(page, at)}`, mine = wanted(f);
  const found = (s, at) => { const key = s.trim().replace(/\s+/g, ' '); if (PERSIAN.test(key)) { if (mine) known(key, where(at)); else used.add(key); } };
  for (const m of page.matchAll(/<[^>]*>|[^<]+/g)) {
    if (m[0][0] !== '<') { if (!/<[^<>]*\s(lang="fa"|data-en="[^"]+"[^<>]*)>$/.test(page.slice(0, m.index))) found(m[0], m.index); }
    else for (const a of m[0].matchAll(/\s([\w-]+)="([^"]*)"/g)) if (PERSIAN.test(a[2])) { if (/^(aria-label|placeholder|alt|title|content)$/.test(a[1])) found(a[2], m.index); else if (mine) problems.push(`${where(m.index)}: ${a[1]} is not put into English`); }
  }
}
if (!only.length) for (const k of Object.keys(EN)) if (!used.has(k)) problems.push(`en-*.js: nothing says this any more: ${k.slice(0, 90)}`);

const short = process.env.ALL ? problems : problems.slice(0, 60);
for (const p of short) console.log(p);
if (problems.length > short.length) console.log(`… and ${problems.length - short.length} more (ALL=1 shows them)`);
console.log(problems.length ? `${problems.length} without a twin` : `every sentence has its twin: ${Object.keys(EN).length} on the phones`);
process.exit(problems.length ? 1 : 0);
