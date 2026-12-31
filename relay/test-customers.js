'use strict';
// node --test relay/test-customers.js — others whom the relay's owner lets in (customers.js), and the panel in which that is said.
const test = require('node:test'), assert = require('node:assert'), crypto = require('crypto'), dgram = require('dgram'), fs = require('fs'), http = require('http'), os = require('os'), path = require('path');
const { createRelay, createBridge } = require('./server'), { createCustomers, lasts, fit } = require('./customers');
const KEY = 'a key of the relay', DAY = 24 * 3600000, WEB = path.join(__dirname, '..', 'web', 'remote');
const tv = () => { const secret = crypto.randomBytes(32).toString('hex'); return { secret, id: crypto.createHash('sha256').update(secret).digest('hex').slice(0, 32) }; };
const nap = (ms) => new Promise((r) => setTimeout(r, ms));
const folder = (t) => { const d = fs.mkdtempSync(path.join(os.tmpdir(), 'kashi-customers-')); t.after(() => fs.rmSync(d, { recursive: true, force: true })); return d; };

async function relay(t, opts) {
  let s; t.after(() => new Promise((r) => { s.closeAllConnections(); s.close(r); }));        // before its folder goes
  s = createRelay({ key: KEY, web: WEB, hold: 300, gone: 400, answer: 700, data: folder(t), lasting: true, ...opts });
  await new Promise((r) => s.listen(0, '127.0.0.1', r));
  return { url: `http://127.0.0.1:${s.address().port}`, customers: s.customers };
}
const box = (url, what, key, b, body = {}) => fetch(`${url}/box/${what}`, { method: 'POST', headers: { Authorization: 'Bearer ' + key, 'X-Box': b.secret }, body: JSON.stringify(body) });
const said = async (r) => { r = await r; return [r.status, await r.json().catch(() => null)]; };
const phone = (url, b, what = 'api/sealed', body = 'locked') => fetch(`${url}/b/${b.id}/${what}`, body && { method: 'POST', body });
/** A TV that waits all the time and gives back what it is sent. */
function living(t, url, key, b) {
  let on = true; t.after(() => { on = false; });
  (async () => {
    while (on) {
      const r = await box(url, 'poll', key(), b); if (r.status !== 200) { await r.text(); await nap(40); continue; }
      for (const a of (await r.json()).asks) fetch(url + '/box/answer', { method: 'POST', headers: { Authorization: 'Bearer ' + key(), 'X-Box': b.secret, 'X-Ask': a.id, 'X-Status': '200', 'Content-Type': 'application/octet-stream' }, body: Buffer.from(a.body, 'base64') }).catch(() => {});
    }
  })().catch(() => {});
  return nap(80);
}

test('a customer comes in with a key of its own, and only what is locked passes', async (t) => {
  const { url, customers } = await relay(t), mine = tv(), hers = tv(), until = Date.now() + DAY, c = customers.add({ name: 'مریم', until });
  assert.match(c.key, /^[0-9a-f]{32}$/);
  const [status, hello] = await said(box(url, 'hello', c.key, hers)); assert.deepEqual([status, hello.box, hello.open, hello.until], [200, hers.id, true, until]);
  await living(t, url, () => c.key, hers); await living(t, url, () => KEY, mine);
  assert.equal(await (await phone(url, hers)).text(), 'locked');
  // the owner's TV as before, with its page and all; nothing of that for a customer's, who would have to trust it
  for (const [what, b, ok] of [['', mine, 200], ['', hers, 404], ['app.js', hers, 404]]) assert.equal((await phone(url, b, what, null)).status, ok, what);
  assert.equal((await phone(url, mine, 'api/state', '{}')).status, 200); assert.equal((await phone(url, hers, 'api/state', '{}')).status, 404);
  assert.equal((await said(box(url, 'hello', KEY, mine)))[1].open, undefined); assert.equal((await said(box(url, 'hello', 'no such key at all', tv())))[0], 401);
  assert.equal((await said(box(url, 'poll', c.key, hers)))[1].until, until, 'said with each wait: the date may be another by now');
});

