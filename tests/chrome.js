'use strict';
// A real Chrome for the tests, over its own debugging line; no packages. CHROME: its path, where it is not one of the usual ones.
const { spawn } = require('child_process'), fs = require('fs'), os = require('os'), path = require('path');
const chrome = [process.env.CHROME, '/usr/bin/google-chrome', 'C:/Program Files/Google/Chrome/Application/chrome.exe', '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'].find((p) => p && fs.existsSync(p));

/** SHIFT: so much is added to each port, for the tests of two copies of Kashi beside each other. */
const port = (n) => n + Number(process.env.SHIFT || 0);
/** A line that did not come about at all is tried again: nothing was asked on it yet. And why one broke is said, which «fetch failed» alone does not. */
const plain = globalThis.fetch; globalThis.fetch = async (...o) => {
  for (let turn = 1; ; turn++) try { return await plain(...o); } catch (e) {
    if (turn < 4 && ['UND_ERR_CONNECT_TIMEOUT', 'ETIMEDOUT', 'EADDRNOTAVAIL'].includes(e.cause?.code)) { await sleep(500); continue; }
    if (e.cause && e.message === 'fetch failed') e.stack = `fetch failed: ${e.cause.code || ''} ${e.cause.message} (${String(o[0]?.url || o[0])})\n${e.stack}`; throw e;
  }
};
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
async function until(f, seconds = 8) { for (let i = 0; i < seconds * 10; i++) { let v; try { v = await f(); } catch (e) { v = null; } if (v) return v; await sleep(100); } return null; }
let failed = 0, over = false; const told = [];
const check = (what, ok, more = '') => { if (over) return; told.push(`${ok ? 'pass' : 'FAIL'}  ${what}  ${String(more).slice(0, 700)}`.trim()); console.log(told.at(-1)); if (!ok) failed++; };

