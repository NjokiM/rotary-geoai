/* App bootstrap: wire modules together and start. */
'use strict';
/* app.js loads last; core.js and routes.js and ui.js define globals already. */

// validate baked data arrived
(function () {
  if (typeof D === 'undefined' || typeof L === 'undefined') {
    document.body.insertAdjacentHTML('afterbegin',
      '<div style="position:fixed;inset:0;display:flex;align-items:center;justify-content:center;background:#0e1420;color:#e9eef6;font-family:system-ui;z-index:99">Data files missing — run <code style="margin:0 8px">python3 src/bake.py</code></div>');
    return;
  }
  buildLensList();
  buildLegend();
  resize();
  applyHash();
})();
