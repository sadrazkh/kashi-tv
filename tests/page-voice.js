'use strict';
// Voice and video messages for the TV (voice.js) in a real Chrome, with its pretend microphone and camera and the simulator as the box:
//   node tests/page-voice.js     It runs beside tests/page.js. SHOTS: a folder for its pictures.
// PART 1: recorded, heard and sent. 2: what became of them, a box and a phone of every kind. 3: the phones' app as it is published
// (tools/site.js) with its own content policy, and two TVs.
const { spawn } = require('child_process'), crypto = require('crypto'), fs = require('fs'), http = require('http'), os = require('os'), path = require('path');
const { browser, check, done, sleep, until, port } = require('./chrome.js'), { site } = require('../tools/site.js');
const root = path.join(__dirname, '..'), PART = Number(process.env.PART || 0), PORT = port(8910 + PART), DEBUG = port(9480 + PART), runs = (n) => !PART || PART === n, SHOTS = process.env.SHOTS;

/** A box: the simulator. */
class Tv {
  constructor(at, print) { Object.assign(this, { at, print, box: `http://localhost:${at}` }); }
  post(p, o, t) { return fetch(this.box + p, { method: 'POST', headers: t ? { Authorization: 'Bearer ' + t } : {}, body: Buffer.isBuffer(o) ? o : JSON.stringify(o) }).then(async (r) => ({ status: r.status, ...(await r.json()) })); }
  tv(o) { return fetch(this.box + '/sim/tv', o && { method: 'POST', body: JSON.stringify(o) }).then((r) => r.json()); }
  voice(o) { return this.tv(o && { voice: o }).then((s) => s.voice); }
  /** What lies on it, the newest first. */
  async all() { return (await this.voice()).all.sort((a, b) => b.at - a.at); }
  async pair(name) { return (await this.post('/api/pair', { code: await until(async () => { await this.tv({ focus: 4 }); return (await this.tv()).code; }), name })).token; }
  async start(site = '') {
    this.sim = spawn(process.execPath, [path.join(root, 'sim/server.js')], { env: { ...process.env, PORT: this.at, HERE: `192.168.1.5-${this.print}`, SITE: site }, stdio: 'inherit' }); kids.push(this.sim); await until(() => this.tv());
    this.token = await this.pair('صدرا'); return this;
  }
}
const kids = []; let chrome, web, dir;
const HOUR = 36e5, MINUTE = 6e4, WEBM = '\x1a\x45\xdf\xa3', ARABIC = /[\u0600-\u06ff]/;
/** All that the phone was asked to open is counted: what is still open. [say]: what its owner, or the phone itself, answers instead. */
const EARS = `window.lent = []; window.say = null; window.late = 0; if (navigator.mediaDevices) { const ears = navigator.mediaDevices.getUserMedia.bind(navigator.mediaDevices);
  navigator.mediaDevices.getUserMedia = async (o) => { window.wish = o; if (late) await new Promise((r) => setTimeout(r, late)); if (say) throw new DOMException('no', say); const s = await ears(o); lent.push(s); return s; }; }
  window.live = () => lent.flatMap((s) => s.getTracks()).filter((t) => t.readyState === 'live').map((t) => t.kind).sort().join();
  window.toldMe = []; window.yes = true; window.confirm = (t) => { toldMe.push(t); return yes; }; window.hide = (on) => { Object.defineProperty(document, 'hidden', { get: () => on, configurable: true }); document.dispatchEvent(new Event('visibilitychange')); };`;
/** What is cut off, beside the screen, or too small for a finger, in [root]. */
const POOR = (root) => `(() => [...$('${root}').querySelectorAll('*')].filter((e) => { const r = e.getBoundingClientRect(); return r.width && e.checkVisibility() && !e.closest('svg') && (r.left < -1 || r.right > document.documentElement.clientWidth + 1 || (/^(BUTTON|B|SMALL|SPAN|P|H2|A)$/.test(e.tagName) && e.scrollWidth > e.clientWidth + 2) || (e.matches('button, a') && r.height < 44)); })
  .map((e) => e.tagName + '#' + (e.id || e.textContent.trim().slice(0, 30))).concat($('${root}').scrollWidth > document.documentElement.clientWidth ? 'it is too wide' : []).join('; '))()`;
const size = (p, w, h) => p.cdp('Emulation.setDeviceMetricsOverride', { width: w, height: h, deviceScaleFactor: 2, mobile: true });
const text = (p, id) => p.js(`$('${id}').innerText`), says = (p, id, t, s) => p.sees(`$('${id}').checkVisibility() && $('${id}').textContent.includes(${JSON.stringify(t)})`, s), step = (p, s, seconds) => p.sees(`tape?.step === '${s}'`, seconds);
const rows = (p) => p.js(`[...$('voices').children].map((l) => [...l.querySelectorAll('b, small, button')].filter((e) => e.checkVisibility() && e.textContent).map((e) => e.textContent).join(' | '))`);
/** The first row says it. */
const tells = (p, t, s) => p.sees(`$('voices').firstElementChild?.innerText.includes(${JSON.stringify(t)})`, s);
/** As a finger does it: no page may make a sound before one. */
const play = (p) => p.cdp('Runtime.evaluate', { expression: `$('tapePlay').click()`, userGesture: true });
/** Sent; the page can be tapped again once the sheet is gone. */
const send = (p) => p.press('#tapeSend').then(() => p.sees('!tape'));
const toPage = (p) => p.js(`go('home'); go('more'); go('sayPage')`).then(() => p.sees(`tab === 'sayPage' && !moving && mail`));
const ready = (p) => p.js(`navigator.mediaDevices ? 1 : 0`);
const boom = (p) => p.js(`$('voices').querySelector('img')`);

