'use strict';
// «سر ساعت، خودش»: what comes onto the TV by itself at its hour, and the photos while nobody does anything (daily.js), in a real Chrome
// with the simulator as the box:
//   node tests/page-daily.js     It runs beside tests/page.js. SHOTS: a folder for its pictures.
// PART 1: one is added, of each kind. 2: the list, and what became of each. 3: the photos, the ways here from a channel, boxes and phones
// of other kinds. 4 and 5: it fits every hand and can be read, in Persian and in English.
const { spawn } = require('child_process'), path = require('path');
const { browser, check, done, sleep, until, port } = require('./chrome.js');
const root = path.join(__dirname, '..'), PART = Number(process.env.PART || 0), PORT = port(8950 + PART), DEBUG = port(9520 + PART), runs = (n) => !PART || PART === n, SHOTS = process.env.SHOTS, box = `http://localhost:${PORT}`, DAY = 864e5, MINUTE = 6e4;
const MEHRI = 'UCmehri00000000000000000', ARABIC = /[\u0600-\u06ff]/;
let chrome, sim, mine;
const post = (p, o, t = mine) => fetch(box + p, { method: 'POST', headers: t ? { Authorization: 'Bearer ' + t } : {}, body: JSON.stringify(o) }).then(async (r) => ({ status: r.status, ...(await r.json()) }));
const get = (p) => fetch(box + '/api/' + p, { headers: { Authorization: 'Bearer ' + mine } }).then((r) => r.json());
const tv = (o) => fetch(box + '/sim/tv', o && { method: 'POST', body: JSON.stringify(o) }).then((r) => r.json()), daily = (o) => tv(o && { daily: o }).then((s) => s.daily);
const pair = async (name) => (await post('/api/pair', { code: await until(async () => { await tv({ focus: 4 }); return (await tv()).code; }), name }, '')).token;
/** The moment it was [time] by the TV's clock, so many days ago. */
const ago = async (time, days = 0) => { const { clock } = await get('state'), [h, m] = time.split(':').map(Number), shift = clock.offset * MINUTE; return Math.floor((clock.now + shift) / DAY) * DAY - days * DAY + (h * 60 + m) * MINUTE - shift; };
const open = (token, { w = 390, h = 844, lang = 'fa', phone = '' } = {}) => chrome.page(w, h, 2, true, `${box}/#k=${token}`, `localStorage.setItem('token', '${token}'); localStorage.setItem('kashi-lang', '${lang}'); window.toldMe = []; window.yes = true; window.confirm = (t) => { toldMe.push(t); return yes; }; ${phone}`);
/** Without the marks that keep each name's own direction. */
const BARE = `.replace(/[\\u2068\\u2069]/g, '')`, text = (p, id) => p.js(`$('${id}').innerText${BARE}`), says = (p, id, t, s) => p.sees(`$('${id}').checkVisibility() && $('${id}').textContent${BARE}.includes(${JSON.stringify(t)})`, s), on = (p, id) => p.sees(`tab === 'dailyPage' && !moving && $('${id}').checkVisibility()`);
const toPage = (p) => p.js(`plan = null; go('home'); go('more'); go('dailyPage')`).then(() => p.sees(`tab === 'dailyPage' && !moving && daily && !$('dailyMain').hidden`));
const toKind = async (p, kind) => { await toPage(p); await p.press('#dailyAdd'); await on(p, 'dailyKinds'); await p.press(`[data-kind=${kind}]`); };
/** The row of the list, or of what there is to pick, that has these words. */
const row = (list, t) => `[...$('${list}').children].find((l) => l.textContent.includes(${JSON.stringify(t)}))`, pick = async (p, t) => { await p.sees(row('pickList', t)); await p.js(`${row('pickList', t)}.querySelector('button').click()`); return on(p, 'dailyForm'); };
const button = (p, t, word) => p.js(`[...${row('dailyList', t)}.querySelectorAll('button')].find((b) => (b.ariaLabel || b.textContent).includes(${JSON.stringify(word)})).click()`);
const type = (p, id, t) => p.js(`$('${id}').value = ${JSON.stringify(t)}; $('${id}').dispatchEvent(new Event('input'))`), programs = async () => (await daily()).programs, called = async (label) => (await programs()).find((p) => p.label === label);
const keep = async (p) => { await p.press('#planKeep'); return on(p, 'dailyMain'); };

