'use strict';
// A QR code for the tests' camera: version 6, level L, one mask; up to 134 bytes. The TV's own are made by ZXing.
const EXP = [], LOG = [];
for (let i = 0, x = 1; i < 255; i++) { EXP[i] = x; LOG[x] = i; x <<= 1; if (x > 255) x ^= 0x11d; }
const mul = (a, b) => (a && b ? EXP[(LOG[a] + LOG[b]) % 255] : 0);

/** Its rows, true where it is dark. */
function qr(text) {
  const bytes = [...Buffer.from(text)], bits = [];
  if (bytes.length > 134) throw new Error('too long');
  const put = (v, n) => { for (let i = n - 1; i >= 0; i--) bits.push((v >> i) & 1); };
  put(4, 4); put(bytes.length, 8); bytes.forEach((b) => put(b, 8)); put(0, 4); while (bits.length % 8) bits.push(0);
  const data = []; for (let i = 0; i < bits.length; i += 8) data.push(parseInt(bits.slice(i, i + 8).join(''), 2));
  for (let i = 0; data.length < 136; i++) data.push(i % 2 ? 0x11 : 0xec);
  let gen = [1]; for (let i = 0; i < 18; i++) { const next = [...gen, 0]; gen.forEach((g, j) => { next[j + 1] ^= mul(g, EXP[i]); }); gen = next; }
  const blocks = [data.slice(0, 68), data.slice(68, 136)], checks = blocks.map((b) => {
    const r = [...b, ...Array(18).fill(0)];
    for (let i = 0; i < b.length; i++) { const k = r[i]; gen.forEach((g, j) => { r[i + j] ^= mul(g, k); }); }
    return r.slice(b.length);
  });
  const all = []; for (const set of [blocks, checks]) for (let i = 0; i < set[0].length; i++) for (const b of set) all.push(b[i]);

  const N = 41, m = Array.from({ length: N }, () => Array(N).fill(null));
  const box = (r0, c0, f, a, z) => { for (let r = a; r <= z; r++) for (let c = a; c <= z; c++) if (m[r0 + r]?.[c0 + c] !== undefined) m[r0 + r][c0 + c] = f(Math.max(Math.abs(r), Math.abs(c))); };
  for (const [r, c] of [[3, 3], [3, N - 4], [N - 4, 3]]) box(r, c, (d) => d !== 2 && d !== 4, -4, 4);
  for (let i = 8; i < N - 8; i++) m[6][i] = m[i][6] = i % 2 === 0;
  box(34, 34, (d) => d !== 1, -2, 2);
  const form = 0b111011111000100, f = (i) => ((form >> i) & 1) === 1;
  for (let i = 0; i < 6; i++) { m[8][i] = f(14 - i); m[i][8] = f(i); }
  m[8][7] = f(8); m[8][8] = f(7); m[7][8] = f(6);
  for (let i = 0; i < 7; i++) m[N - 1 - i][8] = f(14 - i);
  for (let i = 0; i < 8; i++) m[8][N - 8 + i] = f(7 - i);
  m[N - 8][8] = true;
  let at = 0, up = true;
  for (let c = N - 1; c > 0; c -= 2) {
    if (c === 6) c--;
    for (let i = 0; i < N; i++) for (const cc of [c, c - 1]) { const r = up ? N - 1 - i : i; if (m[r][cc] === null) { const b = at < all.length * 8 ? (all[at >> 3] >> (7 - (at & 7))) & 1 : 0; at++; m[r][cc] = (b === 1) !== ((r + cc) % 2 === 0); } }
    up = !up;
  }
  return m;
}

/** A film of it for Chrome's pretend camera (--use-file-for-fake-video-capture, .y4m). */
function film(text) {
  const W = 640, H = 480, m = qr(text), k = 9, x0 = (W - 41 * k) >> 1, y0 = (H - 41 * k) >> 1, y = Buffer.alloc(W * H, 200);
  for (let j = -4 * k; j < 45 * k; j++) for (let i = -4 * k; i < 45 * k; i++) if (y0 + j >= 0 && y0 + j < H) y[(y0 + j) * W + x0 + i] = m[Math.floor(j / k)]?.[Math.floor(i / k)] ? 30 : 225;
  const frame = Buffer.concat([Buffer.from('FRAME\n'), y, Buffer.alloc(W * H / 2, 128)]);
  return Buffer.concat([Buffer.from(`YUV4MPEG2 W${W} H${H} F10:1 Ip A1:1 C420jpeg\n`), ...Array(10).fill(frame)]);
}
module.exports = { qr, film };
