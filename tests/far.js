'use strict';
// Two countries on one machine: the TV behind one home's modem, the phone behind another's, and the relay
// between them, with the real link and the phones' app as it is published in a real Chrome:
//   sudo node tests/far.js <kashilink>          (Linux; it makes network namespaces of its own and takes them away)
// It shows by which way the phone gets there through three kinds of network, and what the relay sees of it; and the same with a relay
// on a host that has no UDP, where a STUN server tells the two how they look from outside.
const { spawn, execFileSync } = require('child_process'), fs = require('fs'), os = require('os'), path = require('path'), http = require('http');
const { browser, check, done, sleep, until } = require('./chrome.js');
const root = path.join(__dirname, '..'), [role, ...args] = process.argv.slice(2);
const WORLD = '203.0.113.1', RELAY = 8080, UDP = 3478, FLAT = 8081, STUN = 3479, KEY = 'a-key-for-this-test', BOX = '192.168.1.2', SIM = 8765, SITE = 8803, SAID = '@@';
const sh = (c) => execFileSync('bash', ['-c', c], { encoding: 'utf8' });
const NETS = ['kworld', 'kmodem1', 'kmodem2', 'kbox', 'kphone'];
const clean = () => { for (const n of NETS) try { sh(`ip netns pids ${n} | xargs -r kill -9; ip netns del ${n}`); } catch { /* it was not there */ } };
/** This script again in another of them. What it tells comes line by line. */
const within = (net, ...a) => spawn('ip', ['netns', 'exec', net, process.execPath, __filename, ...a], { stdio: ['pipe', 'pipe', 'inherit'] });
const tell = (o) => console.log(SAID + JSON.stringify(o));
async function* heard(child) { for await (const l of require('readline').createInterface({ input: child.stdout })) if (l.startsWith(SAID)) yield JSON.parse(l.slice(2)); else console.log('  ' + l); }

function build() {
  clean();
  const c = NETS.map((n) => `ip netns add ${n}; ip -n ${n} link set dev lo up`);
  // ip takes a bare "br" for "broadcast"
  c.push(`ip -n kworld link add name hub type bridge; ip -n kworld addr add ${WORLD}/24 dev hub; ip -n kworld link set dev hub up`);
  for (const [i, home] of [[1, 'kbox'], [2, 'kphone']]) {
    const m = 'kmodem' + i, x = `ip netns exec ${m}`;
    c.push(`ip link add name wan netns ${m} type veth peer name w${i} netns kworld; ip -n kworld link set dev w${i} master hub; ip -n kworld link set dev w${i} up`,
      `ip -n ${m} addr add 203.0.113.${i}0/24 dev wan; ip -n ${m} link set dev wan up`,
      `ip link add name lan netns ${m} type veth peer name eth0 netns ${home}; ip -n ${m} addr add 192.168.${i}.1/24 dev lan; ip -n ${m} link set dev lan up`,
      `ip -n ${home} addr add 192.168.${i}.2/24 dev eth0; ip -n ${home} link set dev eth0 up; ip -n ${home} route add default via 192.168.${i}.1`,
      `${x} sysctl -qw net.ipv4.ip_forward=1`,
      // a home's modem: out as itself, and in only for who was written to
      ...['INPUT', 'FORWARD'].map((k) => `${x} iptables -A ${k} -i wan -m conntrack --ctstate ESTABLISHED,RELATED -j ACCEPT; ${x} iptables -A ${k} -i wan -j DROP`),
      `${x} iptables -t nat -A POSTROUTING -o wan -j MASQUERADE`,
      `${x} tc qdisc add dev wan root netem delay 20ms || true`);          // London to Madrid and back
  }
  sh('set -ex\n' + c.join('\n'));
}
const modem2 = (c) => sh(c.split(';').map((r) => `ip netns exec kmodem2 iptables ${r}`).join('\n'));