async function added() {
  const P = await open(mine); await P.sees('state'); await P.js(`go('more')`);
  check('its row is among the settings', await P.js(`!rowOf('dailyPage').hidden && rowOf('dailyPage').innerText.includes('اخبار')`)); await toPage(P);
  check('an empty list says what it is for', await says(P, 'dailySaid', 'هنوز چیزی نگذاشته‌ای') && await P.js(`!$('dailyAdd').hidden`)); await P.press('#dailyAdd');
  check('first: what should come', await on(P, 'dailyKinds') && await P.js(`$('dailyMain').hidden && $('dailyKinds').contains(document.activeElement) && [...$('dailyKinds').querySelectorAll('[data-kind]')].map((k) => k.dataset.kind).join() === 'live,tube,photos,film,app,link,sleep'`)); await P.shot('daily-kinds.png', SHOTS);

  // ---- a channel: of the favourites, or by what it shows
  await post('/api/live/fav', { id: 'MBCPersia.ae', on: true }); await post('/api/live/fav', { id: 'IRIB1.ir', on: true }); await P.press('[data-kind=live]'); await P.sees(row('pickList', 'شبکه یک'));
  const heads = await P.js(`[...$('pickList').querySelectorAll('h3')].map((h) => h.textContent).join()`); check('the favourites come first, then all the others', heads === 'علاقه‌مندی‌ها,همه‌ی شبکه‌ها' && await P.js(`[...$('pickList').children].slice(1, 3).every((l) => /یک|پرشیا/.test(l.textContent))`), heads);
  check('none stands there twice', await P.js(`(() => { const all = [...$('pickList').querySelectorAll('b')].map((b) => b.textContent); return all.length > 15 && new Set(all).size === all.length; })()`)); await P.shot('daily-channels.png', SHOTS);
  const some = await P.js(`$('pickList').childElementCount`); await P.js(`$('pickMore').scrollIntoView()`); check('the rest of them comes as one gets there', await P.sees(`$('pickList').childElementCount > ${some}`), some);
  await type(P, 'pickText', 'هیچ‌کدام'); check('nothing found is said', await says(P, 'pickSaid', 'چیزی پیدا نشد')); await type(P, 'pickText', 'اخبار'); await P.sees(`$('pickList').textContent.includes('اخبار ساعت')`);
  const later = `[...$('pickList').children].find((l) => /ساعت [۰-۹]/.test(l.textContent))`, show = await P.js(`${later}.querySelector('.words').innerText`); await P.js(`${later}.querySelector('button').click()`); await on(P, 'dailyForm');
  check('a programme that was looked for brings its hour and its name', /\d\d:\d\d/.test(await P.js(`$('planTime').value`)) && show.includes(await P.js(`digits($('planTime').value)`)) && await P.js(`$('planName').value.startsWith('اخبار ساعت، ') `), show + ' ' + await P.js(`$('planName').value + $('planTime').value`));
  await P.js(`back()`); await on(P, 'dailyPick'); check('back is at the same search', await P.js(`$('pickText').value === 'اخبار' && $('pickList').textContent.includes('اخبار ساعت')`)); await type(P, 'pickText', ''); await P.sees(`$('pickList').querySelector('h3')`); await P.js(`plan = null`);
  await pick(P, 'شبکه یک'); check('half past eight each night, unless it is said otherwise', await P.js(`$('planTime').value === '20:30' && $('planAll').checked && $('planDays').hidden && $('planName').value === 'شبکه یک'`) && await says(P, 'planSays', 'هر شب، ساعت ۲۰:۳۰ می‌آید. اولین بار امروز.'), await text(P, 'planSays'));
  check('what the channel shows today is there to tap', await P.sees(`!$('planGuide').hidden && $('guideTimes').childElementCount > 3`)); const [time, title] = await P.js(`[...$('guideTimes').children[2].children].map((e) => e.textContent)`).then((l) => l);
  await P.js(`$('guideTimes').children[2].click()`); check('one tap sets the hour and the name', await P.js(`digits($('planTime').value)`) === time && await P.js(`$('planName').value`) === title.replace('، قسمت ۱۲', '') + '، شبکه یک' && await P.js(`$('guideTimes').children[2].getAttribute('aria-pressed') === 'true'`), await P.js(`$('planName').value`));
  await type(P, 'planName', 'سریال شب'); await P.js(`$('guideTimes').children[1].click()`); check('a name of one\'s own is left alone', await P.js(`$('planName').value === 'سریال شب'`));
  await P.js(`$('planSome').click()`); check('some days: they are chosen from the week as it goes here', await P.js(`!$('planDays').hidden && [...$('planDays').children].map((b) => b.dataset.day).join() === '6,7,1,2,3,4,5' && $('planDays').firstChild.ariaLabel === 'شنبه'`) && await says(P, 'planSays', 'روزهایش را هم انتخاب کن'));
  await P.press('#planKeep'); check('without a day nothing is sent', await says(P, 'toast', 'روزهایش را هم انتخاب کن') && !(await programs()).length && await P.js(`!$('dailyForm').hidden`));
  await type(P, 'planTime', '21:15'); for (const d of [6, 7, 1, 2, 3]) await P.press(`#planDays [data-day="${d}"]`); check('it is said in words what was chosen', await says(P, 'planSays', 'شنبه تا چهارشنبه، ساعت ۲۱:۱۵ می‌آید.'), await text(P, 'planSays'));
  check('nothing of it is lost by a reload that nobody asked for', await P.js(`unsaved()`)); check('it is kept', await keep(P) && await says(P, 'toast', 'ساعت ۲۱:۱۵ خودش می‌آید')); const first = await called('سریال شب');
  check('as the box wants it', first?.kind === 'live' && first.value === 'IRIB1.ir' && first.days.join() === '1,2,3,6,7' && first.time === '21:15' && first.on, JSON.stringify(first)); check('and nothing is left to lose', await P.js(`!unsaved() && !plan`)); await P.js(`back()`); check('back leads out, not into the form again', await P.sees(`tab === 'more'`));

  // ---- the newest of a channel of YouTube's
  await toKind(P, 'tube'); await P.sees(row('pickList', 'مهری')); await type(P, 'pickText', 'نادر'); check('its words look among one\'s own', await P.sees(`$('pickList').querySelectorAll('.channel').length === 1 && $('pickList').textContent.includes('سفر با نادر')`)); await type(P, 'pickText', '');
  await P.sees(row('pickList', 'مهری')); await type(P, 'pickText', '@nobody'); await P.press('#pickGo'); check('one that is not there is said', await P.sees(`$('pickSaid').textContent.length > 8 && !$('pickGo').disabled && !$('pickSaid').textContent.includes('صبر')`, 12), await text(P, 'pickSaid'));
  await type(P, 'pickText', ''); await pick(P, 'مهری'); check('it needs no more than an hour', await says(P, 'planKind', 'تازه‌ترین ویدیوی کانال') && await P.js(`$('planGuide').hidden && $('planNote').hidden`)); await type(P, 'planTime', '10:00'); await keep(P); check('it is kept', (await called('آشپزخانه‌ی مهری'))?.value === MEHRI && (await called('آشپزخانه‌ی مهری')).kind === 'tube');

  // ---- a film
  await toKind(P, 'film'); check('only films that are there can be picked', await P.sees(row('pickList', 'Matrix')) && await P.js(`!$('pickList').textContent.includes('Shahrzad') && $('pickForm').hidden`)); await pick(P, 'Matrix');
  check('one that is to be deleted after it was seen would not come again', await says(P, 'planNote', 'خودش از باکس پاک می‌شود')); await P.press('#planNoteDo'); check('and can stay', await P.sees(`$('planNote').hidden`) && (await get('films')).films.find((f) => f.title.includes('Matrix')).keep === 'never'); await type(P, 'planTime', '16:00'); await keep(P); check('it is kept', (await called('The Matrix (1999)'))?.kind === 'film', JSON.stringify(await programs()));

  // ---- an app, a link, a video, the photos
  await toKind(P, 'app'); await pick(P, 'فیلیمو'); await type(P, 'planTime', '17:00'); await keep(P); check('an app', (await called('فیلیمو'))?.kind === 'app' && (await called('فیلیمو')).value === 'filimo');
  const link = async (t) => { await toKind(P, 'link'); await on(P, 'dailyPick'); await type(P, 'pickText', t); await P.press('#pickGo'); };
  await link('سلام'); check('what is no link is said', await says(P, 'pickSaid', 'این لینک نیست') && await P.js(`$('dailyForm').hidden`)); await link('www.example.com/news'); await on(P, 'dailyForm'); check('a link is called by its site', await P.js(`$('planName').value === 'example.com' && plan.value === 'https://www.example.com/news'`));
  await link('https://youtu.be/mehri-1____?si=x'); await on(P, 'dailyForm'); check('a video is known as one', await P.js(`plan.kind === 'video' && plan.value === 'mehri-1____' && plan.label.length > 5`), await P.js(`JSON.stringify(plan)`)); await link(`https://www.youtube.com/channel/${MEHRI}`); await on(P, 'dailyForm'); check('and a channel', await P.js(`plan.kind === 'tube' && plan.label === 'آشپزخانه‌ی مهری'`));
  await toKind(P, 'photos'); await on(P, 'dailyForm'); check('photos that are not there yet can be sent from here', await says(P, 'planNote', 'هنوز عکسی') && await P.js(`$('planNoteDo').textContent === 'فرستادن عکس'`)); await P.press('#planNoteDo'); check('there', await P.sees(`tab === 'photosPage'`)); await P.js(`back()`); check('and back at what was being made', await on(P, 'dailyForm') && await P.js(`plan.kind === 'photos'`));

  // ---- another thing at the hour that was chosen
  await type(P, 'planTime', '18:45'); await P.press('#planOther'); await on(P, 'dailyKinds'); await P.press('[data-kind=app]'); await pick(P, 'فیلیمو'); check('the hour stays when it is to be another thing', await P.js(`$('planTime').value === '18:45' && $('planName').value === 'فیلیمو'`)); await type(P, 'planTime', '16:00'); check('and whose clock it goes by, where the phone has another', await P.js(`$('planAbroad').hidden === (state.clock.offset === -new Date().getTimezoneOffset())`)); check('two at one hour: only one of them comes', await says(P, 'planSays', 'همان ساعت «The Matrix (1999)» هم هست'), await text(P, 'planSays'));
  await type(P, 'planName', ''); await P.press('#planKeep'); check('it needs a name', await says(P, 'toast', 'یک اسم هم')); await type(P, 'planTime', ''); check('and an hour', await says(P, 'planSays', 'ساعتش را هم بگذار'));
  await post('/api/live/fav', { id: 'MBCPersia.ae', on: false }); await post('/api/live/fav', { id: 'IRIB1.ir', on: false }); await P.close();
}

