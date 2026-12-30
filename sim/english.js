'use strict';
// The pretend box in English. A request with lang=en is answered by way of this table, as the real box does it with tx() (Words.kt).
// Every answer comes by here on its way out (spoken() in server.js), so a new sentence needs only its line below. One that has none
// is not passed on in Persian: it comes as «NO ENGLISH: …», which no test and nobody who looks at the page can miss.
const PERSIAN = /[\u0600-\u06ff]/, latin = (s) => s.replace(/[۰-۹]/g, (d) => d.charCodeAt(0) & 15);

/** What the box says: whatever stands in one of these fields. {}: a value, which stays as it is, or is one of these itself. */
const SAYS = ['error', 'said', 'install', 'why'];
const SAID = {
  'درخواست خوانا نبود': 'The request could not be read',
  'پیدا نشد': 'Not found',
  'این باکس نمی‌گوید چقدر اینترنت مصرف کرده': 'This box doesn’t tell how much internet it has used',
  // ---- Kashi Film
  'این کاشی بدون کاشی فیلم ساخته شده': 'This Kashi was made without Kashi Film',
  'نشانی باید مثل https://film.example.com باشد': 'The address has to look like https://film.example.com',
  'پشت این نشانی کاشی فیلم نیست': 'There is no Kashi Film at this address',
  'تلویزیون به این نشانی نرسید. نشانی و اینترنت باکس را نگاه کن.': 'The TV could not reach this address. Check the address and the box’s internet.',
  // ---- films and files
  'سایت دیگر جواب نمی‌دهد': 'The site no longer answers',
  'این فیلم دیگر نیست': 'This film is gone',
  'این فلش دیگر وصل نیست': 'This USB drive is no longer plugged in',
  'روی این فلش نمی‌شود چیزی گذاشت': 'Nothing can be put on this USB drive',
  'این لینک باز نمی‌شود': 'This link can\'t be opened',
  'فیلم یوتیوب دانلود نمی‌شود. در خود یوتیوب بازش کن.': 'YouTube videos can\'t be downloaded. Open it in YouTube itself.',
  'در این صفحه فیلمی پیدا نشد': 'There is no film on this page',
  'این فایل خالی است': 'This file is empty',
  'این فایل زیرنویس نیست': 'This file is not a subtitle',
  'این فایل فیلم یا آهنگ نیست': 'This file is not a film or a song',
  'جا نیست. اول چند فیلم را پاک کن.': 'No room. Delete a few films first.',
  'زیرنویس باید یک‌جا بیاید': 'Subtitles have to come in one piece',
  'این فیلم نایستاده': 'This film has not stopped',
  'تصویر ندارد': 'It has no picture',
  'این فیلم هنوز کامل نرسیده': 'This film hasn\'t fully arrived yet',
  'این فایل دیگر نیست': 'This file is gone',
  'کاشی این فایل را باز نمی‌کند': 'Kashi can\'t open this file',
  'چیزی پخش نمی‌شود': 'Nothing is playing',
  'کاشی هنوز اجازه‌ی دیدن فایل‌ها را ندارد': 'Kashi isn\'t allowed to see the files yet',
  'این پوشه دیگر نیست': 'This folder is gone',
  'این باکس اجازه نمی‌دهد از روی فلش پاک شود': 'This box doesn\'t let anything be deleted from a USB drive',
  'این اندروید نمی‌گذارد برنامه‌ها چیزی را روی فلش عوض کنند.': 'This Android doesn\'t let apps change anything on a USB drive.',
  'این اسم نمی‌شود. با حرف یا عدد بنویس.': 'This name won\'t do. Use letters or numbers.',
  '«\u2068{}\u2069» این‌جا هست. اسم دیگری بنویس.': '“\u2068{}\u2069” is already here. Choose another name.',
  'فلش جدا شد': 'The USB drive was pulled out',
  'فلش جدا شد. چیزی گم نشده؛ آنچه نرسیده سر جای خودش است.': 'The USB drive was pulled out. Nothing is lost; what didn\'t arrive is where it was.',
  '«\u2068{}\u2069» همین حالا روی تلویزیون پخش می‌شود. اول آن را ببند.': '“\u2068{}\u2069” is playing on the TV right now. Close it first.',
  'یک کار دیگر هنوز تمام نشده. صبر کن، یا نگهش دار.': 'Something else isn\'t finished yet. Wait, or stop it.',
  'چیزی انتخاب نشده': 'Nothing is selected',
  'پوشه را نمی‌شود توی خودش گذاشت': 'A folder can\'t go inside itself',
  '«\u2068{}\u2069» همین حالا همین‌جاست': '“\u2068{}\u2069” is already here',
  'جا نیست: این {} گیگ است و {} گیگ جای خالی هست. {}': 'No room: this is {} GB and {} GB is free. {}',
  'سطل را در «فایل‌ها» خالی کن، یا چیزی را پاک کن.': 'Empty the bin in “Files”, or delete something.',
  'اول چیزی را پاک کن.': 'Delete something first.',
  'جا نیست. اول چیزی را پاک کن.': 'No room. Delete something first.',
  'این دیگر در سطل نیست': 'This is no longer in the bin',
  // ---- one's own archive
  'این نشانی فهرست فیلم نیست. باید JSON باشد.': 'This address is no list of films. It has to be JSON.',
  'به آرشیو نرسیدم. نشانی یا اینترنت باکس را نگاه کن.': 'I couldn’t reach the archive. Check the address or the box’s internet.',
  'این تکه‌تکه پخش می‌شود و نمی‌شود نگهش داشت': 'This one is streamed in pieces and can’t be kept',
  'این دیگر در آرشیو نیست': 'This is no longer in the archive',
  'آرشیو هنوز نشانی ندارد': 'The archive has no address yet',
  // ---- the live TV
  'در حال اتصال…': 'Connecting…',
  'پخش نشد. منبع دیگری را امتحان کنید.': 'It didn\'t play. Try another source.',
  'این شبکه پیدا نشد': 'This channel was not found',
  'نشان ندارد': 'It has no logo',
  'این شبکه در آن فهرست نیست': 'This channel is not in that list',
  'این شبکه الان پخش نمی‌شود': 'This channel isn\'t on right now',
  'شبکه‌ای پخش نمی‌شود': 'No channel is on',
  'هنوز شبکه‌ی دیگری ندیده‌ای': 'You haven\'t watched another channel yet',
  // ---- YouTube
  'تلویزیون به یوتیوب نرسید. اینترنت و فیلترشکنش را نگاه کن.': 'The TV couldn\'t reach YouTube. Check its internet and VPN.',
  'چیزی ننوشته‌ای': 'You haven\'t written anything',
  'نتیجه‌ی این جست‌وجو روی خود تلویزیون می‌آید': 'The results of this search come up on the TV itself',
  'جست‌وجوهای امروز تمام شد. فردا دوباره می‌شود.': 'Today\'s searches are used up. It works again tomorrow.',
  'این کانال پیدا نشد': 'This channel was not found',
  'این ویدیو پیدا نشد': 'This video was not found',
  'این نه لینک یوتیوب است و نه نام یک کانال با @': 'This is neither a YouTube link nor a channel name with @',
  'کانال از این لینک پیدا نشد. لینکی به شکل youtube.com/channel/… بده.': 'No channel was found from this link. One like youtube.com/channel/… works.',
  'این کلید هنوز به یوتیوب راه ندارد. در کنسول گوگل «YouTube Data API v3» را روشن کن و چند دقیقه بعد دوباره بزن.': 'This key has no access to YouTube yet. Turn on “YouTube Data API v3” in the Google console and try again in a few minutes.',
  'کلید جست‌وجو درست نیست. از کنسول گوگل کامل کپی‌اش کن و دوباره بگذار.': 'The search key isn\'t right. Copy all of it from the Google console and put it in again.',
  // ---- what is on, and what is allowed
  'الان چیز دیگری پخش می‌شود': 'Something else is playing now',
  'این برنامه این کار را قبول نمی‌کند': 'This app doesn\'t take that',
  'اول «USB debugging» را روی تلویزیون روشن کن': 'First turn on USB debugging on the TV',
  'تلویزیون هنوز اجازه‌ی این دکمه را نداده': 'The TV has not allowed this button yet',
  'این دکمه را نمی‌شناسم': 'I don\'t know this button',
  'اول روی تلویزیون برو روی جای نوشتن': 'First go to a text field on the TV',
  'پیام روی تلویزیون نیامد. شاید چیزی پخش می‌شود که نمی‌گذارد.': 'The message didn\'t come up on the TV. Something may be playing that doesn\'t let it.',
  // ---- phones, links, tiles and reminders
  'وصل کردن گوشی تازه فقط در خانه و با وای‌فای باکس انجام می‌شود': 'A new phone can only be connected at home, on the box\'s Wi-Fi',
  'این راه آماده نیست': 'This way is not ready',
  'این دعوت دیگر کار نمی‌کند. یک دعوت تازه بگیر.': 'This invitation no longer works. Ask for a new one.',
  'کد درست نیست. کد روی تلویزیون را نگاه کن.': 'That code is not right. Look at the code on the TV.',
  'این لینک دیگر کار نمی‌کند': 'This link no longer works',
  'این گوشی هنوز وصل نشده': 'This phone is not connected yet',
  'این کار با گوشی مدیر انجام می‌شود': 'Only the manager\'s phone can do this',
  'این گوشی را نمی‌شود حذف کرد': 'This phone can\'t be removed',
  'آیکون پیدا نشد': 'Icon not found',
  'این برنامه روی تلویزیون نصب نیست': 'This app is not installed on the TV',
  'شماره‌ی تم باید عددی صحیح بین ۱ و ۹ باشد': 'The theme must be a whole number from 1 to 9',
  'حداکثر 5 کاشی، هر کدام با نام': 'At most 5 tiles, each with a name',
  'عکس پیدا نشد': 'Photo not found',
  'این فایل عکس نیست': 'This file is not a photo',
  'هنوز عکسی فرستاده نشده': 'No photos have been sent yet',
  'هر یادآور متن و ساعت می‌خواهد، حداکثر 12 تا': 'Each reminder needs a text and a time, and there can be at most 12',
  'این یادآور دیگر نیست': 'This reminder is no longer there',
  'این لینک ساخته نشد. نام و کارش را نگاه کن.': 'This link could not be made. Check its name and what it does.',
  'کلید رله درست نیست': 'The relay key is not right',
  'این رله کلید می‌خواهد': 'This relay needs a key',
  'یک گوشی دیگر همین حالا این فهرست را عوض کرد. دوباره بزن.': 'Another phone has just changed this list. Try again.',
  'به این نشانی نرسیدم. باکس باید اینترنت داشته باشد.': 'I couldn\'t reach this address. The box needs internet.',
  // ---- the clock, the Wi-Fi and what is installed
  'این منطقه‌ی زمانی را نمی‌شناسم': 'I don\'t know this time zone',
  'تلویزیون همین حالا روی همین وای‌فای است. اول به یکی دیگر یا به کابل وصلش کن.': 'The TV is on this Wi-Fi right now. Connect it to another one or to a cable first.',
  'این تلویزیون اجازه نمی‌دهد وای‌فای از اینجا تنظیم شود': 'This TV doesn\'t let its Wi-Fi be set from here',
  'این وای‌فای پیدا نشد': 'This Wi-Fi was not found',
  'رمز درست نیست': 'The password is not right',
  'این نشانی فایل نیست': 'This address is not a file',
  'برنامه فقط از نشانی‌ای نصب می‌شود که با https شروع شود': 'An app is only installed from an address that starts with https',
  'فایل کامل نرسید': 'The file didn\'t fully arrive',
  'روی تلویزیون «نصب» را بزن': 'Press “Install” on the TV',
  'تازه‌ترین نسخه را داری': 'You have the newest version',
  'یک نصب دیگر در راه است': 'Another install is on its way',
  'دانلود می‌شود: {}٪': 'Downloading: {}%',
  'دانلود نشد. اینترنت باکس را نگاه کن و دوباره بزن.': 'It didn\'t download. Check the box\'s internet and try again.',
  // ---- the VPN
  '{} از همه سریع‌تر بود. به آن وصل شدم.': '{} was the fastest. It is connected to it now.',
  'به {} وصل شدم.': 'Connected to {}.',
  '{} جواب نداد. سرور دیگری را انتخاب کن.': '{} didn\'t answer. Choose another server.',
  '{} جواب نداد. به {} برگشتم.': '{} didn\'t answer. Back to {}.',
  'هیچ‌کدام از سرورها جواب نداد. چیزی عوض نشد.': 'None of the servers answered. Nothing was changed.',
  'همین {} از همه سریع‌تر است.': '{}, the one in use, is the fastest.',
  'از این‌ها {} از همه سریع‌تر است. رویش بزن تا وصل شود.': '{} is the fastest of these. Tap it to connect.',
  'اشتراک {} تازه نشد. همان سرورهای قبلی ماند.': 'The subscription {} was not refreshed. The servers from before are still there.',
  'اشتراک {} تازه شد: {} سرور.': 'The subscription {} was refreshed: {} servers.',
  'این سرور پیدا نشد': 'This server was not found',
  'هنوز سروری نیست': 'There are no servers yet',
  'این اسم نمی‌شود. چند حرف ساده بنویس.': 'This name won\'t do. Use a few plain letters.',
  'این لینک کانفیگ نیست': 'This link is not a config',
  'این اشتراک پیدا نشد': 'This subscription was not found',
  'فیلترشکن همین حالا از این سرور استفاده می‌کند. اول سرور دیگری را انتخاب کن.': 'The VPN is using this server right now. Choose another one first.',
  // ---- the backup
  'این فایل پشتیبان کاشی نیست': 'This file is not a Kashi backup',
  'کد شانزده رقم است': 'The code has sixteen digits',
  'این کد به این فایل نمی‌خورد. دوباره نگاهش کن؛ اگر درست است، فایل سالم نیست.': 'This code doesn\'t fit this file. Look at it again; if it is right, the file is damaged.',
  'این فایل سالم نیست. اگر پشتیبان دیگری داری، آن را انتخاب کن.': 'This file is damaged. If you have another backup, choose that one.',
  'این پشتیبان از نسخه‌ی تازه‌تری است. اول کاشی این باکس را به‌روز کن، بعد دوباره بیاورش.': 'This backup is from a newer version. Update Kashi on this box first, then bring it again.',
  'حافظه‌ی باکس پر است. چیزی را پاک کن و دوباره بزن.': 'The box\'s storage is full. Delete something and try again.',
  'این فایل دیگر روی باکس نیست. دوباره انتخابش کن.': 'This file is no longer on the box. Choose it again.',
  'باکس دارد از نو بالا می‌آید. کمی صبر کن.': 'The box is starting again. Wait a moment.',
  'این فایل عوض شده. دوباره انتخابش کن.': 'This file has changed. Choose it again.',
  // ---- looked after from afar
  'باکس هنوز اجازه‌ی این کار را ندارد': 'The box has no permission for this yet',
  'سرویس اعلان گوشی این را نگرفت. کمی بعد دوباره امتحان کن.': 'The phone\'s notification service didn\'t take it. Try again a little later.',
  // ---- who is asked to call
  'این درخواست دیگر نیست': 'This request is no longer there',
  '{} زودتر جواب داد': '{} answered first',
  // ---- voice and video messages
  'این پیام خالی است': 'This message is empty',
  'این پیام دیگر روی باکس نیست': 'This message is no longer on the box',
  'جا برای این پیام نیست. یکی از پیام‌های ندیده را پاک کن.': 'There is no room for this message. Delete one that has not been seen.',
  '{} پیام هنوز دیده نشده. صبر کن تا دیده شوند، یا یکی را پاک کن.': '{} messages have not been seen yet. Wait until they are, or delete one.',
  'این پیام خیلی بزرگ است ({} مگابایت). تا {} مگابایت می‌شود؛ کوتاه‌ترش کن.': 'This message is too large ({} MB). It can be up to {} MB; make it shorter.',
  'این پیام عوض شده. دوباره بفرست.': 'This message has changed. Send it again.',
  // ---- what comes on by itself
  'هر برنامه ساعت و اسم و چیزی برای پخش می‌خواهد، حداکثر 12 تا': 'Each one needs a time, a name and something to play, and there can be at most 12',
  'این برنامه دیگر نیست': 'This one is no longer there',
  'این پیام هنوز کامل نرسیده': 'This message has not arrived completely yet',
  'تلویزیون خاموش است. روشن که شد خودش می‌آید.': 'The TV is off. It comes by itself once the TV is on.',
  'هنوز راهی به روی تلویزیون ندارد. در «بیشتر»، «دسترسی‌ها» را ببین. تا آن وقت، هر بار که تلویزیون به خانه برود می‌آید.': 'It has no way onto the TV yet. Look at “More”, “Permissions”. Until then it comes whenever the TV goes Home.'
};