/** The home with the TV: the simulator, its link, the relay joined, and an invitation for each phone to come. */
async function box(link, dir, n) {
  const child = spawn(link, ['-listen', ':8766', '-stun', `${WORLD}:${STUN}`, '-http', `http://127.0.0.1:${SIM}`, '-key', path.join(dir, 'link.pem')], { stdio: ['pipe', 'pipe', 'inherit'] });
  const lines = require('readline').createInterface({ input: child.stdout }), waits = new Map(); let print; child.stdin.write(BOX + '\n');
  lines.on('line', (l) => { const o = JSON.parse(l); if (o.print) print = o.print; else waits.get(o.line)?.(l); });
  http.createServer((q, r) => { let b = ''; q.on('data', (c) => { b += c; }); q.on('end', () => { waits.set(JSON.parse(b).line, (l) => r.end(l)); child.stdin.write(b + '\n'); }); }).listen(8770, '127.0.0.1');
  await until(() => print);
  spawn(process.execPath, [path.join(root, 'sim/server.js')], { env: { ...process.env, PORT: SIM, HERE: `${BOX}-${print}`, SITE: 'http://x/', LINE: 'http://127.0.0.1:8770/' }, stdio: 'ignore' });
  let token = ''; const ask = (what, o) => fetch(`http://127.0.0.1:${SIM}/${what}`, { method: 'POST', headers: { Authorization: 'Bearer ' + token }, body: JSON.stringify(o) }).then((r) => r.json());
  await until(() => ask('sim/tv', {})); token = (await ask('api/pair', { code: (await ask('sim/tv', { focus: 4 })).code, name: 'خانه' })).token;
  const joined = await ask('api/away', { url: `http://${WORLD}:${RELAY}`, key: KEY });
  const state = () => fetch(`http://127.0.0.1:${SIM}/api/state`, { headers: { Authorization: 'Bearer ' + token } }).then((r) => r.json());
  await until(async () => (await state()).away.up);
  const invites = []; for (let i = 0; i < n; i++) invites.push((await ask('api/invite', {})).code);
  tell({ print, joined, away: (await state()).away.url, invites });
  // the word of the world: another relay now
  for await (const url of require('readline').createInterface({ input: process.stdin })) { const moved = await ask('api/away', { url, key: KEY }); await until(async () => (await state()).away.up); tell({ moved, away: (await state()).away }); }
}

