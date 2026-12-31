'use strict';
// «کاشی فیلم»: where a phone gives the box its server's address, and the way from there to the TV and to its own page (vod.js), in a real Chrome
// with the simulator as the box:  node tests/page-vod.js     SHOTS: a folder for its pictures.
const { spawn } = require('child_process'), path = require('path');
const { browser, check, done, sleep, until, port } = require('./chrome.js');
const root = path.join(__dirname, '..'), PORT = port(9001), DEBUG = port(9581), SHOTS = process.env.SHOTS, box = `http://localhost:${PORT}`, VOD = 'ir.kashi.vod', HOST = 'film.example.com';
let chrome, sim, mine;
const post = (p, o, t = mine) => fetch(box + p, { method: 'POST', headers: t ? { Authorization: 'Bearer ' + t } : {}, body: JSON.stringify(o) }).then(async (r) => ({ status: r.status, ...(await r.json()) }));
const tv = (o) => fetch(box + '/sim/tv', o && { method: 'POST', body: JSON.stringify(o) }).then((r) => r.json());
const pair = async (name) => (await post('/api/pair', { code: await until(async () => { await tv({ focus: (await tv()).tiles.length }); return (await tv()).code; }), name }, '')).token;
const open = (token, { w = 390, h = 844, lang = 'fa' } = {}) => chrome.page(w, h, 2, true, `${box}/#k=${token}`, `localStorage.setItem('token', '${token}'); localStorage.setItem('kashi-lang', '${lang}');`);
const seen = (p, id) => p.js(`$('${id}').checkVisibility()`), text = (p, id) => p.js(`$('${id}').innerText`);
const toPage = (p) => p.js(`go('home'); go('more'); go('vodPage')`).then(() => p.sees(`tab === 'vodPage' && !moving`));
const write = (p, url) => p.js(`$('vodUrl').value = ${JSON.stringify(url)}; $('vodGo').click()`), over = (p) => p.sees('!vodBusy', 15);
const POOR = `(() => [...$('vodPage').querySelectorAll('*')].filter((e) => { const r = e.getBoundingClientRect(); return r.width && e.checkVisibility() && (r.left < -1 || r.right > document.documentElement.clientWidth + 1
  || (e.matches('button, input') && (r.height < 43.5 || r.width < 43.5)) || (e.matches('button') && e.scrollWidth > e.clientWidth + 1)); }).map((e) => e.tagName + '#' + (e.id || e.textContent.trim().slice(0, 30))).concat($('vodPage').scrollWidth > $('vodPage').clientWidth + 1 ? 'it is too wide' : []).join('; '))()`;

