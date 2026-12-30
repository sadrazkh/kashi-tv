'use strict';
// «مصرف اینترنت»: how much internet the box has used, by app and by the VPN or past it (usage.js), in a real Chrome with the simulator as the box:
//   node tests/page-usage.js     It runs beside tests/page.js. SHOTS: a folder for its pictures.
// PART 1: the numbers, the days and the bars. 2: boxes that tell nothing, or do not know what day it is. 3 and 4: it fits every hand and can
// be read, in Persian and in English.
const { spawn } = require('child_process'), path = require('path');
const { browser, check, done, sleep, until, port } = require('./chrome.js');
const root = path.join(__dirname, '..'), PART = Number(process.env.PART || 0), PORT = port(8970 + PART), DEBUG = port(9540 + PART), runs = (n) => !PART || PART === n, SHOTS = process.env.SHOTS, box = `http://localhost:${PORT}`;
const TUBE = 'yt', VLC = 'vlc', ARABIC = /[\u0600-\u06ff]/;
let chrome, sim, mine;
const post = (p, o, t = mine) => fetch(box + p, { method: 'POST', headers: t ? { Authorization: 'Bearer ' + t } : {}, body: JSON.stringify(o) }).then(async (r) => ({ status: r.status, ...(await r.json()) }));
const tv = (o) => fetch(box + '/sim/tv', o && { method: 'POST', body: JSON.stringify(o) }).then((r) => r.json()), uses = (o) => tv({ usage: o });
const pair = async (name) => (await post('/api/pair', { code: await until(async () => { await tv({ focus: 4 }); return (await tv()).code; }), name }, '')).token;
const open = (token, { w = 390, h = 844, lang = 'fa' } = {}) => chrome.page(w, h, 2, true, `${box}/#k=${token}`, `localStorage.setItem('token', '${token}'); localStorage.setItem('kashi-lang', '${lang}');`);
const text = (p, id) => p.js(`$('${id}').innerText`), says = (p, id, t, s) => p.sees(`$('${id}').checkVisibility() && $('${id}').textContent.includes(${JSON.stringify(t)})`, s);
const toPage = (p) => p.js(`go('home'); go('more'); go('usagePage')`).then(() => p.sees(`tab === 'usagePage' && !moving && used && !usageAsks`));
/** So many days: chosen as a finger does it. */
const span = async (p, n) => { await p.js(`document.querySelector('[name=span][value="${n}"]').click()`); return p.sees(`span === ${n}`); };
/** The rows, as they are read. */
const rows = (p) => p.js(`[...$('usageList').children].map((l) => [l.querySelector('.words b').textContent, l.querySelector('.much').textContent, l.querySelector('small').textContent].join(' | '))`);
const bars = (p) => p.js(`[...$('usageBars').children].map((b) => ({ said: b.ariaLabel, on: b.classList.contains('on'), h: Object.fromEntries([...b.querySelectorAll('i')].map((i) => [i.className, Math.round(i.getBoundingClientRect().height)])), all: Math.round(b.querySelector('.pair').getBoundingClientRect().height) }))`);

