// This TV's end of the relay's protocol (relay/server.js), as Away.kt is the box's. Twice: with the TV's own door, a small server
// beside this page that phones at home reach, and with a relay in the world where the family has one.
(function (K) {
  'use strict';
  var HOLD = 45000, heard = [], secret = K.store.get('secret', ''), door = null, relay = null, begun = false;
  if (!/^[0-9a-f]{64}$/.test(secret)) { secret = K.random(32); K.store.set('secret', secret); }
  var id = K.sha256(secret).slice(0, 32);
  function tell() { heard.forEach(function (fn) { fn(); }); }
  function base64(b) { var s = ''; for (var i = 0; i < b.length; i += 8192) s += String.fromCharCode.apply(null, b.subarray(i, i + 8192)); return btoa(s); }
  function bytes(s) { var t = atob(s), b = new Uint8Array(t.length); for (var i = 0; i < t.length; i++) b[i] = t.charCodeAt(i); return b; }

  /** One other end. [outside]: what comes from there is not from this home, and pairs with an invitation only. */
  function End(url, key, outside) { this.url = url; this.key = key; this.outside = outside; this.up = false; this.met = false; this.raw = false; this.version = ''; this.home = []; this.rest = 1000; this.over = false; this.wait = null; }
  End.prototype.post = function (what, body, ms, about) {
    var me = this, x = new XMLHttpRequest();
    var p = new Promise(function (ok, no) {
      x.open('POST', me.url + '/box/' + what); x.timeout = ms;
      x.setRequestHeader('Authorization', 'Bearer ' + me.key); x.setRequestHeader('X-Box', secret);
      about = about || { 'Content-Type': 'application/json' };
      for (var k in about) x.setRequestHeader(k, about[k]);
      x.onload = function () {
        if (x.status !== 200) return no(Object.assign(new Error('answered ' + x.status), { status: x.status }));
        try { ok(JSON.parse(x.responseText)); } catch (e) { no(e); }
      };
      x.onerror = x.ontimeout = x.onabort = function () { no(new Error('not reached')); };
      x.send(body || '{}');
    });
    p.stop = function () { x.abort(); };
    return p;
  };
  End.prototype.hello = function () {
    var me = this;
    return this.post('hello', '', 10000).then(function (r) {
      if (r.box !== id) throw new Error('no relay of Kashi');
      // a relay for everybody (RELAY_OPEN) passes only what the phones' app has locked, and that app does not know these TVs
      if (me.outside && r.open) throw new Error('only what is locked');
      me.raw = !!r.raw; me.version = String(r.version || '').slice(0, 60); me.home = Array.isArray(r.home) ? r.home : [];
    });
  };
  End.prototype.set = function (up) { if (this.up === up) return; this.up = up; tell(); };
  End.prototype.run = function () {
    var me = this;
    if (this.over || this.wait) return;
    // another app is in front: the door is told by this silence, and answers the phones itself
    if (!this.outside && document.hidden) return;
    var step = this.met ? Promise.resolve() : this.hello().then(function () { me.met = true; if (!me.outside) known(); });
    this.wait = step;
    step.then(function () {
      if (me.over) return;
      me.set(true); me.rest = 1000;
      me.wait = me.post('poll', '', HOLD);
      return me.wait.then(function (r) { (r.asks || []).forEach(function (a) { me.answer(a); }); });
    }).then(function () { me.wait = null; me.run(); }, function (e) {
      me.wait = null; me.met = false;
      if (me.over || (!me.outside && document.hidden)) return;
      me.set(false);
      // a TV may have ended the door for being idle: it is begun again
      setTimeout(me.outside ? function () { me.run(); } : openDoor, me.rest); me.rest = Math.min(me.rest * 2, e && (e.status === 401 || e.message === 'only what is locked') ? 300000 : 20000);
    });
  };
  End.prototype.answer = function (a) {
    var me = this, q = {}, body = '';
    for (var k in a.query) q[k] = String(a.query[k]);
    if (this.outside) q.outside = '1'; else delete q.outside;
    try { body = K.text(bytes(a.body || '')); } catch (e) { body = '?'; }          // no text at all: the box says it could not be read
    K.box.handle({ method: a.method, path: a.path, query: q, token: a.token, body: body, outside: this.outside }).then(function (r) {
      var out = typeof r.body === 'string' ? K.bytes(r.body) : r.body, about, sent;
      if (me.raw) { about = { 'Content-Type': r.type, 'X-Ask': a.id, 'X-Status': String(r.status) }; sent = out; }
      else sent = JSON.stringify({ id: a.id, status: r.status, type: r.type, body: base64(out) });
      // a kept line the other end has closed since fails once; the next one is new
      return me.post('answer', sent, 20000, about).catch(function () { return me.post('answer', sent, 20000, about); });
    }).catch(function () { /* the phone is told by the other end that nothing came */ });
  };
  End.prototype.stop = function () { this.over = true; if (this.wait && this.wait.stop) this.wait.stop(); this.set(false); };

  /** The door knows the phones by the hash of their keys: only for these it brings this page back to the front. */
  function known(front) {
    if (!door) return;
    var b = { tokens: K.box.devices().map(function (d) { return d.hash; }) }; if (front !== undefined) b.front = front;
    door.post('known', JSON.stringify(b), 5000).catch(function () {});
    if (front !== undefined) return;
    // and how the TV is, for a phone that asks while another app is in front
    Promise.all([K.box.state('fa', true), K.box.state('en', true)]).then(function (s) { return door.post('known', JSON.stringify({ state: { fa: s[0], en: s[1] } }), 5000); }).catch(function () {});
  }
  var none = 5000;                                         // until a TV that gave no door is asked again
  function openDoor() {
    if (document.hidden) return;                           // begun when it is shown again
    K.platform.door().catch(function () { return null; }).then(function (d) {
      if (!d) { setTimeout(openDoor, none); none = Math.min(none * 2, 300000); return; }
      none = 5000;
      if (!door) door = new End(d.url, 'kashi-door', false);
      door.url = d.url; door.run();
    });
  }
  function openRelay() {
    if (relay) relay.stop();
    var p = K.store.get('away', null); relay = p && p.url ? new End(p.url, p.key, true) : null;
    if (relay) relay.run();
  }

  K.away = {
    start: function () { if (begun) return; begun = true; openDoor(); openRelay(); K.box.on(function (what) { if (what === 'devices') known(); }); },
    on: function (fn) { heard.push(fn); },
    /** Where phones at home open this TV: one address for each of its own. */
    homes: function () { return door && door.up ? door.home.map(function (h) { return 'http://' + h + '/b/' + id + '/'; }) : []; },
    address: function () { return relay ? relay.url + '/b/' + id + '/' : ''; },
    up: function () { return { door: !!door && door.up, relay: !!relay && relay.up }; },
    version: function () { return relay ? relay.version : ''; },
    /** The phones' keys travel through it: never in the clear, but on the home network itself. */
    allowed: function (url) { return url.length <= 2048 && !/[?#\s]/.test(url) && (/^https:\/\/[^\/]+/i.test(url) || /^http:\/\/(10(\.\d{1,3}){3}|192\.168(\.\d{1,3}){2}|172\.(1[6-9]|2\d|3[01])(\.\d{1,3}){2})(:\d+)?$/i.test(url)); },
    /** The relay to use from now on; an empty [url]: none. Kept only where it is one and takes the key. */
    set: function (url, key) {
      if (!url) { K.store.set('away', null); setTimeout(openRelay, 1000); return Promise.resolve(); }              // the answer goes the old way yet
      return new End(url, key, true).hello().then(function () { K.store.set('away', { url: url, key: key }); openRelay(); }, function (e) {
        throw e.status === 401 ? key ? K.trouble('کلید رله درست نیست', 'The relay key is not right') : K.trouble('این رله کلید می‌خواهد', 'This relay needs a key')
          : e.message === 'only what is locked' ? K.trouble('این رله برای همه است و با تلویزیون سامسونگ و ال‌جی کار نمی‌کند. رله‌ی خودت را بگذار.', 'This relay is for everybody, and does not work with a Samsung or LG TV. Use a relay of your own.')
          : e.message === 'no relay of Kashi' || e.status ? K.trouble('در این نشانی رله‌ی کاشی نیست', 'There is no Kashi relay at this address')
            : K.trouble('به این نشانی نرسیدم. تلویزیون باید اینترنت داشته باشد.', 'I couldn’t reach this address. The TV needs internet.');
      });
    },
    /** To the front again, by the door: a page cannot do it itself. */
    wake: function () { if (door) door.post('wake', '', 5000).catch(function () {}); },
    front: function (pkg) { known(pkg); }
  };
  document.addEventListener('visibilitychange', function () {
    if (document.hidden) { if (door && door.wait && door.wait.stop) door.wait.stop(); }
    else if (!door) { if (begun) openDoor(); } else { door.rest = 1000; door.met = false; door.run(); }
  });
  window.addEventListener('online', function () { [door, relay].forEach(function (e) { if (e && !e.up) { e.rest = 1000; e.run(); } }); });
})(window.Kashi = window.Kashi || {});