test('when its time is over it ends, for the TV and its phones, and goes on by the same line when it is renewed', async (t) => {
  const words = [], { url, customers } = await relay(t, { tick: 30, least: 50, push: async (w) => { words.push(w.url); return 201; } }), b = tv(), c = customers.add({ name: 'x', until: Date.now() + DAY });
  await living(t, url, () => c.key, b); assert.equal((await phone(url, b)).status, 200);
  assert.equal((await box(url, 'watch', c.key, b, { after: 200, sends: [{ url: 'https://fcm.googleapis.com/x', headers: {}, body: Buffer.from('w').toString('base64') }] })).status, 200);
  const end = Date.now() - 1000; customers.change(c.id, { until: end });
  const [status, no] = await said(phone(url, b)); assert.equal(status, 402); assert.match(no.error, /تمام شده/);
  assert.match((await said(phone(url, b, 'api/sealed?lang=en')))[1].error, /has ended/);
  assert.deepEqual(await said(box(url, 'poll', c.key, b)), [403, { error: 'over', until: end }]); assert.deepEqual(await said(box(url, 'hello', c.key, tv())), [403, { error: 'over', until: end }]);
  await nap(500); assert.deepEqual(words, [], 'a TV that is not let in is no TV that went dark');
  customers.change(c.id, { until: Date.now() + DAY }); await nap(120); assert.equal((await phone(url, b)).status, 200);
  customers.change(c.id, { on: false }); assert.deepEqual(await said(box(url, 'poll', c.key, b)), [403, { error: 'off' }]); assert.equal((await phone(url, b)).status, 402);
  customers.change(c.id, { on: true, until: null }); await nap(120); assert.equal((await phone(url, b)).status, 200); assert.equal((await said(box(url, 'hello', c.key, b)))[1].until, undefined, 'one without an end');
});

test('a customer who is taken away is out at once, and its TV is nobody\'s: not the owner\'s own', async (t) => {
  const { url, customers } = await relay(t), b = tv(), c = customers.add({ name: 'x' }); await living(t, url, () => c.key, b);
  assert.equal((await phone(url, b)).status, 200); customers.remove(c.id);
  assert.equal((await phone(url, b)).status, 503); assert.equal((await phone(url, b, 'api/state', '{}')).status, 503); assert.equal((await said(box(url, 'poll', c.key, b)))[0], 401);
});

test('another line: the one before is worth nothing', async (t) => {
  const { url, customers } = await relay(t), b = tv(), c = customers.add({ name: 'x' }), old = c.key;
  assert.equal((await box(url, 'hello', old, b)).status, 200); customers.anew(c.id);
  assert.equal((await box(url, 'hello', old, b)).status, 401); assert.equal((await box(url, 'hello', c.key, b)).status, 200); assert.equal(customers.all()[0].boxes.length, 1, 'and the TV is still the same');
});

test('so many TVs and no more, and a place that is free again', async (t) => {
  const { url, customers } = await relay(t), [a, b, d] = [tv(), tv(), tv()], c = customers.add({ name: 'x', tvs: 2 }), other = customers.add({ name: 'y' });
  for (const x of [a, b, a]) assert.equal((await box(url, 'hello', c.key, x)).status, 200);
  assert.deepEqual(await said(box(url, 'hello', c.key, d)), [403, { error: 'many' }]);
  assert.equal(customers.free(c.id, a.id).id, c.id); assert.equal((await box(url, 'hello', c.key, d)).status, 200); assert.deepEqual(await said(box(url, 'poll', c.key, a)), [403, { error: 'many' }]);
  // one that comes with another key, or with the owner's, has left this one
  assert.equal((await box(url, 'hello', other.key, d)).status, 200); assert.equal((await box(url, 'hello', KEY, b)).status, 200);
  assert.deepEqual(customers.all().map((x) => x.boxes.map((y) => y.id)), [[], [d.id]]); assert.equal(customers.ofBox(b.id), null);
  for (const x of [a, b]) await box(url, 'hello', c.key, x);
  customers.change(c.id, { tvs: 1 }); assert.deepEqual([(await box(url, 'hello', c.key, a)).status, (await box(url, 'hello', c.key, b)).status], [200, 403], 'fewer than before');
});

