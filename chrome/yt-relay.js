/* Multilingual Reading System for Chrome: passes the caption file kept by yt-hook.js to the service worker. */
window.addEventListener('message', e => {
  const d = e.data;
  if (e.source !== window || !d || d.__mrsCaps !== 1 || typeof d.v !== 'string' || typeof d.raw !== 'string') return;
  chrome.runtime.sendMessage({ type: 'capsSeen', v: d.v, lang: String(d.lang || ''), raw: d.raw.slice(0, 5e6) }).catch(() => {});
});
