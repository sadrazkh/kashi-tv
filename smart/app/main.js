// Kashi begins here, once every part is there.
(function (K) {
  'use strict';
  document.addEventListener('keydown', function (e) {
    // a keyboard that is plugged in writes; its arrows, Enter and Back are the remote's
    if (K.ui.field() && !e.ctrlKey && !e.altKey && !e.metaKey && (e.key === 'Backspace' || (e.key && e.key.length === 1))) { K.ui.type(e.key === 'Backspace' ? '\b' : e.key); return e.preventDefault(); }
    var name = K.platform.keyOf(e);
    if (name && K.ui.key(name)) e.preventDefault();
  });
  function begin() { K.ui.start(); K.away.start(); }
  // a remote whose extra keys were refused still has its arrows
  K.platform.ready().then(begin, begin);
})(window.Kashi = window.Kashi || {});