async function given() {
  const P = await open(mine); await P.sees('state'); await P.js(`go('more')`);
  check('its row says that it has no address yet', await P.sees(`!rowOf('vodPage').hidden && $('vodNow').textContent === 'هنوز نشانی ندارد'`), await text(P, 'vodNow'));
  await P.js(`go('home'); go('films')`); await P.sees(`tab === 'films'`); check('until then nothing of it is with the films', !await seen(P, 'vodHere'));
  await toPage(P); check('its page asks for the address and says what it is for', await seen(P, 'vodForm') && await seen(P, 'vodHow') && !await seen(P, 'vodKnown') && !await seen(P, 'vodOff') && await text(P, 'topName') === 'کاشی فیلم');
  await P.shot('vod-ask.png', SHOTS);
  const tiles = (await tv()).tiles.length;
  await write(P, 'gone.example.com'); await over(P); check('one that is not reached is told, and what was written stays', (await text(P, 'vodSaid')).includes('نرسید') && await P.js(`$('vodUrl').value`) === 'gone.example.com' && await seen(P, 'vodForm'));
  await write(P, 'https://other.example.com'); await over(P); check('and one that is something else', (await text(P, 'vodSaid')).includes('پشت این نشانی کاشی فیلم نیست'));
  await tv({ vodWait: 900 }); await write(P, HOST + '/admin'); check('while the TV looks nothing can be pressed twice', await P.sees(`vodBusy && $('vodGo').disabled && $('vodSaid').textContent.includes('دارد نگاه می‌کند')`)); await over(P); await tv({ vodWait: 0 });
  check('then it is there, by its server alone', await P.sees(`$('vodIs').textContent === '${HOST}' && $('vodKnown').checkVisibility() && !$('vodForm').checkVisibility() && $('vodOff').checkVisibility()`) && await text(P, 'vodSaid') === '', await text(P, 'vodPage'));
  await P.shot('vod-given.png', SHOTS);
  const now = await tv(); check('the TV has its tile', now.tiles.length === Math.min(5, tiles + 1) && now.tiles.some((t) => t.target === VOD), JSON.stringify(now.tiles.map((t) => t.target)));
  await P.js(`go('more')`); check('the row says which', await text(P, 'vodNow') === HOST);

  // ---- with the films
  await P.js(`go('home'); go('films')`); check('with the films are both ways to it', await P.sees(`$('vodHere').checkVisibility()`) && await P.js(`$('vodPhone').href === 'https://${HOST}/' && $('vodPhone').target === '_blank' && $('vodPhone').rel.includes('noreferrer')`));
  await P.shot('vod-films.png', SHOTS); await P.js(`$('vodOpen').click()`); check('and a press opens it on the TV', await until(async () => (await tv()).showing === 'کاشی فیلم'));

  // ---- another phone, without the settings
  const Q = await open(await pair('مادر')); await Q.sees('state'); await Q.js(`localStorage.setItem('kashi-plain', '1'); drawTabs(); go('films')`);
  check('a phone without the settings has it with the films', await Q.sees(`$('vodHere').checkVisibility()`)); await Q.js(`go('home'); go('vodPage')`); check('and has no way to its address', await Q.js(`tab === 'home'`)); await Q.js(`localStorage.removeItem('kashi-plain')`); await Q.close();

  // ---- another address, and none
  await toPage(P); await P.js(`$('vodChange').click()`); check('to change it, it stands there to be written over', await seen(P, 'vodForm') && await P.js(`$('vodUrl').value === 'https://${HOST}' && document.activeElement === $('vodUrl') && !unsaved()`));
  await P.js(`$('vodUrl').value = 'x'`); check('what is half written is not lost to a newer page', await P.js('unsaved()'));
  await write(P, 'film2.example.com:8443'); await over(P); check('the other one', await P.sees(`$('vodIs').textContent === 'film2.example.com:8443'`));
  await P.js(`window.confirm = () => false; $('vodOff').click()`); await sleep(200); check('it is not taken away by a slip', await seen(P, 'vodKnown'));
  await P.js(`window.confirm = () => true; $('vodOff').click()`); await over(P); check('taken away, it is asked for again', await P.sees(`$('vodForm').checkVisibility() && !$('vodOff').checkVisibility() && $('vodUrl').value === ''`));
  await P.js(`go('home'); go('films')`); check('and is gone from the films and the TV', !await seen(P, 'vodHere') && !(await tv()).tiles.some((t) => t.target === VOD));
  await tv({ noVod: true }); await P.js('refresh()'); check('a Kashi that was made without it shows no row', await P.sees(`rowOf('vodPage').hidden`, 12)); await P.js(`go('home'); go('more'); go('vodPage')`); check('and has no such page', await P.js(`tab === 'more'`)); await tv({ noVod: false }); await P.close();
}

async function held(lang) {
  const P = await open(mine, { lang }); await P.sees('state');
  for (const url of ['', 'a-rather-long-name-for-a-server.films.example.com']) {
    await post('/api/vod', { url }); await P.js('refresh()'); await P.sees(`vodUrl() === '${url && 'https://' + url}'`);
    for (const [w, h, big] of [[320, 568, 18], [844, 390, 18], [320, 568, 26]]) {
      await P.cdp('Emulation.setDeviceMetricsOverride', { width: w, height: h, deviceScaleFactor: 2, mobile: true }); await P.js(`document.documentElement.style.fontSize = '${big}px'`); await toPage(P); if (url) await P.js(`$('vodChange').click()`); await sleep(150);
      const poor = await P.js(POOR); check(`${lang}: it fits ${w}×${h} with letters of ${big}, ${url ? 'with' : 'without'} an address`, !poor, poor); if (w === 320 && big === 26) await P.shot(`vod-small-${lang}${url ? '' : '-ask'}.png`, SHOTS);
    }
  }
  if (lang === 'en') {
    const left = await P.js(`[$('vodPage'), $('vodHere'), rowOf('vodPage')].flatMap((m) => [m, ...m.querySelectorAll('*')]).flatMap((e) => [e.ariaLabel, ...[...e.childNodes].filter((x) => x.nodeType === 3).map((x) => x.data)]).filter((s) => /[\\u0600-\\u06ff]/.test(s || ''))`); check('no word of it is left in Persian', !left.length, left.join('\n'));
    await P.js(`$('vodUrl').value = 'gone.example.com'; $('vodGo').click()`); await over(P); check('nor of what the TV says', (await text(P, 'vodSaid')).startsWith('The TV could not reach'), await text(P, 'vodSaid'));
  }
  await P.js(`document.documentElement.style.fontSize = ''`); await P.close();
}

(async () => {
  sim = spawn(process.execPath, [path.join(root, 'sim/server.js')], { env: { ...process.env, PORT }, stdio: 'inherit' }); await until(() => tv().catch(() => null)); chrome = await browser(DEBUG); mine = await pair('صدرا');
  await given(); await held('fa'); await held('en');
})().catch((e) => check('all of it was gone through', false, e.stack)).finally(() => done('Kashi Film', () => { chrome?.close(); sim?.kill(); }));
