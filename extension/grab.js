/* Multilingual Reading System: "Add to reading list". Injected into the current tab (after
   lib/readability/Readability.js and blocks.js) when you ask for it, through activeTab. Reads the article text from
   a copy of the page (Mozilla's Readability, the same code as Firefox's Reader View) and returns it as plain blocks.
   If text is selected, only the selection is saved. The page itself is not changed. */
(() => {
  /* where an image would be loaded from: the page's own choice from srcset (up to 1600 px wide), else src */
  const imgSrc = el => {
    if (el.localName !== 'img') return null;
    const w = +el.getAttribute('width'), h = +el.getAttribute('height');
    if ((w && w < 48) || (h && h < 48)) return null;   // icons and tracking pixels
    let best = '', bw = 0;
    for (const c of (el.getAttribute('srcset') || el.getAttribute('data-srcset') || '').split(/,\s+/)) {
      const [u, d] = c.trim().split(/\s+/), n = parseFloat(d) || 1, cw = /w$/.test(d || '') ? n : n * 800;
      if (u && (!best || (cw <= 1600 && cw > bw) || (bw > 1600 && cw < bw))) { best = u; bw = cw }
    }
    const raw = best || el.getAttribute('src') || el.getAttribute('data-src') || '';
    try { const u = new URL(raw, document.baseURI); return /^https?:$/.test(u.protocol) || /^data:image\//.test(raw) ? u.href : null } catch (e) { return null }
  };
  const B = root => globalThis.__mrsBlocks(root, { img: imgSrc });
  const meta = n => { const m = document.querySelector(`meta[property="${n}"],meta[name="${n}"]`); return (m && m.content) || '' };
  const out = { url: location.href, title: meta('og:title') || document.title || location.href, author: meta('author'), lang: document.documentElement.lang || '', blocks: [] };
  const OURS = 'pr-ui,pr-at,pr-tr,pr-tl,pr-captr,pr-play,rt,rp';   // reading mode's own additions

  const sel = getSelection();
  if (sel && !sel.isCollapsed && sel.toString().trim().length > 30) {
    const box = document.createElement('div');
    for (let i = 0; i < sel.rangeCount; i++) box.append(sel.getRangeAt(i).cloneContents());
    out.blocks = B(box);
    out.part = true;
    globalThis.__mrsGrab = out;
    return out;
  }
  try {
    const d = document.cloneNode(true);
    d.querySelectorAll(OURS).forEach(e => e.remove());
    const a = new Readability(d, { charThreshold: 300 }).parse();
    if (a && a.content) {
      const doc = new DOMParser().parseFromString(a.content, 'text/html');
      out.blocks = B(doc.body);
      if (a.title) out.title = a.title;
      if (a.byline) out.author = a.byline;
      if (a.lang) out.lang = a.lang;
    }
  } catch (e) { /* fall back below */ }
  if (out.blocks.length < 2) {   // pages Readability doesn't recognise as an article: the main part of the page
    const d = document.cloneNode(true);
    d.querySelectorAll(OURS + ',nav,footer,aside,header,form,[role=navigation],[aria-hidden=true]').forEach(e => e.remove());
    const main = d.querySelector('article,[role=main],main') || d.body;
    const bl = main ? B(main) : [];
    if (bl.length > out.blocks.length) out.blocks = bl;
  }
  globalThis.__mrsGrab = out;   // grab-img.js reads the image addresses from here
  return out;
})();
