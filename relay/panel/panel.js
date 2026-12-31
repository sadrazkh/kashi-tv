'use strict';
// The relay's panel: who may use it, until when, for how many TVs and how much in a day. What it says goes to customers.js.
const $ = (id) => document.getElementById(id), DAY = 24 * 3600000, SOON = 7;
const el = (tag, props = {}, ...kids) => { const e = Object.assign(document.createElement(tag), props); e.append(...kids.filter(Boolean)); return e; };
const num = (n, most = 0) => n.toLocaleString('fa-IR', { maximumFractionDigits: most });
const date = (t) => new Date(t).toLocaleDateString('fa-IR', { day: 'numeric', month: 'long', year: 'numeric' });
const size = (n) => (n >= 1e9 ? num(n / 1e9, 1) + ' گیگابایت' : num(Math.round(n / 1e6)) + ' مگابایت');
let all = [], me = {}, editing = null;

class No extends Error { constructor(status, why) { super(why); this.status = status; this.why = why; } }
async function ask(name, o) {
  let r; try { r = await fetch('api/' + name, o && { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Panel': '1' }, body: JSON.stringify(o) }); } catch { throw new No(0, 'net'); }
  const said = await r.json().catch(() => ({})); if (!r.ok) throw new No(r.status, said.error);
  return said;
}
const WHY = {
  net: 'به رله نرسیدم. اینترنت را نگاه کن و دوباره بزن.', wait: 'چند بار اشتباه بود. ده دقیقه صبر کن.', busy: 'سرش شلوغ است. دوباره بزن.', short: 'رمز باید دست‌کم ۸ حرف باشد.', password: 'رمز درست نیست.',
  line: 'این خط رله‌ی خودت نیست. همان خطی را بگذار که رله اول داد.', save: 'روی سرور ذخیره نشد. جای خالی سرور را نگاه کن و دوباره بزن.', full: 'فهرست پر است. مشتری‌های قدیمی را پاک کن.'
};
const why = (e) => WHY[e.why] || (e instanceof No ? 'نشد. دوباره بزن.' : String(e));
function toast(text) { $('toast').textContent = text; $('toast').hidden = false; clearTimeout(toast.t); toast.t = setTimeout(() => { $('toast').hidden = true; }, 3500); }
/** Does it, and says what went wrong. */
async function tell(name, o, done) {
  try { await ask(name, o); await load(); if (done) toast(done); return true; } catch (e) { if (e.status === 401) return begin(); toast(why(e)); return false; }
}
async function copy(text, done) { try { await navigator.clipboard.writeText(text); toast(done); } catch { prompt('کپی نشد. خودت برش دار:', text); } }

/* ---------- the door ---------- */
async function begin() {
  try { me = await ask('me'); } catch (e) { me = { ready: true }; $('doorWrong').textContent = why(e); }
  $('version').textContent = me.version ? 'نسخه‌ی رله: ' + me.version : '';
  for (const d of document.querySelectorAll('dialog[open]')) d.close();
  if (me.in) { $('door').hidden = true; $('room').hidden = false; return load(); }
  $('room').hidden = true; $('door').hidden = false;
  const first = !me.ready, stuck = first && (!me.lasting || !me.usable);
  $('doorForm').hidden = stuck; $('lineRow').hidden = !first; $('forgot').hidden = first; $('doorGo').textContent = first ? 'بساز' : 'ورود'; $('password').autocomplete = first ? 'new-password' : 'current-password';
  $('doorText').textContent = !first ? 'رمز پنل را بزن.' : !me.usable ? 'اول برای رله یک کلید ۱۲ حرفی یا بلندتر بگذار (RELAY_KEY)، بعد این‌جا برگرد.'
    : !me.lasting ? 'این رله هنوز جای ماندگار ندارد و فهرست مشتری‌ها با اولین به‌روزرسانی پاک می‌شد. در پنل سرورت برای همین برنامه یک فضای دائمی با مسیر ‎/data بساز، دوباره مستقرش کن و این‌جا برگرد.'
    : 'اولین بار است. خط رله‌ی خودت را بگذار تا معلوم شود صاحبش تویی، و یک رمز برای این پنل بساز، دست‌کم ۸ حرف.';
  if (!stuck) $(first ? 'line' : 'password').focus();
}
$('doorForm').onsubmit = async (e) => {
  e.preventDefault(); $('doorGo').disabled = true; $('doorWrong').textContent = '';
  const password = $('password').value;
  try { await (me.ready ? ask('in', { old: password }) : ask('start', { line: $('line').value, password })); $('doorForm').reset(); await begin(); }
  catch (err) { $('doorWrong').textContent = why(err); if (err.why === 'ready') await begin(); }
  $('doorGo').disabled = false;
};
$('out').onclick = async () => { await ask('out', {}).catch(() => {}); all = []; draw(); begin(); };
$('newPassword').onclick = () => { $('secretForm').reset(); $('secretWrong').textContent = ''; $('secret').showModal(); };
$('secretCancel').onclick = () => $('secret').close();
$('secretForm').onsubmit = async (e) => {
  e.preventDefault();
  try { await ask('password', { old: $('old').value, password: $('fresh').value }); $('secret').close(); toast('رمز عوض شد. جاهای دیگر باید دوباره وارد شوند.'); } catch (err) { if (err.status === 401) return begin(); $('secretWrong').textContent = why(err); }
};

/* ---------- the list ---------- */
const morning = (t) => new Date(t).setHours(0, 0, 0, 0);
/** Days as a calendar has them: of today there are none left. */
const left = (c) => (c.until === null ? Infinity : Math.round((morning(c.until) - morning(Date.now())) / DAY)), over = (c) => c.until !== null && c.until <= Date.now(), soon = (c) => !over(c) && left(c) <= SOON;
const lineOf = (c) => `${location.origin}#${c.key}`;
/** All that the customer needs, to be sent as it is. */
const message = (c) => [`رله‌ی کاشی برای ${c.name} آماده است. با آن تلویزیون را از هر شهری کنترل می‌کنی.`, '', '۱. کنار تلویزیون، با گوشی‌ای که به آن وصل است، برو به «بیشتر»، بعد «گوشی‌ها و راه دور»، زیر «از شهر دیگر».',
  '۲. این خط را کامل آن‌جا بگذار و «وصل کن» را بزن:', '', lineOf(c), '', (c.until === null ? '' : `تا ${date(c.until)} کار می‌کند. `) + `برای ${num(c.tvs)} تلویزیون است، پس برای کس دیگری نفرستش.`].join('\n');
async function load() {
  try { all = (await ask('list')).all; draw(); } catch (e) { if (e.status === 401) { if (!$('room').hidden) begin(); } else toast(why(e)); }
}
const state = (c) => (!c.on ? ['over', 'بسته'] : over(c) ? ['over', 'تمام شده'] : c.until === null ? ['', 'بی‌پایان'] : [soon(c) ? 'soon' : '', left(c) < 1 ? 'امروز آخرین روز' : `${num(left(c))} روز مانده`]);
function card(c, open) {
  const [kind, text] = state(c), here = c.boxes.filter((b) => b.up).length, seen = (b) => (b.up ? 'وصل است' : b.seen ? 'آخرین بار ' + date(b.seen) : 'هنوز نیامده');
  const act = (textContent, onclick, className = 'small') => el('button', { type: 'button', className, textContent, onclick });
  return el('li', {},
    el('div', { className: 'top' }, el('h3', { textContent: c.name }), el('span', { className: 'when ' + kind, textContent: text })),
    el('p', { className: 'hint', textContent: [c.until === null ? '' : (over(c) ? 'تا ' : 'تا پایان ') + date(c.until), !c.boxes.length ? 'هنوز وصل نشده' : here ? `${num(here)} تلویزیون وصل است` : 'الان وصل نیست'].filter(Boolean).join('، ') }),
    el('div', {}, el('span', { className: 'hint', textContent: `امروز ${size(c.today)} از ${num(c.gb, 1)} گیگابایت` }), el('meter', { max: c.gb * 1e9, value: c.today, ariaLabel: 'مصرف امروز' })),
    el('div', { className: 'does' }, act('پیام آماده', () => copy(message(c), 'پیام کپی شد. برای مشتری بفرست.'), 'main'), act('تمدید', () => edit(c, true))),
    el('details', { open, id: 'more-' + c.id }, el('summary', { textContent: `تلویزیون‌ها (${num(c.boxes.length)} از ${num(c.tvs)}) و کارهای دیگر` }), el('div', { className: 'more' },
      c.boxes.length ? el('ul', {}, ...c.boxes.map((b, i) => el('li', {}, el('span', { textContent: `تلویزیون ${num(i + 1)}: ${seen(b)}` }), act('جدا کن', () => confirm(`جای این تلویزیون برای یکی دیگر خالی شود؟ اگر هنوز خط ${c.name} را دارد و جا باشد، خودش برمی‌گردد.`) && tell('free', { id: c.id, box: b.id }, 'جایش خالی شد'), 'small')))) : null,
      el('p', { className: 'hint', textContent: `۳۰ روز گذشته ${size(c.month)}. از ${date(c.made)} مشتری است.` }),
      el('div', { className: 'does' }, act('فقط خط', () => copy(lineOf(c), 'خط کپی شد')), act('تغییر', () => edit(c)),
        act(c.on ? 'ببند' : 'باز کن', () => tell('change', { id: c.id, on: !c.on }, c.on ? 'بسته شد' : 'باز شد')),
        act('خط تازه', async () => { if (confirm(`خط ${c.name} عوض شود؟ خط قبلی همان لحظه از کار می‌افتد و باید خط تازه را برایش بفرستی.`)) await tell('anew', { id: c.id }, 'خط عوض شد. پیام آماده را دوباره بفرست.'); }),
        act('پاک کن', () => confirm(`${c.name} برای همیشه پاک شود؟ رله‌اش همان لحظه قطع می‌شود و برنمی‌گردد.`) && tell('remove', { id: c.id }, 'پاک شد'))))));
}
function draw() {
  const opened = new Set([...document.querySelectorAll('#list details[open]')].map((d) => d.id)), had = document.activeElement, mine = had?.closest?.('#list > li'), nth = mine && [...mine.querySelectorAll('button, summary')].indexOf(had), whose = mine?.querySelector('details').id;
  const on = all.filter((c) => c.on && !over(c)), text = $('find').value.trim(), which = document.querySelector('[name=which]:checked').value;
  $('sum').textContent = all.length ? [`${num(on.length)} مشتری فعال`, `${num(all.filter((c) => c.boxes.some((b) => b.up)).length)} وصل`, `${num(on.filter(soon).length)} رو به پایان`, `امروز ${size(all.reduce((a, c) => a + c.today, 0))}`].join('، ') : '';
  const shown = all.filter((c) => c.name.includes(text) && (which === 'all' || (which === 'soon' ? c.on && soon(c) : !c.on || over(c)))).sort((a, b) => left(a) - left(b) || a.name.localeCompare(b.name, 'fa'));
  // the ones whose time is over stand last, the newest of them first: what is to be done soon comes before
  shown.sort((a, b) => over(a) - over(b) || (over(a) ? b.until - a.until : 0));
  $('list').replaceChildren(...shown.map((c) => card(c, opened.has('more-' + c.id))));
  // who goes by the keyboard stays where they were
  if (mine) $(whose)?.closest('li').querySelectorAll('button, summary')[nth]?.focus({ preventScroll: true });
  $('none').hidden = !!shown.length; $('none').textContent = all.length ? 'کسی با این اسم یا در این دسته نیست.' : 'هنوز مشتری نداری. «مشتری تازه» را بزن، اسم و مدتش را بگو و پیام آماده را برایش بفرست.';
}
$('find').oninput = draw; $('which').onchange = draw;

/* ---------- one of them ---------- */
const chosen = () => document.querySelector('[name=days]:checked')?.value;
/** To the end of that day, where the owner is. A renewal begins where the time ends that is there still. */
function until() {
  const c = editing, days = chosen(); if (days === 'never') return null; if (days === 'stay') return c.until;
  const n = days === 'own' ? Number($('own').value) : Number(days); if (!Number.isInteger(n) || n < 1 || n > 3650) return undefined;
  const d = new Date(Math.max(Date.now(), c?.until || 0) + n * DAY); d.setHours(23, 59, 59, 999); return d.getTime();
}
function drawTill() {
  $('ownRow').hidden = chosen() !== 'own'; const t = until();
  $('till').textContent = t === undefined ? '' : t === null ? 'تا وقتی خودت ببندی کار می‌کند.' : t < Date.now() ? `از ${date(t)} تمام شده.` : `تا پایان ${date(t)} کار می‌کند.`;
}
function edit(c, renew = false) {
  editing = c || null; $('editForm').reset(); $('editWrong').textContent = '';
  $('editName').textContent = !c ? 'مشتری تازه' : renew ? `تمدید ${c.name}` : c.name; $('daysName').textContent = c ? 'چند روز بیشتر؟' : 'تا کی؟';
  $('stay').hidden = !c || renew; $('name').value = c?.name || ''; $('tvs').value = c?.tvs || 1; $('gb').value = c?.gb || 5;
  document.querySelector(`[name=days][value="${c && !renew ? 'stay' : '30'}"]`).checked = true; drawTill(); $('edit').showModal(); if (!c) $('name').focus();
}
$('add').onclick = () => edit(); $('cancel').onclick = () => $('edit').close(); $('editForm').onchange = $('own').oninput = drawTill;
$('editForm').onsubmit = async (e) => {
  e.preventDefault();
  const c = editing, o = { name: $('name').value.trim(), until: until(), tvs: Number($('tvs').value), gb: Number($('gb').value) }, wrong = (t, id) => { $('editWrong').textContent = t; $(id).focus(); };
  if (!o.name) return wrong('اسمش را بنویس.', 'name'); if (o.until === undefined) return wrong('چند روز؟ از ۱ تا ۳۶۵۰.', 'own');
  if (!Number.isInteger(o.tvs) || o.tvs < 1 || o.tvs > 50) return wrong('تعداد تلویزیون از ۱ تا ۵۰ است.', 'tvs'); if (!(o.gb >= .1 && o.gb <= 10000)) return wrong('سهم روزانه از ۰٫۱ تا ۱۰۰۰۰ گیگابایت است.', 'gb');
  // what stays is not said: it may be another date by now
  if (chosen() === 'stay') delete o.until;
  $('save').disabled = true;
  try { await ask(c ? 'change' : 'add', c ? { id: c.id, ...o } : o); $('edit').close(); $('find').value = ''; await load(); toast(c ? 'ذخیره شد' : 'ساخته شد. «پیام آماده» را بزن و برایش بفرست.'); }
  catch (err) { if (err.status === 401) begin(); else $('editWrong').textContent = why(err); }
  $('save').disabled = false;
};
setInterval(() => { if (!$('room').hidden && !document.hidden && !document.querySelector('dialog[open]')) load(); }, 15000);
document.addEventListener('visibilitychange', () => { if (!document.hidden && !$('room').hidden) load(); });
begin();