/** What the box itself named, by the field it stands in. All else there was named by somebody, or by the channel, and stays. */
const server = [/^(سرور|اشتراک) (\d+)$/, (_, what, n) => (what === 'سرور' ? 'Server ' : 'Subscription ') + n];
const title = [/(^|· )(?:فصل ([۰-۹]+)(?: قسمت ([۰-۹]+))?|قسمت ([۰-۹]+))(?= ·|$)/g, (_, before, s, e, only) => before + [s && 'Season ' + latin(s), (e || only) && 'Episode ' + latin(e || only)].filter(Boolean).join(' ')];
const tongue = [/^(فارسی)( \(دوبله\))?$/, (_, fa, dubbed) => 'Persian' + (dubbed ? ' (dubbed)' : '')];
const NAMED = {
  'update.brings': Object.fromEntries(Object.values(require('../whatsnew.json')).flatMap((v) => v.fa.map((t, i) => [t, v.en[i]]))),
  'groups.label': { 'همهٔ شبکه‌ها': 'All channels', 'علاقه‌مندی‌ها': 'Favorites', 'فهرست من': 'My list', 'تازه دیده‌اید': 'Recently watched', 'فارسی': 'Persian', 'انگلیسی': 'English', 'ترکی': 'Turkish', 'آذری': 'Azerbaijani', 'مستند': 'Documentary', 'فوتبال': 'Football', 'فیلم ایرانی': 'Iranian films', 'سریال ایرانی': 'Iranian series',
    'عربی': 'Arabic', 'خبری': 'News', 'ورزشی': 'Sports', 'فیلم': 'Movies', 'سریال': 'Series', 'موسیقی': 'Music', 'کودک': 'Kids', 'آموزشی': 'Education', 'شبکه‌های جم': 'GEM TV', 'پرشیانا': 'Persiana' },
  'places.name': [/^(حافظه‌ی باکس|فلش)/, (x) => (x === 'فلش' ? 'USB drive' : 'Box storage')],
  'now.app': { 'فیلم‌ها': 'Films', 'کاشی لایو': 'Kashi Live' },
  // the seasons and parts that have no name in one's archive, and an archive that has none itself
  'seasons.name': title, 'parts.title': title, 'next.part': [/^.*$/, (all) => all.split('، ').map((x) => x.replace(...title)).join(', ')], 'archive.name': { 'آرشیو من': 'My archive' }, '.name': { 'آرشیو من': 'My archive' },
  'films.title': title, 'playing.title': title, 'now.title': title, 'entries.title': title, 'playing.subs': tongue, 'playing.sounds': tongue,
  'seen.title': { 'یک ویدیو': 'A video' }, 'kept.title': { 'یک ویدیو': 'A video' },
  'servers.name': server, 'subs.name': server, 'chosen.name': server, 'trying.name': server, 'last.name': server, 'vpn.label': server
};
/** The tiles that Kashi named, as long as they are called that (Tile.kt): by what they open. */
const TILES = { films: ['فیلم‌ها', 'Films'], archive: ['آرشیو من', 'My archive'], photos: ['عکس‌های خانواده', 'Family photos'], 'ir.kashi.live': ['کاشی لایو', 'Kashi Live'] };
const isTile = (t, i) => Object.hasOwn(TILES, t?.target) && TILES[t.target][i] === t.label;

