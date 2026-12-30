// What the TV remembers: JSON in localStorage, each name under "kashi.". Here too what is made of chance and of SHA-256.
(function (K) {
  'use strict';
  var heard = {}, held = {};
  K.store = {
    get: function (key, fallback) {
      if (key in held) return held[key];
      var v = null;
      try { v = JSON.parse(localStorage.getItem('kashi.' + key)); } catch (e) { /* half written: as if it were not there */ }
      return v === null || v === undefined ? fallback : v;
    },
    set: function (key, value) {
      delete held[key];
      // a TV whose storage is full still has it until it is turned off
      try { localStorage.setItem('kashi.' + key, JSON.stringify(value)); } catch (e) { held[key] = value; }
      (heard[key] || []).forEach(function (fn) { fn(value); });
    },
    on: function (key, fn) { (heard[key] = heard[key] || []).push(fn); }
  };

  function hex(bytes) { var s = ''; for (var i = 0; i < bytes.length; i++) s += (bytes[i] < 16 ? '0' : '') + bytes[i].toString(16); return s; }
  /** So many bytes of chance, in hex. */
  K.random = function (n) { return hex(crypto.getRandomValues(new Uint8Array(n))); };
  /** The bytes of a text in UTF-8, and back. */
  K.bytes = function (s) { var t = unescape(encodeURIComponent(s)), b = new Uint8Array(t.length); for (var i = 0; i < t.length; i++) b[i] = t.charCodeAt(i); return b; };
  K.text = function (b) { var s = ''; for (var i = 0; i < b.length; i += 8192) s += String.fromCharCode.apply(null, b.subarray(i, i + 8192)); return decodeURIComponent(escape(s)); };

  var ROUND = [], START = [];
  (function () {                                           // the first bits of the roots of the first primes, as the standard has them
    function part(x) { return (x - Math.floor(x)) * 4294967296 | 0; }
    for (var n = 2; ROUND.length < 64; n++) {
      var prime = true; for (var d = 2; d * d <= n; d++) if (n % d === 0) prime = false;
      if (prime) { if (START.length < 8) START.push(part(Math.pow(n, 1 / 2))); ROUND.push(part(Math.pow(n, 1 / 3))); }
    }
  })();
  /** In hex. crypto.subtle is not given to a page that came from a file. */
  K.sha256 = function (text) {
    var b = K.bytes(text), size = (b.length + 9 + 63) >> 6 << 6, all = new Uint8Array(size), view = new DataView(all.buffer), h = START.slice(), w = new Int32Array(64);
    all.set(b); all[b.length] = 128; view.setUint32(size - 8, Math.floor(b.length / 536870912)); view.setUint32(size - 4, b.length << 3 >>> 0);
    function turn(x, n) { return x >>> n | x << 32 - n; }
    for (var at = 0; at < size; at += 64) {
      var v = h.slice(), i;
      for (i = 0; i < 64; i++) {
        if (i < 16) w[i] = view.getInt32(at + i * 4);
        else {
          var x = w[i - 15], y = w[i - 2];
          w[i] = w[i - 16] + (turn(x, 7) ^ turn(x, 18) ^ x >>> 3) + w[i - 7] + (turn(y, 17) ^ turn(y, 19) ^ y >>> 10) | 0;
        }
        var e = v[4], a = v[0];
        var one = v[7] + (turn(e, 6) ^ turn(e, 11) ^ turn(e, 25)) + (e & v[5] ^ ~e & v[6]) + ROUND[i] + w[i] | 0;
        var two = (turn(a, 2) ^ turn(a, 13) ^ turn(a, 22)) + (a & v[1] ^ a & v[2] ^ v[1] & v[2]) | 0;
        v = [one + two | 0, a, v[1], v[2], v[3] + one | 0, e, v[5], v[6]];
      }
      for (i = 0; i < 8; i++) h[i] = h[i] + v[i] | 0;
    }
    return h.map(function (n) { return ('0000000' + (n >>> 0).toString(16)).slice(-8); }).join('');
  };
})(window.Kashi = window.Kashi || {});
