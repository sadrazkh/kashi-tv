'use strict';
// «مصرف اینترنت» (docs/api.md): how much internet the box has used, by what was on the TV, and by the VPN or past it.
// It stands on app.js, films.js, live.js and daily.js: sizes, drawings and the pictures of the apps are theirs.

/** An older box counts nothing, and there may be one that does not tell what has passed it. */
const hasUsage = () => !!state?.usage;
/** The last word of GET usage, when it came, and why there is none; what is chosen: so many days, and one bar of them. */
let used = null, usedAt = 0, usedWrong = '', usageAsks = false, span = 7, barOf = null, drawnUses = '';
ICONS.gauge = '<path d="M4 20v-7h4v7zM10 20V4h4v16zM16 20v-11h4v11z"/>';

/* ---------- the days ---------- */
const noon = (day) => new Date(day + 'T12:00Z'), dayBefore = (day, n) => new Date(noon(day) - n * 864e5).toISOString().slice(0, 10);
const dayAs = (day, how) => noon(day).toLocaleDateString(LOCALE, { timeZone: 'UTC', ...how });
const dayCalled = (day) => (day === used.today ? tr`امروز` : day === dayBefore(used.today, 1) ? tr`دیروز` : dayAs(day, { weekday: 'long', day: 'numeric', month: 'long' }));
/** A bar for each day of [n], those with nothing too; for a year one for each month since the first, as this phone's calendar has them. */
function barsFor(n) {
  const had = new Map(used.days.map(([day, direct, vpn]) => [day, { direct, vpn }]));
  const days = Array.from({ length: n }, (_, i) => dayBefore(used.today, n - 1 - i)).map((day) => ({ id: day, name: dayCalled(day), direct: 0, vpn: 0, ...had.get(day) }));
  if (n < 60) return days;
  const months = new Map();
  for (const d of days.filter((d) => d.id >= used.days[0][0])) {
    const id = dayAs(d.id, { month: 'long' }) + ' ' + dayAs(d.id, { year: 'numeric' }), m = months.get(id) || { id, name: id, direct: 0, vpn: 0 };
    m.direct += d.direct; m.vpn += d.vpn; months.set(id, m);
  }
  return [...months.values()];
}

/* ---------- asked for ---------- */
async function loadUsage() {
  if (usageAsks || !hasUsage()) return;
  const asked = token; usageAsks = true;
  try { const r = await ask('usage'); if (asked === token) { used = r; usedAt = Date.now(); usedWrong = ''; } } catch (e) { if (asked === token) usedWrong = why(e); }
  usageAsks = false; if (asked === token) drawUsage();
}
/** Each time the box told how it is (refresh() in app.js). It counts every ten seconds. */
function sawUsage() {
  rowOf('usagePage').hidden = !hasUsage(); if (!hasUsage()) return;
  sayIn($('usageNow'), state.usage.today ? tr`امروز ${size(state.usage.today)}` : tr`امروز هنوز هیچ`);
  if (tab === 'usagePage' && Date.now() - usedAt > 9e3) loadUsage();
}
/** The app goes over to another box. */
function otherUsage() { used = barOf = null; usedAt = 0; usedWrong = drawnUses = ''; usageAsks = false; $('usageList').replaceChildren(); $('usageBars').replaceChildren(); }
OPENS.usagePage = () => { drawUsage(); loadUsage(); };

