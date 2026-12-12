'use strict';
/* Multilingual Reading System for Chrome: offscreen document.
   Hosts the shared background services (bg-engine.js, bg-core.js). Only messages forwarded by the
   service worker (marked __off) are answered here. */

/* bg-core.js asks for language detection through this; chrome.i18n is not available in offscreen documents. */
globalThis.__mrsX = {
  i18n: { detectLanguage: text => chrome.runtime.sendMessage({ type: '__detect', text }).then(r => (r && r.v) || { languages: [] }) }
};

chrome.runtime.onMessage.addListener((m, sender, reply) => {
  if (!m || !m.__off || sender.id !== chrome.runtime.id) return;
  Promise.resolve().then(() => handle(m))
    .then(v => reply({ v: v === undefined ? null : v }), e => reply({ e: String((e && e.message) || e) }));
  return true;
});
