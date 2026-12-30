'use strict';
// The part of Kashi that a Samsung or an LG TV runs, and its door:  node tests/smart-box.js
// 1. smart/app without a screen, on a made-up TV; 2. smart/service/door.js over HTTP; 3. both together in Chrome, with the phones' real page.
const fs = require('fs'), os = require('os'), path = require('path'), vm = require('vm'), http = require('http'), crypto = require('crypto');
const { port, browser, check, done, sleep, until } = require('./chrome.js');
const { open } = require('../smart/service/door.js');
const APP = path.join(__dirname, '..', 'smart', 'app'), WEB = path.join(__dirname, '..', 'web', 'remote'), PORT = port(8571), DEBUG = port(9571);
const MINE = ['words', 'store', 'catalog', 'watch', 'box', 'away'], sha = (s) => crypto.createHash('sha256').update(s).digest('hex');

/** A small catalogue as the build writes it. */
const CHANNELS = [
  ['IRIB3.ir', 'IRIB TV3', 'شبکه ۳', 'IR', 'fas', 'sports', 90, [['https://tv.test/3.m3u8', '720p', 'fas', ''], ['https://tv.test/3b.m3u8', '480p', 'fas', '']]],
  ['BBCPersian.uk', 'BBC Persian', 'بی بی سی فارسی', 'UK', 'fas', 'news', 95, [['https://tv.test/bbc.m3u8', '', 'fas', '']]],
  ['TRTWorld.tr', 'TRT World', '', 'TR', 'eng', 'news', 40, [['https://tv.test/trt.mpd', '', 'eng', ''], ['https://tv.test/trt.m3u8', '', 'eng', '']]],
  ['AzTV.az', 'AzTV', '', 'AZ', 'aze', 'general', 30, [['https://tv.test/az.m3u8', '', 'aze', '']]]
];
const TERMS = [['irib3', 0, [0]], ['iribtv3', 0, [0]], ['شبکه3', 0, [0]], ['bbcpersian', 0, [1]], ['بیبیسیفارسی', 0, [1]], ['trtworld', 0, [2]], ['world', 1, [2]], ['aztv', 0, [3]]];
const CATALOGUE = { v: 1, live: 'v0.25.0', channels: CHANNELS, terms: TERMS };

/** A TV that is not there: what its platform and its pages were asked for is in [did]. Runs here and in Chrome. */
function madeUp(K, did) {
  let screen = 'home', field = null;
  const videos = did.videos = [];
  K.version = '1.0.0'; K.parts = { live: 'v0.25.0' };
  K.platform = {
    kind: 'webos', name: () => 'LG', ready: () => Promise.resolve(), keyOf: () => '', online: () => true, exit() {}, stayAwake() {},
    apps: () => Promise.resolve([{ pkg: 'youtube', label: { fa: 'یوتیوب', en: 'YouTube' } }]),
    open: (pkg) => { did.push('open ' + pkg); return Promise.resolve(); }, openLink: (url) => { did.push('link ' + url); return Promise.resolve(); },
    volume: { get: () => Promise.resolve({ level: 7, max: 100, muted: false }), up: () => { did.push('up'); return Promise.resolve(); }, down: () => Promise.resolve(), mute: () => Promise.resolve() },
    door: () => { did.push('door'); return Promise.resolve(did.door ? { url: did.door } : null); },
    video() {
      const v = { say() {}, now: 0, play(url, how) { v.url = url; v.start = how.start; v.now = how.start; setTimeout(() => v.say(/bad/.test(url) || did.dead ? 'error' : 'playing'), 5); }, pause() {}, resume() {}, stop() {}, seek(ms) { v.now = ms; }, at: () => v.now, length: () => 600000, onstate(f) { v.say = f; }, destroy() { v.gone = true; v.say = () => {}; } };
      videos.push(v); return v;
    }
  };
  K.ui = {
    key: (k) => { did.push('key ' + k); return true; }, text: (t) => { if (!field) return false; field.text = t; did.push('text ' + t); return true; }, field: () => field, go: (s) => { screen = s; did.push('go ' + s); }, screen: () => screen,
    message: (m) => { did.push('message ' + m.text + (m.ring ? ' !' : '') + ' ' + m.from); return new Promise((r) => { did.seen = r; }); }, tileOpen() {}
  };
  did.field = (f) => { field = f; };
}
function tv(kept = {}, Request = class { open() {} setRequestHeader() {} send() {} abort() {} }) {
  const did = [], w = { addEventListener() {} }, store = { ...kept };
  const page = { hidden: false, documentElement: {}, heard: [], addEventListener(n, f) { if (n === 'visibilitychange') this.heard.push(f); }, createElement: () => ({}), head: { appendChild(s) { setTimeout(() => { if (did.lost) { s.parentNode = { removeChild() {} }; s.onerror(); } else { w.Kashi.channels = JSON.parse(JSON.stringify(CATALOGUE)); s.onload(); } }); } } };
  const ctx = vm.createContext({ window: w, document: page, crypto: crypto.webcrypto, localStorage: { getItem: (k) => (k in store ? store[k] : null), setItem: (k, v) => { store[k] = v; } }, setTimeout, clearTimeout, setInterval: (f, ms) => setInterval(f, ms).unref(), clearInterval, console, btoa, atob, escape, unescape, XMLHttpRequest: Request });
  const run = (f) => vm.runInContext(fs.readFileSync(path.join(APP, f + '.js'), 'utf8'), ctx, { filename: f });
  run('words'); run('store'); madeUp(w.Kashi, did); for (const f of MINE.slice(2)) run(f);
  const K = w.Kashi, call = async (token, what, body, o = {}) => {
    const [method, at] = what.split(' '), [p, q = ''] = at.split('?');
    const r = await K.box.handle({ method, path: '/api/' + p, query: Object.fromEntries(new URLSearchParams(q)), token, body: typeof body === 'string' ? body : body ? JSON.stringify(body) : '', outside: false, ...o });
    let json = null; try { json = JSON.parse(r.body); } catch { /* not that */ }
    return { status: r.status, type: r.type, ...json, json };
  };
  return { K, did, store, page, call };
}

