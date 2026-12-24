# درخواست‌های گوشی به باکس

HTTP و JSON روی پورت `8765` از آدرس‌های شبکه‌ی خانه، یا همین‌ها از راه رله (`relay/server.js`) زیر `/b/<باکس>/`، یا روی خط مستقیم برنامه‌ی گوشی (پایین همین صفحه). منبع: `android/app/src/main/java/ir/kashi/tv/Api.kt`؛
`sim/server.js` همین‌ها را تقلید می‌کند. هر درخواست جز `pair` و `go` سرآیند `Authorization: Bearer <token>` می‌خواهد.
خطا: `{"error": "جمله‌ای برای نشان دادن به کاربر"}`.

| درخواست | بدنه | کی |
|---|---|---|
| `POST /api/pair` | `code`, `name` → `token` | تا وقتی تلویزیون کد را نشان می‌دهد، فقط در خانه |
| `GET /api/go?c=` | `label` لینک یک‌ضربه‌ای؛ کاری نمی‌کند | هر کس لینک را دارد |
| `POST /api/go` | `c`: کار لینک را انجام می‌دهد | هر کس لینک را دارد |
| `GET /api/state` | وضعیت، کاشی‌ها، صدا، VPN، تم فعال در `theme`، `screen` (تصویر می‌دهد یا نه)، `fast` (تصویر از راه ADB می‌آید: روان و تا ۱۵ بار در ثانیه)، `apps` (عددی که با هر تغییر فهرست برنامه‌ها عوض می‌شود)، `autoUpdate`، `app`: `{url, here}` نشانی برنامه‌ی گوشی و «آدرس-گواهی» همین باکس | همه |
| `POST /api/theme` | فیلد `theme` با عدد صحیح ۱ تا ۹ برای تلویزیون و همهٔ گوشی‌ها (پیش‌فرض ۹) | مدیر |
| `POST /api/key` | `key`: `up down left right ok back home play volup voldown mute enter`؛ `enter` دکمه‌ی آخر کیبورد است و زیر اندروید ۱۱ «تنظیم خودکار» می‌خواهد | همه |
| `POST /api/text` | `text`: همه‌ی نوشته‌ی جای نوشتن، نه فقط حرف تازه | همه |
| `GET /api/screen?after=&field=&raw=1` | منتظر می‌ماند تا تصویر از شماره‌ی `after` یا جای نوشتن از `field` جلوتر برود (تا ۲۰ ثانیه) → `n`، `jpeg` (base64، خالی: عوض نشده)، `dark` (سیاه)، `field`: `{text, hint, password}` یا `null`، `fieldId`. با `raw=1` جواب `application/octet-stream` است: یک خط JSON با همین‌ها، بدون `jpeg`، بعد خود تصویر JPEG تا آخر (خالی: عوض نشده). باکس‌های قبل از `0.3.0` همیشه JSON می‌دهند | همه |
| `POST /api/tap` | `x`, `y` از ۰ تا ۱، از گوشه‌ی بالا-چپ تلویزیون | همه |
| `GET /api/apps`، `GET /api/icon?pkg=` | همه‌ی برنامه‌های باکس، به ترتیبی که روی تلویزیون است؛ و آیکون یکی‌شان | همه |
| `POST /api/open` | `pkg` | همه |
| `POST /api/link` | `url` (فقط http و https) | همه |
| `POST /api/message` | `text` | همه |
| `POST /api/photos/show` | | همه |
| `POST /api/vpn` | `on` | روشن: همه، خاموش: مدیر |
| `POST /api/vpn/import` | `text` (روی تلویزیون تأیید می‌خواهد) | مدیر |
| `POST /api/vpn/bypass` | `pkg`, `bypass` | مدیر |
| `POST /api/tiles` | `tiles`: `[{kind: app یا link یا photos, label, target, color}]`، حداکثر ۵ | مدیر |
| `POST /api/setup` | `what`: `keys`، `home`، `vpn`، `settings` (تنظیمات تلویزیون)، `leave` (صفحه‌ی خود باکس؛ تا «خانه»ی گوشی، باز کردن کاشی یا روشن شدن بعدی)، `remove` (حذف کاشی، با سؤال روی تلویزیون)، یا `auto` (همه از راه ADB، تا یک دقیقه) | مدیر |
| `POST /api/install` | `url` فایل APK؛ حالش در `state.install` | مدیر |
| `POST /api/install/file` | بدنه خود APK است | مدیر، فقط در خانه |
| `POST /api/update` | تازه‌ترین نسخه‌ی نهایی کاشی | مدیر |
| `POST /api/update/auto` | `on`: شب‌ها خودش به‌روز شود | مدیر |
| `GET /api/reminders` | `reminders`: `[{id, text, time, shown, seen}]` برای امروز | مدیر |
| `POST /api/reminders` | همه‌ی فهرست: `[{id, text, time: "21:30"}]`، حداکثر ۱۲ | مدیر |
| `GET /api/photos`، `GET /api/photo?name=&small=1` | نام‌ها؛ خود عکس | مدیر |
| `POST /api/photo` | بدنه JPEG است، حداکثر ۳ مگابایت | مدیر |
| `POST /api/photos/remove` | `name` | مدیر |
| `GET /api/links` | لینک‌های یک‌ضربه‌ای | مدیر |
| `POST /api/links` | `label`, `days`, `once`, `steps`: `[{kind: vpn، app، link، photos یا message, value}]`، حداکثر ۳ → `code` | مدیر |
| `POST /api/links/remove` | `code` | مدیر |
| `POST /api/away` | `url`, `key` رله؛ `url` خالی: قطع | مدیر |
| `GET /api/devices` | فهرست: `id`, `name`, `owner`, `me` | مدیر |
| `POST /api/devices/remove` | `id` (نه گوشی خود درخواست‌دهنده) | مدیر |

## خط مستقیم

برنامه‌ی گوشی یک صفحه‌ی https است و مرورگر نمی‌گذارد به `http://192.168…` درخواست بفرستد. پس با WebRTC وصل می‌شود، بدون هیچ سروری در میان: QR هر چه لازم است را دارد.

- **QR:** `https://sadrazkh.github.io/kashi-tv/#<کد شش‌رقمی>-<آدرس باکس>-<sha256 گواهی، ۶۴ رقم hex>`. آدرسی که روی گوشی می‌ماند همین است با `k=<token>` به‌جای کد. `m` پیش از کد یعنی «این گوشی مدیر باشد»: گوشی وصل‌شده هم از نو وصل می‌شود.
- **باکس** (`link/main.go`، پورت UDP `8766`): یک طرف «ice-lite» با گواهی ثابت. اگر آدرسش عوض شود، به اسم `kashi-<هشت رقم اول گواهی>.local` هم جواب می‌دهد (mDNS).
- **گوشی** (`web/app/line.js`): جواب SDP را خودش می‌نویسد. `ufrag` و `pwd` یک اسم تصادفی تازه برای هر خط است که با `kashi` شروع می‌شود.
- **روی خط** یک data channel است و هر پیامش `[نوع: ۱ بایت][شماره‌ی درخواست: ۴ بایت][داده]`: نوع ۱ سرآیند JSON (رفت: `m p t c n` یعنی متد، مسیر، توکن، نوع، طول؛ برگشت: `s c n`)، ۲ تکه‌ای از بدنه، ۳ پایان، ۴ لغو یا شکست. فقط مسیرهای `/api/` رد می‌شوند.
