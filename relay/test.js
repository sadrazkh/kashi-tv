'use strict';
// node --test relay/test.js — a pretend box, a phone and the real relay between them.
const test = require('node:test'), assert = require('node:assert'), http = require('http'), path = require('path'), crypto = require('crypto'), fs = require('fs'), zlib = require('zlib');
const dgram = require('dgram');
const { createRelay, createBridge, who, word } = require('./server');
const KEY = 'a key of the relay', SECRET = crypto.randomBytes(32).toString('hex');
const ID = crypto.createHash('sha256').update(SECRET).digest('hex').slice(0, 32);

async function relay(t, opts) {
  const s = createRelay({ key: KEY, web: path.join(__dirname, '..', 'web', 'remote'), hold: 300, gone: 400, answer: 700, ...opts });
  await new Promise((r) => s.listen(0, '127.0.0.1', r));
  t.after(() => { s.closeAllConnections(); s.close(); });
  return `http://127.0.0.1:${s.address().port}`;
}
const box = (url, what, body = {}, key = KEY, secret = SECRET) => fetch(`${url}/box/${what}`, { method: 'POST', headers: { Authorization: 'Bearer ' + key, 'X-Box': secret }, body: JSON.stringify(body) });
/** An answer as a box of 0.4 sends it: the bytes as they are. */
const raw = (url, ask, status, type, bytes) => fetch(`${url}/box/answer`, { method: 'POST', headers: { Authorization: 'Bearer ' + KEY, 'X-Box': SECRET, 'X-Ask': ask, 'X-Status': String(status), 'Content-Type': type }, body: bytes });
const nap = (ms) => new Promise((r) => setTimeout(r, ms));
/** A box that waits all the time and answers each request by [say]: [status, type, bytes]. */
function living(t, url, say) {
  let on = true; t.after(() => { on = false; });
  (async () => { while (on) for (const a of (await (await box(url, 'poll')).json()).asks) Promise.resolve(say(a)).then((r) => r && raw(url, a.id, ...r)).catch(() => {}); })().catch(() => {});
  return nap(50);
}

test('carries a request to the box and its answer back', async (t) => {
  const url = await relay(t);
  const wait = box(url, 'poll');
  await new Promise((r) => setTimeout(r, 50));
  const phone = fetch(`${url}/b/${ID}/api/message?a=1`, { method: 'POST', headers: { Authorization: 'Bearer tok' }, body: '{"text":"سلام"}' });
  const { asks } = await (await wait).json();
  assert.equal(asks.length, 1);
  assert.deepEqual([asks[0].method, asks[0].path, asks[0].query, asks[0].token, Buffer.from(asks[0].body, 'base64').toString()], ['POST', '/api/message', { a: '1' }, 'tok', '{"text":"سلام"}']);
  await box(url, 'answer', { id: asks[0].id, status: 409, type: 'application/json; charset=utf-8', body: Buffer.from('{"error":"نه"}').toString('base64') });
  const r = await phone;
  assert.equal(r.status, 409); assert.deepEqual(await r.json(), { error: 'نه' });
});

test('the phones\' app may ask from its own site', async (t) => {
  const url = await relay(t), r = await fetch(`${url}/b/${ID}/api/state`, { method: 'OPTIONS' });
  assert.equal(r.status, 204); assert.equal(r.headers.get('access-control-allow-origin'), '*'); assert.match(r.headers.get('access-control-allow-headers'), /Authorization/);
  assert.equal((await fetch(`${url}/b/${ID}/api/state`)).headers.get('access-control-allow-origin'), '*');
  assert.equal((await fetch(`${url}/box/hello`, { method: 'OPTIONS' })).headers.get('access-control-allow-origin'), null);
});

test('a stranger cannot fill the relay or the box', async (t) => {
  const url = await relay(t, { hold: 300, gone: 5000, answer: 5000 }), poll = async () => { const text = await (await box(url, 'poll')).text(); return { asks: JSON.parse(text).asks, size: text.length }; };
  await poll();
  // forty of 3 MB without a key, begun at once and ended together
  const big = 'x'.repeat(3 << 20), said = []; let through;
  const all = Array.from({ length: 40 }, () => new Promise((ok) => { const r = http.request(`${url}/b/${ID}/api/state`, { method: 'POST', headers: { 'Content-Length': big.length } }, (a) => { a.resume(); said.push(a.statusCode); if (said.length >= 38) through(); ok(); }); r.on('error', ok); r.write(big.slice(0, 1000)); setTimeout(() => r.end(big.slice(1000)), 200); }));
  await new Promise((ok) => { through = ok; });
  assert.ok(said.every((s) => s === 503), said.join());
  const got = []; for (let i = 0; i < 3; i++) { const { asks, size } = await poll(); assert.ok(size < 5 << 20, `${size} at once`); got.push(...asks); }
  assert.ok(got.length === 40 - said.length && got.every((a) => !('free' in a)), `${got.length} of them`);
  for (const a of got) await raw(url, a.id, 401, 'application/json', '{}');
  await Promise.all(all);
  // and the way is free again
  const phone = fetch(`${url}/b/${ID}/api/voice/piece`, { method: 'POST', body: big }), { asks } = await poll();
  assert.equal(asks.length, 1); await raw(url, asks[0].id, 200, 'application/json', '{}'); assert.equal((await phone).status, 200);
});

