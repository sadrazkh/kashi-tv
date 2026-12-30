'use strict';
// node tests/whatsnew.js [v0.25.0]: whatsnew.json is what the TV shows of a version before it is put on, so it has to be short, whole and in both
// languages. With a tag: that version has its lines, and is the first. It is looked at before anything is built.
const fs = require('fs'), path = require('path');
const LINES = 4, LONG = 60, PERSIAN = /[\u0600-\u06ff]/, wrong = [];
const all = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'whatsnew.json'), 'utf8')), versions = Object.keys(all), tag = (process.argv[2] || '').replace(/^v/, '');
const code = (v) => v.split('.').reduce((n, x) => n * 1000 + Number(x), 0);
versions.forEach((v, i) => {
  if (!/^\d+\.\d+\.\d+$/.test(v)) wrong.push(`${v} is no version`); if (i && code(v) >= code(versions[i - 1])) wrong.push(`${v} stands after ${versions[i - 1]}: the newest is the first`);
  const { fa = [], en = [], ...more } = all[v]; if (Object.keys(more).length) wrong.push(`${v}: only fa and en, not ${Object.keys(more)}`);
  if (!fa.length || fa.length > LINES || fa.length !== en.length) wrong.push(`${v}: ${fa.length} lines in Persian and ${en.length} in English; one to ${LINES} of each, as many in both`);
  for (const t of [...fa, ...en]) if (typeof t !== 'string' || t !== t.trim() || !t || t.length > LONG || /[\n<>]/.test(t) || t.endsWith('.')) wrong.push(`${v}: one short line without a full stop, up to ${LONG} letters: ${t} (${t.length})`);
  for (const t of fa) if (!PERSIAN.test(t)) wrong.push(`${v}: this is not Persian: ${t}`); for (const t of en) if (PERSIAN.test(t)) wrong.push(`${v}: this is not English: ${t}`);
});
if (tag && !tag.includes('-') && versions[0] !== tag) wrong.push(`${tag} is about to be released, and whatsnew.json begins with ${versions[0]}: write what is new in it, in a few words`);
for (const w of wrong) console.log(process.env.GITHUB_ACTIONS ? `::error title=What is new::${w}` : w);
console.log(wrong.length ? `${wrong.length} wrong` : `ok: ${versions.length} versions, the newest ${versions[0]}`); process.exitCode = wrong.length ? 1 : 0;
