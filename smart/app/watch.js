// What plays on the TV, one thing at a time: a channel with its sources, or a film by its address. The remote, the TV's own
// pages and the phones all go through here, and so go on from the same place.
(function (K) {
  'use strict';
  var SLOW = 12000, KEEP = 10000;                          // a source that shows nothing for so long gives way to the next; how often a film's place is kept
  var host = null, video = null, on = null, before = null, late = 0, heard = [], turn = 0;
  // on: { kind, id, title, state, said, channel, scope, q, list, sources, source, film, tried }

  function tell() { var n = K.watch.now(); heard.forEach(function (fn) { fn(n); }); }
  function says(state, said) { if (!on) return; on.state = state; on.said = said || ''; K.platform.stayAwake(state === 'playing' || state === 'loading'); tell(); }
  function shut() {
    turn++; clearTimeout(late);
    if (on && on.kind === 'film') keepPlace();
    if (video) { try { video.destroy(); } catch (e) { /* it was gone already */ } video = null; }
  }
  /** Begins what is in on.sources[on.source]. */
  function begin(start) {
    var mine = ++turn, s = on.sources[on.source];
    clearTimeout(late);
    if (video) { try { video.destroy(); } catch (e) { /* as above */ } video = null; }
    says('loading');
    if (on.kind === 'live') late = setTimeout(function () { if (mine === turn) failed(mine); }, SLOW);
    try {
      video = K.platform.video(host);
      video.onstate(function (state) {
        if (mine !== turn || !on) return;
        if (state === 'error') return failed(mine);
        if (state === 'ended') return on.kind === 'film' ? ended() : failed(mine);         // a live one that ends has broken off
        if (state === 'playing') {
          clearTimeout(late);
          if (on.kind === 'live') { on.tried = 0; if (!on.seen) { on.seen = true; K.catalog.seen(on.id); } }
        }
        // one that stands still after it played gives way too
        if (state === 'loading' && on.kind === 'live' && on.state !== 'loading') { clearTimeout(late); late = setTimeout(function () { if (mine === turn) failed(mine); }, SLOW); }
        if (state !== on.state) says(state);
      });
      video.play(s.url, { live: on.kind === 'live', start: start || 0 });
    } catch (e) { setTimeout(function () { failed(mine); }, 0); }
  }
  /** The next source by itself, until each had its turn. */
  function failed(mine) {
    if (mine !== turn || !on) return;
    clearTimeout(late); turn++;
    if (++on.tried < on.sources.length) { on.source = (on.source + 1) % on.sources.length; return begin(); }
    if (video) { try { video.destroy(); } catch (e) { /* as above */ } video = null; }
    says('error', on.kind === 'live' ? K.tx('این شبکه الان پخش نمی‌شود', 'This channel is not playing right now') : K.tx('این فیلم پخش نشد', 'This film did not play'));
  }

  /* ---------- a film's place, by its id in the list ---------- */
  function film(id, change) {
    var all = K.store.get('films', []), found = false;
    all = all.map(function (f) { if (f.id !== id) return f; found = true; var n = {}; for (var k in f) n[k] = f[k]; change(n); return n; });
    if (found) K.store.set('films', all);
  }
  function keepPlace() {
    if (!video || !on.id || (on.state !== 'playing' && on.state !== 'paused')) return;
    var at = video.at(), length = video.length();
    if (at > 0) film(on.id, function (f) { f.length = length || f.length || 0; if (length && at > length * 0.95) { f.at = 0; f.seen = f.seen || Date.now(); } else f.at = Math.round(at); });
  }
  function ended() {
    var length = video ? video.length() : 0;
    film(on.id, function (f) { f.at = 0; f.length = length || f.length || 0; f.seen = Date.now(); });
    if (video) { try { video.destroy(); } catch (e) { /* as above */ } video = null; }
    on = null; turn++; K.platform.stayAwake(false); tell();
  }
  setInterval(function () { if (on && on.kind === 'film' && on.state === 'playing') keepPlace(); }, KEEP);

  function tune(c, scope, q, list) {
    var was = on && on.kind === 'live' ? on : null;
    if (was && was.id !== c.id) before = { id: was.id, scope: was.scope, q: was.q };
    shut();
    var some = c.sources.slice();
    // DASH is Tizen's to play; elsewhere it is the last thing to try
    if (K.platform.kind !== 'tizen') some = some.filter(function (s) { return !/\.mpd(\?|$)/i.test(s.url); }).concat(some.filter(function (s) { return /\.mpd(\?|$)/i.test(s.url); }));
    on = { kind: 'live', id: c.id, channel: c, scope: scope, q: q, list: list, sources: some, source: 0, tried: 0, state: 'loading', said: '' };
    if (some.length) begin(); else says('error', K.tx('این شبکه نشانی ندارد', 'This channel has no address'));
  }
  function no(fa, en) { return Promise.reject(K.trouble(fa, en)); }
  /** What is in the way, for whoever asked: it is said in the language of each. */
  K.trouble = function (fa, en) { var e = new Error(en); e.fa = fa; e.en = en; return e; };
  function step(by) {
    var ids = on.list, i = ids.indexOf(on.id), n = ids.length;
    for (var k = 1; k < n; k++) { var c = K.catalog.get(ids[((i + by * k) % n + n) % n]); if (c && c.id !== on.id) { tune(c, on.scope, on.q, ids); return Promise.resolve(); } }
    return no('شبکه‌ی دیگری در این فهرست نیست', 'There is no other channel in this list');
  }

  K.watch = {
    bind: function (element) { host = element; },
    on: function (fn) { heard.push(fn); },
    /** [scope] and [q]: the list it was chosen from, whose next one is then the next one here. */
    channel: function (id, scope, q) {
      return K.catalog.load().then(function () {
        var c = K.catalog.get(id), ids; scope = scope || ''; q = q || '';
        if (!c) return no('این شبکه دیگر در فهرست نیست', 'This channel is no longer in the list');
        ids = K.catalog.list(scope, q).map(function (x) { return x.id; });
        if (ids.indexOf(id) < 0) { scope = c.mine ? 'mine' : ''; q = ''; ids = K.catalog.list(scope, '').map(function (x) { return x.id; }); }
        // the same one, and it is on: only its list may be another
        if (on && on.kind === 'live' && on.id === id && (on.state === 'playing' || on.state === 'loading')) { on.scope = scope; on.q = q; on.list = ids; return tell(); }
        tune(c, scope, q, ids);
      });
    },
    /** [start]: ms from its beginning. */
    film: function (f) {
      shut();
      on = { kind: 'film', id: f.id || '', title: f.title || '', sources: [{ url: f.url }], source: 0, tried: 0, state: 'loading', said: '' };
      begin(f.start || 0);
      return Promise.resolve();
    },
    do: function (what) {
      if (what === 'last') {
        var back = on && on.kind === 'live' ? before : before || null;
        if (!on || on.kind !== 'live') { var r = K.store.get('recent', [])[0]; back = r ? { id: r } : back; }
        return back ? K.watch.channel(back.id, back.scope, back.q) : no('هنوز شبکه‌ای عوض نشده', 'The channel has not been changed yet');
      }
      if (what === 'stop') { if (on) { shut(); on = null; K.platform.stayAwake(false); tell(); } return Promise.resolve(); }
      if (!on) return no('الان چیزی روی تلویزیون پخش نمی‌شود', 'Nothing is playing on the TV right now');
      if (what === 'toggle') what = on.state === 'paused' || on.state === 'error' ? 'play' : 'pause';
      if (what === 'play') {
        // one that gave up is begun again, and a live one goes on where the others are now
        if (on.state === 'error') { on.tried = 0; begin(); } else if (video && on.state === 'paused') { video.resume(); says('playing'); }
        return Promise.resolve();
      }
      if (what === 'pause') { if (video && on.state === 'playing') { video.pause(); says('paused'); if (on.kind === 'film') keepPlace(); } return Promise.resolve(); }
      if (what === 'next' || what === 'prev') return on.kind === 'live' ? step(what === 'next' ? 1 : -1) : no('این فیلم بعدی و قبلی ندارد', 'This film has no next or previous one');
      if (what === 'source') {
        if (on.sources.length < 2) return no('این شبکه منبع دیگری ندارد', 'This channel has no other source');
        on.source = (on.source + 1) % on.sources.length; on.tried = 0; begin(); return Promise.resolve();
      }
      return no('این دکمه را نمی‌شناسم', 'I don’t know this button');
    },
    seek: function (ms) {
      if (!on || !video || on.kind !== 'film') return no('اینجا جلو و عقب نمی‌رود', 'It cannot go back and forth here');
      var length = video.length(); video.seek(Math.max(0, length ? Math.min(ms, length - 1000) : ms)); tell();
      return Promise.resolve();
    },
    by: function (ms) { return K.watch.seek((video ? video.at() : 0) + ms); },
    now: function () {
      if (!on) return null;
      var film = on.kind === 'film';
      return { kind: on.kind, id: on.id, state: on.state, title: film ? on.title : K.catalog.name(on.channel), channel: on.channel || null, scope: on.scope || '', q: on.q || '',
        sources: on.sources.length, source: on.source + 1, at: film && video ? Math.round(video.at() || 0) : 0, length: film && video ? Math.round(video.length() || 0) : 0, said: on.said };
    }
  };
})(window.Kashi = window.Kashi || {});