/** Asks with its head now, and with its body when it is told to. */
function slowly(url, what, key, b) {
  const r = http.request(`${url}/box/${what}`, { method: 'POST', headers: { Authorization: 'Bearer ' + key, 'X-Box': b.secret, 'Content-Length': 2 } }); r.flushHeaders();
  const answer = new Promise((ok, no) => { r.on('response', (a) => { a.resume(); ok(a.statusCode); }).on('error', no); }); return () => { r.end('{}'); return answer; };
}

test('one that was taken away while it was asking is not taken for the owner\'s own', async (t) => {
  const { url, customers } = await relay(t), b = tv(), c = customers.add({ name: 'x' }), d = customers.add({ name: 'y' });
  const polls = [slowly(url, 'poll', c.key, b), slowly(url, 'watch', c.key, b)]; await nap(80); assert.equal(customers.ofBox(b.id).id, c.id); customers.remove(c.id);
  for (const p of polls) assert.equal(await p(), 409); assert.equal((await phone(url, b, 'api/state', '{}')).status, 503); assert.equal((await phone(url, b, '', null)).status, 200, 'it is no box here at all');
  for (const [name, does] of [['free', () => customers.free(d.id, b.id)], ['anew', () => customers.anew(d.id)]]) { const p = slowly(url, 'poll', customers.all()[0].key, b); await nap(60); does(); assert.equal(await p(), 409, name); }
});

test('on a relay for everybody a customer\'s TV that comes without its key begins as anybody\'s', async (t) => {
  const { url, customers } = await relay(t, { open: true, least: 50 }), b = tv(), c = customers.add({ name: 'x' });
  assert.equal((await box(url, 'watch', c.key, b, { after: 60000, sends: [{ url: 'https://fcm.googleapis.com/x', headers: {}, body: 'eA==' }] })).status, 200);
  assert.equal((await box(url, 'hello', '', b)).status, 200); assert.equal(customers.ofBox(b.id), null); assert.deepEqual((await said(phone(url, b)))[1].since, undefined, 'nothing of it is kept, or there would be no end to them');
});

test('a customer\'s TV does not guess the owner\'s key', async (t) => {
  const { url, customers } = await relay(t), b = tv(), c = customers.add({ name: 'x' }), from = { 'X-Forwarded-For': '203.0.113.7' };
  const come = (key, what = 'poll') => fetch(`${url}/box/${what}`, { method: 'POST', headers: { ...from, Authorization: 'Bearer ' + key, 'X-Box': b.secret }, body: '{}' }).then((r) => r.status);
  assert.equal(await come(c.key), 200); for (let i = 0; i < 100; i++) assert.equal(await come('guess ' + i, 'hello'), 401);
  assert.equal(await come(KEY, 'hello'), 429, 'not even the right one'); assert.equal(await come(c.key), 200, 'and its own is as good as before');
});

test('who comes and goes without end does not keep the disk busy', (t) => {
  const dir = folder(t), x = createCustomers(dir), [a, b] = [x.add({ name: 'a' }), x.add({ name: 'b' })], real = fs.writeSync; let n = 0; t.after(() => { fs.writeSync = real; }); fs.writeSync = (...o) => { n++; return real(...o); };
  for (let i = 0; i < 200; i++) assert.equal(x.enters(i % 2 ? a : b, 'tv'), ''); assert.equal(n, 0); x.save(); assert.ok(n <= 2); fs.writeSync = real;
  assert.deepEqual(JSON.parse(fs.readFileSync(path.join(dir, 'customers.json'))).map((c) => c.boxes), [['tv'], []], 'and what is so in the end is kept'); x.end();
});

