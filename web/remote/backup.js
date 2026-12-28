'use strict';
// The box's backup (docs/api.md): one locked file on the phone, and a box made of it. It stands on app.js and carry.js.

const hasBackup = () => !!state?.backup;
