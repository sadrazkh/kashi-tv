'use strict';
// Makes the phones' app out of the remote's page (web/remote) and what the app has beside it (web/app):
//   node tools/site.js <folder> <jsQR.js>
// Everything in the folder is what https://sadrazkh.github.io/kashi-tv/ serves (.github/workflows/build.yml).
const fs = require('fs'), path = require('path'), crypto = require('crypto'), { version } = require('./version.js');
const root = path.join(__dirname, '..'), remote = path.join(root, 'web', 'remote'), app = path.join(root, 'web', 'app');

/** [shared]: a relay for everybody that whoever publishes this app keeps, for one tap instead of an address. */
function site(out, jsqr, name = version(), shared = process.env.KASHI_RELAY || '') {
  fs.mkdirSync(out, { recursive: true });
  const own = (f) => fs.readFileSync(path.join(app, f), 'utf8');
  for (const f of fs.readdirSync(remote)) if (!/^(link\.|index\.html)/.test(f)) fs.copyFileSync(path.join(remote, f), path.join(out, f));
  for (const f of fs.readdirSync(app)) if (!/\.html$|^sw\.js$/.test(f)) fs.copyFileSync(path.join(app, f), path.join(out, f));
  fs.copyFileSync(jsqr, path.join(out, 'jsqr.js'));
  const terms = path.join(path.dirname(jsqr), '..', 'LICENSE'); if (fs.existsSync(terms)) fs.copyFileSync(terms, path.join(out, 'jsqr-license.txt'));

  const tag = name.replace(/[^\w.@/+-]/g, '');
  const RULE = `<meta http-equiv="Content-Security-Policy" content="default-src 'self'; img-src 'self' blob: data:; media-src 'self' blob:; connect-src 'self' https:">\n`;
  if (shared && !/^https:\/\/[\w.-]+(:\d+)?$/.test(shared)) throw new Error('KASHI_RELAY is no address: ' + shared);
  let html = fs.readFileSync(path.join(remote, 'index.html'), 'utf8');
  const put = (before, what) => { if (html.split(before).length !== 2) throw new Error('index.html has no single ' + before); html = html.replace(before, () => what + before); };
  put('<title>', `<meta name="version" content="${tag}">\n${shared && `<meta name="relay" content="${shared}">\n`}${RULE}`);
  put('</head>', '<link rel="stylesheet" href="app.css">\n');
  put('<div id="app" hidden>', own('screens.html').replaceAll('VERSION', () => tag));
  put('    <div id="tiles"></div>', own('install.html'));
  put('<script src="app.js">', '<script src="line.js"></script>\n<script src="seal.js"></script>\n<script src="way.js"></script>\n');
  put('</body>', '<script src="bell.js"></script>\n<script src="trial.js"></script>\n<script src="shell.js"></script>\n');
  // The rule above stands in the page itself, and behind one Chrome looks no further ahead: each script would be asked for only when the one before it
  // is there, and the letters only when the first of them is to be drawn.
  put('</head>', [...html.matchAll(/<script src="([^"]+)">/g)].map(([, f]) => `<link rel="preload" as="script" href="${f}">\n`).join('')
    + [500, 800].map((w) => `<link rel="preload" as="font" type="font/ttf" crossorigin href="vazirmatn_${w}.ttf">\n`).join(''));
  fs.writeFileSync(path.join(out, 'index.html'), html);
  // a one-tap link's page, for who may never have seen Kashi
  html = fs.readFileSync(path.join(remote, 'link.html'), 'utf8'); put('<title>', RULE); put('<!-- link.js first', '<script src="seal.js"></script>\n');
  fs.writeFileSync(path.join(out, 'l.html'), html); fs.copyFileSync(path.join(remote, 'link.js'), path.join(out, 'link.js'));

  const files = fs.readdirSync(out).filter((f) => f !== 'sw.js' && f !== 'index.html').sort();
  // each with its mark, so that a phone which has the version before brings only what is new
  const all = crypto.createHash('sha256'), marks = {}; for (const f of ['index.html', ...files]) { const raw = fs.readFileSync(path.join(out, f)); all.update(f).update(raw); marks[f === 'index.html' ? './' : f] = crypto.createHash('sha256').update(raw).digest('hex').slice(0, 24); }
  // all nine themes too, not a megabyte in all: one may be chosen while the phone has no internet
  fs.writeFileSync(path.join(out, 'sw.js'), own('sw.js').replace('kashi-VERSION', 'kashi-' + all.digest('hex').slice(0, 12)).replace('FILES = {}', () => 'FILES = ' + JSON.stringify(marks)));
  return files;
}
module.exports = { site };
if (require.main === module) {
  const [out, jsqr] = process.argv.slice(2);
  if (!jsqr) { console.error('node tools/site.js <folder> <jsQR.js>'); process.exit(1); }
  console.log(site(out, jsqr).length + ' files in ' + out);
}
