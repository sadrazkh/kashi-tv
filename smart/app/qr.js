// A QR code for the TV's own screens: bytes, level M, versions 1 to 10 (213 bytes). What ZXing does for the Android box.
(function (K) {
  'use strict';
  var EXP = [], LOG = [], i, x;
  for (i = 0, x = 1; i < 255; i++) { EXP[i] = x; LOG[x] = i; x <<= 1; if (x > 255) x ^= 0x11d; }
  function mul(a, b) { return a && b ? EXP[(LOG[a] + LOG[b]) % 255] : 0; }

  // by version: all bytes, check bytes of a block, blocks, and where the small squares stand
  var ALL = [26, 44, 70, 100, 134, 172, 196, 242, 292, 346], CHECK = [10, 16, 26, 18, 24, 16, 18, 22, 22, 26], BLOCKS = [1, 1, 1, 2, 2, 4, 4, 4, 5, 5];
  var SMALL = [[], [6, 18], [6, 22], [6, 26], [6, 30], [6, 34], [6, 22, 38], [6, 24, 42], [6, 26, 46], [6, 28, 50]];

  function bytesOf(text) { return unescape(encodeURIComponent(text)).split('').map(function (c) { return c.charCodeAt(0); }); }
  function holds(v) { return ALL[v - 1] - CHECK[v - 1] * BLOCKS[v - 1]; }

  /** The bytes as they are drawn: the data of all blocks in turn, then their check bytes. */
  function words(bytes, v) {
    var bits = [], data = [], size = holds(v), i, j;
    function put(n, many) { for (var k = many - 1; k >= 0; k--) bits.push((n >> k) & 1); }
    put(4, 4); put(bytes.length, v < 10 ? 8 : 16); bytes.forEach(function (b) { put(b, 8); });
    for (i = 0; i < 4 && bits.length < size * 8; i++) bits.push(0);
    while (bits.length % 8) bits.push(0);
    for (i = 0; i < bits.length; i += 8) data.push(parseInt(bits.slice(i, i + 8).join(''), 2));
    for (i = 0; data.length < size; i++) data.push(i % 2 ? 0x11 : 0xec);

    var n = CHECK[v - 1], many = BLOCKS[v - 1], gen = [1], blocks = [], checks = [], at = 0, out = [];
    for (i = 0; i < n; i++) { var next = gen.concat(0); for (j = 0; j < gen.length; j++) next[j + 1] ^= mul(gen[j], EXP[i]); gen = next; }
    for (i = 0; i < many; i++) {
      var len = Math.floor(size / many) + (i >= many - size % many ? 1 : 0), b = data.slice(at, at + len), r = b.slice();
      at += len;
      for (j = 0; j < n; j++) r.push(0);
      for (j = 0; j < len; j++) for (var k = 0, head = r[j]; k <= n; k++) r[j + k] ^= mul(gen[k], head);
      blocks.push(b); checks.push(r.slice(len));
    }
    [blocks, checks].forEach(function (set) {
      for (i = 0; i < set[set.length - 1].length; i++) set.forEach(function (one) { if (i < one.length) out.push(one[i]); });
    });
    return out;
  }

  /** The remainder of [v] shifted by [n] bits, by [poly]. */
  function rest(v, n, poly) { var r = v << n; for (var i = 31; i >= n; i--) if ((r >>> i) & 1) r ^= poly << (i - n); return r; }
  var MASKS = [
    function (r, c) { return (r + c) % 2 === 0; }, function (r) { return r % 2 === 0; }, function (r, c) { return c % 3 === 0; }, function (r, c) { return (r + c) % 3 === 0; },
    function (r, c) { return (Math.floor(r / 2) + Math.floor(c / 3)) % 2 === 0; }, function (r, c) { return r * c % 2 + r * c % 3 === 0; },
    function (r, c) { return (r * c % 2 + r * c % 3) % 2 === 0; }, function (r, c) { return ((r + c) % 2 + r * c % 3) % 2 === 0; }
  ];

  function draw(all, v, mask) {
    var N = 17 + 4 * v, m = [], r, c, i;
    for (r = 0; r < N; r++) { m.push([]); for (c = 0; c < N; c++) m[r].push(null); }
    function square(r0, c0, half, light) {
      for (var a = -half; a <= half; a++) for (var b = -half; b <= half; b++) if (m[r0 + a] && m[r0 + a][c0 + b] !== undefined) m[r0 + a][c0 + b] = light.indexOf(Math.max(Math.abs(a), Math.abs(b))) < 0;
    }
    square(3, 3, 4, [2, 4]); square(3, N - 4, 4, [2, 4]); square(N - 4, 3, 4, [2, 4]);
    SMALL[v - 1].forEach(function (a, x, set) { set.forEach(function (b, y) {
      var last = set.length - 1;
      if (!((x === 0 && y === 0) || (x === 0 && y === last) || (x === last && y === 0))) square(a, b, 2, [1]);
    }); });
    for (i = 8; i < N - 8; i++) m[6][i] = m[i][6] = i % 2 === 0;
    var form = ((mask << 10) | rest(mask, 10, 0x537)) ^ 0x5412;               // level M is 00
    function f(k) { return ((form >> k) & 1) === 1; }
    for (i = 0; i < 6; i++) { m[8][i] = f(14 - i); m[i][8] = f(i); }
    m[8][7] = f(8); m[8][8] = f(7); m[7][8] = f(6);
    for (i = 0; i < 7; i++) m[N - 1 - i][8] = f(14 - i);
    for (i = 0; i < 8; i++) m[8][N - 8 + i] = f(7 - i);
    m[N - 8][8] = true;
    if (v > 6) {
      var ver = (v << 12) | rest(v, 12, 0x1f25);
      for (i = 0; i < 18; i++) m[Math.floor(i / 3)][N - 11 + i % 3] = m[N - 11 + i % 3][Math.floor(i / 3)] = ((ver >> i) & 1) === 1;
    }
    var at = 0, up = true;
    for (c = N - 1; c > 0; c -= 2) {
      if (c === 6) c--;
      for (i = 0; i < N; i++) for (var s = 0; s < 2; s++) {
        r = up ? N - 1 - i : i;
        if (m[r][c - s] !== null) continue;
        var bit = at < all.length * 8 ? (all[at >> 3] >> (7 - (at & 7))) & 1 : 0; at++;
        m[r][c - s] = (bit === 1) !== MASKS[mask](r, c - s);
      }
      up = !up;
    }
    return m;
  }

  /** How hard it is to read, by the standard's four rules. */
  function cost(m) {
    var N = m.length, sum = 0, dark = 0, r, c;
    function line(get) {
      for (var i = 0, run = 0, was = null, s = ''; i < N; i++) {
        var d = get(i); s += d ? 1 : 0;
        if (d === was) { run++; if (run === 5) sum += 3; else if (run > 5) sum++; } else { run = 1; was = d; }
      }
      for (var at = 0; at + 11 <= N; at++) { var p = s.substr(at, 11); if (p === '10111010000' || p === '00001011101') sum += 40; }
    }
    for (r = 0; r < N; r++) { line(function (i) { return m[r][i]; }); line(function (i) { return m[i][r]; }); }
    for (r = 0; r < N; r++) for (c = 0; c < N; c++) {
      if (m[r][c]) dark++;
      if (r && c && m[r][c] === m[r - 1][c] && m[r][c] === m[r][c - 1] && m[r][c] === m[r - 1][c - 1]) sum += 3;
    }
    return sum + Math.floor(Math.abs(dark * 100 / N / N - 50) / 5) * 10;
  }

  /** Its rows, true where it is dark; null: too long. */
  K.qr = function (text) {
    var bytes = bytesOf(String(text)), v = 1;
    while (v <= 10 && bytes.length + (v < 10 ? 2 : 3) > holds(v)) v++;
    if (v > 10) return null;
    var all = words(bytes, v), best = null, least = Infinity;
    for (var k = 0; k < 8; k++) { var m = draw(all, v, k), n = cost(m); if (n < least) { least = n; best = m; } }
    return best;
  };
})(window.Kashi = window.Kashi || {});
