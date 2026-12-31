'use strict';
// The page «مراقبت», the news of a TV on the phone, and a box that starts anew, in a real Chrome with the simulator as the box:
//   node tests/page-care.js     It runs beside tests/page.js. SHOTS: a folder for its pictures.
// PART 1: the page as the box serves it. 2 and 3: the phones' app as it is published (tools/site.js), with its service worker, two TVs
// and a stand-in for the line and for the browser's push: nothing leaves this machine. 2: the switch. 3: what comes in, and a box that is gone.
const { spawn } = require('child_process'), crypto = require('crypto'), fs = require('fs'), http = require('http'), os = require('os'), path = require('path');
const { browser, check, done, sleep, until, port } = require('./chrome.js'), { site } = require('../tools/site.js');
const root = path.join(__dirname, '..'), PART = Number(process.env.PART || 0), PORT = port(8880 + PART), DEBUG = port(9470 + PART), runs = (n) => !PART || PART === n, SHOTS = process.env.SHOTS;

/** A box: the simulator. */
class Tv {
  constructor(at, print) { Object.assign(this, { at, print, box: `http://localhost:${at}` }); }
  post(p, o, t) { return fetch(this.box + p, { method: 'POST', headers: t ? { Authorization: 'Bearer ' + t } : {}, body: JSON.stringify(o) }).then(async (r) => ({ status: r.status, ...(await r.json()) })); }
  tv(o) { return fetch(this.box + '/sim/tv', o && { method: 'POST', body: JSON.stringify(o) }).then((r) => r.json()); }
  care(o) { return this.tv(o && { care: o }).then((s) => s.care); }
  async start(site = '') {
    this.sim = spawn(process.execPath, [path.join(root, 'sim/server.js')], { env: { ...process.env, PORT: this.at, HERE: `192.168.1.5-${this.print}`, SITE: site }, stdio: 'inherit' }); await until(() => this.tv());
    this.token = (await this.post('/api/pair', { code: await until(async () => { await this.tv({ focus: 4 }); return (await this.tv()).code; }), name: 'صدرا' })).token; return this;
  }
}
const kids = []; let chrome, web, dir;
/** What is cut off, beside the screen, or too small for a finger. */
const POOR = `(() => [...$('carePage').querySelectorAll('*'), $('topName')].filter((e) => { const r = e.getBoundingClientRect(); return r.width && e.checkVisibility() && !e.closest('svg') && (r.left < -1 || r.right > document.documentElement.clientWidth + 1 || (/^(BUTTON|B|SMALL|SPAN|P|H2|A)$/.test(e.tagName) && e.scrollWidth > e.clientWidth + 2) || (e.matches('button:not(.switch), a') && r.height < 44)); })
  .map((e) => e.tagName + '#' + (e.id || e.textContent.trim().slice(0, 30))).concat($('carePage').scrollWidth > document.documentElement.clientWidth ? 'the page is too wide' : []).join('; '))()`;
const HOUR = 36e5, MINUTE = 6e4, DAY = 24 * HOUR;

