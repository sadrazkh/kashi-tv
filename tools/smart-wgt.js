'use strict';
// Signs what tools/smart.js made for Samsung TVs and packs it, with the command line of Tizen Studio itself:
//   TIZEN_SDK=<folder> node tools/smart-wgt.js <folder of the app> <file.wgt>
// TIZEN_SDK holds tools/ide, tools/certificate-generator and library of its installer, unpacked (.github/workflows/smart.yml), and
// not an installed Tizen Studio: that has profiles of its own, and signs by itself (docs/smart.md). Java 11 to 17 stands in the PATH.
//
// Whose certificate: AUTHOR_P12, AUTHOR_PASSWORD, DIST_P12, DIST_PASSWORD. None of them: an author made for this once and Tizen's own
// public distributor. A real Samsung TV does not take such a file: it wants Samsung's certificate, with the TV's own number in it.
const fs = require('fs'), os = require('os'), path = require('path'), crypto = require('crypto'), { spawnSync } = require('child_process');

class Stop extends Error {}
const stop = (why) => { throw new Stop(why); };

/**
 * As Tizen Studio writes a password into its profiles: scrambled, with a key that stands in the tool itself, so this hides nothing.
 * One written as it is works too, until it happens to look like a scrambled one.
 */
function scrambled(password) { const c = crypto.createCipheriv('des-ede3', 'KYANINYLhijklmnopqrstuvw', null); return c.update(password, 'utf8', 'base64') + c.final('base64'); }

/** The names in a zip, by the list at its end. */
function entries(b) {
  let at = b.length - 22; while (at >= 0 && b.readUInt32LE(at) !== 0x06054b50) at--;
  if (at < 0) stop('this is no zip');
  const all = []; let i = b.readUInt32LE(at + 16);
  for (let n = b.readUInt16LE(at + 10); n > 0; n--) { const len = b.readUInt16LE(i + 28); all.push(b.toString('utf8', i + 46, i + 46 + len)); i += 46 + len + b.readUInt16LE(i + 30) + b.readUInt16LE(i + 32); }
  return all;
}