async function numbers() {
  // eight days ago is no part of a week; today has all kinds
  await uses({ days: { 0: { [TUBE]: [0, 1.5], live: [.25, .25], films: [.5, 0], rest: [.01, .02], [VLC]: [.1, 0] }, 1: { [TUBE]: [1, 0], films: [2, 0] }, 3: { live: [0, 6] }, 8: { [VLC]: [10, 0] } } });
  const P = await open(mine); await P.sees('state'); await P.js(`go('more')`);
  check('its row says how much it is today', await P.sees(`!rowOf('usagePage').hidden && $('usageNow').textContent === 'امروز ۲٫۶ گیگابایت'`), await text(P, 'usageNow')); await toPage(P);
  check('a week is what one sees first', await P.js(`document.querySelector('[name=span]:checked').value === '7' && $('topName').textContent === 'مصرف اینترنت'`));
  check('all of it, and by the VPN or past it', await text(P, 'usageSum') === '۱۱٫۶ گیگابایت' && await text(P, 'usageDirect') === '۳٫۹ گیگابایت' && await text(P, 'usageVpn') === '۷٫۸ گیگابایت', [await text(P, 'usageSum'), await text(P, 'usageWays')].join());
  const week = await rows(P); check('what used it, the most first and the rest last', week.join('\n') === ['کاشی لایو | ۶٫۵ گیگابایت | ۶٫۳ گیگابایت با فیلترشکن', 'YouTube | ۲٫۵ گیگابایت | ۱٫۵ گیگابایت با فیلترشکن', 'فیلم‌ها | ۲٫۵ گیگابایت | با لینک، و از آرشیو خودت، بدون فیلترشکن', 'VLC | ۱۰۰ مگابایت | بدون فیلترشکن', 'بقیه | ۳۰ مگابایت | خود باکس، و کارهای پشت صحنه، ۲۰ مگابایت با فیلترشکن'].join('\n'), week.join('\n'));
  check('each with its picture', await P.js(`$('usageList').scrollIntoView({ block: 'end' })`) || await P.sees(`[...$('usageList').children].filter((l) => l.querySelector('.logo img')?.naturalWidth || l.querySelector('.logo svg')).length === 5 && $('usageList').querySelectorAll('.logo img').length === 2`)); await P.js(`$('usagePage').scrollTop = 0`);

  // ---- the bars
  const seven = await bars(P), high = seven[3];
  check('a bar for each day, with nothing for one that had nothing', seven.length === 7 && !Object.keys(seven[5 - 1].h).length && seven[4].said.endsWith(': هیچ') && Object.keys(seven[0].h).length === 0, JSON.stringify(seven));
  check('the highest fills it, and the others stand to it', high.h.vpn >= high.all - 1 && !high.h.direct && Math.abs(seven[5].h.direct / high.all - .5) < .03 && Math.abs((seven[6].h.direct + seven[6].h.vpn) / high.all - 2.63 / 6) < .04, JSON.stringify(seven));
  check('today is the one that is told', seven[6].on && await text(P, 'usageBar') === 'امروز: ۲٫۶ گیگابایت، ۱٫۸ گیگابایت با فیلترشکن', await text(P, 'usageBar'));
  check('the newest is where one\'s reading ends', await P.js(`$('usageBars').firstChild.getBoundingClientRect().left > $('usageBars').lastChild.getBoundingClientRect().left`));
  const touch = async (i) => { const [x, y] = await P.js(`(() => { const r = $('usageBars').children[${i}].getBoundingClientRect(); return [r.left + r.width / 2, r.top + 20]; })()`); await P.cdp('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x, y }] }); await P.cdp('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] }); };
  await touch(5); check('a finger on another tells that one', await says(P, 'usageBar', 'دیروز: ۳ گیگابایت، بدون فیلترشکن') && (await bars(P)).map((b) => Number(b.on)).join('') === '0000010', await text(P, 'usageBar'));
  await P.js(`$('usageBars').focus()`); for (const key of ['ArrowRight', 'ArrowRight']) await P.cdp('Input.dispatchKeyEvent', { type: 'keyDown', key, code: key }); check('and the arrows of a keyboard go along them', await says(P, 'usageBar', '۶ گیگابایت، همه با فیلترشکن'), await text(P, 'usageBar'));
  await P.shot('usage-week.png', SHOTS);

  await span(P, 1); check('one day needs no bars', await P.js(`$('usageChart').hidden`) && await text(P, 'usageSum') === '۲٫۶ گیگابایت' && (await rows(P)).length === 5);
  check('none of a day has a year', await P.js(`$('usageYear').hidden`));
  await span(P, 30); const month = await bars(P); check('thirty days', month.length === 30 && await text(P, 'usageSum') === '۲۱٫۶ گیگابایت' && month[21].h.direct >= month[21].all - 1 && month[29].on, JSON.stringify([month.length, month[21]]));
  check('since when is said where it is not all of them', await says(P, 'usageSince', 'شمرده شده')); await touch(21); check('thin ones are hit all the same', await says(P, 'usageBar', '۱۰ گیگابایت'), await text(P, 'usageBar'));

  // ---- it goes on
  await span(P, 7); const list = await P.js(`window.was = $('usageList').firstChild; $('usageList').childElementCount`); await uses({ days: { 0: { [TUBE]: [0, 4] } } });
  check('it is asked again while one looks', await P.sees(`$('usageSum').textContent === '۴ گیگابایت'`, 25), await text(P, 'usageSum')); check('and in the row', (await rows(P)).join() === 'YouTube | ۴ گیگابایت | همه با فیلترشکن' && list === 5, (await rows(P)).join());
  await uses({ days: { 0: { [TUBE]: [1, 0] }, 1: { rest: [.2, 0] } } }); await toPage(P); await P.sees(`$('usageSum').textContent.startsWith('۱٫۲')`, 25); check('without a VPN no word is said of one', await P.js(`$('usageWays').hidden && !$('usageList').textContent.includes('فیلترشکن') && !$('usageBar').textContent.includes('فیلترشکن')`), (await rows(P)).join());

  // ---- more than a month of it
  await uses({ days: null }); await toPage(P); await P.sees(`!$('usageYear').hidden`, 25); await span(P, 365); const year = await bars(P);
  check('a year goes by months', year.length >= 2 && year.length <= 3 && year.every((b) => /^[^۰-۹]+ [۰-۹]{4}: /.test(b.said) && Object.keys(b.h).length === 2), JSON.stringify(year.map((b) => b.said))); await P.shot('usage-year.png', SHOTS); await P.close();
}