test('a request that comes between two waits is kept for the next', async (t) => {
  const url = await relay(t);
  await (await box(url, 'poll')).json();                       // held, then empty
  const phone = fetch(`${url}/b/${ID}/api/state`);
  await new Promise((r) => setTimeout(r, 50));
  const { asks } = await (await box(url, 'poll')).json();
  await box(url, 'answer', { id: asks[0].id, status: 200, type: 'image/jpeg', body: Buffer.from([1, 2]).toString('base64') });
  assert.deepEqual([...new Uint8Array(await (await phone).arrayBuffer())], [1, 2]);
});

test('a wrong key, an unknown box and another box get nothing', async (t) => {
  const url = await relay(t);
  assert.equal((await box(url, 'poll', {}, 'wrong key here')).status, 401);
  assert.equal((await box(url, 'poll', {}, KEY, 'short')).status, 401);
  assert.equal((await fetch(`${url}/b/${ID}/api/state`)).status, 503);
  const wait = box(url, 'poll'); await new Promise((r) => setTimeout(r, 50));
  const phone = fetch(`${url}/b/${ID}/api/state`);
  const { asks } = await (await wait).json();
  await box(url, 'answer', { id: asks[0].id, status: 200, type: 'application/json', body: '' }, KEY, 'f'.repeat(64));
  assert.equal((await phone).status, 504);                     // the other box's answer was not taken
});

test('serves the page, and no page of a box', async (t) => {
  const url = await relay(t);
  for (const f of ['', 'l', 'app.js', 'style.css']) assert.equal((await fetch(`${url}/b/${ID}/${f}`)).status, 200, f);
  for (const f of ['..%2f..%2frelay%2fserver.js', 'server.js', '.env']) assert.equal((await fetch(`${url}/b/${ID}/${f}`)).status, 404, f);
  const wait = box(url, 'poll'); await new Promise((r) => setTimeout(r, 50));
  const phone = fetch(`${url}/b/${ID}/api/x`);
  const { asks } = await (await wait).json();
  await box(url, 'answer', { id: asks[0].id, status: 200, type: 'text/html', body: Buffer.from('<script>1</script>').toString('base64') });
  assert.equal((await phone).headers.get('content-type'), 'text/plain');
});

test('sends the page once, packed, and by names that change with it', async (t) => {
  const url = await relay(t), get = (f, more = {}) => new Promise((ok, no) => http.get(`${url}/b/${ID}/${f}`, { headers: more }, (r) => { const b = []; r.on('data', (x) => b.push(x)); r.on('end', () => ok({ status: r.statusCode, h: r.headers, body: Buffer.concat(b) })); }).on('error', no));
  const own = (f) => fs.readFileSync(path.join(__dirname, '..', 'web', 'remote', f)), zip = { 'Accept-Encoding': 'gzip, deflate, br' };
  const page = await get(''), names = [...page.body.toString().matchAll(/(?:src|href)="([a-z0-9_-]+\.(?:js|css))\?k=([0-9a-f]{12})"/g)];
  assert.ok(names.length > 10); assert.equal(new Set(names.map((m) => m[2])).size, 1); assert.equal(page.h['cache-control'], 'no-cache'); assert.equal(page.h['content-encoding'], undefined);
  assert.equal(page.body.toString().replaceAll('?k=' + names[0][2], ''), own('index.html').toString());
  for (const [, f, k] of names) { const r = await get(`${f}?k=${k}`, zip); assert.equal(r.h['cache-control'], 'max-age=31536000, immutable', f); assert.equal(r.h['content-encoding'], 'gzip'); assert.ok(zlib.gunzipSync(r.body).equals(own(f)), f); }
  // under an older name, or none, it is not kept as that
  for (const f of ['app.js?k=000000000000', 'app.js', 'index.html?k=' + names[0][2]]) assert.equal((await get(f)).h['cache-control'], 'no-cache', f);
  const same = await get('', { ...zip, 'If-None-Match': page.h.etag }); assert.equal(same.status, 304); assert.equal(same.body.length, 0); assert.equal(same.h.etag, page.h.etag);
  const icon = await get('icon.png', zip); assert.equal(icon.h['content-encoding'], undefined); assert.ok(icon.body.equals(own('icon.png'))); assert.equal((await get('icon.png', { 'If-None-Match': page.h.etag })).status, 200);
});

test('outlives rude requests', async (t) => {
  const url = await relay(t), port = Number(new URL(url).port);
  const raw = (text) => new Promise((ok) => { let got = ''; const s = require('net').connect(port, '127.0.0.1', () => s.end(text)); s.on('data', (d) => { got += d; }); s.on('close', () => ok(got.split('\r\n')[0])); s.on('error', () => ok('')); });
  for (const path of ['//', 'http://', 'http://[', '/%', '*']) await raw(`GET ${path} HTTP/1.1\r\nHost: x\r\nConnection: close\r\n\r\n`);
  await raw(`POST /b/${ID}/api/key HTTP/1.1\r\nHost: x\r\nContent-Length: 50\r\n\r\n{`);
  assert.equal((await box(url, 'hello', undefined)).status, 200);
  assert.equal((await fetch(url)).status, 200);
});