async function listed() {
  const P = await open(mine); await P.sees('state'); const all = [
    { time: '08:00', kind: 'live', value: 'IRINN.ir', label: 'اخبار', went: { at: await ago('08:00'), how: 'played', why: '' } }, { time: '09:00', kind: 'tube', value: MEHRI, label: 'مهری', days: [6, 7, 1, 2, 3, 4], went: { at: await ago('09:00', 1), how: 'no', why: '' } },
    { time: '10:00', kind: 'live', value: 'IRIB3.ir', label: 'فوتبال', days: [1, 3], went: { at: await ago('10:00', 1), how: 'stayed', why: '' } }, { time: '11:00', kind: 'photos', label: 'عکس‌های خانواده', went: { at: await ago('11:00', 1), how: 'failed', why: 'هنوز عکسی فرستاده نشده' } },
    { time: '12:00', kind: 'app', value: 'com.aparat.filimo', label: 'فیلیمو', days: [5], went: { at: await ago('12:00', 1), how: 'asleep', why: '' } }, { time: '13:00', kind: 'link', value: 'https://example.com', label: '<img src=x onerror=boom()>', went: { at: await ago('13:00', 1), how: 'off', why: '' } },
    { time: '21:30', kind: 'live', value: 'IRIB1.ir', label: 'سریال' }, { time: '22:00', kind: 'live', value: 'IRIB1.ir', label: 'آشپزی', on: false }];
  await daily({ put: all }); await toPage(P); await P.sees(`$('dailyList').childElementCount === 8`); const said = (t) => P.js(`${row('dailyList', t)}.querySelector('.words').innerText.replace(/\\s*\\n\\s*/g, ' | ')`);
  for (const [name, ...words] of [['اخبار', '۰۸:۰۰ اخبار', 'هر روز · شبکه‌ی زنده', 'امروز پخش شد'], ['مهری', 'هر روز جز جمعه · تازه‌ترین ویدیوی کانال', 'دیروز روی تلویزیون «نه» را زدند'], ['فوتبال', 'دوشنبه و چهارشنبه', 'چیز دیگری روی تلویزیون بود و کسی جواب نداد'], ['خانواده', 'دیروز باز نشد: هنوز عکسی فرستاده نشده'],
    ['فیلیمو', 'هر جمعه · برنامه', 'تلویزیون خواب بود'], ['<img', 'هر روز · لینک', 'باکس خاموش بود'], ['سریال', 'هر شب', 'اولین بار امروز می‌آید'], ['آشپزی', 'خاموش است و نمی‌آید']]) { const s = await said(name); check(`the list tells it honestly: ${words.at(-1)}`, words.every((w) => s.includes(w)), s); }
  check('no label becomes a part of the page', await P.js(`!$('dailyList').querySelector('img') && !$('dailyList').textContent.includes('undefined')`)); check('what failed stands out', await P.js(`$('dailyList').querySelectorAll('.wrong').length === 1`)); check('every button has a name', await P.js(`[...$('dailyMain').querySelectorAll('button')].every((b) => b.ariaLabel || b.textContent.trim())`)); await P.shot('daily-list.png', SHOTS);

  // ---- on and off
  const flip = (t) => P.js(`${row('dailyList', t)}.querySelector('[role=switch]').click()`); await flip('سریال'); check('it can rest', await until(async () => !(await called('سریال')).on) && await P.sees(`${row('dailyList', 'سریال')}.textContent.includes('خاموش است')`)); await flip('سریال'); check('and come again', await until(async () => (await called('سریال')).on) && await P.sees(`${row('dailyList', 'سریال')}.querySelector('[role=switch]').getAttribute('aria-checked') === 'true'`));
  check('nothing else changed by it', (await programs()).length === 8 && (await called('اخبار')).went?.how === 'played');

  // ---- now, and what the TV says to it
  await button(P, 'سریال', 'همین حالا'); check('it comes at once', await says(P, 'toast', '«سریال» روی تلویزیون آمد') && (await tv()).showing.includes('شبکه یک'), (await tv()).showing); check('and says so', await P.sees(`${row('dailyList', 'سریال')}.textContent.includes('امروز ساعت') && ${row('dailyList', 'سریال')}.textContent.includes('پخش شد')`), await said('سریال')); await tv({ key: 'home' });
  await button(P, 'خانواده', 'همین حالا'); check('what keeps it from coming is said', await says(P, 'toast', 'هنوز عکسی فرستاده نشده')); check('the button can be pressed again', await P.sees(`![...${row('dailyList', 'خانواده')}.querySelectorAll('button')].some((b) => b.disabled) && !$('dailyList').textContent.includes('دارد می‌آید')`));

  // ---- its hour comes
  await P.js(`${row('dailyList', 'اخبار')}.scrollIntoView()`); await daily({ turn: 'اخبار', wait: 800 }); check('the TV asks', await until(async () => (await daily()).screen?.label === 'اخبار')); await until(async () => (await daily()).screen === null && (await tv()).showing); check('nobody says a word: it plays', (await tv()).showing?.includes('شبکه خبر'), (await tv()).showing);
  await daily({ turn: 'مهری', wait: 20000 }); check('with nobody seen since, the next may take its place', (await until(async () => (await daily()).screen))?.plays === false); await tv({ key: 'left' }); await tv({ key: 'ok' });
  check('and the list hears how it ended', await P.sees(`/امروز ساعت .* «نه»/.test(${row('dailyList', 'مهری')}.textContent)`, 8), await said('مهری')); await tv({ key: 'home' });

  // ---- changed, and changed by two phones at once
  await button(P, 'فوتبال', 'عوض کن'); await on(P, 'dailyForm'); check('it is in the form as it was made', await P.js(`$('planTime').value === '10:00' && $('planSome').checked && [...$('planDays').querySelectorAll('[aria-pressed=true]')].map((b) => b.dataset.day).join() === '1,3' && $('planName').value === 'فوتبال' && $('planKeep').textContent === 'ذخیره کن'`)); const { id } = await called('فوتبال');
  await post('/api/daily', { programs: (await programs()).filter((p) => p.label !== 'فیلیمو').map(({ went, ...p }) => (p.label === 'آشپزی' ? { ...p, label: 'از گوشی دیگر' } : p)) }); await type(P, 'planTime', '19:20'); await P.js(`$('planAll').click()`); await keep(P);
  const now = await programs(), it = now.find((p) => p.label === 'فوتبال'); check('it is changed, and is still the same one', it?.id === id && it.time === '19:20' && !it.days.length, JSON.stringify(it)); check('what another phone did meanwhile stays done', now.length === 7 && now.some((p) => p.label === 'از گوشی دیگر') && !now.some((p) => p.label === 'فیلیمو'), now.map((p) => p.label).join()); check('its hour gives it its place', await P.js(`[...$('dailyList').querySelectorAll('.at')].map((e) => e.textContent).join() === [...$('dailyList').querySelectorAll('.at')].map((e) => e.textContent).sort().join()`));
  await button(P, 'فوتبال', 'عوض کن'); await on(P, 'dailyForm'); await post('/api/daily', { programs: now.filter((p) => p.id !== id) }); await keep(P); check('one that was taken off meanwhile is there again once it is kept', !!(await called('فوتبال')));
  await button(P, 'از گوشی دیگر', 'عوض کن'); await on(P, 'dailyForm'); await type(P, 'planTime', '22:10'); await P.press('#planKeep'); check('one that rests goes on resting, and that is said', await says(P, 'toast', 'ولی خاموش است') && (await called('از گوشی دیگر')).on === false);

  // ---- deleted
  await on(P, 'dailyMain'); await P.js(`yes = false`); await button(P, 'سریال', 'پاک کردن'); await sleep(300); check('one is asked first', await P.js(`toldMe.at(-1)${BARE} === '«سریال» دیگر سر ساعت نیاید؟'`) && !!(await called('سریال'))); await P.js(`yes = true`); await button(P, 'سریال', 'پاک کردن'); check('and then it is gone', await until(async () => !(await called('سریال'))) && await P.sees(`!${row('dailyList', 'سریال')}`));

  // ---- twelve, and a box that does not answer
  await daily({ put: Array.from({ length: 12 }, (_, i) => ({ time: `0${i % 10}:0${i % 7}`, kind: 'photos', label: 'عکس ' + i })) }); check('twelve are the most', await says(P, 'dailyFull', 'بیشتر از ۱۲') && await P.js(`$('dailyAdd').hidden`)); await daily({ put: all.slice(0, 1) }); check('with fewer there is room again', await P.sees(`!$('dailyAdd').hidden && $('dailyFull').hidden`));
  await P.js(`window.ask0 = ask; ask = async (p, ...o) => { if (p.startsWith('daily')) throw new Error('تلویزیون جواب نداد'); return ask0(p, ...o); }`); await flip('اخبار'); check('what could not be changed looks as it is', await says(P, 'toast', 'تلویزیون جواب نمی‌دهد') && await P.sees(`${row('dailyList', 'اخبار')}.querySelector('[role=switch]').getAttribute('aria-checked') === 'true'`)); await P.js(`ask = ask0`); await P.close();
}

