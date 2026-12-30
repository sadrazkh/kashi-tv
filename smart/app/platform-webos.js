(function (K) {
  'use strict';
  // LG, webOS TV 4.0 and newer. The TV's own services are asked over its bus; only those LG documents for every app.
  var Bridge = window.WebOSServiceBridge || window.PalmServiceBridge, system = window.webOSSystem || window.PalmSystem;
  if (!Bridge) return;

  var held = [];                                           // a bridge that is collected never answers
  /** One question to a service of the TV. [each]: a subscription, told of every answer. */
  function luna(uri, args, each) {
    return K.within(6000, uri, function (ok, no) {
      var b = new Bridge(); held.push(b);
      function free() { if (!each) held.splice(held.indexOf(b), 1); }
      b.onservicecallback = function (said) {
        var o; try { o = JSON.parse(said); } catch (e) { o = {}; }
        var bad = o.returnValue === false || o.errorCode;
        if (each && !bad) each(o);
        free();
        if (bad) no(o); else ok(o);
      };
      b.call(uri, JSON.stringify(args || {}));
    });
  }

  // 33 and 34 are the channel keys; LG's list of keys leaves them out
  var KEYS = { 37: 'left', 38: 'up', 39: 'right', 40: 'down', 13: 'ok', 461: 'back', 415: 'play', 19: 'pause', 413: 'stop', 417: 'next', 412: 'prev', 10252: 'toggle',
    403: 'red', 404: 'green', 405: 'yellow', 406: 'blue', 33: 'chup', 34: 'chdown', 457: 'info', 458: 'guide', 447: 'volup', 448: 'voldown', 449: 'mute' };
  var APPS = [
    { pkg: 'youtube', id: 'youtube.leanback.v4', label: { fa: 'یوتیوب', en: 'YouTube' }, sure: true },
    { pkg: 'netflix', id: 'netflix', label: { fa: 'نتفلیکس', en: 'Netflix' } },
    { pkg: 'prime', id: 'amazon', label: { fa: 'پرایم ویدیو', en: 'Prime Video' } },
    { pkg: 'disney', id: 'com.disney.disneyplus-prod', label: { fa: 'دیزنی پلاس', en: 'Disney+' } },
    { pkg: 'spotify', id: 'spotify-beehive', label: { fa: 'اسپاتیفای', en: 'Spotify' } },
    { pkg: 'plex', id: 'cdp-30', label: { fa: 'پلکس', en: 'Plex' } },
    { pkg: 'tv', id: 'com.webos.app.livetv', label: { fa: 'آنتن تلویزیون', en: 'Live TV' } },
    { pkg: 'browser', id: 'com.webos.app.browser', label: { fa: 'مرورگر', en: 'Browser' }, sure: true }
  ];
  var LAUNCH = 'luna://com.webos.applicationManager/launch', AUDIO = 'luna://com.webos.audio/';
  var about = {}, net = null, muted = false;

  function launch(id, params) { return luna(LAUNCH, params ? { id: id, params: params } : { id: id }).then(function () {}); }
  function idOf(pkg) { for (var i = 0; i < APPS.length; i++) if (APPS[i].pkg === pkg) return APPS[i].id; return pkg; }
  function loud(what, args) { return luna(AUDIO + what, args).then(function () {}); }
  /** Not in LG's list, so it may well be refused: the level is then not known. */
  function level() {
    return luna(AUDIO + 'getVolume').then(function (o) {
      var s = o.volumeStatus || o; if (typeof s.muteStatus === 'boolean') muted = s.muteStatus; else if (typeof s.muted === 'boolean') muted = s.muted;
      return { level: typeof s.volume === 'number' ? s.volume : null, max: 100, muted: muted };
    }).catch(function () { return { level: null, max: 100, muted: muted }; });
  }

  (K.platforms = K.platforms || {}).webos = {
    kind: 'webos',
    name: function () { return ['LG', about.modelName, 'webOS TV', about.sdkVersion].filter(Boolean).join(' '); },
    ready: function () {
      luna('luna://com.palm.connectionmanager/getStatus', { subscribe: true }, function (o) { if (typeof o.isInternetConnectionAvailable === 'boolean') net = o.isInternetConnectionAvailable; }).catch(function () {});
      return luna('luna://com.webos.service.tv.systemproperty/getSystemInfo', { keys: ['modelName', 'sdkVersion'] }).then(function (o) { about = o; }, function () {});
    },
    keyOf: function (e) { return KEYS[e.keyCode] || K.digitOf(e.keyCode); },
    apps: function () {
      return Promise.all(APPS.map(function (a) {
        return luna('luna://com.webos.applicationManager/getAppLoadStatus', { appId: a.id }).then(function (o) { return !!o.exist; }, function () { return !!a.sure; });
      })).then(function (there) { return APPS.filter(function (a, i) { return there[i]; }).map(function (a) { return { pkg: a.pkg, label: a.label }; }); });
    },
    open: function (pkg) { return launch(idOf(pkg)); },
    openLink: function (url) {
      var id = K.youtubeId(url);
      if (id) return launch(idOf('youtube'), { contentTarget: 'https://www.youtube.com/tv?v=' + id });
      return K.isYoutube(url) ? launch(idOf('youtube')) : launch(idOf('browser'), { target: url });
    },
    /** From webOS TV 6 the TV asks first; an older one shows its own home. */
    exit: function () { if (system && system.platformBack) system.platformBack(); else window.close(); },
    volume: {
      get: level,
      up: function () { return loud('volumeUp'); },
      down: function () { return loud('volumeDown'); },
      mute: function () { return level().then(function (v) { return loud('setMuted', { muted: !v.muted }); }).then(function () { muted = !muted; }); }
    },
    online: function () { return net === null ? navigator.onLine !== false : net; },
    door: function () {
      // made at the first call: platform.js, which has doorBy, comes after this file
      this.door = K.doorBy(function () { return luna('luna://ir.kashi.tv.service/open'); });
      return this.door();
    },
    video: function (host) { return K.videoTag(host, { release: true }); },
    /** webOS has no such word for apps; its screensaver keeps away from a video that fills the screen by itself. */
    stayAwake: function () {}
  };
})(window.Kashi = window.Kashi || {});