test('says its version to a box, and to nobody else', async (t) => {
  const url = await relay(t, { version: '0.8.0' });
  assert.deepEqual(await (await box(url, 'hello')).json(), { box: ID, raw: true, watch: true, udp: false, version: '0.8.0' });
  for (const path of ['/', '/version', `/b/${ID}/`, `/b/${ID}/version`]) assert.ok(!(await (await fetch(url + path)).text()).includes('0.8.0'), path);
  assert.ok(!(await (await fetch(`${url}/box/hello`, { method: 'POST', headers: { Authorization: 'Bearer wrong', 'X-Box': 'a'.repeat(64) } })).text()).includes('0.8.0'));
});

test('takes an answer as it is, and hands it on so', async (t) => {
  const url = await relay(t), bytes = Buffer.concat([Buffer.from('{"n":1}\n'), crypto.randomBytes(200000)]);
  assert.deepEqual(await (await box(url, 'hello')).json(), { box: ID, raw: true, watch: true, udp: false });
  await living(t, url, () => [200, 'application/octet-stream', bytes]);
  const r = await fetch(`${url}/b/${ID}/api/screen?raw=1`);
  assert.equal(r.headers.get('content-type'), 'application/octet-stream'); assert.equal(r.headers.get('content-length'), String(bytes.length));
  assert.ok(Buffer.from(await r.arrayBuffer()).equals(bytes));
});

test('nothing a box says is a page here, or leaves a phone waiting', async (t) => {
  const url = await relay(t); let next;
  await living(t, url, () => next);
  const ask = async (...a) => { next = a; const r = await fetch(`${url}/b/${ID}/api/x`); return [r.status, r.headers.get('content-type')]; };
  for (const type of ['text/html', 'image/svg+xml', 'text/javascript', 'application/xhtml+xml', 'application/jsonp', 'x, text/html']) assert.deepEqual(await ask(200, type, 'x'), [200, 'text/plain'], type);
  assert.deepEqual(await ask(200, 'application/json; charset=utf-8', '{}'), [200, 'application/json']);
  assert.deepEqual(await ask(409, 'image/png', 'x'), [409, 'image/png']);
  for (const status of ['', 'abc', 99, 101, 1000]) assert.equal((await ask(status, 'image/png', 'x'))[0], 502, String(status));
  assert.equal((await ask(204, 'image/png', ''))[0], 204);
});

test('a long wait for a picture holds up no key', async (t) => {
  const url = await relay(t, { answer: 5000 }), at = Date.now();
  await living(t, url, async (a) => { if (a.path === '/api/screen') await nap(700); return [200, 'application/json', '{}']; });
  const pictures = [1, 2, 3].map(() => fetch(`${url}/b/${ID}/api/screen`).then(() => Date.now() - at));
  for (let i = 0; i < 5; i++) await fetch(`${url}/b/${ID}/api/key`, { method: 'POST', body: '{}' });
  assert.ok(Date.now() - at < 600, 'the keys waited');
  for (const p of pictures) assert.ok(await p >= 700);
});

test('a box whose line broke is waited for a little, one that went off is not', async (t) => {
  const url = await relay(t, { hold: 5000, answer: 5000 }), cut = new AbortController();
  const line = fetch(`${url}/box/poll`, { method: 'POST', headers: { Authorization: 'Bearer ' + KEY, 'X-Box': SECRET }, signal: cut.signal }).catch(() => {});
  await nap(500); cut.abort(); await line; await nap(50);
  const phone = fetch(`${url}/b/${ID}/api/state`), gaveUp = new AbortController();
  const left = fetch(`${url}/b/${ID}/api/key`, { method: 'POST', body: '{}', signal: gaveUp.signal }).catch(() => {});
  await nap(100); gaveUp.abort(); await left; await nap(50);
  const { asks } = await (await box(url, 'poll')).json();
  assert.deepEqual(asks.map((a) => a.path), ['/api/state']);           // not what the phone no longer wants
  await raw(url, asks[0].id, 200, 'application/json', '{}'); assert.equal((await phone).status, 200);
  const at = Date.now(), r = await fetch(`${url}/b/${ID}/api/state`);
  assert.equal(r.status, 503); assert.match((await r.json()).error, /وصل نیست/); assert.ok(Date.now() - at < 1000);
});

const WORD = { url: 'https://web.push.apple.com/abc', headers: { Authorization: 'vapid t=a, k=b', TTL: '3600', Cookie: 'x' }, body: Buffer.from('locked').toString('base64') };
/** A relay that notes what it would send, and how each was taken. */
async function watching(t, says = () => 201, opts = {}) {
  const sent = [], url = await relay(t, { hold: 60, gone: 100, tick: 20, least: 100, rest: 60, push: async (w) => { const s = says(w, sent.length); sent.push(w); return s; }, ...opts });
  return { url, sent, watch: async (after, sends) => (await box(url, 'watch', { after, sends })) };
}

test('a box that went dark: its word goes out once, and it hears of that when it is back', async (t) => {
  const { url, sent, watch } = await watching(t);
  assert.deepEqual(await (await watch(200, [WORD])).json(), { told: null });
  for (let i = 0; i < 6; i++) await box(url, 'poll');                  // there, for longer than that
  assert.equal(sent.length, 0);
  const at = Date.now(); while (!sent.length && Date.now() - at < 2000) await nap(10);
  assert.ok(Date.now() - at >= 120, 'too early'); await nap(300);
  assert.deepEqual(sent.map((w) => [w.url, w.headers, w.body.toString()]), [[WORD.url, { Authorization: 'vapid t=a, k=b', TTL: '3600' }, 'locked']]);
  const off = await (await fetch(`${url}/b/${ID}/api/state`)).json(); assert.ok(off.since >= 400 && off.since < 3000, String(off.since));
  await box(url, 'poll'); await nap(250); assert.equal(sent.length, 1, 'said again without a new word');
  const { told } = await (await watch(200, [WORD])).json(); assert.ok(told >= 300 && told < 3000, String(told));
  assert.deepEqual(await (await watch(200, [WORD])).json(), { told: null });
});

