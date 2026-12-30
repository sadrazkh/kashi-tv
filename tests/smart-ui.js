'use strict';
// The pages of the smart TVs (smart/app) in a real Chrome, driven as a remote and a phone drive them, with the real parts beside
// them and a pretended picture.
//   node tests/smart-ui.js [folder for pictures]
const fs = require('fs'), http = require('http'), path = require('path');
const { port, browser, check, done, sleep } = require('./chrome.js');
const root = path.join(__dirname, '..'), pictures = process.argv[2] ? path.resolve(process.argv[2]) : '';
if (pictures) fs.mkdirSync(pictures, { recursive: true });

const NAMED = [['IRIB3.ir', 'IRIB TV3', 'شبکه سه', 'IR', 'fas', 'general'], ['IRIBKhabar.ir', 'IRINN', 'شبکه خبر', 'IR', 'fas', 'news'], ['BBCPersian.uk', 'BBC Persian', 'بی‌بی‌سی فارسی', 'UK', 'fas', 'news'],
  ['TRTSpor.tr', 'TRT Spor', '', 'TR', 'tur', 'sports'], ['DW.de', 'DW English', '', 'DE', 'eng', 'news'], ['PersianaCinema.fr', 'Persiana Cinema', 'پرشیانا سینما', 'FR', 'fas', 'movies']];
const channels = [...NAMED, ...Array.from({ length: 500 }, (_, i) => [`Some${i}.us`, `Some Channel ${i}`, '', 'US', 'eng', 'general'])]
  .map((c, i) => [...c, NAMED.length > i ? 9 : 0, [['https://example.com/a.m3u8', '1080p', '', ''], ['https://example.com/b.m3u8', '720p', '', '']]]);
// the build's terms (tools/smart.js) are what a search goes by; here the plain names do
const plain = (s) => s.toLowerCase().replace(/[^a-z0-9\u0621-\u06cc]/g, '');
const terms = channels.flatMap((c, i) => [...new Set([c[1], c[2]].filter(Boolean).flatMap((n) => [plain(n), ...n.split(/[\s\u200c]+/).map(plain)]))].filter(Boolean).map((k) => [k, 1, [i]]));
const made = {
  '/version.js': `window.Kashi = window.Kashi || {}; Kashi.version = '1.2.3'; Kashi.parts = { live: '0.25.0' };`,
  '/channels.js': `Kashi.channels = ${JSON.stringify({ v: 1, live: 'v0.25.0', channels, terms })};`
};
const TYPES = { html: 'text/html', js: 'text/javascript', css: 'text/css', ttf: 'font/ttf', png: 'image/png', webp: 'image/webp' };
const server = http.createServer((req, res) => {
  const name = new URL(req.url, 'http://x').pathname, file = name.startsWith('/remote/') ? path.join(root, 'web', name) : path.join(root, 'smart/app', name === '/' ? 'index.html' : name);
  const body = made[name] || (fs.existsSync(file) && fs.statSync(file).isFile() ? fs.readFileSync(file) : null);
  res.writeHead(body ? 200 : 404, { 'Content-Type': (TYPES[file.split('.').pop()] || 'text/plain') + '; charset=utf-8', 'Cache-Control': 'no-store' }); res.end(body || '');
});

/** The picture is pretended: it says what it is told to, and a film of two hours goes on by the clock. */
const PICTURE = `(() => { const K = Kashi; window.shows = null;
  K.platform.video = (host) => { let say = () => {}, at = 0, from = 0, going = false; const now = () => at + (going ? Date.now() - from : 0);
    const face = document.createElement('div'); face.style.cssText = 'position:absolute;left:0;top:0;width:100%;height:100%;background:linear-gradient(135deg,#355c7d,#c06c84)'; host.appendChild(face);
    const v = window.shows = { url: '', play(url, o) { v.url = url; at = (o || {}).start || 0; setTimeout(() => v.say('playing'), 30); },
      say(s) { if (s === 'playing') { from = Date.now(); going = true; } say(s); }, pause() { at = now(); going = false; }, resume() { from = Date.now(); going = true; }, stop() {}, seek(ms) { at = ms; from = Date.now(); },
      at: now, length: () => /film/.test(v.url) ? 7200000 : 0, onstate(f) { say = f; }, destroy() { face.remove(); } };
    return v; };
  K.platform.exit = () => { window.left = true; };
  K.platform.openLink = (url) => { window.opened = url; return Promise.resolve(); };
  K.platform.open = (pkg) => pkg === 'youtube' ? (window.opened = pkg, Promise.resolve()) : Promise.reject(new Error('none')); })(); 1`;

