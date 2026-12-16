/* Multilingual Reading System: the reading list, kept in this browser's IndexedDB ("pr-lib").
   Store "meta" holds one small record per item (title, source, language, reading position), so the list opens fast;
   store "text" holds the blocks and chapters. Shared by the reading-list page (app.html), the reader (reader.html)
   and the background (which saves web articles). */
(() => {
  if (globalThis.MRSLib) return;
  let dbp = null;
  const db = () => dbp || (dbp = new Promise((ok, no) => {
    const r = indexedDB.open('pr-lib', 1);
    r.onupgradeneeded = () => { const d = r.result; d.createObjectStore('meta', { keyPath: 'id' }); d.createObjectStore('text', { keyPath: 'id' }) };
    r.onsuccess = () => ok(r.result);
    r.onerror = () => { dbp = null; no(r.error) };
  }));
  const req = r => new Promise((ok, no) => { r.onsuccess = () => ok(r.result); r.onerror = () => no(r.error) });
  const done = t => new Promise((ok, no) => { t.oncomplete = () => ok(); t.onerror = t.onabort = () => no(t.error || Error('storage error')) });

  const str = (v, n) => (typeof v === 'string' ? v.replace(/\s+/g, ' ').trim().slice(0, n) : '');
  const num = v => (typeof v === 'number' && isFinite(v) ? v : 0);
  /* language codes as reading mode uses them: 'fr', 'zh', 'zh-TW' ('fr-CA' → 'fr', 'zh-Hant' → 'zh-TW') */
  const langOf = c => {
    c = typeof c === 'string' ? c.trim().replace('_', '-').toLowerCase() : '';
    if (/^zh-(tw|hk|mo|hant)/.test(c)) return 'zh-TW';
    if (c === 'mni-mtei') return 'mni-Mtei';
    c = c.split('-')[0];
    return c === 'iw' ? 'he' : c === 'in' ? 'id' : c === 'nb' || c === 'nn' ? 'no' : /^[a-z]{2,3}$/.test(c) && c !== 'und' ? c : '';
  };
  const FMTS = new Set(['web', 'html', 'txt', 'md', 'epub', 'pdf', 'docx', 'odt', 'fb2', 'rtf', 'mobi', 'text']);
  const newId = () => 'd' + Date.now().toString(36) + Math.random().toString(36).slice(2, 8);

  /* ---------- images ----------
     Kept as Blobs inside the item, so reading it later never contacts the site it came from. Only real images are
     kept (checked by their first bytes and by decoding them); icons and tracking pixels (under 48 px) are dropped;
     big ones are scaled down to 1600 px, which also drops their metadata. */
  const MAX_IMG_IN = 15 * 2 ** 20, MAX_IMGS = 300, MAX_ITEM_IMG = 40 * 2 ** 20, MIN_SIDE = 48, MAX_SIDE = 1600;
  const IMG_TYPES = new Set(['image/jpeg', 'image/png', 'image/gif', 'image/webp', 'image/avif', 'image/bmp']);
  const asc = (u, a, b) => String.fromCharCode(...u.subarray(a, b));
  function sniff(u) {
    if (u[0] === 0xff && u[1] === 0xd8 && u[2] === 0xff) return 'image/jpeg';
    if (u[0] === 0x89 && asc(u, 1, 4) === 'PNG') return 'image/png';
    if (asc(u, 0, 4) === 'GIF8') return 'image/gif';
    if (asc(u, 0, 4) === 'RIFF' && asc(u, 8, 12) === 'WEBP') return 'image/webp';
    if (asc(u, 4, 8) === 'ftyp' && /^avi[fs]$/.test(asc(u, 8, 12))) return 'image/avif';
    if (asc(u, 0, 2) === 'BM') return 'image/bmp';
    return '';
  }
  async function prepImage(data) {
    const u = data instanceof Blob ? new Uint8Array(await data.arrayBuffer()) : data instanceof Uint8Array ? data : data instanceof ArrayBuffer ? new Uint8Array(data) : null;
    if (!u || u.length < 16 || u.length > MAX_IMG_IN) return null;
    const type = sniff(u);
    if (!type) return null;
    let blob = new Blob([u], { type }), bmp;
    try { bmp = await createImageBitmap(blob) } catch (e) { return null }   // not a picture the browser can show
    try {
      const w = bmp.width, h = bmp.height;
      if (w < MIN_SIDE || h < MIN_SIDE) return null;
      if (type === 'image/gif') return u.length <= 5 * 2 ** 20 ? blob : null;   // keeps its animation
      const scale = Math.min(1, MAX_SIDE / Math.max(w, h));
      if ((scale < 1 || u.length > 400 * 1024) && typeof OffscreenCanvas === 'function') {
        const cw = Math.max(1, Math.round(w * scale)), chh = Math.max(1, Math.round(h * scale)), cv = new OffscreenCanvas(cw, chh);
        cv.getContext('2d').drawImage(bmp, 0, 0, cw, chh);
        let out = await cv.convertToBlob({ type: 'image/webp', quality: 0.85 });
        if (out.type !== 'image/webp') out = type === 'image/jpeg' ? await cv.convertToBlob({ type: 'image/jpeg', quality: 0.85 }) : null;
        if (out && out.size < blob.size) blob = out;
      }
      return blob;
    } finally { if (bmp.close) bmp.close() }
  }
  /* Turns { k: 'img', src } blocks (from blocks.js) into { k: 'img', i } with the image in doc.imgs[i].
     load(src) gives the image's bytes (or null). Images that can't be loaded are left out. */
  async function attachImages(doc, load) {
    const imgs = [], seen = new Map(), out = [], map = [];
    let total = 0;
    for (const b of doc.blocks) {
      map.push(out.length);
      if (!b || b.k !== 'img') { out.push(b); continue }
      let i = seen.has(b.src) ? seen.get(b.src) : -1;
      if (!seen.has(b.src)) {
        if (b.src && imgs.length < MAX_IMGS && total < MAX_ITEM_IMG) {
          let blob = null;
          try { const d = await load(b.src); blob = d ? await prepImage(d) : null } catch (e) { /* left out */ }
          if (blob && total + blob.size <= MAX_ITEM_IMG) { i = imgs.length; imgs.push(blob); total += blob.size }
        }
        seen.set(b.src, i);
      }
      if (i >= 0) out.push({ k: 'img', i, t: b.t || '' });
    }
    map.push(out.length);
    if (Array.isArray(doc.ch)) doc.ch = doc.ch.map(c => ({ ...c, i: map[Math.min(c.i, map.length - 1)] })).filter(c => c.i < out.length);
    doc.blocks = out;
    doc.imgs = imgs;
    return { found: seen.size, kept: imgs.length };
  }
  /* blocks with an image source but no image loader: just drop them (images switched off) */
  const dropImages = doc => attachImages(doc, () => null);
  const b64ToBytes = s => { const m = /^data:[\w/+.-]*;base64,([A-Za-z0-9+/=]+)$/.exec(s || ''); if (!m) return null; const bin = atob(m[1]), u = new Uint8Array(bin.length); for (let i = 0; i < bin.length; i++) u[i] = bin.charCodeAt(i); return u };
  const blobToData = b => new Promise((ok, no) => { const r = new FileReader(); r.onload = () => ok(r.result); r.onerror = () => no(r.error); r.readAsDataURL(b) });

  /* Checks and trims an item from any source (a page, a file, a backup, an older version's list). */
  function clean(d) {
    if (!d || typeof d !== 'object' || !Array.isArray(d.blocks)) return null;
    const blocks = [];
    const imgs = (Array.isArray(d.imgs) ? d.imgs : []).slice(0, MAX_IMGS).map(x => (x instanceof Blob && IMG_TYPES.has(x.type) && x.size <= MAX_IMG_IN ? x : null));
    for (const b of d.blocks) {
      if (blocks.length >= 100000) break;
      if (b && b.k === 'img') {   // an image block: keep it only if its image is there
        if (Number.isInteger(b.i) && imgs[b.i]) blocks.push({ k: 'img', i: b.i, t: typeof b.t === 'string' ? b.t.replace(/\s+/g, ' ').trim().slice(0, 300) : '' });
        continue;
      }
      if (!b || typeof b.t !== 'string') continue;
      const t = b.t.replace(/[ \t\r\f\v]+/g, ' ').replace(/ ?\n ?/g, '\n').trim().slice(0, 20000);
      if (!t) continue;
      const o = { t };
      if (b.h === true || b.h === 1 || b.h === 2 || b.h === 3) o.h = b.h === true ? 2 : b.h;
      else if (b.k === 'li' || b.k === 'q' || b.k === 'pre') o.k = b.k;
      blocks.push(o);
    }
    if (!blocks.some(b => b.k !== 'img')) return null;
    const title = str(d.title, 300);
    if (title && blocks.length > 1 && blocks[0].t === title && !Array.isArray(d.ch)) blocks.shift();   // the title, shown above the text anyway
    const ch = (Array.isArray(d.ch) ? d.ch : [])
      .filter(c => c && Number.isInteger(c.i) && c.i >= 0 && c.i < blocks.length)
      .map(c => ({ t: str(c.t, 200) || 'Untitled', i: c.i }))
      .sort((a, b) => a.i - b.i).slice(0, 5000);
    const url = typeof d.url === 'string' && /^https?:\/\//.test(d.url) ? d.url.slice(0, 2000) : '';
    let chars = 0; for (const b of blocks) chars += b.t.length;
    const used = imgs.map((x, i) => x && blocks.some(b => b.k === 'img' && b.i === i) ? x : null);
    return {
      id: typeof d.id === 'string' && /^[\w-]{1,40}$/.test(d.id) ? d.id : newId(),
      title: title || (blocks.find(b => b.k !== 'img') || { t: '' }).t.slice(0, 80),
      author: str(d.author, 200),
      fmt: FMTS.has(d.fmt) ? d.fmt : url ? 'web' : 'text',
      url,
      file: str(d.file, 300),
      lang: langOf(d.lang),
      added: num(d.added) || Date.now(),
      opened: num(d.opened),
      pos: Math.min(Math.max(0, Math.floor(num(d.pos))), blocks.length - 1),
      n: blocks.length,
      chars,
      imgN: used.filter(Boolean).length,
      blocks,
      ch,
      imgs: used,
    };
  }
  const META = d => { const m = { ...d }; delete m.blocks; delete m.ch; delete m.imgs; return m };

  async function list() {
    const d = await db();
    return (await req(d.transaction('meta').objectStore('meta').getAll())).sort((a, b) => Math.max(b.opened, b.added) - Math.max(a.opened, a.added));
  }
  async function get(id) {
    const d = await db(), t = d.transaction(['meta', 'text']);
    const [m, x] = await Promise.all([req(t.objectStore('meta').get(id)), req(t.objectStore('text').get(id))]);
    return m && x ? { ...m, blocks: x.blocks, ch: x.ch, imgs: x.imgs || [] } : null;
  }
  /* Adds an item (already cleaned). The same web address, or the same file, replaces the older copy but keeps
     its reading position. Returns the stored item's meta. */
  async function add(doc) {
    const all = await list();
    const old = all.find(m => (doc.url && m.url === doc.url) || (doc.file && m.file === doc.file && m.chars === doc.chars));
    if (old) { doc.id = old.id; doc.added = old.added; doc.opened = old.opened; if (old.pos < doc.n) doc.pos = Math.max(doc.pos, old.pos); }
    const d = await db(), t = d.transaction(['meta', 'text'], 'readwrite');
    t.objectStore('meta').put(META(doc));
    t.objectStore('text').put({ id: doc.id, blocks: doc.blocks, ch: doc.ch, imgs: doc.imgs || [] });
    await done(t);
    return { meta: META(doc), replaced: !!old };
  }
  async function update(id, change) {
    const d = await db(), t = d.transaction('meta', 'readwrite'), s = t.objectStore('meta');
    const m = await req(s.get(id));
    if (m) s.put(Object.assign(m, change));
    await done(t);
    return m;
  }
  async function remove(id) {
    const d = await db(), t = d.transaction(['meta', 'text'], 'readwrite');
    t.objectStore('meta').delete(id); t.objectStore('text').delete(id);
    await done(t);
  }
  /* backups: images travel as data: URLs */
  async function toBackup(d) { return { ...d, imgs: await Promise.all((d.imgs || []).map(b => (b ? blobToData(b) : null))) } }
  async function fromBackup(x) {
    const imgs = [];
    for (const s of Array.isArray(x.imgs) ? x.imgs.slice(0, MAX_IMGS) : []) { const u = typeof s === 'string' ? b64ToBytes(s) : null; imgs.push(u ? await prepImage(u) : null) }
    return { ...x, imgs };
  }
  globalThis.MRSLib = { clean, langOf, dataBytes: b64ToBytes, attachImages, dropImages, prepImage, toBackup, fromBackup, list, get, add, update, remove };
})();
