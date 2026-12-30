'use strict';
// node --test tests/seal.js — what goes by the relay itself is locked: the phone's end (web/app/seal.js) before a box's, with the relay between them.
const test = require('node:test'), assert = require('node:assert'), fs = require('fs'), path = require('path'), vm = require('vm'), crypto = require('crypto');
globalThis.window = globalThis; vm.runInThisContext(fs.readFileSync(path.join(__dirname, '..', 'web', 'app', 'seal.js'), 'utf8'));
const sha = (s) => crypto.createHash('sha256').update(s).digest('hex'), KEY = '5ea1' + 'ab'.repeat(30), OLD = 'cd'.repeat(32), RELAY = 'https://relay.example/b/1/';
/** The same in SealedTest.kt: what a phone sends with this key when chance is all sevens. */
const SAME = '019c378a1c2379233e0707070707070707070707071f2470be540697a36ee6ebabb9d54bff5a9f5267c40a9d2c15cd95f946832051c4ac4f44d0c01d01fd9d7279db9d032ffe44a04019055f3d67b8517b2c011dfd2b584126df0426c64e178bea4fea81e676795ecf44700422345d852d452f133b50814380141a52d737c1b7933da6d1248614f172b992397b200af74b32e857b706';

/** A relay that notes all it sees, and a box behind it that knows [keys]. [change]: what the relay does to what passes. */
function between(t, { keys = [KEY], old = false, change = (what, b) => b, twice = false } = {}) {
  let box = require('../sim/sealed.js')(); const seen = [], done = [], json = (status, o) => new Response(JSON.stringify(o), { status, headers: { 'Content-Type': 'application/json' } });
  const real = globalThis.fetch; t.after(() => { globalThis.fetch = real; });
  globalThis.fetch = async (url, { headers = {}, body } = {}) => {
    const b = Buffer.from(await new Response(body).arrayBuffer()), name = url.slice(RELAY.length); seen.push({ name, all: url + JSON.stringify(headers) + b.toString('latin1'), b });
    if (name !== 'api/sealed') { const k = String(headers.Authorization || '').slice(7); return keys.includes(k) || name === 'api/pair' ? (done.push(name), json(200, { plain: true })) : json(401, { error: 'no' }); }
    const a = !old && box.open(change('ask', b), keys.map(sha)); if (!a) return json(401, { error: 'no' });
    if (!box.fresh(a)) return new Response(change('answer', box.close(a, 425, 'application/json', Buffer.from('{}'))));
    done.push(a); if (twice) return new Response(box.close(a, box.fresh(a) ? 200 : 425, 'application/json', Buffer.from('{}')));
    return new Response(change('answer', box.close(a, a.p === '/api/none' ? 404 : 200, 'text/x-test', Buffer.concat([Buffer.from([0, 10, 255]), a.body]))));
  };
  return { seen, done, again: () => { box = require('../sim/sealed.js')(); } };
}
const bearer = (k, o = {}) => ({ ...o, headers: { Authorization: 'Bearer ' + k } });

test('the relay sees neither the key nor a word', async (t) => {
  const w = between(t), s = new Seal(), { r, sealed } = await s.fetch(RELAY, 'message?lang=en&a=%C3%A9%20b', bearer(KEY, { method: 'POST', body: '{"text":"سلام مامان"}' }));
  assert.ok(sealed); assert.equal(r.status, 200); assert.equal(r.headers.get('content-type'), 'text/x-test'); assert.deepEqual([...new Uint8Array(await r.arrayBuffer())], [0, 10, 255, ...Buffer.from('{"text":"سلام مامان"}')]);
  const a = w.done[0]; assert.deepEqual([w.done.length, a.m, a.p, a.q], [1, 'POST', '/api/message', { lang: 'en', a: 'é b' }]);
  assert.equal(w.seen.length, 2, 'the first is asked twice: it did not know the time there'); assert.ok(w.seen.every((x) => x.name === 'api/sealed' && ![KEY, sha(KEY), 'message', 'مامان'].some((o) => x.all.includes(o) || x.all.includes(Buffer.from(o).toString('latin1')))));
  await s.fetch(RELAY, 'state', bearer(KEY)); assert.equal(w.seen.length, 3, 'and then once'); assert.equal((await s.fetch(RELAY, 'none', bearer(KEY))).r.status, 404);
});

test('nothing comes a second time, not even after a restart, and nothing changed', async (t) => {
  let w = between(t); const s = new Seal(), box = require('../sim/sealed.js')(); await s.fetch(RELAY, 'power', bearer(KEY, { method: 'POST', body: '{"on":false}' })); assert.equal(w.done.length, 1);
  const again = await fetch(RELAY + 'api/sealed', { method: 'POST', body: w.seen[1].b }); assert.equal(again.status, 200); assert.equal(w.done.length, 1);
  assert.equal(box.fresh(box.open(w.seen[1].b, [sha(KEY)])), false);
  w.again(); await fetch(RELAY + 'api/sealed', { method: 'POST', body: w.seen[1].b }); assert.equal(w.done.length, 1); assert.ok((await s.fetch(RELAY, 'state', bearer(KEY))).sealed, 'the phone finds in again'); assert.equal(w.done.length, 2);
  const turn = (b, i) => { const c = Buffer.from(b); c[i < 0 ? c.length + i : i] ^= 1; return c; };
  for (const i of [3, 12, 40, -1]) { w = between(t, { change: (what, b) => (what === 'ask' ? turn(b, i) : b) }); assert.equal((await new Seal().fetch(RELAY, 'state', bearer(KEY))).r.status, 401); assert.equal(w.done.length, 0); }
  for (const i of [5, 20, -1]) { between(t, { change: (what, b) => (what === 'answer' ? turn(b, i) : b) }); await assert.rejects(new Seal().fetch(RELAY, 'state', bearer(KEY))); }
  let first; between(t, { change: (what, b) => (what === 'ask' ? b : (first ||= b)) }); await assert.rejects(new Seal().fetch(RELAY, 'state', bearer(KEY)), undefined, 'the answer to another request');
});

