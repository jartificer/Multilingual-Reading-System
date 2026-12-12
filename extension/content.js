/* Injected on demand into the page when the toolbar button is pressed. The value of the last expression is returned. */
(async () => {
  const X = globalThis.__mrsX || globalThis.browser;
  const YT = new Set(['www.youtube.com', 'm.youtube.com', 'youtube.com']);
  const v0 = YT.has(location.hostname) && location.pathname === '/watch' && new URLSearchParams(location.search).get('v');
  const vid = /^[\w-]{11}$/.test(v0 || '') ? v0 : null;
  if (vid) {
    const out = { kind: 'yt', vid, title: document.title.replace(/ - YouTube$/, '') };
    try {
      // first the caption address the player itself requested (it carries the tokens YouTube now requires); asked
      // from this page, as the player does, YouTube answers it, while the reader page often gets an empty track
      const got = await X.runtime.sendMessage({ type: 'timedRaw', vid }).catch(() => null);
      if (got && typeof got.raw === 'string' && got.raw.trim()) { out.raw = got.raw.slice(0, 5e6); out.lang = String(got.lang || '').slice(0, 20); return out }
      const pu = await X.runtime.sendMessage({ type: 'timed', vid }).catch(() => null);
      if (pu) {
        const u = new URL(pu);
        if (u.protocol === 'https:' && YT.has(u.hostname) && u.pathname === '/api/timedtext') {
          const r = await fetch(u.href, { credentials: 'include' }), raw = r.ok ? await r.text() : '';
          if (raw.trim()) { out.raw = raw.slice(0, 5e6); out.lang = (u.searchParams.get('lang') || '').slice(0, 20); return out }
        }
      }
      const want = ((await X.storage.local.get('sl')).sl || '');
      // read the caption list from YouTube's own HTML (never from page JavaScript objects, which the page controls)
      const h = await (await fetch('https://' + location.hostname + '/watch?v=' + vid, { credentials: 'include' })).text();
      const m = h.match(/"captionTracks":(\[.*?\]),"(?:audioTracks|translationLanguages)/);
      const tracks = m ? JSON.parse(m[1]).filter(t => t && typeof t.baseUrl === 'string' && typeof t.languageCode === 'string') : [];
      if (tracks.length) {
        const pick = (want && want !== 'auto' && (tracks.find(t => t.languageCode === want) || tracks.find(t => t.languageCode.startsWith(want + '-'))))
          || tracks.find(t => t.kind !== 'asr') || tracks[0];
        const base = new URL(pick.baseUrl.replace(/\\u0026/g, '&'), 'https://www.youtube.com');
        if (base.protocol === 'https:' && YT.has(base.hostname) && base.pathname === '/api/timedtext') {
          for (const suffix of ['&fmt=json3', '']) {
            const r = await fetch(base.href + suffix, { credentials: 'include' });
            const raw = r.ok ? await r.text() : '';
            if (raw.trim()) { out.raw = raw.slice(0, 5e6); out.lang = pick.languageCode.slice(0, 20); break; }
          }
        }
      }
    } catch (e) { /* the reader tries other routes */ }
    return out;
  }

  const clean = s => s.replace(/\s+/g, ' ').trim();
  const lang = document.documentElement.lang || '';
  const sel = getSelection();
  if (sel && !sel.isCollapsed && sel.toString().trim().length > 30) {
    const blocks = sel.toString().split(/\n+/).map(clean).filter(t => t.length > 1).map(t => ({ t }));
    return { kind: 'article', doc: { type: 'a', url: location.href, title: document.title, lang, blocks } };
  }
  const d = document.cloneNode(true);
  d.querySelectorAll('script,style,nav,footer,aside,header,form,noscript,figure,iframe,svg').forEach(e => e.remove());
  let c = d.querySelector('article,[role=main],main');
  if (!c) { let best = 0; d.querySelectorAll('div,section').forEach(e => { const n = [...e.children].filter(x => x.tagName === 'P').length; if (n > best) { best = n; c = e; } }); }
  const blocks = [...(c || d.body).querySelectorAll('h1,h2,h3,h4,p,li,blockquote')].filter(e => !e.querySelector('p'))
    .map(e => ({ t: clean(e.textContent), h: /^H/.test(e.tagName) })).filter(x => x.t.length > (x.h ? 1 : 7));
  if (!blocks.length) return { kind: 'url', url: location.href };
  const title = (document.querySelector('meta[property="og:title"]') || {}).content || document.title || location.href;
  return { kind: 'article', doc: { type: 'a', url: location.href, title, lang, blocks } };
})()
