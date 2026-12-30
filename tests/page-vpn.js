'use strict';
// The VPN's page on the phone, in a real Chrome with the simulator as the box:  node tests/page-vpn.js
// It runs beside tests/page.js. SHOTS: a folder for its pictures.
// PART: only this part of it (1 or 2), with ports of its own: they can run beside each other. Without it all of them, one after the other.
const { spawn } = require('child_process'), path = require('path');
const { browser, check, done, sleep, until, port } = require('./chrome.js');
const root = path.join(__dirname, '..'), PART = Number(process.env.PART || 0), PORT = port(8821 + PART), DEBUG = port(9421 + PART), runs = (n) => !PART || PART === n, BOX = `http://localhost:${PORT}`, SHOTS = process.env.SHOTS;

const post = (p, o, t) => fetch(BOX + p, { method: 'POST', headers: t ? { Authorization: 'Bearer ' + t } : {}, body: JSON.stringify(o) }).then(async (r) => ({ status: r.status, ...(await r.json()) }));
const tv = () => fetch(BOX + '/sim/tv').then((r) => r.json()), set = (o) => fetch(BOX + '/sim/tv', { method: 'POST', body: JSON.stringify(o) }).then((r) => r.json());
const vpn = async () => (await tv()).tunnel;

let sim, chrome;
(async () => {
  sim = spawn(process.execPath, [path.join(root, 'sim/server.js')], { env: { ...process.env, PORT }, stdio: 'inherit' });
  chrome = await browser(DEBUG, null); await until(tv);
  const { token } = await post('/api/pair', { code: await until(async () => { await set({ focus: 4 }); return (await tv()).code; }), name: 'صدرا' });
  const open = (w, h, before = '') => chrome.page(w, h, 2, true, `${BOX}/#k=${token}`, `localStorage.setItem('token', '${token}'); window.calls = []; window.asked = [];
    window.confirm = (t) => { asked.push(t); return true; };
    document.addEventListener('DOMContentLoaded', () => { const go = way.request.bind(way); way.request = async (p, o) => { calls.push(p); if (window.lag) await nap(lag); return go(p, o); }; });` + before);
  const P = await open(390, 844), text = (id) => P.js(`$('${id}').textContent`), row = (id) => `#serverList [data-id="${id}"]`, size = (w, h) => P.cdp('Emulation.setDeviceMetricsOverride', { width: w, height: h, deviceScaleFactor: 2, mobile: true });
  const says = (part, s) => P.sees(`!$('vpnSaid').hidden && $('vpnSaid').textContent.includes(${JSON.stringify(part)})`, s), pressRow = (id) => P.press(row(id) + ' .server');
  /** The parts of the list, one of them opened, and the servers in it by their ids. */
  const parts = () => P.js(`[...$('serverGroups').children].map((b) => b.textContent).join()`), part = (name) => P.js(`[...$('serverGroups').children].find((b) => b.textContent === ${JSON.stringify(name)}).click()`), ids = () => P.js(`shelf.map((s) => s.id).join()`);
  const now = (name, s) => P.sees(`$('vpnWhere').textContent === ${JSON.stringify(name)}`, s), quickest = `(() => { const all = [...document.querySelectorAll('#serverList .speed')], n = all.map((x) => x.classList.contains('dead') ? 1e6 : Number([...x.querySelector('small').textContent].map((c) => '۰۱۲۳۴۵۶۷۸۹'.indexOf(c)).join(''))); return n.every((x, i) => !i || n[i - 1] <= x) && n; })()`;

  if (runs(1)) {
  // ---- opened
  await P.sees('state'); check('nothing is asked about it while the page is closed', await P.js(`!calls.some((c) => /^vpn/.test(c))`));
  check('a phone with the settings has a way to its page at home, that tells which server it is', await P.sees(`$('homeVpn').hidden && !$('vpnWay').hidden && $('vpnWayText').textContent === 'آلمان ۲'`), await text('vpnWay')); await P.shot('vpn-way.png', SHOTS);
  await P.press('#vpnWay'); check('which leads there', await P.sees(`tab === 'vpnPage'`)); await P.js(`go('home')`);
  await P.js(`go('more'); go('vpnPage')`);
  check('its card says which server it is, for how long, and where the internet comes out', await P.sees(`$('vpnWhere').textContent === 'آلمان ۲' && $('vpnText').textContent === '۳ ساعت و ۱۰ دقیقه وصل است' && $('vpnOut').textContent === 'اینترنت از آلمان می‌آید' && $('vpnDeck').classList.contains('on') && $('vpnFlag').textContent.length === 4`), await text('vpnDeck'));
  check('every server is there, and the parts of them in one line', await P.sees(`document.querySelectorAll('#serverList .server').length === 9`) && await parts() === 'همه,اشتراک خانه,Backup,تکی‌ها' && await text('serverTitle') === '۹ سرور', await parts());
  check('the one in use is marked, alone', await P.js(`[...document.querySelectorAll('#serverList [aria-current]')].map((b) => b.parentNode.dataset.id).join() === 's2' && document.querySelector('${row('s2')} small').textContent === 'همین حالا وصل است'`));
  await part('اشتراک خانه'); check('a subscription is one tap away, and what is left of it', await ids() === 's1,s2,s3,s4,s5' && await P.js(`$('serverTitle').textContent === 'اشتراک خانه' && $('serverLeft').textContent.startsWith('۴۲ گیگابایت مانده · ۱۳ روز مانده') && !$('serverMeter').hidden && !$('serverFresh').hidden`), await text('serverHead')); await P.shot('vpn-sub.png', SHOTS);
  await part('Backup'); check('and one that could not be refreshed says so', await ids() === 's6,s7' && await P.js(`$('serverLeft').classList.contains('bad') && $('serverLeft').textContent.includes('تازه نشد') && $('serverMeter').hidden`), await text('serverLeft'));
  await part('تکی‌ها'); check('those of no subscription are together', await ids() === 's8,s9' && await P.js(`$('serverFresh').hidden`)); await part('همه');
  check('nothing was measured, and nothing is said of it', await P.js(`!document.querySelector('.speed') && $('serverForm').hidden`));
  check('the apps that go around it are named', await P.sees(`!$('vpnPast').hidden && $('pastText').textContent === 'تلوبیون، فیلیمو، نماوا'`), await text('pastText'));
  check('there is no camera on this page', await P.js(`$('serverScan').hidden`));
  await P.shot('vpn-page.png', SHOTS); await P.js(`$('vpnPage').scrollTo(0, 9999)`); await P.shot('vpn-end.png', SHOTS); await P.js(`$('vpnPage').scrollTo(0, 0)`);

  // ---- another server
  await pressRow('s3');
  check('a tap says at once what it does', await P.js(`$('vpnWhere').textContent === 'هلند ۱' && $('vpnText').textContent.includes('امتحان') && $('vpnDeck').classList.contains('loading') && !$('vpnMeter').classList.contains('none') && document.querySelector('${row('s3')} .server').hasAttribute('aria-current') && !document.querySelector('${row('s2')} .server').hasAttribute('aria-current') && $('vpnFast').disabled && $('vpnMeasure').disabled`), await text('vpnDeck'));
  await P.shot('vpn-trying.png', SHOTS);
  check('and that it worked', await says('وصل شدم') && (await vpn()).chosen === 's3' && await P.sees(`$('vpnOut').textContent === 'اینترنت از هلند می‌آید'`), await text('vpnDeck'));
  await pressRow('s3'); check('the one in use is not begun again', await P.sees(`$('toast').textContent.includes('همین حالا')`) && (await vpn()).trying === null);

  // ---- the keys of the card
  check('the one before is told, and is one tap away', await P.sees(`$('vpnLastName').textContent === 'آلمان ۲'`)); await P.press('#vpnLast'); check('which goes back to it', await says('«آلمان ۲» وصل شدم') && (await vpn()).chosen === 's2' && await P.sees(`$('vpnLastName').textContent === 'هلند ۱'`), await text('vpnDeck'));
  await P.press('#vpnNext'); check('the next one of the list', await says('«هلند ۱» وصل شدم') && (await vpn()).chosen === 's3'); await P.press('#vpnPrev'); check('and the one before it', await says('«آلمان ۲» وصل شدم') && (await vpn()).chosen === 's2');
  await part('Backup'); await P.press('#vpnNext'); check('of the part that is open', await says('«London', 8) && (await vpn()).chosen === 's6'); await part('همه'); await pressRow('s3'); await says('«هلند ۱» وصل شدم');

  // ---- stars
  await P.press('#vpnFav'); check('the one in use gets a star, and there is a part of them', await until(async () => (await vpn()).favs.join() === 's3') && await parts() === 'علاقه‌ها,همه,اشتراک خانه,Backup,تکی‌ها' && await P.js(`$('vpnFav').getAttribute('aria-pressed') === 'true' && document.querySelector('${row('s3')} .star').getAttribute('aria-pressed') === 'true'`), await parts());
  await P.press(row('s7') + ' .star'); await part('علاقه‌ها'); check('so does any other', await until(async () => (await vpn()).favs.join() === 's3,s7') && await ids() === 's3,s7' && await text('serverTitle') === '۲ سرور', await ids()); await P.shot('vpn-stars.png', SHOTS);
  await P.js(`back(); otherVpn(); go('vpnPage')`); check('the part that was open is open again', await P.sees(`shelf.length === 2 && $('serverGroups').querySelector('[aria-pressed=true]').textContent === 'علاقه‌ها'`)); await P.press(row('s7') + ' .star'); check('and a star is taken back', await until(async () => (await vpn()).favs.join() === 's3') && await P.sees(`shelf.length === 1`), await ids()); await part('همه');

  // ---- one that does not work: back by itself
  await set({ tunnel: { wait: 3 } }); await pressRow('s5'); await until(async () => (await vpn()).trying);
  check('a dead one is left again for the one before', await says('برگشتم', 12) && (await vpn()).chosen === 's3' && await P.sees(`document.querySelector('${row('s3')} .server').hasAttribute('aria-current') && $('vpnText').textContent.includes('وصل') && $('vpnWhere').textContent === 'هلند ۱'`), await text('vpnDeck'));
  check('and it says that it did not answer', await P.sees(`document.querySelector('${row('s5')} .speed.dead')?.textContent === 'جواب نداد'`));
  await pressRow('s4'); check('one that carries nothing is no better', await says('«فرانسه» جواب نداد', 12) && (await vpn()).chosen === 's3', await text('vpnSaid'));
  await pressRow('s5'); await until(async () => (await vpn()).trying); await sleep(300); await pressRow('s1');
  check('another tap meanwhile goes on to that one', await says('«آلمان ۱» وصل شدم', 8) && (await vpn()).chosen === 's1', await text('vpnSaid'));

  // ---- the fastest
  await P.press('#vpnFast'); check('the measuring shows how far it is', await P.sees(`!$('vpnMeter').classList.contains('none') && $('vpnSaid').textContent.includes('اندازه') && $('vpnFast').disabled && $('vpnMeter').firstChild.style.getPropertyValue('--part') > .1`)); await P.shot('vpn-finding.png', SHOTS);
  check('and then that the best of them are tried', await says('بهترین', 8));
  check('it ends on the quickest', await says('از همه سریع‌تر', 12), await text('vpnSaid'));
  const order = await P.sees(quickest); check('and the list is by how quick they are', order?.length === 9 && order.at(-1) === 1e6, String(order));
  await P.shot('vpn-measured.png', SHOTS); await P.js(`$('vpnServers').scrollIntoView()`); await P.shot('vpn-list.png', SHOTS);
  await part('Backup'); check('of a part only', await text('vpnFastOf') === 'از Backup'); await P.press('#vpnFast'); check('they are measured', await until(async () => (await vpn()).finding?.of === 2) && await says('Frankfurt', 12) && (await vpn()).chosen === 's7', await text('vpnSaid'));
  await part('همه'); const was = (await vpn()).chosen; await P.press('#vpnMeasure'); check('or measured and nothing else', await says('اندازه') && await says('از همه سریع‌تر است', 12) && (await vpn()).chosen === was && await P.js(`$('vpnFastOf').textContent === 'از همه'`), await text('vpnSaid')); await pressRow('s1'); await says('«آلمان ۱» وصل شدم');

  // ---- the switch
  await P.press('#vpnSwitch'); check('off is off at once, here and there', await P.js(`$('vpnSwitch').getAttribute('aria-checked') === 'false' && $('vpnDo').textContent === 'روشن کن' && $('vpnText').textContent === 'خاموش است' && !$('vpnDeck').classList.contains('on') && !$('vpnOut').textContent`) && await until(async () => !(await tv()).vpn.wanted));
  await P.press('#vpnFast'); await until(async () => (await vpn()).finding); await P.press('#vpnSwitch'); check('and on again ends the measuring', await until(async () => (await tv()).vpn.wanted && !(await vpn()).finding) && await P.sees(`/^(وصل شد|کمتر)/.test($('vpnText').textContent) && $('vpnDo').textContent === 'خاموش کن'`, 10), await text('vpnText'));

  }

  if (runs(2)) {
  // ---- a new one
  await set({ tunnel: { wait: 3 } }); await P.js(`go('home'); go('more'); go('vpnPage')`); await P.sees(`roster?.servers.length === 9`);
  await P.js(`$('vpnPage').scrollTo(0, 0)`); await P.press('#vpnMore'); check('the card leads to where one is added', await P.sees(`document.activeElement === $('config') && (r => r.top >= 0 && r.bottom <= innerHeight)($('config').getBoundingClientRect())`));
  await P.fill({ config: 'vless://a@b.example:443#سرور%20خانه' }); await P.press('#importForm button');
  check('a config is added with no yes on the TV, which only hears of it', await P.sees(`$('toast').textContent === 'سرور اضافه شد' && $('config').value === '' && [...document.querySelectorAll('.server b')].some((b) => b.textContent === 'سرور خانه')`) && (await tv()).showing.includes('صدرا'), (await tv()).showing);
  check('the one in use stays in use', await P.js(`document.querySelectorAll('#serverList [aria-current]').length === 1`));
  await P.fill({ config: 'vless://a@b.example:443#سرور%20خانه' }); await P.press('#importForm button'); check('the same again is not there twice', await P.sees(`$('toast').textContent.includes('از قبل هست')`));
  await P.fill({ config: 'سلام' }); await P.press('#importForm button'); check('what is none is said to be none, and stays to be mended', await P.sees(`$('toast').textContent.includes('کانفیگ نیست') && $('config').value === 'سلام'`)); await P.fill({ config: '' });
  await P.fill({ config: 'https://panel.example/sub/abc' }); await P.press('#importForm button'); check('a subscription brings its servers after it', await says('سوئد', 1) === null && await says('تازه شد: 2 سرور', 8) && await P.sees(`[...document.querySelectorAll('.server b')].filter((b) => b.textContent.startsWith('سوئد')).length === 2`), await text('vpnSaid'));
  check('no address of one is on the page', await P.js(`!/example|vless|443|https?:/.test($('vpnServers').textContent)`));

  // ---- put in order: names of one's own, and away with one
  await part('همه'); await P.press('#serverEdit'); check('to be put in order, each has a field with its name', await P.js(`$('serverEdit').textContent === 'تمام' && document.querySelectorAll('#serverList .name').length === shelf.length && !document.querySelector('#serverList .server')`)); await P.shot('vpn-edit.png', SHOTS);
  const rename = (id, name) => P.js(`{ const f = document.querySelector('${row(id)} .name'); f.focus(); f.value = ${JSON.stringify(name)}; f.dispatchEvent(new Event('change')); f.blur(); }`), called = (id, name) => until(async () => (await vpn()).servers.find((x) => x.id === id).name === name);
  await rename('s6', 'لندن مامان'); check('a name of one\'s own is kept', await called('s6', 'لندن مامان') && await P.sees(`document.querySelector('${row('s6')} .name')?.value === 'لندن مامان'`));
  await rename('s6', 'https://x.example'); check('an address is no name', await P.sees(`$('toast').textContent.includes('این اسم نمی‌شود') && document.querySelector('${row('s6')} .name').value === 'لندن مامان'`), await text('toast'));
  await rename('s6', ''); check('and emptied it has its own again', await until(async () => (await vpn()).servers.find((x) => x.id === 's6').name.startsWith('London')) && await P.sees(`document.querySelector('${row('s6')} .name')?.value.startsWith('London')`));
  await P.js(`document.querySelector('${row('s7')} .name').focus()`); await set({ tunnel: { n: 900 } }); await sleep(4500); check('no news of the box takes a field away from under somebody\'s hands', await P.js(`document.activeElement === document.querySelector('${row('s7')} .name')`)); await P.js(`document.activeElement.blur()`);
  check('one of a subscription has no bin', await P.js(`!document.querySelector('${row('s1')} .gone') && !!document.querySelector('${row('s9')} .gone')`)); await P.press(row('s9') + ' .gone');
  check('one of no subscription is taken away after a question', await P.sees(`asked.at(-1)?.includes('فنلاند') && !document.querySelector('${row('s9')}')`));
  await part('Backup'); await P.js(`{ const f = $('serverTitle').querySelector('.name'); f.value = 'یدکی'; f.dispatchEvent(new Event('change')); }`); check('a subscription has a name of one\'s own too', await until(async () => (await vpn()).subs[1].name === 'یدکی') && await P.sees(`$('serverGroups').textContent.includes('یدکی')`));
  await P.press('#serverEdit'); check('put in order, the list is as before', await P.sees(`document.querySelectorAll('#serverList .server').length === 2 && $('serverTitle').textContent === 'یدکی' && !document.querySelector('#vpnServers .name')`));
  await P.press('#serverFresh'); check('a subscription is refreshed', await says('یدکی', 6) && await P.sees(`!$('serverLeft').classList.contains('bad')`), await text('vpnSaid'));
  await set({ tunnel: { bad: true } }); await P.press('#serverFresh'); check('or says that it could not', await says('تازه نشد', 6), await text('vpnSaid'));
  await part('اشتراک 3'); await P.press('#serverEdit'); await P.press('#serverDrop'); check('and one is taken away, with its servers', await P.sees(`asked.at(-1)?.includes('اشتراک 3') && !$('serverGroups').textContent.includes('اشتراک 3') && !roster.servers.some((s) => s.name.startsWith('سوئد'))`), await parts()); await P.js(`if (editing) $('serverEdit').click()`);

  // ---- it changes by itself, where one wants that
  check('by itself it changes nothing, until one says so', await P.js(`!$('vpnSelf').hidden && $('vpnSelfSwitch').getAttribute('aria-checked') === 'false'`) && !(await vpn()).self);
  await P.press('#vpnSelfSwitch'); check('which one tap does', await until(async () => (await vpn()).self) && await P.js(`$('vpnSelfSwitch').getAttribute('aria-checked') === 'true'`)); await P.press('#vpnSelfSwitch'); check('and one takes back', await until(async () => !(await vpn()).self));

  // ---- hundreds of them
  await part('همه'); await set({ tunnel: { anew: true, many: 240 } }); check('of many the first are drawn, and a search and the countries are over them', await P.sees(`shelf.length === 249 && document.querySelectorAll('#serverList .server').length === 40 && !$('serverForm').hidden`, 8), await P.js(`document.querySelectorAll('#serverList .server').length`));
  await P.js(`$('vpnPage').scrollTo(0, 9999)`); check('more come as one goes down', await P.sees(`document.querySelectorAll('#serverList .server').length >= 100`)); await P.js(`$('vpnPage').scrollTo(0, 0)`); await P.shot('vpn-many.png', SHOTS);
  check('a search is quick', await P.js(`(() => { const t = performance.now(); $('serverFind').value = 'ژاپن'; $('serverFind').oninput(); return shelf.length === 60 && performance.now() - t < 1500; })()`));
  await P.js(`$('serverFind').value = 'هلند'; $('serverFind').oninput()`); check('and is by the country as well', await ids() === 's3'); await P.js(`$('serverFind').value = 'xyz'; $('serverFind').oninput()`); check('that may find nothing', await P.js(`$('serversSaid').textContent.includes('نیست') && !document.querySelector('.server')`)); await P.js(`$('serverFind').value = ''; $('serverFind').oninput()`);
  await P.js(`$('serverLand').value = 'ES'; $('serverLand').onchange()`); check('a country is chosen of those there are', await P.js(`shelf.length === 60 && shelf.every((s) => s.country === 'ES') && $('serverTitle').textContent === 'اسپانیا' && $('serverLand').options.length === 11`), await P.js(`$('serverLand').options.length`)); await part('همه');

  // ---- sizes, looks
  await set({ tunnel: { anew: true } }); await P.sees(`document.querySelectorAll('.server').length === 9`); await post('/api/vpn/fastest', {}, token); await says('از همه سریع‌تر', 15);
  for (const [w, h] of [[320, 568], [375, 667], [430, 932], [844, 390]]) {
    await size(w, h); await sleep(250);
    const poor = await P.js(`[...document.querySelectorAll('#vpnPage :is(button, input, textarea)')].filter((b) => b.offsetParent && !b.closest('.chips')).filter((b) => { const r = b.getBoundingClientRect(); return (r.height < 43.5 && !b.classList.contains('switch')) || r.width < 43.5 || r.left < 0 || r.right > innerWidth + 1; }).map((b) => b.id || b.textContent || b.ariaLabel).join()`);
    check(`its buttons are for a finger, and nothing is wider than ${w} pixels`, !poor && await P.js(`document.documentElement.scrollWidth <= innerWidth && $('vpnPage').scrollWidth <= $('vpnPage').clientWidth`), poor);
    await P.shot(`vpn-${w}.png`, SHOTS); await P.js(`$('vpnServers').scrollIntoView()`); await P.shot(`vpn-${w}-list.png`, SHOTS); await P.js(`$('vpnPage').scrollTo(0, 0)`);
  }
  await size(390, 844);
  check('every button has a name', await P.js(`[...document.querySelectorAll('#vpnPage :is(button, input, textarea)')].every((b) => b.getAttribute('aria-label') || b.labels?.length || b.textContent.trim())`));
  if (SHOTS) for (const n of [2, 3, 5, 6, 7]) { await P.js(`document.documentElement.dataset.theme = '${n}'`); await P.shot(`vpn-theme-${n}.png`, SHOTS); await P.js(`$('vpnServers').scrollIntoView()`); await P.shot(`vpn-theme-${n}-list.png`, SHOTS); await P.js(`$('vpnPage').scrollTo(0, 0)`); }

  // ---- closed, slow, and going wrong
  await P.js(`back(); calls.length = 0`); await sleep(2500); check('closed, it asks nothing more', await P.js(`!calls.some((c) => /^vpn/.test(c))`), await P.js(`calls.join()`));
  await P.js(`window.lag = 1500; go('vpnPage')`); await sleep(400); await P.js(`calls.length = 0`); await sleep(3500); check('on a slow line one question waits for the other', await P.js(`calls.filter((c) => c === 'vpn').length <= 3`), await P.js(`calls.join()`));
  await pressRow('s3'); await sleep(900); check('an answer from before a tap does not undo it', await P.js(`tunnel.trying?.id === 's3'`)); await P.js(`window.lag = 0`); await says('«هلند ۱» وصل شدم', 10);
  await set({ tunnel: { empty: true } }); check('with no server it says what to do', await P.sees(`$('vpnServers').hidden && $('vpnFast').disabled && $('vpnNext').disabled && $('vpnText').textContent.includes('لینکش را') && $('vpnWhere').textContent === 'فیلترشکن'`, 8), await text('vpnText')); await P.shot('vpn-empty.png', SHOTS);
  await set({ tunnel: { anew: true } });

  // ---- a phone with the settings hidden: a switch, and nothing else of it
  const G = await open(390, 844, `localStorage.setItem('kashi-plain', '1');`); await G.sees(`state && !$('homeVpn').hidden`);
  check('at home is its switch', await G.js(`$('vpnWay').hidden && $('homeVpnText').textContent === 'روشن است' && $('homeVpnSwitch').getAttribute('aria-checked') === 'true' && !may('vpnPage')`)); await G.shot('vpn-home.png', SHOTS);
  await G.press('#homeVpnSwitch'); check('which turns it off', await until(async () => !(await tv()).vpn.wanted) && await G.sees(`$('homeVpnText').textContent === 'خاموش است'`));
  await G.press('#homeVpnSwitch'); check('and on', await G.sees(`$('homeVpnText').textContent === 'روشن است'`, 8) && (await tv()).vpn.wanted); check('and asks nothing about servers', await G.js(`!calls.some((c) => /^vpn\\//.test(c))`));
  await set({ tunnel: { empty: true } }); check('without a server there is none', await G.sees(`$('homeVpn').hidden`)); await set({ tunnel: { anew: true } }); await G.close();

  // ---- a box of before the stars
  await set({ fewWords: true }); const F = await open(390, 844, `localStorage.removeItem('kashi-plain'); localStorage.removeItem('kashi-servers');`); await F.sees('state'); await F.js(`go('vpnPage')`);
  check('a box of before the stars has its servers and the card, and none of what it cannot', await F.sees(`document.querySelectorAll('.server').length === 9 && !document.querySelector('#serverList .star') && ['vpnFav', 'vpnLast', 'vpnMeasure', 'vpnSelf'].every((i) => $(i).hidden) && !$('vpnNext').hidden && !$('vpnFast').hidden`)); await F.shot('vpn-few.png', SHOTS);
  await F.press('#serverEdit'); check('there only the bin is to be had', await F.js(`!document.querySelector('.name') && document.querySelectorAll('#serverList .gone').length === 2`)); await F.press('#serverEdit');
  await F.press('#vpnFast'); check('and the quickest is of all', await until(async () => (await vpn()).finding?.of === 9)); await F.press('#vpnSwitch'); check('which the switch ends', await until(async () => !(await tv()).vpn.wanted)); await set({ fewWords: false, tunnel: { anew: true } }); await F.close();

  // ---- an older box
  await set({ noServers: true }); const O = await open(390, 844, `localStorage.removeItem('kashi-plain');`); await O.sees('state'); await O.js(`go('vpnPage')`);
  check('an older box has the page it had', await O.sees(`$('vpnText').textContent === 'روشن است: آلمان ۲' && $('vpnServers').hidden && ['vpnFast', 'vpnPrev', 'vpnNext', 'vpnFav', 'vpnMore', 'vpnSelf'].every((i) => $(i).hidden) && $('importHint').hidden && $('vpnPast').hidden`), await O.js(`$('vpnText').textContent`));
  await O.fill({ config: 'vless://x' }); await O.press('#importForm button'); check('and the TV is asked for a yes', await O.sees(`$('toast').textContent.includes('تأییدش کن') && calls.includes('vpn/import') && !calls.some((c) => /^vpn(\\/add)?$/.test(c))`));
  await O.press('#vpnSwitch'); check('its switch works too', await until(async () => !(await tv()).vpn.wanted)); await O.shot('vpn-old.png', SHOTS);
  }
})().catch((e) => check('the test ran to its end', false, e.stack)).finally(() => done('The VPN page' + (PART ? ` ${PART}` : ''), () => { sim.kill(); chrome?.close(); }));