async function byTheBox() {
  const A = await new Tv(PORT, 'ab'.repeat(32)).start('http://localhost:1/kashi-tv/'), { token } = A; kids.push(A.sim);
  const open = (w, h, lang = 'fa', before = '') => chrome.page(w, h, 2, true, `${A.box}/#k=${token}`, `localStorage.setItem('token', '${token}'); localStorage.setItem('kashi-lang', '${lang}'); window.asked = []; window.yes = true; window.calls = []; window.confirm = (t) => { asked.push(t); return yes; };
    document.addEventListener('DOMContentLoaded', () => { const go = way.request.bind(way); way.request = (p, o) => { calls.push(p.split('?')[0]); return p === 'clock' ? Promise.resolve(new Response('{"ok":true}', { headers: { 'Content-Type': 'application/json' } })) : go(p, o); }; });` + before);
  // (a phone puts the clock of its box right by itself: not here, where a wrong one is looked at)
  const P = await open(390, 844), text = (id, p = P) => p.js(`$('${id}').textContent`), says = (id, t, p = P) => p.sees(`$('${id}').checkVisibility() && $('${id}').textContent.includes(${JSON.stringify(t)})`), news = (p = P) => p.js(`[...$('careNews').children].map((l) => l.innerText.replace(/\\n/g, ' | ')).join('\\n')`);
  const size = (p, w, h) => p.cdp('Emulation.setDeviceMetricsOverride', { width: w, height: h, deviceScaleFactor: 2, mobile: true });

  // ---- the way to it
  await P.sees(`state && !rowOf('carePage').hidden`); check('nothing is asked about it while the page is closed', await P.js(`!calls.some((c) => c.startsWith('care'))`));
  await P.js(`go('more')`); check('it has a row among the settings', await P.js(`rowOf('carePage').innerText.includes('مراقبت') && $('careLine').textContent === 'حال باکس و خبرهایش'`));
  await A.tv({ network: false }); check('that says so when the box has no internet', await says('careLine', 'اینترنت ندارد')); await A.tv({ network: true });
  await P.press('[data-page=carePage]'); check('and opens the page', await P.sees(`tab === 'carePage' && cared && !$('carePage').hidden`) && await text('topName') === 'مراقبت');

  // ---- how it is, in the time of this phone: the box is in Tehran with a clock two hours behind, the phone in London
  await P.cdp('Emulation.setTimezoneOverride', { timezoneId: 'Europe/London' });
  const slow = -2 * HOUR, now = Date.now(), last = new Date(now - DAY); last.setUTCHours(21, 40, 0, 0); const night = last.getTime();
  const list = [{ id: '1', what: 'net', at: now - 20 * MINUTE + slow, ms: null, by: '' }, { id: '2', what: 'dark', at: night + slow, ms: 190 * MINUTE, by: '' }, { id: '3', what: 'restart', at: night - DAY + slow, ms: 70000, by: '<img src=x onerror=boom()>' }, { id: '4', what: 'spark', at: night - 2 * DAY + slow, ms: 1000, by: '' },
    { id: '5', what: 'off', at: night - 3 * DAY + slow, ms: 9 * HOUR, by: '' }, { id: '6', what: 'off', at: night - 4 * DAY + slow, ms: 100000, by: '' }, { id: '7', what: 'vpn', at: night - 5 * DAY + slow, ms: 25 * MINUTE, by: '' }, { id: '8', what: 'full', at: night - 9 * DAY + slow, ms: 3 * DAY, by: '' }];
  await A.tv({ slow, zone: 'Asia/Tehran', care: { news: list, since: now - 5 * MINUTE } });
  check('a new word of the box is read by itself', await says('careNews', 'اینترنت ندارد'));
  const clock = (ms) => P.js(`new Date(${ms}).toLocaleTimeString('fa-IR', { hour: '2-digit', minute: '2-digit', hourCycle: 'h23' })`), first = await news();
  check('what still lasts says since when', first.split('\n')[0] === `اینترنت ندارد | از ${await P.js(`whenWas(${now - 20 * MINUTE})`)} تا حالا`, first);
  check('a power cut says when, by this phone\'s clock and zone, and how long', first.split('\n')[1] === 'برق باکس قطع شد | دیروز ۲۱:۴۰، ۳ ساعت و ۱۰ دقیقه', first);
  check('a name is a text and never a page', first.includes('<img src=x') && await P.js(`!$('careNews').querySelector('img') && !window.boomed`), first);
  check('what this page does not know is left out, and the older ones wait behind a button', !first.includes('spark') && first.split('\n').length === 4 && await P.js(`!$('careAll').hidden`), first);
  check('one that still lasts is a row like the others', await P.js(`(() => { const [a, b] = $('careNews').children, at = (l) => l.querySelector('span').getBoundingClientRect(); return Math.abs(a.offsetHeight - b.offsetHeight) < 3 && at(a).right === at(b).right && at(a).width === at(b).width; })()`), await P.js(`[...$('careNews').children].map((l) => l.offsetWidth + '×' + l.offsetHeight).join(' ')`));
  await P.press('#careAll'); const all = await news(); check('a press shows them all', all.split('\n').length === 7 && await P.js(`$('careAll').hidden`), all);
  check('off and on again at once was a start anew, longer was off', all.split('\n')[3].startsWith('از خود تلویزیون خاموش شد') && all.split('\n')[4].startsWith('از خود تلویزیون از نو روشن شد'), all);
  check('and days are said as days', all.split('\n')[6].endsWith('۳ روز'), all);
  check('how long it is on goes by the phone\'s clock too', await says('careUp', await clock(now - 5 * MINUTE)), await text('careUp'));
  check('and it says how the internet and the picture are', await text('careNet') === 'اینترنت دارد' && await text('careLit') === 'تصویر تلویزیون روشن است'); await P.js(`$('carePage').scrollTop = 0`); await P.shot('care-page.png', SHOTS);
  await A.tv({ slow: 0, care: { news: [] } }); check('without any news it says that all is well', await says('careNews', 'همه چیز خوب بوده')); await A.care({ news: list.map((x) => ({ ...x, at: x.at - slow })) });

  // ---- sleep, and an app that is stuck
  await P.press('#carePower'); check('the TV goes to sleep', await until(async () => !(await A.care()).awake) && await says('carePower', 'بیدار کن') && await text('careLit') === 'تلویزیون خواب است');
  await P.press('#carePower'); check('and wakes', await until(async () => (await A.care()).awake) && await says('carePower', 'بخوابان'));
  check('with nothing in front there is nothing to close', await P.js(`$('careClose').hidden`)); await A.tv({ showing: 'یوتیوب' });
  check('the app in front has its button', await says('careClose', 'YouTube')); await P.js(`yes = false; asked.length = 0`); await P.press('#careClose');
  check('it asks first', await P.js(`asked.length === 1 && asked[0].includes('YouTube') && asked[0].includes('قطع می‌شود')`) && !(await A.care()).closed && (await A.tv()).showing === 'یوتیوب', await P.js(`asked.join()`));
  await P.js(`yes = true`); await P.press('#careClose'); check('and then closes that one', await until(async () => (await A.care()).closed === 'yt' && !(await A.tv()).showing) && await P.sees(`$('careClose').hidden`));
  await A.tv({ sees: true, media: { pkg: 'filimo', title: 'x', state: 'playing', at: 0, length: 6e5, can: ['toggle'] } }); check('one that only plays is known by what is on', await says('careClose', 'فیلیمو')); await A.tv({ media: null });

  // ---- the same at hand, on the pages one is on when an app hangs
  const near = `$('openNow').checkVisibility()`; await P.js(`refresh(); go('home')`); check('with nothing open there is no such line', await P.sees(`tab === 'home' && !moving && $('openNow').hidden`)); await A.tv({ showing: 'یوتیوب' });
  check('the app that is open can be closed on the first page', await P.sees(`${near} && $('openNowName').textContent.includes('YouTube')`), await text('openNow')); await P.shot('close-home.png', SHOTS);
  await P.js(`go('keys')`); check('and beside the arrows', await P.sees(`tab === 'keys' && !moving && ${near}`)); await P.shot('close-keys.png', SHOTS); await P.js(`go('youtube')`); check('and on YouTube\'s page', await P.sees(`tab === 'youtube' && !moving && ${near}`)); await P.shot('close-youtube.png', SHOTS);
  for (const [w, h, big, page] of [[320, 568, 18, 'keys'], [320, 568, 26, 'keys'], [320, 568, 26, 'home'], [390, 844, 24, 'keys']]) {
    await size(P, w, h); await P.js(`document.documentElement.style.fontSize = '${big}px'; go('${page}')`); await P.sees(`tab === '${page}' && !moving`); await sleep(120);
    const at = await P.js(`(() => { const r = (id) => $(id).getBoundingClientRect(), b = r('openNowShut'), n = r('openNowName'), s = r('strip'), v = document.querySelector('nav').getBoundingClientRect(); return { left: b.left, right: n.right, wide: innerWidth, high: innerHeight, over: n.left < b.right - 1, under: s.top - b.bottom, end: v.bottom, main: $('${page}').clientHeight, tall: b.height, cut: $('openNowShut').scrollWidth > $('openNowShut').clientWidth + 1 }; })()`);
    check(`the line fits ${w}×${h} with letters of ${big} on ${page}`, at.left >= 0 && at.right <= at.wide && !at.over && at.under >= 0 && at.end <= at.high + 1 && at.main > 90 && at.tall >= 44 && !at.cut, JSON.stringify(at)); await P.shot(`close-${page}-${w}-${big}.png`, SHOTS);
  }
  // beside the arrows everything is there at once, with and without something that plays
  await P.js(`document.documentElement.style.fontSize = ''; go('keys')`); await P.sees(`tab === 'keys' && !moving && $('app').classList.contains('live')`);
  for (const media of [null, { pkg: 'yt', title: 'x', state: 'playing', at: 0, length: 6e5, can: ['toggle'] }]) {
    await A.tv({ sees: true, media }); await P.js('refresh()'); await P.sees(`${media ? '' : '!'}$('strip').classList.contains('on') && ${near}`); const out = [];
    for (const [w, h] of [[320, 568], [375, 548], [375, 667], [390, 664], [360, 740], [360, 780], [375, 812], [412, 750], [390, 844]]) { await size(P, w, h); await sleep(120); const by = await P.js(`$('keys').scrollHeight - $('keys').clientHeight`), small = await P.js(`Math.min($('pad').offsetWidth / 3, $('masthead').offsetHeight / 2)`); if (by > 1 || small < 48) out.push(`${w}×${h}: ${by} ${small}`); }
    check(`nothing has to be scrolled beside the arrows${media ? ', with something on' : ''}`, !out.length, out.join('; '));
  }
  await A.tv({ media: null }); await size(P, 844, 390); check('turned sideways the room is for the picture', await P.sees(`$('openNow').checkVisibility() === false`)); await size(P, 390, 844); await P.js(`document.documentElement.style.fontSize = ''; go('youtube')`); await P.sees(`tab === 'youtube' && !moving && ${near}`);
  await P.js(`hand(true)`); check('not where the arrows need the room', await P.sees(`$('openNow').hidden`)); await P.js(`hand(false)`); await P.js(`go('more')`); check('nor where nobody looks for it', await P.sees(`tab === 'more' && !moving && $('openNow').hidden`)); await P.js(`go('home')`); await P.sees(`tab === 'home' && !moving && ${near}`);
  await P.js(`yes = false; asked.length = 0`); await P.press('#openNowShut'); check('it asks first, too', await P.js(`asked.length === 1 && asked[0].includes('YouTube')`) && (await A.tv()).showing === 'یوتیوب', await P.js(`asked.join()`));
  const held = { pkg: 'yt', title: 'x', state: 'paused', at: 0, length: 6e5, can: ['toggle'] };
  await A.tv({ media: held }); await P.js('refresh()'); check('one that is held in front still has it', await P.sees(`state.now?.state === 'paused' && state.front && ${near}`));
  await A.tv({ showing: null, media: held }); await P.js('refresh()'); check('one that was held and left has not', await P.sees(`state.now?.state === 'paused' && !state.front && $('openNow').hidden`)); await A.tv({ media: null, showing: 'یوتیوب' }); await P.js('refresh()'); await P.sees(near);
  await A.care({ closed: null }); await P.js(`yes = true`); await P.press('#openNowShut'); check('and closes it, and is gone', await until(async () => (await A.care()).closed === 'yt' && !(await A.tv()).showing) && await P.sees(`$('openNow').hidden`));
  await A.care({ restart: false }); await A.tv({ showing: 'یوتیوب' }); await P.js(`refresh()`); check('without the permission it is not there', await P.sees(`state.front && !state.care.restart && $('openNow').hidden`)); await A.care({ restart: null }); await A.tv({ showing: null }); await P.js(`go('more'); go('carePage')`); await P.sees(`tab === 'carePage' && !moving`);
  await A.tv({ showing: 'کاشی لایو' }); await P.js('refresh()'); check('the live TV is a part of Kashi, and is not closed from here', await P.sees(`state.front === LIVE && $('careClose').hidden`)); await A.tv({ showing: null });

  // ---- a start anew
  await P.js(`yes = false; asked.length = 0`); await P.press('#careRestart'); check('a start anew is asked for first, with what it takes', await P.js(`asked.length === 1 && asked[0].includes('یکی دو دقیقه') && asked[0].includes('قطع می‌شود') && !starting`), await P.js(`asked.join()`));
  await A.care({ leave: 500, down: 5000 }); await P.js(`yes = true`); await P.press('#careRestart');
  check('the page waits for it, and says so', await P.sees(`!$('careStart').hidden && document.querySelectorAll('#carePage > :not([hidden])').length === 1 && document.activeElement === $('careStartName')`) && await says('careStarting', 'همین‌جا می‌گوید')); await P.shot('care-restart.png', SHOTS);
  await until(async () => (await A.care()).gone); await P.sees(`misses >= 2`, 12); check('while it is gone the page does not say that something is wrong', await P.js(`$('status').hidden && !$('careStart').hidden`));
  await P.js(`starting.late = true; drawCare()`); check('when that takes too long it says what helps', await says('careStarting', 'از برق بکشد')); await P.js(`starting.late = false`);
  check('it says when the box is back', await P.sees(`!starting && $('careSaid').checkVisibility() && $('careSaid').textContent === 'باکس برگشت.'`, 15), await text('careSaid')); check('and has the news of it', await says('careNews', '«\u2068صدرا\u2069» از گوشی از نو روشنش کرد')); await P.shot('care-back.png', SHOTS);
  await A.care({ leave: 1e6, since: now - DAY }); await P.press('#careRestart'); await P.sees('starting && !starting.asks'); await P.js(`starting.at -= 50000`); check('a box that did not start anew is not taken for one that did', await P.sees(`!starting && $('careSaid').textContent.includes('از نو روشن نشد')`), await text('careSaid'));

  // ---- what it is not allowed
  await A.care({ restart: false, sleep: false, leave: 500 }); check('without the permission there is no dead button, but what is missing', await says('careMayText', 'اجازه ندارد باکس را از نو روشن کند') && await P.js(`$('carePower').hidden && $('careClose').hidden && $('careRestart').hidden`)); await P.js(`$('carePage').scrollTop = 1e5`); await P.shot('care-may.png', SHOTS);
  await A.care({ restart: true }); check('each says what it is about', await P.sees(`$('careMayText').textContent === 'کاشی هنوز اجازه ندارد تلویزیون را بخواباند.' && !$('careRestart').hidden`), await text('careMayText'));
  await P.press('#careAccess'); check('and leads to the page of permissions', await P.sees(`tab === 'accessPage' && !moving`)); await P.js('back()'); await P.sees(`tab === 'carePage' && !moving`); await A.care({ restart: null, sleep: null });

  // ---- this page itself brings no news
  check('by the box itself the switch gives way to one sentence, and the way to the app', await P.js(`$('careBellRow').hidden && $('careWatch').hidden && $('careHowText').checkVisibility() && $('careApp').checkVisibility() && $('careApp').href === $('appLink').href && $('careApp').href.startsWith('http://localhost:1/kashi-tv/#k=')`), await text('careHow'));

  // ---- phones of all sizes, big letters, and English
  await A.care({ sleep: false }); await A.tv({ showing: 'یوتیوب' }); await says('careClose', 'YouTube'); await P.sees(`!$('careMay').hidden`);
  const fits = async (p, name = '') => { for (const [w, h, big] of [[320, 568, 18], [844, 390, 18], [390, 844, 24], [320, 568, 26]]) {
    await size(p, w, h); await p.js(`document.documentElement.style.fontSize = '${big}px'; $('carePage').scrollTop = 0; drawCare()`); await sleep(120);
    const poor = await p.js(POOR); check(`it fits ${w}×${h} with letters of ${big}${name}`, !poor, poor); await p.shot(`care-${w}-${big}${name && '-en'}.png`, SHOTS);
  } };
  await fits(P);
  const E = await open(390, 844, 'en'); await E.sees('state'); await E.js(`go('more'); go('carePage')`); await E.sees('cared && !moving'); await E.js(`$('careAll').click()`);
  const en = (await E.js(`$('carePage').innerText + $('topName').textContent`)).replaceAll('صدرا', ''); check('in English there is nothing Persian left', !/[\u0600-\u06ff]/.test(en) && en.includes('yesterday') && en.includes('The box lost power') && en.includes('Restart the box'), en);
  await fits(E, ' in English'); await E.close();

  // ---- a phone without the settings, and an older box
  await size(P, 390, 844); await P.js(`document.documentElement.style.fontSize = ''; localStorage.setItem('kashi-plain', '1'); go('home'); drawTabs(); toNews('carePage')`); check('a phone that hides the settings is led there by a news too', await P.sees(`tab === 'carePage' && trail.join() === 'home,carePage' && !moving`)); await P.js(`localStorage.removeItem('kashi-plain'); go('home')`);
  await A.tv({ noCare: true }); check('an older box has no such page', await P.sees(`rowOf('carePage').hidden && !may('carePage')`));
}

