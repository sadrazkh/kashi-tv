'use strict';
// The box's clock and Wi-Fi, set from a phone: a part of tests/device.js, right after the ADB set-up.
// It turns the emulator's Wi-Fi off and on and puts the clock ahead, and leaves all as it was.
exports.net = async ({ sh, quiet, ask, state, until, sleep, check, note, sdk }) => {
  const wifi = (body) => { const t = Date.now(); return ask('wifi', body, undefined, undefined, 50).catch((e) => ({ status: 0, error: String(e.cause || e) })).then((r) => ({ ...r, ms: Date.now() - t })); };
  const own = () => quiet(() => sh('dumpsys wifi | grep -m1 "mWifiInfo"')).slice(0, 160);
  const log = () => quiet(() => sh('logcat -d -s Wifi ShellKeys AndroidRuntime')).slice(-500);

  // ---- the clock
  const was = (await state()).clock, auto = quiet(() => sh('settings get global auto_time_zone')), tz = () => sh('getprop persist.sys.timezone'), tz0 = tz();
  const dateOff = () => Math.round((Number(sh('date +%s')) * 1000 - Date.now()) / 1000);
  check('the box tells its clock', was && was.zone && Number.isInteger(was.offset) && Math.abs(was.now - Date.now()) < 120000, JSON.stringify(was));
  const zone = was?.zone === 'Asia/Dubai' ? 'Asia/Tashkent' : 'Asia/Dubai', ahead = 600;
  const set = await ask('clock', { now: Date.now() + ahead * 1000, zone }), c = (await state()).clock || {};
  check('a phone sets the clock and the zone', set.status === 200 && c.zone === zone && c.offset === (zone === 'Asia/Dubai' ? 240 : 300) && Math.abs(c.now - Date.now() - ahead * 1000) < 5000, JSON.stringify([set, c]));
  const took = { zone: !!await until(() => tz() === zone, 8), time: !!await until(() => Math.abs(dateOff() - ahead) < 20, 5) };
  note(`the box's own clock: zone ${took.zone ? 'taken' : 'not taken'}, time ${took.time ? 'taken' : 'not taken'}`);
  // its shell command and the permissions for it came with Android 9
  if (sdk >= 28) check('and the box\'s own go with them', took.zone && took.time, `${tz()}, ${dateOff()} s off; ${log()}`);
  check('what is no zone is refused', (await ask('clock', { zone: "x; touch /data/local/tmp/kashi-was-here" })).status === 400 && (await state()).clock?.zone === zone);
  await ask('clock', { now: Date.now(), zone: was?.zone });
  await until(() => tz() === (tz0 || was?.zone) && Math.abs(dateOff()) < 20, 8);
  if (/^[01]$/.test(auto)) quiet(() => sh('settings put global auto_time_zone ' + auto));
  if (Math.abs(dateOff()) > 20) quiet(() => sh('cmd alarm set-time ' + Date.now()));
  const back = (await state()).clock || {};
  check('and all is as it was', back.zone === was?.zone && Math.abs(back.now - Date.now()) < 32000 && Math.abs(dateOff()) < 60, JSON.stringify([back, tz(), dateOff()]));

  // ---- the Wi-Fi
  const w = await wifi(), names = (w.nets || []).map((n) => n.ssid);
  check('the Wi-Fi answers in time', w.status === 200 && w.ms < 16000, JSON.stringify(w));
  check('as the phones expect it', typeof w.on === 'boolean' && typeof w.ssid === 'string' && typeof w.wired === 'boolean' && ['list', 'name', ''].includes(w.can) && Array.isArray(w.nets)
    && w.nets.every((n) => n.ssid && n.level >= 0 && n.level <= 4 && typeof n.lock === 'boolean' && typeof n.known === 'boolean') && new Set(names).size === names.length, JSON.stringify(w));
  note(`Wi-Fi: can "${w.can}", on "${w.ssid}", ${w.wired ? 'on a cable' : 'no cable'}, ${JSON.stringify(w.nets)} in ${w.ms} ms`);
  check('and the state knows of the cable', (await state()).wifi?.wired === w.wired);
  const has = /^feature:android\.hardware\.wifi\r?$/m.test(sh('pm list features'));
  if (!check('and lets itself be set', w.can || !has, log()) || !w.can || !w.on) { note(`no Wi-Fi to join here${has ? '' : ': the emulator has none'}`); return; }

  const tmp = '/data/local/tmp/', files = ['kashi-was-here', 'k-1', 'k-2'].map((f) => tmp + f).join(' ');
  quiet(() => sh('rm -f ' + files));
  const long = await wifi({ ssid: `x'; touch ${tmp}kashi-was-here; '`, pass: '' });
  check('a name that cannot be one is refused at once', long.status >= 400 && long.error && long.ms < 5000, JSON.stringify(long));
  // up to 32 letters make a name: this one is taken for a net, looked for and not found
  const none = await wifi({ ssid: `';touch ${tmp}k-1;'`, pass: `$(touch ${tmp}k-2)';id;'` });
  check('a net that is not there is refused with a sentence', none.status >= 400 && /[آ-ی]/.test(none.error) && none.ms < 45000, JSON.stringify(none)); note(`refused in ${none.ms} ms: ${none.error}`);
  const ran = sh(`ls -d ${files} 2>/dev/null; true`); check('nothing in a name or a password is run', !ran, ran);
  check('no password is in the log', !quiet(() => sh('logcat -d')).includes("k-2)';id"));
  if (sdk >= 30) { const kept = sh('cmd wifi list-networks'); check('and that net is forgotten', !kept.includes('k-1'), kept); }
  check('the box is still reached', await until(async () => (await state()).status === 200, 10));

  const home = names.includes('AndroidWifi') || w.ssid === 'AndroidWifi';
  if (!home) { note('the emulator\'s own net is not to be seen: ' + own()); return; }
  if (w.ssid) check('and on the net it had', await until(async () => (await wifi()).ssid === w.ssid, 15), own());
  quiet(() => sh('svc wifi disable')); await sleep(3000);
  const again = await wifi({ ssid: 'AndroidWifi', pass: '' });
  check('the box joins a net, its Wi-Fi off before', again.status === 200 && again.ms < 42000, `${JSON.stringify(again)} ${own()} ${log()}`); note(`joined in ${again.ms} ms`);
  if (again.status !== 200) quiet(() => sh('svc wifi enable'));
  const after = await wifi();
  check('and is on it', after.on && after.ssid === 'AndroidWifi' && (after.can !== 'list' || after.nets.find((n) => n.ssid === 'AndroidWifi')?.known), JSON.stringify(after));
  const same = await wifi({ ssid: 'AndroidWifi', pass: '' });
  check('joining it once more is no trouble', same.status === 200 && same.ms < 10000, JSON.stringify(same));
};