test('a word taken back is not sent, and one box has nothing to do with another', async (t) => {
  const { url, sent, watch } = await watching(t);
  await watch(100, [WORD]); assert.equal((await watch(0, [])).status, 200);
  await box(url, 'watch', { after: 100, sends: [{ ...WORD, url: 'https://web.push.apple.com/other' }] }, KEY, crypto.randomBytes(32).toString('hex'));
  await nap(400); assert.deepEqual(sent.map((w) => w.url), ['https://web.push.apple.com/other']);
  assert.equal((await box(url, 'watch', { after: 100, sends: [WORD] }, 'wrong key here')).status, 401);
  assert.equal((await fetch(`${url}/b/${ID}/api/state`).then((r) => r.json())).since > 0, true);
  assert.equal('since' in await (await fetch(`${url}/b/${'0'.repeat(32)}/api/state`)).json(), false);
});

test('a word that did not get through is tried again while the box is away, a dead one is not', async (t) => {
  const dead = { ...WORD, url: 'https://web.push.apple.com/dead' }, tries = {};
  const { url, sent, watch } = await watching(t, (w) => { const n = tries[w.url] = (tries[w.url] || 0) + 1; if (w.url === dead.url) return 410; if (n === 1) throw new Error('no net'); return n === 2 ? 503 : 201; });
  await watch(100, [WORD, dead]); await nap(700);
  assert.deepEqual(tries, { [WORD.url]: 3, [dead.url]: 1 });
  assert.ok((await (await watch(100, [])).json()).told > 0);
  // back before it got through: then nobody is told
  const lost = await watching(t, () => 0); await lost.watch(100, [WORD]); await nap(150);
  const n = lost.sent.length; assert.ok(n >= 1);
  for (let i = 0; i < 5; i++) await box(lost.url, 'poll');
  assert.ok(lost.sent.length <= n + 1); assert.deepEqual(await (await lost.watch(100, [WORD])).json(), { told: null });
});

test('a word still on its way when the box is back counts as said', async (t) => {
  let through; const { url, watch } = await watching(t, () => 201, { push: () => new Promise((r) => { through = r; }) });
  await watch(100, [WORD]); while (!through) await nap(10);
  await box(url, 'poll'); assert.ok((await (await watch(100, [WORD])).json()).told >= 0); through(201);
});

test('a standstill of its own is nobody else’s silence', async (t) => {
  const { url, sent, watch } = await watching(t, undefined, { tick: 50 });
  await watch(400, [WORD]);
  Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 600);   // the whole server stands still
  await nap(150); assert.equal(sent.length, 0);
  await box(url, 'poll'); await nap(100); assert.equal(sent.length, 0);
});

test('it knocks at the push services only, and carries nothing else', async (t) => {
  const ok = (url) => !!word({ ...WORD, url });
  for (const u of ['https://fcm.googleapis.com/fcm/send/a:b', 'https://updates.push.services.mozilla.com/wpush/v2/a', 'https://db5p.notify.windows.com/w/?token=a']) assert.ok(ok(u), u);
  for (const u of ['http://web.push.apple.com/a', 'https://web.push.apple.com:8443/a', 'https://a@web.push.apple.com/a', 'https://127.0.0.1/a', 'https://push.apple.com.example.com/a', 'https://evilpush.apple.com/a', 'https://example.com/web.push.apple.com', 'https://fcm.googleapis.com.example.com/', 'https://web.push.apple.com/' + 'a'.repeat(2048), 'nothing', undefined]) assert.ok(!ok(u), String(u));
  assert.equal(word({ ...WORD, body: Buffer.alloc(4097).toString('base64') }), null); assert.equal(word({ ...WORD, body: '' }), null);
  assert.equal(word({ ...WORD, headers: { TTL: '1\r\nX: y' } }), null);
  const { watch } = await watching(t);
  for (const [after, sends] of [[99, [WORD]], [86400001, [WORD]], ['x', [WORD]], [200, [{ ...WORD, url: 'https://example.com/' }]], [200, Array(21).fill(WORD)], [200, null], [200, [null]]]) assert.equal((await watch(after, sends)).status, 400, JSON.stringify([after]).slice(0, 80));
  assert.equal((await watch(200, Array(20).fill({ ...WORD, body: Buffer.alloc(4096).toString('base64') }))).status, 200);
});

test('its own sentences are in the language of the phone, and the box is told of that too', async (t) => {
  const url = await relay(t, { hold: 5000 }), at = `${url}/b/${ID}/api/state`, said = async (u, o) => (await (await fetch(u, o)).json()).error;
  const all = async (q) => {
    const off = await said(at + q), wait = box(url, 'poll'); await nap(50);
    const large = await said(at + q, { method: 'POST', body: Buffer.alloc((3 << 20) + 1) }), late = said(at + q), { asks } = await (await wait).json();
    assert.equal(asks[0].query.lang, q ? 'en' : undefined);
    const out = [off, large, await late]; return out;
  };
  for (const s of await all('')) assert.match(s, /^[^a-z]+$/i);
  for (const s of await all('?lang=en')) assert.match(s, /^[A-Z][ -~’]+$/);
});