async function around() {
  const P = await open(mine); await P.sees('state');
  // ---- the photos while nobody does anything
  await toPage(P); check('that they do not come is said on their row', await says(P, 'dailyRestNow', 'خاموش')); await P.press('#dailyRest'); check('it leads to where the photos are', await P.sees(`tab === 'photosPage' && !moving && $('restPart').checkVisibility()`));
  const rest = () => P.js(`[...document.getElementsByName('rest')].find((x) => x.checked)?.value`); check('never, until it is wished for', await P.sees(`[...document.getElementsByName('rest')][0].checked`) && await P.js(`$('restOdd').hidden`)); check('without a photo they could not come, and are sent from here', await says(P, 'restNone', 'هنوز عکسی') && await P.js(`$('restSend').checkVisibility()`));
  await P.js(`document.querySelector('[name=rest][value="10"]').click()`); check('ten minutes', await until(async () => (await daily()).after === 10) && await says(P, 'toast', 'بعد از ۱۰ دقیقه بیکاری')); await post('/api/daily/rest', { after: 7 }); check('a number of another phone\'s is shown as it is', await P.sees(`!$('restOdd').hidden && $('restOdd').textContent.trim() === '۷ دقیقه' && $('restOdd').querySelector('input').checked`), await rest());
  await P.js(`document.querySelector('[name=rest][value="20"]').click()`); check('and is gone with the next', await until(async () => (await daily()).after === 20) && await P.sees(`$('restOdd').hidden && document.querySelector('[name=rest][value="20"]').checked`));
  await P.js(`(async () => { const c = document.createElement('canvas'); c.width = 64; c.height = 48; c.getContext('2d').fillRect(0, 0, 64, 48); const d = new DataTransfer(); d.items.add(new File([await new Promise((r) => c.toBlob(r, 'image/jpeg'))], 'a.jpg', { type: 'image/jpeg' })); $('photoFiles').files = d.files; $('photoFiles').dispatchEvent(new Event('change', { bubbles: true })); })()`); check('with a photo it needs no more', await P.sees(`$('restNone').hidden && photos.length === 1`, 15)); await P.js(`$('restPart').scrollIntoView()`); await P.shot('daily-rest.png', SHOTS);
  await toPage(P); check('the row says after how long', await says(P, 'dailyRestNow', 'بعد از ۲۰ دقیقه')); await daily({ rest: true }); check('they come on the TV', await until(async () => (await daily()).resting)); await tv({ key: 'ok' }); check('and go with the first key', !(await daily()).resting);

  // ---- from a channel, and from a programme of it
  await P.js(`go('home'); go('channels')`); await P.sees(`tab === 'channels' && !moving`); await P.js(`tune({ id: 'IRIB1.ir', name: 'شبکه یک' }, { in: '', q: '' })`); await P.sees(`air?.channel?.id === 'IRIB1.ir' && air.state === 'playing'`, 12); await P.press('#airGuide'); check('the guide of a channel has the way here', await P.sees(`$('programmes').querySelector('.door button')`)); await P.shot('daily-guide.png', SHOTS);
  const third = await P.js(`[...$('programmes').children[3].querySelectorAll('b, span')].map((e) => e.textContent)`); await P.js(`$('programmes').children[3].querySelector('button').click()`); check('a programme of it brings its hour', await on(P, 'dailyForm') && await P.js(`digits($('planTime').value)`) === third[0] && await P.js(`plan.value === 'IRIB1.ir' && plan.kind === 'live' && $('planName').value.endsWith('، شبکه یک')`), third.join());
  await P.js(`back()`); await on(P, 'dailyMain'); await P.js(`back()`); check('back leads to the channel, over the list', await P.sees(`tab === 'channels'`), await P.js(`trail.join()`));
  await P.js(`go('home'); go('channels')`); await P.sees(`tab === 'channels' && !moving && $('programmes').querySelector('.door button')`); await P.js(`$('programmes').querySelector('.door button').click()`); check('the channel itself comes with the hour to be chosen', await on(P, 'dailyForm') && await P.js(`$('planTime').value === '20:30' && $('planName').value === 'شبکه یک'`)); await keep(P); check('and is kept', (await called('شبکه یک'))?.value === 'IRIB1.ir'); await tv({ key: 'home' });

  // ---- from a channel of YouTube's
  await P.js(`go('home'); go('youtube')`); await P.sees(`tab === 'youtube' && !moving && tube?.channels.length`); check('no channel, no way', await P.js(`$('tubeDaily').hidden`)); await P.js(`pickNook('c:${MEHRI}')`); check('one\'s own channel has it', await P.sees(`$('tubeDaily').checkVisibility()`)); await P.press('#tubeDaily'); check('with that channel', await on(P, 'dailyForm') && await P.js(`plan.kind === 'tube' && plan.value === '${MEHRI}' && $('planName').value === 'آشپزخانه‌ی مهری'`));
  await P.js(`go('home'); go('youtube')`); await P.sees(`tab === 'youtube' && !moving`); await P.js(`openChannel(tube.channels[1])`); check('and so has one that lies over the page', await P.sees(`$('channelDaily').checkVisibility()`)); await P.press('#channelDaily'); check('with that one', await on(P, 'dailyForm') && await P.js(`plan.value === tube.channels[1].id`)); await P.js(`plan = null`);

  // ---- the TV goes off at an hour
  await toKind(P, 'sleep'); check('late at night, unless it is said otherwise', await on(P, 'dailyForm') && await P.js(`$('planTime').value === '01:00' && $('planName').value === 'خاموش شدن تلویزیون'`) && await says(P, 'planSays', 'هر شب، ساعت ۰۱:۰۰ اول می‌پرسد'), await text(P, 'planSays'));
  check('it is kept', await keep(P) && await says(P, 'toast', 'ساعت ۰۱:۰۰ خاموش می‌شود')); const off = await called('خاموش شدن تلویزیون'); check('as the box wants it', off?.kind === 'sleep' && off.value === '' && off.time === '01:00', JSON.stringify(off));
  check('and the list says when', await P.sees(`${row('dailyList', 'خاموش شدن')}.textContent.includes('خاموش می‌شود')`)); await daily({ turn: 'خاموش شدن تلویزیون', wait: 20000 }); check('the TV asks first', await until(async () => (await daily()).screen?.kind === 'sleep')); await tv({ key: 'ok' });
  check('whoever still watches presses OK', !(await daily()).screen && (await tv()).awake !== false && await P.sees(`${row('dailyList', 'خاموش شدن')}.textContent.includes('هنوز نگاه می‌کنند')`, 8)); await daily({ turn: 'خاموش شدن تلویزیون', wait: 200 });
  check('and with nobody there it goes off', await until(async () => (await called('خاموش شدن تلویزیون')).went?.how === 'played') && (await get('state')).awake === false); await post('/api/power', { on: true }); await daily({ wait: 20000 });
  await button(P, 'خاموش شدن', 'همین حالا'); check('or this moment', await says(P, 'toast', 'تلویزیون خاموش شد') && (await get('state')).awake === false); await post('/api/power', { on: true });

  // ---- after a power cut
  check('it goes on after a power cut, unless it is told not to', await P.sees(`$('againPart').checkVisibility() && $('dailyAgain').getAttribute('aria-checked') === 'true'`)); await P.press('#dailyAgain'); check('which one tap does', await until(async () => (await daily()).again === false) && await says(P, 'toast', 'کاری نمی‌کند') && await P.sees(`$('dailyAgain').getAttribute('aria-checked') === 'false'`));
  await post('/api/daily/again', { on: true }); check('and another phone hears of it', await P.sees(`$('dailyAgain').getAttribute('aria-checked') === 'true'`, 8)); await daily({ again: null, put: [] }); await toPage(P); check('a box from before has neither', await P.sees(`daily.again === undefined && $('againPart').hidden`, 8)); await P.press('#dailyAdd'); await on(P, 'dailyKinds'); check('nor offers what it cannot do', await P.js(`document.querySelector('[data-kind=sleep]').hidden`)); await daily({ again: true });

  // ---- a phone that shows no settings, a week that begins elsewhere, a box from before
  const plain = await open(mine, { phone: `localStorage.setItem('kashi-plain', '1');` }); await plain.sees('state'); await plain.js(`go('youtube')`); await plain.sees(`tube?.channels.length`); await plain.js(`pickNook('c:${MEHRI}')`); check('a phone without the settings has no way here', await plain.js(`!mayDaily() && $('tubeDaily').hidden && $('channelDaily').hidden && !dailyDoor({ id: 'x' }).length && !dailyShow({ id: 'x' }, { start: 0, title: 'x' }).length`)); await plain.js(`localStorage.removeItem('kashi-plain')`); await plain.close();
  for (const [lang, own, order] of [['fa', 'fa-IR', '6,7,1,2,3,4,5'], ['en', 'en-US', '7,1,2,3,4,5,6'], ['en', 'en-GB', '1,2,3,4,5,6,7']]) { const W = await open(mine, { lang, phone: `Object.defineProperty(navigator, 'language', { get: () => '${own}' });` }); await W.sees('state'); const is = await W.js(`WEEK.join()`); check(`the week as ${own} has it`, is === order, is); await W.close(); }
  await P.cdp('Page.bringToFront'); await tv({ noDaily: true }); await P.js(`go('home'); go('youtube')`); check('an older box has none of it', await P.sees(`!hasDaily() && rowOf('dailyPage').hidden && $('restPart').hidden && $('tubeDaily').hidden`), await P.js(`JSON.stringify([hasDaily(), rowOf('dailyPage').hidden, $('restPart').hidden, $('tubeDaily').hidden])`)); await P.js(`go('home')`); await P.js(`go('more'); go('photosPage')`); check('and its photos are as they were', await P.sees(`tab === 'photosPage' && $('restPart').hidden && $('photoFiles').checkVisibility()`)); await tv({ noDaily: false }); check('after its update it is there', await P.sees(`!rowOf('dailyPage').hidden`, 8)); await P.close();
}