test('a TV that has not come for a week gives its place', (t) => {
  let now = 1.8e12; const cut = [], x = createCustomers(folder(t), { now: () => now, gone: (b) => cut.push(b) }), c = x.add({ name: 'x' });
  assert.equal(x.enters(c, 'old'), ''); now += 6 * DAY; assert.equal(x.enters(c, 'new'), 'many'); now += 2 * DAY; assert.equal(x.enters(c, 'new'), ''); assert.deepEqual([c.boxes, cut], [['new'], ['old']]); x.end();
});

test('each has a share of a day, and with it used up the buttons still go', async (t) => {
  const { url, customers } = await relay(t), [a, b] = [tv(), tv()], c = customers.add({ name: 'x', gb: .1, tvs: 2 }), other = customers.add({ name: 'y', gb: .1 }), o = tv();
  for (const [k, x] of [[c, a], [c, b], [other, o]]) await living(t, url, () => k.key, x);
  assert.equal((await phone(url, a, 'api/sealed', Buffer.alloc(1 << 20))).status, 200); assert.ok(customers.all()[0].today >= 2 << 20, 'there and back');
  assert.ok(customers.may(c, 97e6)); const [status, no] = await said(phone(url, b, 'api/sealed', Buffer.alloc(1 << 20))); assert.deepEqual([status, no.share], [429, true], 'one share for all its TVs');
  assert.equal((await phone(url, b)).status, 200); assert.equal((await phone(url, o, 'api/sealed', Buffer.alloc(1 << 20))).status, 200, 'and none for another');
  const was = customers.all()[1].today; await phone(url, o, 'api/sealed?x=' + 'y'.repeat(9000)); assert.ok(customers.all()[1].today - was > 9000, 'what stands beside the body counts too');
});

test('the days are counted, and kept over a new start', (t) => {
  let now = 1.8e12; const dir = folder(t), x = createCustomers(dir, { now: () => now }), c = x.add({ name: 'x', gb: 1 });
  assert.equal(x.enters(c, 'b'), ''); assert.ok(x.may(c, 9e8)); assert.ok(!x.may(c, 2e8)); assert.ok(x.may(c, 2e8, 1.2)); now += DAY; assert.ok(x.may(c, 5e8)); x.end();
  const y = createCustomers(dir, { now: () => now }), [d] = y.all(); assert.deepEqual([d.name, d.key, d.today, d.month, d.boxes.length], ['x', c.key, 5e8, 1.6e9, 1]); assert.equal(y.of(c.key).id, c.id);
  now += 40 * DAY; assert.ok(y.may(y.of(c.key), 1)); assert.equal(y.all()[0].month, 1); y.end(); assert.deepEqual(Object.keys(JSON.parse(fs.readFileSync(path.join(dir, 'used.json'))).days[c.id]).length, 1, 'the old days are gone');
  if (process.platform !== 'win32') for (const f of ['customers.json', 'used.json']) assert.equal(fs.statSync(path.join(dir, f)).mode & 0o777, 0o600);
  fs.writeFileSync(path.join(dir, 'customers.json'), '[{'); assert.throws(() => createCustomers(dir), /customers\.json/, 'half a list is not taken for none');
});

test('what cannot be written is not done', (t) => {
  const dir = folder(t), x = createCustomers(dir), c = x.add({ name: 'x' }), full = fs.writeSync, log = console.error; t.after(() => { fs.writeSync = full; console.error = log; }); console.error = () => {};
  fs.writeSync = () => { throw new Error('no space left'); };
  for (const does of [() => x.add({ name: 'y' }), () => x.change(c.id, { name: 'z' }), () => x.anew(c.id), () => x.remove(c.id)]) assert.throws(does, /no space/);
  assert.deepEqual(x.all().map((o) => [o.name, o.key]), [['x', c.key]]); assert.equal(x.of(c.key).id, c.id);
  assert.equal(x.enters(x.of(c.key), 'tv'), '', 'a TV comes in all the same'); fs.writeSync = full; assert.equal(x.change(c.id, { name: 'z' }).name, 'z'); assert.deepEqual(JSON.parse(fs.readFileSync(path.join(dir, 'customers.json')))[0].boxes, ['tv']); x.end();
});