/* ---------- drawn ---------- */
const both = (x) => x.direct + x.vpn, shareOf = (n, of) => (of ? Math.max(n ? 1 : 0, n / of * 100).toFixed(2) : 0) + '%';
/** How much of it went by the VPN, where any of all this did. A few packets beside it are not worth a word. */
function wayOf(x, any) {
  if (!any || !both(x)) return '';
  return x.vpn < both(x) / 100 ? tr`بدون فیلترشکن` : x.direct < both(x) / 100 ? tr`همه با فیلترشکن` : tr`${size(x.vpn)} با فیلترشکن`;
}
/** Some words after each other: in English only the first of them begins large. */
function whole(...said) {
  const line = said.filter(Boolean).map((s, i) => (i && ENGLISH ? s.replace(/^[A-Z](?=[a-z])/, (c) => c.toLowerCase()) : s)).join(tr`، `);
  return ENGLISH ? line.charAt(0).toUpperCase() + line.slice(1) : line;
}
const NAMES = { live: tr`کاشی لایو`, films: tr`فیلم‌ها`, rest: tr`بقیه` }, UNDER = { films: tr`با لینک، و از آرشیو خودت`, rest: tr`خود باکس، و کارهای پشت صحنه` };
function useRow(x, most, any) {
  const line = whole(UNDER[x.id], wayOf(x, any)), name = NAMES[x.id] || x.name;
  const pic = pictureBox({ live: 'aerial', films: 'video', rest: 'gauge' }[x.id] || 'app', NAMES[x.id] ? '' : 'icon?pkg=' + encodeURIComponent(x.id));
  return el('li', { className: 'use' }, pic, el('span', { className: 'words' }, named('b', name), el('small', { textContent: line })), el('b', { className: 'much', textContent: size(both(x)) }), pair(x, most));
}
/** Two parts of one line, or of one bar: past the VPN it is full, by it it is striped. So it can be told apart in every colour. */
function pair(x, most, way = 'width') {
  const line = el('span', { className: 'pair', ariaHidden: 'true' });
  for (const k of ['direct', 'vpn']) if (x[k]) { const part = el('i', { className: k }); part.style[way] = shareOf(x[k], most); line.append(part); }
  return line;
}
function drawUsage() {
  if (tab !== 'usagePage') return;
  const any = !!used?.days.length;
  sayIn($('usageSaid'), !used ? usedWrong || tr`دارد از تلویزیون می‌پرسد…` : !used.today ? tr`باکس هنوز نمی‌داند امروز چه روزی است. تا بداند، می‌شمارد و نگه می‌دارد.` : any ? '' : tr`هنوز چیزی شمرده نشده. چند دقیقه‌ی دیگر نگاه کن.`);
  $('usageAll').hidden = !any; if (!any) return;
  // a year is worth a look only once there is more than a month
  const first = used.days[0][0], long = first < dayBefore(used.today, 29); $('usageYear').hidden = !long; if (!long && span === 365) span = 7;
  for (const x of document.getElementsByName('span')) x.checked = Number(x.value) === span;
  const uses = used.sums[span] || [], all = { direct: 0, vpn: 0 }; for (const x of uses) { all.direct += x.direct; all.vpn += x.vpn; }
  sayIn($('usageSum'), size(both(all))); $('usageWays').hidden = !all.vpn; sayIn($('usageDirect'), size(all.direct)); sayIn($('usageVpn'), size(all.vpn));
  sayIn($('usageSince'), first > dayBefore(used.today, span - 1) ? tr`از ${dayAs(first, { day: 'numeric', month: 'long' })} شمرده شده` : '');
  drawBars(all.vpn);
  const now = JSON.stringify([span, uses]); if (now === drawnUses) return;
  drawnUses = now; const most = Math.max(...uses.map(both)); $('usageList').replaceChildren(...uses.filter(both).map((x) => useRow(x, most, all.vpn)));
}
/** One number alone needs no bars. */
function drawBars(any) {
  $('usageChart').hidden = span === 1; if (span === 1) return;
  const bars = barsFor(span), most = Math.max(...bars.map(both)); if (!bars.some((b) => b.id === barOf)) barOf = bars.at(-1).id;
  sayIn($('usageMost'), size(most));
  $('usageBars').replaceChildren(...bars.map((b) => {
    const one = el('li', { className: b.id === barOf ? 'on' : '', ariaLabel: tellBar(b, any) }, pair(b, most, 'height')); one.dataset.bar = b.id;
    if (span === 7) one.append(el('small', { textContent: dayAs(b.id, { weekday: 'narrow' }), ariaHidden: 'true' }));
    return one;
  }));
  const ends = span === 30 ? [bars[0], bars.at(-1)].map((b) => dayAs(b.id, { day: 'numeric', month: 'long' })) : span === 365 ? [bars[0].name, bars.at(-1).name] : ['', ''];
  sayIn($('usageFrom'), ends[0]); sayIn($('usageTo'), ends[1]);
  sayIn($('usageBar'), tellBar(bars.find((b) => b.id === barOf), any));
}
const tellBar = (b, any) => { const n = both(b) ? size(both(b)) : tr`هیچ`; return whole(tr`${b.name}: ${n}`, wayOf(b, any)); };
function pickBar(node) {
  if (!node || barOf === node.dataset.bar) return;
  barOf = node.dataset.bar; for (const b of $('usageBars').children) b.classList.toggle('on', b === node);
  sayIn($('usageBar'), node.ariaLabel);
}

for (const x of document.getElementsByName('span')) x.onchange = () => { span = Number(x.value); barOf = null; drawUsage(); };
// thirty of them are too thin for a finger: the nearest one is meant
$('usageBars').onpointerdown = $('usageBars').onpointermove = (e) => pickBar([...$('usageBars').children].reduce((a, b) => { const off = (n) => { const r = n.getBoundingClientRect(); return Math.abs(e.clientX - (r.left + r.right) / 2); }; return off(b) < off(a) ? b : a; }));
$('usageBars').onkeydown = (e) => {
  const step = { ArrowLeft: ENGLISH ? -1 : 1, ArrowRight: ENGLISH ? 1 : -1 }[e.key]; if (!step) return;
  const all = [...$('usageBars').children]; pickBar(all[all.findIndex((b) => b.dataset.bar === barOf) + step]); e.preventDefault();
};
