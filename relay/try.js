'use strict';
// sudo node relay/try.js kashi-relay.zip — the download as a person uses it: unpacked and started, with Docker and
// without it, and a pretend box and phone behind its https. For a throwaway server only (the workflow's): it takes
// ports 80 and 443, installs packages and removes the relay that is there. The tests of server.js itself: test.js.
const { spawnSync } = require('child_process'), dgram = require('dgram'), crypto = require('crypto'), fs = require('fs'), http = require('http'), https = require('https'), os = require('os'), path = require('path');
const { check, done, sleep, until } = require('../tests/chrome.js');
const NAME = 'tv.localhost', HOME = '/opt/kashi-relay', UNITS = ['kashi-relay', 'kashi-caddy'];
const SECRET = crypto.randomBytes(32).toString('hex'), ID = crypto.createHash('sha256').update(SECRET).digest('hex').slice(0, 32);
const zip = path.resolve(process.argv[2]), dir = fs.mkdtempSync(path.join(os.tmpdir(), 'kashi-relay-'));

const sh = (command) => { const r = spawnSync('bash', ['-c', command], { encoding: 'utf8' }); return (r.stdout + r.stderr).trim(); };
/** Unpacks the download over what is there, and runs its start.sh. The line for the phone is in [line]: with the key, or without one where it is open. */
function start(...args) {
  sh(`unzip -qo ${zip} -d ${dir}`);
  const r = spawnSync('bash', [path.join(dir, 'kashi-relay', 'start.sh'), ...args], { encoding: 'utf8' }), said = r.stdout + r.stderr;
  console.log(`\n$ start.sh ${args.join(' ')}\n${said}`);
  return { ok: r.status === 0, said: said.trim().slice(-600), line: /^https:\/\/\S+$/m.exec(r.stdout)?.[0] };
}
const ask = (where, { method = 'GET', headers, body } = {}) => new Promise((ok, no) => {
  const r = https.request({ host: '127.0.0.1', servername: NAME, path: where, method, headers: { Host: NAME, ...headers }, rejectUnauthorized: false, agent: false, timeout: 40000 }, (a) => {
    const parts = []; a.on('data', (c) => parts.push(c)); a.on('end', () => ok({ status: a.statusCode, type: a.headers['content-type'], cookie: a.headers['set-cookie']?.[0].split(';')[0], body: Buffer.concat(parts) }));
  });
  r.on('timeout', () => r.destroy(new Error('timeout'))).on('error', no); r.end(body);
});

/** A box that brings no key: the status it gets. */
const keyless = async () => (await ask('/box/hello', { method: 'POST', headers: { 'X-Box': SECRET }, body: '{}' })).status;

/** The panel, as its page asks it: the password is made with the owner's [line], and one is put into the list, who comes in with a key of their own. */
async function lends(how, line) {
  let cookie = ''; const panel = async (name, o) => {
    const a = await ask('/panel/api/' + name, { method: o ? 'POST' : 'GET', headers: { 'X-Panel': '1', ...(cookie && { Cookie: cookie }) }, body: o && JSON.stringify(o) }); if (a.cookie) cookie = a.cookie;
    return { status: a.status, ...JSON.parse(a.body) };
  };
  const me = await panel('me'); check(`${how}: the panel is there, and what is written to it lasts`, me.lasting && !me.ready, JSON.stringify(me));
  const in_ = await panel('start', { line, password: 'for this test' }), made = await panel('add', { name: 'x', until: Date.now() + 9e6 }), { all } = await panel('list');
  check(`${how}: a customer is made in it`, in_.status === 200 && made.status === 200 && all?.length === 1, JSON.stringify([in_, made]));
  return all?.[0].key;
}
/** Whether that customer's TV is let in, and no other. */
async function lent(how, key) {
  const box = crypto.randomBytes(32).toString('hex'), come = async (k, b) => (await ask('/box/hello', { method: 'POST', headers: { Authorization: 'Bearer ' + k, 'X-Box': b }, body: '{}' })).status;
  const got = [await come(key, LENT), await come(key, box), await come('0'.repeat(32), box)]; check(`${how}: the customer's TV comes in, and no other`, got.join() === '200,403,401', got.join());
}
const LENT = crypto.randomBytes(32).toString('hex');

/** Asks its UDP port 443 "how do I look from there", as a phone does: this machine's own port, or null. */
const seen = () => new Promise((ok) => {
  const s = dgram.createSocket('udp4'), q = Buffer.concat([Buffer.from([0, 1, 0, 0, 0x21, 0x12, 0xa4, 0x42]), crypto.randomBytes(12)]), host = sh('hostname -I').split(' ')[0];
  s.on('message', (m) => { ok(m.subarray(8, 20).equals(q.subarray(8)) ? { same: (m.readUInt16BE(26) ^ 0x2112) === s.address().port } : null); s.close(); });
  s.send(q, 443, host); setTimeout(() => ok(null), 3000);
});