test('the bridge ends with its time too', async (t) => {
  const bridge = createBridge(); await new Promise((r) => bridge.socket.bind(0, '127.0.0.1', r)); t.after(() => bridge.socket.close());
  const { url, customers } = await relay(t, { bridge }), b = tv(), c = customers.add({ name: 'x' }), line = 'kashi' + '1'.repeat(27);
  assert.equal((await said(box(url, 'hello', c.key, b)))[1].udp, undefined); await box(url, 'poll', c.key, b);
  phone(url, b, 'api/line', JSON.stringify({ line })).catch(() => {}); const [ask] = (await said(box(url, 'poll', c.key, b)))[1].asks; assert.equal(ask.query.udp, String(bridge.socket.address().port));
  const ends = [dgram.createSocket('udp4'), dgram.createSocket('udp4')], got = [[], []]; ends.forEach((s, i) => { s.on('message', (m) => got[i].push(m)); t.after(() => s.close()); });
  const send = async (i, m) => { ends[i].send(m, bridge.socket.address().port, '127.0.0.1'); await nap(60); };
  const user = Buffer.from(line + ':x'), pad = -user.length & 3, knock = Buffer.concat([Buffer.from([0, 1, 0, 4 + user.length + pad, 0x21, 0x12, 0xa4, 0x42]), crypto.randomBytes(12), Buffer.from([0, 6, 0, user.length]), user, Buffer.alloc(pad)]);
  await send(1, 'kashi-join ' + line); await send(0, knock); const n = got[1].length; assert.ok(n >= 2, 'it knocks');
  await send(0, 'data'); assert.equal(got[1].length, n + 1); customers.change(c.id, { until: 1 }); await send(0, 'data'); assert.equal(got[1].length, n + 1);
});

test('what a customer may be', () => {
  assert.deepEqual(fit({ name: ' مریم\u0000\n ', until: null, tvs: 2, gb: .5, on: false, key: 'mine', id: 'x', boxes: ['y'] }), { name: 'مریم', until: null, tvs: 2, gb: .5, on: false });
  for (const bad of [{ name: ' ' }, { until: 'x' }, { until: 1.5 }, { until: -1 }, { tvs: 0 }, { tvs: 1.5 }, { gb: 0 }, { gb: NaN }, { gb: '5' }, { on: 1 }]) assert.equal(fit(bad), null, JSON.stringify(bad));
  assert.equal(fit({ name: 'x'.repeat(100) }).name.length, 60);
});

/** A browser with the panel open: it keeps the cookie. */
function visitor(url) {
  let cookie = ''; const v = async (name, o, headers = { 'X-Panel': '1' }) => {
    const r = await fetch(`${url}/panel/api/${name}`, { headers: { ...(cookie && { Cookie: cookie }), ...(o && headers) }, ...(o && { method: 'POST', body: JSON.stringify(o) }) });
    v.set = r.headers.get('set-cookie'); if (v.set) cookie = v.set.split(';')[0]; return [r.status, await r.json().catch(() => null)];
  };
  return v;
}

