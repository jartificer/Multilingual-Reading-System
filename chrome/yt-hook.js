/* Multilingual Reading System for Chrome: runs in YouTube's own page (MAIN world) from document start.
   YouTube's caption files now only answer the player's own request (its tokens can't be reused), so this keeps a copy
   of what the player receives for /api/timedtext and hands it to yt-relay.js. It reads nothing else. */
(() => {
  const TT = /^https:\/\/(www\.|m\.)?youtube\.com\/api\/timedtext\?/;
  const give = (url, raw) => {
    try {
      const u = new URL(url, location.href), v = u.searchParams.get('v');
      if (!v || !/^[\w-]{11}$/.test(v) || typeof raw !== 'string' || !raw.trim()) return;
      window.postMessage({ __mrsCaps: 1, v, lang: (u.searchParams.get('lang') || '').slice(0, 20), raw: raw.slice(0, 5e6) }, location.origin);
    } catch (_) {}
  };
  const abs = u => { try { return new URL(String(u && u.url || u), location.href).href } catch (_) { return '' } };
  const F = window.fetch;
  window.fetch = function (input, init) {
    const p = F.apply(this, arguments), url = abs(input);
    if (TT.test(url)) p.then(r => r.clone().text()).then(t => give(url, t)).catch(() => {});
    return p;
  };
  const open = XMLHttpRequest.prototype.open;
  XMLHttpRequest.prototype.open = function (m, url) {
    const u = abs(url);
    if (TT.test(u)) this.addEventListener('load', () => {
      try { if (this.status === 200) give(u, typeof this.response === 'string' ? this.response : this.responseType === '' || this.responseType === 'text' ? this.responseText : '') } catch (_) {}
    });
    return open.apply(this, arguments);
  };
})();