/** What is painted over the whole of the picture, or under it: its host and all it is in, and each thing that lies on its middle and is as large as the page. */
const PAINTED = `(() => { const host = document.getElementById('screen'), all = [];
  for (let e = host; e; e = e.parentElement) all.push(e);
  for (const e of document.querySelectorAll('#stage, #stage *, #layers *')) { const r = e.getBoundingClientRect(); if (r.width >= innerWidth * .9 && r.height >= innerHeight * .9) all.push(e); }
  return all.filter((e) => { const s = getComputedStyle(e); return !/^(transparent|rgba\\(\\d+, \\d+, \\d+, 0\\))$/.test(s.backgroundColor) || s.backgroundImage !== 'none'; }).map((e) => e.tagName + '#' + e.id + '.' + e.className).join(' '); })()`;

(async () => {
  await new Promise((r) => server.listen(port(8561), '127.0.0.1', r));
  const chrome = await browser(port(9561), pictures), url = `http://127.0.0.1:${port(8561)}/`;
  const tv = await chrome.page(1920, 1080, 1, false, url);
  const press = async (...names) => { for (const n of names) { await tv.js(`Kashi.ui.key(${JSON.stringify(n)})`); await sleep(25); } };
  const TOP = `(document.querySelector('#layers > :last-child') || document.querySelector('#stage'))`;
  const on = () => tv.js(`${TOP}.querySelector('.f.on')?.textContent || ''`);
  const at = (name) => tv.js(`${TOP}.querySelector('.f.on')?.name === ${JSON.stringify(name)}`);
  const where = () => tv.js('Kashi.ui.screen()'), sees = (text) => tv.sees(`document.body.innerText.includes(${JSON.stringify(text)})`, 3), all = () => tv.js('document.body.innerText');
  const title = () => tv.js(`document.querySelector('.headline h1').textContent`);
  try {
    await tv.js(PICTURE);
    check('it begins at home, right to left', await where() === 'home' && await tv.js('document.documentElement.dir') === 'rtl');
    check('five tiles and two of its own', await tv.js(`document.querySelectorAll('.tile').length`) === 7);
    check('OK would open the live TV', /کاشی لایو/.test(await on()), await on());
    await sleep(300); await tv.shot('smart-home.png');
    await press('left'); check('left goes to the second tile in Persian', /یوتیوب/.test(await on()), await on());
    await press('ok'); check('its app is opened', await tv.js('window.opened') === 'youtube');
    await press('down', 'down', 'down'); check('down comes to the row of its own', /همه‌ی برنامه‌ها|کنترل با گوشی/.test(await on()), await on());

    // every look has a layout of its own, and all of it can be reached
    for (let t = 1; t <= 9; t++) {
      await tv.js(`Kashi.store.set('theme', ${t})`); await sleep(pictures ? 350 : 60);
      await tv.shot(`smart-look-${t}.png`);
      const reached = await tv.js(`(() => { const all = [...document.querySelectorAll('#stage .f')], seen = new Set(), ways = ['left', 'right', 'up', 'down'], cur = () => document.querySelector('#stage .f.on');
        const walk = (n) => { for (const w of ways) { Kashi.ui.key(w); if (!seen.has(cur())) { seen.add(cur()); walk(n + 1); } Kashi.ui.key({ left: 'right', right: 'left', up: 'down', down: 'up' }[w]); } };
        seen.add(cur()); for (let i = 0; i < 4; i++) walk(0); return seen.size + '/' + all.length; })()`);
      check(`look ${t}: every place is reached`, reached === '7/7', reached);
      check(`look ${t}: nothing runs out of the page`, await tv.js(`[...document.querySelectorAll('#stage .f')].every((e) => { const r = e.getBoundingClientRect(); return r.left >= 0 && r.top >= 0 && r.right <= innerWidth && r.bottom <= innerHeight; })`));
    }

    await press('home'); await tv.js(`Kashi.ui.go('live')`);
    check('the channels come', await tv.sees(`document.querySelector('.channel')`, 4), await all());
    check('only what is seen is in the page', await tv.js(`document.querySelectorAll('.channel').length`) < 20 && await tv.js(`Kashi.catalog.list('', '').length`) === channels.length, await tv.js(`Kashi.catalog.list('', '').length`));
    await tv.shot('smart-live.png');
    await press('down', 'yellow'); const liked = await tv.js(`document.querySelector('.channel.here').innerText`);
    check('yellow keeps a favourite', (await tv.js(`Kashi.store.get('favourites', []).length`)) === 1 && /★/.test(liked), liked);
    await press('up', 'up'); check('up leaves the list for the search', await at('search'), await on());
    await press('ok'); check('the keyboard is there, and a phone is told', (await tv.js('Kashi.ui.field()'))?.text === '');
    await tv.shot('smart-keyboard.png');
    await tv.js(`for (const c of 'خبر') [...document.querySelectorAll('.keyb')].find((k) => k.textContent === c).onok()`);
    check('what is written is looked for', await tv.sees(`document.querySelector('.headline h1').textContent.includes('خبر') && [...document.querySelectorAll('.channel')].some((c) => c.innerText.includes('شبکه خبر'))`, 4), await all());
    await tv.shot('smart-search.png');
    await tv.js(`Kashi.ui.text('BBC')`); check('a phone writes in the same place', await tv.js('Kashi.ui.field().text') === 'BBC');
    check('and that is looked for too', await tv.sees(`document.querySelector('.channel')?.innerText.includes('بی‌بی‌سی')`, 4), await all());
    await press('enter'); check('Enter goes to the results', await tv.js('Kashi.ui.field()') === null && await at('channels'), await on());
    await press('back'); check('Back lets go of the search first', await where() === 'live' && !(await title()).includes('BBC'));
    await press('right'); check('the groups are beside it', await at('groups'), await on());
    await press('down', 'ok'); check('a group is chosen', await tv.sees(`document.querySelector('.headline h1').textContent === 'علاقه‌مندی‌ها' && document.querySelectorAll('.channel').length === 1`, 3), await all());
    await press('right'); await tv.js(`for (let i = 0; i < 40; i++) Kashi.ui.key('down'); Kashi.ui.key('ok')`);
    check('the countries have a list of their own', await sees('برگشت به دسته‌ها') && await sees('ترکیه'), await all()); await tv.shot('smart-countries.png');
    await press('ok'); await tv.js(`for (let i = 0; i < 40 && document.querySelector('#stage .f.on').at() > 0; i++) Kashi.ui.key('up'); Kashi.ui.key('ok')`);

    await tv.sees(`document.querySelectorAll('.channel').length > 5`, 3); await press('down', 'ok');
    check('a channel opens the player', await tv.sees(`Kashi.ui.screen() === 'player' && Kashi.watch.now().state === 'playing'`, 3), await all());
    check('the picture is seen through the page', await tv.js(`getComputedStyle(document.getElementById('stage')).backgroundColor`) === 'rgba(0, 0, 0, 0)');
    const was = await tv.js('Kashi.watch.now().title'); await sleep(100); await tv.shot('smart-player.png');
    check('its name is over the picture', (await tv.js(`document.querySelector('.over h1').textContent`)) === was, was);
    // a Samsung's picture is behind the page: whatever is painted there hides it
    for (const t of [1, 5, 8, 9]) {
      await tv.js(`document.documentElement.classList.add('video-under'); Kashi.store.set('theme', ${t})`);
      const painted = await tv.js(PAINTED); check(`look ${t}: nothing is painted before a picture behind the page`, painted === '', painted);
    }
    await tv.js(`document.documentElement.classList.remove('video-under')`);
    await press('up'); check('up is the next channel', await tv.sees(`Kashi.watch.now().title !== ${JSON.stringify(was)}`, 2));
    await press('down'); check('and down the one before', await tv.sees(`Kashi.watch.now().title === ${JSON.stringify(was)}`, 2));
    await press('ok'); check('OK shows the buttons', await tv.js(`!document.querySelector('.buttons').hidden && !!document.querySelector('.buttons .on')`)); await sleep(300); await tv.shot('smart-buttons.png');
    await press('left', 'ok'); check('another source', await tv.sees(`Kashi.watch.now().source === 2`, 2), await tv.js('Kashi.watch.now().source'));
    await press('back'); check('Back puts the buttons away', await where() === 'player'); await press('back');
    check('and then goes back to the list, on that channel', await where() === 'live' && await tv.js('Kashi.watch.now()') === null && await tv.sees(`document.querySelector('.channel.here')?.innerText.includes(${JSON.stringify(was)})`, 2), await all());
    await press('home'); check('home', await where() === 'home');

    await tv.js(`Kashi.store.set('films', [{ id: 'f1', title: 'عروسی خوبان', url: 'https://example.com/film.mp4', at: 1500000, length: 7200000 }, { id: 'f2', title: 'Big Buck Bunny', url: 'https://example.com/film2.mp4', at: 0 }])`);
    await tv.js(`Kashi.ui.go('films')`); await tv.shot('smart-films.png');
    await press('ok'); check('it asks from where', await sees('ادامه') && await sees('از اول')); await tv.shot('smart-question.png');
    await press('ok'); check('and goes on from there', await tv.sees(`Kashi.watch.now()?.at >= 1500000`, 3));
    await press('right', 'right'); check('right is ahead in a film', await tv.sees(`Kashi.watch.now().at >= 1520000`, 2)); await sleep(1100); await tv.shot('smart-film.png');
    await press('ok'); check('OK holds it', await tv.js('Kashi.watch.now().state') === 'paused'); await press('ok');
    await tv.js(`Kashi.ui.message({ from: 'سارا', text: 'شام حاضر است' }).then(() => { window.seen = true; }), 1`); await tv.shot('smart-message.png');
    check('a message lies over the film', await sees('شام حاضر است') && await sees('پیام از سارا'));
    await press('left', 'ok'); check('and is told as seen, with the film still on', await tv.sees('window.seen === true', 2) && await where() === 'player');
    await press('stop'); check('stop leaves the film', await where() === 'films', await where()); await press('home');

    await tv.js(`Kashi.away.homes = () => ['http://192.168.1.5:8765/b/0123456789abcdef0123456789abcdef/']; Kashi.away.address = () => 'https://tv.example.com/b/0123456789abcdef0123456789abcdef/'; Kashi.ui.go('phone')`);
    const code = await tv.js('Kashi.box.code()'); await sleep(200); await tv.shot('smart-phone.png');
    check('the phone page has the code and the square', (await tv.js(`document.querySelector('.code').textContent`)).replace(/[۰-۹]/g, (d) => d.charCodeAt(0) & 15).replace(/\D/g, '') === code && await tv.js(`document.querySelector('.square canvas').width > 300`));
    check('its square is a whole QR code', await tv.js(`(() => { const m = Kashi.qr(Kashi.away.homes()[0] + '#' + ${JSON.stringify(code)}); return m.length % 4 === 1 && m.every((r) => r.length === m.length) && m[0].slice(0, 7).every(Boolean); })()`));
    await tv.js(`Kashi.box.handle({ method: 'POST', path: '/api/pair', query: {}, body: JSON.stringify({ code: ${JSON.stringify(code)}, name: 'گوشی مریم' }) }).then((r) => { window.paired = r.status; }), 1`);
    check('a phone that pairs closes it', await tv.sees(`window.paired === 200 && Kashi.ui.screen() === 'home'`, 3) && await sees('گوشی مریم'), await tv.js('window.paired'));

    await tv.js(`Kashi.ui.go('settings')`); await tv.shot('smart-settings.png');
    await press('ok'); check('English runs the other way', await tv.js(`document.documentElement.dir`) === 'ltr' && await sees('Settings') && await at('language')); await tv.shot('smart-settings-en.png');
    await press('down', 'ok'); check('the looks are shown', await tv.js(`document.querySelectorAll('.look').length`) === 9); await sleep(300); await tv.shot('smart-looks.png');
    await press('back', 'back'); check('Back, and Back again', await where() === 'home', await where());
    await tv.js(`document.getElementById('toast').hidden = true`); await sleep(200); await tv.shot('smart-home-en.png');
    await press('right'); check('right goes to the second tile in English', /YouTube/.test(await on()), await on());
    check('nothing is left in the other language', !/[\u0600-\u06ff]/.test(await tv.js(`document.querySelector('#stage').innerText`)), await tv.js(`document.querySelector('#stage').innerText`));
    await tv.js(`Kashi.ui.go('live')`); await tv.sees(`document.querySelector('.channel')`, 3); await tv.shot('smart-live-en.png'); await press('home');
    await tv.js(`Kashi.ui.go('apps')`); await sleep(200); await tv.shot('smart-apps-en.png');
    check('the apps are there', await sees('YouTube') && await sees('Films'));
    await press('back', 'back'); check('Back at home asks', await sees('Leave Kashi?')); await tv.shot('smart-leave.png');
    await press('ok'); check('to stay is the first answer', !await tv.js('!!window.left') && await tv.js(`document.getElementById('layers').children.length`) === 0);
    await press('back', 'right', 'ok'); check('and the other one leaves', await tv.js('window.left') === true);

    // a keyboard, or the remote itself, comes in by the same way
    await tv.js(`Kashi.ui.go('live'); Kashi.ui.go('home')`); const from = await on();
    await tv.js(`(() => { const e = new KeyboardEvent('keydown', { key: 'ArrowRight', cancelable: true }); Object.defineProperty(e, 'keyCode', { value: 39 }); document.dispatchEvent(e); })()`);
    check('the remote’s arrows come in by the same way', await on() !== from, await on());

    const small = await chrome.page(1280, 720, 1, false, url); await small.js(PICTURE); await small.js(`Kashi.setLang('fa')`); await sleep(300); await small.shot('smart-home-720.png');
    const wide = (p) => p.js(`document.querySelector('.tile').offsetWidth / innerWidth`);
    await tv.js(`Kashi.setLang('fa')`); check('at 720p it is the same page, smaller', Math.abs(await wide(small) - await wide(tv)) < .002, `${await wide(small)} ${await wide(tv)}`);
  } catch (e) { check('the test came to its end', false, e.stack); }
  done('Smart TV pages', () => { chrome.close(); server.close(); server.closeAllConnections(); });
})();
