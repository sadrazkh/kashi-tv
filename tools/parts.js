#!/usr/bin/env node
// What is built into Kashi from other repositories (the submodules), and whether something newer is out.
// docs/parts.md says when to run it.
//
//   node tools/parts.js            what each part stands on, and what is newer
//   node tools/parts.js --strict   the same, and something newer is an error: a tag's build (build.yml)
//   node tools/parts.js --take     moves every part to its newest version
//
// parts.properties: "vpn=v1.50.0" is the tag the submodule vpn stands on. "vpn.hold=v1.51.0 <why>" stays on it
// until something newer than v1.51.0 is out. A tag with a "-" is a beta and is never offered.
const fs = require('fs'), path = require('path');
const { spawnSync } = require('child_process');

const ROOT = path.join(__dirname, '..'), FILE = path.join(ROOT, 'parts.properties');
const TAKE = process.argv.includes('--take'), STRICT = process.argv.includes('--strict');
const TRIES = +process.env.PARTS_TRIES || 3;

// long paths: Git for Windows stops at 260 characters, and a submodule's objects lie deep
const run = (args, more) => spawnSync('git', ['-c', 'core.longpaths=true', ...args], { cwd: ROOT, encoding: 'utf8', maxBuffer: 1 << 26, ...more });
const git = (...args) => {
  const r = run(args);
  if (r.status !== 0) throw new Error(`git ${args.join(' ')}: ${(r.stderr || String(r.error || '')).trim()}`);
  return r.stdout.trim();
};

/** One line of a build's page, readable there without a sign-in; plain text at home. */
let failed = false;
const say = (kind, text) => {
  if (kind === 'error') failed = true;
  console.log(process.env.GITHUB_ACTIONS && kind ? `::${kind} title=Parts::${text.replace(/%/g, '%25').replace(/\n/g, '%0A')}` : text);
};

const order = tag => { const m = /^v?(\d+(?:\.\d+)*)(-.+)?$/.exec(tag); return m && [...m[1].split('.').map(Number), m[2] ? -1 : 0]; };
/** Whether tag [a] is newer than [b]; a beta comes before its own final version. */
const newer = (a, b) => {
  const x = order(a), y = order(b);
  if (!x || !y) return !!x;
  const beta = [x.pop(), y.pop()];
  for (let i = 0; i < Math.max(x.length, y.length); i++) if ((x[i] || 0) !== (y[i] || 0)) return (x[i] || 0) > (y[i] || 0);
  return beta[0] > beta[1];
};

/** The tags of a repository with their commits; null: it did not answer, which is not "nothing newer". */
const tagsOf = url => {
  for (let i = 1; i <= TRIES; i++) {
    const r = run(['ls-remote', '--tags', url], { timeout: 15000, env: { ...process.env, GIT_TERMINAL_PROMPT: '0' } });
    if (r.status === 0) {
      const tags = new Map();
      // an annotated tag comes twice, and the second line ("^{}") has its commit
      for (const l of r.stdout.split('\n')) { const m = /^(\w+)\trefs\/tags\/(.+?)(\^\{\})?$/.exec(l.trim()); if (m && (m[3] || !tags.has(m[2]))) tags.set(m[2], m[1]); }
      return tags;
    }
    if (i < TRIES) Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, i * 3000);
  }
  return null;
};

function parts() {
  const said = {};
  for (const l of fs.readFileSync(FILE, 'utf8').split(/\r?\n/)) { const m = /^([\w.-]+)=(.*)$/.exec(l); if (m) said[m[1]] = m[2].trim(); }
  const modules = git('config', '-f', '.gitmodules', '--get-regexp', '^submodule\\..*\\.path$').split('\n').map(l => l.replace(/^submodule\.(.*)\.path (.*)$/, '$1\n$2').split('\n'));
  for (const k of Object.keys(said)) if (!modules.some(([, p]) => p === k.replace(/\.hold$/, ''))) throw new Error(`parts.properties names "${k}", and there is no such submodule`);
  return modules.map(([name, dir]) => {
    if (!said[dir]) throw new Error(`the submodule ${dir} has no line in parts.properties`);
    const [hold, ...why] = (said[dir + '.hold'] || '').split(/\s+/);
    if (hold && !why.length) throw new Error(`${dir}.hold=${hold} needs its reason after it`);
    return { dir, tag: said[dir], hold, why: why.join(' '), url: git('config', '-f', '.gitmodules', `submodule.${name}.url`), commit: git('ls-files', '-s', dir).split(/\s/)[1] };
  });
}