async function others() {
  await uses({ days: null }); const P = await open(mine); await P.sees('state'); const row = (gone, s) => P.sees(`rowOf('usagePage').hidden === ${gone}`, s);
  check('it is there', await row(false)); await uses({ none: true }); check('a box that does not tell has no such row', await row(true, 12)); await P.js(`go('more'); go('usagePage')`); check('and no page', await P.js(`tab === 'more'`));
  const r = await fetch(box + '/api/usage', { headers: { Authorization: 'Bearer ' + mine } }); check('asked all the same it says why', r.status === 409 && (await r.json()).error.includes('مصرف'));
  await uses({ none: false }); await tv({ noUsage: true }); check('an older one has none either', await row(true, 12)); await tv({ noUsage: false }); await row(false, 12);
  await uses({ unknown: true }); await toPage(P); check('it does not know what day it is', await says(P, 'usageSaid', 'نمی‌داند امروز چه روزی است', 25) && await P.js(`$('usageAll').hidden`));
  await uses({ unknown: false, days: {} }); check('nothing yet', await says(P, 'usageSaid', 'هنوز چیزی شمرده نشده', 25) && await P.js(`$('usageNow').textContent === 'امروز هنوز هیچ'`));
  await uses({ days: { 0: { 'app.gone': [.3, 0] } } }); check('an app that is gone by now', await P.sees(`$('usageList').textContent.includes('یک برنامه‌ی دیگر')`, 25)); check('and one day is enough', await P.js(`$('usageSaid').textContent === '' && !$('usageAll').hidden`));
  await P.js(`localStorage.setItem('kashi-plain', '1'); drawTabs(); go('home'); go('usagePage')`); check('a phone without the settings has no way here', await P.js(`tab === 'home'`)); await P.close();
}

const POOR = (id) => `(() => [$('${id}'), ...$('${id}').querySelectorAll('*')].filter((e) => { const r = e.getBoundingClientRect(); return r.width && e.checkVisibility() && !e.closest('svg') && !e.closest('.chips') && (r.left < -1 || r.right > document.documentElement.clientWidth + 1
  || (e.matches('button, .pick > label, input:not([type=radio])') && (r.height < 43.5 || r.width < 43.5)) || (e.matches('button, .pick span, input[type=time]') && e.scrollWidth > e.clientWidth + 1)); }).map((e) => e.tagName + '#' + (e.id || e.textContent.trim().slice(0, 30))).concat($('${id}').scrollWidth > $('${id}').clientWidth + 1 ? 'it is too wide' : []).join('; '))()`;
