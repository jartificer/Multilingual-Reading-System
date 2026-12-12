/* Multilingual Reading System for Chrome: gives the code shared with the Firefox version the `browser`
   object it expects (as globalThis.__mrsX). Loaded before overlay.js and content.js in pages, and before
   app.js on the settings and practice page. Replies from the service worker arrive as { v } or { e } and are unwrapped
   here, so a failure rejects the promise just as it does in Firefox. */
(() => {
  if (globalThis.__mrsX) return;
  const C = globalThis.chrome;
  const unwrap = r => {
    if (r && typeof r === 'object' && 'e' in r) throw Error(r.e);
    return r && typeof r === 'object' && 'v' in r ? r.v : r;
  };
  const runtime = new Proxy(C.runtime, {
    get(t, k) {
      if (k === 'sendMessage') return m => C.runtime.sendMessage(m).then(unwrap);
      const v = t[k];
      return typeof v === 'function' ? v.bind(t) : v;
    }
  });
  globalThis.__mrsX = new Proxy(C, { get: (t, k) => (k === 'runtime' ? runtime : t[k]) });
  globalThis.__mrsApp = 'multilingual-reading-system';   // label written into progress backups
})();
