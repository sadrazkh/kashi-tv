'use strict';
// As Sealed.kt: what comes by the relay locked, for the pretend box.
const crypto = require('crypto');
const mac = (hash, what) => crypto.createHmac('sha256', hash).update(what).digest(), WINDOW = 5 * 60000;
const names = new Map(), of = (hash) => { if (!names.has(hash)) names.set(hash, { name: mac(hash, 'kashi sealed name').subarray(0, 8), key: mac(hash, 'kashi sealed key') }); return names.get(hash); };

module.exports = () => {
  const start = Date.now(), e = crypto.randomBytes(8).toString('hex'), seen = new Map(), now = () => Date.now() - start;
  return {
    /** Of the [hashes] of keys and invitations the one that it is locked with; null: none of them, or somebody changed it. */
    open(b, hashes) {
      const hash = b[0] === 1 && b.length > 37 && hashes.find((h) => of(h).name.equals(b.subarray(1, 9))); if (!hash) return null;
      try {
        const d = crypto.createDecipheriv('aes-256-gcm', of(hash).key, b.subarray(9, 21)); d.setAAD(Buffer.from('ask')); d.setAuthTag(b.subarray(-16));
        const all = Buffer.concat([d.update(b.subarray(21, -16)), d.final()]), end = all.indexOf(10);
        return { hash, ...JSON.parse(all.subarray(0, end)), body: all.subarray(end + 1) };
      } catch { return null; }
    },
    /** Not one that was here already, and not from before this start. */
    fresh(a) {
      for (const [n, t] of seen) { if (now() - t < WINDOW * 2) break; seen.delete(n); }
      if (a.e !== e || Math.abs(now() - a.t) > WINDOW || seen.has(a.n)) return false;
      seen.set(a.n, now()); return true;
    },
    close(a, status, type, body) {
      const iv = crypto.randomBytes(12), c = crypto.createCipheriv('aes-256-gcm', of(a.hash).key, iv); c.setAAD(Buffer.from('answer ' + a.n));
      return Buffer.concat([Buffer.from([1]), iv, c.update(JSON.stringify({ s: status, c: type, e, t: now() }) + '\n'), c.update(body), c.final(), c.getAuthTag()]);
    }
  };
};
