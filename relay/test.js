'use strict';
// node --test relay/test.js — a pretend box, a phone and the real relay between them.
const test = require('node:test'), assert = require('node:assert'), path = require('path'), crypto = require('crypto');
const { createRelay } = require('./server');
const KEY = 'a key of the relay', SECRET = crypto.randomBytes(32).toString('hex');
const ID = crypto.createHash('sha256').update(SECRET).digest('hex').slice(0, 32);

async function relay(t, opts) {
  const s = createRelay({ key: KEY, web: path.join(__dirname, '..', 'web', 'remote'), hold: 300, answer: 700, ...opts });
  await new Promise((r) => s.listen(0, '127.0.0.1', r));
  t.after(() => { s.closeAllConnections(); s.close(); });
  return `http://127.0.0.1:${s.address().port}`;
}
const box = (url, what, body = {}, key = KEY, secret = SECRET) => fetch(`${url}/box/${what}`, { method: 'POST', headers: { Authorization: 'Bearer ' + key, 'X-Box': secret }, body: JSON.stringify(body) });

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

test('outlives rude requests', async (t) => {
  const url = await relay(t), port = Number(new URL(url).port);
  const raw = (text) => new Promise((ok) => { let got = ''; const s = require('net').connect(port, '127.0.0.1', () => s.end(text)); s.on('data', (d) => { got += d; }); s.on('close', () => ok(got.split('\r\n')[0])); s.on('error', () => ok('')); });
  for (const path of ['//', 'http://', 'http://[', '/%', '*']) await raw(`GET ${path} HTTP/1.1\r\nHost: x\r\nConnection: close\r\n\r\n`);
  await raw(`POST /b/${ID}/api/key HTTP/1.1\r\nHost: x\r\nContent-Length: 50\r\n\r\n{`);
  assert.equal((await box(url, 'hello', undefined)).status, 200);
  assert.equal((await fetch(url)).status, 200);
});

test('refuses to start with a short key', () => { assert.throws(() => createRelay({ key: 'short', web: '.' })); });
