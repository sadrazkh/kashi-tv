'use strict';
// All tests of the phone's page, in their parts and beside each other:  node tests/pages.js [which of how many machines, as 2/4]
// A part is what stands in `if (runs(3))` of a test, and has ports of its own. Three at a time: more of them on one machine, and they
// wait for each other longer than a check waits. ONLY: the beginning of a name, as page-vpn. SHOTS: a folder for the pictures.
const { spawn } = require('child_process'), fs = require('fs'), path = require('path');
const [mine, of] = (process.argv[2] || '1/1').split('/').map(Number), only = process.env.ONLY || '', AT_ONCE = Number(process.env.AT_ONCE || 3);
const all = fs.readdirSync(__dirname).filter((f) => /^page(-.*)?\.js$/.test(f)).sort().flatMap((f) => {
  const parts = Math.max(0, ...[...fs.readFileSync(path.join(__dirname, f), 'utf8').matchAll(/\bif \(runs\((\d+)\)\)/g)].map((m) => Number(m[1])));
  return Array.from({ length: parts || 1 }, (_, i) => ({ f, part: parts ? i + 1 : 0, name: f.replace('.js', '') + (parts ? ' ' + (i + 1) : '') }));
});
// two with one port pass until they happen to run beside each other
const owner = new Map();
for (const { f, part, name } of all) for (const [, n] of fs.readFileSync(path.join(__dirname, f), 'utf8').matchAll(/ (?:PORT|DEBUG) = port\(([^()]+)\)/g)) {
  const at = new Function('PART', `return ${n}`)(part), other = owner.get(at); if (other) { console.log(`${name} has the port ${at} of ${other}`); process.exit(1); }
  owner.set(at, name);
}
const todo = all.filter((_, i) => i % of === mine - 1).filter((t) => t.name.startsWith(only));
if (!todo.length) { console.log('no such test'); process.exit(1); }

const failed = [];
function run({ f, part, name }) {
  return new Promise((r) => {
    const from = Date.now(), env = { ...process.env, ...(part && { PART: String(part) }) }; if (!part) delete env.PART;
    const child = spawn(process.execPath, [path.join(__dirname, f)], { env, stdio: ['ignore', 'pipe', 'pipe'] }); let said = '';
    for (const s of [child.stdout, child.stderr]) s.setEncoding('utf8').on('data', (d) => { said += d; });
    // each on its own page of the log, whole, and not line by line between the others
    child.on('close', (code) => {
      const took = Math.round((Date.now() - from) / 1000), passed = said.split('\n').filter((l) => l.startsWith('pass')).length;
      const wrong = code || !passed; if (wrong) failed.push(name);
      if (process.env.GITHUB_ACTIONS) console.log(`${wrong ? '' : '::group::'}${name}: ${wrong ? 'FAILED' : 'passed'}, ${passed} checks, ${took} s\n${said}${wrong ? '' : '::endgroup::'}`);
      else { console.log(`${name}: ${wrong ? 'FAILED' : 'passed'}, ${passed} checks, ${took} s`); if (wrong) console.log(said.split('\n').filter((l) => l && !l.startsWith('pass')).join('\n')); }
      r();
    });
  });
}
(async () => {
  const left = [...todo], from = Date.now();
  await Promise.all(Array.from({ length: AT_ONCE }, async () => { while (left.length) await run(left.shift()); }));
  console.log(failed.length ? `${failed.length} of ${todo.length} failed: ${failed.join(', ')}` : `all ${todo.length} passed in ${Math.round((Date.now() - from) / 1000)} s`);
  process.exit(failed.length ? 1 : 0);
})();
