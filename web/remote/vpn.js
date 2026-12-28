'use strict';
// The VPN's own page (docs/api.md): its switch, where it comes out, and the servers to choose from. It stands on app.js and films.js.

/** An older box does not say it: there the page has the switch, and a config is confirmed on the TV. */
const hasServers = () => !!state?.servers;
