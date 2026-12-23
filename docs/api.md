# درخواست‌های گوشی به باکس

HTTP و JSON روی پورت `8765`، فقط از آدرس‌های شبکه‌ی خانه. منبع: `android/app/src/main/java/ir/kashi/tv/Api.kt`؛
`sim/server.js` همین‌ها را تقلید می‌کند. هر درخواست جز `pair` سرآیند `Authorization: Bearer <token>` می‌خواهد.
خطا: `{"error": "جمله‌ای برای نشان دادن به کاربر"}`.

| درخواست | بدنه | کی |
|---|---|---|
| `POST /api/pair` | `code`, `name` → `token` | تا وقتی تلویزیون کد را نشان می‌دهد |
| `GET /api/state` | وضعیت، کاشی‌ها، صدا، VPN | همه |
| `POST /api/key` | `key`: `up down left right ok back home play volup voldown mute` | همه |
| `POST /api/text` | `text` | همه |
| `GET /api/apps`، `GET /api/icon?pkg=` | | همه |
| `POST /api/open` | `pkg` | همه |
| `POST /api/link` | `url` (فقط http و https) | همه |
| `POST /api/message` | `text` | همه |
| `POST /api/vpn` | `on` | روشن: همه، خاموش: مدیر |
| `POST /api/vpn/import` | `text` (روی تلویزیون تأیید می‌خواهد) | مدیر |
| `POST /api/vpn/bypass` | `pkg`, `bypass` | مدیر |
| `POST /api/tiles` | `tiles`: `[{kind: app یا link, label, target, color}]`، حداکثر ۵ | مدیر |
| `POST /api/setup` | `what`: `keys`، `home` یا `vpn` | مدیر |
| `GET /api/devices` | فهرست: `id`, `name`, `owner`, `me` | مدیر |
| `POST /api/devices/remove` | `id` (نه گوشی خود درخواست‌دهنده) | مدیر |
