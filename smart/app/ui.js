// What is seen on the TV, and what the remote stands on. Every press comes in by K.ui.key, from the remote and from a phone alike.
(function (K) {
  'use strict';
  var tx = function (fa, en) { return K.tx(fa, en); };
  var LIVE = 'ir.kashi.live', MAX = 5;
  function num(s) { return K.digits ? K.digits(s) : String(s); }
  function id(name) { return document.getElementById(name); }

  /** el('div.row', {onok, ...}, children): "f" among its classes is a place the remote can stand on. */
  function el(what, more) {
    var parts = what.split('.'), e = document.createElement(parts[0]);
    if (parts.length > 1) e.className = parts.slice(1).join(' ');
    Object.keys(more || {}).forEach(function (k) { if (more[k] !== undefined) e[k] = more[k]; });
    for (var i = 2; i < arguments.length; i++) add(e, arguments[i]);
    return e;
  }
  function add(e, child) {
    if (Array.isArray(child)) child.forEach(function (c) { add(e, c); });
    else if (child !== null && child !== undefined && child !== false) e.appendChild(typeof child === 'object' ? child : document.createTextNode(child));
  }
  function empty(e) { while (e.firstChild) e.removeChild(e.firstChild); return e; }
  function button(label, onok, name) { return el('div.f.button', { onok: onok, name: name || label }, label); }
  function logo() {
    var box = el('div.logo');
    box.innerHTML = '<svg viewBox="0 0 48 48" width="100%" height="100%"><path fill="#f0b23e" d="M10 10h28v28h-28z"/><path fill="#167c80" d="M24 4.2 43.8 24 24 43.8 4.2 24z"/><path fill="#fff4df" d="M20 16l12 8-12 8z"/></svg>';
    return box;
  }
  function picture(symbol) {
    var i = el('span.icon' + (symbol ? '.drawn' : ''));                       // the red one with its arrow keeps its colours
    i.style.backgroundImage = 'url(remote/symbol-' + symbol + '.png)';
    return i;
  }

  // ---- layers: the page, and what lies over it. The last one has the keys.
  var layers = [], page = null;
  /** l: { root, key(name) → used, back(), on: the place the remote stands on, closed() } */
  function top() { return layers[layers.length - 1] || page; }
  function open(l) { id('layers').appendChild(l.root); layers.push(l); if (!l.on) stand(first(l.root), l); return l; }
  function close(l) {
    var i = layers.indexOf(l); if (i < 0) return;
    layers.splice(i, 1); l.root.parentNode.removeChild(l.root);
    if (l.closed) l.closed();
  }

  /** Questions and the keyboard belong to the page under them; a message stays until it is seen. */
  function clear() { layers.slice().forEach(function (l) { if (!l.message) close(l); }); }

  // ---- where the remote stands
  function places(root) { return Array.prototype.filter.call(root.querySelectorAll('.f'), function (e) { return e.offsetWidth > 0; }); }
  function first(root) { return root.querySelector('.f[data-first]') || places(root)[0] || null; }
  function stand(e, l) {
    l = l || top(); if (!l) return;
    if (l.on && l.on !== e) l.on.classList.remove('on');
    l.on = e || null;
    if (!e) return;
    e.classList.add('on'); show(e);
    if (e.onstand) e.onstand();
  }
  /** Rolls the nearest rolling box so far that all of it is seen. */
  function show(e) {
    for (var s = e.parentNode; s && s.classList; s = s.parentNode) if (s.classList.contains('scroll')) {
      var a = e.getBoundingClientRect(), b = s.getBoundingClientRect(), room = a.height * .25;
      if (a.top - room < b.top) s.scrollTop -= b.top - a.top + room;
      else if (a.bottom + room > b.bottom) s.scrollTop += a.bottom - b.bottom + room;
      return;
    }
  }
  /** The nearest place that way: what lies straight ahead before what lies aside. */
  function next(way, l) {
    var on = l.on.getBoundingClientRect(), best = null, least = Infinity;
    places(l.root).forEach(function (e) {
      if (e === l.on) return;
      var r = e.getBoundingClientRect(), ahead, aside, flat = way === 'left' || way === 'right';
      if (way === 'left') ahead = on.left - r.right; else if (way === 'right') ahead = r.left - on.right; else if (way === 'up') ahead = on.top - r.bottom; else ahead = r.top - on.bottom;
      if (ahead < -4) return;
      aside = flat ? Math.max(0, r.top - on.bottom, on.top - r.bottom) : Math.max(0, r.left - on.right, on.left - r.right);
      var middle = flat ? Math.abs(r.top + r.height / 2 - on.top - on.height / 2) : Math.abs(r.left + r.width / 2 - on.left - on.width / 2);
      var cost = Math.max(0, ahead) + aside * 4 + middle * .3;
      if (cost < least) { least = cost; best = e; }
    });
    return best;
  }

  /**
   * A list of which only what is seen is in the page: of: { items, height (rem), draw(item, i, row), onok(item, i), onmove(item, i), empty }.
   * It is one place for the remote, and moves within itself.
   */
  function list(of) {
    var box = el('div.f.window'), bar = el('i.bar'), at = 0, from = 0, items = of.items || [], fits = 1;
    box.name = of.name;
    function draw() {
      var rem = parseFloat(document.documentElement.style.fontSize) || 10;
      fits = Math.max(1, Math.floor((box.clientHeight / rem - 1.2) / of.height));
      at = Math.max(0, Math.min(at, items.length - 1));
      from = Math.max(0, Math.min(from, items.length - fits));
      if (at < from) from = at; else if (at >= from + fits) from = at - fits + 1;
      empty(box);
      for (var i = from; i < Math.min(items.length, from + fits); i++) (function (i) {
        var row = el('div.item' + (of.kind ? '.' + of.kind : '') + (i === at ? '.here' : '') + (of.chosen && of.chosen(items[i]) ? '.chosen' : ''));
        row.style.height = of.height - .8 + 'rem'; row.style.top = .6 + (i - from) * of.height + 'rem'; row.at = i;
        of.draw(items[i], i, row); box.appendChild(row);
      })(i);
      if (items.length > fits) { bar.style.height = Math.max(4, 100 * fits / items.length) + '%'; bar.style.top = (100 - Math.max(4, 100 * fits / items.length)) * from / (items.length - fits) + '%'; box.appendChild(bar); }
      if (!items.length && of.empty) box.appendChild(el('div.nothing', {}, of.empty()));
    }
    function move(to) {
      to = Math.max(0, Math.min(items.length - 1, to));
      if (to === at) return false;
      at = to; draw(); if (of.onmove) of.onmove(items[at], at);
      return true;
    }
    box.key = function (name) {
      if (name === 'up') return move(at - 1);
      if (name === 'down') return move(at + 1);
      if (name === 'chup') { move(at - fits); return true; }
      if (name === 'chdown') { move(at + fits); return true; }
      return false;
    };
    box.onok = function () { if (items[at] !== undefined) of.onok(items[at], at); };
    box.point = function (row) { if (row.at !== at) { at = row.at; draw(); } };
    box.draw = draw;
    box.at = function () { return at; };
    box.here = function () { return items[at]; };
    box.set = function (all, to) { items = all; at = to > 0 ? to : 0; from = Math.max(0, at - 3); draw(); };
    return box;
  }

  // ---- one sentence at the foot of the TV
  var toasting = 0;
  function toast(text) {
    var t = id('toast'); t.textContent = text; t.dir = 'auto'; t.hidden = false;
    clearTimeout(toasting); toasting = setTimeout(function () { t.hidden = true; }, 4500);
  }

  /** answers: [[label, what it does]], the first is the one OK presses. */
  function ask(title, text, answers) {
    var l = { root: null };
    l.root = el('div.layer.shade', {}, el('div.page', {}, el('div.box', {}, el('h1', {}, title), text && el('p', {}, text),
      el('div.buttons', {}, answers.map(function (a) { return button(a[0], function () { close(l); a[1](); }); })))));
    l.back = function () { close(l); };
    return open(l);
  }

  // ---- a message, over everything
  var telling = [];
  function beep() {
    try {
      var C = window.AudioContext || window.webkitAudioContext, c = new C();
      [0, .9, 1.8].forEach(function (s) {
        var o = c.createOscillator(), g = c.createGain(); o.frequency.value = 880; g.gain.value = .25;
        o.connect(g); g.connect(c.destination); o.start(c.currentTime + s); o.stop(c.currentTime + s + .4);
      });
      setTimeout(function () { c.close(); }, 3000);
    } catch (e) { /* a TV without it shows it all the same */ }
  }
  function message(m) {
    return new Promise(function (seen) { telling.push({ m: m, seen: seen }); if (telling.length === 1) tell(); });
  }
  function tell() {
    var t = telling[0], m = t.m, text = String(m.text || ''), l = { message: true }, rings = 0;
    if (m.ring) { beep(); rings = setInterval(beep, 180000); }
    function done() { clearInterval(rings); close(l); telling.shift(); t.seen(); if (telling.length) tell(); }
    l.root = el('div.layer', {}, el('div.page.message', {}, el('p', { dir: 'auto' }, !m.from ? tx('یادآور', 'Reminder') : tx('پیام از ' + m.from, 'Message from ' + m.from)),
      el('div.said' + (text.length < 80 ? '' : '.long'), { dir: 'auto' }, text), button(tx('دیدم', 'Got it'), done)));
    l.back = done;
    open(l);
  }

  // ---- writing
  var KEYS = {
    fa: ['ضصثقفغعهخحجچ', 'شسیبلاتنمکگ', 'ظطزرذدپوژآئ'],
    en: ['qwertyuiop', 'asdfghjkl', 'zxcvbnm.-_'], more: ['@:/?=&%#+', '!,;~*()$|', '"\'<>[]{}']
  };
  var board = null;
  /** of: { title, text, hint, password, latin, live(text), done(text) } */
  function write(of) {
    var l = { of: of, text: of.text || '', board: true }, set = of.latin || K.lang() === 'en' ? 'en' : 'fa', big = false;
    var field = el('div.written', { dir: 'auto' }), keys = el('div.all');
    function draw() {
      empty(field); add(field, l.text ? (of.password ? l.text.replace(/./g, '•') : l.text) : el('span.soft', {}, of.hint || ''));
      if (l.text) field.appendChild(el('i')); else field.insertBefore(el('i'), field.firstChild);
      field.scrollLeft = field.dir === 'ltr' ? 1e6 : field.scrollLeft;
    }
    l.write = function (text) { l.text = text.slice(0, 500); draw(); if (of.live) of.live(l.text); };
    l.type = function (c) { l.write(l.text + c); };
    function done() { close(l); of.done(l.text); }
    function key(label, fn, kind) { return el('div.f.keyb' + (kind ? '.' + kind : ''), { onok: fn, name: 'key ' + label }, label); }
    function lay(again) {
      var stay = again && l.on ? l.on.name : undefined;
      empty(keys);
      keys.dir = set === 'fa' ? 'rtl' : 'ltr';
      ['1234567890'].concat(KEYS[set]).forEach(function (row, y) {
        var line = el('div.keys', {}, row.split('').map(function (c) { c = big ? c.toUpperCase() : c; return key(set === 'fa' ? num(c) : c, function () { l.type(c); }); }));
        if (y === 1) line.firstChild.dataset.first = '1';                       // letters come before numbers
        keys.appendChild(line);
      });
      keys.appendChild(el('div.keys', {},
        key(set === 'fa' ? 'English' : 'فارسی', function () { set = set === 'fa' ? 'en' : 'fa'; big = false; lay(true); }, 'wide'),      // fa
        set !== 'fa' && key('ABC', function () { set = 'en'; big = !big; lay(true); }, 'wide'),
        key('@#/', function () { set = set === 'more' ? 'en' : 'more'; big = false; lay(true); }, 'wide'),
        key(tx('فاصله', 'Space'), function () { l.type(' '); }, 'space'),
        key(tx('پاک', 'Delete'), function () { l.write(l.text.slice(0, -1)); }, 'wide'),
        key(tx('همه پاک', 'Clear'), function () { l.write(''); }, 'wide'),
        key(tx('تأیید', 'Done'), done, 'wide')));
      // the key that was pressed may be another one now, or gone
      if (again) { l.on = null; stand(places(keys).filter(function (e) { return e.name === stay; })[0] || first(keys), l); }
    }
    l.root = el('div.layer', {}, el('div.page', {}, el('div.board', {}, of.title && el('div.asked', {}, of.title), field, keys)));
    if (of.latin) field.dir = 'ltr';
    l.back = function () { close(l); if (of.live) of.done(l.text); };
    l.enter = done;
    l.closed = function () { board = null; };
    lay(); draw(); board = l;
    return open(l);
  }

  // ---- the pages
  var where = '', trail = [], leavePage = null, booted = false;
  var liveScope = '', liveWords = '', ways = {};
  var PLAIN = { apps: 1, live: 1, films: 1, settings: 1, phone: 1 };

  /** [back]: it is a step back, and leaves no trace. */
  function go(name, back) {
    if (!ways[name]) return;
    if (name === where) return;
    if (name === 'player' && !K.watch.now()) return;
    // Home is where every way ends
    if (name === 'home') trail = []; else if (!back && where) { trail = trail.filter(function (w) { return w !== name; }); trail.push(where); }
    if (where === 'player' && name !== 'player' && K.watch.now()) K.watch.do('stop');
    place(name);
  }
  function place(name) {
    var old = leavePage, l;
    leavePage = null; if (old) old();
    clear();
    where = name;
    document.documentElement.classList.toggle('playing', name === 'player');
    l = ways[name](); page = l;
    if (l.root.parentNode !== id('stage')) { empty(id('stage')); id('stage').appendChild(l.root); }
    if (l.shown) l.shown();
    if (!l.on) stand(first(l.root), l);
  }
  /** The same page anew, with the remote where it stood. */
  function again() {
    if (!where || where === 'player') return;
    var name = page && page.on && page.on.name;
    place(where);
    if (name) places(page.root).some(function (e) { if (e.name === name) { stand(e, page); return true; } return false; });
  }
  function back() {
    var to = trail.pop();
    // the player of something that is over is no place to go back to
    while (to === 'player') to = trail.pop();
    if (where === 'home') return leave();
    go(to || 'home', true);
  }
  function leave() {
    ask(tx('از کاشی بیرون می‌روی؟', 'Leave Kashi?'), '', [[tx('می‌مانم', 'Stay'), function () {}], [tx('بیرون می‌روم', 'Leave'), function () { K.platform.exit(); }]]);
  }
  /** What was in the way, in the TV's language where it was said for people. */
  function sorry(e) { toast(e && e.fa ? tx(e.fa, e.en) : tx('نشد. یک بار دیگر امتحان کن.', 'That didn’t work. Try again.')); }
  function plain(kind) { var root = el('div.page.plain.pad.' + kind); for (var i = 1; i < arguments.length; i++) add(root, arguments[i]); return root; }

  // ---- home
  function isRow(t) { return t === 2 || t === 5 || t === 7; }
  function isList(t) { return t === 3 || t === 4 || t === 8; }
  function symbolOf(t) {
    if (t.kind === 'photos') return 3;
    if (t.kind === 'films') return 7;
    if (/youtube/i.test(t.target)) return 0;
    if (/filimo/i.test(t.target)) return 1;
    if (/telewebion/i.test(t.target)) return 2;
    if (t.kind === 'link') return 5;
    return t.target === LIVE ? 8 : 6;
  }
  /** What Kashi named itself is said in both languages; what somebody called it stays. */
  var NAMED = [['کاشی لایو', 'Kashi Live'], ['فیلم‌ها', 'Films'], ['عکس‌ها', 'Photos'], ['یوتیوب', 'YouTube'], ['فیلیمو', 'Filimo'], ['تلوبیون', 'Telewebion']];      // fa
  function shown(label) { for (var i = 0; i < NAMED.length; i++) if (NAMED[i][0] === label) return tx(NAMED[i][0], NAMED[i][1]); return label; }
  var FIRST = [
    { kind: 'app', label: 'کاشی لایو', target: LIVE, color: 0 }, { kind: 'app', label: 'یوتیوب', target: 'youtube', color: 1 }, { kind: 'films', label: 'فیلم‌ها', target: 'films', color: 2 },      // fa
    { kind: 'link', label: 'فیلیمو', target: 'https://www.filimo.com/', color: 3 }, { kind: 'link', label: 'تلوبیون', target: 'https://telewebion.com/', color: 4 }      // fa
  ];
  function tiles() { return (K.box && K.box.tiles ? K.box.tiles() : K.store.get('tiles', FIRST)).slice(0, MAX); }

  function tileOpen(t) {
    if (t.kind === 'films') return go('films');
    if (t.kind === 'photos') return toast(tx('این تلویزیون هنوز عکس نشان نمی‌دهد', 'This TV does not show photos yet'));
    if (t.target === LIVE) return go('live');
    (t.kind === 'link' ? K.platform.openLink(t.target) : K.platform.open(t.target))
      .catch(function () { toast(tx('«' + shown(t.label) + '» روی این تلویزیون باز نشد', '“' + shown(t.label) + '” did not open on this TV')); });
  }

  var MONTHS = ['فروردین', 'اردیبهشت', 'خرداد', 'تیر', 'مرداد', 'شهریور', 'مهر', 'آبان', 'آذر', 'دی', 'بهمن', 'اسفند'];      // fa
  var DAYS = ['یکشنبه', 'دوشنبه', 'سه‌شنبه', 'چهارشنبه', 'پنجشنبه', 'جمعه', 'شنبه'];      // fa
  /** The day and month of the Persian calendar, by the 33 years its leap years go round in: these TVs' own calendars may lack it. */
  function persian(d) {
    var days = Math.round((Date.UTC(d.getFullYear(), d.getMonth(), d.getDate()) - Date.UTC(2020, 2, 20)) / 864e5), y = 1399;       // 1 Farvardin 1399
    function leap(n) { return [1, 5, 9, 13, 17, 22, 26, 30].indexOf(n % 33) >= 0; }
    while (days < 0) { y--; days += leap(y) ? 366 : 365; }
    while (days >= (leap(y) ? 366 : 365)) { days -= leap(y) ? 366 : 365; y++; }
    var m = days < 186 ? Math.floor(days / 31) : 6 + Math.floor((days - 186) / 30);
    return { day: (days < 186 ? days % 31 : (days - 186) % 30) + 1, month: m, year: y };
  }
  function two(n) { return (n < 10 ? '0' : '') + n; }
  function clock(box) {
    var d = K.box && K.box.date ? K.box.date() : new Date(), p = persian(d);
    var day = tx(DAYS[d.getDay()] + ' ' + num(p.day) + ' ' + MONTHS[p.month],
      ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'][d.getDay()] + ' ' + d.getDate() + ' ' + ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'][d.getMonth()]);
    add(empty(box), [el('b', {}, num(two(d.getHours()) + ':' + two(d.getMinutes()))), d.getFullYear() > 2024 && el('span', {}, day)]);
  }

  ways.home = function () {
    var theme = K.store.get('theme', 9), all = tiles(), rows = [], compact = theme === 6 || theme === 9;
    function face(symbol, label, color, onok, name) {
      return el('div.f.tile', { onok: onok, name: name }, picture(symbol), el('span.round', {}, picture(symbol)), el('span.label', { dir: 'auto' }, label));
    }
    var faces = all.map(function (t, i) { var f = face(symbolOf(t), shown(t.label), 0, function () { tileOpen(t); }, 'tile ' + i); f.dataset.color = t.color || 0; return f; });
    var own = [face(4, tx('کنترل با گوشی', 'Phone remote'), 0, function () { go('phone'); }, 'phone'), face(6, tx('همه‌ی برنامه‌ها', 'All apps'), 0, function () { go('apps'); }, 'apps')];
    if (faces.length) faces[0].dataset.first = '1';
    if (isRow(theme)) rows.push(el('div.line', {}, faces, own));
    else {
      for (var i = 0; i < faces.length; i += isList(theme) ? 1 : 2) rows.push(el('div.line', {}, faces.slice(i, i + (isList(theme) ? 1 : 2))));
      rows.push(el('div.line.own', {}, own));
    }
    var time = el('div.clock'), head = el('div.top');
    var root = el('div.page.home' + (compact ? '.compact' : '') + (isRow(theme) ? '.strip' : isList(theme) ? '.list' : '') + (all.length > 4 ? '.many' : ''), {},
      head, el('div.panel', {}, rows), el('div.made', {}, tx('کاشی ', 'Kashi ') + (K.version || '')));
    if (theme !== 1) root.style.backgroundImage = 'url(remote/theme-' + theme + '.webp)';
    var was = null;
    function tick() {
      var ok = K.platform.online();
      if (ok !== was) {
        was = ok;
        // the name by the phone's button, the clock beside the drawing: as it is on the box
        add(empty(head), ok ? [el('div.name', {}, tx('کاشی', 'Kashi'), logo()), time] : el('div.info', {}, tx('تلویزیون به اینترنت وصل نیست', 'The TV is not connected to the internet')));
      }
      clock(time);
    }
    tick(); var timer = setInterval(tick, 5000);
    leavePage = function () { clearInterval(timer); };
    return { root: root };
  };

  // ---- all apps
  ways.apps = function () {
    var box = el('div.many-apps');
    function app(symbol, label, onok, icon) {
      var face = icon ? el('span.icon') : symbol === 6 ? el('span.letter', {}, label.charAt(0)) : picture(symbol);
      if (icon) face.style.backgroundImage = 'url(' + icon + ')';
      return el('div.f.app', { onok: onok, name: label }, face, el('span', { dir: 'auto' }, label));
    }
    add(box, [app(8, tx('کاشی لایو', 'Kashi Live'), function () { go('live'); }), app(7, tx('فیلم‌ها', 'Films'), function () { go('films'); })]);
    K.platform.apps().then(function (all) {
      all.forEach(function (a) {
        if (a.pkg === LIVE) return;
        var label = tx(a.label.fa, a.label.en), t = { kind: 'app', target: a.pkg, label: label };
        box.appendChild(app(symbolOf(t), label, function () { tileOpen(t); }, a.icon));
      });
    }).catch(function () {});
    return { root: plain('apps', el('div.headline', {}, el('h1', {}, tx('همه‌ی برنامه‌ها', 'All apps')), button(tx('تنظیمات', 'Settings'), function () { go('settings'); })), el('div.scroll.rows', {}, box)), shown: function () { stand(box.firstChild, page); } };
  };

  // ---- the live TV
  /** The countries of the catalogue: these TVs cannot name them themselves (no Intl.DisplayNames). */
  var LANDS = 'AD:آندورا:Andorra|AE:امارات متحدهٔ عربی:United Arab Emirates|AF:افغانستان:Afghanistan|AG:آنتیگوا و باربودا:Antigua & Barbuda|AL:آلبانی:Albania|AM:ارمنستان:Armenia|AO:آنگولا:Angola|AR:آرژانتین:Argentina|AT:اتریش:Austria|AU:استرالیا:Australia|AW:آروبا:Aruba|AZ:جمهوری آذربایجان:Azerbaijan|BA:بوسنی و هرزگوین:Bosnia & Herzegovina|BB:باربادوس:Barbados|BD:بنگلادش:Bangladesh|BE:بلژیک:Belgium|BF:بورکینافاسو:Burkina Faso|BG:بلغارستان:Bulgaria|BH:بحرین:Bahrain|BI:بوروندی:Burundi|BJ:بنین:Benin|BN:برونئی:Brunei|BO:بولیوی:Bolivia|BQ:جزایر کارائیب هلند:Caribbean Netherlands|BR:برزیل:Brazil|BS:باهاما:Bahamas|BY:بلاروس:Belarus|BZ:بلیز:Belize|CA:کانادا:Canada|CD:کنگو - کینشاسا:Congo - Kinshasa|CG:کنگو - برازویل:Congo - Brazzaville|CH:سوئیس:Switzerland|CI:ساحل عاج:Côte d’Ivoire|CL:شیلی:Chile|CM:کامرون:Cameroon|CN:چین:China|CO:کلمبیا:Colombia|CR:کاستاریکا:Costa Rica|CV:کیپ‌ورد:Cape Verde|CW:کوراسائو:Curaçao|CY:قبرس:Cyprus|CZ:چک:Czechia|DE:آلمان:Germany|DK:دانمارک:Denmark|DO:جمهوری دومینیکن:Dominican Republic|DZ:الجزایر:Algeria|EC:اکوادور:Ecuador|EE:استونی:Estonia|EG:مصر:Egypt|EH:صحرای غربی:Western Sahara|ER:اریتره:Eritrea|ES:اسپانیا:Spain|ET:اتیوپی:Ethiopia|FI:فنلاند:Finland|FR:فرانسه:France|GE:گرجستان:Georgia|GF:گویان فرانسه:French Guiana|GH:غنا:Ghana|GM:گامبیا:Gambia|GN:گینه:Guinea|GP:گوادلوپ:Guadeloupe|GQ:گینهٔ استوایی:Equatorial Guinea|GR:یونان:Greece|GT:گواتمالا:Guatemala|GU:گوام:Guam|GY:گویان:Guyana|HK:هنگ‌کنگ، منطقهٔ ویژهٔ اداری چین:Hong Kong SAR China|HN:هندوراس:Honduras|HR:کرواسی:Croatia|HT:هائیتی:Haiti|HU:مجارستان:Hungary|ID:اندونزی:Indonesia|IE:ایرلند:Ireland|IL:اسرائیل:Israel|IN:هند:India|IQ:عراق:Iraq|IR:ایران:Iran|IS:ایسلند:Iceland|IT:ایتالیا:Italy|JM:جامائیکا:Jamaica|JO:اردن:Jordan|JP:ژاپن:Japan|KE:کنیا:Kenya|KG:قرقیزستان:Kyrgyzstan|KH:کامبوج:Cambodia|KP:کرهٔ شمالی:North Korea|KR:کرهٔ جنوبی:South Korea|KW:کویت:Kuwait|KZ:قزاقستان:Kazakhstan|LA:لائوس:Laos|LB:لبنان:Lebanon|LC:سنت لوسیا:St. Lucia|LK:سری‌لانکا:Sri Lanka|LT:لیتوانی:Lithuania|LU:لوکزامبورگ:Luxembourg|LV:لتونی:Latvia|LY:لیبی:Libya|MA:مراکش:Morocco|MC:موناکو:Monaco|MD:مولداوی:Moldova|ME:مونته‌نگرو:Montenegro|MK:مقدونیهٔ شمالی:North Macedonia|ML:مالی:Mali|MM:میانمار (برمه):Myanmar (Burma)|MN:مغولستان:Mongolia|MO:ماکائو، منطقهٔ ویژهٔ اداری چین:Macao SAR China|MQ:مارتینیک:Martinique|MT:مالت:Malta|MV:مالدیو:Maldives|MW:مالاوی:Malawi|MX:مکزیک:Mexico|MY:مالزی:Malaysia|MZ:موزامبیک:Mozambique|NA:نامیبیا:Namibia|NE:نیجر:Niger|NG:نیجریه:Nigeria|NI:نیکاراگوئه:Nicaragua|NL:هلند:Netherlands|NO:نروژ:Norway|NP:نپال:Nepal|NZ:نیوزیلند:New Zealand|OM:عمان:Oman|PA:پاناما:Panama|PE:پرو:Peru|PG:پاپوا گینهٔ نو:Papua New Guinea|PH:فیلیپین:Philippines|PK:پاکستان:Pakistan|PL:لهستان:Poland|PR:پورتوریکو:Puerto Rico|PS:سرزمین‌های فلسطینی:Palestinian Territories|PT:پرتغال:Portugal|PY:پاراگوئه:Paraguay|QA:قطر:Qatar|RO:رومانی:Romania|RS:صربستان:Serbia|RU:روسیه:Russia|RW:رواندا:Rwanda|SA:عربستان سعودی:Saudi Arabia|SD:سودان:Sudan|SE:سوئد:Sweden|SG:سنگاپور:Singapore|SI:اسلوونی:Slovenia|SK:اسلواکی:Slovakia|SL:سیرالئون:Sierra Leone|SM:سان‌مارینو:San Marino|SN:سنگال:Senegal|SR:سورینام:Suriname|SV:السالوادور:El Salvador|SX:سنت مارتن:Sint Maarten|SY:سوریه:Syria|TD:چاد:Chad|TG:توگو:Togo|TH:تایلند:Thailand|TJ:تاجیکستان:Tajikistan|TM:ترکمنستان:Turkmenistan|TN:تونس:Tunisia|TR:ترکیه:Türkiye|TT:ترینیداد و توباگو:Trinidad & Tobago|TW:تایوان:Taiwan|TZ:تانزانیا:Tanzania|UA:اوکراین:Ukraine|UG:اوگاندا:Uganda|GB:بریتانیا:United Kingdom|US:ایالات متحده:United States|UY:اروگوئه:Uruguay|UZ:ازبکستان:Uzbekistan|VA:واتیکان:Vatican City|VC:سنت وینسنت و گرنادین:St. Vincent & Grenadines|VE:ونزوئلا:Venezuela|VG:جزایر ویرجین بریتانیا:British Virgin Islands|VN:ویتنام:Vietnam|WS:ساموآ:Samoa|XK:کوزوو:Kosovo|YE:یمن:Yemen|ZA:افریقای جنوبی:South Africa|ZW:زیمبابوه:Zimbabwe', lands = null;      // fa
  function countryName(code) {
    if (!lands) { lands = {}; LANDS.split('|').forEach(function (l) { l = l.split(':'); lands[l[0]] = l; }); }
    var l = lands[code]; return l ? tx(l[1], l[2]) : code;
  }
  function flat(c) { return { id: 'country:' + c, label: countryName(c) }; }
  ways.live = function () {
    var loaded = false, inLands = false, timer = 0, groups = [], main, side, words = el('span.cut'), search, title = el('h1.cut');
    function named(scope) {
      if (/^country:/.test(scope)) return countryName(scope.slice(8));
      var g = groups.filter(function (x) { return x.id === scope; })[0]; return g ? g.label : tx('همهٔ شبکه‌ها', 'All channels');
    }
    function fill(stay) {
      if (!loaded) return;
      var all = K.catalog.list(liveScope, liveWords), at = 0, n = K.watch.now() || last, i;
      if (stay && n && n.channel) for (i = 0; i < all.length; i++) if (all[i].id === n.channel.id) { at = i; break; }
      main.set(all, at);
      title.textContent = liveWords ? tx('جست‌وجو: ', 'Search: ') + liveWords : named(liveScope);
      words.textContent = liveWords || tx('جست‌وجوی شبکه', 'Search channels'); words.classList.toggle('soft', !liveWords);
    }
    function choose(scope) { if (scope !== liveScope) { liveScope = scope; fill(); side.draw(); } }
    function sides(to) {
      var rows = inLands ? [{ id: '<', label: tx('برگشت به دسته‌ها', 'Back to groups') }].concat(K.catalog.countries().map(flat)) : groups.concat({ id: '>', label: tx('کشورها', 'Countries') });
      if (inLands) { var h = rows.shift(); rows.sort(function (a, b) { return a.label < b.label ? -1 : 1; }); rows.unshift(h); }
      if (to === undefined) { to = 0; rows.forEach(function (r, i) { if (r.id === liveScope) to = i; }); }
      side.set(rows, to);
    }
    side = list({
      name: 'groups', height: 7.8, chosen: function (g) { return g.id === liveScope; },
      draw: function (g, i, row) { add(row, el('span.cut', { dir: 'auto' }, g.label)); },
      onmove: function (g) { clearTimeout(timer); if (g.id !== '<' && g.id !== '>') timer = setTimeout(function () { choose(g.id); }, 350); },
      onok: function (g) {
        clearTimeout(timer);
        if (g.id === '>') { inLands = true; return sides(0); }
        if (g.id === '<') { inLands = false; return sides(groups.length); }
        choose(g.id); if (main.here()) stand(main);
      }
    });
    main = list({
      name: 'channels', height: 8.8, kind: 'channel', empty: function () {
        if (!loaded) return tx('دارم شبکه‌ها را می‌آورم…', 'Getting the channels…');
        if (liveScope === 'favorites' && !liveWords) return tx('هنوز شبکه‌ای در علاقه‌مندی‌ها نیست. روی یک شبکه دکمه‌ی زرد را بزن.', 'No favorites yet. Press the yellow button on a channel.');
        if (liveScope === 'mine' && !liveWords) return tx('فهرست خودت را از «تنظیمات» اضافه کن.', 'Add your own list in Settings.');
        return tx('شبکه‌ای پیدا نشد', 'No channel found');
      },
      draw: function (c, i, row) {
        var best = (c.sources[0] || {}).quality || '';
        add(row, [el('span.star', {}, favourite(c.id) ? '★' : ''), el('span.cut', { dir: 'auto' }, K.catalog.name(c, K.lang())), el('span.where.cut', {}, [c.country && countryName(c.country === 'UK' ? 'GB' : c.country), num(best)].filter(Boolean).join(' · '))]);
      },
      onok: function (c) { K.watch.channel(c.id, liveScope, liveWords).catch(sorry); }
    });
    search = el('div.f.search', { name: 'search', onok: function () {
      var late = 0;
      write({ text: liveWords, hint: tx('اسم شبکه، زبان یا موضوع', 'A channel, language or subject'),
        live: function (t) { clearTimeout(late); late = setTimeout(function () { liveWords = t.trim(); fill(); }, 250); },
        done: function (t) { clearTimeout(late); liveWords = t.trim(); fill(); if (main.here()) stand(main, page); } });
    } }, words);
    var root = plain('live', el('div.headline', {}, title, search), el('div.side', {}, side), el('div.main', {}, main));
    leavePage = function () { clearTimeout(timer); };
    return {
      root: root,
      shown: function () {
        groups = K.catalog.groups(K.lang()); inLands = /^country:/.test(liveScope);
        main.set([]); words.textContent = tx('جست‌وجوی شبکه', 'Search channels'); title.textContent = named(liveScope); stand(side, page); sides();
        K.catalog.load().then(function () {
          if (page.root !== root) return;
          loaded = true; if (inLands) sides(); fill(true); if (main.here()) stand(main, page);
        }, function () { loaded = true; main.set([]); toast(tx('فهرست شبکه‌ها باز نشد', 'The list of channels did not open')); });
      },
      key: function (name) {
        var c = page.on === main && main.here();
        if (name === 'yellow' && c) { K.catalog.toggleFavourite(c.id, !favourite(c.id)); if (liveScope === 'favorites') main.set(K.catalog.list(liveScope, liveWords), main.at()); else main.draw(); return true; }
        return false;
      },
      // what was looked for goes first, then the page
      back: function () { if (liveWords) { liveWords = ''; fill(); return; } back(); }
    };
  };
  function favourite(c) { return K.store.get('favourites', []).indexOf(c) >= 0; }

  // ---- the picture
  var last = null;                                          // what was on when the player was left, to stand on it in the list
  function time(ms) { var s = Math.max(0, Math.floor(ms / 1000)), h = Math.floor(s / 3600); return num((h ? h + ':' + two(Math.floor(s / 60) % 60) : Math.floor(s / 60)) + ':' + two(s % 60)); }
  ways.player = function () {
    var over = el('div.over'), wait = el('div.wait'), title = el('h1.cut', { dir: 'auto' }), what = el('div.what'), buttons = el('div.buttons'), done = el('i'), at = el('span'), of = el('span');
    var track = el('div.track', {}, done), times = el('div.times', {}, at, of), root = el('div.page', {}, over, wait), hide = 0, drawn = '', up = false, l;
    add(over, [title, what, track, times, buttons]);
    function act(name) { return function () { K.watch.do(name).catch(sorry); peek(up); }; }
    function draw(n) {
      var live = n.kind === 'live', wants = [n.kind, n.state === 'paused' || n.state === 'error', n.sources, live && favourite(n.id), K.lang()].join();
      title.textContent = n.title || (live ? '' : tx('فیلم', 'Film'));
      add(empty(what), [live && n.channel && el('span', {}, countryName(n.channel.country === 'UK' ? 'GB' : n.channel.country)), live && n.sources > 1 && el('span', {}, tx('منبع ' + num(n.source) + ' از ' + num(n.sources), 'Source ' + n.source + ' of ' + n.sources)),
        el('span', {}, { loading: tx('دارد می‌آید', 'Loading'), playing: live ? tx('زنده', 'Live') : tx('پخش می‌شود', 'Playing'), paused: tx('نگه داشته شده', 'Paused'), error: tx('پخش نشد', 'Not playing') }[n.state])]);
      wait.hidden = n.state === 'playing' || n.state === 'paused';
      wait.textContent = n.said || (n.title ? tx('«' + n.title + '» دارد می‌آید…', 'Loading “' + n.title + '”…') : tx('دارد می‌آید…', 'Loading…'));
      track.hidden = times.hidden = live || !n.length;
      if (n.length) { done.style.width = Math.min(100, 100 * n.at / n.length) + '%'; at.textContent = time(n.at); of.textContent = time(n.length); }
      if (wants === drawn) return;
      drawn = wants;
      var name = l && l.on && l.on.name, going = n.state !== 'paused' && n.state !== 'error';
      add(empty(buttons), [button(going ? tx('نگه‌دار', 'Pause') : tx('پخش', 'Play'), act('toggle'), 'toggle'),
        live ? [n.sources > 1 && button(tx('منبع دیگر', 'Other source'), act('source'), 'source'),
          button(favourite(n.id) ? tx('برداشتن از علاقه‌مندی‌ها', 'Remove favorite') : tx('علاقه‌مندی', 'Favorite'), star, 'star'), button(tx('شبکه‌ی قبلی', 'Last channel'), act('last'), 'last')]
          : [button(tx('از اول', 'From the start'), function () { K.watch.seek(0).catch(sorry); peek(true); }, 'start')],
        button(live ? tx('فهرست', 'List') : tx('بستن', 'Close'), function () { back(); }, 'close')]);
      if (l) { l.on = null; stand(places(buttons).filter(function (e) { return e.name === name; })[0] || first(buttons), l); }
    }
    function star() { var n = K.watch.now(); if (n && n.kind === 'live') { K.catalog.toggleFavourite(n.id, !favourite(n.id)); draw(n); } peek(up); }
    /** Shows what is on; [withButtons]: with the buttons, which the arrows then go through. */
    function peek(withButtons) {
      up = !!withButtons; over.classList.remove('away'); buttons.hidden = !up;
      if (up && l && !l.on) stand(first(buttons), l);
      clearTimeout(hide);
      hide = setTimeout(function rest() { var n = K.watch.now(); if (n && n.state === 'paused') { hide = setTimeout(rest, 3000); return; } over.classList.add('away'); up = false; }, up ? 8000 : 4500);
    }
    function by(ms) { K.watch.by(ms).catch(sorry); peek(false); }
    var timer = setInterval(function () { var n = K.watch.now(); if (n) draw(n); }, 1000), was = '';
    leavePage = function () { clearInterval(timer); clearTimeout(hide); };
    l = {
      root: root, on: null,
      shown: function () { var n = K.watch.now(); if (n) { draw(n); was = n.id + n.state; } peek(false); },
      seen: function (n) { draw(n); if (n.id + n.state !== was) { was = n.id + n.state; peek(up); } },
      key: function (name) {
        var n = K.watch.now(), live = n && n.kind === 'live';
        if (!n) return false;
        if (name === 'yellow') { star(); return true; }
        if (name === 'chup' || name === 'chdown') { if (live) { act(name === 'chup' ? 'next' : 'prev')(); } return true; }
        if (live && (name === 'up' || name === 'down')) { act(name === 'up' ? 'next' : 'prev')(); return true; }
        if (!live && !up && (name === 'left' || name === 'right')) { by(name === 'right' ? 10000 : -10000); return true; }
        if (!up) {
          if (name === 'ok' && !live && n.state !== 'error') { act('toggle')(); return true; }
          if (name === 'ok' || name === 'up' || name === 'down' || name === 'left' || name === 'right' || name === 'info') { l.on = null; peek(true); stand(first(buttons), l); return true; }
          return false;
        }
        peek(true);
        if (name === 'up' || name === 'down') { peek(false); return true; }
        return false;
      },
      back: function () { if (up) { clearTimeout(hide); up = false; over.classList.add('away'); return; } back(); }
    };
    return l;
  };
  /** The player comes and goes with what is on, whoever began it. */
  function watched(n) {
    if (n) last = n;
    if (!booted) return;
    if (n && where !== 'player') go('player'); else if (!n && where === 'player') back(); else if (n && page.seen) page.seen(n);
  }

  // ---- films by their address
  ways.films = function () {
    var box = el('div.all');
    function draw() {
      var all = K.store.get('films', []);
      empty(box);
      if (!all.length) box.appendChild(el('div.nothing', {}, tx('هنوز فیلمی نیست. لینک فیلم را از گوشی بفرست، یا اینجا بنویس.', 'No films yet. Send a film’s link from the phone, or write it here.')));
      all.forEach(function (f) {
        var name = f.title || f.name || f.url, on = f.at > 10000;
        box.appendChild(el('div.f.setting', { name: 'film ' + f.id, onok: function () {
          function play(start) { return function () { K.watch.film({ id: f.id, title: name, url: f.url, start: start }).catch(sorry); }; }
          var answers = [[tx('پخش', 'Play'), play(0)], [tx('برداشتن', 'Remove'), function () { K.store.set('films', K.store.get('films', []).filter(function (x) { return x.id !== f.id; })); }], [tx('بستن', 'Close'), function () {}]];
          if (on) { answers[0][0] = tx('از اول', 'From the start'); answers.unshift([tx('ادامه', 'Go on'), play(f.at)]); }
          ask(name, on ? tx('تا ' + time(f.at) + ' دیده‌ای', 'You have seen ' + time(f.at)) : '', answers);
        } }, el('b.cut', { dir: 'auto' }, name), el('span', {}, f.length ? (on ? time(f.at) + ' / ' : '') + time(f.length) : '')));
      });
    }
    function link() {
      write({ title: tx('لینک خود فایل فیلم', 'The link of the film’s own file'), latin: true, hint: 'https://…', done: function (t) {
        var url = t.trim();
        if (!url) return;
        if (!/^https?:\/\/[^\s\/]+\S*$/i.test(url)) return toast(tx('این لینک درست نیست', 'This link is not right'));
        K.box.addFilm(url).catch(sorry);
      } });
    }
    draw(); redraw.films = function () { draw(); if (page.on && !page.root.contains(page.on)) { page.on = null; stand(first(page.root), page); } };
    return { root: plain('films', el('div.headline', {}, el('h1', {}, tx('فیلم‌ها', 'Films')), button(tx('فیلم تازه با لینک', 'New film by link'), link)), el('div.scroll.rows', {}, box)), shown: function () { stand(box.querySelector('.f') || first(page.root), page); } };
  };
  var redraw = {};

  // ---- the phone's page
  ways.phone = function () {
    var code = K.box.code(), square = el('div.square'), words = el('div.words'), drawn = '';
    function draw() {
      var home = K.away.homes()[0] || '', far = K.away.address() || '', now = [home, far, code, K.away.up().relay].join();
      if (now === drawn) return;
      drawn = now;
      var name = page && page.root === root && page.on && page.on.name;
      add(empty(words), [el('h1', {}, home ? tx('با گوشی این را اسکن کن', 'Scan this with a phone') : tx('هنوز آماده نیست', 'Not ready yet')),
        el('p', {}, home ? tx('دوربین گوشی را باز کن و روی مربع بگیر. گوشی باید به همین وای‌فای وصل باشد.', 'Open the phone’s camera and point it at the square. The phone must be on this same Wi-Fi.')
          : tx('این تلویزیون هنوز راهی برای گوشی باز نکرده. اگر چند ثانیه بعد هم همین بود، در «تنظیمات» یک رله بده.', 'This TV has not opened a way for phones yet. If it stays so for a few seconds, give it a relay in Settings.')),
        home && [el('p', {}, tx('کد', 'Code')), el('div.code', {}, num(String(code).replace(/(\d{3})(?=\d)/, '$1 '))), el('span.address', {}, home)],
        far && [el('p', {}, tx('از شهر دیگر، بعد از یک بار وصل شدن در خانه', 'From afar, once it was connected at home'), K.away.up().relay ? ':' : tx(' (الان وصل نیست):', ' (not connected now):')), el('span.address', {}, far)],
        el('div', { style: 'margin-top:4rem' }, button(tx('بستن', 'Close'), function () { back(); }, 'close'), button(tx('تنظیمات', 'Settings'), function () { go('settings'); }, 'settings'),
          button(K.lang() === 'en' ? 'فارسی' : 'English', function () { K.setLang(K.lang() === 'en' ? 'fa' : 'en'); }, 'language'))]);      // fa
      empty(square); square.hidden = !home;
      if (home) square.appendChild(qr(home + '#' + code));
      if (page && page.root === root) { page.on = null; stand(places(words).filter(function (e) { return e.name === name; })[0] || first(words), page); }
    }
    function qr(text) {
      var m = K.qr(text), c = el('canvas'), g, k = 12, q = 2; if (!m) return c;
      c.width = c.height = (m.length + 2 * q) * k; g = c.getContext('2d'); g.fillStyle = '#fff'; g.fillRect(0, 0, c.width, c.height); g.fillStyle = '#000';
      m.forEach(function (r, y) { r.forEach(function (d, x) { if (d) g.fillRect((x + q) * k, (y + q) * k, k, k); }); });
      return c;
    }
    var root = plain('phone', el('div.row', { style: 'height:100%' }, words, square)); draw();
    var timer = setInterval(draw, 1500);
    redraw.phone = function (what) {
      if (what === 'code') { code = K.box.code(); draw(); }
      if (what !== 'paired') return;
      var all = K.box.devices(), name = (all[all.length - 1] || {}).name || '';
      toast(tx('«' + name + '» وصل شد', '“' + name + '” is connected')); back();
    };
    leavePage = function () { clearInterval(timer); redraw.phone = null; if (K.box.codeOff) K.box.codeOff(); };
    return { root: root };
  };

  // ---- settings
  function setting(label, value, onok, name) { return el('div.f.setting', { onok: onok, name: name }, el('b', {}, label), el('span.cut.value', { dir: 'auto' }, value)); }
  function relay() {
    var was = K.store.get('away', null) || {};
    write({ title: tx('نشانی رله', 'The relay’s address'), latin: true, text: was.url || '', hint: 'https://…', done: function (t) {
      var url = t.trim().replace(/\/+$/, '');
      if (!url) { if (was.url) K.away.set('', '').then(function () { again(); toast(tx('رله برداشته شد', 'The relay was removed')); }, sorry); return; }
      if (!K.away.allowed(url)) return toast(tx('نشانی رله باید با https شروع شود', 'A relay’s address begins with https'));
      write({ title: tx('کلید رله', 'The relay’s key'), latin: true, password: true, text: url === was.url ? was.key : '', done: function (key) {
        if (key.trim().length < 12) return toast(tx('کلید رله ۱۲ حرف یا بیشتر است', 'A relay’s key has 12 characters or more'));
        toast(tx('دارم رله را امتحان می‌کنم…', 'Trying the relay…'));
        K.away.set(url, key.trim()).then(function () { again(); toast(tx('رله وصل شد', 'The relay is connected')); }, sorry);
      } });
    } });
  }
  function mine() {
    write({ title: tx('نشانی فهرست خودت (M3U)', 'The address of your own list (M3U)'), latin: true, text: K.store.get('mineUrl', ''), hint: 'https://…', done: function (t) {
      var url = t.trim();
      if (!url) { K.store.set('mineUrl', ''); K.catalog.setMine(''); again(); return; }
      if (!/^https?:\/\/[^\s\/]+\S*$/i.test(url)) return toast(tx('این نشانی درست نیست', 'This address is not right'));
      toast(tx('دارم فهرست را می‌گیرم…', 'Getting the list…'));
      fetch(url).then(function (r) { if (!r.ok) throw new Error(String(r.status)); return r.text(); }).then(function (text) {
        if (text.indexOf('#EXTINF') < 0) throw new Error('no list');
        K.catalog.setMine(text); K.store.set('mineUrl', url); again(); toast(tx('فهرست آمد. در کاشی لایو، «فهرست من».', 'The list is here: “My list” in Kashi Live.'));
      }).catch(function () { toast(tx('از این نشانی فهرستی نیامد', 'No list came from this address')); });
    } });
  }
  var THEMES = 9;
  function looks() {
    var l = {}, all = [], now = K.store.get('theme', 9);
    for (var t = 1; t <= THEMES; t++) (function (t) {
      var e = el('div.f.look', { name: 'look ' + t, onok: function () { close(l); K.store.set('theme', t); } }, el('span', {}, num(t) + (t === now ? tx(' · الان', ' · now') : '')));
      if (t > 1) e.style.backgroundImage = 'url(remote/theme-' + t + '.webp)'; else e.style.backgroundImage = 'linear-gradient(rgba(9, 47, 51, .8), rgba(9, 47, 51, .8)), url(remote/motif.png)';
      if (t === now) e.dataset.first = '1';
      all.push(e);
    })(t);
    l.root = el('div.layer', {}, plain('looks-page', el('h1', { style: 'margin-bottom:1rem' }, tx('تم', 'Theme')), el('div.looks', {}, all)));
    l.back = function () { close(l); };
    open(l);
  }
  ways.settings = function () {
    var away = K.store.get('away', null), n = K.box.devices().length;
    return { root: plain('settings', el('div.headline', {}, el('h1', {}, tx('تنظیمات', 'Settings'))), el('div.scroll.rows', {},
      setting(tx('زبان', 'Language'), K.lang() === 'en' ? 'English' : 'فارسی', function () { K.setLang(K.lang() === 'en' ? 'fa' : 'en'); }, 'language'),      // fa
      setting(tx('تم', 'Theme'), num(K.store.get('theme', 9)), looks, 'theme'),
      setting(tx('گوشی‌ها', 'Phones'), n ? tx(num(n) + ' گوشی وصل است', n + ' connected') : tx('هنوز گوشی‌ای وصل نیست', 'None connected yet'), function () { go('phone'); }, 'phones'),
      setting(tx('رله، برای کنترل از شهر دیگر', 'Relay, for control from afar'), away && away.url ? away.url : tx('ندارد', 'None'), relay, 'relay'),
      setting(tx('فهرست شبکه‌های خودت', 'Your own channel list'), K.store.get('mineUrl', '') || tx('ندارد', 'None'), mine, 'mine'),
      setting(tx('درباره', 'About'), tx('کاشی ', 'Kashi ') + (K.version || '') + ' · ' + tx('کاشی لایو ', 'Kashi Live ') + ((K.parts || {}).live || '') + ' · ' + K.platform.name(), function () {
        ask(tx('کاشی ', 'Kashi ') + (K.version || ''), K.platform.name(), [[tx('بستن', 'Close'), function () {}]]);
      }, 'about'))) };
  };

  // ---- the one way in
  function volume(name) {
    var v = K.platform.volume; if (!v) return false;
    Promise.resolve(name === 'mute' ? v.mute() : name === 'volup' ? v.up() : v.down()).catch(function () {});
    return true;
  }
  /** One press of the remote, or of a phone. True: it was of use here. */
  function key(name) {
    var l = top();
    if (!l) return false;
    if (name === 'volup' || name === 'voldown' || name === 'mute') return volume(name);
    if (name === 'home') { clear(); go('home'); return true; }
    if (name === 'enter') { if (board) { board.enter(); return true; } name = 'ok'; }
    if (l.board && /^\d$/.test(name)) { l.type(name); return true; }
    if (l.key && l.key(name)) return true;
    if (name === 'back') { if (l.back) l.back(); else back(); return true; }
    if ({ play: 1, pause: 1, toggle: 1, stop: 1, next: 1, prev: 1 }[name]) {
      if (!K.watch.now()) return false;
      if (name === 'stop') back(); else K.watch.do(name === 'play' && K.watch.now().state === 'playing' ? 'toggle' : name).catch(sorry);
      return true;
    }
    if (l.on && !l.root.contains(l.on)) l.on = null;
    if (!l.on) { stand(first(l.root), l); return !!l.on; }
    if (l.on.key && l.on.key(name)) return true;
    if (name === 'ok') { if (l.on.onok) l.on.onok(); return true; }
    if (name === 'up' || name === 'down' || name === 'left' || name === 'right') { var e = next(name, l); if (e) stand(e, l); return !!e; }
    return false;
  }

  /** The pointer of LG's remote, and a mouse. */
  function pointed(e) {
    var l = top(), at = e.target; if (!l) return null;
    while (at && at.classList && !at.classList.contains('f')) { if (at.at !== undefined) pointed.row = at; at = at.parentNode; }
    return at && at.classList && l.root.contains(at) ? at : null;
  }
  function pointer() {
    document.addEventListener('mousemove', function (e) {
      pointed.row = null; var at = pointed(e), l = top();
      if (at && at !== l.on) stand(at, l);
      if (at && at.point && pointed.row) at.point(pointed.row);
      if (where === 'player' && l === page && !at && !e.movementX && !e.movementY) return;
      if (where === 'player' && l === page && !page.waved) { page.waved = true; setTimeout(function () { if (page) page.waved = false; }, 1500); page.key('info'); }
    });
    document.addEventListener('click', function (e) {
      pointed.row = null; var at = pointed(e);
      if (at) { stand(at); if (at.point && pointed.row) at.point(pointed.row); key('ok'); } else if (where === 'player' && !layers.length) key('info');
    });
    document.addEventListener('wheel', function (e) { if (top() && top().on && top().on.point) key(e.deltaY > 0 ? 'down' : 'up'); });
  }

  function dress() {
    document.documentElement.dataset.theme = K.store.get('theme', 9);
    document.documentElement.lang = K.lang(); document.documentElement.dir = K.lang() === 'en' ? 'ltr' : 'rtl';
    document.title = tx('کاشی', 'Kashi');
  }

  K.ui = {
    /** Once, when the platform is ready. */
    start: function () {
      dress(); pointer();
      K.watch.bind(id('screen')); K.watch.on(watched);
      K.store.on('theme', function () { dress(); again(); });
      K.store.on('tiles', function () { if (where === 'home') again(); });
      K.store.on('films', function () { if (where === 'films') redraw.films(); });
      K.box.on(function (what) { if (redraw.phone) redraw.phone(what); });
      K.store.on('lang', function () { dress(); again(); });
      addEventListener('resize', function () { if (page && page.on && page.on.draw) page.on.draw(); });
      place('home'); booted = true;
      watched(K.watch.now());
    },
    key: key, go: function (name) { clear(); go(name); }, screen: function () { return where; },
    text: function (s) { if (!board) return false; board.write(String(s)); return true; },
    field: function () { return board ? { text: board.text, hint: board.of.hint || board.of.title || '', password: !!board.of.password } : null; },
    /** A letter of a keyboard that is plugged in. */
    type: function (c) { if (!board) return false; if (c === '\b') board.write(board.text.slice(0, -1)); else board.type(c); return true; },
    message: message, toast: toast, tileOpen: tileOpen
  };
})(window.Kashi = window.Kashi || {});