/** What is cut off, beside the screen, or too small for a finger, in [id]. */
const POOR = (id) => `(() => [$('${id}'), ...$('${id}').querySelectorAll('*')].filter((e) => { const r = e.getBoundingClientRect(); return r.width && e.checkVisibility() && !e.closest('svg') && !e.closest('.chips') && (r.left < -1 || r.right > document.documentElement.clientWidth + 1
  || (e.matches('button, .pick > label, input:not([type=radio])') && (r.height < 43.5 || r.width < 43.5)) || (e.matches('button, .pick span, input[type=time]') && e.scrollWidth > e.clientWidth + 1)); }).map((e) => e.tagName + '#' + (e.id || e.textContent.trim().slice(0, 30))).concat($('${id}').scrollWidth > $('${id}').clientWidth + 1 ? 'it is too wide' : []).join('; '))()`;
/** What of it is hard to read: its contrast is below 4.5. */
const DIM = `(() => { const of = (c) => { const [r, g, b] = c.match(/[\\d.]+/g).map((x) => { x /= 255; return x <= .03928 ? x / 12.92 : ((x + .055) / 1.055) ** 2.4; }); return .2126 * r + .7152 * g + .0722 * b; }, back = (e) => { for (; e; e = e.parentElement) { const c = getComputedStyle(e).backgroundColor; if (!/, 0\\)$|transparent/.test(c)) return c; } return getComputedStyle(document.documentElement).backgroundColor; };
  return [...document.querySelectorAll('#dailyPage *, #restPart *, #programmes *, #tubeDaily, #channelDaily')].filter((e) => e.checkVisibility() && !e.closest('svg, .rests, .logo') && [...e.childNodes].some((n) => n.nodeType === 3 && n.data.trim())).map((e) => { const a = of(getComputedStyle(e).color), b = of(back(e)); return [(Math.max(a, b) + .05) / (Math.min(a, b) + .05), e.id || e.textContent.slice(0, 20)]; }).filter(([n]) => n < 4.5).map(([n, s]) => s + ' ' + n.toFixed(1)).join('; '); })()`;