test('a phone is paired through it by the box alone, and guessing ends', async (t) => {
  const url = await relay(t);
  await living(t, url, (a) => a.path === '/api/pair' ? (JSON.parse(Buffer.from(a.body, 'base64')).code === 'right' ? [200, 'application/json', '{"token":"t"}'] : [403, 'application/json', '{}']) : [a.path === '/api/go' ? 404 : 200, 'application/json', '{}']);
  const from = (ip, path, body) => fetch(`${url}/b/${ID}/api/${path}`, { method: 'POST', headers: { 'X-Forwarded-For': ip }, body: JSON.stringify(body) }).then((r) => r.status);
  assert.equal(await from('203.0.113.1', 'pair', { code: 'right' }), 200);
  for (let i = 0; i < 100; i += 10) await Promise.all(Array.from({ length: 10 }, (_, n) => from('203.0.113.1', n % 2 ? 'pair' : 'go', { code: 'wrong' })));
  assert.equal(await from('203.0.113.1', 'pair', { code: 'right' }), 429);
  assert.equal(await from('203.0.113.1', 'go', {}), 429);
  assert.equal(await from('203.0.113.1', 'state', {}), 200);           // the paired phones of that address
  assert.equal(await from('203.0.113.2', 'pair', { code: 'right' }), 200);
});

test('guessing the key ends too, but not for a box that is known', async (t) => {
  const url = await relay(t);
  const from = (ip, key, secret = SECRET, what = 'hello') => fetch(`${url}/box/${what}`, { method: 'POST', headers: { Authorization: 'Bearer ' + key, 'X-Box': secret, 'X-Forwarded-For': ip }, body: '{}' }).then((r) => r.status);
  await from('203.0.113.1', KEY, SECRET, 'poll');
  for (let i = 0; i < 100; i += 10) await Promise.all(Array.from({ length: 10 }, () => from('203.0.113.1', 'wrong', 'a'.repeat(64))));
  assert.equal(await from('203.0.113.1', KEY, 'a'.repeat(64)), 429);
  assert.equal(await from('203.0.113.1', KEY), 200);
  assert.equal(await from('203.0.113.1', 'wrong'), 429, 'known by its own key, and no better a guesser than another');
  assert.equal(await from('203.0.113.2', KEY, 'a'.repeat(64)), 200);
});

test('whose guess it is, only the proxy beside us may say', () => {
  const by = (near, said) => who({ socket: { remoteAddress: near }, headers: { 'x-forwarded-for': said } });
  assert.equal(by('127.0.0.1', '203.0.113.1'), '203.0.113.1');
  assert.equal(by('::ffff:172.18.0.3', '1.1.1.1, 203.0.113.1'), '203.0.113.1');   // what came first is the asker's own word
  assert.equal(by('203.0.113.9', '203.0.113.1'), '203.0.113.9');
  assert.equal(by('::ffff:203.0.113.9'), '203.0.113.9');
  assert.equal(by('::1', '2001:db8:1:2:3:4:5:6'), by('::1', '2001:db8:1:2::9'));
  assert.notEqual(by('::1', '2001:db8:1:2::9'), by('::1', '2001:db8:1:3::9'));
  for (const nobody of [by('127.0.0.1'), by('172.18.0.3', '172.18.0.1'), by(undefined)]) assert.equal(nobody, '');
});

test('says no in words, and goes on', async (t) => {
  const url = await relay(t); await living(t, url, () => [200, 'application/json', '{}']);
  const agent = new http.Agent({ keepAlive: true, maxSockets: 1 }); t.after(() => agent.destroy());
  const ask = (method, path, headers, body) => new Promise((ok, no) => { const r = http.request(url + path, { method, headers, agent }, (a) => { a.resume(); a.on('end', () => ok(a.statusCode)); }); r.on('error', no); r.end(body); });
  const api = `/b/${ID}/api/photo`, large = Buffer.alloc((3 << 20) + 1);
  assert.equal(await ask('POST', api, {}, large), 413);
  assert.equal(await ask('POST', api, { 'Transfer-Encoding': 'chunked' }, large), 413);
  assert.equal(await ask('POST', api, { Expect: '100-continue' }, 'x'), 200);
  assert.equal(await ask('HEAD', '/'), 200);
  assert.equal(await ask('HEAD', api), 405); assert.equal(await ask('DELETE', api), 405);
  assert.equal(await ask('POST', '/box/poll', { Authorization: 'Bearer no' }, large), 401);
  assert.equal(await ask('GET', '/'), 200);
});

