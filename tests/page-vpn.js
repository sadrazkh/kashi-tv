'use strict';
// The VPN's page on the phone, in a real Chrome with the simulator as the box:  node tests/page-vpn.js
// It runs beside tests/page.js. SHOTS: a folder for its pictures.
const { spawn } = require('child_process'), path = require('path');
const { browser, check, done, sleep, until } = require('./chrome.js');
const root = path.join(__dirname, '..'), PORT = 8821, DEBUG = 9421, BOX = `http://localhost:${PORT}`, SHOTS = process.env.SHOTS;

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

  // ---- opened
  await P.sees('state'); check('nothing is asked about it while the page is closed', await P.js(`!calls.some((c) => /^vpn/.test(c))`));
  check('a phone with the settings has no switch of it at home', await P.js(`$('homeVpn').hidden`));
  await P.js(`go('more'); go('vpnPage')`);
  check('it says where the internet comes out, and for how long', await P.sees(`$('vpnWhere').textContent === 'آلمان' && /۳ ساعت و ۱۰ دقیقه/.test($('vpnText').textContent) && !$('vpnFlag').hidden`), [await text('vpnWhere'), await text('vpnText')].join());
  check('every server is there, by its subscription', await P.sees(`document.querySelectorAll('#serverList .server').length === 9 && [...document.querySelectorAll('.servers h3')].map((h) => h.textContent).join() === 'اشتراک خانه,Backup,سرورهای جدا'`));
  check('the one in use is marked, alone', await P.js(`[...document.querySelectorAll('#serverList [aria-current]')].map((b) => b.parentNode.dataset.id).join() === 's2' && document.querySelector('${row('s2')} small').textContent === 'همین حالا وصل است'`));
  check('what is left of a subscription is told', await P.js(`/۴۲ گیگابایت مانده · ۱۳ روز مانده/.test(document.querySelector('.sub').textContent)`), await P.js(`document.querySelector('.sub').textContent`));
  check('and one that could not be refreshed', await P.js(`document.querySelectorAll('.sub')[1].querySelector('.bad').textContent.includes('تازه نشد')`));
  check('nothing was measured, and nothing is said of it', await P.js(`!document.querySelector('.speed') && $('serverFind').hidden`));
  check('the apps that go around it are named', await P.sees(`!$('vpnPast').hidden && $('pastText').textContent === 'تلوبیون، فیلیمو، نماوا'`), await text('pastText'));
  check('there is no camera on this page', await P.js(`$('serverScan').hidden`));
  await P.shot('vpn-page.png', SHOTS); await P.js(`$('vpnPage').scrollTo(0, 9999)`); await P.shot('vpn-end.png', SHOTS); await P.js(`$('vpnPage').scrollTo(0, 0)`);

  // ---- another server
  await pressRow('s3');
  check('a tap says at once what it does', await P.js(`$('vpnSaid').textContent.includes('هلند ۱') && $('vpnSaid').textContent.includes('امتحان') && document.querySelector('${row('s3')} .server').hasAttribute('aria-current') && !document.querySelector('${row('s2')} .server').hasAttribute('aria-current') && $('vpnFast').disabled`), await text('vpnSaid'));
  await P.shot('vpn-trying.png', SHOTS);
  check('and that it worked', await says('وصل شدم') && (await vpn()).chosen === 's3' && await P.sees(`$('vpnWhere').textContent === 'هلند'`), await text('vpnSaid'));
  await pressRow('s3'); check('the one in use is not begun again', await P.sees(`$('toast').textContent.includes('همین حالا')`) && (await vpn()).trying === null);

  // ---- one that does not work: back by itself
  await set({ tunnel: { wait: 3 } }); await pressRow('s5'); await until(async () => (await vpn()).trying);
  check('a dead one is left again for the one before', await says('برگشتم', 12) && (await vpn()).chosen === 's3' && await P.sees(`document.querySelector('${row('s3')} .server').hasAttribute('aria-current') && $('vpnText').textContent.includes('وصل')`), await text('vpnSaid'));
  check('and it says that it did not answer', await P.sees(`document.querySelector('${row('s5')} .speed.dead')?.textContent === 'جواب نداد'`));
  await pressRow('s4'); check('one that carries nothing is no better', await says('«فرانسه» جواب نداد', 12) && (await vpn()).chosen === 's3', await text('vpnSaid'));
  await pressRow('s5'); await until(async () => (await vpn()).trying); await sleep(300); await pressRow('s1');
  check('another tap meanwhile goes on to that one', await says('«آلمان ۱» وصل شدم', 8) && (await vpn()).chosen === 's1', await text('vpnSaid'));

  // ---- the fastest
  await P.press('#vpnFast'); check('the measuring shows how far it is', await P.sees(`!$('vpnMeter').hidden && $('vpnSaid').textContent.includes('اندازه') && $('vpnFast').disabled && parseFloat($('vpnMeter').firstChild.style.width) > 10`)); await P.shot('vpn-finding.png', SHOTS);
  check('and then that the best of them are tried', await says('بهترین', 8));
  check('it ends on the quickest', await says('از همه سریع‌تر', 12), await text('vpnSaid'));
  check('and the list is by how quick they are', await P.sees(`(() => { const all = [...document.querySelector('.servers').querySelectorAll('.speed')], n = all.map((x) => x.classList.contains('dead') ? 1e6 : Number([...x.querySelector('small').textContent].map((c) => '۰۱۲۳۴۵۶۷۸۹'.indexOf(c)).join(''))); return n.length === 5 && n.every((x, i) => !i || n[i - 1] <= x) && n.at(-1) === 1e6; })()`), await P.js(`[...document.querySelectorAll('.speed')].map((x) => x.textContent).join()`));
  await P.shot('vpn-measured.png', SHOTS); await P.js(`document.querySelector('.servers').scrollIntoView()`); await P.shot('vpn-list.png', SHOTS);

  // ---- the switch
  await P.press('#vpnSwitch'); check('off is off at once, here and there', await P.js(`$('vpnSwitch').getAttribute('aria-checked') === 'false' && $('vpnText').textContent === 'خاموش است' && $('vpnFlag').hidden`) && await until(async () => !(await tv()).vpn.wanted));
  await P.press('#vpnFast'); await until(async () => (await vpn()).finding); await P.press('#vpnSwitch'); check('and on again ends the measuring', await until(async () => (await tv()).vpn.wanted && !(await vpn()).finding) && await P.sees(`/^(وصل شد|کمتر)/.test($('vpnText').textContent)`, 10), await text('vpnText'));

  // ---- a new one
  await P.fill({ config: 'vless://a@b.example:443#سرور%20خانه' }); await P.press('#importForm button');
  check('a config is added with no yes on the TV, which only hears of it', await P.sees(`$('toast').textContent === 'سرور اضافه شد' && $('config').value === '' && [...document.querySelectorAll('.server b')].some((b) => b.textContent === 'سرور خانه')`) && (await tv()).showing.includes('صدرا'), (await tv()).showing);
  check('the one in use stays in use', await P.js(`document.querySelectorAll('#serverList [aria-current]').length === 1`));
  await P.fill({ config: 'vless://a@b.example:443#سرور%20خانه' }); await P.press('#importForm button'); check('the same again is not there twice', await P.sees(`$('toast').textContent.includes('از قبل هست')`));
  await P.fill({ config: 'سلام' }); await P.press('#importForm button'); check('what is none is said to be none, and stays to be mended', await P.sees(`$('toast').textContent.includes('کانفیگ نیست') && $('config').value === 'سلام'`)); await P.fill({ config: '' });
  await P.fill({ config: 'https://panel.example/sub/abc' }); await P.press('#importForm button'); check('a subscription brings its servers after it', await says('سوئد', 1) === null && await says('تازه شد: 2 سرور', 8) && await P.sees(`[...document.querySelectorAll('.server b')].filter((b) => b.textContent.startsWith('سوئد')).length === 2`), await text('vpnSaid'));
  check('no address of one is on the page', await P.js(`!/example|vless|443|https?:/.test($('vpnServers').textContent)`));

  // ---- away with one, and a subscription anew
  await P.js(`[...document.querySelectorAll('.gone')].find((b) => b.ariaLabel.includes('فنلاند')).click()`);
  check('one is taken away after a question', await P.sees(`asked.at(-1)?.includes('فنلاند') && !document.querySelector('${row('s9')}')`));
  check('one of a subscription has no such button', await P.js(`!document.querySelector('${row('s1')} .gone')`));
  await P.js(`document.querySelectorAll('.sub')[1].querySelector('.small').click()`); check('a subscription is refreshed', await says('Backup', 6) && await P.sees(`!document.querySelectorAll('.sub')[1].querySelector('.bad')`), await text('vpnSaid'));
  await set({ tunnel: { bad: true } }); await P.js(`document.querySelectorAll('.sub')[1].querySelector('.small').click()`); check('or says that it could not', await says('تازه نشد', 6), await text('vpnSaid'));

  // ---- hundreds of them
  await set({ tunnel: { anew: true, many: 240 } }); check('of many only some are shown, with the one in use', await P.sees(`document.querySelectorAll('.servers')[0].querySelectorAll('.server').length === 8 && !$('serverFind').hidden && document.querySelector('${row('s2')}')`, 8));
  check('and a search', await P.js(`(() => { const t = performance.now(); $('serverFind').value = 'ژاپن'; $('serverFind').oninput(); return document.querySelectorAll('#serverList .server').length === 60 && performance.now() - t < 1500; })()`));
  await P.js(`$('serverFind').value = 'xyz'; $('serverFind').oninput()`); check('that may find nothing', await P.js(`$('serversSaid').textContent.includes('نیست') && !document.querySelector('.server')`)); await P.js(`$('serverFind').value = ''; $('serverFind').oninput()`);
  await P.js(`document.querySelector('.servers > .small').click()`); check('or all of it', await P.js(`document.querySelectorAll('.servers')[0].querySelectorAll('.server').length === 245`)); await P.shot('vpn-many.png', SHOTS);

  // ---- sizes, looks
  await set({ tunnel: { anew: true } }); await P.js(`unfolded.clear()`); await P.sees(`document.querySelectorAll('.server').length === 9`); await post('/api/vpn/fastest', {}, token); await says('از همه سریع‌تر', 15);
  for (const [w, h] of [[320, 568], [375, 667], [430, 932], [844, 390]]) {
    await size(w, h); await sleep(250);
    const poor = await P.js(`[...document.querySelectorAll('#vpnPage :is(button, input, textarea)')].filter((b) => b.offsetParent).filter((b) => { const r = b.getBoundingClientRect(); return (r.height < 43.5 && !b.classList.contains('switch')) || r.width < 43.5 || r.left < 0 || r.right > innerWidth + 1; }).map((b) => b.id || b.textContent || b.ariaLabel).join()`);
    check(`its buttons are for a finger, and nothing is wider than ${w} pixels`, !poor && await P.js(`document.documentElement.scrollWidth <= innerWidth && $('vpnPage').scrollWidth <= $('vpnPage').clientWidth`), poor);
    await P.shot(`vpn-${w}.png`, SHOTS); await P.js(`document.querySelectorAll('.servers')[1].scrollIntoView()`); await P.shot(`vpn-${w}-list.png`, SHOTS); await P.js(`$('vpnPage').scrollTo(0, 0)`);
  }
  await size(390, 844);
  check('every button has a name', await P.js(`[...document.querySelectorAll('#vpnPage :is(button, input, textarea)')].every((b) => b.getAttribute('aria-label') || b.labels?.length || b.textContent.trim())`));
  if (SHOTS) for (const n of [2, 3, 5, 6, 7]) { await P.js(`document.documentElement.dataset.theme = '${n}'`); await P.js(`document.querySelector('.servers').scrollIntoView()`); await P.shot(`vpn-theme-${n}.png`, SHOTS); }

  // ---- closed, slow, and going wrong
  await P.js(`back(); calls.length = 0`); await sleep(2500); check('closed, it asks nothing more', await P.js(`!calls.some((c) => /^vpn/.test(c))`), await P.js(`calls.join()`));
  await P.js(`window.lag = 1500; go('vpnPage')`); await sleep(400); await P.js(`calls.length = 0`); await sleep(3500); check('on a slow line one question waits for the other', await P.js(`calls.filter((c) => c === 'vpn').length <= 3`), await P.js(`calls.join()`));
  await pressRow('s3'); await sleep(900); check('an answer from before a tap does not undo it', await P.js(`tunnel.trying?.id === 's3'`)); await P.js(`window.lag = 0`); await says('«هلند ۱» وصل شدم', 10);
  await set({ tunnel: { empty: true } }); check('with no server it says what to do', await P.sees(`$('vpnServers').hidden && $('vpnFast').hidden && $('vpnText').textContent.includes('لینکش را')`, 8), await text('vpnText')); await P.shot('vpn-empty.png', SHOTS);
  await set({ tunnel: { anew: true } });

  // ---- a phone with the settings hidden: a switch, and nothing else of it
  const G = await open(390, 844, `localStorage.setItem('kashi-plain', '1');`); await G.sees(`state && !$('homeVpn').hidden`);
  check('at home is its switch', await G.js(`$('homeVpnText').textContent === 'روشن است' && $('homeVpnSwitch').getAttribute('aria-checked') === 'true' && !may('vpnPage')`)); await G.shot('vpn-home.png', SHOTS);
  await G.press('#homeVpnSwitch'); check('which turns it off', await until(async () => !(await tv()).vpn.wanted) && await G.sees(`$('homeVpnText').textContent === 'خاموش است'`));
  await G.press('#homeVpnSwitch'); check('and on', await G.sees(`$('homeVpnText').textContent === 'روشن است'`, 8) && (await tv()).vpn.wanted); check('and asks nothing about servers', await G.js(`!calls.some((c) => /^vpn\\//.test(c))`));
  await set({ tunnel: { empty: true } }); check('without a server there is none', await G.sees(`$('homeVpn').hidden`)); await set({ tunnel: { anew: true } }); await G.close();

  // ---- an older box
  await set({ noServers: true }); const O = await open(390, 844, `localStorage.removeItem('kashi-plain');`); await O.sees('state'); await O.js(`go('vpnPage')`);
  check('an older box has the page it had', await O.sees(`$('vpnText').textContent === 'روشن است: آلمان ۲' && $('vpnServers').hidden && $('vpnFast').hidden && $('importHint').hidden && $('vpnPast').hidden`), await O.js(`$('vpnText').textContent`));
  await O.fill({ config: 'vless://x' }); await O.press('#importForm button'); check('and the TV is asked for a yes', await O.sees(`$('toast').textContent.includes('تأییدش کن') && calls.includes('vpn/import') && !calls.some((c) => /^vpn(\\/add)?$/.test(c))`));
  await O.press('#vpnSwitch'); check('its switch works too', await until(async () => !(await tv()).vpn.wanted)); await O.shot('vpn-old.png', SHOTS);
})().catch((e) => check('the test ran to its end', false, e.stack)).finally(() => done('The VPN page', () => { sim.kill(); chrome?.close(); }));
