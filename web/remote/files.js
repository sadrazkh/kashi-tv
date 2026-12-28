'use strict';
// The files of the box and its flashes (docs/api.md): put in order, sent, fetched, thrown away and brought back. It stands on app.js, films.js and carry.js.

/** An older box does not say it: there the films' page has all there is. */
const hasFiles = () => !!state?.files;
