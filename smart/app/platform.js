(function (K) {
  'use strict';
  // Which TV this is. Each platform-*.js has left its own in K.platforms; what they share is here.
  var P = K.platforms = K.platforms || {};

  /** An address of a YouTube video → its id; '' for any other address. */
  K.youtubeId = function (url) {
    var m = /^https?:\/\/(?:[\w-]+\.)*(?:youtube(?:-nocookie)?\.com|youtu\.be)(\/[^#]*)/i.exec(String(url));
    if (!m) return '';
    var id = /^https?:\/\/youtu\.be\/([\w-]{11})(?![\w-])/i.exec(url) || /^\/(?:shorts|embed|live|v)\/([\w-]{11})(?![\w-])/.exec(m[1]) || /^\/(?:watch|tv)?\/?\?(?:[^#]*&)?v=([\w-]{11})(?![\w-])/.exec(m[1]);
    return id ? id[1] : '';
  };
  /** YouTube's other pages go to its app too, but the results of a search do not: the app cannot be told what was looked for. */
  K.isYoutube = function (url) { return /^https?:\/\/(?:[\w-]+\.)*(?:youtube\.com|youtu\.be)(?:[\/?#]|$)/i.test(url) && !/^[^?#]*\/results(?:[?#]|$)/i.test(url); };

  /** [f](ok, no) with an end to it: a TV that never answers must not keep the page waiting. */
  K.within = function (ms, what, f) {
    return new Promise(function (ok, no) {
      var late = setTimeout(function () { no(new Error(what + ': no answer')); }, ms);
      function done(g) { return function (v) { clearTimeout(late); g(v); }; }
      var fail = done(function (e) { no(e instanceof Error ? e : new Error(what + ': ' + ((e && (e.errorText || e.message || e.name)) || e))); });
      try { f(done(ok), fail); } catch (e) { fail(e); }
    });
  };

  /** Whether anything answers there. Its words are not asked for, so that no rule about other sites is in the way. */
  K.answers = function (url, ms) {
    return K.within(ms, url, function (ok, no) { fetch(url, { mode: 'no-cors', cache: 'no-store' }).then(ok, no); }).then(function () { return true; }, function () { return false; });
  };

  /**
   * The door: begun with [start] unless it is there, and then waited for. To be asked again whenever it stops answering:
   * a TV may end a service it finds idle. null: this TV has none, and the relay is the only way in.
   */
  K.doorBy = function (start) {
    var url = 'http://127.0.0.1:8765', going = null;
    return function () {
      if (going) return going;
      function wait(left) { return K.answers(url + '/', 1000).then(function (up) { return up || (left > 0 && new Promise(function (r) { setTimeout(r, 400); }).then(function () { return wait(left - 1); })); }); }
      going = wait(0).then(function (up) { return up || start().then(function () { return wait(10); }); }).then(function (up) { return up ? { url: url } : null; }, function () { return null; });
      going.then(function () { going = null; });
      return going;
    };
  };

  K.platform = P.tizen || P.webos || P.browser;
})(window.Kashi = window.Kashi || {});