const PATTERNS = Object.keys(SAID).filter((k) => k.includes('{}')).map((k) => [new RegExp('^' + k.split('{}').map((x) => x.replace(/[.*+?^$()[\]|\\]/g, '\\$&')).join('([\\s\\S]*?)') + '$'), SAID[k]]);
function sentence(s) {
  if (!PERSIAN.test(s)) return s;
  if (Object.hasOwn(SAID, s)) return SAID[s];
  for (const [is, en] of PATTERNS) {
    const m = is.exec(s); let i = 1;
    if (m) return en.replace(/\{\}/g, () => { const v = m[i++], name = /^«(.*)»$/.exec(v)?.[1]; return name === undefined ? SAID[v] ?? v : `“${name.replace(...server)}”`; });
  }
  console.error('sim/english.js has no English for: ' + s);
  return 'NO ENGLISH: ' + s;
}

/** An answer as somebody who reads English gets it. [key]: the field [o] stands in, [of]: the one around that. */
function inEnglish(o, key = '', of = '') {
  if (typeof o === 'string') {
    if (SAYS.includes(key)) return sentence(o);
    const how = NAMED[of + '.' + key]; return !how ? o : Array.isArray(how) ? o.replace(...how) : how[o] ?? o;
  }
  if (Array.isArray(o)) return o.map((x) => inEnglish(x, key, of));
  if (!o || typeof o !== 'object') return o;
  const out = Object.fromEntries(Object.entries(o).map(([k, v]) => [k, inEnglish(v, k, key)]));
  if (key === 'tiles' && isTile(o, 0)) out.label = TILES[o.target][1];
  return out;
}
/** What such a phone sends: a tile it did not rename is no tile that somebody named, and a phone without a name is one in English too. */
function fromEnglish(what, o) {
  if (what === '/api/tiles' && Array.isArray(o.tiles)) return { ...o, tiles: o.tiles.map((t) => (isTile(t, 1) ? { ...t, label: TILES[t.target][0] } : t)) };
  return what === '/api/pair' && !o.name ? { ...o, name: 'Phone' } : o;
}
module.exports = { inEnglish, fromEnglish, SAID };
