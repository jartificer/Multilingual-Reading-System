/* Multilingual Reading System: "Add to reading list". Injected into the current tab (after
   lib/readability/Readability.js and blocks.js) when you ask for it, through activeTab. Reads the article text from
   a copy of the page (Mozilla's Readability, the same code as Firefox's Reader View) and returns it as plain blocks.
   If text is selected, only the selection is saved. The page itself is not changed. */
(() => {
  const B = globalThis.__mrsBlocks;
  const meta = n => { const m = document.querySelector(`meta[property="${n}"],meta[name="${n}"]`); return (m && m.content) || '' };
  const out = { url: location.href, title: meta('og:title') || document.title || location.href, author: meta('author'), lang: document.documentElement.lang || '', blocks: [] };
  const OURS = 'pr-ui,pr-at,pr-tr,pr-tl,pr-captr,pr-play,rt,rp';   // reading mode's own additions

  const sel = getSelection();
  if (sel && !sel.isCollapsed && sel.toString().trim().length > 30) {
    const box = document.createElement('div');
    for (let i = 0; i < sel.rangeCount; i++) box.append(sel.getRangeAt(i).cloneContents());
    out.blocks = B(box);
    out.part = true;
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
  return out;
})();
