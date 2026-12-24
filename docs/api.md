# درخواست‌های گوشی به باکس

HTTP و JSON روی پورت `8765` از آدرس‌های شبکه‌ی خانه، یا همین‌ها از راه رله (`relay/server.js`) زیر `/b/<باکس>/`. منبع: `android/app/src/main/java/ir/kashi/tv/Api.kt`؛
`sim/server.js` همین‌ها را تقلید می‌کند. هر درخواست جز `pair` و `go` سرآیند `Authorization: Bearer <token>` می‌خواهد.
خطا: `{"error": "جمله‌ای برای نشان دادن به کاربر"}`.

| درخواست | بدنه | کی |
|---|---|---|
| `POST /api/pair` | `code`, `name` → `token` | تا وقتی تلویزیون کد را نشان می‌دهد، فقط در خانه |
| `GET /api/go?c=` | `label` لینک یک‌ضربه‌ای؛ کاری نمی‌کند | هر کس لینک را دارد |
| `POST /api/go` | `c`: کار لینک را انجام می‌دهد | هر کس لینک را دارد |
| `GET /api/state` | وضعیت، کاشی‌ها، صدا، VPN و شمارهٔ تم فعال در `theme` | همه |
| `POST /api/theme` | فیلد `theme` با عدد صحیح ۱ تا ۹ برای تلویزیون و همهٔ گوشی‌ها (پیش‌فرض ۹) | مدیر |
| `POST /api/key` | `key`: `up down left right ok back home play volup voldown mute` | همه |
| `POST /api/text` | `text` | همه |
| `GET /api/apps`، `GET /api/icon?pkg=` | | همه |
| `POST /api/open` | `pkg` | همه |
| `POST /api/link` | `url` (فقط http و https) | همه |
| `POST /api/message` | `text` | همه |
| `POST /api/photos/show` | | همه |
| `POST /api/vpn` | `on` | روشن: همه، خاموش: مدیر |
| `POST /api/vpn/import` | `text` (روی تلویزیون تأیید می‌خواهد) | مدیر |
| `POST /api/vpn/bypass` | `pkg`, `bypass` | مدیر |
| `POST /api/tiles` | `tiles`: `[{kind: app یا link یا photos, label, target, color}]`، حداکثر ۵ | مدیر |
| `POST /api/setup` | `what`: `keys`، `home`، `vpn`، یا `auto` (همه از راه ADB، تا یک دقیقه) | مدیر |
| `POST /api/install` | `url` فایل APK؛ حالش در `state.install` | مدیر |
| `POST /api/install/file` | بدنه خود APK است | مدیر، فقط در خانه |
| `POST /api/update` | تازه‌ترین نسخه‌ی نهایی کاشی | مدیر |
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
