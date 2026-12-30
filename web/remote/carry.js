'use strict';
// Files between the phone and the box, piece by piece (docs/api.md), for the pages that need it. It stands on app.js.

const ended = () => new DOMException('stopped', 'AbortError');
/** Tries until the box has answered, however often the line breaks, and only while the phone is with the TV of [key]. The box's own no ends it, and [signal]. */
async function surely(key, f, { signal, lost } = {}) {
  for (let wait = 500, gone = false; ; wait = Math.min(wait * 2, 5000)) {
    if (signal?.aborted) throw ended();
    if (token === key) try { const r = await f(); if (gone) lost?.(false); return r; } catch (e) { if (e instanceof Refused) { if (gone) lost?.(false); throw e; } if (signal?.aborted) throw ended(); }
    if (!gone && wait > 500) { gone = true; lost?.(true); }
    await new Promise((r) => setTimeout(r, wait));
  }
}
/** The relay's word that it cannot reach the box is no «no» of the box's: for surely(). */
const askOnce = (path, body, seconds) => ask(path, body, seconds).catch((e) => { throw e.status >= 502 ? new Error('later') : e; });
/** A request with plain bytes in it, or in its answer. Heard of no more after a while, it is over. */
async function plainBytes(key, path, body, signal) {
  const ctl = new AbortController(), end = () => ctl.abort(), timer = setTimeout(end, way.away ? 90000 : 40000); signal?.addEventListener('abort', end);
  try {
    const r = await request(path, { method: body ? 'POST' : 'GET', signal: ctl.signal, headers: { Authorization: 'Bearer ' + key, ...(body && { 'Content-Type': 'application/octet-stream' }) }, body });
    if (r.status >= 500) throw new Error('later');
    if (!r.ok) throw new Refused((await r.json().catch(() => ({}))).error || tr`فایل نرسید`);
    return body ? await r.json() : await r.arrayBuffer();
  } finally { clearTimeout(timer); signal?.removeEventListener('abort', end); }
}
const pieceOf = (path, at) => path + (path.includes('?') ? '&' : '?') + 'at=' + at;
/** All [size] bytes that GET [path] has. [how]: tell(bytes so far), lost(true or false), signal. */
async function bring(path, size, how = {}) {
  const key = token, parts = [];
  for (let at = 0; at < size; how.tell?.(at)) {
    const b = await surely(key, () => plainBytes(key, pieceOf(path, at), null, how.signal), how);
    if (!b.byteLength) throw new Refused(tr`فایل کامل نرسید. دوباره بزن.`);
    parts.push(b); at += b.byteLength;
  }
  return new Blob(parts);
}
/** [file] to POST [path], from [got] on: the box says after each piece how much it has. how.key: of the TV it is for, where that may no longer be the open one. */
async function give(path, file, got, how = {}) {
  const key = how.key || token, KB = 1024;
  // from afar nobody knows how much goes at once: a small piece first, larger ones where it is quick, and smaller where it is slow or breaks
  let far = 128 * KB;
  const next = async () => {
    const away = way.away, n = away ? far : 2048 * KB, began = performance.now(); let piece;
    // an iPhone may take a picked file back while the page rests
    try { piece = await file.slice(got, got + n).arrayBuffer(); } catch { throw new Refused(tr`گوشی دیگر این فایل را نمی‌دهد. دوباره انتخابش کن.`); }
    try { const r = await plainBytes(key, pieceOf(path, got), piece, how.signal), took = performance.now() - began; if (away) far = took < 2000 ? Math.min(far * 2, 1024 * KB) : took > 8000 ? Math.max(far / 2, 32 * KB) : far; return r; }
    catch (e) { if (away) far = Math.max(far / 2, 32 * KB); throw e; }
  };
  for (let same = 0; got < file.size; how.tell?.(got)) {
    const r = await surely(key, next, how);
    if (r.got > got) same = 0; else if (++same > 5) throw new Refused(tr`فایل نمی‌رسد. جای خالی تلویزیون را نگاه کن.`);
    got = r.got;
  }
}
/**
 * Into the phone's own files; false: they thought better of it. Only right after a tap: an iPhone opens its share sheet
 * («Save to Files», «Save Image») for nothing else, and its app on the home screen has no other way to keep a file.
 */
async function keepFile(name, blob) {
  const file = new File([blob], name, { type: blob.type || 'application/octet-stream' });
  if (/iP(hone|ad|od)/.test(navigator.userAgent) && navigator.canShare?.({ files: [file] })) try { await navigator.share({ files: [file] }); return true; } catch (e) { if (e.name === 'AbortError') return false; throw e; }
  const a = el('a', { href: URL.createObjectURL(file), download: name }); document.body.append(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 60000);
  return true;
}