/** What Kashi keeps a counterpart of (its Gradle files, manifest and build steps), as changed between two commits. */
const toRead = (dir, from, to) => { try { return git('-C', dir, 'diff', '--name-only', from, to).split('\n').filter(f => /(\.gradle(\.kts)?|gradle\.properties|AndroidManifest\.xml|\.sh|\.pro)$/.test(f)); } catch (e) { return []; } };

function main() {
  const all = parts();
  for (const p of all) p.tags = tagsOf(p.url);
  const silent = all.filter(p => !p.tags);
  for (const p of silent) say(STRICT || TAKE ? 'error' : 'warning', `${p.dir}: ${p.url} did not answer, so nobody knows whether something newer is out. ${/kashi-vod/.test(p.url) ? 'It is a closed repository: the build needs its key FILM_KEY (docs/parts.md).' : 'Try again.'}`);
  if (TAKE && silent.length) return;                      // all of them or none

  const late = [];
  for (const p of all.filter(p => p.tags)) {
    const finals = [...p.tags.keys()].filter(t => order(t) && !t.includes('-') && (!p.hold || newer(t, p.hold))).sort((a, b) => newer(a, b) ? -1 : 1);
    p.to = finals.length && newer(finals[0], p.tag) ? finals[0] : p.tag;
    if (TAKE) { take(p); continue; }
    if (!p.tags.has(p.tag)) say('error', `${p.dir}: parts.properties says ${p.tag}, and ${p.url} has no such tag`);
    else if (p.tags.get(p.tag) !== p.commit) say('error', `${p.dir}: parts.properties says ${p.tag} (${p.tags.get(p.tag).slice(0, 9)}), and the submodule stands on ${p.commit.slice(0, 9)}. Both are set right by: node tools/parts.js --take`);
    else if (p.to === p.tag) say('', `${p.dir} ${p.tag}: ${p.hold && newer(p.hold, p.tag) ? 'stays' : 'the newest'}`);
    else late.push(p);
    if (p.hold && newer(p.hold, p.tag)) say('notice', `${p.dir} ${p.hold} is held back: ${p.why}`);
  }
  if (late.length) say(STRICT ? 'error' : 'warning', late.map(p => `${p.dir}: ${p.to} is out, and Kashi has ${p.tag}. ${p.url.replace(/\.git$/, '')}/compare/${p.tag}...${p.to}`).join('\n')
    + (STRICT ? '\nNothing is published. ' : '\nBefore the next tag: ') + 'node tools/parts.js --take, commit, push, and tag again once that build is green (docs/parts.md)');
}

function take(p) {
  const to = p.tags.get(p.to);
  if (!to) { say('error', `${p.dir}: ${p.url} has no tag ${p.to}`); return; }
  if (!fs.existsSync(path.join(ROOT, p.dir, '.git'))) git('submodule', '--quiet', 'update', '--init', '--', p.dir);
  if (p.to === p.tag && to === p.commit) { say('', `${p.dir} ${p.tag}: the newest`); return; }
  git('-C', p.dir, 'fetch', '-q', 'origin', `+refs/tags/${p.to}:refs/tags/${p.to}`);
  git('-C', p.dir, 'checkout', '-q', to);
  let text = fs.readFileSync(FILE, 'utf8').replace(new RegExp(`^${p.dir}=.*$`, 'm'), `${p.dir}=${p.to}`);
  if (p.hold && newer(p.to, p.hold)) text = text.replace(new RegExp(`^${p.dir}\\.hold=.*\\r?\\n?`, 'm'), '');    // it is behind us
  fs.writeFileSync(FILE, text);
  git('add', '--', p.dir, 'parts.properties');
  say('', `${p.dir}: ${p.tag} -> ${p.to}`);
  const read = toRead(p.dir, p.commit, to);
  if (read.length) say('', `  Kashi has a counterpart of these, look whether it has to change too:\n${read.map(f => '    ' + f).join('\n')}`);
}

try { main(); } catch (e) { say('error', e.message); }
process.exitCode = failed ? 1 : 0;