async function without() {
  const { K, did, store, page, call } = tv();
  check('SHA-256 is the real one', ['', 'abc', 'سلام '.repeat(30), 'x'.repeat(119)].every((s) => K.sha256(s) === sha(s)));

  // who may
  check('nobody is let in without a key', (await call('', 'GET state')).status === 401 && (await call('0'.repeat(64), 'POST key', { key: 'ok' })).status === 401 && !did.length);
  check('no digits are taken while the TV shows none', (await call('', 'POST pair', { code: '123456', name: 'a' })).status === 403);
  const code = K.box.code(), wrong = code === '100000' ? '100001' : '100000';
  check('the code is six digits and stays while it is shown', /^\d{6}$/.test(code) && K.box.code() === code);
  check('from outside not even the right digits', (await call('', 'POST pair', { code, name: 'far' }, { outside: true })).status === 403 && K.box.code() === code);
  for (let i = 0; i < 5; i++) await call('', 'POST pair', { code: wrong });
  check('five wrong guesses make another code', K.box.code() !== code);
  const { token } = await call('', 'POST pair', { code: K.box.code(), name: '  Sara  ' });
  check('the right one gives a key, which is kept only as its hash', /^[0-9a-f]{64}$/.test(token) && !JSON.stringify(store).includes(token) && JSON.stringify(store).includes(sha(token)));
  check('and works', (await call(token, 'GET state')).status === 200);
  const { code: invitation } = await call(token, 'POST invite', {});
  const far = await call('', 'POST pair', { code: invitation, name: 'Far' }, { outside: true });
  check('an invitation lets one in from afar, once', far.status === 200 && (await call('', 'POST pair', { code: invitation }, { outside: true })).status === 403);
  const { devices } = await call(token, 'GET devices'), me = devices.find((d) => d.me), other = devices.find((d) => !d.me);
  check('a phone removes another, never itself', me.name === 'Sara' && (await call(token, 'POST devices/remove', { id: me.id })).status === 409 && (await call(token, 'POST devices/remove', { id: other.id })).status === 200 && (await call(far.token, 'GET state')).status === 401);

  // nothing a phone sends may throw
  const odd = ['{', '[]', 'null', '7', '"x"', '{"tiles":[null]}', '{"reminders":[null]}', '{"steps":[null],"label":{}}', '{"key":{}}', '{"do":"seek","to":"x","pkg":"y"}', '{"url":["http://x"]}', '{"id":{"a":1}}', '{"text":{}}', '{"theme":"9"}', '{"code":[]}'];
  const paths = ['key', 'text', 'open', 'link', 'message', 'language', 'theme', 'tiles', 'now', 'films/link', 'films/play', 'films/remove', 'player', 'live/play', 'live/do', 'live/fav', 'reminders', 'reminders/now', 'links', 'links/remove', 'go', 'pair', 'devices/remove', 'line', 'vpn', 'tap', 'nothing', '__proto__', 'constructor'];
  let threw = '';
  for (const p of paths) for (const b of odd) { try { const r = await call(token, 'POST ' + p, b); if (!(r.status >= 200 && r.status < 499)) threw += ` ${p} ${b} ${r.status}`; } catch (e) { threw += ` ${p} ${b} ${e.message}`; } }
  check('odd requests are refused and throw nothing', !threw, threw);
  did.length = 0;

  // how it is
  const s = await call(token, 'GET state'), en = await call(token, 'GET state?lang=en');
  check('state says what kind of TV it is, and that there is no picture', s.smart === 'webos' && s.near === true && s.screen === false && s.version === '1.0.0' && s.parts.live === '0.25.0' && s.volume.level === 7 && s.vpn.config === false);
  check('and has nothing of what it lacks', ['servers', 'youtube', 'files', 'backup', 'care', 'access', 'wifi', 'autoUpdate'].every((k) => !(k in s)));
  check('the first tiles, in the language of who asks', s.tiles.length === 5 && s.tiles[0].label === 'کاشی لایو' && en.tiles[0].label === 'Kashi Live' && en.tiles[4].kind === 'films');
  await call(token, 'POST tiles', { tiles: [...en.tiles.slice(0, 2), { kind: 'link', label: 'News', target: 'https://news.test/', color: 9 }] });
  const t2 = (await call(token, 'GET state')).tiles;
  check('tiles come back from an English phone as they were', t2.length === 3 && t2[0].label === 'کاشی لایو' && t2[2].label === 'News' && t2[2].color === 3);
  check('six tiles, a bad link and photos are refused', (await call(token, 'POST tiles', { tiles: Array(6).fill(t2[0]) })).status === 400 && (await call(token, 'POST tiles', { tiles: [{ kind: 'link', label: 'x', target: 'javascript:1' }] })).status === 400 && (await call(token, 'POST tiles', { tiles: [{ kind: 'photos', label: 'x', target: 'photos' }] })).status === 400);
  check('the theme and the language of the TV', (await call(token, 'POST theme', { theme: 4 })).status === 200 && (await call(token, 'POST theme', { theme: 10 })).status === 400 && K.store.get('theme') === 4 && (await call(token, 'POST language', { lang: 'en' })).status === 200 && K.lang() === 'en');
  K.setLang('fa');
  check('what only an Android box can is refused in words', (await call(token, 'POST vpn?lang=en', { on: true })).error === 'This TV can’t do this' && (await call(token, 'GET photos')).status === 409 && (await call(token, 'GET nothing')).status === 404);

  // keys, writing, apps, messages
  await call(token, 'POST key', { key: 'up' }); await call(token, 'POST key', { key: 'volup' }); await call(token, 'POST key', { key: 'home' });
  check('keys', did.join() === 'key up,up,go home' && (await call(token, 'POST key', { key: 'power' })).status === 400, did.join());
  check('writing needs a place for it', (await call(token, 'POST text', { text: 'x' })).status === 409);
  const waits = K.box.handle({ method: 'GET', path: '/api/screen', query: { field: '0', raw: '1' }, token, body: '' });
  await sleep(50); did.field({ text: '', hint: 'Name', password: false });
  const line = await waits; const about = JSON.parse(line.body);
  check('a place to write is told as soon as it is there', line.type === 'application/octet-stream' && line.body.endsWith('\n') && about.field.hint === 'Name' && about.fieldId > 0);
  check('and is written in', (await call(token, 'POST text', { text: 'سلام' })).status === 200 && did.includes('text سلام')); did.field(null);
  await call(token, 'POST message', { text: 'شام', ring: true }); check('a message comes with who sent it', did.includes('message شام ! Sara'));
  check('an app is opened after the answer, one that is not there is not', (await call(token, 'POST open', { pkg: 'youtube' })).status === 200 && !did.includes('open youtube') && await until(() => did.includes('open youtube'), 2) && (await call(token, 'POST open', { pkg: 'com.x' })).status === 409);
  await call(token, 'POST link', { url: 'https://youtu.be/dQw4w9WgXcQ' }); check('a link opens', await until(() => did.includes('link https://youtu.be/dQw4w9WgXcQ'), 2) && (await call(token, 'POST link', { url: 'file:///etc' })).status === 400);
  page.hidden = true;
  check('with another app in front its keys are not ours', (await call(token, 'POST key', { key: 'up' })).status === 409 && (await call(token, 'GET state')).front === 'youtube'); page.hidden = false;

  // the live TV
  did.lost = true; check('a catalogue that did not come is said, and asked for again', (await call(token, 'GET live/groups')).status === 500); did.lost = false;
  const g = await call(token, 'GET live/groups?lang=en'), list = async (q) => (await call(token, 'GET live/channels?' + q)).channels.map((c) => c.id).join();
  check('kinds and countries', g.groups[0].label === 'All channels' && !g.groups.some((x) => x.id === 'mine') && g.countries.join() === 'AZ,GB,IR,TR', g.countries);
  check('the order is that of the catalogue', await list('') === 'BBCPersian.uk,IRIB3.ir,TRTWorld.tr,AzTV.az');
  check('kinds', await list('in=fas') === 'BBCPersian.uk,IRIB3.ir' && await list('in=news') === 'BBCPersian.uk,TRTWorld.tr' && await list('in=country:GB') === 'BBCPersian.uk' && await list('in=aze') === 'AzTV.az');
  const find = async (q) => list('q=' + encodeURIComponent(q));
  check('found by name, in each script and with a slip', await find('شبکه ۳') === 'IRIB3.ir' && await find('شبكه 3') === 'IRIB3.ir' && await find('bbc') === 'BBCPersian.uk' && await find('trtwrold') === 'TRTWorld.tr' && await find('world') === 'TRTWorld.tr' && await find('zzzz') === '');
  check('found by what the words mean', await find('ترکیه') === 'TRTWorld.tr' && await find('اخبار فارسی') === 'BBCPersian.uk' && await find('turkey') === 'TRTWorld.tr');
  check('digits tell channels apart', K.catalog.normalize('شبکهٔ ۳') === 'شبکه3' && await find('irib4') === '');
  check('no guide is promised', (await call(token, 'GET live/channels')).channels.every((c) => c.now === null && c.next === null));

  // playing
  check('a channel plays', (await call(token, 'POST live/play', { id: 'BBCPersian.uk', in: 'fas' })).status === 200 && await until(() => K.watch.now().state === 'playing', 2) && did.includes('go player'));
  const n = (await call(token, 'GET state')).now, l = await call(token, 'GET live/now');
  check('and is told to every phone', n.from === 'live' && n.pkg === 'ir.kashi.live' && n.can.join() === 'toggle,next,prev' && l.open && l.channel.country === 'GB' && l.sources === 1);
  await call(token, 'POST live/do', { what: 'next' }); check('the next one is of the list it was chosen from', K.watch.now().id === 'IRIB3.ir');
  await call(token, 'POST live/do', { what: 'next' }); check('which goes round', K.watch.now().id === 'BBCPersian.uk');
  await call(token, 'POST live/do', { what: 'last' }); check('and back to the one before', K.watch.now().id === 'IRIB3.ir');
  await until(() => K.watch.now().state === 'playing', 2);
  await call(token, 'POST live/do', { what: 'source' }); check('another source', K.watch.now().source === 2 && did.videos.at(-1).url === 'https://tv.test/3b.m3u8');
  await until(() => K.watch.now().state === 'playing', 2); did.videos.at(-1).say('error');
  check('a source that breaks gives way to the next by itself', K.watch.now().source === 1 && await until(() => K.watch.now().state === 'playing', 2));
  did.dead = true; did.videos.at(-1).say('error');
  check('when none is left it says so and stops trying', await until(() => K.watch.now().state === 'error', 2) && K.watch.now().said && (await call(token, 'GET state')).now === null); did.dead = false;
  await K.watch.channel('TRTWorld.tr', '', ''); check('an LG tries DASH last', did.videos.at(-1).url === 'https://tv.test/trt.m3u8');
  await until(() => K.watch.now().state === 'playing', 2);
  check('what was seen is kept, the last one first', K.store.get('recent')[0] === 'TRTWorld.tr' && await list('in=recent') === 'TRTWorld.tr,IRIB3.ir,BBCPersian.uk');
  await call(token, 'POST live/fav', { id: 'AzTV.az', on: true }); check('favourites', await list('in=favorites') === 'AzTV.az' && (await call(token, 'GET live/channels?in=aze')).channels[0].fav);
  check('what is off the screen is not paused by its old button', (await call(token, 'POST now', { do: 'pause', pkg: 'youtube' })).status === 409 && (await call(token, 'POST now', { do: 'pause', pkg: 'ir.kashi.live' })).status === 200 && K.watch.now().state === 'paused');
  check('a list of one’s own', K.catalog.setMine('#EXTM3U\n#EXTINF:-1 group-title="Home, x",My One\nhttp://a.test/1.m3u8\njunk\nhttp://b.test/2.m3u8') === 2 && await find('my one') === K.catalog.list('mine')[0].id && (await call(token, 'GET live/groups')).groups.some((x) => x.id === 'mine') && K.catalog.setMine('') === 0);

  // films
  const { id } = await call(token, 'POST films/link', { url: 'https://f.test/A.Good%20Film.mp4?x=1' });
  const films = await call(token, 'GET films');
  check('a film is its address, with a name', films.films.length === 1 && films.films[0].title === 'A Good Film' && films.films[0].state === 'ready' && !films.places.length);
  await call(token, 'POST films/play', { id }); await until(() => K.watch.now().state === 'playing', 2);
  await call(token, 'POST player', { do: 'by', ms: 70000 }); const p = (await call(token, 'GET state')).films.playing;
  check('it plays and moves', p.id === id && p.at === 70000 && p.length === 600000);
  await call(token, 'POST player', { do: 'stop' }); check('and its place is kept', K.watch.now() === null && (await call(token, 'GET films')).films[0].at === 70000);
  await call(token, 'POST films/play', { id }); check('from there it goes on, or from the start', did.videos.at(-1).start === 70000 && (await call(token, 'POST films/play', { id, start: true })).status === 200 && did.videos.at(-1).start === 0);
  await until(() => K.watch.now().state === 'playing', 2); did.videos.at(-1).say('ended'); check('one seen to its end says so', (await call(token, 'GET films')).films[0].seen && K.watch.now() === null);
  await call(token, 'POST films/remove', { id }); check('and is taken away', !(await call(token, 'GET films')).films.length);

  // links and reminders
  const made = await call(token, 'POST links', { label: 'Dinner', steps: [{ kind: 'message', value: 'شام!' }], once: true });
  check('a one-tap link needs no key, and works once', (await call('', 'GET go?c=' + made.code)).label === 'Dinner' && (await call('', 'POST go', { c: made.code })).status === 200 && did.includes('message شام! Sara') && (await call('', 'POST go', { c: made.code })).status === 404);
  check('no link for what the TV lacks', (await call(token, 'POST links', { label: 'x', steps: [{ kind: 'vpn' }] })).status === 400);
  const at = new Date(Date.now() - 60000), time = `${String(at.getHours()).padStart(2, '0')}:${String(at.getMinutes()).padStart(2, '0')}`;
  check('a reminder', (await call(token, 'POST reminders', { reminders: [{ id: '', text: 'قرص', time, once: false }] })).status === 200);
  const [r] = (await call(token, 'GET reminders')).reminders; await call(token, 'POST reminders/now', { id: r.id });
  check('is shown with its ring, and that it was seen is told', did.includes('message قرص ! ') && (await call(token, 'GET reminders')).reminders[0].shown && (did.seen(), await until(async () => (await call(token, 'GET reminders')).reminders[0].seen > 0, 2)));
  check('one without a text or an hour is refused', (await call(token, 'POST reminders', { reminders: [{ text: 'x', time: '25:00' }] })).status === 409);
  check('the relay’s address must be safe', K.away.allowed('https://tv.example.com') && K.away.allowed('http://192.168.1.9:8080') && !K.away.allowed('http://tv.example.com') && !K.away.allowed('https://x.test/?a') && !K.away.allowed('http://10.0.0.1.evil.test'));

  // both languages
  const lone = [];
  for (const f of ['app/watch', 'app/box', 'app/away', 'service/door']) for (const m of fs.readFileSync(path.join(APP, '..', f + '.js'), 'utf8').replace(/^\s*(\/\/|\/?\*).*$/gm, '').matchAll(/'([^'\n]*[\u0600-\u06ff][^'\n]*)'(.{0,3})/g)) if (!/^, ?'/.test(m[2]) && !/ · /.test(m[1])) lone.push(f + ': ' + m[1]);
  check('nothing is said in Persian alone', !lone.length, lone.join('\n'));
}

/* ---------- the door ---------- */
const SECRET = 'a'.repeat(64), ID = sha(SECRET).slice(0, 32);
const ask = (at, way, o = {}) => new Promise((ok, no) => {
  const [method, p] = way.split(' '), body = o.body === undefined ? '' : typeof o.body === 'string' || Buffer.isBuffer(o.body) ? o.body : JSON.stringify(o.body);
  const q = http.request({ host: o.host || '127.0.0.1', port: at, method, path: p, headers: { Connection: 'keep-alive', ...(body && { 'Content-Length': Buffer.byteLength(body) }), ...o.headers }, agent: false }, (r) => { const all = []; r.on('data', (c) => all.push(c)); r.on('end', () => { const text = Buffer.concat(all).toString(); let json = null; try { json = JSON.parse(text); } catch { /* not that */ } ok({ status: r.statusCode, headers: r.headers, text, json }); }); });
  q.on('error', no); o.made?.(q); q.end(body);
});
const box = (at, what, body, headers) => ask(at, 'POST /box/' + what, { body, headers: { 'X-Box': SECRET, Authorization: 'Bearer kashi-door', ...headers } });

async function door() {
  const PORT2 = PORT + 1; let woken = 0;
  const server = open({ port: PORT2, web: WEB, hold: 1500, gone: 2500, wakes: 900, wake: () => { woken++; } });
  await new Promise((r) => server.on('listening', r));
  const phone = (way, body, headers) => ask(PORT2, way.replace(' ', ` /b/${ID}/`), { body, headers });
  check('before the page is there, the door says so', (await ask(PORT2, 'GET /')).status === 200 && (await phone('GET api/state')).status === 503);
  check('no site in the TV’s browser gets behind it', (await box(PORT2, 'hello', {}, { Origin: 'https://evil.test' })).status === 403 && (await box(PORT2, 'poll', {}, { Origin: 'http://127.0.0.1:' + PORT2 })).status === 403 && (await ask(PORT2, 'OPTIONS /box/hello', { headers: { Origin: 'http://evil.test' } })).status === 403);
  const lan = Object.values(os.networkInterfaces()).flat().find((a) => a.family === 'IPv4' && !a.internal && /^(10|192\.168|172\.(1[6-9]|2\d|3[01]))\./.test(a.address));
  if (lan) check('nor anybody else at home', (await ask(PORT2, 'POST /box/hello', { host: lan.address, body: {}, headers: { 'X-Box': SECRET } })).status === 403);
  const hello = await box(PORT2, 'hello', {}, { Origin: 'null' });
  check('the page is welcome, and hears where phones find it', hello.json.box === ID && hello.json.raw === true && Array.isArray(hello.json.home) && (!lan || hello.json.home.includes(`${lan.address}:${PORT2}`)), JSON.stringify(hello.json));
  check('another page cannot take its place', (await box(PORT2, 'poll', {}, { 'X-Box': 'b'.repeat(64) })).status === 401 && (await box(PORT2, 'hello', {}, { 'X-Box': 'short' })).status === 401);
  check('its page is behind /', (await ask(PORT2, 'GET /')).headers.location === `/b/${ID}/`);

  const page = await phone('GET ');
  check('the phones’ page, with the relay’s guards', page.status === 200 && page.text.includes('<html') && /default-src 'self'/.test(page.headers['content-security-policy']) && page.headers['x-content-type-options'] === 'nosniff' && page.headers['referrer-policy'] === 'no-referrer');
  const out = []; for (const p of ['../../smart/service/door.js', '..%2f..%2fREADME.md', '%2e%2e/README.md', '..\\README.md', '.git', 'words.js/', 'C:/x.txt', 'words.js%00', '%zz']) out.push((await phone('GET ' + p).catch(() => ({ status: 400 }))).status);
  check('and nothing beside it', out.every((s) => s === 404 || s === 400), out);

  const answer = (a, status, body, type = 'application/json') => box(PORT2, 'answer', body, { 'X-Ask': a.id, 'X-Status': String(status), 'Content-Type': type });
  const serve = async (f) => { const { json } = await box(PORT2, 'poll', {}); for (const a of json.asks) await f(a); return json.asks.length; };
  const token = 'c'.repeat(64), mine = { Authorization: 'Bearer ' + token };
  let got = phone('POST api/key?lang=en&lang=fa', { key: 'up' }, mine);
  await serve((a) => { check('a request comes to the page as the relay brings it', a.method === 'POST' && a.path === '/api/key' && a.query.lang === 'fa' && a.token === token && Buffer.from(a.body, 'base64').toString() === '{"key":"up"}'); return answer(a, 200, '{"ok":true}'); });
  check('and its answer to the phone', (got = await got).status === 200 && got.json.ok);
  got = phone('GET api/live/logo', undefined, mine); await serve((a) => answer(a, 200, '<script>', 'text/html'));
  check('an answer is never a page', (await got).headers['content-type'] === 'text/plain');
  check('a site on somebody’s phone asks nothing', (await phone('POST api/pair', { code: '1' }, { Origin: 'https://evil.test' })).status === 403 && (await phone('GET api/state', undefined, { Origin: 'null' })).status === 403);
  check('too large is refused in words', (await phone('POST api/text', Buffer.alloc((1 << 20) + 9, 97), mine)).status === 413 && (await phone('PUT api/text', 'x', mine)).status === 405);

  // another app is in front
  got = phone('GET api/state', undefined, mine); await serve((a) => answer(a, 200, JSON.stringify({ smart: 'webos', now: { title: 'x' }, clock: { now: 1 }, films: { n: 1, playing: {} } }))); await got;
  await box(PORT2, 'known', { tokens: [sha(token), 'junk'] });
  let line; const held = ask(PORT2, 'POST /box/poll', { body: {}, headers: { 'X-Box': SECRET }, made: (q) => { line = q; } }).catch(() => {});
  await sleep(150); await box(PORT2, 'known', { front: 'youtube' }); line.destroy(); await held; await sleep(50);
  const asleep = await phone('GET api/state', undefined, mine);
  check('asleep: a known phone hears how it was', asleep.status === 200 && asleep.json.asleep === true && asleep.json.now === null && asleep.json.films.playing === null && asleep.json.front === 'youtube' && asleep.json.clock.now > 1e12);
  check('volume and arrows close nobody’s film', (await phone('POST api/key', { key: 'volup' }, mine)).status === 409 && (await phone('POST api/live/do', { what: 'next' }, mine)).status === 409 && woken === 0);
  const strangers = [await phone('GET api/state', undefined, { Authorization: 'Bearer nobody' }), await phone('POST api/key', { key: 'home' }, { Authorization: 'Bearer nobody' }), await phone('POST api/pair', { code: '123456' }), await phone('POST api/go', { c: 'x' })];
  check('an unknown one hears nothing and wakes nobody', strangers.every((r) => r.status === 503) && woken === 0, strangers.map((r) => r.status));
  got = phone('POST api/key', { key: 'home' }, mine); await until(() => woken, 2);
  await box(PORT2, 'hello', {}); await serve((a) => answer(a, 200, '{"ok":true}'));
  check('Home of a known one brings Kashi back, and is done', woken === 1 && (await got).status === 200);
  await sleep(2700); const slow = await phone('POST api/message', { text: 'x' }, mine);
  check('a page that does not come is said after a while', slow.status === 503 && /کاشی/.test(slow.json.error));

  // guesses
  (async () => { while (server.listening) await serve((a) => answer(a, 403, '{"error":"no"}')).catch(() => sleep(50)); })();
  await sleep(100); // on a busy computer the page may be away for a moment (503): that is no guess
  let last = 0, tries = 0, wrong = 0; while (last !== 429 && tries < 200) { last = (await phone('POST api/pair', { code: '000000' })).status; tries++; if (last === 403) wrong++; }
  check('after a hundred wrong codes there is a rest', last === 429 && wrong === 100, `${last} ${wrong} ${tries}`);
  check('for codes only', (await phone('GET api/state', undefined, mine)).status === 403);
  server.close();
}

/* ---------- from another city ---------- */
/** What of XMLHttpRequest away.js uses, over fetch. */
class Request {
  constructor() { this.headers = {}; this.end = new AbortController(); }
  open(method, url) { this.method = method; this.url = url; }
  setRequestHeader(k, v) { this.headers[k] = v; }
  abort() { this.end.abort(); }
  send(body) {
    fetch(this.url, { method: this.method, headers: this.headers, body, signal: AbortSignal.any([this.end.signal, AbortSignal.timeout(this.timeout)]) })
      .then(async (r) => { this.status = r.status; this.responseText = await r.text(); this.onload(); }).catch(() => { if (this.end.signal.aborted) this.onabort(); else this.onerror(); });
  }
}
/** The phones' app locks what goes by the relay (web/app/seal.js) where the TV can take it so. This one cannot yet: it must be reached all the same. */
async function fromAfar() {
  const KEY = 'a key for the relay of the test', asked = [];
  const relay = require('../relay/server.js').createRelay({ key: KEY, web: WEB, hold: 1000 }); relay.on('request', (q) => { const m = /^\/b\/\w+\/(api\/\w+)/.exec(q.url); if (m) asked.push(m[1]); });
  await new Promise((r) => relay.listen(0, '127.0.0.1', r));
  const { K, did, call } = tv({}, Request), { token } = await call('', 'POST pair', { code: K.box.code(), name: 'Sara' });
  K.away.start(); await K.away.set(`http://127.0.0.1:${relay.address().port}`, KEY); await until(() => K.away.up().relay, 5);
  const ctx = vm.createContext({ crypto: crypto.webcrypto, fetch, Response, Blob, TextEncoder, TextDecoder, URLSearchParams, Uint8Array });
  ctx.window = ctx; vm.runInContext(fs.readFileSync(path.join(WEB, '..', 'app', 'seal.js'), 'utf8'), ctx); const seal = new ctx.Seal();
  const phone = (p, body, key = token) => seal.fetch(K.away.address(), p, { method: body ? 'POST' : 'GET', headers: { Authorization: 'Bearer ' + key }, body: body && JSON.stringify(body) }, false);
  const first = await phone('state'), state = await first.r.json();
  check('from afar what is not locked reaches it, by a relay of one’s own', first.r.status === 200 && first.sealed === false && state.smart === 'webos' && !('seals' in state), first.r.status);
  const key = await phone('key', { key: 'up' });
  check('and a press is done once', key.r.status === 200 && did.filter((d) => d === 'key up').length === 1, did.join());
  check('it is asked for the lock no more after that', asked.join() === 'api/sealed,api/state,api/key', asked.join());
  check('a phone it does not know stays outside', (await phone('state', undefined, 'd'.repeat(64))).r.status === 401);
  const { code } = await call(token, 'POST invite', {}), came = await phone('pair', { code, name: 'Far' }, '');
  check('and an invitation lets one in', came.r.status === 200 && /^[0-9a-f]{64}$/.test((await came.r.json()).token), came.r.status);
  // one for everybody passes only what is locked: it is said, and the relay from before stays
  const all = require('../relay/server.js').createRelay({ open: true, web: WEB, hold: 1000 }); await new Promise((r) => all.listen(0, '127.0.0.1', r));
  const to = async (r, k) => K.away.set(`http://127.0.0.1:${r.address().port}`, k).then(() => 'taken', (e) => e.en);
  const said = [await to(all, ''), await to(all, 'whatever it may be'), await to(relay, ''), await to(relay, 'not the key of it')];
  check('a relay for everybody is not taken, and it says why', said.slice(0, 2).every((s) => /for everybody/.test(s)), said.join(' | '));
  check('and one that wants a key says so', /needs a key/.test(said[2]) && /not right/.test(said[3]), said.join(' | '));
  check('the relay from before goes on', K.away.up().relay && K.away.address().includes(`:${relay.address().port}/`) && (await phone('state')).r.status === 200);
  K.away.set('', ''); for (const r of [relay, all]) { r.close(); r.closeAllConnections?.(); }
}

/* ---------- together, in Chrome ---------- */
async function together() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), `kashi-page-${process.pid}-`)), url = (f) => 'file:///' + path.join(APP, f + '.js').replace(/\\/g, '/').replace(/^\//, '');
  fs.writeFileSync(path.join(dir, 'channels.js'), 'window.Kashi.channels = ' + JSON.stringify(CATALOGUE));
  const tag = (f) => `<script src="${url(f)}"></script>`;
  fs.writeFileSync(path.join(dir, 'tv.html'), `<!DOCTYPE html><html><head><meta charset="utf-8"></head><body>${tag('words')}${tag('store')}<script>(${madeUp})(Kashi, window.did = []); did.door = 'http://127.0.0.1:${PORT}';</script>${MINE.slice(2).map(tag).join('')}<script>Kashi.away.start(); window.code = Kashi.box.code();
    window.hide = (on) => { Object.defineProperty(document, 'hidden', { value: on, configurable: true }); document.dispatchEvent(new Event('visibilitychange')); };</script></body></html>`);
  let woken = 0, tvPage;
  const begin = () => open({ port: PORT, web: WEB, wake: () => { woken++; tvPage.js('hide(false)').catch(() => {}); } });
  let server = begin();
  const b = await browser(DEBUG, process.env.SHOTS);
  tvPage = await b.page(960, 540, 1, false, 'file:///' + path.join(dir, 'tv.html').replace(/\\/g, '/').replace(/^\//, ''));
  check('the TV’s page, from a file, finds its door', await tvPage.sees('Kashi.away.up().door'), await tvPage.js('JSON.stringify(did)'));
  const id = await tvPage.js(`Kashi.sha256(Kashi.store.get('secret')).slice(0, 32)`);
  const p = await b.page(390, 844, 2, true, `http://127.0.0.1:${PORT}/`);
  check('the phone is led to it', await p.js('location.pathname') === `/b/${id}/`);
  await p.fill({ code: await tvPage.js('code'), phoneName: 'Phone' }); await p.js(`document.getElementById('code').closest('form').requestSubmit()`);
  check('six digits connect it', await p.sees(`!!state && state.smart === 'webos'`) && await tvPage.js('Kashi.box.devices().length') === 1);
  check('it knows it is at home', await p.js('way.away') === false);
  const shown = (s) => `!!document.querySelector('${s}')?.checkVisibility()`;
  check('the tiles of the TV', await p.sees(`document.querySelectorAll('#tiles button').length >= 5`));
  await p.js(`go('more')`); await p.sees(shown('#more [data-page=themePage]'));
  const lacks = (l) => p.js(`${JSON.stringify(l)}.filter((s) => document.querySelector(s)?.checkVisibility()).join()`);
  let left = await lacks(['#setup', ...['photosPage', 'filesPage', 'vpnPage', 'carePage', 'accessPage', 'netPage', 'backupPage'].map((x) => `#more [data-page=${x}]`)]);
  check('no page of what it lacks', left === '' && await p.js(shown('#more [data-page=sayPage]')) && await p.js(shown('#more [data-page=appsPage]')), left); await p.shot('phone-smart-more');
  await p.js(`go('appsPage')`); await p.sees(`document.querySelectorAll('#apps li').length > 1`); left = await lacks(['#installForm', '#fromPhone', '#apk']);
  check('apps are opened and put on the TV, not installed', left === '' && await p.js(`document.querySelector('#apps li').querySelectorAll('button').length`) === 2, left);
  await p.js(`go('aboutPage')`); left = await lacks(['#leaving', '#update', '#autoRow', '#about']); check('nothing to update or remove from here', left === '', left);

  await p.js(`go('channels')`);
  check('its channels', await p.sees(`document.querySelectorAll('#channelList li').length === 2`) && await p.js(`document.querySelector('#channelList li').textContent.includes('بی بی سی فارسی')`), await p.js(`document.getElementById('channelList').outerHTML.slice(0, 500) + document.getElementById('listSaid').textContent`));
  await p.press('#channelList li button');
  check('a tap plays one', await tvPage.sees(`Kashi.watch.now()?.id === 'BBCPersian.uk' && Kashi.watch.now().state === 'playing'`) && await p.sees(`document.getElementById('airName').textContent.includes('بی بی سی')`));
  left = await lacks(['#airRecord', '#airGuide', '#liveGuide', '#liveRecordings']); check('no recording and no guide', left === '', left); await p.shot('phone-smart-live');
  await p.press('#airNext'); check('the next one', await tvPage.sees(`Kashi.watch.now()?.id === 'IRIB3.ir'`));

  await p.js(`go('films')`); left = await lacks(['#filmFromPhone', '#mayNot', '#places .place', '#sendNot', '#archiveHere', '#archiveAdd']); check('films by their link only, and no archive', left === '' && await p.js(shown('#filmByLink')), left);
  await p.press('#filmByLink'); await p.fill({ filmUrl: 'https://f.test/Film.One.mp4' }); left = await lacks(['#newKeep', '#newPlace']); await p.js(`document.getElementById('newFilm').requestSubmit()`);
  check('one is added to the list', left === '' && await p.sees(`document.getElementById('filmList').textContent.includes('Film One')`) && !/کیلوبایت|به‌زودی/.test(await p.js(`document.getElementById('filmList').textContent`)), left); await p.shot('phone-smart-films');

  await p.js(`go('keys')`); await tvPage.js(`did.length = 0`); await p.sees(shown('#pad [data-key=up]'));
  await p.js(`press('up')`); check('a key', await tvPage.sees(`did.includes('key up')`));
  await tvPage.js(`did.field({ text: '', hint: 'Name', password: false })`);
  check('a place to write opens the phone’s', await p.sees(`!document.getElementById('textForm').hidden`, 12));
  await p.fill({ text: 'سلام' }); await p.js(`document.getElementById('text').dispatchEvent(new Event('input', { bubbles: true }))`);
  check('and what is written comes to the TV', await tvPage.sees(`did.includes('text سلام')`)); await tvPage.js('did.field(null)');
  await p.js(`go('sayPage')`); await p.fill({ say: 'شام حاضر است' }); await p.press('#sayNow');
  check('a message', await tvPage.sees(`did.some((d) => d.startsWith('message شام حاضر است'))`));

  await tvPage.js(`Kashi.platform.open('youtube').then(() => new Promise((r) => setTimeout(r, 300))).then(() => hide(true))`);
  check('another app in front: the phone says so', await p.sees(`!!state.asleep && state.front === 'youtube' && document.getElementById('status').textContent.includes('خانه')`, 12), await p.js('JSON.stringify(state.asleep) + document.getElementById("status").textContent'));
  await p.js(`press('home')`); check('Home brings Kashi back', await until(() => woken === 1) && await tvPage.sees(`did.includes('go home')`) && await p.sees('!state.asleep', 12));

  await tvPage.js(`did.length = 0`); server.close(); server.closeAllConnections?.();
  check('a door that ended is noticed', await tvPage.sees('!Kashi.away.up().door')); server = begin();
  check('and asked for again', await tvPage.sees(`did.includes('door') && Kashi.away.up().door`, 15));
  return () => { b.close(); server.close(); fs.rmSync(dir, { recursive: true, force: true }); };
}

(async () => {
  let end = () => {};
  // the first three take no browser and run beside the last
  const parts = [without, door, fromAfar, async () => { end = await together(); }].map((f) => f().catch((e) => check(f.name || 'together', false, e.stack)));
  await Promise.all(parts); done('Kashi on a Samsung or an LG', end);
})();
