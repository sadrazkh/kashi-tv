'use strict';
// «امتحانش کن», beside the relay's address: does the TV answer from another city? It goes that way from wherever the phone is, step by
// step (way.probe), and says of each what is right, or what to do. From home one thing stays open: whether the two find each other
// from another network. That is only known there, and so it says how to try it.
{
  const button = $('awayTry'), list = $('awayTrial');
  /** [how]: good, bad, or next: what is left to do. */
  const line = (how, text) => list.append(el('li', { className: how, textContent: text }));
  const LINES = {
    straight: tr`راه مستقیم هم باز شد: تصویر و فایل از رله رد نمی‌شود.`,
    bridge: tr`راه رمزشده از روی رله هم باز شد: تصویر و فایل کامل کار می‌کند.`
  };
  button.onclick = async () => {
    const far = way.away; list.replaceChildren(); button.disabled = true; button.textContent = tr`دارد امتحان می‌کند…`;
    const first = ({ ms, sealed }) => {
      line('good', tr`گوشی به رله می‌رسد و تلویزیون از آنجا جواب داد، در ${ms.toLocaleString(LOCALE)} هزارم ثانیه.`);
      if (!sealed) line('bad', tr`این راه قفل نیست، چون باکس نسخه‌ی قدیمی دارد. کاشی را روی باکس به‌روز کن.`);
    };
    const { ms, status, line: how } = await way.probe(first);
    if (ms === undefined) line('bad', tr`گوشی به رله نرسید. اگر اینترنت گوشی وصل است، نشانی رله از این شبکه باز نمی‌شود یا سرورش خاموش است.`);
    else if (status >= 502) line('bad', tr`رله جواب می‌دهد، ولی تلویزیون آنجا نیست. باکس روشن است و اینترنت دارد؟`);
    else if (status === 402) line('bad', tr`رله جواب می‌دهد، ولی اشتراک این تلویزیون تمام شده یا بسته است.`);
    else if (status === 429) line('bad', tr`رله می‌گوید فعلاً بس است. کمی بعد دوباره امتحان کن.`);
    else if (status !== 200) line('bad', tr`رله جواب می‌دهد، ولی می‌گوید تلویزیون این گوشی را نمی‌شناسد.`);
    else {
      if (how) line('good', LINES[how]);
      else if (far) line('bad', tr`راه مستقیم از این شبکه باز نشد. دکمه‌ها، پیام و تصویر قفل‌شده از خود رله می‌رود، فقط کندتر؛ فایل بزرگ نه.`);
      if (far) line('good', tr`از همین‌جا که هستی کار می‌کند.`);
      else line('next', tr`برای امتحان واقعی، وای‌فای گوشی را خاموش کن و با اینترنت سیم‌کارت دوباره همین دکمه را بزن.`);
    }
    button.disabled = false; button.textContent = tr`دوباره امتحان کن`;
  };
}