/* ---------- the app ---------- */
/** The browser's push, as far as the page sees it: it outlives the page, as the real one does. [permission], [answer]: what the phone's owner says. */
const PUSH = `if (location.protocol !== 'about:') { const get = (k) => JSON.parse(localStorage.getItem('fake-' + k) || 'null'), set = (k, v) => localStorage.setItem('fake-' + k, JSON.stringify(v)), log = (x) => set('log', [...(get('log') || []), x]);
  window.fake = { get, set }; window.tapping = false;
  const as = (s) => s && { endpoint: s.endpoint, options: { applicationServerKey: Uint8Array.from(s.key).buffer }, toJSON: () => ({ endpoint: s.endpoint, keys: s.keys }), unsubscribe: async () => { log('unsubscribed'); set('sub', null); return true; } };
  const pushManager = { getSubscription: async () => as(get('sub')), subscribe: async ({ userVisibleOnly, applicationServerKey: k }) => { if (get('broken')) throw new DOMException('no service', 'AbortError'); if (!userVisibleOnly || k.length !== 65) throw new Error('not so'); const n = (get('n') || 0) + 1; set('n', n); log('subscribed'); set('sub', { endpoint: 'https://fcm.googleapis.com/fcm/send/' + n, key: [...k], keys: { p256dh: '${crypto.createECDH('prime256v1').generateKeys().toString('base64url')}', auth: '${crypto.randomBytes(16).toString('base64url')}' } }); return as(get('sub')); } };
  Object.defineProperty(ServiceWorkerRegistration.prototype, 'pushManager', { get: () => pushManager });
  Object.defineProperty(Notification, 'permission', { get: () => get('permission') || 'default' });
  Notification.requestPermission = () => { log(tapping ? 'asked' : 'asked too late'); return nap(50).then(() => { if (!get('permission')) set('permission', get('answer') || 'granted'); return Notification.permission; }); }; }`;