/** A socket that keeps what comes to it. */
async function end(t, port) {
  const s = dgram.createSocket('udp4'), got = []; let waits = [];
  s.on('message', (m) => { const w = waits.shift(); if (w) w(m); else got.push(m); });
  await new Promise((r) => s.bind(0, '127.0.0.1', r)); t.after(() => s.close());
  return { port: s.address().port, send: (m) => s.send(m, port, '127.0.0.1'), next: () => got.length ? Promise.resolve(got.shift()) : new Promise((ok) => { waits.push(ok); setTimeout(() => { waits = waits.filter((w) => w !== ok); ok(null); }, 300); }) };
}
/** A STUN message as a browser sends it: 1, a question; 0x101, the answer to it. */
function stun(kind, id, user = '', chosen = false) {
  const u = Buffer.from(user), pad = Buffer.alloc(-u.length & 3), attr = (type, ...b) => { const v = Buffer.concat(b), h = Buffer.alloc(4); h.writeUInt16BE(type, 0); h.writeUInt16BE(b[0]?.length || 0, 2); return Buffer.concat([h, v]); };
  const body = Buffer.concat([...(user ? [attr(6, u, pad)] : []), ...(chosen ? [attr(0x25)] : [])]), h = Buffer.alloc(20);
  h.writeUInt16BE(kind, 0); h.writeUInt16BE(body.length, 2); h.writeUInt32BE(0x2112a442, 4); h.write(id.padEnd(12, '.'), 8, 'latin1');
  return Buffer.concat([h, body]);
}
const NAME = 'kashi' + 'a1'.repeat(13) + 'z', DATA = Buffer.concat([Buffer.from([22]), crypto.randomBytes(900)]);
async function meeting(t) {
  const bridge = createBridge(); await new Promise((r) => bridge.socket.bind(0, '127.0.0.1', r)); t.after(() => bridge.socket.close());
  const port = bridge.socket.address().port, url = await relay(t, { bridge });
  return { url, port, ends: await Promise.all([1, 2, 3].map(() => end(t, port))) };
}

test('a line: the phone is introduced, and what the two say is passed on and nothing else', async (t) => {
  const { url, port, ends: [phone, box_, other] } = await meeting(t), asked = [];
  await living(t, url, (a) => { asked.push(a); return [200, 'application/json', '{"at":["192.0.2.1:5"]}']; });
  // what comes to the box, without what the bridge tells it of the phone
  const told = [], given = async () => { const m = await box_.next(); if (!String(m).startsWith('kashi-from ')) return m; told.push(String(m).slice(11)); return given(); };
  // before it is asked for, nobody is passed on
  phone.send(stun(1, 'early', NAME + ':x')); box_.send(Buffer.from('kashi-join ' + NAME)); assert.equal(await box_.next(), null);

  const r = await fetch(`${url}/b/${ID}/api/line`, { method: 'POST', body: JSON.stringify({ line: NAME }) });
  assert.deepEqual(await r.json(), { at: ['192.0.2.1:5'] }); assert.equal(asked[0].query.udp, String(port)); assert.equal(asked[0].token, '');

  box_.send(Buffer.from('kashi-join ' + NAME)); assert.equal(String(await box_.next()), 'kashi-here');
  const knock = stun(1, 'one', NAME + ':x'); phone.send(knock); assert.deepEqual(await given(), knock);
  const yes = stun(0x101, 'one'); box_.send(yes); assert.deepEqual(await phone.next(), yes);
  phone.send(DATA); assert.deepEqual(await given(), DATA); assert.deepEqual(told, ['127.0.0.1:' + phone.port]);
  box_.send(DATA); assert.deepEqual(await phone.next(), DATA);
  other.send(DATA); assert.equal(await given(), null);                       // a stranger's
  // the same phone from another address: answered there, and moved only when it says so
  const again = stun(1, 'two', NAME + ':x'); other.send(again); assert.deepEqual(await given(), again);
  box_.send(stun(0x101, 'two')); assert.deepEqual(await other.next(), stun(0x101, 'two'));
  box_.send(DATA); assert.deepEqual(await phone.next(), DATA);
  other.send(stun(1, 'three', NAME + ':x', true)); await given(); box_.send(DATA); assert.deepEqual(await other.next(), DATA); assert.equal(told[1], '127.0.0.1:' + other.port);
});

test('a line: it tells each how it looks from outside', async (t) => {
  const { ends: [phone] } = await meeting(t);
  phone.send(stun(1, 'who am I')); const m = await phone.next();
  assert.equal(m.readUInt16BE(0), 0x101); assert.equal(m.toString('latin1', 8, 20), 'who am I....');
  assert.equal(m.readUInt16BE(26) ^ 0x2112, phone.port); assert.equal([0, 1, 2, 3].map((i) => m[28 + i] ^ m[4 + i]).join('.'), '127.0.0.1');
  for (const junk of [Buffer.alloc(0), Buffer.alloc(1), crypto.randomBytes(40), stun(1, 'x').subarray(0, 19), Buffer.from('kashi-join ' + NAME), stun(1, 'x', 'nobody:x')]) phone.send(junk);
  assert.equal(await phone.next(), null); phone.send(stun(1, 'still there')); assert.ok(await phone.next());
});