test('the panel: its password is made with the owner\'s line, and nobody else comes in', async (t) => {
  const { url, customers } = await relay(t), v = visitor(url), stranger = visitor(url), c = customers.add({ name: 'x' });
  assert.deepEqual((await v('me'))[1], { ready: false, in: false, lasting: true, version: '', usable: true });
  assert.deepEqual(await v('start', { line: 'https://x#' + c.key, password: 'long enough' }), [403, { error: 'line' }], 'a customer\'s line does not do');
  assert.deepEqual(await v('start', { line: KEY, password: 'short' }), [400, { error: 'short' }]);
  assert.equal((await v('start', { line: ' https://tv.example.com#' + KEY + ' ', password: 'long enough' }))[0], 200);
  assert.match(v.set, /^__Host-kashi=[0-9a-f]{64}; Path=\/; Max-Age=\d+; HttpOnly; Secure; SameSite=Strict$/);
  assert.equal((await v('me'))[1].in, true); assert.equal((await v('list'))[1].all.length, 1);
  assert.deepEqual(await stranger('start', { line: KEY, password: 'another one' }), [409, { error: 'ready' }], 'once only');
  for (const [name, o] of [['list'], ['add', { name: 'y' }], ['remove', { id: c.id }], ['password', { old: 'long enough', password: 'another one' }]]) assert.equal((await stranger(name, o))[0], 401, name);
  assert.equal((await v('add', { name: 'y' }, {}))[0], 404, 'not from a form of another site'); assert.equal(customers.all().length, 1);
  assert.deepEqual(await stranger('in', { old: KEY }), [403, { error: 'password' }], 'the relay\'s line is no password any more');
  assert.equal((await stranger('in', { old: 'long enough' }))[0], 200); assert.equal((await stranger('list'))[0], 200);
  assert.equal((await v('password', { old: 'wrong', password: 'another one' }))[0], 403); assert.equal((await v('password', { old: 'long enough', password: 'another one' }))[0], 200);
  assert.equal((await stranger('list'))[0], 401, 'a new password shuts the others out'); assert.equal((await v('list'))[0], 200);
  assert.equal((await v('out', {}))[0], 200); assert.equal((await v('list'))[0], 401);
});

test('the panel: what is done in it', async (t) => {
  const { url, customers } = await relay(t), v = visitor(url), b = tv(); await v('start', { line: KEY, password: 'long enough' });
  const [, { id }] = await v('add', { name: 'مریم', until: Date.now() + DAY, tvs: 2, gb: 1 }), one = async () => (await v('list'))[1].all[0];
  const c = await one(); assert.deepEqual([c.id, c.name, c.tvs, c.gb, c.on, c.today], [id, 'مریم', 2, 1, true, 0]);
  await living(t, url, () => c.key, b); let now = await one(); assert.deepEqual(now.boxes.map((x) => [x.id, x.up]), [[b.id, true]]);
  assert.equal((await v('change', { id, name: 'مریم خانم', on: false }))[0], 200); assert.equal((await phone(url, b)).status, 402); await v('change', { id, on: true });
  assert.equal((await v('anew', { id }))[0], 200); now = await one(); assert.notEqual(now.key, c.key); assert.equal(now.name, 'مریم خانم');
  assert.equal((await v('free', { id, box: b.id }))[0], 200); assert.equal((await one()).boxes.length, 0);
  for (const [name, o] of [['add', {}], ['add', { name: 'x', tvs: 0 }], ['change', { id: 'none', name: 'x' }], ['change', { id, gb: -1 }], ['anew', {}], ['free', { id, box: 'x' }], ['nothing', {}]]) assert.deepEqual(await v(name, o), [400, { error: 'bad' }], name);
  assert.equal((await v('add', { name: 'x'.repeat(5000) }))[0], 413); assert.equal((await v('remove', { id }))[0], 200); assert.deepEqual((await v('list'))[1].all, []); assert.equal(customers.of(c.key), null);
});

test('the panel: a password that was taken away shuts out who is in', async (t) => {
  const data = folder(t), { url } = await relay(t, { data, version: '9.9.9' }), v = visitor(url); assert.equal((await v('me'))[1].version, ''); await v('start', { line: KEY, password: 'long enough' }); assert.equal((await v('me'))[1].version, '9.9.9');
  fs.rmSync(path.join(data, 'password.json')); assert.equal((await v('list'))[0], 401); assert.deepEqual((await v('me'))[1], { ready: false, in: false, lasting: true, version: '', usable: true });
});

