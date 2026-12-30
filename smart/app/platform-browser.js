(function (K) {
  'use strict';
  // A plain browser, for the tests and for whoever works on this; and the player by <video>, which webOS uses too.

  /**
   * [o.release]: a TV gives its one decoder to the app in front, so it is let go of when this one is hidden and taken again after.
   * [o.screen]: told whether a picture moves.
   */
  K.videoTag = function (host, o) {
    var v = null, tell = function () {}, state = '', url = '', live = false, away = null, paused = false;
    o = o || {};
    function say(s, detail) {
      if (s === state && s !== 'error') return;
      state = s;
      if (o.screen) o.screen(s === 'playing');
      tell(s, detail || '');
    }
    function drop() {
      if (!v) return;
      var old = v; v = null;
      old.pause(); old.removeAttribute('src');
      while (old.firstChild) old.removeChild(old.firstChild);
      old.load();                                          // or the decoder stays with it
      if (old.parentNode) old.parentNode.removeChild(old);
    }
    function begin(start) {
      drop();
      var mine = v = document.createElement('video');
      function on(name, f) { mine.addEventListener(name, function () { if (v === mine) f(); }); }
      mine.setAttribute('playsinline', ''); mine.autoplay = !paused;
      mine.style.cssText = 'position:absolute;left:0;top:0;width:100%;height:100%;background:#000';
      state = '';
      say('loading');
      on('loadedmetadata', function () { if (start > 0 && !live) mine.currentTime = start / 1000; if (paused) say('paused'); });
      on('waiting', function () { if (!paused) say('loading'); });
      on('playing', function () { say('playing'); });
      on('pause', function () { if (!mine.ended) say('paused'); });
      on('ended', function () { say('ended'); });
      function failed() { say('error', mine.error ? 'media ' + mine.error.code : 'source'); }
      on('error', failed);
      if (/\.m3u8?(?:[?#]|$)/i.test(url)) {                 // webOS goes by the type
        var s = document.createElement('source');
        s.src = url; s.type = 'application/vnd.apple.mpegurl';
        s.addEventListener('error', function () { if (v === mine) failed(); });
        mine.appendChild(s);
      } else mine.src = url;
      host.appendChild(mine);
      if (!paused) run();
    }
    function run() {
      var mine = v, p = mine.play();
      // a browser may want a finger on the page first; a new address in the meantime is no failure
      if (p && p.catch) p.catch(function (e) { if (v === mine && e && e.name === 'NotAllowedError') say('paused'); });
    }
    function at() { return away ? away.at : v ? Math.round(v.currentTime * 1000) : 0; }
    function seen() {
      if (document.hidden) {
        if (!v || away || state === 'ended' || state === 'error') return;
        away = { at: Math.round(v.currentTime * 1000) }; drop();
        if (o.screen) o.screen(false);
      } else if (away) { var was = away.at; away = null; begin(was); }
    }
    if (o.release) document.addEventListener('visibilitychange', seen);
    var me = {
      play: function (to, how) { how = how || {}; url = to; live = !!how.live; paused = false; away = null; if (o.release && document.hidden) away = { at: how.start || 0 }; else begin(how.start || 0); },
      pause: function () { paused = true; if (v) v.pause(); },
      resume: function () { paused = false; if (v) run(); },
      stop: function () { away = null; url = ''; drop(); state = ''; if (o.screen) o.screen(false); },
      seek: function (ms) { ms = Math.max(0, ms); if (away) away.at = ms; else if (v && !live) v.currentTime = (me.length() ? Math.min(ms, me.length()) : ms) / 1000; },
      at: at,
      length: function () { return !v || live || !isFinite(v.duration) ? 0 : Math.round(v.duration * 1000); },
      onstate: function (f) { tell = f || function () {}; },
      destroy: function () { me.stop(); tell = function () {}; document.removeEventListener('visibilitychange', seen); }
    };
    return me;
  };

  var KEYS = { 37: 'left', 38: 'up', 39: 'right', 40: 'down', 13: 'ok', 27: 'back', 8: 'back', 36: 'home', 33: 'chup', 34: 'chdown', 179: 'toggle', 178: 'stop', 176: 'next', 177: 'prev', 175: 'volup', 174: 'voldown', 173: 'mute',
    112: 'red', 113: 'green', 114: 'yellow', 115: 'blue', 116: '', 118: 'info', 119: 'guide' };
  /** What every remote calls the same. */
  K.digitOf = function (code) { return code >= 48 && code <= 57 ? String(code - 48) : code >= 96 && code <= 105 ? String(code - 96) : ''; };

  (K.platforms = K.platforms || {}).browser = {
    kind: 'browser',
    name: function () { return 'Browser'; },
    ready: function () { return Promise.resolve(); },
    keyOf: function (e) {
      if (e.keyCode === 8 && /^(INPUT|TEXTAREA)$/.test((e.target || {}).tagName)) return '';
      return KEYS[e.keyCode] || (e.shiftKey ? '' : K.digitOf(e.keyCode));
    },
    apps: function () { return Promise.resolve([{ pkg: 'youtube', label: { fa: 'یوتیوب', en: 'YouTube' } }]); },
    open: function (pkg) { return pkg === 'youtube' ? this.openLink('https://www.youtube.com/') : Promise.reject(new Error('no such app: ' + pkg)); },
    openLink: function (url) { window.open(url, '_blank', 'noopener'); return Promise.resolve(); },
    exit: function () { window.close(); },
    volume: null,
    online: function () { return navigator.onLine !== false; },
    door: function () { return Promise.resolve(null); },
    video: function (host) { return K.videoTag(host); },
    stayAwake: function () {}
  };
})(window.Kashi = window.Kashi || {});
