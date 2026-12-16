/* Multilingual Reading System: turns HTML into the plain blocks the reading list stores.
   A block is { t: text, h: 1-3 for headings, k: 'li' | 'q' (quote) | 'pre' }. Line breaks inside a block are kept
   as "\n". No markup or links are kept, so a saved article or book can't carry scripts or styles.
   With opt.img (a function that gets an <img>, or an SVG <image>, and returns where to load it from, or null),
   images become blocks { k: 'img', src, t: alt text }; the caller loads them and keeps only real images.
   Used in pages (with grab.js, for "Add to reading list") and on the reading-list page (file imports). */
(() => {
  if (globalThis.__mrsBlocks) return;
  const SKIP = new Set(['SCRIPT', 'STYLE', 'NOSCRIPT', 'TEMPLATE', 'SVG', 'MATH', 'RT', 'RP', 'IFRAME', 'OBJECT', 'EMBED', 'VIDEO', 'AUDIO', 'CANVAS', 'BUTTON', 'SELECT', 'TEXTAREA', 'INPUT', 'FORM', 'HEAD', 'TITLE',
    'PR-UI', 'PR-AT', 'PR-TR', 'PR-TL', 'PR-CAPTR', 'PR-PLAY']);   // PR-*: reading mode's own additions
  const BLOCK = new Set(['P', 'DIV', 'SECTION', 'ARTICLE', 'MAIN', 'HEADER', 'FOOTER', 'ASIDE', 'NAV', 'H1', 'H2', 'H3', 'H4', 'H5', 'H6', 'LI', 'UL', 'OL', 'DL', 'DT', 'DD',
    'BLOCKQUOTE', 'PRE', 'TABLE', 'THEAD', 'TBODY', 'TFOOT', 'TR', 'TD', 'TH', 'CAPTION', 'FIGURE', 'FIGCAPTION', 'HR', 'ADDRESS', 'BODY', 'CENTER', 'DETAILS', 'SUMMARY', 'HGROUP', 'FIELDSET', 'LEGEND']);
  const MAX = 100000;
  function blocks(root, opt) {
    const out = [], skipSel = opt && opt.skip;
    let buf = '', kind = null;
    const flush = () => {
      let t = buf.replace(/[ \t\r\f\v ]+/g, ' ').replace(/ ?\n ?/g, '\n').replace(/\n{2,}/g, '\n').trim();
      buf = '';
      if (!t || !/[\p{L}\p{N}]/u.test(t) || out.length >= MAX) return;
      if (t.length > 20000) t = t.slice(0, 20000);
      const b = { t };
      if (kind) Object.assign(b, kind);
      out.push(b);
    };
    const walk = (n, k) => {
      for (let c = n.firstChild; c; c = c.nextSibling) {
        if (c.nodeType === 3) { buf += c.data.replace(/[ \t\n\r\f]+/g, ' '); continue }   // source line breaks are spaces
        if (c.nodeType !== 1) continue;
        const tag = (c.localName || '').toUpperCase();
        if ((SKIP.has(tag) && !(tag === 'SVG' && opt && opt.img)) || (skipSel && c.matches && c.matches(skipSel)) || c.hidden || (c.getAttribute && c.getAttribute('aria-hidden') === 'true' && tag !== 'BODY')) continue;
        /* EPUB page-number markers and footnote reference numbers are not part of the text */
        const et = c.getAttribute ? (c.getAttribute('epub:type') || '') + ' ' + (c.getAttribute('role') || '') : '';
        if (/pagebreak/.test(et) || (/noteref/.test(et) && (tag === 'A' || tag === 'SUP'))) continue;
        if (opt && opt.notes === false && /(foot|end|rear)notes?\b/.test(et) && tag !== 'BODY') continue;   // books: the footnotes themselves
        if (tag === 'BR') { buf += '\n'; continue }
        if (opt && opt.img && (tag === 'IMG' || tag === 'SVG')) {   // an SVG counts only as the picture it shows (book covers)
          const el = tag === 'IMG' ? c : [...c.getElementsByTagName('*')].find(e => e.localName === 'image');
          const src = el && opt.img(el);
          if (src && out.length < MAX) { flush(); out.push({ k: 'img', src, t: ((el.getAttribute('alt') || el.getAttribute('title') || '').replace(/\s+/g, ' ').trim()).slice(0, 300) }) }
          continue;
        }
        if (tag === 'PR-AG') { const b = c.querySelector(':scope > pr-ab'); if (b) walk(b, k); continue }   // reading mode's word wrapper
        if (tag === 'MBP:PAGEBREAK') { flush(); walk(c, k); continue }   // Kindle page break (the HTML parser puts what follows inside it)
        if (!BLOCK.has(tag)) { walk(c, k); continue }
        flush();
        let nk = k;
        const h = /^H(\d)$/.exec(tag);
        if (h) nk = { h: Math.min(3, +h[1]) };
        else if (tag === 'LI' || tag === 'DT' || tag === 'DD') nk = k && k.q ? k : { k: 'li' };
        else if (tag === 'BLOCKQUOTE') nk = { k: 'q' };
        else if (tag === 'PRE') nk = { k: 'pre' };
        const prev = kind; kind = nk;
        if (tag === 'PRE') { buf += c.textContent; flush() } else walk(c, nk);
        flush(); kind = prev;
      }
    };
    walk(root, null); flush();
    return out;
  }
  globalThis.__mrsBlocks = blocks;
})();