async function recorded() {
  const A = await new Tv(PORT, 'ab'.repeat(32)).start(), { token } = A;
  const P = await chrome.page(390, 844, 2, true, `${A.box}/#k=${token}`, `localStorage.setItem('token', '${token}'); ${EARS}`), live = () => P.js('live()');
  await P.sees('state'); await P.js(`go('more')`); check('its row among the settings speaks of voice', await says(P, 'sayLine', 'صدا و ویدیو')); await toPage(P);
  check('two big buttons stand right under the sentence for the TV', await P.js(`(() => { const at = (id) => $(id).getBoundingClientRect(), a = at('voiceSound'), b = at('voiceVideo'); return a.top > at('sayForm').bottom && a.bottom < at('remindersPart').top && a.height > 90 && b.height > 90 && a.width > 150 && !$('remindersPart').hidden; })()`));
  check('and nothing is opened by looking at them', !await live() && await P.js(`!lent.length && !tape`));

  // ---- a voice
  await P.press('#voiceSound'); check('a sheet opens, with the page behind it at rest', await step(P, 'ready') && await P.js(`!$('tapeOver').hidden && $('tape').contains(document.activeElement) && $('sayPage').inert && $('tape').getAttribute('role') === 'dialog'`) && !await live());
  await P.press('#tapeGo'); check('a tap begins, with the phone\'s own help against echo and noise', await step(P, 'on') && await live() === 'audio' && await P.js(`wish.audio.echoCancellation && wish.audio.noiseSuppression && !wish.video`), await live());
  await P.press('#tapeGo'); check('a second tap in the same breath does not end it', await P.js(`tape.step === 'on'`)); await P.sees(`performance.now() - tape.began > 2700`);
  check('the time is written large, and is not read out each second', await P.js(`$('tapeTime').textContent === '۰:۰۲' && parseFloat(getComputedStyle($('tapeTime')).fontSize) > 40 && $('tapeTime').getAttribute('role') === 'timer' && !$('tapeTime').hasAttribute('aria-live')`), await text(P, 'tapeTime')); await P.shot('phone-voice-record.png', SHOTS);
  await P.press('#tapeGo'); check('the next one ends it', await step(P, 'done') && await says(P, 'tapeHint', 'یک بار گوشش کن')); check('and the microphone is let go of before it is heard', !await live(), await live());
  check('nothing has left the phone yet', !(await A.all()).length && await P.js(`UNSAVED.some((f) => f())`)); const long = await P.js(`drafts.get(token).seconds`); check('it is as long as it was', long === 3, long);
  await play(P); check('it is heard, and can be stopped', await P.sees(`shown.p.currentTime > .4 && !shown.p.paused && !shown.p.error && $('tapePlay').textContent === 'نگه‌دار'`), await P.js(`JSON.stringify([shown.p.currentTime, shown.p.error?.message])`)); check('to its end', await P.sees(`shown.p.ended && $('tapePlay').textContent === 'گوش کن'`, 12));

  // ---- a wrong step loses nothing
  await P.js(`document.activeElement.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))`); check('closed by a mistake it waits on the page', await P.sees(`!tape && $('tapeOver').hidden && !$('sayPage').inert && !$('voiceDraft').hidden && $('voiceKeys').hidden`) && await says(P, 'draftName', 'پیام صوتی، ۰:۰۳') && await says(P, 'voiceDraft', 'هنوز نفرستاده‌ای')); await P.shot('voice-draft.png', SHOTS);
  await P.js(`yes = false`); await P.press('#draftBin'); check('to throw it away is asked first', await P.js(`toldMe.length === 1 && drafts.size === 1`)); await P.js(`yes = true; toldMe.length = 0`);
  await P.press('#draftOpen'); check('and there it is again', await step(P, 'done')); await P.press('#tapeAnew'); check('to begin anew keeps it until there is another', await step(P, 'ready') && await P.js(`drafts.size === 1 && !$('tapeOld').hidden`)); await P.press('#tapeOld'); await step(P, 'done');

  // ---- sent
  const sum = await P.js(`drafts.get(token).blob.arrayBuffer().then((b) => b.byteLength + ' ' + drafts.get(token).blob.type)`); await A.voice({ soon: 1500 });
  await send(P); check('sent, the sheet closes and it stands on the page', await P.sees(`!tape && $('voices').childElementCount === 1 && !$('voiceKeys').hidden`)); check('it is said that it arrived', await tells(P, 'رسید. چند لحظه‌ی دیگر روی تلویزیون پخش می‌شود.'), (await rows(P)).join());
  const one = (await A.all())[0]; check('the box has all of it: a real recording', one.got === one.size && `${one.size} audio/webm` === sum && one.head.startsWith(WEBM) && one.size > 6000 && one.size < 100000 && one.kind === 'sound' && one.seconds === 3, `${sum} ${JSON.stringify(one)}`);
  check('it comes on the TV, and that is said', await tells(P, 'روی تلویزیون است و هنوز «دیدم» زده نشده', 12), (await rows(P)).join()); await A.voice({ pressed: true }); check('and when it was seen', await tells(P, 'دیده شد: امروز'), (await rows(P)).join());
  await P.press('#voices button'); check('it can come once more', await until(async () => ['waiting', 'there'].includes((await A.all())[0].state)) && await tells(P, 'رسید.')); await tells(P, 'روی تلویزیون است', 12); await A.voice({ pressed: true }); await tells(P, 'دیده شد');
  await P.js(`toldMe.length = 0; $('voices').querySelectorAll('button')[2].click()`); check('one that was seen is deleted without a question', await until(async () => !(await A.all()).length) && await P.sees(`!$('voices').childElementCount`) && !await P.js(`toldMe.length`));

  // ---- a video
  await P.press('#voiceVideo'); check('for a video the camera shows its picture at once', await step(P, 'ready') && await P.sees(`$('tapeEye').videoWidth > 0 && !$('tapeEye').paused`) && await live() === 'audio,video', await live());
  check('in the size and pace that travels well', await P.js(`wish.video.width.ideal === 1280 && wish.video.height.ideal === 720 && wish.video.facingMode === 'user' && $('tapeEye').videoWidth === 1280`), await P.js(`$('tapeEye').videoWidth`)); check('mirrored, and without a sound of its own', await P.js(`new DOMMatrix(getComputedStyle($('tapeEye')).transform).a === -1 && $('tapeEye').muted`));
  await P.shot('voice-camera.png', SHOTS); check('there is a button for the other camera', await P.sees(`!$('tapeTurn').hidden`)); await P.press('#tapeTurn'); check('that one is no mirror, and the first is let go of', await P.sees(`tape.step === 'ready' && wish.video.facingMode === 'environment' && !$('tapeEye').classList.contains('mirror')`) && await live() === 'audio,video', await live()); await P.press('#tapeTurn'); await P.sees(`wish.video.facingMode === 'user' && tape.step === 'ready'`);
  await P.press('#tapeGo'); await step(P, 'on'); check('while it records only its end can be tapped', await P.js(`$('tapeTurn').hidden && $('tapeGallery').hidden && $('tapeGo').textContent === 'تمام شد'`)); await P.sees(`performance.now() - tape.began > 3100`); await P.press('#tapeGo');
  check('it ends, and camera and microphone are let go of', await step(P, 'done') && !await live(), await live()); check('it shows itself before it plays, as an iPhone would not', await P.js(`shown.p.poster.startsWith('data:image/jpeg') && shown.p.playsInline`)); await P.shot('voice-video-done.png', SHOTS);
  await play(P); check('it can be watched, and is no mirror', await P.sees(`shown.p.currentTime > .4 && shown.p.videoWidth === 1280 && !shown.p.error`) && await P.js(`getComputedStyle(shown.p).transform === 'none'`), await P.js(`JSON.stringify([shown.p.currentTime, shown.p.videoWidth, shown.p.error?.message])`));
  await send(P); const film = await until(async () => { const m = (await A.all())[0]; return m?.kind === 'video' && m.got === m.size && m; }), raw = Buffer.from(await fetch(`${A.box}/sim/voice?id=${film?.id}`).then((r) => r.arrayBuffer()));
  check('the box has a real video, with its sound', raw.includes('V_VP8') && raw.includes('A_OPUS') && film.head.startsWith(WEBM) && film.size > 50000 && film.size < 3e6 && film.seconds >= 3, `${film?.size} ${film?.seconds}`); const clip = path.join(dir, 'clip.webm'); fs.writeFileSync(clip, raw);

  // ---- from the gallery, over a line that breaks
  await A.voice({ put: [], soon: 200 }); await P.press('#voiceVideo'); await step(P, 'ready'); await P.press('#tapeGallery'); check('the gallery gets the camera too', !await live(), await live()); await P.files('#voiceGal', [clip]);
  check('a ready video is shown', await step(P, 'done') && await P.sees(`shown.p.videoWidth === 1280`) && !await live() && await P.js(`$('tapeAnew').textContent === 'یکی دیگر'`)); await P.press('#tapeShut'); await P.sees('!tape'); await P.js(`drafts.clear(); drawVoice()`);
  const big = crypto.randomBytes(5e6), film5 = path.join(dir, 'big.mp4'), md5 = crypto.createHash('md5').update(big).digest('hex'); fs.writeFileSync(film5, big);
  const pick = async () => { await P.press('#voiceVideo'); await step(P, 'ready'); await P.files('#voiceGal', [film5]); return step(P, 'done'); };
  await pick(); check('what this phone cannot play can be sent all the same', await says(P, 'tapeHint', 'نمی‌تواند پخشش کند') && await P.js(`$('tapePlay').hidden && !$('tapeSend').hidden`));
  await A.tv({ cut: 4 }); await send(P); check('it is told how far it is', await tells(P, '٪ از ۵ مگابایت') || await tells(P, 'منتظر وصل شدن'), (await rows(P)).join()); await P.js(`go('home')`); check('one may do something else meanwhile', await P.sees(`tab === 'home'`)); check('a line that broke in the middle leaves no hole and nothing twice', await until(async () => (await A.all())[0]?.sum === md5, 25), JSON.stringify((await A.all())[0])); check('its length is not made up', (await A.all())[0].seconds === 0);
  check('it is said wherever one is', await says(P, 'toast', 'پیامت به تلویزیون رسید')); await toPage(P);
  // after an hour without a piece the box has let go of it
  await A.voice({ put: [] }); await pick(); await A.tv({ cut: 1000 }); await send(P); check('without a line it says what it waits for', await tells(P, 'منتظر وصل شدن به تلویزیون', 12), (await rows(P)).join()); check('and the phone keeps the page', await P.js(`UNSAVED.some((f) => f())`)); await A.voice({ put: [] }); await A.tv({ cut: 0 });
  check('a half that the box has let go of is sent from its beginning', await until(async () => (await A.all())[0]?.sum === md5, 25), JSON.stringify(await A.all()));
  await A.voice({ put: [] }); await pick(); await A.tv({ cut: 1000 }); await send(P); await tells(P, 'منتظر وصل شدن', 12); await P.js(`toldMe.length = 0; $('voices').querySelectorAll('button')[2].click()`); await A.tv({ cut: 0 }); check('one that is on its way can be taken back, and the box forgets its half', await P.sees(`toldMe.length === 1 && !parcels.length`, 12) && !(await A.all()).length);
  // its last piece was there, only the answer was lost, and then the line is gone
  await A.voice({ put: [], soon: 6e5 }); await P.press('#voiceSound'); await step(P, 'ready'); await P.press('#tapeGo'); await step(P, 'on'); await sleep(1300); await P.press('#tapeGo'); await step(P, 'done'); await A.tv({ cut: 1 });
  await P.js(`window.real = ask; ask = (path, ...o) => (window.shut && path.startsWith('voice/remove') ? Promise.reject(new TypeError('gone')) : real(path, ...o)); window.shut = true; const give0 = give; give = async (...o) => { await give0(...o); await new Promise((r) => setTimeout(r, 1500)); }`);
  await send(P); await until(async () => (await A.all())[0]?.state === 'waiting'); await P.js(`stayOn()`); check('while it goes the phone stays on', await P.sees(`!!voiceLock`)); await P.js(`toldMe.length = 0; $('toast').textContent = ''; $('voices').querySelectorAll('button')[2].click()`); check('one that has arrived whole meanwhile is not called deleted before it is', await tells(P, 'از آن هم پاک می‌شود', 12) && await P.js(`$('toast').textContent !== 'پاک شد'`) && (await A.all()).length === 1, (await rows(P)).join());
  check('the phone may sleep meanwhile', await P.js(`!voiceLock && !!navigator.wakeLock`));
  await P.js(`window.shut = false`); check('and goes from the TV as soon as there is a way', await says(P, 'toast', 'پاک شد', 12) && !(await A.all()).length && await P.js(`!parcels.length && !$('voices').childElementCount`)); await P.js(`ask = real`); await A.voice({ soon: 1500 });
  // the relay has no word of the box for a moment
  await P.js(`window.no = 2; ask = (path, ...o) => (path === 'voice/new' && no-- > 0 ? Promise.reject(Object.assign(new Refused('تلویزیون الان به اینترنت وصل نیست'), { status: 503 })) : real(path, ...o))`); await P.press('#voiceSound'); await step(P, 'ready'); await P.press('#tapeGo'); await step(P, 'on'); await sleep(1300); await P.press('#tapeGo'); await step(P, 'done'); await send(P);
  check('a box that is away for a moment is waited for', await until(async () => (await A.all())[0]?.got > 0, 12) && await P.js(`no < 0`), JSON.stringify(await A.all())); await P.js(`ask = real`); await P.sees('!parcels.length'); await A.voice({ put: [] });
  await A.voice({ most: 4e6 }); await P.js(`askMail()`); await P.sees(`mail.most === 4e6`); await P.press('#voiceVideo'); await step(P, 'ready'); await P.files('#voiceGal', [film5]); check('one that is too large is told so at once, with what helps', await says(P, 'tapeSaid', 'این ۵ مگابایت است و تا ۴ مگابایت می‌شود') && await says(P, 'tapeSaid', 'کوتاهش کن') && await P.js(`!drafts.size && !parcels.length`), await text(P, 'tapeSaid'));
  await P.press('#tapeShut'); await P.sees('!tape'); check('no camera is left open by all that', !await live(), await live()); await A.voice({ most: 2e8 });

  // ---- a call comes in: an iPhone says only that the microphone is deaf
  const deaf = (on) => P.js(`(() => { const t = tape.stream.getAudioTracks()[0]; Object.defineProperty(t, 'muted', { get: () => ${on}, configurable: true }); t.dispatchEvent(new Event('${on ? 'mute' : 'unmute'}')); })()`);
  await P.press('#voiceSound'); await step(P, 'ready'); await P.press('#tapeGo'); await step(P, 'on'); await sleep(1200); await deaf(true); await sleep(200); await deaf(false); await sleep(900); check('a microphone that is deaf for a breath goes on', await P.js(`tape.step === 'on'`));
  await deaf(true); check('one that stays so ends it, with what there is', await step(P, 'done') && await P.js(`$('tape').innerText.includes('ضبط قطع شد')`) && !await live(), await text(P, 'tape')); await P.press('#tapeShut'); await P.sees('!tape'); await P.js(`drafts.clear(); drawVoice()`);
  await P.js(`window.late0 = navigator.mediaDevices.getUserMedia; navigator.mediaDevices.getUserMedia = async (o) => { const s = await late0(o); Object.defineProperty(s.getAudioTracks()[0], 'muted', { get: () => true }); return s; }`); await P.press('#voiceSound'); await step(P, 'ready'); await P.press('#tapeGo');
  check('and one that is deaf from the start is not recorded with', await step(P, 'no') && await P.js(`$('tape').innerText.includes('شاید یک تماس')`) && !await live(), await text(P, 'tape')); await P.js(`navigator.mediaDevices.getUserMedia = late0`); await P.press('#tapeShut'); await P.sees('!tape');

  // ---- by itself, and cut short
  await P.js(`LONGEST.sound = 2; LONGEST.video = 2`); for (const kind of ['Sound', 'Video']) { await P.press('#voice' + kind); await step(P, 'ready'); await P.press('#tapeGo'); await step(P, 'on'); check(`${kind}: at its longest it ends by itself, and says so`, await step(P, 'done', 6) && await says(P, 'tapeHint', 'خودش تمام شد') && !await live() && await P.js(`drafts.get(token).seconds === 2`), await text(P, 'tapeHint')); await P.press('#tapeShut'); await P.sees('!tape'); await P.js(`drafts.clear(); drawVoice()`); }
  await P.js(`LONGEST.sound = 180; LONGEST.video = 60`); const begin = async (id = '#voiceSound') => { await P.press(id); await step(P, 'ready'); await P.press('#tapeGo'); await step(P, 'on'); }, clear = async () => { if (await P.js('!!tape')) { await P.press('#tapeShut'); await P.sees('!tape'); } await P.js(`drafts.clear(); drawVoice()`); };
  await begin(); await sleep(780); await P.press('#tapeGo'); check('a finger that was too quick is told what to do', await says(P, 'tapeSaid', 'خیلی کوتاه بود') && await P.js(`tape.step === 'ready' && !drafts.size`) && !await live(), await text(P, 'tapeSaid')); await clear();
  for (const id of ['#voiceSound', '#voiceVideo']) { await begin(id); await sleep(1500); await P.js(`hide(true)`); check(`${id}: out of sight it ends, and what was said is kept`, await step(P, 'done') && !await live() && await says(P, 'tapeHint', 'ضبط قطع شد'), await live()); await P.js(`hide(false)`); await clear(); }
  await P.press('#voiceVideo'); await P.sees(`tape.step === 'ready' && tape.stream`); await P.js(`hide(true)`); check('nor does the camera stay open behind another app', !await live()); await P.js(`hide(false)`); check('back again it is there again', await P.sees(`live() === 'audio,video' && tape.step === 'ready'`)); await clear(); check('closed, it is let go of', !await live());
  await begin(); await sleep(1500); await P.js(`history.back()`); check('the phone\'s own way back ends it and keeps it', await P.sees(`!tape && drafts.size === 1 && !$('voiceDraft').hidden`) && !await live() && await P.js(`tab === 'sayPage'`) && await says(P, 'toast', 'هنوز نرفته')); await clear();
  await begin(); await sleep(1500); await P.js(`tape.stream.getTracks()[0].dispatchEvent(new Event('ended'))`); check('taken away by a call, what was said until then is kept', await step(P, 'done') && await says(P, 'tapeHint', 'ضبط قطع شد') && !await live()); await clear();
  await P.js(`late = 900`); await P.press('#voiceVideo'); check('while the phone asks, the page says what to do', await says(P, 'tapeHint', 'قبول کن')); await P.press('#tapeShut'); await P.sees('!tape'); await sleep(1300); check('a camera that opens after one has gone is shut at once', await P.js(`lent.length`) > 0 && !await live(), await live()); await P.js(`late = 0`);
  await begin(); await sleep(1300); await P.js(`dispatchEvent(new Event('pagehide'))`); check('and so it is when the page itself goes', await step(P, 'done') && !await live()); await clear();

  // ---- no
  for (const [name, sound, video] of [['NotAllowedError', 'در تنظیمات گوشی، میکروفون را', 'در تنظیمات گوشی، هر دو را'], ['NotFoundError', 'میکروفونی پیدا نشد', 'دوربین یا میکروفون پیدا نشد'], ['NotReadableError', 'برنامه‌ی دیگری میکروفون را گرفته', 'برنامه‌ی دیگری دوربین یا میکروفون را گرفته'], ['AbortError', 'میکروفون باز نشد', 'دوربین باز نشد']]) {
    await P.js(`say = '${name}'`); await P.press('#voiceSound'); await step(P, 'ready'); await P.press('#tapeGo'); const a = await says(P, 'tapeSaid', sound) && await P.js(`!$('tapeGo').hidden && !$('tapeGo').disabled && $('tapeGallery').hidden && $('tapeTime').hidden`); await clear(); await P.press('#voiceVideo');
    check(`${name}: one plain sentence for each, with what to do`, a && await says(P, 'tapeSaid', video) && await P.js(`!$('tapeGo').disabled && !$('tapeGallery').hidden && !$('tapePhone').hidden && $('tapeSaid').getAttribute('role') === 'alert'`) && !await live(), await text(P, 'tape')); if (name === 'NotAllowedError') await P.shot('voice-no.png', SHOTS);
    await P.js(`say = null`); await P.press('#tapeGo'); check('allowed after all, the next tap records', await step(P, 'on')); await clear(); check('and it is let go of', !await live());
  }
  await P.close();

  // ---- an iPhone writes mp4, which its own chips do; here Chrome writes it in its place, where it can
  const I = await chrome.page(390, 844, 2, true, `${A.box}/#k=${token}`, `localStorage.setItem('token', '${token}'); Object.defineProperty(navigator, 'standalone', { value: true }); ${EARS}`); await I.sees('state'); await toPage(I); await A.voice({ put: [] });
  for (const kind of ['sound', 'video']) {
    await I.press(kind === 'sound' ? '#voiceSound' : '#voiceVideo'); await step(I, 'ready'); await I.press('#tapeGo'); await step(I, 'on'); await sleep(2400); await I.press('#tapeGo'); await step(I, 'done'); await play(I); const heard = await I.sees(`shown.p.currentTime > .3 && !shown.p.error`), can = await I.js(`MediaRecorder.isTypeSupported('${kind === 'sound' ? 'audio' : 'video'}/mp4')`); await send(I);
    const m = await until(async () => { const x = (await A.all())[0]; return x?.kind === kind && x.got === x.size && x; }); check(`${kind}: on an iPhone it is mp4, and plays there`, heard && m?.size > 5000 && (can ? m.head.slice(4, 8) === 'ftyp' : m.head.startsWith(WEBM)), `${can} ${m?.size} ${JSON.stringify(m?.head)}`);
  }
  await I.close();
}

