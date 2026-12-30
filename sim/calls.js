'use strict';
// «به من زنگ بزن» of the pretend box (docs/api.md; Calls.kt is the real one): who stands before it asks to be called, everybody or the one
// whose message is on the TV, and the first of them that answers is named there.
const crypto = require('crypto');
const DAY = 864e5;

module.exports = (box, now) => {
  let list = [], screen = null;                            // what the TV shows of it: { step: asks, told or answered, to, name }
  const isFor = (c, me) => !c.to || c.to === me.id, json = (c) => ({ id: c.id, at: c.at, mine: !!c.to, by: c.by, done: c.done });
  /** [to]: a phone's id, or '' for all of them. */
  function ask(to) { list = [...list.filter((c) => c.done || c.to !== to), { id: crypto.randomBytes(6).toString('hex'), to, at: now(), by: '', done: 0 }].slice(-20); screen = { step: 'told', to, name: box.phones.find((p) => p.id === to)?.name || '' }; }
  return {
    /** [ask]: the name of the phone it is for, or '' for all; [put]: these stand there; [press]: a button of what the TV shows. */
    set(o) {
      if ('ask' in o) ask(o.ask ? box.phones.find((p) => p.name === o.ask).id : '');
      if (o.put) list = o.put.map((c) => ({ id: crypto.randomBytes(6).toString('hex'), to: '', at: now(), by: '', done: 0, ...c, ...(c.to && { to: box.phones.find((p) => p.name === c.to).id }) }));
      if (o.press) { const s = screen; screen = null; if (o.press === 'yes' && s?.step === 'asks') ask(s.to); }
    },
    see: () => ({ screen, list: list.map(json) }),
    /** The tile, or the button under a message: it is asked first whether that is meant. */
    open(to) { screen = { step: 'asks', to, name: box.phones.find((p) => p.id === to)?.name || '' }; },
    state(me) { const c = list.filter((x) => !x.done && isFor(x, me) && now() - x.at < DAY).pop(); return { call: c ? { id: c.id, at: c.at, mine: !!c.to } : null }; },
    of: (me) => list.filter((c) => isFor(c, me)).reverse().map(json),
    answer(what, o, me) {
      if (what !== 'POST /api/call/answer') return null;
      const c = list.find((x) => x.id === o.id && isFor(x, me)), no = (error) => ({ status: 409, out: { error } }), OK = { status: 200, out: { ok: true } };
      if (!c) return no('این درخواست دیگر نیست');
      if (c.done) return c.by === me.name ? OK : no(`${c.by} زودتر جواب داد`);
      c.by = me.name; c.done = now(); screen = { step: 'answered', to: c.to, name: me.name }; return OK;
    }
  };
};