test('a line: only by a good name, only where there is a bridge, and never too many', async (t) => {
  const { url, ends: [one] } = await meeting(t), ask = (to, line) => fetch(`${to}/b/${ID}/api/line`, { method: 'POST', body: JSON.stringify({ line }) }).then((r) => r.status);
  await living(t, url, () => [200, 'application/json', '{"at":[]}']);
  for (const bad of [undefined, '', 'kashi', NAME + 'x', NAME.toUpperCase(), 5]) assert.equal(await ask(url, bad), 404);
  const plain = await relay(t); await living(t, plain, () => [200, 'application/json', '{}']);
  assert.equal(await ask(plain, NAME), 404);
  const name = (i) => 'kashi' + String(i).padStart(27, '0');
  // nobody makes the box write into the world for long
  const again = (from) => fetch(`${url}/b/${ID}/api/line`, { method: 'POST', headers: { 'X-Forwarded-For': from }, body: '{}' }).then((r) => r.status);
  for (let i = 0; i < 100; i++) await again('203.0.113.5');
  assert.equal(await again('203.0.113.5'), 429); assert.equal(await again('203.0.113.6'), 404);
  for (let i = 0; i < 17; i++) assert.equal(await ask(url, name(i)), 200);
  one.send(Buffer.from('kashi-join ' + name(0))); assert.equal(await one.next(), null);            // the oldest gave its place
  one.send(Buffer.from('kashi-join ' + name(16))); assert.ok(await one.next());
});

test('a line without a bridge: the box hears how the phone looks from outside', async (t) => {
  const url = await relay(t), asked = [], ask = (o) => fetch(`${url}/b/${ID}/api/line`, { method: 'POST', body: JSON.stringify(o) }).then((r) => r.status);
  await living(t, url, (a) => { asked.push(a); return [200, 'application/json', '{"at":["192.0.2.1:5"]}']; });
  assert.equal(await ask({ line: NAME, at: ['203.0.113.7:5000'] }), 200); assert.equal(asked[0].query.udp, undefined);
  assert.deepEqual(JSON.parse(Buffer.from(asked[0].body, 'base64')), { line: NAME, at: ['203.0.113.7:5000'] });
  for (const at of [undefined, [], 'x', ['tv.example.com:5'], [5], Array(5).fill('203.0.113.7:5000')]) assert.equal(await ask({ line: NAME, at }), 404, String(at));
  assert.equal(await ask({ line: 'kashi', at: ['203.0.113.7:5000'] }), 404); assert.equal(asked.length, 1);
});

test('for everybody: a box needs no key, and only what is locked passes', async (t) => {
  const url = await relay(t, { key: '', open: true }), at = `${url}/b/${ID}/`, asked = [];
  const hello = await box(url, 'hello', {}, ''); assert.deepEqual(await hello.json(), { box: ID, raw: true, watch: true, udp: false, open: true });
  assert.equal((await box(url, 'hello', {}, '', 'short')).status, 401);
  await living(t, url, (a) => { asked.push(a.path); return [200, 'application/octet-stream', Buffer.from([1, 2, 3])]; });
  const r = await fetch(at + 'api/sealed', { method: 'POST', body: Buffer.from([1, 2]) }); assert.equal(r.status, 200); assert.equal((await r.arrayBuffer()).byteLength, 3);
  for (const f of ['', 'l', 'app.js', 'api/state', 'api/go?c=1', 'api/pair']) assert.equal((await fetch(at + f, f === 'api/pair' ? { method: 'POST', body: '{}' } : {})).status, 404, f);
  assert.match((await (await fetch(at + 'api/state?lang=en')).json()).error, /locked/); assert.deepEqual(asked, ['/api/sealed']);
});

test('for everybody: nobody uses it up, and without its share a TV keeps its buttons', async (t) => {
  const url = await relay(t, { open: true, each: 400000, whole: 700000 }), other = 'b'.repeat(64), idOf = (s) => crypto.createHash('sha256').update(s).digest('hex').slice(0, 32);
  let size = 150000; await living(t, url, () => [200, 'application/octet-stream', Buffer.alloc(size)]);
  const ask = (n = 10, id = ID) => fetch(`${url}/b/${id}/api/sealed`, { method: 'POST', body: Buffer.alloc(n) }).then((r) => r.status);
  assert.deepEqual([await ask(), await ask(), await ask(), await ask(100000)], [200, 200, 429, 429]);
  size = 500; assert.deepEqual([await ask(), await ask(60000)], [200, 200]);
  // and what is left for all is not one box's
  const wait = box(url, 'poll', {}, '', other); await nap(50); const phone = ask(250000, idOf(other)); assert.equal((await (await wait).json()).asks.length, 1); assert.equal(await ask(400000, idOf(other)), 429); await phone;
  // new ones from one address have an end; who is in stays in
  const from = (a, secret, what = 'watch') => fetch(`${url}/box/${what}`, { method: 'POST', headers: { 'X-Box': secret, 'X-Forwarded-For': a }, body: '{"sends":[]}' }).then((r) => r.status);
  const some = Array.from({ length: 21 }, (_, i) => String(i).padStart(64, 'c')), said = []; for (const s of some) said.push(await from('203.0.113.20', s));
  assert.deepEqual([said.filter((x) => x === 200).length, said.at(-1)], [20, 503]); assert.equal(await from('203.0.113.20', some[0]), 200); assert.equal(await from('203.0.113.21', some[20]), 200);
});

test('for everybody: the bridge too ends with the day\'s share', async (t) => {
  const bridge = createBridge(); await new Promise((r) => bridge.socket.bind(0, '127.0.0.1', r)); t.after(() => bridge.socket.close());
  const url = await relay(t, { open: true, each: 3000, bridge }), port = bridge.socket.address().port, [phone, box_] = await Promise.all([1, 2].map(() => end(t, port)));
  await living(t, url, () => [200, 'application/json', '{"at":[]}']); assert.equal((await fetch(`${url}/b/${ID}/api/line`, { method: 'POST', body: JSON.stringify({ line: NAME }) })).status, 200);
  box_.send(Buffer.from('kashi-join ' + NAME)); await box_.next(); phone.send(stun(1, 'one', NAME + ':x')); await box_.next(); await box_.next();
  let n = 0; for (let i = 0; i < 6; i++) { phone.send(DATA); if (await box_.next()) n++; } assert.equal(n, 3);
});