test('the panel: guessing ends', async (t) => {
  const { url } = await relay(t), v = visitor(url); await v('start', { line: KEY, password: 'long enough' });
  // through a proxy beside it that says who asks
  const guess = (from, old) => fetch(url + '/panel/api/in', { method: 'POST', headers: { 'X-Panel': '1', 'X-Forwarded-For': from }, body: JSON.stringify({ old }) }).then((r) => r.status);
  for (let i = 0; i < 10; i++) assert.equal(await guess('203.0.113.9', 'x' + i), 403); assert.equal(await guess('203.0.113.9', 'long enough'), 429); assert.equal(await guess('203.0.113.10', 'long enough'), 200, 'only for that one');
});

test('the panel: its page, and none where there are no customers', async (t) => {
  const { url } = await relay(t), get = (p, u = url) => fetch(u + p, { redirect: 'manual' });
  assert.equal((await get('/panel')).headers.get('location'), '/panel/');
  for (const [f, type] of [['', 'text/html'], ['panel.js', 'text/javascript'], ['panel.css', 'text/css'], ['vazirmatn_500.ttf', 'font/ttf']]) { const r = await get('/panel/' + f); assert.equal(r.status, 200, f); assert.ok(r.headers.get('content-type').startsWith(type)); assert.match(r.headers.get('content-security-policy'), /form-action 'none'/); }
  for (const f of ['../server.js', 'customers.js', '%2e%2e/customers.js', 'app.js', 'x']) assert.equal((await get('/panel/' + f)).status, 404, f);
  const bare = await relay(t, { data: '' }); assert.equal(bare.customers, null); for (const p of ['/panel', '/panel/', '/panel/api/me']) assert.equal((await get(p, bare.url)).status, 404, p);
});

test('where nothing would outlive an update nobody is promised anything', async (t) => {
  const short = await relay(t, { open: true, key: 'short' }), w = visitor(short.url); assert.equal((await w('me'))[1].usable, false); assert.equal((await w('start', { line: 'short', password: 'long enough' }))[0], 409, 'nor with a key that could be guessed');
  const { url } = await relay(t, { lasting: false }), v = visitor(url); assert.equal((await v('me'))[1].lasting, false);
  assert.deepEqual(await v('start', { line: KEY, password: 'long enough' }), [409, { error: 'ready' }]);
  const root = folder(t); assert.ok(lasts(path.join(root, 'data'), root), 'no container'); fs.writeFileSync(path.join(root, '.dockerenv'), ''); assert.ok(!lasts(path.join(root, 'data'), root), 'in one, and not on a volume');
  const on = (...lines) => { fs.mkdirSync(path.join(root, 'proc', 'self'), { recursive: true }); fs.writeFileSync(path.join(root, 'proc', 'self', 'mountinfo'), ['1 0 0:50 / / rw - overlay overlay rw', ...lines].join('\n') + '\n'); return lasts(path.join(root, 'data'), root); }, data = fs.realpathSync(path.join(root, 'data'));
  assert.ok(!on()); assert.ok(on(`2 1 8:1 /v ${data} rw - ext4 /dev/sda1 rw`)); assert.ok(!on(`2 1 0:60 / ${data} rw - tmpfs tmpfs rw`), 'one in memory is none'); assert.ok(!on(`2 1 8:1 /v ${data}base rw - ext4 /dev/sda1 rw`), 'nor another one beside it');
});

test('a relay for everybody may have customers too, with a share of their own', async (t) => {
  const { url, customers } = await relay(t, { open: true, each: 1 }), b = tv(), free = tv(), c = customers.add({ name: 'x' });
  await living(t, url, () => c.key, b); await living(t, url, () => '', free);
  assert.equal((await phone(url, b, 'api/sealed', Buffer.alloc(200000))).status, 200); assert.equal((await phone(url, free, 'api/sealed', Buffer.alloc(200000))).status, 429);
});