/** What of it is hard to read: its contrast is below 4.5. */
const DIM = `(() => { const of = (c) => { const [r, g, b] = c.match(/[\\d.]+/g).map((x) => { x /= 255; return x <= .03928 ? x / 12.92 : ((x + .055) / 1.055) ** 2.4; }); return .2126 * r + .7152 * g + .0722 * b; }, back = (e) => { for (; e; e = e.parentElement) { const c = getComputedStyle(e).backgroundColor; if (!/, 0\\)$|transparent/.test(c)) return c; } return getComputedStyle(document.documentElement).backgroundColor; };
  return [...document.querySelectorAll('#usagePage *')].filter((e) => e.checkVisibility() && !e.closest('svg, .logo') && [...e.childNodes].some((n) => n.nodeType === 3 && n.data.trim())).map((e) => { const a = of(getComputedStyle(e).color), b = of(back(e)); return [(Math.max(a, b) + .05) / (Math.min(a, b) + .05), e.id || e.textContent.slice(0, 20)]; }).filter(([n]) => n < 4.5).map(([n, s]) => s + ' ' + n.toFixed(1)).join('; '); })()`;
async function held(lang) {
  await uses({ days: null }); const P = await open(mine, { lang }), end = lang === 'en' ? '-en' : ''; await P.sees('state');
  for (const [w, h, big] of [[320, 568, 18], [844, 390, 18], [390, 844, 24], [320, 568, 26]]) {
    await P.cdp('Emulation.setDeviceMetricsOverride', { width: w, height: h, deviceScaleFactor: 2, mobile: true }); await P.js(`document.documentElement.style.fontSize = '${big}px'`); const poor = []; await toPage(P);
    for (const n of [1, 7, 30, 365]) { await span(P, n); await sleep(150); const s = await P.js(POOR('usagePage')); if (s) poor.push(n + ': ' + s); if (big !== 18) await P.shot(`usage-${w}-${big}-${n}${end}.png`, SHOTS); }
    check(`it fits ${w}×${h} with letters of ${big}${end}`, !poor.length, poor.join('\n'));
  }
  await P.cdp('Emulation.setDeviceMetricsOverride', { width: 390, height: 844, deviceScaleFactor: 2, mobile: true }); await P.js(`document.documentElement.style.fontSize = ''`); await toPage(P); await span(P, 7);
  if (lang === 'en') {
    const left = []; for (const n of [1, 7, 30, 365]) { await span(P, n); left.push(...(await P.js(`[...$('usagePage').querySelectorAll('*'), rowOf('usagePage'), ...rowOf('usagePage').querySelectorAll('*')].flatMap((e) => [e.ariaLabel, ...[...e.childNodes].filter((x) => x.nodeType === 3).map((x) => x.data)]).filter(Boolean)`)).filter((t) => ARABIC.test(t))); }
    check('no word of it is left in Persian', !left.length, left.join('\n')); await span(P, 7); check('in English it is said as one says it', /^Today: [\d.]+ (GB|MB), [\d.]+ (GB|MB) with VPN$/.test(await text(P, 'usageBar')) && (await rows(P)).some((r) => r.startsWith('Everything else |')) && /^Today [\d.]+ GB$|^[\d.]+ GB today$/.test(await P.js(`$('usageNow').textContent`)), [await text(P, 'usageBar'), await P.js(`$('usageNow').textContent`), ...await rows(P)].join('\n'));
    check('and goes from left to right', await P.js(`$('usageBars').firstChild.getBoundingClientRect().left < $('usageBars').lastChild.getBoundingClientRect().left`)); return P.close();
  }
  await P.shot('phone-usage.png', SHOTS);
  const dim = []; for (let t = 1; t <= 9; t++) { await post('/api/theme', { theme: t }); if (!await P.sees(`document.documentElement.dataset.theme === '${t}'`)) dim.push(`${t}: it did not come`); await toPage(P); await span(P, 7); await sleep(60); const s = await P.js(DIM); if (s) dim.push(`${t}: ${s}`); await P.shot(`usage-theme-${t}.png`, SHOTS); }
  check('in all nine themes it can be read', !dim.length, dim.join('\n')); await P.close();
}

(async () => {
  sim = spawn(process.execPath, [path.join(root, 'sim/server.js')], { env: { ...process.env, PORT }, stdio: 'inherit' }); await until(() => tv().catch(() => null)); chrome = await browser(DEBUG); mine = await pair('صدرا');
  if (runs(1)) await numbers();
  if (runs(2)) await others();
  if (runs(3)) await held('fa');
  if (runs(4)) await held('en');
})().catch((e) => check('all of it was gone through', false, e.stack)).finally(() => done('How much internet it has used', () => { chrome?.close(); sim?.kill(); }));
