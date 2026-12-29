'use strict';
// The phone's YouTube page in a real Chrome, with the simulator as the box: node tests/page-youtube.js
// SHOTS: a folder for its pictures, to be looked at. It has ports of its own and runs beside tests/page.js.
// PART: only this part of it (1, 2 or 3), with ports of its own: they can run beside each other. Without it all of them, one after the other.
const { spawn } = require('child_process'), path = require('path');
const { browser, check, done, sleep, until, port } = require('./chrome.js');
const root = path.join(__dirname, '..'), PART = Number(process.env.PART || 0), PORT = port(8815 + PART), DEBUG = port(9411 + PART), runs = (n) => !PART || PART === n, BOX = `http://localhost:${PORT}`, SHOTS = process.env.SHOTS;
const KEY = 'pretend-key-that-works', MEHRI = 'UC' + 'mehri'.padEnd(22, '0'), TRAINS = 'UC' + 'trains'.padEnd(22, '0');
const RESULTS = 'https://www.youtube.com/results?search_query=';

const post = (p, o, t) => fetch(BOX + p, { method: 'POST', headers: t ? { Authorization: 'Bearer ' + t } : {}, body: JSON.stringify(o) }).then(async (r) => ({ status: r.status, ...(await r.json()) }));
const tv = () => fetch(BOX + '/sim/tv').then((r) => r.json()), some = (o) => fetch(BOX + '/sim/tv', { method: 'POST', body: JSON.stringify(o) }), tube = (o) => some({ youtube: o });
const pair = async (name) => { await some({ focus: (await tv()).tiles.length }); return (await post('/api/pair', { code: await until(async () => (await tv()).code), name })).token; };
let sim, chrome;
(async () => {
  sim = spawn(process.execPath, [path.join(root, 'sim/server.js')], { env: { ...process.env, PORT }, stdio: 'inherit' });
  chrome = await browser(DEBUG, null);
  await until(tv);
  const phone = async (name, w = 390, h = 844, before = '') => { const p = await chrome.page(w, h, 2, true, `${BOX}/#k=${await pair(name)}`, before); await p.sees(`document.querySelectorAll('.tile').length === 4`); return Object.assign(p, { snap: (n) => p.shot(n + '.png', SHOTS), text: (id) => p.js(`$('${id}').textContent.trim()`), rows: (id) => p.js(`[...$('${id}').querySelectorAll('.clip b')].map((b) => b.textContent)`) }); };
  const P = await phone('صدرا'), showing = async () => (await tv()).showing, on = (id) => `!$('${id}').hidden`;
  /** The parts of the page, as they can be tapped; and one of them opened. */
  const parts = (p = P) => p.js(`[...$('tubeGroups').children].map((b) => b.textContent)`), part = (name, p = P) => p.js(`[...$('tubeGroups').children].find((b) => b.textContent.startsWith(${JSON.stringify(name)})).click()`);
  const mine = (n) => `$('tubeGroups').querySelectorAll('[data-part^="c:"]').length === ${n}`, media = async () => (await tv()).now, deck = (is) => `$('tubeDeck').classList.contains('on') === ${is}`, tall = () => P.js(`Math.round($('tubeForm').getBoundingClientRect().top + $('youtube').scrollTop)`);

  /** Where the second and the third part begin: a key, and five channels. */
  const begin = async () => { await tube({ key: KEY, channels: [...new Set([...(await tv()).youtube.channels, 'shiraz'])], slow: 100, played: [] }); await P.js(`go('home'); otherTube(); go('youtube')`); await P.sees(`shelved.length > 10 && !tube.busy && tube.key`, 12); };
  /** What is too small for a finger, or stands beside the screen. */
  const fits = (p) => p.js(`(() => { const out = []; for (const n of $('youtube').querySelectorAll('button, input, summary, a')) { if (!n.offsetParent) continue; const r = n.getBoundingClientRect(); if (r.height < 43.5 || r.width < 43.5) out.push('small ' + (n.id || n.className || n.textContent) + ' ' + Math.round(r.width) + 'x' + Math.round(r.height)); if (!n.closest('.faces, .chips') && (r.left < -1 || r.right > innerWidth + 1)) out.push('out ' + (n.id || n.className)); } if ($('youtube').scrollWidth > $('youtube').clientWidth + 1) out.push('wide ' + $('youtube').scrollWidth); return out.join(); })()`);

  if (runs(1)) {
  // ---- the way there, and what is there at once
  await P.press('.tile'); check('the tile of YouTube opens its page, and nothing on the TV', await P.sees(`tab === 'youtube' && $('tubeShelf').querySelectorAll('.clip b').length > 3`) && await showing() === null, await showing());
  const fresh = await P.rows('tubeShelf'); check('what is new on the channels is there, the newest first', fresh[0] === 'کنسرت زنده از تالار فرهنگ' && fresh[1].startsWith('قورمه‌سبزی') && fresh.length > 10, fresh.join(' | '));
  check('with its channel and how long ago', await P.js(`(t => t.includes('آشپزخانه‌ی مهری') && t.includes('۳ ساعت پیش'))($('tubeShelf').querySelectorAll('.clip')[1].textContent)`), await P.js(`$('tubeShelf').querySelectorAll('.clip')[1].textContent`));
  await P.js(`$('tubeShelf').scrollIntoView()`); check('and its picture, by the box', await P.sees(`[...$('tubeShelf').querySelectorAll('.still img')].filter((i) => i.naturalWidth > 0).length >= 3`), await P.js(`JSON.stringify([...$('tubeShelf').querySelectorAll('.still')].slice(0, 6).map((x) => [Math.round(x.getBoundingClientRect().top), x.querySelector('img')?.naturalWidth]))`));
  check('how many they are is over them', await P.text('tubeShelfName') === fresh.length.toLocaleString('fa-IR') + ' ویدیو', await P.text('tubeShelfName')); await P.snap('home-9');
  check('nothing is on: the card says so, and opens YouTube itself', await P.js(`!$('tubeDeck').classList.contains('on') && getComputedStyle($('tubeOn')).visibility === 'hidden' && $('tubeOff').textContent.includes('الان ویدیویی پخش نمی‌شود') && ${on('tubeOpen')}`));
  check('its parts are in one line: what is new, what was watched, and each channel', (await parts()).slice(0, 2).join() === 'تازه‌ها,دیده‌ها' && await P.js(mine(4)) && await P.js(`$('tubeGroups').querySelector('[aria-pressed=true]').textContent === 'تازه‌ها'`), (await parts()).join());
  await part('دیده‌ها'); check('what was watched is one tap away', (await P.rows('tubeShelf')).join() === 'قصه‌ی خاله پیرزن,آش رشته برای بیست نفر');
  await part('آشپزخانه'); check('and so is a channel, with all it has', await P.sees(`$('tubeShelfName').textContent === 'آشپزخانه‌ی مهری' && !$('tubeBusy').textContent && [...$('tubeShelf').querySelectorAll('.words small:not(.when)')].every((x) => x.textContent === 'آشپزخانه‌ی مهری') && $('tubeShelf').querySelectorAll('.clip b').length > 2`), (await P.rows('tubeShelf')).join()); await P.snap('part-9'); await part('تازه‌ها');
  check('how long a video is is not known to every box, and is not made up', await P.js(`[...$('youtube').querySelectorAll('.still em')].every((e) => !e.textContent)`));
  await P.js(`$('tubeMine').scrollIntoView()`); await P.snap('home-9-end'); await P.js(`$('youtube').scrollTop = 0`);

  // ---- most boxes can only look for it on the TV itself, and one chooses there with the arrows
  const shown = (url) => until(async () => await showing() === url), last = async () => (await tv()).youtube.played.at(-1), toasted = (t, p = P) => p.sees(`!$('toast').hidden && $('toast').textContent.includes(${JSON.stringify(t)})`), way = () => P.js(`$('tubeHere').href`);
  const type = (t, p = P) => p.js(`{ $('tubeFind').value = ${JSON.stringify(t)}; $('tubeFind').dispatchEvent(new Event('input', { bubbles: true })); }`), fresh1 = async () => { await some({ key: 'home' }); await P.js(`otherTube(); $('toast').hidden = true; go('home'); go('youtube')`); await P.sees(`tube && !tube.busy`); };
  check('before one looks for something there is only the button for a link one has copied', await P.js(`${on('tubePaste')} && $('tubePaste').getBoundingClientRect().height < 60 && $('tubeHere').offsetParent === null && $('tubeHow').querySelector('.hint').offsetParent === null`)); await P.snap('paste-9'); const listAt = await P.js(`$('tubeGroups').offsetTop`);
  await P.js(`$('tubeFind').focus()`); check('then there is one, under what one writes', await P.js(on('tubeHow')) && (await P.text('tubeHow')).includes('یوتیوب همین گوشی') && await P.js(`$('tubeFind').getBoundingClientRect().bottom <= $('tubeHow').getBoundingClientRect().top && $('tubeHow').getBoundingClientRect().bottom <= $('tubeGroups').getBoundingClientRect().top`), listAt + ' ' + await P.text('tubeHow'));
  check('to YouTube on this phone, which learns nothing of this page', await way() === 'https://www.youtube.com/' && await P.js(`$('tubeHere').target === '_blank' && $('tubeHere').rel === 'noopener noreferrer'`), await way()); await P.snap('how-9');
  await type('مرضیه'); await sleep(500); check('nothing is asked while one writes', (await tv()).youtube.searches === 0 && await showing() === null); check('and that way has the same words', await way() === RESULTS + encodeURIComponent('مرضیه'), await way());
  await P.press('#tubeForm button'); check('then it is looked for on the TV', await shown(RESULTS + encodeURIComponent('مرضیه')), await showing());
  check('and the phone has the arrows, and says what they are for', await P.sees(`tab === 'youtube' && $('hand').contains($('pad'))`) && await toasted('با جهت‌نما')); await P.snap('arrows-9');
  await P.js(`history.back()`); check('back is the page, with the words and the other way', await P.sees(`tab === 'youtube' && $('tubeFind').value === 'مرضیه' && ${on('tubeHow')}`), await P.js(`tab`));
  await some({ key: 'home' }); await P.js(`go('home')`); await P.fill({ yt: 'هایده' }); await P.press('#ytForm button');
  check('and so from the home page', await shown(RESULTS + encodeURIComponent('هایده')) && await P.sees(`tab === 'keys' && !$('yt').value`));
  await fresh1(); await P.js(`{ const a = way.request; way.request = async (p, o) => { if (p === 'link') { await nap(700); way.request = a; } return a(p, o); }; }`); await type('ویگن'); await P.press('#tubeForm button'); await sleep(200); await P.js(`go('home')`);
  check('one who has gone elsewhere meanwhile is left there', await shown(RESULTS + encodeURIComponent('ویگن')) && await toasted('با جهت‌نما') && await P.js(`tab === 'home'`));

  // ---- links
  const ID = 'dQw4w9WgXcQ', W = 'https://www.youtube.com/watch?v=' + ID, leads = (t) => P.js(`JSON.stringify(leadIn(${JSON.stringify(t)}))`), V = JSON.stringify({ video: ID });
  const good = [W, 'http://youtube.com/watch?v=' + ID, 'youtube.com/watch?v=' + ID, 'www.youtube.com/watch?v=' + ID, 'HTTPS://WWW.YouTube.com/watch?v=' + ID, W + '&t=42s&list=PLabcdefghijk', 'https://www.youtube.com/watch?app=desktop&v=' + ID + '#t=5', 'https://m.youtube.com/watch?v=' + ID + '&pp=ygUG2YXYsdi2', 'https://music.youtube.com/watch?v=' + ID + '&si=abc',
    'https://youtu.be/' + ID, 'youtu.be/' + ID + '?si=Zz_1-x&t=9', 'https://www.youtube.com/shorts/' + ID + '?feature=share', 'https://www.youtube.com/live/' + ID + '?si=x', 'https://www.youtube.com/embed/' + ID + '?autoplay=1', 'https://m.youtube.com/shorts/' + ID + '/',
    `قورمه‌سبزی، همان‌طور که مادرم می‌پخت ${W} ببینش`, `ببین:https://youtu.be/${ID}، خیلی خوب است`, `(https://youtu.be/${ID})`, `Look at this: https://youtu.be/${ID}.`, `Night train\nhttps://youtu.be/${ID}?si=x\n\nsent from my phone`, `https://example.com/a https://youtu.be/short https://youtu.be/${ID}`, `  ${W}  `];
  const missed = []; for (const t of good) if (await leads(t) !== V) missed.push(t + ' → ' + await leads(t)); check('each kind of link to a video is one, with words around it too', !missed.length, missed.join(' ; '));
  const none = ['', '   ', 'هایده', 'dQw4w9WgXcQ', 'kurdishfood', 'youtube', 'https://www.youtube.com/', 'https://www.youtube.com/watch', 'https://www.youtube.com/watch?v=', W.slice(0, -1), W + 'x', 'https://youtu.be/' + ID.slice(1), 'https://youtu.be/' + ID + 'Q', 'https://youtu.be/dQw4w9WgX%20Q', 'https://youtu.be/dQw4w9WgX/Q', 'https://www.youtube.com/watch?v=dQw4w9Wg%26cQ', 'https://www.youtube.com/watch?x=' + ID, 'https://www.youtube.com/shorts/', 'https://www.youtube.com/embed/videoseries?list=PLabcdefghijk', 'https://www.youtube.com/feed/subscriptions', 'https://www.youtube.com/channel/UCshort', 'https://youtu.be/%E0%A4%A',
    'https://notyoutube.com/watch?v=' + ID, 'https://my-youtube.com/watch?v=' + ID, 'https://youtube.com.example.com/watch?v=' + ID, 'https://example.com/youtube.com/watch?v=' + ID, 'https://example.com/?u=' + W, 'https://example.com@youtube.com/watch?v=' + ID, 'https://youtubexcom/watch?v=' + ID, 'https://studio.youtube.com/watch?v=' + ID, 'me@youtube.com', '@', '@a b', '@a/../b'];
  const taken = []; for (const t of none) if (await leads(t) !== 'null') taken.push(t + ' → ' + await leads(t)); check('and what is none, or not whole, is none', !taken.length, taken.join(' ; '));
  const others = [['https://www.youtube.com/channel/' + MEHRI + '/videos?x=1', { channel: MEHRI }], ['@trains', { page: '@trains' }], [' @آشپزی ', { page: '@' + encodeURIComponent('آشپزی') }], ['ببین https://www.youtube.com/@trains?si=x', { page: '@trains' }], ['https://m.youtube.com/@' + encodeURIComponent('آشپزی') + '/videos', { page: '@' + encodeURIComponent('آشپزی') }], ['https://www.youtube.com/c/SlowTrains', { page: 'c/SlowTrains' }], ['https://www.youtube.com/user/trains', { page: 'user/trains' }], ['https://www.youtube.com/playlist?list=PLabcdefghijk&si=x', { page: 'playlist?list=PLabcdefghijk' }]];
  const astray = []; for (const [t, to] of others) if (await leads(t) !== JSON.stringify(to)) astray.push(t + ' → ' + await leads(t)); check('channels and playlists are told apart from them', !astray.length, astray.join(' ; '));

  await fresh1(); await tube({ slow: 900, played: [] }); await type(`ببینش ${W}&t=3`); await P.press('#tubeForm button');
  check('a video by its link is on its way at once, with its picture', await P.sees(`tab === 'youtube' && ${deck(true)} && $('tubeTitle').textContent === 'یک ویدیو' && $('tubeNow').textContent.includes('دارد روی تلویزیون می‌آید') && $('tubeStill').querySelector('img')?.naturalWidth > 0`), await P.text('tubeDeck')); await P.snap('link-9');
  check('and plays, though no list has it', await until(async () => await last() === ID) && await showing() === W && await P.sees(`!$('tubeFind').value && $('tubeHere').hidden === !seeking`));
  check('then the TV says what it is called, and its picture stays', await P.sees(`!comes && $('tubeTitle').textContent === 'ویدیوی آن لینک' && $('tubeBy').textContent === 'کانال آن لینک' && $('tubeStill').querySelector('img')?.naturalWidth > 0`, 12), await P.text('tubeDeck'));
  await tube({ slow: 200 }); await fresh1(); await P.js(`go('home')`); await P.fill({ yt: 'https://youtu.be/ghesse-0___?si=x' }); await P.press('#ytForm button');
  check('the one at home takes a link, too, and leads to the page', await until(async () => await last() === 'ghesse-0___') && await P.sees(`tab === 'youtube' && !$('yt').value && $('tubeTitle').textContent === 'قصه‌ی خاله پیرزن'`), await P.text('tubeTitle'));
  // before anything was read, as in an app that was only just opened by what was shared to it
  await some({ key: 'home' }); await P.js(`go('home'); otherTube(); state = null`); check('a shared text plays before the page knows anything', await P.js(`playLink('Night train\\nhttps://m.youtube.com/shorts/trains-0___?x=1')`) === true && await last() === 'trains-0___' && await P.sees(`tab === 'youtube' && tube`), await last());
  check('one without a link does nothing, and says so to who asked', await P.js(`Promise.all([playLink('هایده'), playLink(''), playLink(null), playLink(undefined), playLink('https://example.com/watch?v=${ID}')]).then((a) => a.join())`) === 'false,false,false,false,false' && await last() === 'trains-0___');
  await fresh1(); await tube({ played: [] }); await type('https://youtu.be/short'); await P.press('#tubeForm button'); check('a broken link is no words to look for: it is said, and stays to be put right', await toasted('به ویدیویی نمی‌رسد') && await P.js(`tab === 'youtube' && $('tubeFind').value === 'https://youtu.be/short'`) && await showing() === null && !(await last()));
  await fresh1(); await type(W); await P.js(`{ const a = way.request; way.request = async (p, o) => { if (p !== 'youtube/play') return a(p, o); way.request = a; return new Response('{"error":"این ویدیو پیدا نشد"}', { status: 409 }); }; }`); await P.press('#tubeForm button');
  check('one the TV does not take: it is said, and the link stays to be tried again', await toasted('این ویدیو پیدا نشد') && await P.sees(`!comes && ${deck(false)}`) && await P.js(`$('tubeFind').value === ${JSON.stringify(W)}`) && !(await last()));
  await fresh1(); await type(`https://www.youtube.com/channel/${TRAINS}`); await P.press('#tubeForm button'); check('a channel by its link opens here', await P.sees(`${on('tubeChannel')} && $('channelName').textContent === 'Slow Trains of Europe' && $('tubeChannel').querySelectorAll('.clip b').length === 2`) && await showing() === null && !(await tv()).youtube.channels.includes('trains'), await P.text('channelName')); await P.snap('link-channel-9');
  await fresh1(); await type('@trains'); await P.press('#tubeForm button'); check('by its name it opens on the TV, and nothing is put among one\'s own', await shown('https://www.youtube.com/@trains') && await P.sees(`tab === 'youtube' && $('hand').contains($('pad'))`) && await toasted('با جهت‌نما') && !(await tv()).youtube.channels.includes('trains'), await showing());

  // ---- the link one copied
  const board = (what, p = P) => p.js(`window.reads = 0; Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { readText: async () => { reads++; ${what} } } })`);
  await fresh1(); await tube({ played: [] }); await board(`return 'ببین https://youtu.be/mehri-0____?si=x';`); await P.js(`$('tubeFind').focus()`); await type('مهری'); await P.sees(`!$('tubePaste').hidden`); await P.js(`document.dispatchEvent(new Event('visibilitychange'))`); await sleep(400); check('what one copied is not read by itself', await P.js(`reads === 0`) && await showing() === null);
  await P.press('#tubePaste'); check('one tap plays the link that was copied', await until(async () => await last() === 'mehri-0____') && await P.js(`reads === 1`));
  await fresh1(); await tube({ played: [] }); await P.js(`$('tubeFind').focus()`); await board(`return 'رمز من ۱۲۳۴ است';`); await P.press('#tubePaste'); check('with no link in it that is said, and not what was in it', await toasted('لینک یوتیوب نبود') && !(await P.js(`document.body.textContent`)).includes('رمز من') && await showing() === null && !(await last())); await P.snap('paste-none-9');
  await board(`throw new DOMException('no', 'NotAllowedError');`); await P.press('#tubePaste'); check('a phone that does not allow it: how to do it by hand', await toasted('اجازه نداد') && await showing() === null);
  const N = await phone('بی‌کلیپ‌بورد', 390, 844, `Object.defineProperty(Navigator.prototype, 'clipboard', { configurable: true, get: () => undefined })`); await N.js(`go('youtube')`); await N.sees(`tube`); check('without a clipboard nothing stands there before one looks for something', await N.js(`$('tubeHow').hidden`)); await N.js(`$('tubeFind').focus()`); check('on the page of the home network there is no such button, and the rest is', await N.sees(`${on('tubeHow')} && $('tubePaste').hidden && $('tubeHere').getBoundingClientRect().height > 43`)); await N.snap('how-plain-9'); await N.close();

  // beside the phone's keyboard, which leaves half of it
  await fresh1();
  for (const [w, full, h] of [[390, 844, 480], [390, 844, 540], [320, 568, 320]]) {
    await P.cdp('Emulation.setDeviceMetricsOverride', { width: w, height: full, deviceScaleFactor: 2, mobile: true }); await P.js(`$('tubeFind').blur(); $('youtube').scrollTop = 0; $('tubeFind').focus()`); await sleep(200);
    await P.cdp('Emulation.setDeviceMetricsOverride', { width: w, height: h, screenWidth: w, screenHeight: full, deviceScaleFactor: 2, mobile: true }); const free = `(() => { const top = $('top').getBoundingClientRect().bottom, a = $('tubeForm').getBoundingClientRect(), b = $('tubeHow').getBoundingClientRect(); return document.activeElement === $('tubeFind') && a.top >= top - 1 && b.top >= a.bottom && b.bottom <= innerHeight + 1 && $('strip').offsetParent === null; })()`;
    check(`beside the keyboard of a ${w}×${full} phone, ${h} left, one sees the words and what stands under them`, await P.sees(free), await P.js(`JSON.stringify(['top', 'tubeForm', 'tubeHow'].map((i) => { const r = $(i).getBoundingClientRect(); return [i, r.top, r.bottom]; }))`)); await P.snap(`keyboard-find-${w}-${h}`);
  }
  await P.cdp('Emulation.setDeviceMetricsOverride', { width: 390, height: 844, screenWidth: 390, screenHeight: 844, deviceScaleFactor: 2, mobile: true }); check('and all of it again without it', await P.sees(`!document.documentElement.hasAttribute('data-finding') && $('strip').offsetParent !== null`));

  // ---- the same in English
  for (const [w, h] of [[390, 844], [320, 568]]) {
    const E = await phone('Emma', w, h, `localStorage.setItem('kashi-lang', 'en')`); await E.js(`localStorage.removeItem('kashi-lang'); go('youtube')`); await E.sees(`tube && shelved.length`); await E.js(`$('tubeFind').focus()`);
    check(`in English on ${w} by ${h}`, await E.sees(on('tubeHow')) && /^Or find the video in YouTube on this phone.*Play the link you copied$/s.test(await E.text('tubeHow')) && !await fits(E), await fits(E) + await E.text('tubeHow')); await E.js(`$('tubeForm').scrollIntoView()`); await E.snap('english-how-' + w);
    await E.js(`Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { readText: async () => 'nothing' } })`); await E.press('#tubePaste'); check('and what it says', await E.sees(`$('toast').textContent.startsWith('What you copied has no YouTube link')`), await E.text('toast')); await E.snap('english-none-' + w);
    await E.js(`playLink('https://youtu.be/dQw4w9WgXcQ')`); check('with a video that nobody told of', await E.sees(`tube?.seen[0].title === 'A video' && !comes`, 12), await E.js(`tube?.seen[0].title`));
    await some({ key: 'home' }); await E.js(`seek('rain')`); check('and the arrows', await E.sees(`tab === 'youtube' && $('hand').contains($('pad')) && $('toast').textContent === 'It’s open on the TV. Choose one with the arrows.'`), await E.text('toast')); await E.snap('english-arrows-' + w); await some({ key: 'home' }); await E.close();
  }

  // ---- a box that was given a key by an earlier version
  await fresh1(); await tube({ slow: 200, key: KEY }); await P.js(`$('tubeFind').focus()`); check('where the results come here there is no other way beside them', await until(async () => { await P.js(`void askTube()`); return P.js(`tube?.key && $('tubeHow').hidden`); }));
  check('no answer has the key in it, and the page does not speak of one', !(await P.js(`fetch('api/youtube', { headers: { Authorization: 'Bearer ' + token } }).then((r) => r.text())`)).includes(KEY) && !(await P.js(`document.body.innerHTML`)).includes(KEY) && !(await P.js(`$('youtube').textContent`)).includes('کلید'));
  await P.sees(`$('tubeShelf').querySelector('em.live')`); check('now it is told how long they are, and what is live', await P.js(`$('tubeShelf').querySelector('em').textContent === 'زنده' && /^[۰-۹]+:[۰-۹]+$/.test($('tubeShelf').querySelectorAll('em')[1].textContent)`), await P.js(`$('tubeShelf').querySelectorAll('em')[1].textContent`));
  await P.fill({ tubeLink: 'half a link' }); await P.js(`go('home')`); check('what stands in the field is gone with the page', await P.js(`!$('tubeLink').value`));

  // ---- a search
  await tube({ slow: 900 }); await P.fill({ yt: 'قدیمی' }); await P.press('#ytForm button');
  check('from the home page a search leads to the page', await P.sees(`tab === 'youtube' && ${on('tubeFound')} && $('tubeFound').querySelectorAll('.wait').length === 3`)); await P.snap('search-waits-9');
  check('with what was found', await P.sees(`$('tubeFound').querySelectorAll('.clip b').length === 3`) && await P.text('tubeWords') === 'قدیمی' && await P.js(`$('tubeFind').value === 'قدیمی' && $('tubeMain').hidden`), (await P.rows('tubeFound')).join());
  await tube({ slow: 200 }); await P.fill({ tubeFind: 'شیراز' }); await P.press('#tubeForm button'); check('a channel is found too', await P.sees(`$('foundFaces').children.length === 1 && $('tubeFound').querySelectorAll('.clip b').length === 1`)); await P.sees(`$('tubeFound').querySelector('img')`); await P.snap('search-9');
  await P.press('#foundFaces button'); check('and opens', await P.sees(`${on('tubeChannel')} && $('tubeFound').hidden && $('tubeChannel').querySelectorAll('.clip b').length === 1 && document.activeElement === $('channelName')`)); await P.snap('channel-9');
  await P.press('#channelHold'); check('it is put to one\'s own', await P.sees(`$('channelHold').textContent.startsWith('از کانال‌های من')`) && (await tv()).youtube.channels.includes('shiraz'));
  await P.press('#topBack'); check('back leads to what was found', await P.sees(`${on('tubeFound')} && $('foundFaces').textContent.includes('کانال من')`));
  await P.js(`history.back()`); check('and the phone\'s own back to the page', await P.sees(`${on('tubeMain')} && tab === 'youtube' && !$('tubeFind').value && ${mine(5)}`));
  await P.js(`history.back()`); check('and out of it', await P.sees(`tab === 'home'`)); await P.js(`go('youtube')`);
  await P.fill({ tubeFind: 'zzz' }); await P.press('#tubeForm button'); check('nothing found is said', await P.sees(`$('foundSaid').textContent.startsWith('چیزی پیدا نشد')`)); await P.snap('search-none-9');
  await tube({ spent: true }); await P.fill({ tubeFind: 'باران' }); await P.press('#tubeForm button');
  check('no more searches today: it is said, and the TV can', await P.sees(`$('foundSaid').textContent.includes('امروز تمام شد') && ${on('foundOnTV')} && $('foundAgain').hidden`)); await P.snap('search-spent-9');
  check('or this phone\'s own YouTube, beside it', await P.js(`${on('foundHere')} && $('foundHere').href === ${JSON.stringify(RESULTS + encodeURIComponent('باران'))} && $('foundHere').target === '_blank' && $('foundHere').rel === 'noopener noreferrer' && Math.abs($('foundHere').getBoundingClientRect().top - $('foundOnTV').getBoundingClientRect().top) < 2`), await P.js(`$('foundHere').href`));
  await P.press('#foundOnTV'); check('and does', await until(async () => await showing() === RESULTS + encodeURIComponent('باران')) && await P.sees(`tab === 'youtube' && $('hand').contains($('pad'))`));
  await tube({ spent: false, refused: true }); await P.fill({ tubeFind: 'باران' }); await P.press('#tubeForm button'); check('a key that is refused is not spoken of', await P.sees(`$('foundSaid').textContent === 'نتیجه‌ی این جست‌وجو روی خود تلویزیون می‌آید' && ${on('foundOnTV')} && ${on('foundHere')} && $('foundAgain').hidden`), await P.text('foundSaid')); await tube({ refused: false });
  await tube({ spent: false, out: true }); await P.fill({ tubeFind: 'کویر' }); await P.press('#tubeForm button'); check('no way to YouTube is said, and can be tried again', await P.sees(`$('foundSaid').textContent.includes('نرسید') && ${on('foundAgain')} && $('foundOnTV').hidden && $('foundHere').hidden`));
  await tube({ out: false }); await P.press('#foundAgain'); check('which it is', await P.sees(`$('tubeFound').querySelectorAll('.clip b').length === 1`));
  await tube({ slow: 1500 }); await P.fill({ tubeFind: 'قدیمی' }); await P.press('#tubeForm button'); await sleep(200); await tube({ slow: 100 }); await P.fill({ tubeFind: 'گیلان' }); await P.press('#tubeForm button'); await sleep(2000);
  check('of two searches the last one stays', (await P.rows('tubeFound')).join() === 'پیاده در جنگل‌های گیلان' && await P.text('tubeWords') === 'گیلان');

  }

  if (runs(2)) {
  // ---- a tap plays it
  await begin(); await tube({ slow: 700, played: [] }); await P.js(`$('youtube').scrollTop = 0; document.querySelectorAll('#tubeShelf .clip')[2].click()`);
  check('the row says at once that it is on its way', await P.js(`(b => b.classList.contains('coming') && b.textContent.includes('دارد روی تلویزیون می‌آید'))(document.querySelectorAll('#tubeShelf .clip')[2])`)); await P.snap('plays-9');
  check('and the card has it at once, with its picture', await P.sees(`${deck(true)} && $('tubeTitle').textContent === document.querySelectorAll('#tubeShelf .clip b')[2].textContent && $('tubeNow').textContent.includes('دارد روی تلویزیون می‌آید') && $('tubeToggle').disabled && $('tubeStill').querySelector('img')?.naturalWidth > 0`), await P.text('tubeDeck'));
  const third = await P.js(`document.querySelectorAll('#tubeShelf li')[2].dataset.id`); await P.js(`document.querySelectorAll('#tubeShelf .clip')[2].click()`); await sleep(900); await P.js(`document.querySelectorAll('#tubeShelf .clip')[2].click()`);
  check('the TV plays it, and was told once', await until(async () => (await tv()).now?.pkg === 'yt') && (await tv()).youtube.played.join() === third, (await tv()).youtube.played.join());
  check('then it stands at the top, held and gone on with from the bar, and the row says that it is on', await P.sees(`$('tubeDeck').classList.contains('on') && ${on('nowToggle')} && ${on('stripBack')} && !document.querySelector('.clip.coming') && document.querySelectorAll('#tubeShelf .clip')[2].textContent.includes('روی تلویزیون')`)); await P.snap('on-9');
  check('and it is the first of what was watched', await P.sees(`tube.seen[0].id === ${JSON.stringify(third)}`)); await part('دیده‌ها'); check('there too', await P.js(`$('tubeShelf').querySelector('li').dataset.id === ${JSON.stringify(third)}`)); await part('تازه‌ها');
  await tube({ played: [], slow: 600 }); await P.js(`{ const all = document.querySelectorAll('#tubeShelf .clip'); all[3].click(); all[4].click(); all[5].click(); }`); const last = await P.js(`document.querySelectorAll('#tubeShelf li')[5].dataset.id`);
  check('of three taps the last one stays', await until(async () => (await tv()).youtube.played.at(-1) === last) && await P.sees(`!document.querySelector('.clip.coming')`, 12) && (await tv()).youtube.played.length === 2 && (await showing()).endsWith(last), (await tv()).youtube.played.join());

  // ---- the card of what is on
  await P.sees(`on?.state === 'playing' && !comes`); await tube({ slow: 200, played: [] }); const high = await tall();
  check('the card tells what is on: how far it is, and how long', await P.sees(`${deck(true)} && $('tubeNow').textContent === 'روی تلویزیون' && !$('tubeTime').classList.contains('none') && /^[۰-۹]+:[۰-۹]+$/.test($('tubeLong').textContent) && !$('tubeToggle').disabled`), await P.text('tubeDeck')); await P.snap('deck-9');
  await P.press('#tubeToggle'); check('it is held there with one tap', await until(async () => (await media()).state === 'paused') && await P.sees(`$('tubeNow').textContent === 'نگه داشته شده' && $('tubeToggle').textContent.includes('ادامه')`), await P.text('tubeToggle'));
  await P.js(`$('tubeSlide').value = 60000; $('tubeSlide').onchange()`); check('it goes to another place by the line', await until(async () => (await media()).at === 60000), (await media()).at);
  await P.press('#tubeFwd'); check('ten seconds on', await until(async () => (await media()).at === 70000), (await media()).at); await P.press('#tubeBack'); check('ten back', await until(async () => (await media()).at === 60000), (await media()).at);
  await P.press('#tubeAnew'); check('and to its beginning', await until(async () => (await media()).at === 0), (await media()).at); await P.press('#tubeToggle'); await until(async () => (await media()).state === 'playing');
  const list = await P.js(`shelved.map((v) => v.id)`), here = list.indexOf(last);
  await P.press('#tubeNext'); check('the next one of the list is one tap away', await until(async () => (await tv()).youtube.played.at(-1) === list[here + 1]) && await P.sees(`!comes && on?.title === $('tubeTitle').textContent && onVideo()?.id === ${JSON.stringify(list[here + 1])}`, 12));
  await P.press('#tubePrev'); check('and so is the one before', await until(async () => (await tv()).youtube.played.at(-1) === last) && await P.sees(`!comes && onVideo()?.id === ${JSON.stringify(last)}`, 12));
  await part('دیده‌ها'); await P.press('#tubeNext'); check('of the list it was taken out of, whatever is on the page since', await until(async () => (await tv()).youtube.played.at(-1) === list[here + 1]), (await tv()).youtube.played.join()); await P.sees(`!comes && onVideo()?.id === ${JSON.stringify(list[here + 1])}`, 12);
  await P.js(`watch(shelved.length && fresh[0], fresh)`); check('one that is live has no line of time', await P.sees(`!comes && on?.title === fresh[0].title && $('tubeTime').classList.contains('none') && $('tubePrev').disabled && $('tubeAnew').disabled && !$('tubeToggle').disabled`, 12), await P.text('tubeDeck'));
  await P.press('#tubeWho'); check('its channel is one tap away', await P.sees(`nook === 'c:' + onVideo().channel && $('tubeShelfName').textContent === onVideo().by && !$('tubeBusy').textContent`)); await part('تازه‌ها');
  await some({ media: { pkg: 'yt', title: 'چیزی که از جای دیگر آمد', by: 'یک نفر', state: 'playing', at: 5000, length: 90000, can: ['toggle', 'seek', 'next'] } });
  check('what somebody began on the TV itself is told as well', await P.sees(`$('tubeTitle').textContent === 'چیزی که از جای دیگر آمد' && $('tubeBy').textContent === 'یک نفر' && !$('tubeStill').querySelector('img') && $('tubeWho').disabled && $('tubeStar').disabled && !$('tubeNext').disabled && $('tubePrev').disabled`), await P.text('tubeDeck'));
  await P.js(`go('now')`); check('the sheet of what is on leads here', await P.sees(`!$('large').hidden && ${on('sheetWay')} && $('sheetWay').textContent === 'ویدیوهای دیگر'`)); await P.js(`back()`); await P.sees(`$('large').hidden`);
  await some({ key: 'home' }); check('with nothing on, the card is as tall as it was', await P.sees(deck(false)) && Math.abs(await tall() - high) <= 1, `${high} ${await tall()}`);

  // ---- put by for later
  const star = (n) => P.js(`document.querySelectorAll('#tubeShelf .star')[${n}].click()`), kept = async () => (await tv()).youtube.kept.join();
  await star(1); check('a star puts a video by, and there is a part of them', await until(async () => await kept() === list[1]) && (await parts())[1] === 'بعداً' && await P.js(`document.querySelectorAll('#tubeShelf .star')[1].getAttribute('aria-pressed') === 'true' && document.querySelectorAll('#tubeShelf .star')[0].getAttribute('aria-pressed') === 'false'`), await kept());
  await star(4); await part('بعداً'); check('the last one put by is the first there', await until(async () => await kept() === list[4] + ',' + list[1]) && await P.js(`shelved.map((v) => v.id).join()`) === list[4] + ',' + list[1]); await P.snap('later-9');
  await star(1); check('the same star takes it away', await until(async () => await kept() === list[4]) && (await P.rows('tubeShelf')).length === 1);
  await star(0); check('with the last one the part goes too', await until(async () => await kept() === '') && await P.js(`nook === 'new'`) && !(await parts()).includes('بعداً') && (await P.rows('tubeShelf')).length === list.length);
  await P.press('#tubeOpen'); check('YouTube itself opens from here too', await until(async () => await showing() === 'YouTube')); await some({ key: 'home' });

  // ---- one's channels
  const add = async (l) => { await P.fill({ tubeLink: l }); await P.press('#tubeAdd button'); await P.sees(`!$('tubeAdd').querySelector('button').disabled`); return P.text('tubeLinkSaid'); };
  await tube({ slow: 200 }); check('a channel is added by its name', (await add('@trains')).includes('Slow Trains of Europe') && await P.sees(`${mine(6)} && !$('tubeLink').value`)); check('and what is new on it comes', await P.sees(`$('tubeShelf').textContent.includes('Night train')`, 12));
  // an answer that was asked for before a change, and comes after it
  await P.js(`{ const a = window.fetch; let once = true; window.fetch = async (p, o) => { const r = await a(p, o); if (once && String(p) === 'api/youtube') { once = false; await nap(1500); window.fetch = a; } return r; }; }`);
  const six = (await tv()).youtube.channels; await P.js(`void askTube()`); await sleep(400); await add('@ghesse'); await sleep(1800); check('an answer from before a change does not undo it, and is asked for anew', await P.sees(`${mine(7)} && $('tubeShelf').textContent.includes('قصه‌های شب') && !tubeTurns`, 12)); await tube({ channels: six }); await P.js(`askTube()`);
  check('a Latin name keeps its direction in a Persian page', await P.js(`[...$('tubeGroups').children].find((s) => s.textContent.startsWith('Slow')).dir === 'ltr'`));
  const none = await add('گوگوش'); check('what is no channel is said to be none, and stays to be put right', none.includes('نه لینک یوتیوب است') && await P.js(`$('tubeLink').value === 'گوگوش'`), none);
  const eu = await add('@eu'); check('one that cannot be read tells what would do', eu.includes('youtube.com/channel/') && !eu.includes('کلید'), eu); await P.js(`$('tubeMine').scrollIntoView()`); await P.snap('mine-9');
  await part('Slow'); await P.sees(`${on('tubeDrop')} && $('tubeShelf').textContent.includes('Night train') && !$('tubeBusy').textContent`); await P.snap('drop-9'); await P.press('#tubeDrop'); check('one is taken away', await until(async () => !(await tv()).youtube.channels.includes('trains')));
  check('and its videos with it', await P.sees(`${mine(5)} && nook === 'new' && !$('tubeShelf').textContent.includes('Night train')`));
  check('a stranger\'s name is text and nothing else', await P.js(`(() => { const c = clip({ id: 'x'.repeat(11), title: '<img src=x onerror=alert(1)>', by: '<b>x</b>', at: 0, length: 0 }).node; return !c.querySelector('img') && c.querySelector('b').textContent.startsWith('<img') && !c.querySelector('.when').textContent; })()`));

  }

  if (runs(3)) {
  // ---- a phone with no settings, and a page with nothing on it
  await begin();
  await P.js(`localStorage.setItem('kashi-plain', '1')`); check('with the settings hidden there is no change of the channels', await P.sees(`$('tubeMine').hidden && ${mine(5)}`)); await part('آشپزخانه'); check('nor beside a channel', await P.sees(`$('tubeShelfName').textContent === 'آشپزخانه‌ی مهری' && $('tubeShelf').querySelectorAll('.clip b').length > 1`) && await P.js(`$('tubeDrop').hidden`)); await P.js(`openChannel(tube.channels[0])`); await P.sees(`$('tubeChannel').querySelectorAll('.clip b').length`); check('nor on a channel\'s page', await P.js(`$('channelHold').hidden && $('tubeDeck').hidden`)); await P.press('#topBack'); await part('تازه‌ها');
  const was = (await tv()).youtube.channels; await tube({ channels: [], seen: [], key: '' }); await P.js(`askTube()`); check('an empty page says in one sentence what to do', await P.sees(`$('tubeSaid').textContent === 'بالا بنویس چه می‌خواهی ببینی.' && $('tubeGroups').hidden && $('tubeShelfHead').hidden && $('tubeMine').hidden`)); await P.snap('empty-plain-9');
  await P.js(`localStorage.removeItem('kashi-plain')`); check('and to the one with the settings how to begin', await P.sees(`$('tubeSaid').textContent.includes('لینک یک کانال را پایین بگذار') && ${on('tubeMine')}`)); await P.snap('empty-9');

  // ---- slow, and with no way out
  await tube({ channels: was, had: false, readAt: 0, tried: 0, slow: 3500, seen: ['ghesse-1___'] }); await P.js(`go('home'); otherTube(); go('youtube')`);
  check('while the box reads the channels their places are there', await P.sees(`$('tubeShelf').querySelectorAll('.wait').length === 3 && $('tubeSaid').textContent.includes('دارد تازه‌ها را می‌گیرد')`)); await P.snap('waits-9');
  check('and then they', await P.sees(`$('tubeShelf').querySelectorAll('.clip b').length > 10 && !$('tubeShelf').querySelector('.wait') && !$('tubeSaid').textContent`, 12));
  await tube({ readAt: 0, tried: 0, out: true, slow: 300 }); await P.js(`askTube()`); check('with no way out the old ones stay, and it is said', await P.sees(`$('tubeSaid').textContent.includes('این‌ها مال قبل است') && ${on('tubeAgain')} && $('tubeShelf').querySelectorAll('.clip b').length > 10`, 12)); await P.snap('failed-9');
  await tube({ out: false, tried: 0 }); await P.press('#tubeAgain'); check('and it can be tried again', await P.sees(`!$('tubeSaid').textContent && !$('tubeBusy').textContent && $('tubeAgain').hidden`, 12));
  await P.js(`window.asks = 0; { const a = window.fetch; window.fetch = (p, o) => { if (String(p) === 'api/youtube') asks++; return a(p, o); }; }`); await sleep(3500); check('nothing is asked again while nothing is news', await P.js(`asks === 0`), await P.js(`asks`));
  await tube({ readAt: 0, tried: 0, slow: 6000 }); await P.js(`void askTube()`); await P.sees(`tube.busy`); await P.js(`go('home'); asks = 0`); await sleep(3500); check('nor by a page that is closed, though the box still reads', await P.js(`asks === 0 && !tubeTurns`), await P.js(`asks`));
  await tube({ slow: 100 }); await P.js(`go('youtube')`); await P.sees(`!tube.busy`, 12);

  // ---- every size, and light and dark
  await tube({ key: KEY, channels: was }); await P.js(`askTube()`); const Q = await phone('مامان‌بزرگ', 320, 568, `localStorage.setItem('kashi-plain', '1')`);
  await Q.js(`go('youtube')`); await Q.sees(`$('tubeShelf').querySelectorAll('.still img').length > 1`); await Q.snap('home-320'); await Q.js(`watch(shelved[1])`); await Q.sees(`!comes && on?.pkg === 'yt'`, 12); await Q.snap('deck-320');
  check('all of it fits 320 pixels, and a finger', !await fits(Q), await fits(Q));
  // the two phones are one Chrome: what one hides is hidden on the other
  await Q.js(`localStorage.removeItem('kashi-plain')`); const own = on('tubeMine');
  await Q.js(`drawTube()`); check('with the settings too', await Q.sees(own) && !await fits(Q), await fits(Q)); await Q.js(`$('tubeMine').scrollIntoView()`); await Q.snap('end-320');
  await tube({ key: '' }); await Q.js(`otherTube(); go('home'); go('youtube')`); await Q.sees(`tube && !tube.busy && shelved.length`); await Q.js(`$('tubeFind').focus(); $('youtube').scrollTop = 0`); check('and the way over this phone\'s own YouTube', await Q.sees(on('tubeHow')) && !await fits(Q), await fits(Q)); await Q.js(`$('tubeForm').scrollIntoView()`); await Q.snap('how-320');
  await tube({ key: KEY }); await P.js(`otherTube(); go('home'); go('youtube')`); await P.sees(`tube?.key && shelved.length > 10`);
  await P.js(`drawTube()`); check('the big one has them as well', await P.sees(own));
  await P.cdp('Page.bringToFront');                      // Chrome draws no picture of a tab behind another once it is turned
  for (const [w, h] of [[430, 932], [844, 390], [667, 375], [390, 844]]) {
    await P.cdp('Emulation.setDeviceMetricsOverride', { width: w, height: h, deviceScaleFactor: 2, mobile: true }); await P.js(`$('youtube').scrollTop = 0`); await sleep(300); const f = await fits(P); check(`and ${w} by ${h}`, !f, f); await P.snap(`home-${w}x${h}`);
  }
  // the phone's keyboard leaves half of it
  await P.cdp('Emulation.setDeviceMetricsOverride', { width: 390, height: 480, deviceScaleFactor: 2, mobile: true }); await P.js(`$('tubeLink').focus()`); await sleep(300); await P.js(`$('tubeLink').scrollIntoView({ block: 'nearest' })`); check('what one writes in is seen beside the keyboard', await P.js(`document.activeElement === $('tubeLink') && (r => r.height > 40 && r.top >= 0 && r.bottom <= innerHeight)($('tubeLink').getBoundingClientRect())`)); await P.snap('keyboard'); await P.cdp('Emulation.setDeviceMetricsOverride', { width: 390, height: 844, deviceScaleFactor: 2, mobile: true });
  if (SHOTS) for (const n of [1, 2, 3, 4, 5, 6, 7, 8]) { await P.js(`chooseTheme(${n})`); await P.js(`$('youtube').scrollTop = 0`); await sleep(400); await P.snap('home-' + n); if ([1, 3, 6].includes(n)) { await P.js(`$('tubeMine').scrollIntoView()`); await P.snap('end-' + n); await P.js(`seek('شیراز')`); await P.sees(`$('tubeFound').querySelector('img')`); await P.snap('found-' + n); await P.js(`history.back()`); await P.sees(on('tubeMain')); } }

  // ---- no tile of it, and an older box
  await some({ key: 'home' }); const all = (await tv()).tiles; await post('/api/tiles', { tiles: all.filter((t) => t.target !== 'yt') }, await P.js(`token`));
  await P.js(`go('home')`); check('with no tile of it the home page has a way there', await P.sees(`${on('ways')} && ${on('tubeWay')} && ${on('filmsWay')} && ${on('liveWay')}`)); await P.snap('ways'); await Q.js(`go('home')`); check('three of them fit a small phone', await Q.sees(on('tubeWay')) && await Q.js(`[...$('ways').children].every((b) => b.scrollWidth <= b.clientWidth && b.getBoundingClientRect().left >= 0)`)); await Q.js(`$('ways').scrollIntoView()`); await Q.snap('ways-320');
  await P.press('#tubeWay'); check('which leads there', await P.sees(`tab === 'youtube'`)); await P.js(`go('home')`); await post('/api/tiles', { tiles: all }, await P.js(`token`)); await P.sees(`document.querySelectorAll('.tile').length === 4`);
  // ---- a box of before the stars
  await some({ fewWords: true, key: 'home' }); await P.js(`go('home')`); await P.sees(`state.youtube === 1`); await P.js(`otherTube(); go('youtube')`);
  check('a box of before the stars has all but them', await P.sees(`$('tubeShelf').querySelectorAll('.clip b').length > 10 && !$('youtube').querySelector('li > .star') && $('tubeStar').hidden && ${mine(5)}`), await P.js(`JSON.stringify([shelved.length, !!$('youtube').querySelector('li > .star'), $('tubeStar').hidden, $('tubeGroups').children.length])`)); await P.js(`watch(shelved[1])`); check('and its card works', await P.sees(`!comes && $('tubeNow').textContent === 'روی تلویزیون' && !$('tubeNext').disabled`, 12)); await P.snap('few-9'); await some({ fewWords: false, key: 'home' });
  await P.js(`go('home'); go('youtube')`); await some({ noYoutube: true }); check('an older box has no such page', await P.sees(`tab === 'home' && $('tubeWay').hidden`)); await P.press('.tile'); check('there the tile opens the app', await until(async () => await showing() === 'YouTube')); await some({ key: 'home' });
  await P.press('#allApps button:nth-child(6)'); check('and so does the app in the list', await until(async () => await showing() === 'YouTube')); await P.fill({ yt: 'باران' }); await P.press('#ytForm button'); check('and what is looked for comes on the TV', await until(async () => await showing() === RESULTS + encodeURIComponent('باران')) && await P.sees(`tab === 'keys'`));
  await some({ key: 'home' }); await P.js(`go('home')`); await P.fill({ yt: 'https://m.youtube.com/watch?v=mehri-1____&t=3' }); await P.press('#ytForm button'); check('an older box is told to open a video\'s link', await until(async () => await showing() === 'https://www.youtube.com/watch?v=mehri-1____') && await P.sees(`tab === 'home' && !$('yt').value`), await showing());
  await some({ key: 'home' }); check('and a channel\'s, which is gone on in with the arrows', await P.js(`playLink('https://www.youtube.com/channel/${MEHRI}')`) === true && await showing() === 'https://www.youtube.com/channel/' + MEHRI && await P.sees(`tab === 'keys'`), await showing()); await some({ key: 'home' }); await P.js(`go('home')`);
  await some({ noYoutube: false, key: 'home' }); await P.sees(`hasYoutube()`); await P.press('#allApps button:nth-child(6)'); check('with a new one the app in the list leads to the page', await P.sees(`tab === 'youtube'`) && await showing() === null);
  }
})().catch((e) => check('the run finished', false, e.stack))
  .finally(() => done('YouTube page' + (PART ? ` ${PART}` : ''), () => { sim?.kill(); chrome?.close(); }));
