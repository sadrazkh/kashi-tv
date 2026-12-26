'use strict';
// The straight line from this page to the box; link/main.go is its other end. A page on https may not
// ask a plain http address, but it may open a WebRTC line to one. What two browsers would tell each other
// through a server first is known here from the QR code: the box's address at home, and its certificate.
// From anywhere else the owner's relay introduces the two (relay/server.js): each is told how the other looks
// from outside. The certificate is still the QR code's, so the relay can neither read the line nor stand in for the box.

const HEAD = 1, BODY = 2, END = 3, STOP = 4, PIECE = 16 * 1024 - 5, AHEAD = 256 * 1024;

class Line {
  /** [box]: { hosts, port, print } at home, { relay, print } from anywhere else. A line that is open, or an error within [seconds], or when [signal] ends it. */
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

  async #dial({ hosts, port, print, relay }) {
    this.#dc.binaryType = 'arraybuffer';
    this.#dc.onclose = () => this.close();
    this.#dc.onmessage = (e) => this.#hear(e.data);
    this.#pc.onconnectionstatechange = () => {
      const { connectionState: now, iceConnectionState: found } = this.#pc;
      // something answers there, with another certificate
      if (now === 'failed' && /connected|completed/.test(found)) this.#no(new Error('another box'));
      if (/failed|closed|disconnected/.test(now)) this.close();
    };
    let outside;
    if (relay) {
      const { udp } = await (await fetch(relay + 'line')).json();
      this.#pc.setConfiguration({ iceServers: [{ urls: `stun:${new URL(relay).hostname}:${udp}` }] });
      outside = this.#outside();
    }
    await this.#pc.setLocalDescription(await this.#pc.createOffer());
    // new for each line, and its password too
    const name = 'kashi' + [...crypto.getRandomValues(new Uint8Array(27))].map((b) => (b % 36).toString(36)).join('');
    const at = relay ? await this.#introduce(relay, name, await outside) : hosts.map((h, i) => `${2130706431 - i} ${h} ${port} typ host`);
    await this.#pc.setRemoteDescription({ type: 'answer', sdp: [
      'v=0', 'o=- 1 1 IN IP4 127.0.0.1', 's=-', 't=0 0', 'a=ice-lite', 'a=group:BUNDLE 0',
      'm=application 9 UDP/DTLS/SCTP webrtc-datachannel', 'c=IN IP4 0.0.0.0', 'a=mid:0',
      'a=ice-ufrag:' + name, 'a=ice-pwd:' + name,
      'a=fingerprint:sha-256 ' + print.toUpperCase().match(/../g).join(':'), 'a=setup:passive',
      'a=sctp-port:5000', 'a=max-message-size:65536',
      ...at.map((a, i) => `a=candidate:${i + 1} 1 udp ${a}`), 'a=end-of-candidates', ''
    ].join('\r\n') });
  }

  /** How this phone looks from outside; nothing where its network lets no datagram through. */
  #outside() {
    return new Promise((yes) => {
      const at = new Set(), end = () => yes([...at]);
      this.#pc.onicecandidate = ({ candidate: c }) => {
        const m = c && / udp \d+ (\d[\d.]+) (\d+) typ srflx/i.exec(c.candidate);
        if (m) { at.add(m[1] + ':' + m[2]); setTimeout(end, 100); } else if (!c) end();
      };
      setTimeout(end, 3000);
    });
  }
  /** Tells the box who is about to knock, and hears where: its own door first, and the relay's bridge for when that stays shut. */
  async #introduce(relay, name, outside) {
    const r = await fetch(relay + 'api/line', { method: 'POST', body: JSON.stringify({ line: name, at: outside }) });
    if (!r.ok) throw new Error('not introduced');
    const at = (await r.json()).at.map((a) => /^((?:\d{1,3}\.){3}\d{1,3}):(\d{1,5})$/.exec(a)).filter(Boolean);
    return at.map(([, ip, port], i) => (i === at.length - 1 ? `16777215 ${ip} ${port} typ relay` : `2130706431 ${ip} ${port} typ srflx`) + ' raddr 0.0.0.0 rport 0');
  }
  /** Of a line from afar: 'straight', or 'bridge': over the relay, that cannot read it. */
  async how() {
    const all = [...(await this.#pc.getStats()).values()], chosen = all.find((s) => s.type === 'transport')?.selectedCandidatePairId;
    const pair = all.find((s) => s.type === 'candidate-pair' && (chosen ? s.id === chosen : s.nominated && s.state === 'succeeded'));
    return all.find((s) => s.id === pair?.remoteCandidateId)?.candidateType === 'relay' ? 'bridge' : 'straight';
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