/** Each part of it, one after the other. */
const STATES = [
  ['list', 'dailyPage', async (p) => { await toPage(p); await p.sees(`$('dailyList').childElementCount === 5`); }], ['kinds', 'dailyPage', async (p) => { await toPage(p); await p.press('#dailyAdd'); await on(p, 'dailyKinds'); }],
  ['channels', 'dailyPage', async (p) => { await toKind(p, 'live'); await p.sees(`$('pickList').childElementCount > 4`); }], ['form', 'dailyPage', async (p) => { await toKind(p, 'live'); await pick(p, 'یک'); await p.js(`$('planSome').click()`); await p.press('#planDays [data-day="1"]'); await p.press('#planDays [data-day="4"]'); await p.sees(`!$('planGuide').hidden`); }],
  ['tube', 'dailyPage', async (p) => { await toKind(p, 'tube'); await p.sees(row('pickList', 'مهری')); }], ['photos-form', 'dailyPage', async (p) => { await toKind(p, 'photos'); await on(p, 'dailyForm'); await p.sees(`!$('planNote').hidden`); }], ['rest', 'photosPage', async (p) => { await p.js(`plan = null; go('home'); go('more'); go('photosPage')`); await p.sees(`tab === 'photosPage' && !moving && !$('restNone').hidden`); await p.js(`$('restPart').scrollIntoView()`); }],
  ['sleep-form', 'dailyPage', async (p) => { await toKind(p, 'sleep'); await on(p, 'dailyForm'); }],
  ['guide', 'programmes', async (p) => { await p.js(`go('home'); go('channels')`); await p.sees(`tab === 'channels' && !moving && air?.channel`); if (!await p.js(`$('programmes').checkVisibility()`)) await p.press('#airGuide'); await p.sees(`$('programmes').childElementCount > 3`); }],
  ['tuber', 'youtube', async (p) => { await p.js(`go('home'); go('youtube')`); await p.sees(`tab === 'youtube' && !moving && tube?.channels.length`); await p.js(`openChannel(tube.channels[1])`); await p.sees(`$('channelDaily').checkVisibility()`); }]
];
async function held(lang) {
  await daily({ put: [{ time: '10:00', kind: 'tube', value: MEHRI, label: 'آشپزخانه‌ی مهری', days: [6, 7, 1, 2, 3], went: { at: await ago('10:00'), how: 'played', why: '' } }, { time: '17:00', kind: 'photos', label: 'عکس‌های خانواده', days: [5], went: { at: await ago('17:00', 3), how: 'failed', why: lang === 'en' ? 'No photos have been sent yet' : 'هنوز عکسی فرستاده نشده' } },
    { time: '20:30', kind: 'live', value: 'IRINN.ir', label: 'اخبار، شبکه خبر', went: { at: await ago('20:30', 1), how: 'played', why: '' } }, { time: '21:00', kind: 'live', value: 'MBCPersia.ae', label: 'دورهمی با مهران مدیری و مهمان‌هایش، ام‌بی‌سی پرشیا', days: [1, 3, 6], went: { at: await ago('21:00', 2), how: 'stayed', why: '' } }, { time: '22:15', kind: 'live', value: 'IRIB3.ir', label: 'پدرسالار، شبکه سه', days: [4], on: false }] });
  await post('/api/live/play', { id: 'IRIB1.ir', in: '', q: '' }); const P = await open(mine, { lang }), end = lang === 'en' ? '-en' : ''; await P.sees('state');
  for (const [w, h, big] of [[320, 568, 18], [844, 390, 18], [390, 844, 24], [320, 568, 26]]) {
    await P.cdp('Emulation.setDeviceMetricsOverride', { width: w, height: h, deviceScaleFactor: 2, mobile: true }); await P.js(`document.documentElement.style.fontSize = '${big}px'`); const poor = [];
    for (const [name, id, to] of STATES) { await to(P); await sleep(150); const s = await P.js(POOR(id)); if (s) poor.push(name + ': ' + s); if (big !== 18) await P.shot(`daily-${w}-${big}-${name}${end}.png`, SHOTS); }
    check(`it fits ${w}×${h} with letters of ${big}${end}`, !poor.length, poor.join('\n'));
  }
  await P.cdp('Emulation.setDeviceMetricsOverride', { width: 390, height: 844, deviceScaleFactor: 2, mobile: true }); await P.js(`document.documentElement.style.fontSize = ''`);
  if (lang === 'en') {
    const left = []; for (const [name, , to] of STATES.slice(0, 8)) { await to(P); left.push(...(await P.js(`[...$(tab).querySelectorAll('*')].filter((e) => e.checkVisibility() && !e.closest('bdi, #pickList .words b, #pickList small, #guideTimes, .logo, #photoList')).flatMap((e) => [e.ariaLabel, e.placeholder, ...[...e.childNodes].filter((n) => n.nodeType === 3).map((n) => n.data)]).filter(Boolean)`)).filter((t) => ARABIC.test(t) && !/آشپزخانه|خانواده|شبکه|پدرسالار|مهمان/.test(t)).map((t) => name + ': ' + t)); }
    check('no word of it is left in Persian', !left.length, left.join('\n')); await toPage(P); const said = await text(P, 'dailyList'); check('in English it is said as one says it', ['Saturday to Wednesday · Newest video of the channel', 'It played today', 'Every Friday', 'Every night · Live channel', 'Something else was on the TV on ', 'Off, so it doesn’t come'].every((s) => said.includes(s)), said);
    return P.close();
  }
  const dim = []; for (let t = 1; t <= 9; t++) { await post('/api/theme', { theme: t }); if (!await P.sees(`document.documentElement.dataset.theme === '${t}'`)) dim.push(`${t}: it did not come`); for (const [name, , to] of [0, 1, 3, 6, 8].map((i) => STATES[i])) { await to(P); await sleep(60); const s = await P.js(DIM); if (s) dim.push(`${t} ${name}: ${s}`); if (name === 'form' || name === 'list') await P.shot(`daily-theme-${t}-${name}.png`, SHOTS); } }
  check('in all nine themes it can be read', !dim.length, dim.join('\n'));
  // the picture of the guide: a day on which all went well
  await tv({ key: 'home' }); const day = new Date(await ago('17:00', 2)).getUTCDay() || 7; await daily({ put: [{ time: '10:00', kind: 'tube', value: MEHRI, label: 'آشپزخانه‌ی مهری', went: { at: await ago('10:00'), how: 'played', why: '' } }, { time: '17:00', kind: 'photos', label: 'عکس‌های خانواده', days: [day], went: { at: await ago('17:00', 2), how: 'played', why: '' } }, { time: '20:30', kind: 'live', value: 'IRINN.ir', label: 'اخبار، شبکه خبر', went: { at: await ago('20:30', 1), how: 'played', why: '' } }, { time: '22:15', kind: 'live', value: 'IRIB3.ir', label: 'پدرسالار، شبکه سه', on: false }] });
  await toPage(P); check('all of it for the picture', await P.sees(`$('dailyList').childElementCount === 4 && !$('dailyList').querySelector('.wrong') && !$('strip').innerText.includes('شبکه')`, 12)); await sleep(300); await P.shot('phone-daily.png', SHOTS); await P.close();
}

(async () => {
  sim = spawn(process.execPath, [path.join(root, 'sim/server.js')], { env: { ...process.env, PORT }, stdio: 'inherit' }); await until(() => tv().catch(() => null)); chrome = await browser(DEBUG); mine = await pair('صدرا');
  // on this TV it is past six in the evening, whenever this runs: another clock would be put right by the first phone, another zone is not
  const east = (18 - new Date().getUTCHours() + 36) % 24 - 12; await post('/api/clock', { zone: `Etc/GMT${east > 0 ? '-' : '+'}${Math.abs(east)}` });
  if (runs(1)) await added();
  if (runs(2)) await listed();
  if (runs(3)) await around();
  if (runs(4)) await held('fa');
  if (runs(5)) await held('en');
})().catch((e) => check('all of it was gone through', false, e.stack)).finally(() => done('What comes on by itself', () => { chrome?.close(); sim?.kill(); }));
