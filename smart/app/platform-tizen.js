(function (K) {
  'use strict';
  // Samsung, Tizen 4.0 and newer. Its product API is a script that only the TV has; written into the page here, it is there before the next one runs.
  if (!window.tizen) return;
  if (!window.webapis && document.readyState === 'loading') document.write('<script src="$WEBAPIS/webapis/webapis.js"><\/script>');

  var OP = 'http://tizen.org/appcontrol/operation/', DOOR = 'KashiTV001.door', SELF = 'KashiTV001.';
  var KEYS = { 37: 'left', 38: 'up', 39: 'right', 40: 'down', 13: 'ok', 10009: 'back', 10252: 'toggle', 415: 'play', 19: 'pause', 413: 'stop', 417: 'next', 412: 'prev', 10233: 'next', 10232: 'prev',
    447: 'volup', 448: 'voldown', 449: 'mute', 427: 'chup', 428: 'chdown', 403: 'red', 404: 'green', 405: 'yellow', 406: 'blue', 457: 'info', 458: 'guide' };
  /** The volume keys are left to the TV: an app that takes them has to do their work. */
  var WANTED = ['MediaPlayPause', 'MediaPlay', 'MediaPause', 'MediaStop', 'MediaFastForward', 'MediaRewind', 'MediaTrackNext', 'MediaTrackPrevious', 'ChannelUp', 'ChannelDown',
    'ColorF0Red', 'ColorF1Green', 'ColorF2Yellow', 'ColorF3Blue', 'Info', 'Guide', '0', '1', '2', '3', '4', '5', '6', '7', '8', '9'];
  /** One app has other ids on other years' TVs; Samsung lists none of them. */
  var APPS = [
    { pkg: 'youtube', ids: ['com.samsung.tv.cobalt-yt', '9Ur5IzDKqV.TizenYouTube', '111299001912'], label: { fa: 'یوتیوب', en: 'YouTube' }, sure: true },
    { pkg: 'netflix', ids: ['org.tizen.netflix-app', 'RN1MCdNq8t.Netflix', '3201907018807', '11101200001'], label: { fa: 'نتفلیکس', en: 'Netflix' } },
    { pkg: 'prime', ids: ['org.tizen.primevideo', 'evKhCgZelL.AmazonIgnitionLauncher2', '3201910019365', '3201512006785'], label: { fa: 'پرایم ویدیو', en: 'Prime Video' } },
    { pkg: 'disney', ids: ['MCmYXNxgcu.DisneyPlus', '3201901017640'], label: { fa: 'دیزنی پلاس', en: 'Disney+' } },
    { pkg: 'spotify', ids: ['rJeHak5zRg.Spotify', '3201606009684'], label: { fa: 'اسپاتیفای', en: 'Spotify' } },
    { pkg: 'tv', ids: ['org.tizen.tv-viewer'], label: { fa: 'آنتن تلویزیون', en: 'Live TV' } },
    { pkg: 'browser', ids: ['org.tizen.browser'], label: { fa: 'مرورگر', en: 'Browser' }, sure: true }
  ];
  /** The TV lists its own workings among the apps too. */
  var STORE = /^([A-Za-z0-9]{10}\.[\w-]+|\d{9,13})$/, NOISE = /service|worker|preview|promotion|plugin|launcher|test|sdk|daemon|agent|manual|account|privacy|security/i;
  var found = {}, model = '', version = '', awake = false, moving = false;

  function api(name) { return window.webapis && window.webapis[name]; }
  function attempt(f, other) { try { return f(); } catch (e) { return other; } }
  function known(pkg) { for (var i = 0; i < APPS.length; i++) if (APPS[i].pkg === pkg) return APPS[i]; return null; }
  function idsOf(pkg) { var a = known(pkg); return !a ? [pkg] : found[pkg] ? [found[pkg]].concat(a.ids.filter(function (id) { return id !== found[pkg]; })) : a.ids; }

  function launch(id) { return K.within(8000, 'launch ' + id, function (ok, no) { tizen.application.launch(id, function () { ok(); }, no); }); }
  /** [id]: null lets the TV choose who takes it. [data]: { key: value }. */
  function control(op, uri, id, data) {
    return K.within(8000, 'app control ' + (id || uri), function (ok, no) {
      var list = Object.keys(data || {}).map(function (k) { return new tizen.ApplicationControlData(k, [data[k]]); });
      tizen.application.launchAppControl(new tizen.ApplicationControl(op, uri, null, null, list), id, function () { ok(); }, no);
    });
  }
  /** Each of [list] in turn until one is taken. */
  function first(list, f) {
    return list.reduce(function (before, x) { return before.catch(function () { return f(x); }); }, Promise.reject(new Error('nothing to open')));
  }

  function screen() {
    var c = api('appcommon'); if (!c) return;
    attempt(function () { c.setScreenSaver(awake || moving ? c.AppCommonScreenSaverState.SCREEN_SAVER_OFF : c.AppCommonScreenSaverState.SCREEN_SAVER_ON, function () {}, function () {}); });
  }

  /** By AVPlay. Its picture lies behind the page and is seen where nothing is painted over it: <html> has the class video-under meanwhile. */
  function video(host) {
    var av = api('avplay'), hole = null, tell = function () {}, state = '', url = '', live = false, start = 0, paused = false, turn = 0, ready = false, away = null;
    // a TV without it (the browser's tools with a made-up tizen) has <video> still
    if (!av) return K.videoTag(host, { release: true, screen: function (on) { moving = on; screen(); } });

    function say(s, detail) {
      if (s === state && s !== 'error') return;
      state = s; moving = s === 'playing'; screen();
      tell(s, detail || '');
    }
    function now() { return attempt(function () { return av.getState(); }, 'NONE'); }
    function close() {
      turn++; ready = false;
      attempt(function () { av.stop(); }); attempt(function () { av.close(); });
      if (hole && hole.parentNode) hole.parentNode.removeChild(hole);
      hole = null; document.documentElement.classList.remove('video-under');
    }
    function fail(e) { close(); say('error', String((e && (e.name || e.message)) || e)); }
    /** AVPlay counts in 1920 by 1080, whatever the page has. */
    function place() {
      var r = host.getBoundingClientRect(), by = 1920 / (document.documentElement.clientWidth || 1920);
      if (r.width && r.height) av.setDisplayRect(Math.round(r.left * by), Math.round(r.top * by), Math.round(r.width * by), Math.round(r.height * by));
      else av.setDisplayRect(0, 0, 1920, 1080);
    }
    function begin(from) {
      close();
      var mine = turn;
      function on(f) { return function (x) { if (mine === turn) f(x); }; }
      state = ''; say('loading');
      try {
        hole = document.createElement('object'); hole.type = 'application/avplayer';
        hole.style.cssText = 'position:absolute;left:0;top:0;width:100%;height:100%';
        host.appendChild(hole); document.documentElement.classList.add('video-under');
        av.open(url);
        av.setListener({
          onbufferingstart: on(function () { if (!paused) say('loading'); }),
          onbufferingcomplete: on(function () { if (ready && !paused && now() === 'PLAYING') say('playing'); }),
          onstreamcompleted: on(function () { close(); say('ended'); }),
          onerror: on(fail)
        });
        place();
        attempt(function () { av.setDisplayMethod('PLAYER_DISPLAY_MODE_LETTER_BOX'); });
        if (from > 0 && !live) attempt(function () { av.seekTo(from); });
        av.prepareAsync(on(function () {
          ready = true;
          if (paused) return say('paused');
          try { av.play(); say('playing'); } catch (e) { fail(e); }
        }), on(fail));
      } catch (e) { fail(e); }
    }
    function at() { return away ? away.at : ready ? Math.max(0, Math.round(attempt(function () { return av.getCurrentTime(); }, 0) || 0)) : start; }

    // the decoder belongs to the app in front; one that keeps it is closed by the TV
    function seen() {
      if (document.hidden) {
        if (away || !hole) return;
        away = { at: at(), kept: ready && attempt(function () { av.suspend(); return true; }, false) };
        if (!away.kept) close();
        moving = false; screen();
      } else if (away) {
        var was = away; away = null;
        var back = was.kept && attempt(function () { if (live) av.restore(url); else av.restore(); return true; }, false);
        if (!back) return begin(was.at);
        if (paused) { if (now() === 'PLAYING') attempt(function () { av.pause(); }); }
        else if (now() !== 'PLAYING') attempt(function () { av.play(); });
        state = ''; say(paused ? 'paused' : 'playing');
      }
    }
    document.addEventListener('visibilitychange', seen);

    var me = {
      play: function (to, how) {
        how = how || {}; url = to; live = !!how.live; paused = false; start = live ? 0 : how.start || 0; away = null;
        if (document.hidden) { close(); away = { at: start, kept: false }; } else begin(start);
      },
      pause: function () { paused = true; if (ready && !away && attempt(function () { av.pause(); return true; }, false)) say('paused'); },
      resume: function () { paused = false; if (ready && !away) { if (attempt(function () { av.play(); return true; }, false)) say('playing'); else begin(at()); } },
      stop: function () { away = null; url = ''; start = 0; close(); state = ''; moving = false; screen(); },
      seek: function (ms) {
        ms = Math.max(0, Math.round(ms)); if (live) return;
        if (away) { away.at = ms; if (away.kept) { away.kept = false; close(); } return; }
        // one before the end, or it is over
        if (me.length()) ms = Math.min(ms, Math.max(0, me.length() - 1000));
        if (ready) attempt(function () { av.seekTo(ms, function () {}, function () {}); }); else start = ms;
      },
      at: at,
      length: function () { return live || !ready ? 0 : Math.max(0, Math.round(attempt(function () { return av.getDuration(); }, 0) || 0)); },
      onstate: function (f) { tell = f || function () {}; },
      destroy: function () { me.stop(); tell = function () {}; document.removeEventListener('visibilitychange', seen); }
    };
    return me;
  }

  var sound = window.tizen.tvaudiocontrol;
  function quiet(f) { return function () { return new Promise(function (ok) { ok(f()); }); }; }

  (K.platforms = K.platforms || {}).tizen = {
    kind: 'tizen',
    name: function () { return ['Samsung', model, 'Tizen', version].filter(Boolean).join(' '); },
    ready: function () {
      var input = tizen.tvinputdevice;
      if (input) attempt(function () {
        var has = input.getSupportedKeys().map(function (k) { return k.name; }), keys = WANTED.filter(function (k) { return has.indexOf(k) >= 0; });
        // one key it does not know, and it takes none of them
        try { input.registerKeyBatch(keys); } catch (e) { keys.forEach(function (k) { attempt(function () { input.registerKey(k); }); }); }
      });
      model = attempt(function () { return api('productinfo').getRealModel(); }, '') || '';
      version = attempt(function () { return tizen.systeminfo.getCapability('http://tizen.org/feature/platform.version'); }, '') || '';
      return Promise.resolve();
    },
    keyOf: function (e) { return KEYS[e.keyCode] || K.digitOf(e.keyCode); },
    apps: function () {
      return K.within(8000, 'the list of apps', function (ok, no) { tizen.application.getAppsInfo(ok, no); }).then(function (all) {
        var there = {}, taken = {}, out = [];
        all.forEach(function (a) { there[a.id] = true; });
        APPS.forEach(function (a) {
          var mine = a.ids.filter(function (id) { taken[id] = true; return there[id]; });
          if (mine.length) { found[a.pkg] = mine[0]; out.push({ pkg: a.pkg, label: a.label }); }
        });
        all.filter(function (a) { return a.show && a.name && !taken[a.id] && a.id.indexOf(SELF) !== 0 && STORE.test(a.id) && !NOISE.test(a.id + ' ' + a.name); })
          .sort(function (a, b) { return a.name.localeCompare(b.name); })
          .forEach(function (a) { out.push({ pkg: a.id, label: { fa: a.name, en: a.name } }); });
        return out;
      }).catch(function () { return APPS.filter(function (a) { return a.sure; }).map(function (a) { return { pkg: a.pkg, label: a.label }; }); });
    },
    open: function (pkg) { return first(idsOf(pkg), launch); },
    openLink: function (url) {
      var id = K.youtubeId(url);
      if (id) return first(idsOf('youtube'), function (app) { return control(OP + 'default', null, app, { PAYLOAD: '#watch?v=' + id + '&launch=launcher' }); }).catch(function () { return control(OP + 'view', url, null); });
      if (K.isYoutube(url)) return this.open('youtube');
      return first(['org.tizen.browser', null], function (app) { return control(OP + 'view', url, app); });
    },
    exit: function () { tizen.application.getCurrentApplication().exit(); },
    volume: sound ? {
      get: quiet(function () { return { level: sound.getVolume(), max: 100, muted: sound.isMute() }; }),
      up: quiet(function () { sound.setVolumeUp(); }),
      down: quiet(function () { sound.setVolumeDown(); }),
      mute: quiet(function () { sound.setMute(!sound.isMute()); })
    } : null,
    online: function () { return attempt(function () { return !!api('network').isConnectedToGateway(); }, navigator.onLine !== false); },
    door: function () {
      // made at the first call: platform.js, which has doorBy, comes after this file
      this.door = K.doorBy(function () { return control(OP + 'pick', null, DOOR, { caller: 'kashi' }); });
      return this.door();
    },
    video: video,
    stayAwake: function (on) { awake = !!on; screen(); }
  };
})(window.Kashi = window.Kashi || {});
