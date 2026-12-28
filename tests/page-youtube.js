'use strict';
// The phone's YouTube page in a real Chrome, with the simulator as the box: node tests/page-youtube.js
// SHOTS: a folder for its pictures, to be looked at. It has ports of its own and runs beside tests/page.js.
// PART: only this part of it (1, 2 or 3), with ports of its own: they can run beside each other. Without it all of them, one after the other.
const { spawn } = require('child_process'), path = require('path');
const { browser, check, done, sleep, until, port } = require('./chrome.js');
const root = path.join(__dirname, '..'), PART = Number(process.env.PART || 0), PORT = port(8815 + PART), DEBUG = port(9411 + PART), runs = (n) => !PART || PART === n, BOX = `http://localhost:${PORT}`, SHOTS = process.env.SHOTS;
const KEY = 'pretend-key-that-works', OFF = 'pretend-key-with-no-api', MEHRI = 'UC' + 'mehri'.padEnd(22, '0'), TRAINS = 'UC' + 'trains'.padEnd(22, '0');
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
  check('how long a video is takes a key, and is not made up', await P.js(`[...$('youtube').querySelectorAll('.still em')].every((e) => !e.textContent)`));
  await P.js(`$('tubeMine').scrollIntoView()`); await P.snap('home-9-end'); await P.js(`$('youtube').scrollTop = 0`);

  // ---- without a key the TV itself looks for it, as before
  check('where the results come is not said before one looks for something', await P.js(`$('tubeHow').hidden`)); await P.js(`$('tubeFind').focus()`);
  check('without a key it is said then', await P.js(on('tubeHow')) && (await P.text('tubeHow')).startsWith('نتیجه‌ها روی خود تلویزیون می‌آید.'), await P.text('tubeHow'));
  await P.js(`{ $('tubeFind').value = 'مرضیه'; $('tubeFind').dispatchEvent(new Event('input', { bubbles: true })); }`); await sleep(500); check('nothing is asked while one writes', (await tv()).youtube.searches === 0 && await showing() === null);
  await P.press('#tubeForm button'); check('then it is looked for on the TV', await until(async () => await showing() === RESULTS + encodeURIComponent('مرضیه')) && await P.js(on('tubeMain')), await showing());
  await some({ key: 'home' }); await P.js(`go('home')`); await P.fill({ yt: 'هایده' }); await P.press('#ytForm button');
  check('and so from the home page, where one stays', await until(async () => await showing() === RESULTS + encodeURIComponent('هایده')) && await P.sees(`tab === 'home' && !$('yt').value`));

  // ---- the key
  const key = async (k) => { await P.fill({ tubeKeyIn: k }); await P.press('#tubeKeyForm button'); await P.sees(`!$('tubeKeyForm').querySelector('button').disabled`); return P.text('tubeKeySaid'); };
  await P.js(`go('youtube'); $('tubeKey').open = true; $('tubeKey').scrollIntoView()`); await P.snap('key-9');
  const wrong = await key('nonsense'); check('a wrong key is said to be wrong, and is not kept', wrong.includes('درست نیست') && !(await tv()).youtube.key && await P.js(`$('tubeKeyWipe').hidden && $('tubeKeyIn').value === 'nonsense'`), wrong);
  const off = await key(OFF); check('one whose project has not the API on is told so', off.includes('YouTube Data API v3') && !(await tv()).youtube.key, off); await P.snap('key-off-9');
  await tube({ out: true }); const out = await key(KEY); check('and no way to YouTube is another thing', out.includes('نرسید') && !(await tv()).youtube.key, out); await tube({ out: false });
  const good = await key(KEY); check('one that works is kept, and the field is empty', good.startsWith('کار کرد') && (await tv()).youtube.key === KEY && await P.sees(`${on('tubeKeyWipe')} && !$('tubeKeyIn').value && $('tubeHow').hidden`), good);
  check('no answer has it in it', !(await P.js(`fetch('api/youtube', { headers: { Authorization: 'Bearer ' + token } }).then((r) => r.text())`)).includes(KEY) && !(await P.js(`document.body.innerHTML`)).includes(KEY));
  await P.sees(`$('tubeShelf').querySelector('em.live')`); check('now it is told how long they are, and what is live', await P.js(`$('tubeShelf').querySelector('em').textContent === 'زنده' && /^[۰-۹]+:[۰-۹]+$/.test($('tubeShelf').querySelectorAll('em')[1].textContent)`), await P.js(`$('tubeShelf').querySelectorAll('em')[1].textContent`));
  await P.fill({ tubeKeyIn: 'half a key' }); await P.js(`go('home')`); check('what stands in the field is gone with the page', await P.js(`!$('tubeKeyIn').value`));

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
  await P.press('#foundOnTV'); check('and does', await until(async () => await showing() === RESULTS + encodeURIComponent('باران')));
  await tube({ spent: false, out: true }); await P.fill({ tubeFind: 'کویر' }); await P.press('#tubeForm button'); check('no way to YouTube is said, and can be tried again', await P.sees(`$('foundSaid').textContent.includes('نرسید') && ${on('foundAgain')} && $('foundOnTV').hidden`));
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
  check('then the bar at the bottom has it, and the row says that it is on', await P.sees(`${on('nowOpen')} && !document.querySelector('.clip.coming') && document.querySelectorAll('#tubeShelf .clip')[2].textContent.includes('روی تلویزیون')`)); await P.snap('on-9');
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
  const eu = await add('@eu'); check('one that cannot be read tells what would do', eu.includes('youtube.com/channel/') && eu.includes('کلید'), eu); await P.js(`$('tubeMine').scrollIntoView()`); await P.snap('mine-9');
  await part('Slow'); await P.sees(`${on('tubeDrop')} && $('tubeShelf').textContent.includes('Night train') && !$('tubeBusy').textContent`); await P.snap('drop-9'); await P.press('#tubeDrop'); check('one is taken away', await until(async () => !(await tv()).youtube.channels.includes('trains')));
  check('and its videos with it', await P.sees(`${mine(5)} && nook === 'new' && !$('tubeShelf').textContent.includes('Night train')`));
  check('a stranger\'s name is text and nothing else', await P.js(`(() => { const c = clip({ id: 'x'.repeat(11), title: '<img src=x onerror=alert(1)>', by: '<b>x</b>', at: 0, length: 0 }).node; return !c.querySelector('img') && c.querySelector('b').textContent.startsWith('<img') && !c.querySelector('.when').textContent; })()`));

  }

  if (runs(3)) {
  // ---- a phone with no settings, and a page with nothing on it
  await begin();
  await P.js(`localStorage.setItem('kashi-plain', '1')`); check('with the settings hidden there is neither a key nor a change of the channels', await P.sees(`$('tubeKey').hidden && $('tubeMine').hidden && ${mine(5)}`)); await part('آشپزخانه'); check('nor beside a channel', await P.sees(`$('tubeShelfName').textContent === 'آشپزخانه‌ی مهری' && $('tubeShelf').querySelectorAll('.clip b').length > 1`) && await P.js(`$('tubeDrop').hidden`)); await P.js(`openChannel(tube.channels[0])`); await P.sees(`$('tubeChannel').querySelectorAll('.clip b').length`); check('nor on a channel\'s page', await P.js(`$('channelHold').hidden && $('tubeDeck').hidden`)); await P.press('#topBack'); await part('تازه‌ها');
  const was = (await tv()).youtube.channels; await tube({ channels: [], seen: [], key: '' }); await P.js(`askTube()`); check('an empty page says in one sentence what to do', await P.sees(`$('tubeSaid').textContent === 'بالا بنویس چه می‌خواهی ببینی.' && $('tubeGroups').hidden && $('tubeShelfHead').hidden && $('tubeMine').hidden`)); await P.snap('empty-plain-9');
  await P.js(`localStorage.removeItem('kashi-plain')`); check('and to the one with the settings how to begin', await P.sees(`$('tubeSaid').textContent.includes('لینک یک کانال را پایین بگذار') && ${on('tubeMine')} && ${on('tubeKey')}`)); await P.snap('empty-9');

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
  const fits = (p) => p.js(`(() => { const out = []; for (const n of $('youtube').querySelectorAll('button, input, summary, a.link')) { if (!n.offsetParent) continue; const r = n.getBoundingClientRect(); if (r.height < 43.5 || r.width < 43.5) out.push('small ' + (n.id || n.className || n.textContent) + ' ' + Math.round(r.width) + 'x' + Math.round(r.height)); if (!n.closest('.faces, .chips') && (r.left < -1 || r.right > innerWidth + 1)) out.push('out ' + (n.id || n.className)); } if ($('youtube').scrollWidth > $('youtube').clientWidth + 1) out.push('wide ' + $('youtube').scrollWidth); return out.join(); })()`);
  check('all of it fits 320 pixels, and a finger', !await fits(Q), await fits(Q));
  // the two phones are one Chrome: what one hides is hidden on the other
  await Q.js(`localStorage.removeItem('kashi-plain')`); const own = `${on('tubeMine')} && ${on('tubeKey')} && ${on('tubeKeyWipe')}`;
  await Q.js(`drawTube(); $('tubeKey').open = true`); check('with the settings too', await Q.sees(own) && !await fits(Q), await fits(Q)); await Q.js(`$('tubeMine').scrollIntoView()`); await Q.snap('end-320'); await Q.js(`$('tubeKeyForm').scrollIntoView()`); await Q.snap('key-320');
  await P.js(`drawTube(); $('tubeKey').open = true`); check('the big one has them as well', await P.sees(own));
  await P.cdp('Page.bringToFront');                      // Chrome draws no picture of a tab behind another once it is turned
  for (const [w, h] of [[430, 932], [844, 390], [667, 375], [390, 844]]) {
    await P.cdp('Emulation.setDeviceMetricsOverride', { width: w, height: h, deviceScaleFactor: 2, mobile: true }); await P.js(`$('youtube').scrollTop = 0`); await sleep(300); const f = await fits(P); check(`and ${w} by ${h}`, !f, f); await P.snap(`home-${w}x${h}`);
  }
  // the phone's keyboard leaves half of it
  await P.cdp('Emulation.setDeviceMetricsOverride', { width: 390, height: 480, deviceScaleFactor: 2, mobile: true }); await P.js(`$('tubeKey').open = true; $('tubeLink').focus()`); await sleep(300); await P.js(`$('tubeLink').scrollIntoView({ block: 'nearest' })`); check('what one writes in is seen beside the keyboard', await P.js(`document.activeElement === $('tubeLink') && (r => r.height > 40 && r.top >= 0 && r.bottom <= innerHeight)($('tubeLink').getBoundingClientRect())`)); await P.snap('keyboard'); await P.cdp('Emulation.setDeviceMetricsOverride', { width: 390, height: 844, deviceScaleFactor: 2, mobile: true });
  if (SHOTS) for (const n of [1, 2, 3, 4, 5, 6, 7, 8]) { await P.js(`chooseTheme(${n})`); await P.js(`$('youtube').scrollTop = 0`); await sleep(400); await P.snap('home-' + n); if ([1, 3, 6].includes(n)) { await P.js(`$('tubeMine').scrollIntoView()`); await P.snap('end-' + n); await P.js(`seek('شیراز')`); await P.sees(`$('tubeFound').querySelector('img')`); await P.snap('found-' + n); await P.js(`history.back()`); await P.sees(on('tubeMain')); } }

  // ---- no tile of it, and an older box
  await some({ key: 'home' }); const all = (await tv()).tiles; await post('/api/tiles', { tiles: all.filter((t) => t.target !== 'yt') }, await P.js(`token`));
  await P.js(`go('home')`); check('with no tile of it the home page has a way there', await P.sees(`${on('ways')} && ${on('tubeWay')} && ${on('filmsWay')} && ${on('liveWay')}`)); await P.snap('ways'); await Q.js(`go('home')`); check('three of them fit a small phone', await Q.sees(on('tubeWay')) && await Q.js(`[...$('ways').children].every((b) => b.scrollWidth <= b.clientWidth && b.getBoundingClientRect().left >= 0)`)); await Q.js(`$('ways').scrollIntoView()`); await Q.snap('ways-320');
  await P.press('#tubeWay'); check('which leads there', await P.sees(`tab === 'youtube'`)); await P.js(`go('home')`); await post('/api/tiles', { tiles: all }, await P.js(`token`)); await P.sees(`document.querySelectorAll('.tile').length === 4`);
  // ---- a box of before the stars
  await some({ fewWords: true, key: 'home' }); await P.js(`go('home')`); await P.sees(`state.youtube === 1`); await P.js(`otherTube(); go('youtube')`);
  check('a box of before the stars has all but them', await P.sees(`$('tubeShelf').querySelectorAll('.clip b').length > 10 && !$('youtube').querySelector('li > .star') && $('tubeStar').hidden && ${mine(5)}`), await P.js(`JSON.stringify([shelved.length, !!$('youtube').querySelector('li > .star'), $('tubeStar').hidden, $('tubeGroups').children.length])`)); await P.js(`watch(shelved[1])`); check('and its card works', await P.sees(`!comes && $('tubeNow').textContent === 'روی تلویزیون' && !$('tubeNext').disabled`, 12)); await P.snap('few-9'); await some({ fewWords: false, key: 'home' });
  await P.js(`go('home'); go('youtube')`); await some({ noYoutube: true }); check('an older box has no such page', await P.sees(`tab === 'home' && $('tubeWay').hidden`)); await P.press('.tile'); check('there the tile opens the app', await until(async () => await showing() === 'YouTube')); await some({ key: 'home' });
  await P.press('#allApps button:nth-child(6)'); check('and so does the app in the list', await until(async () => await showing() === 'YouTube')); await P.fill({ yt: 'باران' }); await P.press('#ytForm button'); check('and what is looked for comes on the TV', await until(async () => await showing() === RESULTS + encodeURIComponent('باران')));
  await some({ noYoutube: false, key: 'home' }); await P.sees(`hasYoutube()`); await P.press('#allApps button:nth-child(6)'); check('with a new one the app in the list leads to the page', await P.sees(`tab === 'youtube'`) && await showing() === null);
  }
})().catch((e) => check('the run finished', false, e.stack))
  .finally(() => done('YouTube page' + (PART ? ` ${PART}` : ''), () => { sim?.kill(); chrome?.close(); }));
