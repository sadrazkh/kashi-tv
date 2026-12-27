'use strict';
// node --test tests/parts.js: tools/parts.js in a small repository of its own, with a part beside it. No network.
const test = require('node:test'), assert = require('node:assert'), fs = require('fs'), os = require('os'), path = require('path');
const { spawnSync } = require('child_process');

const git = (dir, ...args) => {
  const r = spawnSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@t', '-c', 'protocol.file.allow=always', '-c', 'commit.gpgsign=false', '-c', 'tag.gpgsign=false', ...args], { cwd: dir, encoding: 'utf8' });
  assert.equal(r.status, 0, `git ${args.join(' ')}: ${r.stderr}`);
  return r.stdout.trim();
};

/** A part with the versions [tags] one after the other, and a Kashi that stands on [at]. */
function made(t, tags, at) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'parts-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true, maxRetries: 5 }));
  const part = path.join(dir, 'part'), kashi = path.join(dir, 'kashi'), k = { dir, part, kashi };
  fs.mkdirSync(part); fs.mkdirSync(path.join(kashi, 'tools'), { recursive: true });
  git(part, 'init', '-q');
  k.release = (tag, file = 'code.txt') => { fs.writeFileSync(path.join(part, file), tag); git(part, 'add', '-A'); git(part, 'commit', '-qm', tag); git(part, 'tag', '-a', tag, '-m', tag); };
  tags.forEach(tag => k.release(tag));
  fs.copyFileSync(path.join(__dirname, '..', 'tools', 'parts.js'), path.join(kashi, 'tools', 'parts.js'));
  git(kashi, 'init', '-q');
  git(kashi, 'submodule', '--quiet', 'add', part.replace(/\\/g, '/'), 'vpn');
  k.stand = tag => { git(path.join(kashi, 'vpn'), 'checkout', '-q', tag); git(kashi, 'add', 'vpn'); };
  k.write = text => fs.writeFileSync(path.join(kashi, 'parts.properties'), text);
  k.read = () => fs.readFileSync(path.join(kashi, 'parts.properties'), 'utf8');
  k.run = (...args) => {
    const r = spawnSync(process.execPath, [path.join(kashi, 'tools', 'parts.js'), ...args], { cwd: dir, encoding: 'utf8', env: { ...process.env, PARTS_TRIES: '1', GITHUB_ACTIONS: '' } });
    return { ok: r.status === 0, out: r.stdout + r.stderr };
  };
  /** The version whose commit the next commit of Kashi carries. */
  k.stands = () => git(part, 'tag', '--points-at', git(kashi, 'ls-files', '-s', 'vpn').split(/\s/)[1]);
  k.stand(at); k.write(`# a note\nvpn=${at}\n`);
  return k;
}

test('the newest one: nothing to say, for a tag neither', (t) => {
  const k = made(t, ['v1.0.0', 'v1.1.0'], 'v1.1.0');
  assert.ok(k.run().ok); const r = k.run('--strict'); assert.ok(r.ok, r.out); assert.match(r.out, /vpn v1\.1\.0: the newest/);
});

test('something newer: a word on a branch, an error for a tag, with the command', (t) => {
  const k = made(t, ['v1.9.0', 'v1.10.0', 'v2.0.0-beta.1'], 'v1.9.0');
  const a = k.run(); assert.ok(a.ok); assert.match(a.out, /v1\.10\.0 is out, and Kashi has v1\.9\.0/);
  const b = k.run('--strict'); assert.ok(!b.ok); assert.match(b.out, /node tools\/parts\.js --take/);
});

test('a beta is offered to nobody, and gives way to its own final version', (t) => {
  const k = made(t, ['v1.0.0', 'v1.1.0-beta.1'], 'v1.1.0-beta.1');
  assert.ok(k.run('--strict').ok);
  k.release('v1.1.0');
  const r = k.run('--strict'); assert.ok(!r.ok); assert.match(r.out, /v1\.1\.0 is out, and Kashi has v1\.1\.0-beta\.1/);
});

test('--take moves the part, writes its tag and leaves the rest of the file', (t) => {
  const k = made(t, ['v1.0.0', 'v1.1.0'], 'v1.0.0');
  k.release('v1.2.0', 'build.gradle.kts');
  const r = k.run('--take'); assert.ok(r.ok, r.out);
  assert.equal(k.read(), '# a note\nvpn=v1.2.0\n'); assert.equal(k.stands(), 'v1.2.0');
  assert.match(r.out, /counterpart[^]*build\.gradle\.kts/); assert.doesNotMatch(r.out, /code\.txt/);
  assert.equal(git(k.kashi, 'diff', '--cached', '--name-only').includes('parts.properties'), true);
  assert.ok(k.run('--strict').ok);
});

test('another commit than the file\'s tag is an error on a branch too, and --take sets it right', (t) => {
  const k = made(t, ['v1.0.0', 'v1.1.0'], 'v1.1.0');
  k.stand('v1.0.0');
  const r = k.run(); assert.ok(!r.ok); assert.match(r.out, /says v1\.1\.0 .* stands on/);
  assert.ok(k.run('--take').ok); assert.equal(k.stands(), 'v1.1.0'); assert.ok(k.run('--strict').ok);
});

test('a version is held back until a newer one is out', (t) => {
  // v1.0.5, between the two, is not asked for either: whoever went back chose where to
  const k = made(t, ['v1.0.0', 'v1.0.5', 'v1.1.0'], 'v1.0.0');
  k.write('vpn=v1.0.0\nvpn.hold=v1.1.0 does not connect\n');
  const r = k.run('--strict'); assert.ok(r.ok, r.out); assert.match(r.out, /v1\.1\.0 is held back: does not connect/);
  assert.ok(k.run('--take').ok); assert.equal(k.stands(), 'v1.0.0');
  k.release('v1.1.1');
  assert.ok(!k.run('--strict').ok);
  assert.ok(k.run('--take').ok); assert.equal(k.read(), 'vpn=v1.1.1\n');
  k.write('vpn=v1.1.1\nvpn.hold=v1.2.0\n');
  assert.match(k.run().out, /needs its reason/);
});

test('a repository that does not answer is not "nothing newer"', (t) => {
  const k = made(t, ['v1.0.0'], 'v1.0.0');
  fs.renameSync(k.part, k.part + '-gone');
  const a = k.run(); assert.ok(a.ok); assert.match(a.out, /did not answer/); assert.doesNotMatch(a.out, /the newest/);
  assert.ok(!k.run('--strict').ok);
  const b = k.run('--take'); assert.ok(!b.ok); assert.equal(k.read(), '# a note\nvpn=v1.0.0\n');
});

test('a submodule nobody wrote down is an error', (t) => {
  const k = made(t, ['v1.0.0'], 'v1.0.0');
  k.write('# nothing\n');
  const r = k.run(); assert.ok(!r.ok); assert.match(r.out, /vpn has no line/);
});
