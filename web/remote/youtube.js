'use strict';
// YouTube (docs/api.md): what is new on one's channels, and what is looked for; a tap plays it on the TV. It stands on app.js, films.js and live.js.

/** An older box does not say it: there its tile only opens the app on the TV. */
const hasYoutube = () => !!state?.youtube;