function pack(app, wgt, sdk, { AUTHOR_P12, AUTHOR_PASSWORD, DIST_P12, DIST_PASSWORD }) {
  const given = [AUTHOR_P12, AUTHOR_PASSWORD, DIST_P12, DIST_PASSWORD].filter(Boolean).length;
  if (given && given < 4) stop('the TV\'s certificate needs all four: AUTHOR_P12, AUTHOR_PASSWORD, DIST_P12 and DIST_PASSWORD');
  const lib = path.join(sdk, 'tools/ide/lib-ncli'); if (!fs.existsSync(lib)) stop(`TIZEN_SDK: there is no ${lib}`);
  const info = path.join(sdk, 'sdk.info'), data = path.join(sdk, 'data'), mine = `TIZEN_SDK_INSTALLED_PATH=${sdk}\nTIZEN_SDK_DATA_PATH=${data}\n`.replace(/\\/g, '/');       // it takes a \ for an escape
  if (fs.existsSync(info) && fs.readFileSync(info, 'utf8') !== mine) stop(`${sdk} is a Tizen Studio that somebody uses: its profiles are not touched here`);
  fs.writeFileSync(info, mine);

  const work = fs.mkdtempSync(path.join(os.tmpdir(), 'kashi-wgt-')), profiles = path.join(data, 'profile', 'profiles.xml');
  /** Its launcher is a shell script that puts the arguments through eval; this is what it comes to. */
  function tizen(...args) {
    const jars = fs.readdirSync(lib).filter((f) => f.endsWith('.jar')).map((f) => '../lib-ncli/' + f);
    const r = spawnSync('java', [
      // the tool is of Java 8, and Java 17 keeps from it what it reads the passwords with
      '--add-exports=java.xml/com.sun.org.apache.xerces.internal.impl.dv.util=ALL-UNNAMED', '-Dlog4j.configurationFile=log4j-progress.xml',
      '-cp', ['../conf-ncli', ...jars, '../../../library/sdk-utils-core.jar'].join(path.delimiter), 'org.tizen.ncli.ide.shell.Main', ...args, '--current-workspace-path', work
    ], { cwd: path.join(sdk, 'tools/ide/bin'), encoding: 'utf8', timeout: 180000 });
    const said = `${r.stdout || ''}${r.stderr || ''}`.trim(), log = path.join(data, 'cli', 'logs', 'cli.log');
    if (r.error || r.status !== 0) stop(`tizen ${args[0]}: ${r.error ? r.error.message : 'it ended with ' + r.status}\n${said}\n${fs.existsSync(log) ? fs.readFileSync(log, 'utf8').slice(-3000) : ''}`);
    return said;
  }
  try {
    const certs = path.join(sdk, 'tools/certificate-generator/certificates');
    let author = { key: AUTHOR_P12 && path.resolve(AUTHOR_P12), password: AUTHOR_PASSWORD, ca: '' }, dist = { key: DIST_P12 && path.resolve(DIST_P12), password: DIST_PASSWORD, ca: '' };
    if (!given) {
      const password = crypto.randomBytes(12).toString('hex');
      tizen('certificate', '-a', 'kashi', '-f', 'author', '-p', password, '-n', 'Kashi', '--', work);
      author = { key: path.join(work, 'author.p12'), password, ca: path.join(certs, 'developer/tizen-developer-ca.cer') };
      // no secret: every Tizen Studio brings this file along, and its password in the open
      dist = { key: path.join(certs, 'distributor/sdk-public/tizen-distributor-signer-new.p12'), password: 'tizenpkcs12passfordsigner', ca: path.join(certs, 'distributor/sdk-public/tizen-distributor-ca-new.cer') };
    }
    for (const c of [author, dist]) if (!fs.existsSync(c.key)) stop(`there is no ${c.key}`);
    const xml = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
    const item = (n, c) => `<profileitem ca="${xml(c.ca)}" distributor="${n}" key="${xml(c.key)}" password="${c.password && scrambled(c.password)}" rootca=""/>\n`;
    fs.mkdirSync(path.dirname(profiles), { recursive: true });
    fs.writeFileSync(profiles, `<?xml version="1.0" encoding="UTF-8" standalone="no"?>\n<profiles active="kashi" version="3.1">\n<profile name="kashi">\n${item(0, author)}${item(1, dist)}${item(2, { ca: '', key: '', password: '' })}</profile>\n</profiles>\n`, { mode: 0o600 });

    // the tool leaves its signatures in the folder, and where it finds some it takes those and asks for no password
    const out = path.join(work, 'out'), clean = path.join(work, 'app'); fs.mkdirSync(out);
    fs.cpSync(app, clean, { recursive: true, filter: (f) => !/^(author-signature\.xml|signature\d*\.xml|\.manifest\.tmp|\.delta\.lst)$/.test(path.basename(f)) });
    const said = tizen('package', '-t', 'wgt', '-s', 'kashi', '-o', out, '--', clean), made = fs.readdirSync(out).filter((f) => f.endsWith('.wgt'));
    if (made.length !== 1) stop(`no .wgt came of it\n${said}`);
    // without a profile it can read, the tool packs the app unsigned and calls that a success; and with a setting that names another profile it signs with that
    const slash = (p) => p.replace(/\\/g, '/'); for (const c of [author, dist]) if (!slash(said).includes(slash(c.key))) stop(`it was not signed with ${c.key}\n${said}`);
    const file = fs.readFileSync(path.join(out, made[0])), names = entries(file);
    for (const f of ['config.xml', 'index.html', 'author-signature.xml', 'signature1.xml']) if (!names.includes(f)) stop(`${f} is not in the .wgt\n${said}`);
    fs.mkdirSync(path.dirname(wgt), { recursive: true }); fs.writeFileSync(wgt, file);
    return `${path.basename(wgt)}: ${names.length} files, ${Math.round(file.length / 1024)} KB, signed with ${given ? 'the certificate given' : 'one made for this once: it has to be signed anew for a real TV (docs/smart.md)'}`;
  } finally { fs.rmSync(profiles, { force: true }); fs.rmSync(work, { recursive: true, force: true }); }       // the passwords stand in them
}

module.exports = { pack, entries, scrambled };
if (require.main === module) {
  const [app, wgt] = process.argv.slice(2);
  try {
    if (!wgt || !process.env.TIZEN_SDK) stop('TIZEN_SDK=<folder> node tools/smart-wgt.js <folder of the app> <file.wgt>');
    console.log(pack(path.resolve(app), path.resolve(wgt), path.resolve(process.env.TIZEN_SDK), process.env));
  } catch (e) { console.error('✗ ' + (e instanceof Stop ? e.message : e.stack)); process.exitCode = 1; }
}