test('a relay that brings a thing twice, and shows the second answer, has it done once', async (t) => {
  const w = between(t, { twice: true }), s = new Seal(), press = () => s.fetch(RELAY, 'key', bearer(KEY, { method: 'POST', body: '{"key":"volup"}' }));
  await assert.rejects(press(), /may be done/); assert.equal(w.done.length, 1); await assert.rejects(press(), /may be done/); assert.equal(w.done.length, 2, 'one for each press');
  await assert.rejects(s.fetch(RELAY, 'state', bearer(KEY)), /may be done/); assert.equal(w.done.length, 5, 'what changes nothing is tried three times');
  // Kashi was started anew meanwhile: a press is not sent again by itself, and the next question for the state brings the new time
  const v = between(t), s2 = new Seal(); await s2.fetch(RELAY, 'state', bearer(KEY)); v.again(); const key = () => s2.fetch(RELAY, 'key', bearer(KEY, { method: 'POST', body: '{}' }));
  await assert.rejects(key(), /may be done/); assert.equal((await key()).r.status, 200); assert.equal(v.done.length, 2);
});

test('what a relay says by itself is no word of the TV', async (t) => {
  const says = (status) => { globalThis.fetch = async () => new Response('{"error":"نشد","gone":true}', { status }); }, ask = (k, must) => new Seal().fetch(RELAY, 'backup/restore', bearer(k, { method: 'POST', body: '{}' }), must); between(t);
  for (const n of [200, 400, 403, 404, 409, 410, 500]) { says(n); await assert.rejects(ask(KEY), /not locked/); await assert.rejects(ask(OLD, true), /not locked/); }
  for (const n of [401, 413, 429, 502, 503, 504]) { says(n); const a = await ask(KEY); assert.deepEqual([a.r.status, a.sealed, a.must], [n, false, true]); }
});

test('a one-tap link is a lock of its own, and says nothing to the relay', async (t) => {
  const code = '5ea1' + 'c0'.repeat(14), w = between(t, { keys: [code] }), s = new Seal(), post = (c) => ({ method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ c }) });
  assert.ok((await s.fetch(RELAY, 'go?c=' + code + '&lang=en')).sealed); assert.deepEqual([w.done[0].p, w.done[0].q], ['/api/go', { c: code, lang: 'en' }]); assert.ok((await s.fetch(RELAY, 'go?lang=en', post(code))).sealed);
  assert.ok(w.seen.every((x) => x.name === 'api/sealed' && !x.all.includes(code) && !x.all.includes(sha(code)))); assert.equal(w.done.length, 2);
  const a = await s.fetch(RELAY, 'go', post(code.replace('c0', 'c1'))); assert.deepEqual([a.r.status, a.sealed, a.must], [401, false, true]);        // it is over
});

test('a box from before it is spoken to as before, one that has said it is not', async (t) => {
  let w = between(t, { keys: [OLD], old: true }); const s = new Seal(); let a = await s.fetch(RELAY, 'state', bearer(OLD)); assert.ok(!a.sealed && a.r.ok); await s.fetch(RELAY, 'state', bearer(OLD)); assert.deepEqual(w.seen.map((x) => x.name), ['api/sealed', 'api/state', 'api/state']);
  // a relay in other hands says that it is such a box
  w = between(t, { old: true }); a = await new Seal().fetch(RELAY, 'state', bearer(KEY)); assert.equal(a.r.status, 401); a = await new Seal().fetch(RELAY, 'state', bearer(OLD), true); assert.equal(a.r.status, 401); assert.ok(w.seen.every((x) => x.name === 'api/sealed' && !x.all.includes(KEY) && !x.all.includes(OLD)));
  globalThis.fetch = async () => new Response('{"name":"another"}'); await assert.rejects(new Seal().fetch(RELAY, 'state', bearer(KEY)), /not locked/); await assert.rejects(new Seal().fetch(RELAY, 'state', bearer(OLD), true), /not locked/);
  globalThis.fetch = async () => new Response('{"since":5}', { status: 503 }); a = await new Seal().fetch(RELAY, 'state', bearer(KEY)); assert.ok(!a.sealed && a.r.status === 503 && (await a.r.json()).since === 5);
});

test('an invitation is not seen either, and six digits are no lock', async (t) => {
  const code = '5ea1' + '0c'.repeat(14), w = between(t, { keys: [code] }), post = (c) => ({ method: 'POST', headers: { Authorization: 'Bearer ' }, body: JSON.stringify({ code: c, name: 'مامان' }) });
  assert.ok((await new Seal().fetch(RELAY, 'pair', post(code))).sealed); assert.equal(w.done[0].p, '/api/pair'); assert.ok(w.seen.every((x) => !x.all.includes(code)));
  assert.ok(!(await new Seal().fetch(RELAY, 'pair', post('123456'))).sealed);
});

test('the box in Kotlin reads what a phone writes', async (t) => {
  const real = crypto.webcrypto.getRandomValues; t.after(() => { crypto.webcrypto.getRandomValues = real; }); crypto.webcrypto.getRandomValues = (a) => a.fill(7);
  const w = between(t, { old: true }); await new Seal().fetch(RELAY, 'message?lang=en', bearer(KEY, { method: 'POST', body: '{"text":"سلام"}' })); assert.equal(w.seen[0].b.toString('hex'), SAME);
});
