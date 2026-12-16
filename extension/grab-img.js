/* Multilingual Reading System: the images of an article being added to the reading list (only when "Import
   images" is on). Injected after grab.js, in the same tab. Downloads each image the article shows, the way the page
   itself could (same site, or sites that allow it), preferring the copy the browser already has. Images from other
   sites that don't allow this are left out; the extension has no permission to fetch them, and the saved article
   never loads anything from the web later. Returns { src: data URL }. */
(async () => {
  const g = globalThis.__mrsGrab; delete globalThis.__mrsGrab;
  const out = {};
  if (!g) return out;
  const srcs = [...new Set(g.blocks.filter(b => b.k === 'img' && b.src).map(b => b.src))].slice(0, 300);
  const MAX = 15 * 2 ** 20;
  let total = 0;
  const one = async src => {
    try {
      if (src.startsWith('data:')) { if (src.length < MAX * 1.4) out[src] = src; return }
      const ctl = new AbortController(), t = setTimeout(() => ctl.abort(), 20000);
      const r = await fetch(src, { cache: 'force-cache', credentials: 'same-origin', signal: ctl.signal, referrerPolicy: 'strict-origin-when-cross-origin' });
      clearTimeout(t);
      if (!r.ok || !/^image\//.test(r.headers.get('content-type') || 'image/')) return;
      const b = await r.blob();
      if (b.size > MAX || total + b.size > 60 * 2 ** 20) return;
      total += b.size;
      out[src] = await new Promise((ok, no) => { const fr = new FileReader(); fr.onload = () => ok(fr.result); fr.onerror = no; fr.readAsDataURL(b) });
    } catch (e) { /* left out */ }
  };
  for (let i = 0; i < srcs.length; i += 6) await Promise.all(srcs.slice(i, i + 6).map(one));
  return out;
})();
