// What a phone can ask of this TV (docs/api.md): the same requests as the Android box's Api.kt, answered by what a Samsung or an LG
// lets a page do. Away.js brings them, from the home network and from the relay. Nothing a phone sends may throw out of handle().
(function (K) {
  'use strict';
  var LIVE = 'ir.kashi.live', FILMS = 'films', ME = 'ir.kashi.tv', DAY = 86400000, MAX_TILES = 5, COLORS = 6, PAGE = 30, WAKES = 10000, MAX_FILMS = 200;
  var heard = [];
  function tell(what) { heard.forEach(function (fn) { fn(what); }); }
  function has(list, x) { return list.indexOf(x) >= 0; }
  function text(v, most) { return (typeof v === 'string' ? v : typeof v === 'number' ? String(v) : '').slice(0, most || 1e6); }
  function allowed(url) { return url.length <= 2048 && /^https?:\/\/[^\s\/]+\S*$/i.test(url); }
  var trouble = K.trouble;
  function no(fa, en) { return Promise.reject(trouble(fa, en)); }

  /* ---------- which phones may (Pairing.kt) ---------- */
  var MAX_MISSES = 5, MAX_INVITATIONS = 5, code = null, misses = 0;
  function kept() { var d = K.store.get('devices', null) || {}; return { devices: d.devices || [], invitations: d.invitations || [] }; }
  function keep(d) { K.store.set('devices', d); tell('devices'); }
  /** As long as the one, whatever is in the other: how long it took says nothing. */
  function same(a, b) { var n = a.length ^ b.length; for (var i = 0; i < b.length; i++) n |= a.charCodeAt(i) ^ b.charCodeAt(i); return n === 0; }
  function newCode() { var b = crypto.getRandomValues(new Uint32Array(1))[0]; return String(b % 900000 + 100000); }
  function isInvitation(c) { return /^[0-9a-f]{32}$/.test(c); }
  /** The new phone's token, or null. Five wrong guesses change the TV's code. */
  function pair(given, name) {
    var d = kept(), now = Date.now();
    if (isInvitation(given)) {
      var h = K.sha256(given), left = d.invitations.filter(function (i) { return !(same(i.hash, h) && i.until >= now); });
      if (left.length === d.invitations.length) return null;
      d.invitations = left;
    } else {
      if (code === null) return null;
      if (!same(given, code)) { if (++misses >= MAX_MISSES) { misses = 0; code = newCode(); tell('code'); } return null; }
      code = null;
    }
    var token = K.random(32);
    d.devices = d.devices.concat({ id: K.random(4), name: name.trim().slice(0, 30) || K.tx('گوشی', 'Phone'), hash: K.sha256(token), since: now });
    keep(d); tell('paired');
    return token;
  }
  function device(token) {
    if (!token) return null;
    var h = K.sha256(token), d = kept().devices;
    for (var i = 0; i < d.length; i++) if (same(d[i].hash, h)) return d[i];
    return null;
  }
  function invite() {
    var c = K.random(16), d = kept(), now = Date.now();
    d.invitations = d.invitations.filter(function (i) { return i.until >= now; }).slice(1 - MAX_INVITATIONS).concat({ hash: K.sha256(c), until: now + DAY });
    keep(d); return c;
  }

  /* ---------- the home's tiles (Tile.kt) ---------- */
  /** What Kashi named itself is said in both languages; what somebody called it stays. */
  var NAMES = [['films', null, 'فیلم‌ها', 'Films'], ['app', LIVE, 'کاشی لایو', 'Kashi Live'], ['app', 'youtube', 'یوتیوب', 'YouTube'],
    ['link', 'https://www.filimo.com/', 'فیلیمو', 'Filimo'], ['link', 'https://telewebion.com/', 'تلوبیون', 'Telewebion']];
  function named(t) { for (var i = 0; i < NAMES.length; i++) if (NAMES[i][0] === t.kind && (NAMES[i][1] === null || NAMES[i][1] === t.target)) return NAMES[i]; return null; }
  function first() {
    return [[1, 0], [2, 1], [3, 2], [4, 3], [0, 4]].map(function (x) { var n = NAMES[x[0]]; return { kind: n[0], label: n[2], target: n[1] || FILMS, color: x[1] }; });
  }
  function tiles(lang) {
    return K.store.get('tiles', first()).map(function (t) { var n = named(t); return { kind: t.kind, label: n && n[2] === t.label ? K.txIn(lang || K.lang(), n[2], n[3]) : t.label, target: t.target, color: t.color }; });
  }
  /** Null when any of them is not one: a home half saved is worse than one not saved. */
  function readTiles(a) {
    if (!Array.isArray(a) || a.length > MAX_TILES) return null;
    var out = [];
    for (var i = 0; i < a.length; i++) {
      var o = a[i] || {}, t = { kind: text(o.kind), label: text(o.label).trim().slice(0, 24), target: text(o.target).trim(), color: ((Math.floor(Number(o.color)) || 0) % COLORS + COLORS) % COLORS };
      if (!t.label || !t.target || !has(['app', 'link', 'films'], t.kind) || (t.kind === 'link' && !allowed(t.target))) return null;
      var n = named(t); if (n && n[3] === t.label) t.label = n[2];          // a phone in English sends back the name it was given
      out.push(t);
    }
    return out;
  }

  /* ---------- a sentence at its hour (Reminders.kt): days and minutes are the TV's own ---------- */
  var MAX_REMINDERS = 12, LATE = 120, ONE = 1440, last = 0;
  function clock() { var now = Date.now(), here = now - new Date(now).getTimezoneOffset() * 60000; return { day: Math.floor(here / DAY), minute: Math.floor(here / 60000) % ONE }; }
  function minuteOf(t) { var m = /^([01]\d|2[0-3]):([0-5]\d)$/.exec(t); return m ? m[1] * 60 + Number(m[2]) : null; }
  function copy(o, change) { var n = {}, k; for (k in o) n[k] = o[k]; for (k in change) n[k] = change[k]; return n; }
  /** Before anything that goes by the time: the clock may have been put back, and what came today came today by the new date too. */
  function follow(c) {
    var now = c.day * ONE + c.minute, gone = Math.max(0, last - now), days = gone > ONE / 2 ? Math.floor(last / ONE) - c.day : 0, was = K.store.get('reminders', []);
    last = now;
    var next = was.map(function (r) { return copy(r, { from: Math.min(r.from - gone, now), day: r.day - days, shown: r.shown - days }); })
      .filter(function (r) { return !(r.once && r.day > 0 && r.shown < c.day); });
    if (JSON.stringify(next) !== JSON.stringify(was)) K.store.set('reminders', next);
    return next;
  }
  /** The day whose turn it is, when its time came at most LATE minutes ago and it has not had it; null: it is not. */
  function due(r, c) {
    var d = c.minute >= r.minute ? c.day : c.day - 1, at = d * ONE + r.minute;
    return at >= r.from && c.day * ONE + c.minute - at <= LATE && (r.day < d || r.day > d + 1) ? d : null;
  }
  function putReminders(a) {
    if (!Array.isArray(a) || a.length > MAX_REMINDERS) return false;
    var c = clock(), had = follow(c), next = [];
    for (var i = 0; i < a.length; i++) {
      var o = a[i] || {}, at = minuteOf(text(o.time)), says = text(o.text).trim().slice(0, 120), id = text(o.id), once = o.once === true;
      if (at === null || !says) return false;
      var old = had.filter(function (r) { return r.id === id; })[0];
      if (old && old.minute === at && old.once === once) next.push(copy(old, { text: says }));
      // still on this phone's list and gone since: its one time is over, or another phone took it away
      else if (old || !id) next.push({ id: K.random(6), text: says, minute: at, once: once, from: c.day * ONE + c.minute - 1, day: 0, shown: 0, seen: 0 });
    }
    K.store.set('reminders', next); return true;
  }
  function change(id, how) { K.store.set('reminders', K.store.get('reminders', []).map(function (r) { return r.id === id ? copy(r, how(r)) : r; })); }
  var showing = null;
  function remind(r) {
    var since = Date.now(), c = clock(); showing = r.id;
    change(r.id, function (x) { var d = due(x, c); return { day: d === null ? x.day : d, shown: c.day, seen: 0 }; });
    Promise.resolve(K.ui.message({ from: '', text: r.text, ring: true })).then(function () { showing = null; change(r.id, function () { return { shown: clock().day, seen: Math.max(since, Date.now()) }; }); }, function () { showing = null; });
  }
  function look() {
    if (showing || !K.ui) return;
    var c = clock(), now = follow(c).filter(function (r) { return due(r, c) !== null; })[0];
    if (now) toFront().then(function () { if (!showing) remind(now); }, function () { /* it stays due, and is tried again */ });
  }
  setInterval(function () { try { look(); } catch (e) { /* the next one may come */ } }, 10000);
  function remindersJson() {
    var c = clock();
    return follow(c).slice().sort(function (a, b) { return a.minute - b.minute; }).map(function (r) {
      return { id: r.id, text: r.text, time: ('0' + Math.floor(r.minute / 60)).slice(-2) + ':' + ('0' + r.minute % 60).slice(-2), once: r.once, shown: r.shown === c.day, seen: r.shown === c.day ? r.seen : 0 };
    });
  }

  /* ---------- links that do one thing with one tap (QuickLinks.kt) ---------- */
  var MAX_LINKS = 30;
  function links() { var now = Date.now(); return K.store.get('links', []).filter(function (l) { return l.until >= now; }); }
  function steps(a) {
    if (!Array.isArray(a) || a.length < 1 || a.length > 3) return null;
    var out = [];
    for (var i = 0; i < a.length; i++) {
      var o = a[i] || {}, s = { kind: text(o.kind), value: text(o.value).trim().slice(0, 2048) };
      if (!(s.kind === 'link' ? allowed(s.value) : has(['app', 'message'], s.kind) && s.value)) return null;
      out.push(s);
    }
    return out;
  }
  function addLink(o, from) {
    var s = steps(o.steps), label = text(o.label).trim().slice(0, 60), all = links(), days = Math.floor(Number(o.days)) || 7;
    if (!s || !label || all.length >= MAX_LINKS) return null;
    var l = { code: K.random(16), label: label, steps: s, until: Date.now() + Math.max(1, Math.min(366, days)) * DAY, once: o.once === true, from: from };
    K.store.set('links', all.concat(l)); return l;
  }
  function dropLink(c) { var all = links(), left = all.filter(function (l) { return l.code !== c; }); K.store.set('links', left); return left.length < all.length; }
  function findLink(c) { return links().filter(function (l) { return typeof c === 'string' && same(l.code, c); })[0] || null; }

  /* ---------- what is in front ---------- */
  function away() { return typeof document !== 'undefined' && document.hidden; }
  var front = '';
  /** The app that was opened from here, by whichever way: while it is in front this page rests, and the door says it for us. */
  (function () {
    var open = K.platform.open, link = K.platform.openLink;
    function is(pkg) { front = pkg; if (K.away) K.away.front(pkg); }
    K.platform.open = function (pkg) { is(pkg); return open.call(K.platform, pkg); };
    K.platform.openLink = function (url) { is(/^https?:\/\/([\w-]+\.)*youtu(\.be|be\.com)\//i.test(url) ? 'youtube' : 'browser'); return link.call(K.platform, url); };
    if (typeof document !== 'undefined') document.addEventListener('visibilitychange', function () { if (!document.hidden) front = ''; });
  })();
  /** Kashi is on the TV again, or it says why not. */
  function toFront() {
    if (!away()) return Promise.resolve();
    K.away.wake();
    return new Promise(function (ok, fail) {
      var end = Date.now() + WAKES, timer = setInterval(function () {
        if (!away()) { clearInterval(timer); ok(); } else if (Date.now() > end) { clearInterval(timer); fail(trouble('کاشی روی تلویزیون جلو نیامد', 'Kashi did not come to the front on the TV')); }
      }, 100);
    });
  }
  function elsewhere() { return no('برنامه‌ی دیگری روی تلویزیون باز است. «خانه» را بزن تا کاشی برگردد.', 'Another app is open on the TV. Press Home to come back to Kashi.'); }
  /** The answer goes first: with another app in front this page may stand still at once. */
  function leave(f) { setTimeout(function () { f().catch(function () {}); }, 250); }

  function apps(lang) {
    return K.platform.apps().catch(function () { return []; }).then(function (all) {
      return [{ pkg: LIVE, label: K.txIn(lang, 'کاشی لایو', 'Kashi Live'), bypass: false }].concat(all.map(function (a) { return { pkg: a.pkg, label: typeof a.label === 'string' ? a.label : K.txIn(lang, a.label.fa, a.label.en), bypass: false }; }));
    });
  }
  function openApp(pkg) {
    if (pkg === LIVE || pkg === FILMS) return toFront().then(function () { K.ui.go(pkg === LIVE ? 'live' : 'films'); });
    return apps('en').then(function (all) {
      if (!all.some(function (a) { return a.pkg === pkg; })) return no('این برنامه روی تلویزیون نصب نیست', 'This app is not on the TV');
      leave(function () { return K.platform.open(pkg); });
    });
  }
  function isFilm(url) { return /\.(m3u8|mp4|m4v|mkv|webm|mov|avi|ts|mpd|mp3|m4a)$/i.test(url.split(/[?#]/)[0]); }
  /** A film's address plays here; any other goes to YouTube or the TV's browser. */
  function openLink(url) {
    if (isFilm(url)) return toFront().then(function () { return play({ title: nameOf(url), url: url }); });
    leave(function () { return K.platform.openLink(url); });
    return Promise.resolve();
  }
  function message(from, says, ring) { return toFront().then(function () { Promise.resolve(K.ui.message({ from: from, text: says, ring: ring })).catch(function () {}); }); }

  /* ---------- films: addresses that are played from where they are; nothing is stored on such a TV ---------- */
  var filmsN = Math.floor(Math.random() * 1e6);
  K.store.on('films', function () { filmsN++; });
  function films() { return K.store.get('films', []); }
  function nameOf(url) {
    var n = url.split(/[?#]/)[0].split('/').pop(); try { n = decodeURIComponent(n); } catch (e) { /* as it is */ }
    return n.replace(/\.\w{2,4}$/, '').replace(/[._]+/g, ' ').trim().slice(0, 120) || url.split('/')[2];
  }
  function addFilm(url) {
    if (/^https?:\/\/((www|m|music)\.)?(youtube\.com|youtu\.be)(\/|$)/i.test(url)) return no('فیلم یوتیوب در یوتیوبِ تلویزیون باز می‌شود، نه اینجا', 'A YouTube film opens in the TV’s YouTube, not here');
    var had = films().filter(function (f) { return f.url === url; })[0]; if (had) return Promise.resolve({ id: had.id });
    var f = { id: K.random(6), title: nameOf(url), url: url, at: 0, length: 0, seen: 0, added: Date.now() };
    K.store.set('films', [f].concat(films()).slice(0, MAX_FILMS));
    return Promise.resolve({ id: f.id });
  }
  function play(f) { return K.watch.film(f).then(function () { K.ui.go('player'); }); }
  function playing() {
    var n = K.watch.now(); if (!n || n.kind !== 'film' || n.state === 'error') return null;
    return { id: n.id, title: n.title, at: n.at, length: n.length, paused: n.state === 'paused', waiting: n.state === 'loading', subs: [], sub: -1, sounds: [], sound: -1 };
  }
  function filmsJson() {
    return { may: true, places: [], playing: playing(), films: films().map(function (f) {
      return { id: f.id, title: f.title, name: f.title, size: 0, got: 0, state: 'ready', said: '', from: 'link', keep: 'never', until: null, at: f.at || 0, length: f.length || 0, seen: !!f.seen, place: 'box', kind: 'video', subs: 0 };
    }) };
  }

  /* ---------- the live TV ---------- */
  function channel(c, lang) { return { id: c.id, name: K.catalog.name(c, lang), country: K.catalog.outward(c.country), fav: K.catalog.isFavourite(c.id), now: null, next: null, found: null }; }
  function liveNow(lang) {
    var n = K.watch.now(), live = n && n.kind === 'live' ? n : null, screen = K.ui.screen();
    return { open: !away() && (screen === 'live' || (screen === 'player' && !!live)), state: !live ? 'stopped' : live.state === 'error' ? 'stopped' : live.state, said: live ? live.said : '',
      channel: live ? channel(live.channel, lang) : null, sources: live ? live.sources : 0, source: live ? live.source : 0, recording: false };
  }
  function liveDo(what) {
    if (has(['record', 'recordings', 'guide', 'settings'], what)) return cannot();
    if (what === 'stop') return K.watch.do('stop').then(function () { if (K.ui.screen() === 'player') K.ui.go('live'); });
    var n = K.watch.now();
    if (what !== 'last' && (!n || n.kind !== 'live')) return no('الان شبکه‌ای پخش نمی‌شود', 'No channel is on right now');
    return K.catalog.load().then(function () { return K.watch.do(what); }).then(function () { if (K.ui.screen() !== 'player') K.ui.go('player'); });
  }
  function now(lang) {
    var n = K.watch.now(); if (!n || n.state === 'error') return null;
    var live = n.kind === 'live';
    return { from: n.kind, pkg: live ? LIVE : ME, app: live ? K.txIn(lang, 'کاشی لایو', 'Kashi Live') : K.txIn(lang, 'کاشی', 'Kashi'), title: live ? K.catalog.name(n.channel, lang) : n.title, by: '',
      state: n.state, at: n.at, length: n.length, can: live ? ['toggle', 'next', 'prev'] : n.length ? ['toggle', 'seek', 'by'] : ['toggle', 'by'] };
  }

  /* ---------- how it is ---------- */
  function soon(p, ms, otherwise) { return Promise.race([p.catch(function () { return otherwise; }), new Promise(function (ok) { setTimeout(function () { ok(otherwise); }, ms); })]); }
  var loud = null;                                         // the last word about the sound: a TV may be slow to say it
  function volume() {
    if (!K.platform.volume) return Promise.resolve({ level: 0, max: 0, muted: false, fixed: true });
    return soon(K.platform.volume.get(), 500, loud).then(function (v) { loud = v || loud; v = loud || { level: 0, max: 100, muted: false }; return { level: v.level, max: v.max, muted: !!v.muted, fixed: false }; });
  }
  function hash(s) { var n = 7; for (var i = 0; i < s.length; i++) n = n * 31 + s.charCodeAt(i) | 0; return n; }
  function zone() { try { return Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC'; } catch (e) { return 'UTC'; } }
  /** [near]: the phone is at home. The page is under the same path here and at the relay, and cannot tell by itself. */
  function state(lang, near) {
    return Promise.all([volume(), soon(apps('en'), 1500, [])]).then(function (r) {
      var n = K.watch.now(), screen = K.ui.screen(), up = K.away ? K.away.up() : {};
      return { smart: K.platform.kind, near: near, name: K.platform.name(), version: K.version || 'dev', parts: { live: (K.parts && K.parts.live || '').replace(/^v/, '') },
        keys: true, realKeys: true, home: true, start: 'nothing', screen: false, fast: false, install: '', update: null, owner: true,
        theme: K.store.get('theme', 9), lang: K.lang(), tiles: tiles(lang), apps: hash(JSON.stringify(r[1].map(function (a) { return a.pkg; }))), live: 1, films: { n: filmsN, playing: playing() },
        app: { url: '', here: '', all: [] }, clock: { now: Date.now(), zone: zone(), offset: -new Date().getTimezoneOffset() },
        away: { url: K.away ? K.away.address() : '', up: !!up.relay, version: up.relay ? K.away.version() : '' },
        now: away() ? null : now(lang), front: away() ? front : screen === 'live' || (screen === 'player' && n && n.kind === 'live') ? LIVE : '', awake: true,
        network: K.platform.online(), volume: r[0], vpn: { wanted: false, state: 'disconnected', label: '', error: '', config: false, allowed: true } };
    });
  }

  /* ---------- the place one writes in: told as part of the picture, which such a TV does not give ---------- */
  var fieldN = 0, fieldIs = 'null';
  function field() {
    var f = away() ? null : K.ui.field(), is = JSON.stringify(f);
    if (is !== fieldIs) { fieldIs = is; fieldN = f ? fieldN % 1000000 + 1 : 0; }
    return { field: f || null, fieldId: f ? fieldN : 0 };
  }
  function screen(q) {
    var end = Date.now() + (q.far === '1' || q.outside === '1' ? 8000 : 20000), knows = Number(q.field) || 0;
    return new Promise(function (ok) {
      (function again() {
        var f = field();
        if (f.fieldId !== knows || Date.now() >= end) {
          var about = { n: 1, dark: false, field: f.field, qr: null, fieldId: f.fieldId };
          if (q.raw === '1') return ok({ status: 200, type: 'application/octet-stream', body: JSON.stringify(about) + '\n' });
          about.jpeg = ''; return ok(json(about));
        }
        setTimeout(again, 200);
      })();
    });
  }

  function key(k) {
    var v = K.platform.volume;
    if (has(['volup', 'voldown', 'mute'], k)) {
      if (!v) return no('صدای این تلویزیون از اینجا عوض نمی‌شود. با کنترل خودش کم و زیادش کن.', 'This TV’s volume can’t be changed from here. Use its own remote.');
      return Promise.resolve(k === 'volup' ? v.up() : k === 'voldown' ? v.down() : v.mute());
    }
    if (k === 'home') return toFront().then(function () { K.ui.go('home'); });
    if (away()) return elsewhere();
    if (k === 'play') return Promise.resolve(K.ui.key('play') || (K.watch.now() && K.watch.do('toggle')));
    if (k === 'enter') { if (!K.ui.key('enter')) K.ui.key('ok'); return Promise.resolve(); }
    K.ui.key(k); return Promise.resolve();
  }

  /* ---------- the requests ---------- */
  function json(o, status) { return { status: status || 200, type: 'application/json; charset=utf-8', body: JSON.stringify(o) }; }
  function cannot() { return no('این کار روی این تلویزیون نمی‌شود', 'This TV can’t do this'); }
  var KEYS = ['up', 'down', 'left', 'right', 'ok', 'back', 'home', 'play', 'volup', 'voldown', 'mute', 'enter'];
  var LIVE_DOES = ['next', 'prev', 'last', 'toggle', 'source', 'record', 'stop', 'recordings', 'guide', 'settings'];

  /** → an answer, or a promise of one; of nothing: it is done. What is in the way is thrown or rejected with K.trouble. */
  function answer(r, q, o, lang, me) {
    function error(status, fa, en) { return json({ error: K.txIn(lang, fa, en) }, status); }
    function bad() { return error(400, 'درخواست خوانا نبود', 'The request could not be read'); }
    var what = r.method + ' ' + r.path, url = text(o.url).trim();
    switch (what) {
      case 'GET /api/state': return state(lang, !r.outside).then(function (s) { return json(s); });
      case 'GET /api/apps': return apps(lang).then(function (a) { return json({ apps: a }); });
      case 'GET /api/icon': return error(404, 'آیکون پیدا نشد', 'Icon not found');
      case 'POST /api/key': return has(KEYS, text(o.key).toLowerCase()) ? key(o.key.toLowerCase()) : error(400, 'این دکمه را نمی‌شناسم', 'I don’t know this button');
      case 'GET /api/screen': return screen(q);
      case 'POST /api/text': return away() ? elsewhere() : K.ui.text(text(o.text, 500)) ? null : no('اول روی تلویزیون برو روی جای نوشتن', 'First go to a text field on the TV');
      case 'POST /api/open': return openApp(text(o.pkg));
      case 'POST /api/link': return allowed(url) ? openLink(url) : error(400, 'این لینک باز نمی‌شود', 'This link can’t be opened');
      case 'POST /api/message':
        var says = text(o.text).trim().slice(0, 300);
        return says ? message(me.name, says, o.ring === true) : error(400, 'پیام خالی است', 'The message is empty');
      case 'POST /api/language': if (!has(['fa', 'en'], o.lang)) return bad(); K.setLang(o.lang); return null;
      case 'POST /api/theme':
        if (typeof o.theme !== 'number' || o.theme % 1 || o.theme < 1 || o.theme > 9) return error(400, 'شماره‌ی تم باید عددی صحیح بین ۱ و ۹ باشد', 'The theme must be a whole number from 1 to 9');
        K.store.set('theme', o.theme); return null;
      case 'POST /api/tiles':
        var t = readTiles(o.tiles);
        if (!t) return error(400, 'حداکثر ۵ کاشی، هر کدام با نام', 'At most 5 tiles, each with a name');
        K.store.set('tiles', t); return null;
      case 'POST /api/now':
        var n = now(lang), ms = o.do === 'seek' ? o.to : o.do === 'by' ? o.ms : 0;
        if (!has(['toggle', 'play', 'pause', 'next', 'prev', 'seek', 'by'], o.do) || !text(o.pkg) || typeof ms !== 'number' || (o.do === 'seek' && ms < 0)) return bad();
        if (!n) return no('الان چیزی روی تلویزیون پخش نمی‌شود', 'Nothing is playing on the TV right now');
        if (n.pkg !== o.pkg) return no('الان چیز دیگری روی تلویزیون است. نگاهش کن و دوباره بزن.', 'Something else is on the TV now. Take a look and press again.');
        return o.do === 'seek' ? K.watch.seek(ms) : o.do === 'by' ? K.watch.by(ms) : K.watch.do(o.do);

      case 'GET /api/films': return json(filmsJson());
      case 'POST /api/films/link': return allowed(url) ? addFilm(url).then(function (x) { return json(x); }) : error(400, 'این نشانی درست نیست', 'This address is not right');
      case 'POST /api/films/play':
        if (url) return allowed(url) ? toFront().then(function () { return play({ title: nameOf(url), url: url }); }) : error(400, 'این نشانی درست نیست', 'This address is not right');
        var f = films().filter(function (x) { return x.id === o.id; })[0];
        return f ? toFront().then(function () { return play({ id: f.id, title: f.title, url: f.url, start: o.start === true ? 0 : f.at || 0 }); }) : no('این فیلم دیگر نیست', 'This film is no longer there');
      case 'POST /api/films/remove':
        var gone = films().filter(function (x) { return x.id !== o.id; });
        if (gone.length === films().length) return no('این فیلم دیگر نیست', 'This film is no longer there');
        K.store.set('films', gone); return null;
      case 'POST /api/player':
        if (!playing()) return no('الان فیلمی پخش نمی‌شود', 'No film is playing right now');
        if (o.do === 'stop') return K.watch.do('stop').then(function () { if (K.ui.screen() === 'player') K.ui.go('films'); });
        if (o.do === 'seek' && typeof o.to === 'number') return K.watch.seek(o.to);
        if (o.do === 'by' && typeof o.ms === 'number') return K.watch.by(o.ms);
        return has(['play', 'pause', 'toggle'], o.do) ? K.watch.do(o.do) : cannot();

      case 'GET /api/live/groups': return K.catalog.load().then(function () { return json({ groups: K.catalog.groups(lang), countries: K.catalog.countries() }); });
      case 'GET /api/live/channels': return K.catalog.load().then(function () {
        var from = Math.max(0, Math.floor(Number(q.from)) || 0), all = K.catalog.list(text(q.in), text(q.q));
        return json({ more: all.length > from + PAGE, channels: all.slice(from, from + PAGE).map(function (c) { return channel(c, lang); }) });
      });
      case 'GET /api/live/logo': return error(404, 'لوگو ندارد', 'It has no logo');
      case 'GET /api/live/programmes': return json({ programmes: [] });
      case 'GET /api/live/now': return json(liveNow(lang));
      case 'POST /api/live/play': return text(o.id) ? toFront().then(function () { return K.watch.channel(o.id, text(o.in), text(o.q)); }).then(function () { K.ui.go('player'); }) : bad();
      case 'POST /api/live/do': return has(LIVE_DOES, o.what) ? liveDo(o.what) : error(400, 'این دکمه را نمی‌شناسم', 'I don’t know this button');
      case 'POST /api/live/fav': if (!text(o.id)) return bad(); K.catalog.toggleFavourite(o.id, o.on === true); return null;

      case 'GET /api/reminders': return json({ reminders: remindersJson() });
      case 'POST /api/reminders': return putReminders(o.reminders) ? null : no('هر یادآور متن و ساعت می‌خواهد، حداکثر ۱۲ تا', 'Each reminder needs a text and a time, and there can be at most 12');
      case 'POST /api/reminders/now':
        var m = K.store.get('reminders', []).filter(function (x) { return x.id === o.id; })[0];
        return m ? toFront().then(function () { remind(m); }) : error(404, 'این یادآور دیگر نیست', 'This reminder is no longer there');
      case 'GET /api/links': return json({ links: links() });
      case 'POST /api/links': var l = addLink(o, me.name); return l ? json({ code: l.code }) : error(400, 'این لینک ساخته نشد. نام و کارش را نگاه کن.', 'This link could not be made. Check its name and what it does.');
      case 'POST /api/links/remove': return dropLink(text(o.code)) ? null : no('این لینک دیگر کار نمی‌کند', 'This link no longer works');
      case 'POST /api/away':
        url = url.replace(/\/+$/, '');
        return !url || K.away.allowed(url) ? K.away.set(url, text(o.key).trim()) : error(400, 'نشانی باید با https شروع شود', 'The address must start with https');
      case 'POST /api/invite': return json({ code: invite() });
      case 'GET /api/devices': return json({ devices: kept().devices.map(function (d) { return { id: d.id, name: d.name, me: d.id === me.id }; }) });
      case 'POST /api/devices/remove':
        // nobody removes the phone in their own hand
        var d = kept(), left = d.devices.filter(function (x) { return !(x.id === o.id && x.id !== me.id); });
        if (left.length === d.devices.length) return no('این گوشی را نمی‌شود حذف کرد', 'This phone can’t be removed');
        d.devices = left; keep(d); return null;
    }
    // what only an Android box has: a phone page that is older, or newer, than this TV may ask for it
    return /^(tap|photo|photos|vpn|wifi|clock|setup|access|install|update|about|files|films|backup|care|power|youtube|archive)$/.test(r.path.split('/')[2] || '') ? cannot() : error(404, 'پیدا نشد', 'Not found');
  }

  function go(l) {
    return l.steps.reduce(function (before, s) {
      return before.then(function () { return s.kind === 'app' ? openApp(s.value) : s.kind === 'link' ? openLink(s.value) : message(l.from, s.value, false); });
    }, Promise.resolve()).then(function () { if (l.once) dropLink(l.code); });
  }

  function handle(r) {
    var q = r.query || {}, lang = q.lang === 'en' ? 'en' : 'fa', o = {};
    function error(status, fa, en) { return json({ error: K.txIn(lang, fa, en) }, status); }
    return new Promise(function (ok) {
      if (r.method === 'POST') {
        var body = typeof r.body === 'string' ? r.body : r.body && r.body.length ? K.text(r.body) : '';
        try { o = JSON.parse(body.trim() || '{}'); } catch (e) { o = null; }
        if (!o || typeof o !== 'object' || Array.isArray(o)) return ok(error(400, 'درخواست خوانا نبود', 'The request could not be read'));
      }
      var what = r.method + ' ' + r.path, given = text(o.code), link;
      if (what === 'POST /api/line') return ok(error(409, 'این راه آماده نیست', 'This way is not ready'));
      if (what === 'POST /api/pair') {
        if (r.outside && !isInvitation(given)) return ok(error(403, 'وصل کردن گوشی تازه فقط در خانه و با وای‌فای تلویزیون انجام می‌شود', 'A new phone can only be connected at home, on the TV’s Wi-Fi'));
        var token = pair(given, text(o.name));
        return ok(token ? json({ token: token }) : isInvitation(given) ? error(403, 'این دعوت دیگر کار نمی‌کند. یک دعوت تازه بگیر.', 'This invitation no longer works. Ask for a new one.')
          : error(403, 'کد درست نیست. کد روی تلویزیون را نگاه کن.', 'That code is not right. Look at the code on the TV.'));
      }
      // a one-tap link: its code is the whole permission, and for its own steps only
      if (r.path === '/api/go') {
        link = findLink(r.method === 'GET' ? q.c : o.c);
        if (!link) return ok(error(404, 'این لینک دیگر کار نمی‌کند', 'This link no longer works'));
        return ok(r.method === 'GET' ? json({ label: link.label }) : go(link));
      }
      var me = device(r.token);
      if (!me) return ok(error(401, 'این گوشی هنوز وصل نشده', 'This phone is not connected yet'));
      ok(answer(r, q, o, lang, me));
    }).then(function (a) { return a && a.status ? a : json({ ok: true }); }).catch(function (e) {
      return e && e.fa ? error(409, e.fa, e.en) : error(500, 'نشد', 'That didn’t work');
    });
  }

  K.box = {
    handle: handle,
    /** Six digits, for as long as the TV shows them. */
    code: function () { if (code === null) { misses = 0; code = newCode(); } return code; },
    codeOff: function () { code = null; },
    /** Called with 'code' (there is another one), 'paired' or 'devices'. */
    on: function (fn) { heard.push(fn); },
    state: state, tiles: tiles, devices: function () { return kept().devices; }, invite: invite,
    addFilm: addFilm, films: films,
    openApp: openApp, openLink: openLink
  };
  // whoever reads the tiles from the store finds the first ones there
  if (!K.store.get('tiles', null)) K.store.set('tiles', first());
})(window.Kashi = window.Kashi || {});
