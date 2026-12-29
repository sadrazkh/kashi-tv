# Kashi in English

Kashi was written in Persian and speaks English where that is chosen: the TV has one language, each phone its own
(Settings → Language). Persian is the default of both. `node tests/words.js` finds every sentence that has no twin.

**Where a sentence stands**

- TV and box (Kotlin): `tx("فارسی", "English")`, both at the place where it is said. What is kept longer than one answer
  (a flow, a field, a job's trouble) is `Words("فارسی", "English")`, read with `toString()` each time: `Words.kt`.
  A phone is answered in its own language, the TV in its own, by the same line of code.
- Phone: ``tr`${n} شبکه` `` in the scripts, plain Persian in the pages; the English in `web/remote/en-*.js`: `words.js`.
  These fill one table. Where the same Persian means something else in the page than in the scripts, its element has `data-en`.
- Numbers, dates and sizes through the helpers (`Names.digits`, `Names.size`, `fa()`; `digits()`, `LOCALE`), never by hand.
  English has Latin digits and the Gregorian calendar, Persian its own digits and the solar one.
- What a person wrote (a tile's name, a phone's name, a message, a file) is never translated. What Kashi itself named
  (the tiles it began with, «تلویزیون ۲») is, as long as nobody renamed it.
- Nothing is decided by comparing shown texts. Where something still is, it goes by a code.

**How it sounds**: short, plain, warm, second person, for somebody who is not at home with technology. Sentence case.
No jargon where the Persian has none. The Persian text itself stays exactly as it is.

| فارسی | English |
|---|---|
| کاشی (the app) | Kashi |
| کاشی، کاشی‌ها (on the home screen) | tile, tiles |
| تلویزیون | TV |
| باکس | box |
| گوشی | phone |
| فیلترشکن، اینترنت آزاد | VPN |
| سرور | server |
| تلویزیون زنده، زنده | Live TV |
| شبکه (TV) | channel |
| شبکه (internet) | network |
| جدول پخش | TV guide |
| ضبط، ضبط‌های من | record, My recordings |
| علاقه‌مندی‌ها | Favorites |
| فیلم، فیلم‌ها | film, Films |
| فایل‌ها، پوشه | Files, folder |
| حافظه‌ی باکس | the box's storage |
| فلش | USB drive |
| سطل | bin |
| پشتیبان، برگرداندن | backup, restore |
| کنترل با گوشی | Phone remote |
| کنترل (the tab) | Remote |
| خانه | Home |
| تنظیمات | Settings |
| دسترسی، اجازه | permission |
| اشکال‌زدایی USB | USB debugging |
| وای‌فای، رمز وای‌فای | Wi-Fi, Wi-Fi password |
| رله | relay |
| دعوت | invitation |
| لینک یک‌ضربه‌ای | one-tap link |
| یادآور | reminder |
| تم | theme |
| به‌روزرسانی | update |
| برگشت، بستن، تأیید، بعداً | Back, Close, OK, Later |
| دیدم | Got it |