/** The browser's own no, not one of this test: from a Chrome that is not told to say yes to everything. */
async function refused() {
  const A = await new Tv(PORT, 'ab'.repeat(32)).start(), { token } = A; chrome.close(); chrome = await browser(DEBUG + 10, null, '--use-fake-device-for-media-stream');
  const S = await chrome.page(390, 844, 2, true, `${A.box}/#k=${token}`, `localStorage.setItem('token', '${token}'); ${EARS}`); await S.sees('state'); await S.cdp('Browser.setPermission', { permission: { name: 'microphone' }, setting: 'denied', origin: A.box });
  await toPage(S); await S.press('#voiceSound'); await step(S, 'ready'); await S.press('#tapeGo'); check('a microphone that the browser itself refuses is said the same way', await says(S, 'tapeSaid', 'اجازه‌ی میکروفون نداد') && await S.js(`!lent.length`), await text(S, 'tape')); await S.close();
}

async function became() {
  const A = await new Tv(PORT, 'ab'.repeat(32)).start('http://localhost:1/kashi-tv/'), { token } = A, other = await A.pair('سارا'), slow = -2 * HOUR;
  const open = (w, h, lang = 'fa', at = A.box) => chrome.page(w, h, 2, true, `${at}/#k=${token}`, `localStorage.setItem('token', '${token}'); localStorage.setItem('kashi-lang', '${lang}'); ${EARS} window.calls = [];
    document.addEventListener('DOMContentLoaded', () => { const go = way.request.bind(way); way.request = (p, o) => { calls.push(p.split('?')[0]); return p === 'clock' ? Promise.resolve(new Response('{"ok":true}', { headers: { 'Content-Type': 'application/json' } })) : go(p, o); }; });`);
  // (a phone puts the clock of its box right by itself: not here, where a wrong one is looked at)
  const P = await open(390, 844); await P.sees('state'); await P.cdp('Emulation.setTimezoneOverride', { timezoneId: 'Europe/London' }); check('nothing is asked about them while the page is closed', await P.js(`!calls.some((c) => c.startsWith('voice'))`));
  await A.tv({ slow, zone: 'Asia/Tehran' }); await A.voice({ off: true }); await toPage(P);

  // ---- each state, in the time of this phone: the box's clock is two hours behind, and in Tehran
  const now = Date.now(), at = (m) => now - m * MINUTE + slow, hour = (m) => P.js(`whenWas(${now - m * MINUTE})`), put = [
    { id: 'a1', kind: 'sound', seconds: 154, at: at(3000), shown: at(2999), seen: at(2990), state: 'seen' }, { id: 'a2', kind: 'video', seconds: 0, at: at(200), state: 'broken' }, { id: 'a3', kind: 'sound', seconds: 33, at: at(90), shown: at(88), state: 'there' },
    { id: 'a4', kind: 'video', seconds: 60, at: at(30), size: 1000, got: 420, state: 'coming' }, { id: 'a5', kind: 'sound', seconds: 12, at: at(4), state: 'waiting' }];
  await A.voice({ put }); check('a new word of the box is read by itself', await P.sees(`$('voices').childElementCount === 3`)); const few = await rows(P);
  check('one that waits says why the TV does not show it', few[0] === `پیام صوتی، ۰:۱۲ | ${await hour(4)} | رسید و منتظر تلویزیون است. تلویزیون خاموش است. روشن که شد خودش می‌آید. | پاک کن`, few[0]);
  check('a half whose recording is gone says so, and can only be deleted', few[1] === `ویدیو، ۱:۰۰ | ${await hour(30)} | کامل نرسید (۴۲٪) و ضبطش دیگر در این گوشی نیست. پاکش کن و اگر خواستی از نو ضبط کن. | پاک کن`, few[1]);
  check('one on the TV says since when, by this phone\'s clock', few[2] === `پیام صوتی، ۰:۳۳ | ${await hour(90)} | از ${await hour(88)} روی تلویزیون است و هنوز «دیدم» زده نشده. | دوباره پخش کن | پاک کن`, few[2]);
  await P.press('#voicesAll'); const all = await rows(P); check('the older ones wait behind a button', all.length === 5 && await P.js(`$('voicesAll').hidden`), all.join('\n')); check('one the TV cannot play says what helps', all[3].includes('این تلویزیون نتوانست پخشش کند. یکی دیگر ضبط کن') && all[3].startsWith('ویدیو | ') && !all[3].includes('دوباره پخش'), all[3]);
  check('and one that was seen says when', all[4] === `پیام صوتی، ۲:۳۴ | ${await hour(3000)} | دیده شد: ${await hour(2990)} | دوباره پخش کن | پاک کن`, all[4]); check('a screen reader hears of a change, and only of the change', await P.js(`[...$('voices').querySelectorAll('.said')].every((s) => s.getAttribute('aria-live') === 'polite')`));
  const node = `window.kept ??= $('voices').children[2]; kept === $('voices').children[2]`; await P.js(node); await P.js(`$('voices').children[2].querySelector('button').focus()`); await A.voice({ pressed: true }); check('a row stays the same one when its state changes, with the finger on it', await P.sees(`$('voices').children[2].innerText.includes('دیده شد')`) && await P.js(node) && await P.js(`kept.contains(document.activeElement)`));
  await A.voice({ off: false, may: false, put: put.slice(4) }); check('without a permission it says where to give it', await tells(P, '«دسترسی‌ها» را ببین', 14), (await rows(P)).join());
  await A.voice({ may: true, put: [{ ...put[4], state: 'there', shown: at(1), id: 'b1', at: at(3) }, { ...put[4], id: 'b2', at: at(2) }] }); check('behind another it says that it is the next', await tells(P, 'بعد از پیام قبلی پخش می‌شود'), (await rows(P)).join());
  await A.voice({ put: [{ ...put[4], cannot: 1 }], cannot: true, soon: 100 }); check('a TV that finds out it cannot play one says so', await tells(P, 'نتوانست پخشش کند', 12), (await rows(P)).join()); await A.voice({ cannot: false });

  // the guide's picture
  await A.voice({ put: [{ kind: 'sound', seconds: 48, at: at(26 * 60), shown: at(26 * 60 - 1), seen: at(26 * 60 - 3), state: 'seen' }, { kind: 'video', seconds: 41, at: at(75), shown: at(74), seen: at(70), state: 'seen' }, { kind: 'sound', seconds: 33, at: at(6), shown: at(5), state: 'there' }] }); await tells(P, '۰:۳۳', 12); await P.js(`$('voice').scrollIntoView()`); await P.shot('phone-voice.png', SHOTS);

  // ---- deleted: a question where nobody has seen it
  await A.voice({ off: true, put: put.slice(4) }); await tells(P, 'منتظر تلویزیون'); await P.js(`yes = false; toldMe.length = 0; $('voices').querySelectorAll('button')[2].click()`); check('one that nobody has seen asks first, and says what it means', await P.js(`toldMe.length === 1 && toldMe[0].includes('هنوز دیده نشده') && toldMe[0].includes('نشان داده نمی‌شود')`) && (await A.all()).length === 1, await P.js(`toldMe.join()`));
  await P.js(`yes = true; $('voices').querySelectorAll('button')[2].click()`); check('and is gone then, here and there', await until(async () => !(await A.all()).length) && await P.sees(`!$('voices').childElementCount`)); await P.js(`toldMe.length = 0`);

  // ---- only one's own; and the box's own no
  const say = (o, t = token) => A.post('/api/voice/new', { kind: 'sound', size: 100, seconds: 1, ...o }, t), theirs = await say({}, other), body = Buffer.alloc(40, 7);
  check('what another phone sent is not shown here', await P.sees(`mailOf === mailMark()`) && !(await rows(P)).length); check('nor can this one touch it', (await A.post(`/api/voice/piece?id=${theirs.id}&at=0`, body, token)).status === 409 && (await A.post('/api/voice/remove', { id: theirs.id }, token)).status === 409);
  check('a piece in the wrong place writes nothing, and says from where', (await A.post(`/api/voice/piece?id=${theirs.id}&at=5`, body, other)).got === 0 && (await A.post(`/api/voice/piece?id=${theirs.id}&at=0`, body, other)).got === 40 && (await A.post(`/api/voice/piece?id=${theirs.id}&at=0`, body, other)).got === 40 && (await A.post(`/api/voice/piece?id=${theirs.id}&at=40`, Buffer.alloc(61), other)).status === 409);
  check('what is no message is refused', (await say({ kind: 'film' })).status === 400 && (await say({ size: 0 })).status === 400 && (await say({ size: 3e8 })).status === 409 && (await say({}, 'x')).status === 401);
  await A.voice({ put: Array.from({ length: 30 }, (_, i) => ({ ...put[4], id: 'c' + i, at: at(40 - i) })) }); await P.sees(`mail.messages.length === 30`);
  const draft = () => P.js(`drafts.set(token, { kind: 'sound', blob: new Blob([new Uint8Array(3000)], { type: 'audio/webm' }), seconds: 5, poster: '', from: '' }); drawVoice()`); await draft(); await P.press('#draftOpen'); await step(P, 'done'); await send(P); check('thirty unseen are enough, and the box says so in its own words', await tells(P, 'نرفت. ۳۰ پیام هنوز دیده نشده', 12), (await rows(P))[0]);
  await A.voice({ put: [] }); await P.js(`$('voices').querySelectorAll('button')[1].click()`); check('what did not go is still here, and goes with one tap', await until(async () => (await A.all())[0]?.got === 3000), (await rows(P))[0]);
  await A.voice({ put: [{ ...put[0], from: '<img src=x onerror=boom()>' }] }); await P.sees(`$('voices').childElementCount === 1`); check('a name is a text and never a page', !await boom(P));

  // ---- held in every hand
  await A.voice({ put }); await P.sees(`$('voices').childElementCount === 3`);
  const fits = async (p, name = '') => { for (const [w, h, big] of [[320, 568, 18], [844, 390, 18], [390, 844, 24], [320, 568, 26]]) {
    await size(p, w, h); await p.js(`document.documentElement.style.fontSize = '${big}px'; $('voice').scrollIntoView()`); await sleep(150); const poor = []; const look = async (id, what) => { const s = await p.js(POOR(id)); if (s) poor.push(what + ': ' + s); await p.shot(`voice-${w}-${big}-${what}${name && '-en'}.png`, SHOTS); };
    await look('voice', 'page');
    for (const kind of ['Sound', 'Video']) {
      await p.press('#voice' + kind); await p.sees(`tape?.step === 'ready' && (tape.kind === 'sound' || $('tapeEye').videoWidth)`); await sleep(250); await look('tape', kind + '-ready'); await p.press('#tapeGo'); await step(p, 'on'); await sleep(1300); await look('tape', kind + '-on');
      // what ends it is never below the edge
      const end = await p.js(`(() => { const r = $('tapeGo').getBoundingClientRect(); return r.bottom <= innerHeight && r.top >= 0; })()`); if (!end) poor.push(kind + ': the button that ends it is out of sight'); if (await p.js(`$('tape').scrollTop`)) poor.push(kind + ': its head is out of sight'); await p.press('#tapeGo'); await step(p, 'done'); await sleep(200); await look('tape', kind + '-done'); await p.press('#tapeShut'); await p.sees('!tape');
      if (kind === 'Sound') await look('voice', 'draft'); await p.js(`drafts.clear(); drawVoice()`);
    }
    await p.js(`say = 'NotAllowedError'`); await p.press('#voiceVideo'); await step(p, 'no'); await look('tape', 'no'); await p.press('#tapeShut'); await p.sees('!tape'); await p.js(`say = null`);
    check(`it fits ${w}×${h} with letters of ${big}${name}`, !poor.length, poor.join('\n'));
  } };
  await fits(P); const E = await open(390, 844, 'en'); await E.sees('state'); await toPage(E); await E.press('#voicesAll'); let en = await text(E, 'sayPage'); await E.shot('voice-en.png', SHOTS); await E.press('#voiceVideo'); await step(E, 'ready'); en += await text(E, 'tape'); await E.press('#tapeGo'); await step(E, 'on'); await sleep(1200); en += await text(E, 'tape'); await E.press('#tapeGo'); await step(E, 'done'); en += await text(E, 'tape'); await E.press('#tapeShut'); await E.sees('!tape'); en += await text(E, 'voiceDraft'); await E.js(`drafts.clear(); drawVoice()`);
  check('in English there is nothing Persian left', !ARABIC.test(en.replace('قرص فشار', '')) && ['With your voice', 'Seen: ', 'It didn’t fully arrive (42%)', 'The TV is off. It comes by itself', 'Watch it once, then send it.', 'Not sent yet', 'Reminders'].every((s) => en.includes(s)), en); await fits(E, ' in English'); await E.close();
  await size(P, 390, 844); await P.js(`document.documentElement.style.fontSize = ''`);

  // ---- all nine themes: what is written can be read
  const LIGHT = `(() => { const of = (c) => { const [r, g, b] = c.match(/[\\d.]+/g).map((x) => { x /= 255; return x <= .03928 ? x / 12.92 : ((x + .055) / 1.055) ** 2.4; }); return .2126 * r + .7152 * g + .0722 * b; }, back = (e) => { for (; e; e = e.parentElement) { const c = getComputedStyle(e).backgroundColor; if (!/, 0\\)$|transparent/.test(c)) return c; } return getComputedStyle(document.documentElement).backgroundColor; };
    return [...document.querySelectorAll('#voice *, #tape *')].filter((e) => e.checkVisibility() && !e.closest('svg') && [...e.childNodes].some((n) => n.nodeType === 3 && n.data.trim())).map((e) => { const a = of(getComputedStyle(e).color), b = of(back(e)); return [(Math.max(a, b) + .05) / (Math.min(a, b) + .05), e.id || e.textContent.slice(0, 20)]; }).filter(([n]) => n < 4.5).map(([n, s]) => s + ' ' + n.toFixed(1)).join('; '); })()`;
  const dim = []; for (let t = 1; t <= 9; t++) { await A.post('/api/theme', { theme: t }, token); if (!await P.sees(`document.documentElement.dataset.theme === '${t}'`)) dim.push(`${t}: it did not come`); await P.press('#voiceSound'); await step(P, 'ready'); await P.press('#tapeGo'); await step(P, 'on'); await sleep(1300); await P.js(`$('tapeOver').getAnimations({ subtree: true }).forEach((a) => a.finish?.call && a.effect.getTiming().iterations === 1 && a.finish())`); const a = await P.js(LIGHT); await P.press('#tapeGo'); await step(P, 'done'); const b = await P.js(LIGHT); await P.press('#tapeShut'); await P.sees('!tape'); const c = await P.js(LIGHT); await P.shot(`voice-theme-${t}.png`, SHOTS); await P.js(`drafts.clear(); drawVoice()`); if (a || b || c) dim.push(`${t}: ${[a, b, c].filter(Boolean).join('; ')}`); }
  check('in all nine themes it can be read', !dim.length, dim.join('\n'));

  // ---- the page the box itself serves at home: plain http, which a browser gives neither microphone nor camera
  await A.voice({ put: [] }); const H = await open(390, 844, 'fa', `http://kashi.test:${PORT}`); await H.sees('state'); check('a page on plain http has no microphone here either', !await ready(H)); await toPage(H);
  check('there it says where a voice can be recorded, and has no dead button', await H.js(`$('voiceSound').hidden && !$('voiceVideo').hidden && !$('voiceHow').hidden && !$('voiceGallery').hidden`) && await says(H, 'voiceHow', 'فقط در برنامه‌ی کاشی')); check('with the way into the app', await H.js(`!$('voiceApp').hidden && $('voiceApp').href === $('appLink').href && $('voiceApp').href.startsWith('http://localhost:1/kashi-tv/')`), await H.js(`$('voiceApp').href`)); await H.js(`$('voice').scrollIntoView()`); await H.shot('voice-http.png', SHOTS);
  check('a video is taken with the phone\'s own camera', await H.js(`$('voiceCam').accept === 'video/*' && $('voiceCam').getAttribute('capture') === 'user' && !$('voiceGal').hasAttribute('capture') && $('voiceEar').accept === 'audio/*'`)); await H.js(`window.clicked = []; for (const id of ['voiceCam', 'voiceGal', 'voiceEar']) $(id).click = () => clicked.push(id)`); for (const id of ['voiceVideo', 'voiceGallery', 'voiceFile']) await H.press('#' + id); check('each button opens its own', await H.js(`clicked.join()`) === 'voiceCam,voiceGal,voiceEar', await H.js(`clicked.join()`));
  const wav = path.join(dir, 'voice.wav'), pcm = Buffer.alloc(16000 * 4), head = Buffer.alloc(44); head.write('RIFF', 0); head.writeUInt32LE(36 + pcm.length, 4); head.write('WAVEfmt ', 8); head.writeUInt32LE(16, 16); head.writeUInt16LE(1, 20); head.writeUInt16LE(1, 22); head.writeUInt32LE(16000, 24); head.writeUInt32LE(32000, 28); head.writeUInt16LE(2, 32); head.writeUInt16LE(16, 34); head.write('data', 36); head.writeUInt32LE(pcm.length, 40); fs.writeFileSync(wav, Buffer.concat([head, pcm]));
  await H.files('#voiceEar', [wav]); check('a sound file is heard first, too', await step(H, 'done') && await H.sees(`shown.p.duration === 2 && $('tapeTime').textContent === '۰:۰۲'`), await H.js(`$('tapeTime').textContent`)); await send(H); check('and goes, with its length', await until(async () => { const m = (await A.all())[0]; return m?.got === pcm.length + 44 && m.kind === 'sound' && m.seconds === 2; }), JSON.stringify(await A.all()));
  await H.files('#voiceCam', [path.join(root, 'tests', 'page-voice.js')]); await step(H, 'done'); check('another try there is the camera again', await H.js(`$('tapeAnew').textContent === 'از نو' && $('tapeGo').hidden`)); await H.js(`clicked.length = 0`); await H.press('#tapeAnew'); check('by its own button', await H.js(`clicked.join()`) === 'voiceCam'); await H.press('#tapeShut'); await H.sees('!tape'); await H.close();

  // ---- an older box
  await A.tv({ noVoice: true }); check('an older box has none of it', await P.sees(`$('voice').hidden && !$('sayForm').hidden`)); await P.js(`go('home'); go('more')`); check('and its row does not speak of it', await P.sees(`$('sayLine').textContent === 'و باز کردن لینک روی تلویزیون'`));
}

