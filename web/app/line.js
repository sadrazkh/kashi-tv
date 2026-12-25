'use strict';
// The straight line from this page to the box at home; link/main.go is its other end. A page on https
// may not ask a plain http address, but it may open a WebRTC line to one. What two browsers would tell
// each other through a server first is known here from the QR code: the box's address, and its certificate.

const HEAD = 1, BODY = 2, END = 3, STOP = 4, PIECE = 16 * 1024 - 5, AHEAD = 256 * 1024;

class Line {
  /** [box]: { hosts, port, print }. A line that is open, or an error within [seconds], or when [signal] ends it. */
  static async open(box, seconds = 5, signal) {
    const line = new Line(), stop = () => line.close();
    signal?.addEventListener('abort', stop);
    // what a closed connection was asked for never comes, so it is not waited for by itself
    line.#dial(box).catch((e) => line.#no(e));
    try {
      await Promise.race([line.#open, new Promise((_, no) => setTimeout(() => no(new Error('no answer')), seconds * 1000))]);
      return line;
    } catch (e) { line.close(); throw e; } finally { signal?.removeEventListener('abort', stop); }
  }

  #pc = new RTCPeerConnection();
  #dc = this.#pc.createDataChannel('kashi');
  #asks = new Map();
  #last = 0;
  #over = false;
  #no;
  #open = new Promise((yes, no) => { this.#no = no; this.#dc.onopen = yes; });
  /** Set by who wants to know. */
  onclose = null;
  get up() { return !this.#over && this.#dc.readyState === 'open'; }

  async #dial({ hosts, port, print }) {
    this.#dc.binaryType = 'arraybuffer';
    this.#dc.onclose = () => this.close();
    this.#dc.onmessage = (e) => this.#hear(e.data);
    this.#pc.onconnectionstatechange = () => {
      const { connectionState: now, iceConnectionState: found } = this.#pc;
      // something answers there, with another certificate
      if (now === 'failed' && /connected|completed/.test(found)) this.#no(new Error('another box'));
      if (/failed|closed|disconnected/.test(now)) this.close();
    };
    await this.#pc.setLocalDescription(await this.#pc.createOffer());
    // new for each line, and its password too
    const name = 'kashi' + [...crypto.getRandomValues(new Uint8Array(27))].map((b) => (b % 36).toString(36)).join('');
    await this.#pc.setRemoteDescription({ type: 'answer', sdp: [
      'v=0', 'o=- 1 1 IN IP4 127.0.0.1', 's=-', 't=0 0', 'a=ice-lite', 'a=group:BUNDLE 0',
      'm=application 9 UDP/DTLS/SCTP webrtc-datachannel', 'c=IN IP4 0.0.0.0', 'a=mid:0',
      'a=ice-ufrag:' + name, 'a=ice-pwd:' + name,
      'a=fingerprint:sha-256 ' + print.toUpperCase().match(/../g).join(':'), 'a=setup:passive',
      'a=sctp-port:5000', 'a=max-message-size:65536',
      ...hosts.map((h, i) => `a=candidate:${i + 1} 1 udp ${2130706431 - i} ${h} ${port} typ host`), 'a=end-of-candidates', ''
    ].join('\r\n') });
  }

  close() {
    this.#over = true;
    this.#pc.close(); this.#no(new Error('closed'));
    for (const a of this.#asks.values()) a.no(new Error('the line closed'));
    this.#asks.clear();
    const said = this.onclose; this.onclose = null; said?.();
  }

  #send(kind, id, bytes = new Uint8Array(0)) {
    const m = new Uint8Array(5 + bytes.length);
    m[0] = kind; new DataView(m.buffer).setUint32(1, id); m.set(bytes, 5);
    this.#dc.send(m);
  }

  #hear(data) {
    const kind = new Uint8Array(data, 0, 1)[0], id = new DataView(data).getUint32(1), rest = data.slice(5), a = this.#asks.get(id);
    if (!a) return;
    if (kind === HEAD) a.head = JSON.parse(new TextDecoder().decode(rest));
    else if (kind === BODY) a.parts.push(rest);
    else {
      this.#asks.delete(id);
      if (kind === END && a.head) a.yes(new Response(new Blob(a.parts, { type: a.head.c }), { status: a.head.s, headers: { 'Content-Type': a.head.c } }));
      else a.no(new Error('refused'));
    }
  }

  async #room() {
    while (this.#dc.bufferedAmount > AHEAD) {
      this.#dc.bufferedAmountLowThreshold = AHEAD / 2;
      await Promise.race([new Promise((r) => this.#dc.addEventListener('bufferedamountlow', r, { once: true })), new Promise((r) => setTimeout(r, 1000))]);
      if (!this.up) throw new Error('the line closed');
    }
  }

  /** As fetch(). [path] begins with "api/". */
  async call(path, { method = 'GET', headers = {}, body, signal } = {}) {
    if (!this.up) throw new Error('the line closed');
    signal?.throwIfAborted();
    const id = this.#last = this.#last % 0xffffffff + 1, blob = body == null ? null : new Blob([body]);
    const answer = new Promise((yes, no) => this.#asks.set(id, { yes, no, parts: [], head: null }));
    answer.catch(() => {});
    signal?.addEventListener('abort', () => {
      const a = this.#asks.get(id); if (!a) return;
      this.#asks.delete(id); a.no(signal.reason);
      if (this.up) this.#send(STOP, id);
    });
    this.#send(HEAD, id, new TextEncoder().encode(JSON.stringify({
      m: method, p: '/' + path, t: String(headers.Authorization || '').replace(/^Bearer /, ''), c: headers['Content-Type'] || '', n: blob ? blob.size : 0 })));
    if (blob?.size) {
      for (let at = 0; at < blob.size && this.#asks.has(id);) {
        const some = new Uint8Array(await blob.slice(at, at + PIECE * 32).arrayBuffer());
        for (let i = 0; i < some.length && this.#asks.has(id); i += PIECE) { await this.#room(); this.#send(BODY, id, some.subarray(i, i + PIECE)); }
        at += some.length;
      }
      if (this.#asks.has(id)) this.#send(END, id);
    }
    return answer;
  }
}