/** Starts it. [pictures]: the folder of shot(). The answer opens tabs. */
async function browser(debug, pictures, ...flags) {
  if (!chrome) throw new Error('no Chrome here; name it in CHROME');
  let profile, child, version;
  // three that start on a machine that has only just been switched on: one of them may take long, or fall
  for (let turn = 1; !version && turn <= 3; turn++) {
    profile = fs.mkdtempSync(path.join(os.tmpdir(), `kashi-chrome-${process.pid}-`)); let said = '', gone = null;
    const mine = child = spawn(chrome, ['--headless=new', '--no-sandbox', `--remote-debugging-port=${debug}`, `--user-data-dir=${profile}`, '--no-first-run', '--hide-scrollbars', ...flags, 'about:blank'], { stdio: ['ignore', 'ignore', 'pipe'] });
    mine.stderr.unref?.(); mine.stderr.setEncoding('utf8').on('data', (d) => { said = (said + d).slice(-600); }); mine.on('exit', (code, by) => { gone = `it ended by itself: ${code ?? by}`; }); mine.on('error', (e) => { gone = String(e); });
    const from = Date.now(); while (!version && !gone && Date.now() - from < 45000) version = await until(() => fetch(`http://127.0.0.1:${debug}/json/version`).then((r) => r.json()), 1);
    if (!version) { console.log(`Chrome did not come up, try ${turn}: ${gone || 'no answer in 45 s'}  ${said}`); mine.kill(); await sleep(1000); }
  }
  if (!version) throw new Error('Chrome did not come up');

  /** A tab of its own; [before] runs in it ahead of the page's own script. */
  async function page(width, height, scale, mobile, url, before) {
    const tab = await (await fetch(`http://127.0.0.1:${debug}/json/new?about:blank`, { method: 'PUT' })).json();
    const ws = new WebSocket(tab.webSocketDebuggerUrl); await new Promise((r) => { ws.onopen = r; });
    let id = 0; const wait = new Map();
    ws.onmessage = (m) => {
      const d = JSON.parse(m.data);
      if (wait.has(d.id)) { wait.get(d.id)(d); wait.delete(d.id); }
      if (d.method === 'Page.javascriptDialogOpening') cdp('Page.handleJavaScriptDialog', { accept: true });
      if (d.method === 'Runtime.exceptionThrown') check('no error in the page', false, JSON.stringify(d.params.exceptionDetails).slice(0, 500));
    };
    // an answer that is lost with its page, which is just being loaded anew, must not keep the whole run waiting
    const cdp = (method, params = {}) => new Promise((r, no) => { const mine = ++id, late = setTimeout(() => { wait.delete(mine); no(new Error(`Chrome did not answer in 90 s: ${method} ${JSON.stringify(params).slice(0, 200)}`)); }, 9e4); wait.set(mine, (d) => { clearTimeout(late); r(d); }); ws.send(JSON.stringify({ id: mine, method, params })); });
    const js = async (e) => {
      const r = await cdp('Runtime.evaluate', { expression: e, awaitPromise: true, returnByValue: true });
      if (r.result.exceptionDetails) throw new Error(e.slice(0, 80) + ': ' + JSON.stringify(r.result.exceptionDetails).slice(0, 500));
      return r.result.result.value;
    };
    await cdp('Page.enable'); await cdp('Runtime.enable');
    await cdp('Emulation.setFocusEmulationEnabled', { enabled: true });          // a tab behind another rests, as a phone's page does
    await cdp('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: scale, mobile });
    if (before) await cdp('Page.addScriptToEvaluateOnNewDocument', { source: before });
    await cdp('Page.navigate', { url });
    await until(() => js(`document.readyState === 'complete' && location.href !== 'about:blank'`)); await sleep(400);
    return {
      js, sees: (e, seconds) => until(() => js(e), seconds),
      fill: (o) => js(Object.entries(o).map(([k, v]) => `document.getElementById('${k}').value = ${JSON.stringify(v)};`).join('')),
      press: (selector) => js(`document.querySelector(${JSON.stringify(selector)}).click()`),
      async shot(name, ...to) { const dir = to.length ? to[0] : pictures; if (!dir) return; await js('document.fonts.ready.then(() => 1)'); if (/^phone-/.test(name)) await js(`(t => { if (t) t.hidden = true; })(document.getElementById('toast'))`); await sleep(300); const r = await cdp('Page.captureScreenshot', { format: 'png' }); fs.writeFileSync(path.join(dir, name), Buffer.from(r.result.data, 'base64')); },
      async files(selector, files) { const { result } = await cdp('Runtime.evaluate', { expression: `document.querySelector('${selector}')` }); await cdp('DOM.setFileInputFiles', { files, objectId: result.result.objectId }); },
      // now and then the answer to it is lost with the tab: that the tab is gone is the answer
      cdp, close: () => new Promise((r) => { ws.onclose = r; cdp('Page.close').then(r, r); })
    };
  }
  return { page, profile, name: 'Chrome ' + String(version?.Browser).replace(/\D*(\d+).*/, '$1'), close() { child.kill(); } };
}

/** Another test that runs beside this one: it and its Chrome still need their folders, each of which has the number of its process in its name. */
const runs = (pid) => { try { return !!pid && Number(pid) !== process.pid && process.kill(Number(pid), 0); } catch { return false; } };
/** Says how it went and ends. A run's log needs a sign-in to read; its annotations do not, but only ten of a step are kept. */
function done(title, end) {
  const lines = failed ? told.filter((l) => l.startsWith('FAIL')) : [`${told.length} checks passed`];
  if (process.env.GITHUB_ACTIONS) console.log(`::${failed ? 'error' : 'notice'} title=${title}::${(process.env.TELL ? told : lines).join('\n').replaceAll('%', '%25').replaceAll('\n', '%0A')}`);
  over = true;                                           // a page that asks its box once more while both are closed is no failure
  end(); console.log(failed ? `${failed} failed` : 'all passed');
  // Chrome is still letting go of its folder
  setTimeout(() => { for (const d of fs.readdirSync(os.tmpdir())) if (/^kashi-(chrome|page|line|app)-\d+-/.test(d) && !runs(d.split('-')[2])) try { if (Date.now() - fs.statSync(path.join(os.tmpdir(), d)).ctimeMs < 6e5) fs.rmSync(path.join(os.tmpdir(), d), { recursive: true, force: true }); } catch { /* another run's took it, or the next will */ } process.exit(failed ? 1 : 0); }, 700);
}
module.exports = { port, browser, check, done, sleep, until };