test('for everybody: one address has an end, however many boxes it says it is', async (t) => {
  const url = await relay(t, { open: true, each: 100000 }), id = (s) => crypto.createHash('sha256').update(s).digest('hex').slice(0, 32), hex = (n) => String(n).padStart(64, 'd');
  const as = (a, secret, what = 'watch', body = '{"sends":[]}', more) => fetch(`${url}/box/${what}`, { method: 'POST', headers: { 'X-Box': secret, 'X-Forwarded-For': a, ...more }, body });
  // twenty that came from here and twenty from there, all in one place by now
  for (let i = 0; i < 40; i++) { assert.equal((await as(i < 20 ? '203.0.113.30' : '203.0.113.31', hex(i))).status, 200); await as('203.0.113.32', hex(i)); }
  assert.equal((await as('203.0.113.32', hex(40))).status, 503); assert.equal((await as('203.0.113.33', hex(40))).status, 200); assert.equal((await as('203.0.113.32', hex(0))).status, 200);
  // three with a share each, and two shares for the place
  const through = async (n) => { const wait = as('203.0.113.32', hex(n), 'poll', '{}'); await nap(40); const p = fetch(`${url}/b/${id(hex(n))}/api/sealed`, { method: 'POST', body: Buffer.alloc(90000) }).then((r) => r.status); for (const a of (await (await wait).json()).asks) await as('203.0.113.32', hex(n), 'answer', 'ok', { 'X-Ask': a.id, 'X-Status': '200' }); return p; };
  assert.deepEqual([await through(1), await through(2), await through(3)], [200, 200, 429]);
});

test('for everybody: nobody fills its memory', async (t) => {
  const url = await relay(t, { open: true, each: 1e9, answer: 5000 }), big = Buffer.alloc(11 << 20);
  // nothing large is taken that nobody waits for
  for (const what of ['hello', 'poll']) assert.equal((await box(url, what, { x: 'x'.repeat(5000) }, '')).status, 413, what);
  assert.equal((await fetch(`${url}/box/answer`, { method: 'POST', headers: { 'X-Box': SECRET, 'X-Ask': 'nobody' }, body: big })).status, 200);
  // and what is waited for only until one address has its part: answers that come but for their last byte
  const agent = new http.Agent({ keepAlive: true }), open = [], stalls = (id) => new Promise((ok) => {
    const r = http.request(`${url}/box/answer`, { method: 'POST', agent, headers: { 'X-Box': SECRET, 'X-Ask': id, 'X-Status': '200', 'Content-Length': big.length + 1 } }, (x) => { x.resume(); ok(x.statusCode); });
    r.on('error', () => ok(0)); r.write(big, () => setTimeout(ok, 250, 'waits')); open.push(r);
  });
  t.after(() => { open.forEach((r) => r.destroy()); agent.destroy(); });
  const first = box(url, 'poll', {}, ''); await nap(50); const phones = [1, 2, 3].map(() => fetch(`${url}/b/${ID}/api/sealed`, { method: 'POST', body: 'x' })); phones[1].catch(() => {}); const asks = (await (await first).json()).asks;
  while (asks.length < 3) asks.push(...(await (await box(url, 'poll', {}, '')).json()).asks);
  assert.deepEqual([await stalls(asks[0].id), await stalls(asks[1].id), await stalls(asks[2].id)], ['waits', 'waits', 503]);
  // one that is whole reaches its phone, and one that broke off leaves its room to the next
  open[0].end('x'); const r = await phones[0]; assert.equal((await r.arrayBuffer()).byteLength, big.length + 1); open[1].destroy(); await nap(50);
  assert.equal(await stalls(asks[2].id), 'waits'); open[3].end('x'); assert.equal((await phones[2]).status, 200);
});

test('a line: no datagram brings it down, and one address does not take them all', async (t) => {
  const bridge = createBridge(); await new Promise((r) => bridge.socket.bind(0, '127.0.0.1', r)); t.after(() => bridge.socket.close());
  bridge.socket.emit('message', stun(1, 'one', ''), { address: '127.0.0.1', port: 0 }); bridge.socket.emit('message', Buffer.from('kashi-join ' + NAME), { address: '127.0.0.1', port: 0 });
  const port = bridge.socket.address().port, name = (n) => 'kashi' + String(n).padStart(27, '0'), other = await end(t, port), first = await end(t, port);
  assert.ok(bridge.expect(name(999), 'x', '203.0.113.8')); await nap(5);
  for (let i = 0; i < 65; i++) { assert.ok(bridge.expect(name(i), 'box' + (i >> 3), '203.0.113.9')); if (!i) await nap(5); }
  first.send(Buffer.from('kashi-join ' + name(0))); assert.equal(await first.next(), null); first.send(Buffer.from('kashi-join ' + name(1))); assert.ok(await first.next()); other.send(Buffer.from('kashi-join ' + name(999))); assert.ok(await other.next());
});

test('refuses to start with a short key', () => { assert.throws(() => createRelay({ key: 'short', web: '.' })); });