/** As line.js, over this test's own server. */
const LINE = `class Line {
  static async open({ hosts, print }) { if (!hosts) { await nap(50); throw new Error('no answer'); } const l = new Line(); l.print = print; l.up = true; return l; }
  close() { this.up = false; }
  async call(p, o) { try { return await fetch('/box/' + this.print + '/' + p, o); } catch (e) { if (e.name !== 'AbortError') this.close(); throw e; } }
}`;
async function byTheApp() {
  const A = new Tv(PORT + 10, 'ab'.repeat(32)), B = new Tv(PORT + 20, 'cd'.repeat(32)), HOST = `http://voice.localhost:${PORT}`; await Promise.all([A.start(HOST + '/kashi-tv/'), B.start(HOST + '/kashi-tv/')]);
  fs.writeFileSync(path.join(dir, 'jsqr-of-none.js'), ''); const out = path.join(dir, 'site'); site(out, path.join(dir, 'jsqr-of-none.js'), '0.16.0'); check('the app has the new file, and keeps it for when there is no line', fs.existsSync(path.join(out, 'voice.js')) && fs.readFileSync(path.join(out, 'sw.js'), 'utf8').includes('voice.js')); fs.writeFileSync(path.join(out, 'line.js'), LINE);
  const TYPES = { html: 'text/html', js: 'text/javascript', css: 'text/css', json: 'application/manifest+json', png: 'image/png', webp: 'image/webp', ttf: 'font/ttf', txt: 'text/plain' };
  web = http.createServer(async (q, r) => {
    const u = new URL(q.url, HOST), [, print, rest] = /^\/box\/(\w+)(\/.*)$/.exec(u.pathname) || [], body = []; for await (const c of q) body.push(c);
    if (print) { const a = await fetch((print === A.print ? A : B).box + rest + u.search, { method: q.method, headers: { Authorization: q.headers.authorization || '' }, body: q.method === 'POST' ? Buffer.concat(body) : undefined }).catch(() => null); if (!a) return r.destroy(); r.writeHead(a.status, { 'Content-Type': a.headers.get('content-type') }); return r.end(Buffer.from(await a.arrayBuffer())); }
    const f = path.join(out, u.pathname.replace('/kashi-tv/', '') || 'index.html'); if (!u.pathname.startsWith('/kashi-tv/') || !fs.existsSync(f)) { r.writeHead(404); return r.end(); }
    r.writeHead(200, { 'Content-Type': TYPES[f.split('.').pop()] || 'text/plain' }); r.end(fs.readFileSync(f));
  }).listen(PORT, '127.0.0.1');
  const tvs = { open: A.print, came: [], tvs: [{ print: A.print, name: 'مامان‌بزرگ', ips: ['192.168.1.5'], away: '', token: A.token, state: null }, { print: B.print, name: 'خاله', ips: ['192.168.1.6'], away: '', token: B.token, state: null }] };
  const P = await chrome.page(390, 844, 2, true, HOST + '/kashi-tv/', `if (!localStorage.getItem('kashi-tvs')) localStorage.setItem('kashi-tvs', ${JSON.stringify(JSON.stringify(tvs))}); ${EARS} window.blocked = []; document.addEventListener('securitypolicyviolation', (e) => blocked.push(e.violatedDirective + ' ' + e.blockedURI));`), live = () => P.js('live()');
  const onTo = async (x) => { await P.js(`openTv('${x.print}')`); await P.sees(`state && token === '${x.token}' && !$('app').hidden`, 12); await toPage(P); };
  await P.sees(`state && !$('app').hidden`, 12); await toPage(P); check('in the app a voice can be recorded, and no app is offered', await P.js(`!$('voiceSound').hidden && $('voiceHow').hidden && $('voiceApp').hidden`));
  for (const kind of ['Sound', 'Video']) {
    await P.press('#voice' + kind); await step(P, 'ready'); await P.press('#tapeGo'); await step(P, 'on'); await sleep(2200); await P.press('#tapeGo'); await step(P, 'done'); await play(P);
    check(`${kind}: the app's own content policy lets it be played`, await P.sees(`shown.p.currentTime > .3 && !shown.p.error`) && !await P.js(`blocked.join()`), await P.js(`blocked.join() + ' ' + shown.p.error?.message`)); await send(P); check('and it goes', await until(async () => { const m = (await A.all())[0]; return m?.kind === kind.toLowerCase() && m.got === m.size; }), JSON.stringify(await A.all()));
  }

  // ---- over to another TV
  await A.voice({ put: [] }); await P.press('#voiceVideo'); await step(P, 'ready'); await P.press('#tapeGo'); await step(P, 'on'); await sleep(1400); await onTo(B);
  check('at another TV the microphone is let go of, and nothing of the first is here', !await live() && await P.js(`!tape && $('tapeOver').hidden && !$('sayPage').inert && $('voiceDraft').hidden && !$('voices').childElementCount`), await live()); await onTo(A);
  check('what was recorded for the first TV waits there', await P.sees(`!$('voiceDraft').hidden && drafts.get(token)?.kind === 'video'`)); await A.tv({ cut: 1000 }); await P.press('#draftOpen'); await step(P, 'done'); await send(P); await tells(P, 'منتظر وصل شدن', 12); await onTo(B); check('that it waits is said', await says(P, 'toast', 'به تلویزیون قبلی هنوز کامل نرفته')); await A.tv({ cut: 0 }); await sleep(1500);
  check('one on its way to the first is not seen at the second, and does not go there', await P.js(`!$('voices').childElementCount`) && !(await B.all()).length); await P.press('#voiceSound'); await step(P, 'ready'); await P.press('#tapeGo'); await step(P, 'on'); await sleep(1300); await P.press('#tapeGo'); await step(P, 'done'); await send(P); check('nor does it hold up what goes to the second', await until(async () => (await B.all())[0]?.got > 0)); await onTo(A);
  check('and it goes on when one is back', await until(async () => { const m = (await A.all())[0]; return m?.kind === 'video' && m.got === m.size; }, 15) && (await B.all()).length === 1, JSON.stringify(await A.all()));
  await P.press('#voiceSound'); await step(P, 'ready'); await P.press('#tapeGo'); await step(P, 'on'); await sleep(1200); A.sim.kill(); await P.sees('misses >= 3', 20); check('a TV that is gone does not tear the recording from one\'s hands', await P.js(`tape?.step === 'on' && !$('app').hidden && $('lost').hidden`)); await P.press('#tapeGo'); await step(P, 'done'); await P.press('#tapeShut'); check('after it the app says that it is gone', await P.sees(`!$('lost').hidden`, 12) && !await live()); check('and has the recording still', await P.js(`drafts.size === 1`));
}

(async () => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), `kashi-page-${process.pid}-`));
  chrome = await browser(DEBUG, null, '--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream=device-count=2', '--host-resolver-rules=MAP kashi.test 127.0.0.1');
  if (runs(1)) await recorded();
  if (runs(2)) { for (const k of kids.splice(0)) k.kill(); await became(); }
  if (runs(3)) { for (const k of kids.splice(0)) k.kill(); await byTheApp(); }
  if (runs(1)) { for (const k of kids.splice(0)) k.kill(); web?.close(); web?.closeAllConnections(); await sleep(300); await refused(); }
})().catch((e) => check('all of it was gone through', false, e.stack)).finally(() => done('Voice and video messages', () => { chrome?.close(); web?.close(); for (const k of kids) k.kill(); }));
