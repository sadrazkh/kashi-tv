'use strict';
// The door on an LG TV: a service of the package, begun by the page (platform-webos.js). webOS TV 4 runs it with Node 0.12: ES5 only.
var path = require('path'), fs = require('fs'), Service = require('webos-service');
// what that Node does not have yet
if (!Buffer.alloc) Buffer.alloc = function (n) { var b = new Buffer(n); b.fill(0); return b; };
if (!Buffer.from || Buffer.from === Uint8Array.from) Buffer.from = function (what, how) { return new Buffer(what, how); };

var service = new Service('ir.kashi.tv.service'), server = null, opened = false, alive = null, waiting = [];

function log(what) { console.log('kashi door: ' + what); }
/** Kashi comes to the front, where a phone asked for something the page has to do. */
function wake() { service.call('luna://com.webos.applicationManager/launch', { id: 'ir.kashi.tv' }, function (m) { if (!m.payload.returnValue) log('wake: ' + m.payload.errorText); }); }
/** Without an activity of its own a service ends five seconds after its last answer. */
function stay() { if (!alive) service.activityManager.create('kashi door', function (activity) { alive = activity; }); }
function tell(answer) { waiting.splice(0).forEach(function (m) { m.respond(answer); }); }
function failed(e) { log(e.message); server = null; opened = false; tell({ returnValue: false, errorCode: 1, errorText: e.message }); }

service.register('open', function (message) {
  if (opened) return message.respond({ returnValue: true, port: 8765 });
  waiting.push(message);
  if (server) return;
  stay();
  try {
    var web = [path.join(__dirname, 'web'), path.join(__dirname, '..', 'web')].filter(function (d) { return fs.existsSync(d); })[0];
    server = require('./door.js').open({ port: 8765, web: web, wake: wake, log: log });
    server.on('error', failed);
    var up = function () { opened = true; tell({ returnValue: true, port: 8765 }); };
    if (server.address && server.address()) up(); else server.on('listening', up);
  } catch (e) { failed(e); }
});