/** The phone abroad: invited, and never in that home. */
async function phone(dir, print, away, invite, how, flat) {
  const out = path.join(dir, 'site'); fs.writeFileSync(path.join(dir, 'none.js'), ''); require('../tools/site.js').site(out, path.join(dir, 'none.js'));
  const f = path.join(out, 'index.html'); fs.writeFileSync(f, fs.readFileSync(f, 'utf8').replace("connect-src 'self' https:", `connect-src 'self' ${new URL(away).origin}`));
  const l = path.join(out, 'line.js'); fs.writeFileSync(l, fs.readFileSync(l, 'utf8').replace(/static STUN = \[.*\];/, `static STUN = ['stun:${WORLD}:${STUN}'];`));
  const types = { html: 'text/html', js: 'text/javascript', css: 'text/css', json: 'application/manifest+json' };
  http.createServer((q, r) => { const g = path.join(out, q.url.split('?')[0].slice(1) || 'index.html'); if (!fs.existsSync(g)) { r.writeHead(404); return r.end(); } r.writeHead(200, { 'Content-Type': types[g.split('.').pop()] || 'application/octet-stream' }); r.end(fs.readFileSync(g)); }).listen(SITE);
  const chrome = await browser(9397, null), say = (what, ok, more = '') => tell([what, !!ok, String(more)]), t = Date.now();
  const P = await chrome.page(390, 844, 2, true, `http://localhost:${SITE}/#i=${invite}-${BOX}-${print}-${encodeURIComponent(away)}`);
  await P.sees(`!document.getElementById('pair').hidden`); await P.fill({ phoneName: 'لندن' }); const asked = Date.now(); await P.press('#pairForm button');
  say('the phone is paired', await P.sees(`document.querySelectorAll('.tile').length === 4 && document.getElementById('pair').hidden && way.token`, 25), `${Date.now() - asked} ms; ` + await P.js(`document.getElementById('pairSaid').textContent`));
  const got = await until(async () => { const h = await P.js(`way.how()`); return h === how && h; }, 12); say(`it goes by the way there is: ${how}`, got, got || await P.js(`Promise.all([way.how(), way.probe(() => {})]).then(JSON.stringify)`));
  const level = `ask('state').then((s) => s.volume.level)`, was = await P.js(level); await P.js(`press('volup')`); say('its keys work', await P.sees(`${level}.then((l) => l > ${was})`));
  say('the time of one request', true, await P.js(`(async () => { const t = performance.now(); for (let i = 0; i < 10; i++) await ask('state'); return Math.round((performance.now() - t) / 10) + ' ms'; })()`));
  if (flat) {
    if (how === 'sealed') say('it knows that no line of its own opens there', (await P.js(`way.probe(() => {})`)).line === '');
    tell({ token: await P.js('token'), seconds: (Date.now() - t) / 1000 }); chrome.close(); process.exit(0);
  }
  await P.js(`go('keys')`); say('the TV\'s picture is drawn', await P.sees(`!document.getElementById('live').hidden && Number(document.getElementById('live').dataset.drawn) > 0`, 15)); await P.js(`go('settings')`);
  say('six digits pair nobody from there', await P.js(`ask('pair', { code: '123456', name: 'x' }).then(() => 'paired', (e) => e.message)`).then((m) => m.includes('فقط در خانه')));
  if (how === 'sealed') say('a file is not offered', await P.sees(`document.getElementById('fromPhone').hidden`));
  else {
    say('an app\'s file can be sent', await P.sees(`!document.getElementById('fromPhone').hidden`));
    const sent = await P.js(`(async () => { const t = performance.now(), r = await way.request('install/file', { method: 'POST', headers: { Authorization: 'Bearer ' + token }, body: new Blob([new Uint8Array(12e6).fill(7)]) }); return r.status + ' ' + (await ask('state')).install + ' ' + Math.round(performance.now() - t) + ' ms'; })()`);
    say('and 12 MB of it arrive', sent.startsWith('200 روی تلویزیون'), sent);
    // a hotel's Wi-Fi: what goes up stands in a queue, and the question for the TV's state behind it
    if (how === 'straight') {
      sh('tc qdisc add dev eth0 root tbf rate 160kbit burst 8kb latency 1000ms');
      const slow = await P.js(`(async () => { const t = performance.now(), { line } = way; let least = 1e9; const eye = setInterval(() => { least = Math.min(least, misses ? 0 : 1); }, 200); try {
        const { id } = await ask('voice/new', { kind: 'sound', size: 3e5, seconds: 60 }); await give('voice/piece?id=' + id, new Blob([new Uint8Array(3e5).fill(5)]), 0); await ask('state');
        return [way.line === line && line.up ? 'one line' : 'another line', least ? 'never lost' : 'lost', Math.round(performance.now() - t) + ' ms'].join(', '); } catch (e) { return String(e); } finally { clearInterval(eye); } })()`);
      say('a message goes up a narrow way, on the same line and with the TV in reach', slow.startsWith('one line, never lost'), slow); sh('tc qdisc del dev eth0 root');
    }
  }
  say('the settings say by which way', await P.sees(`document.getElementById('awayText').textContent === FAR.${how}`), await P.js(`document.getElementById('awayText').textContent`));
  tell({ token: await P.js('token'), seconds: (Date.now() - t) / 1000 }); chrome.close(); process.exit(0);
}

