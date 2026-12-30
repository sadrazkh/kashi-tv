'use strict';
// Files between the phone and the box, piece by piece (docs/api.md), for the pages that need it. It stands on app.js.

const ended = () => new DOMException('stopped', 'AbortError');
/** Tries until the box has answered, however often the line breaks, and only while the phone is with the TV of [key]. The box's own no ends it, and [signal]. */
async function surely(key, f, { signal, lost } = {}) {
  for (let wait = 500, gone = false; ; wait = Math.min(wait * 2, 5000)) {
    if (signal?.aborted) throw ended();
    if (token === key) try { const r = await f(); if (gone) lost?.(false); return r; } catch (e) { if (e instanceof Refused) throw e; if (signal?.aborted) throw ended(); }
    if (!gone && wait > 500) { gone = true; lost?.(true); }
    await new Promise((r) => setTimeout(r, wait));
  }
}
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
  const key = how.key || token;
  for (let same = 0; got < file.size; how.tell?.(got)) {
    let piece;
    // an iPhone may take a picked file back while the page rests
    try { piece = await file.slice(got, got + (way.away ? 512 * 1024 : 2 * 1024 * 1024)).arrayBuffer(); } catch { throw new Refused(tr`گوشی دیگر این فایل را نمی‌دهد. دوباره انتخابش کن.`); }
    const r = await surely(key, () => plainBytes(key, pieceOf(path, got), piece, how.signal), how);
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
