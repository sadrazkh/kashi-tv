'use strict';
// The door on a Samsung TV: a service of the package, begun by the page (platform-tizen.js). Old Node: ES5 only.
var path = require('path');
var server = null;

function log(what) { console.log('kashi door: ' + what); }
/** Kashi comes to the front, where a phone asked for something the page has to do. */
function wake() {
  try { tizen.application.launch('KashiTV001.kashi', function () {}, function (e) { log('wake: ' + (e && e.message)); }); } catch (e) { log('wake: ' + e.message); }
}
function open() {
  if (server) return;
  try {
    server = require('./door.js').open({ port: 8765, web: path.join(__dirname, '..', 'web'), wake: wake, log: log });
    // a port that is taken: the next word from the page tries again
    server.on('error', function (e) { log(e.message); server = null; });
  } catch (e) { server = null; log(e.message); }
}

module.exports.onStart = open;
module.exports.onRequest = open;
module.exports.onExit = function () { if (server) { try { server.close(); } catch (e) { log(e.message); } } server = null; };
