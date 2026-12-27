'use strict';
// What the phones' app and the relay call themselves: the tag they are published with, without its "v"; anywhere else
// the branch and the commit, so that nobody takes one for a release.
//   node tools/version.js
const version = (env = process.env) => (env.GITHUB_REF_TYPE === 'tag' ? String(env.GITHUB_REF_NAME).replace(/^v/, '')
  : env.GITHUB_SHA ? `${env.GITHUB_REF_NAME}@${env.GITHUB_SHA.slice(0, 7)}` : 'dev');
module.exports = { version };
if (require.main === module) console.log(version());