async function world(link, dir) {
  const { createRelay, createBridge } = require('../relay/server.js'), bridge = createBridge(), stun = createBridge(); let asks = [], bytes = 0, clear = false;
  bridge.socket.on('message', (m) => { bytes += m.length; if (/Bearer|"t":"|\/api\/|لندن/.test(m.toString('utf8'))) clear = true; }).bind(UDP, WORLD);
  stun.socket.bind(STUN, WORLD);
  for (const [port, o] of [[RELAY, { bridge }], [FLAT, {}]]) createRelay({ key: KEY, web: path.join(root, 'web', 'remote'), ...o }).on('request', (q) => { if (q.url.startsWith('/b/') && q.method !== 'OPTIONS') asks.push([q.url.replace(/^\/b\/\w+\//, ''), q.headers.authorization || '']); }).listen(port, WORLD);
  const ways = [
    ['two homes', 'straight', null],
    // each address it writes to sees another port of it: nobody can be told where to knock
    ['a mobile network', 'bridge', '-t nat -F POSTROUTING;-t nat -A POSTROUTING -o wan -p udp -j MASQUERADE --random-fully;-t nat -A POSTROUTING -o wan -j MASQUERADE'],
    ['a network without UDP', 'sealed', '-I FORWARD -i lan -p udp -j DROP'],
    ['a mobile network, a relay without UDP', 'sealed', '-D FORWARD -i lan -p udp -j DROP', true],
    ['two homes, a relay without UDP', 'straight', '-t nat -F POSTROUTING;-t nat -A POSTROUTING -o wan -j MASQUERADE', true]
  ];
  const home = within('kbox', 'box', link, dir, String(ways.length)), tv = heard(home); let { print, joined, away, invites } = (await tv.next()).value, was = false;
  check('the TV has joined the relay', joined.ok && away, JSON.stringify(joined));
  for (const [i, [net, how, rules, flat]] of ways.entries()) {
    if (rules) modem2(rules);
    if (flat && !was) { was = true; home.stdin.write(`http://${WORLD}:${FLAT}\n`); const o = (await tv.next()).value; check('it has joined the one without UDP, and knows that', o.moved.ok && o.away.udp === false, JSON.stringify(o)); away = o.away.url; }
    asks = []; bytes = 0; const mine = path.join(dir, String(i)); fs.mkdirSync(mine); let last;
    for await (const o of heard(within('kphone', 'phone', mine, print, away, invites[i], how, ...(flat ? ['flat'] : [])))) if (Array.isArray(o)) check(`${net}: ${o[0]}`, o[1], o[2]); else last = o;
    check(`${net}: the phone went through all of it`, last?.token, `${last?.seconds} s`);
    const through = `${asks.length} requests, ${Math.round(bytes / 1024)} KB of datagrams`, own = asks.filter(([p]) => /^api\//.test(p) && p !== 'api/line');
    if (flat && how === 'straight') { check(`${net}: before there is a line it goes locked, and then not by the relay`, own.length < 12 && own.every(([p, k]) => p === 'api/sealed' && !k) && asks.some(([p]) => p === 'api/line'), through + ' ' + JSON.stringify(own.slice(0, 12))); continue; }
    if (how === 'sealed') { check(`${net}: all of it by the relay, and locked`, own.length > 10 && own.every(([p, k]) => p === 'api/sealed' && !k), through + ' ' + JSON.stringify(own.filter(([p]) => p !== 'api/sealed').slice(0, 3))); continue; }
    check(`${net}: the relay heard no request and no key of the phone`, !own.length && asks.every(([, k]) => !k), through + ' ' + JSON.stringify(own.slice(0, 3)));
    check(how === 'straight' ? `${net}: and what they say does not pass it` : `${net}: what passes it is locked`, how === 'straight' ? bytes < 1e6 : bytes > 12e6 && !clear, through);
  }
}

if (role === 'box') box(args[0], args[1], Number(args[2])).catch((e) => { tell({ joined: { error: String(e.stack) } }); });
else if (role === 'phone') phone(...args).catch((e) => { tell(['the phone\'s run finished', false, String(e.stack)]); process.exit(1); });
else if (role === 'world') world(...args).catch((e) => check('the run finished', false, e.stack)).finally(() => done('Far', () => { for (const n of ['kbox', 'kphone']) try { sh(`ip netns pids ${n} | xargs -r kill -9`); } catch { /* gone */ } }));
else {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'kashi-far-'));
  try { build(); } catch (e) { check('the two homes are built', false, String(e.stderr || e.stack).slice(-700)); done('Far', clean); return; }
  spawn('ip', ['netns', 'exec', 'kworld', process.execPath, __filename, 'world', path.resolve(role), dir], { stdio: 'inherit' }).on('exit', (c) => { clean(); fs.rmSync(dir, { recursive: true, force: true }); process.exit(c ?? 1); });
}