/** A box and its phone, by the line start.sh gave. */
async function carries(how, line) {
  if (!line?.includes('#')) throw new Error(`${how}: no line with a key for the phone, nothing more to try`);
  const key = String(line).split('#')[1], jpeg = crypto.randomBytes(150000);
  const box = (what, body = '{}', headers = {}) => ask('/box/' + what, { method: 'POST', headers: { Authorization: 'Bearer ' + key, 'X-Box': SECRET, ...headers }, body });
  const phone = (what, body) => ask(`/b/${ID}/${what}`, body && { method: 'POST', body });
  const hello = await box('hello'); check(`${how}: a box is let in`, hello.status === 200 && JSON.parse(hello.body).raw === true, hello.status);
  const named = fs.readFileSync(path.join(dir, 'kashi-relay', 'version'), 'utf8').trim(); check(`${how}: and told its version, ${named}`, named && JSON.parse(hello.body).version === named, hello.body);
  let on = true; const answers = [];
  const living = (async () => {
    while (on) for (const a of JSON.parse((await box('poll')).body).asks) answers.push((async () => {
      if (a.path === '/api/screen') { await sleep(1500); await box('answer', jpeg, { 'X-Ask': a.id, 'X-Status': '200', 'Content-Type': 'application/octet-stream' }); }
      else await box('answer', JSON.stringify({ id: a.id, status: 200, type: 'application/json', body: Buffer.from(JSON.stringify({ ok: true, udp: a.query.udp })).toString('base64') }));
    })().catch((e) => check(`${how}: the box answers`, false, e.message)));
  })().catch((e) => check(`${how}: the box waits`, false, e.message));
  await sleep(300);
  const at = Date.now(), picture = phone('api/screen?raw=1').then((r) => ({ ...r, ms: Date.now() - at }));
  const pressed = await phone('api/key', '{"key":"ok"}'), ms = Date.now() - at;
  check(`${how}: a key goes at once, a picture on its way or not`, pressed.status === 200 && ms < 1000, `${pressed.status} ${ms} ms`);
  const p = await picture;
  check(`${how}: the picture comes as it was sent`, p.status === 200 && p.type === 'application/octet-stream' && p.body.equals(jpeg) && p.ms < 2500, `${p.status} ${p.type} ${p.body.length} ${p.ms} ms`);
  const { udp } = JSON.parse((await phone('api/line', JSON.stringify({ line: 'kashi' + '0'.repeat(27) }))).body); check(`${how}: phone and box can meet there`, udp === '443' && await seen(), udp);
  check(`${how}: the phone's page is there`, String((await phone('')).body).includes('pairForm'));
  on = false; await phone('api/state'); await living;
  await Promise.all(answers);              // start.sh holds this process next, and one still on its way would be counted late
}
const free = () => sh(`ss -Hltun '( sport = :80 or sport = :443 )'`) === '';
const nothing = () => !fs.existsSync(HOME) && !UNITS.some((u) => fs.existsSync(`/etc/systemd/system/${u}.service`)) && !['kashi-caddy', 'kashi-relay', 'private/kashi-relay'].some((d) => fs.existsSync('/var/lib/' + d)) && free()
  && sh('docker ps -aq --filter label=com.docker.compose.project=kashi-relay; docker volume ls -q --filter label=com.docker.compose.project=kashi-relay') === '';