/** As line.js, over this test's own server; shut: the box is off, or not in this house. */
const LINE = `class Line {
  static async open({ hosts, print }) { if (!hosts || (fake.get('shut') || []).includes(print)) { await nap(50); throw new Error('no answer'); } const l = new Line(); l.print = print; l.up = true; return l; }
  close() { this.up = false; }
  async call(p, o) { try { return await fetch('/box/' + this.print + '/' + p, o); } catch (e) { if (e.name !== 'AbortError') this.close(); throw e; } }
}`;

async function byTheApp() {
  const A = new Tv(PORT + 10, 'ab'.repeat(32)), B = new Tv(PORT + 20, 'cd'.repeat(32)), HOST = `http://care.localhost:${PORT}`, APP = HOST + '/kashi-tv/'; await Promise.all([A.start(APP), B.start(APP)]); kids.push(A.sim, B.sim);
  dir = fs.mkdtempSync(path.join(os.tmpdir(), `kashi-page-${process.pid}-`)); fs.writeFileSync(path.join(dir, 'jsqr-of-none.js'), ''); const out = path.join(dir, 'site'); site(out, path.join(dir, 'jsqr-of-none.js'), '0.15.0');
  fs.writeFileSync(path.join(out, 'line.js'), LINE);
  const TYPES = { html: 'text/html', js: 'text/javascript', css: 'text/css', json: 'application/manifest+json', png: 'image/png', webp: 'image/webp', ttf: 'font/ttf', txt: 'text/plain' }, heard = []; let since = 3 * HOUR, over = '';
  web = http.createServer(async (q, r) => {
    const { pathname } = new URL(q.url, HOST), [, what, print, rest] = /^\/(box|relay)\/(\w+)(\/.*)$/.exec(pathname) || []; heard.push(q.url);
    const body = []; for await (const c of q) body.push(c);
    if (what === 'relay' && over) { r.writeHead(402, { 'Content-Type': 'application/json' }); return r.end(JSON.stringify({ error: 'x', why: over })); }
    if (what === 'relay' && since !== null) { r.writeHead(503, { 'Content-Type': 'application/json' }); return r.end(JSON.stringify({ error: 'x', since })); }
    if (what) {
      const a = await fetch((print === A.print ? A : B).box + rest + new URL(q.url, HOST).search, { method: q.method, headers: { Authorization: q.headers.authorization || '' }, body: q.method === 'POST' ? Buffer.concat(body) : undefined }).catch(() => null);
      if (!a) return r.destroy(); r.writeHead(a.status, { 'Content-Type': a.headers.get('content-type') }); return r.end(Buffer.from(await a.arrayBuffer()));
    }
    const f = path.join(out, pathname.replace('/kashi-tv/', '') || 'index.html'); if (!pathname.startsWith('/kashi-tv/') || !fs.existsSync(f)) { r.writeHead(404); return r.end(); }
    r.writeHead(200, { 'Content-Type': TYPES[f.split('.').pop()] || 'text/plain' }); r.end(fs.readFileSync(f));
  }).listen(PORT, '127.0.0.1');

  /** The phone, with both TVs on it; each is one of its own, by its name. */
  const kept = (name, more = {}) => ({ open: A.print, came: [], tvs: [{ print: A.print, name: 'مامان‌بزرگ', ips: ['192.168.1.5'], away: '', token: A.token, state: null }, { print: B.print, name: 'خاله', ips: ['192.168.1.6'], away: '', token: B.token, state: null }], ...more });
  const phone = (name, { before = '', tvs = kept(name), at = '', lang = 'fa', w = 390, h = 844 } = {}) => chrome.page(w, h, 2, true, `http://${name}.localhost:${PORT}/kashi-tv/${at}`, `${PUSH} if (!localStorage.getItem('kashi-tvs')) { localStorage.setItem('kashi-tvs', ${JSON.stringify(JSON.stringify(tvs))}); localStorage.setItem('kashi-lang', '${lang}'); }
    window.toldMe = []; window.confirm = (t) => { toldMe.push(t); return true; }; ${before}`);
  let P = await phone('care'); const text = (id, p = P) => p.js(`$('${id}').textContent`), says = (id, t, p = P, s) => p.sees(`$('${id}').checkVisibility() && $('${id}').textContent.includes(${JSON.stringify(t)})`, s), isOn = (on, p = P) => p.sees(`!bellWaits && !$('careBell').disabled && $('careBell').getAttribute('aria-checked') === '${on}'`, 12);
  const toPage = (p = P) => p.js(`go('home'); go('more'); go('carePage')`).then(() => p.sees(`cared && !moving`)), log = (p = P) => p.js(`(fake.get('log') || []).join()`), given = async (x) => (await x.care()).given, tap = (p = P) => p.js(`tapping = true; $('careBell').click(); tapping = false`), anew = async (p = P) => { await p.js(`fake.set('log', [])`); await p.cdp('Page.reload'); await sleep(300); await p.sees(`document.readyState === 'complete' && state && !$('app').hidden`); };
  await P.sees(`state && !$('app').hidden`); await P.js(`navigator.serviceWorker.ready.then(() => 1)`);
  const onB = async () => { await P.js(`openTv('${B.print}')`); await P.sees(`state && token === '${B.token}'`); await toPage(); };

  if (runs(2)) {
  // ---- the switch
  const were = (await A.care()).news;
  await toPage(); check('in the app there is a switch, and nothing is asked before it is touched', await isOn(false) && await P.js(`$('careHow').hidden`) && !await log() && !(await given(A)).length);
  for (const [watch, part] of [['none', 'یک رله می‌خواهد'], ['old', 'رله قدیمی است'], ['lost', 'الان جواب نمی‌دهد'], ['on', 'اگر ده دقیقه']]) { await A.care({ watch, news: [] }); check(`it is honest about what watches over the box (${watch})`, await says('careWatch', part) && await text('careBellSays') === (['none', 'old'].includes(watch) ? 'وقتی برق یا اینترنتش برگشت' : 'وقتی برق یا اینترنتش قطع شد، و وقتی برگشت'), await text('careWatch')); }
  await P.js(`fake.set('broken', true)`); await tap(); check('a phone that cannot make a subscription says so, and the switch stays off', await says('toast', 'گوشی نگذاشت') && await isOn(false)); await P.js(`fake.set('broken', false); fake.set('log', [])`);
  await tap(); check('while it is turned on it says to wait', await says('careBellSays', 'صبر کن')); check('the switch is on once the box has it', await isOn(true) && (await given(A)).length === 1, await log());
  check('the phone was asked in the tap itself', await log() === 'asked,subscribed', await log()); await P.shot('care-bell.png', SHOTS);
  await A.care({ news: were.map((x) => ({ ...x, by: x.by && 'سارا' })) }); await says('careNews', 'برق'); await P.shot('phone-care.png', SHOTS); await A.care({ news: [] });          // the guide's picture
  const one = (await given(A))[0], mine = await P.js(`JSON.parse(localStorage.getItem('kashi-bell'))`);
  check('the box got the subscription, this phone\'s key, and what the TV is called here', one.endpoint.endsWith('/1') && one.d === mine.d && one.pub === mine.pub && one.name === 'مامان‌بزرگ' && one.tv === 'abababab' && one.sub === `http://care.localhost:${PORT}` && one.lang === 'fa' && Object.keys((await A.care()).push).length === 1, JSON.stringify({ ...one, d: '', pub: '' }));
  await anew(); await sleep(3500); check('opened again, all is as it was: nothing is given twice and nothing asked', (await given(A)).length === 1 && !await log(), await log());

  // ---- it is given again by itself
  const again = async (what, f, looks) => { const n = (await given(A)).length; await f(); const r = await until(async () => { const g = await given(A); return g.length > n && g; }, 12);
    // and the phone has kept what it gave: loaded anew before that it would give it once more, whatever the reason
    const kept = r && await P.sees(`way.box.bell?.startsWith(${JSON.stringify(r.at(-1).endpoint + ' ')}) && way.box.bell.endsWith(${JSON.stringify(' ' + r.at(-1).name)}) && way.box.bell.includes(${JSON.stringify(` ${r.at(-1).lang}`)})`);
    check(what, kept && r.length === n + 1 && looks(r.at(-1)) && !(await log()).includes('asked') && await toPage() && await isOn(true), JSON.stringify({ ...r?.at(-1), d: '', pub: '' })); };
  await again('called otherwise on this phone, the TV is told', () => P.js(`way.rename('${A.print}', 'خانه‌ی مامان‌بزرگ')`), (g) => g.name === 'خانه‌ی مامان‌بزرگ');
  await again('so it is when the phone speaks English from now on', async () => { await P.js(`localStorage.setItem('kashi-lang', 'en')`); await anew(); }, (g) => g.lang === 'en'); await P.shot('care-bell-en.png', SHOTS);
  check('all of the page is English then', !/[\u0600-\u06ff]/.test((await P.js(`$('carePage').innerText`)).replace(/صدرا/g, '')), await P.js(`$('carePage').innerText`));
  await again('and back', async () => { await P.js(`localStorage.setItem('kashi-lang', 'fa')`); await anew(); }, (g) => g.lang === 'fa');
  await again('a subscription that the browser gave up is made anew', async () => { await P.js(`fake.set('sub', null)`); await anew(); }, (g) => g.endpoint.endsWith('/2') && g.pub === mine.pub);
  await again('one that the box has lost is given again', async () => { await A.care({ forget: true }); await anew(); }, (g) => g.endpoint.endsWith('/2'));
  await again('and one made with a key this phone has no more is another', async () => { await P.js(`localStorage.removeItem('kashi-bell')`); await anew(); }, (g) => g.endpoint.endsWith('/3') && g.pub !== mine.pub);

  // ---- two TVs, one subscription
  await onB(); check('another TV has a switch of its own', await isOn(false)); await tap(); await isOn(true);
  const two = (await given(B)).at(-1), its = (await given(A)).at(-1); check('and is given the same subscription and key', two?.endpoint === its.endpoint && two.pub === its.pub && two.d === its.d && two.name === 'خاله' && two.tv === 'cdcdcdcd', two?.name); check('no box, key or address of this stands in an address or on the page', !heard.some((u) => u.includes(two.d) || u.includes('fcm') || u.includes(two.auth)) && await P.js(`![${JSON.stringify(two.d)}, ${JSON.stringify(two.pub)}, 'fcm.googleapis'].some((s) => document.body.innerHTML.includes(s) || location.href.includes(s))`));

  // ---- off, and a TV that is taken off the phone
  await P.js(`fake.set('log', [])`); await tap(); check('turned off, the box is told, and the subscription stays for the other TV', await isOn(false) && !Object.keys((await B.care()).push).length && !(await log()).includes('unsubscribed'), await log());
  await tap(); await isOn(true); const told = (await given(B)).length;
  await P.js(`removeTv(way.tvs.find((b) => b.print === '${A.print}'))`); check('a TV that is taken off the phone is told to be quiet, though another is open', await until(async () => !Object.keys((await A.care()).push).length) && (await given(A)).at(-1).endpoint === '' && !(await log()).includes('unsubscribed'), await log());
  await P.js(`if (removeTv(way.box)) goOver()`); check('so is the open one, and with the last of them the subscription ends', await until(async () => !Object.keys((await B.care()).push).length) && (await given(B)).length === told + 1 && await P.sees(`(fake.get('log') || []).join().endsWith('unsubscribed')`), await log());
  }

  if (runs(3)) {
  // ---- the service worker, for real: a push comes, and is tapped
  await toPage(); await isOn(false); await tap(); await isOn(true); await onB(); await isOn(false); await tap(); await isOn(true);
  const targets = () => fetch(`http://127.0.0.1:${DEBUG}/json/list`).then((r) => r.json());
  const wire = async (f) => { const t = await until(async () => (await targets()).find(f)), ws = new WebSocket(t.webSocketDebuggerUrl), wait = new Map(), events = []; await new Promise((r) => { ws.onopen = r; }); let id = 0; ws.onmessage = (m) => { const d = JSON.parse(m.data); if (d.id) wait.get(d.id)(d.result); else events.push(d); };
    const cdp = (method, params = {}) => new Promise((r) => { wait.set(++id, r); ws.send(JSON.stringify({ id, method, params })); }); return { events, cdp, js: async (e) => (await cdp('Runtime.evaluate', { expression: e, awaitPromise: true, returnByValue: true })).result?.value }; };
  const T = await wire((t) => t.type === 'page' && t.url.startsWith(APP)), W = await wire((t) => t.type === 'service_worker' && t.url.startsWith(APP)); await T.cdp('ServiceWorker.enable');
  const reg = await until(() => T.events.flatMap((e) => e.params?.registrations || []).find((r) => r.scopeURL === APP));
  // headless Chrome shows none: what the worker wants to show is looked at; and nobody here can tap one with a hand
  await W.js(`self.shown = []; self.opened = []; registration.showNotification = async (title, o) => { shown.push({ title, ...o }); }; clients.openWindow = async (u) => { opened.push(u); }; WindowClient.prototype.focus = async function () { opened.push('focus'); return this; }; 1`);
  const push = async (data) => { await W.js('shown.length = 0'); await T.cdp('ServiceWorker.deliverPushMessage', { origin: HOST, registrationId: reg.registrationId, data }); return until(() => W.js('shown.length && shown[0]'), 12); };
  const came = await push(JSON.stringify({ v: 1, tv: 'abababab', title: 'خانه‌ی مامان‌بزرگ', body: 'از ساعت ۲۱:۴۰ خبری ازش نیست.', tag: 'gone' })); check('a push is shown as the box wrote it', came?.title === 'خانه‌ی مامان‌بزرگ' && came.body.startsWith('از ساعت ۲۱:۴۰') && came.tag === 'gone' && came.data.tv === 'abababab' && came.icon === 'icon-192.png', JSON.stringify(came));
  for (const [what, data] of [['one that is no JSON', 'not json'], ['an empty one', ''], ['one that is something else', '[1]'], ['one with nothing in it', 'null']]) { const n = await push(data); check(`${what} still shows a sentence, in both languages`, n?.title === 'تلویزیون · TV' && n.body.includes('برنامه را باز کن') && n.body.includes('Open the app') && n.tag, JSON.stringify(n)); }
  const long = await push(JSON.stringify({ v: 1, tv: '../../x', title: 'ت'.repeat(500), body: '<b>' + 'x'.repeat(3000), tag: 7 })); check('what is too long is cut, and what is no TV leads nowhere', long?.title.length === 80 && long.body.length === 300 && long.data.tv === '' && long.tag === 'kashi', JSON.stringify(long)?.slice(0, 200));
  for (const [tag, what] of [['kashi-abababab-call', 'call'], ['kashi-abababab-seen', 'seen'], ['kashi-abababab-missed-12345', 'missed'], ['kashi-abababab-dark', ''], ['callous', '']]) { const n = await push(JSON.stringify({ v: 1, tv: 'abababab', title: 'x', body: 'y', tag })); check(`what ${tag} is about is kept for the tap`, n?.tag === tag && n.data.what === what, JSON.stringify(n)); }
  const hit = (tv, what = '') => W.js(`opened.length = 0; dispatchEvent(Object.assign(new ExtendableEvent('notificationclick'), { notification: { data: { tv: '${tv}', what: '${what}' }, close() { opened.push('closed'); } } })); 1`);
  await P.js(`go('home')`); await hit('abababab'); check('a tap on it brings the app to that TV and its page', await P.sees(`token === '${A.token}' && tab === 'carePage' && !moving`) && (await W.js('opened.join()')) === 'closed,focus', await P.js(`tab + ' ' + way.box.name`));
  for (const [what, page] of [['call', 'home'], ['seen', 'sayPage'], ['missed', 'sayPage'], ['constructor', 'carePage']]) { await hit('abababab', what); check(`one about ${what} leads to ${page}`, await P.sees(`tab === '${page}' && !moving`), await P.js('tab')); }
  await hit('00000000'); await sleep(400); check('of a TV that is not on this phone it opens the app, and no more', await P.js(`token === '${A.token}' && tab === 'carePage'`));
  await P.js(`way.bell.wonders()`); const before = (await given(A)).length; await P.js(`fake.set('sub', null)`); await W.js(`dispatchEvent(new ExtendableEvent('pushsubscriptionchange')); 1`); check('a subscription that changes while the app is open is given again at once', await until(async () => (await given(A)).length > before, 12) && (await given(A)).at(-1).endpoint.endsWith('/2'), (await given(A)).at(-1).endpoint.slice(-3)); await isOn(true);
  await W.js(`shown.length = 0; clients.matchAll = async () => []; 1`); await W.js(`dispatchEvent(new ExtendableEvent('pushsubscriptionchange')); 1`); check('and with the app closed the phone is told to open it once', await until(() => W.js(`shown.length && shown[0].body.includes('یک بار برنامه را باز کن') && shown[0].body.includes('Open the app once')`)));
  await hit('cdcdcdcd'); check('with the app closed a tap opens it with that TV in the address', await until(async () => (await W.js('opened.join()')) === `closed,${APP}#care=cdcdcdcd`), await W.js('opened.join()'));
  await hit('cdcdcdcd', 'call'); check('and what it is about', await until(async () => (await W.js('opened.join()')) === `closed,${APP}#care=cdcdcdcd&call`), await W.js('opened.join()'));
  await P.close(); P = await phone('care', { at: '#care=cdcdcdcd&seen' }); check('which leads there', await P.sees(`typeof way !== 'undefined' && token === '${B.token}' && state && tab === 'sayPage' && !moving && !location.hash`, 12), await P.js(`location.hash + ' ' + tab`));
  await P.close(); P = await phone('care', { at: '#care=cdcdcdcd' }); check('which leads to that TV\'s page, and is gone from the address', await P.sees(`typeof way !== 'undefined' && token === '${B.token}' && state && tab === 'carePage' && !moving && !location.hash`, 12), await P.js(`location.hash + ' ' + tab`));

  // ---- a start anew, seen from the app
  await B.care({ leave: 300, down: 5000 }); await P.sees('cared'); await P.press('#careRestart'); await until(async () => (await B.care()).gone); await P.sees('misses >= 2', 12);
  check('the page waits by itself, and no other screen comes', await P.js(`!$('careStart').hidden && $('lost').hidden && !$('app').hidden`)); await P.js(`go('home'); refresh()`); check('from another page it is said why the TV is gone', await says('lostWhy', 'باکس دارد از نو روشن می‌شود', P, 12), await text('lostWhy'));
  check('and when it is back that is said, wherever one is', await P.sees(`$('lost').hidden && !starting && $('toast').textContent === 'باکس برگشت.'`, 20), await text('toast'));

  await P.close();

  // ---- phones that cannot, or may not
  const no = async (name, before, part, shot) => { const D = await phone(name, { before }); await D.sees(`state && !$('app').hidden`); await toPage(D); check(`${name}: one sentence instead of the switch, that says what helps`, await says('careHowText', part, D) && await D.js(`$('careBellRow').hidden && $('careWatch').hidden && $('careApp').hidden`), await text('careHowText', D)); await D.shot(shot, SHOTS); return D; };
  await (await no('safari', `delete window.PushManager; Object.defineProperty(navigator, 'standalone', { value: false });`, 'Add to Home Screen', 'care-safari.png')).close(); await (await no('old-iphone', `delete window.PushManager; Object.defineProperty(navigator, 'standalone', { value: true });`, '۱۶٫۴', 'care-old-iphone.png')).close();
  await (await no('no-push', `delete window.PushManager;`, 'Chrome', 'care-no-push.png')).close(); await (await no('shut-iphone', `Object.defineProperty(navigator, 'standalone', { value: true }); fake.set('permission', 'denied');`, 'Allow Notifications', 'care-shut-iphone.png')).close();
  const D = await phone('denied', { before: `if (!fake.get('answer')) fake.set('answer', 'denied');` }); await D.sees(`state && !$('app').hidden`); await toPage(D); await isOn(false, D); await tap(D); check('who says no is told where to allow it again', await says('careHowText', 'Notifications', D) && await D.js(`$('careBellRow').hidden && !way.box.bell`), await text('careHowText', D)); await D.shot('care-denied.png', SHOTS);
  await D.js(`fake.set('permission', 'granted')`); check('and allowed there, the switch is back', await D.sees(`!$('careBellRow').hidden && $('careHow').hidden`, 5)); await D.close();

  // ---- out of reach: since when, and that the phone hears of it
  const gone = (name) => kept(name, { tvs: [{ ...kept().tvs[0], away: `http://${name}.localhost:${PORT}/relay/x/`, bell: 'something' }] }), shut = `fake.set('shut', ['${A.print}']); fake.set('permission', 'granted');`;
  const L = await phone('gone', { before: shut, tvs: gone('gone') }); check('the lost screen says since when, and that a news comes', await says('lostWhy', 'خبری ازش نیست', L, 15) && await L.js(`$('lostWhy').textContent.includes(clockOf(Date.now() - ${3 * HOUR}).slice(0, 3)) && $('lostWhy').textContent.includes('به این گوشی خبر می‌دهد')`), await text('lostWhy', L)); await L.shot('care-lost.png', SHOTS);
  await L.js(`location.hash = '#care=abababab'`); check('a news of a TV out of reach leads to that screen', await L.sees(`!location.hash && !$('lost').hidden && $('app').hidden`)); since = 5 * MINUTE; check('in the first ten minutes no news is promised', await L.sees(`$('lostWhy').textContent.includes('خبری ازش نیست') && !$('lostWhy').textContent.includes('خبر می‌دهد')`, 12), await text('lostWhy', L));
  since = 0; check('a relay that does not say it leaves it out', await L.sees(`$('lostWhy').textContent === 'باکس خاموش است یا اینترنت ندارد.'`, 12), await text('lostWhy', L));
  over = 'over'; check('a relay whose time is over says so, and that home goes on', await L.sees(`$('lostWhy').textContent.startsWith('اشتراک رله‌ی این تلویزیون تمام شده') && $('lostWhy').textContent.includes('در خانه مثل قبل')`, 12), await text('lostWhy', L)); await L.shot('care-over.png', SHOTS);
  over = 'off'; check('or that its owner closed it', await L.sees(`$('lostWhy').textContent.startsWith('صاحب رله آن را')`, 12), await text('lostWhy', L)); over = ''; check('and nothing of that when it is renewed', await L.sees(`$('lostWhy').textContent.startsWith('باکس خاموش است')`, 12), await text('lostWhy', L));
  since = 2 * DAY + 3 * HOUR; await L.close();
  const G = await phone('gone-en', { before: shut, lang: 'en', w: 320, h: 568, tvs: gone('gone-en') }); check('in English, and days ago', await says('lostWhy', 'Nothing heard from it since', G, 15) && await says('lostWhy', 'this phone is told', G) && !/[\u0600-\u06ff]/.test(await text('lostWhy', G)), await text('lostWhy', G)); check('and it fits a small phone', await G.js(`$('lost').scrollWidth <= innerWidth`)); await G.shot('care-lost-en.png', SHOTS);
  }
}

(async () => {
  chrome = await browser(DEBUG, null);
  if (runs(1)) { await byTheBox(); }
  if (!PART || PART > 1) await byTheApp();
})().catch((e) => check('all of it was gone through', false, e.stack)).finally(() => done('Looked after from afar', () => { chrome?.close(); web?.close(); for (const k of kids) k.kill(); }));