(async () => {
  // GitHub's machines are not all alike: one that has a program of its own there says nothing about the relay, and it is not ours to stop
  if (!free()) {
    const by = sh(`ss -ltnup '( sport = :80 or sport = :443 )'`), unit = by.match(/\(\("([^"]+)"/)?.[1];
    check('ports 80 and 443 are free on this machine, so that the relay can be tried', false, by + '\n' + sh(`systemctl cat ${unit} | grep -v '^#' | head -n 15`));
    return;
  }
  // ---- what is wrong is said before anything is done
  const other = http.createServer().listen(80); await sleep(300);
  let r = start(NAME); check('a taken port is told of, and by whom', !r.ok && /دست برنامه‌ی دیگری است: \S/.test(r.said) && !fs.existsSync(HOME), r.said);
  other.close(); await sleep(300);
  r = start('kashi.invalid'); check('so is a name that leads nowhere', !r.ok && r.said.includes('به هیچ سروری نمی‌رسد') && !fs.existsSync(HOME), r.said);
  // these machines do not know their own public address: it is asked outside. No certificate comes for it here, so the name is all there is to see
  r = start('--name'); check('without a name it takes one made of the address', r.ok && /^\d+-\d+-\d+-\d+\.sslip\.io$/.test(r.said) && !/^(10|127|192-168)-/.test(r.said) && !fs.existsSync(HOME), r.said);

  // ---- with Docker
  const composed = sh(`cd ${dir}/kashi-relay && export DOMAIN=${NAME} RELAY_KEY=x && docker compose config -q && RELAY_OPEN=1 docker compose config | grep RELAY_OPEN`);
  check('Docker: it is told whether it is open, and needs no word where it is not', composed === 'RELAY_OPEN: "1"', composed);
  const first = start(NAME); check('Docker: it starts', first.ok && first.line && sh('systemctl is-active kashi-relay') !== 'active', first.said);
  await carries('Docker', first.line);
  const theirs = await lends('Docker', first.line); check('Docker: nobody else on the server reads the list', sh(`stat -c '%a %u' /var/lib/kashi-relay /var/lib/kashi-relay/customers.json; getent passwd 8797`) === '700 8797\n600 8797', sh('ls -lan /var/lib/kashi-relay')); await lent('Docker', theirs);
  check('Docker: it is found healthy', await until(() => sh('docker ps --filter label=com.docker.compose.service=relay --format "{{.Status}}"').includes('(healthy)'), 45), sh('docker ps'));
  let again = start(); check('Docker: again, and the key stays', again.ok && again.line === first.line, again.said);
  await carries('Docker again', again.line); await lent('Docker again', theirs);
  r = start('--remove'); check('Docker: all of it goes away', r.ok && nothing(), r.said + sh('ls /opt; docker ps -a; docker volume ls'));

  // ---- without it
  const plain = start('--no-docker', NAME); check('no Docker: it starts', plain.ok && plain.line && plain.line !== first.line, plain.said + sh('systemctl status kashi-relay kashi-caddy --no-pager | tail -n 40'));
  await carries('no Docker', plain.line);
  const hers = await lends('no Docker', plain.line); await lent('no Docker', hers);
  const pid = () => sh('systemctl show -p MainPID --value kashi-relay'), user = sh(`ps -o user= -p ${pid()}`);
  check('no Docker: it runs without rights, and only root reads the key', user && user !== 'root' && sh(`stat -c '%a %U' ${HOME}/.env`) === '600 root', user + sh(`ls -la ${HOME}`));
  check('no Docker: and nobody but it the list of customers', sh(`stat -L -c '%a' /var/lib/kashi-relay`) === '700' && sh(`stat -c '%a' /var/lib/private/kashi-relay/customers.json`) === '600', sh('ls -la /var/lib/private/kashi-relay'));
  check('no Docker: it listens to nobody outside', !/(0\.0\.0\.0|\*|\[::\]):8797/.test(sh('ss -Hltn')), sh('ss -Hltn'));
  check('no Docker: both start with the server', UNITS.every((u) => sh(`systemctl is-enabled ${u}`) === 'enabled'));
  for (const u of UNITS) sh(`systemctl kill -s KILL ${u}`);
  check('no Docker: what falls stands up again', await until(async () => String((await ask('/')).body) === 'Kashi relay', 20));
  again = start(); check('no Docker: again, the same way, and the key stays', again.ok && again.line === plain.line && fs.existsSync('/etc/systemd/system/kashi-relay.service'), again.said);
  await carries('no Docker again', again.line); await lent('no Docker again', hers);
  r = start('--new-password'); check('a password that was forgotten is made anew, with the list as it was', r.ok && fs.existsSync('/var/lib/kashi-relay/customers.json') && JSON.parse((await ask('/panel/api/me')).body).ready === false, r.said);

  // ---- for everybody, and back
  const opened = start('--open'); check('open: a line without a key', opened.ok && opened.line === `https://${NAME}`, opened.said);
  again = start(); let status = await keyless(); check('open: it stays so, and lets in a box that brings none', again.ok && again.line === opened.line && status === 200, status + '\n' + again.said);
  const closed = start('--closed'); status = await keyless(); check('closed again: the key is the same, and nobody comes in without it', closed.ok && closed.line === plain.line && status === 401, status + '\n' + closed.said);
  r = start('--remove'); check('no Docker: all of it goes away', r.ok && nothing(), r.said + sh('ls /opt /var/lib; ss -Hltnp'));

  // ---- from the one to the other
  const docker = start(NAME), kin = await lends('before it moves', docker.line); await lent('before it moves', kin); const moved = start('--no-docker'); check('from Docker to none the key stays', docker.ok && moved.ok && moved.line === docker.line && sh('systemctl is-active kashi-relay') === 'active', moved.said);
  await carries('moved', moved.line); await lent('moved', kin);
  start('--remove'); check('and nothing is left', nothing());
})().catch((e) => check('the run finished', false, e.stack)).finally(() => done('Relay', () => fs.rmSync(dir, { recursive: true, force: true })));
