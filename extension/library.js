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

  /* Checks and trims an item from any source (a page, a file, a backup, an older version's list). */
  function clean(d) {
    if (!d || typeof d !== 'object' || !Array.isArray(d.blocks)) return null;
    const blocks = [];
    for (const b of d.blocks) {
      if (blocks.length >= 100000) break;
      if (!b || typeof b.t !== 'string') continue;
      const t = b.t.replace(/[ \t\r\f\v]+/g, ' ').replace(/ ?\n ?/g, '\n').trim().slice(0, 20000);
      if (!t) continue;
      const o = { t };
      if (b.h === true || b.h === 1 || b.h === 2 || b.h === 3) o.h = b.h === true ? 2 : b.h;
      else if (b.k === 'li' || b.k === 'q' || b.k === 'pre') o.k = b.k;
      blocks.push(o);
    }
    if (!blocks.length) return null;
    const title = str(d.title, 300);
    if (title && blocks.length > 1 && blocks[0].t === title && !Array.isArray(d.ch)) blocks.shift();   // the title, shown above the text anyway
    const ch = (Array.isArray(d.ch) ? d.ch : [])
      .filter(c => c && Number.isInteger(c.i) && c.i >= 0 && c.i < blocks.length)
      .map(c => ({ t: str(c.t, 200) || 'Untitled', i: c.i }))
      .sort((a, b) => a.i - b.i).slice(0, 5000);
    const url = typeof d.url === 'string' && /^https?:\/\//.test(d.url) ? d.url.slice(0, 2000) : '';
    let chars = 0; for (const b of blocks) chars += b.t.length;
    return {
      id: typeof d.id === 'string' && /^[\w-]{1,40}$/.test(d.id) ? d.id : newId(),
      title: title || blocks[0].t.slice(0, 80),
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
      blocks,
      ch,
    };
  }
  const META = d => { const m = { ...d }; delete m.blocks; delete m.ch; return m };

  async function list() {
    const d = await db();
    return (await req(d.transaction('meta').objectStore('meta').getAll())).sort((a, b) => Math.max(b.opened, b.added) - Math.max(a.opened, a.added));
  }
  async function get(id) {
    const d = await db(), t = d.transaction(['meta', 'text']);
    const [m, x] = await Promise.all([req(t.objectStore('meta').get(id)), req(t.objectStore('text').get(id))]);
    return m && x ? { ...m, blocks: x.blocks, ch: x.ch } : null;
  }
  /* Adds an item (already cleaned). The same web address, or the same file, replaces the older copy but keeps
     its reading position. Returns the stored item's meta. */
  async function add(doc) {
    const all = await list();
    const old = all.find(m => (doc.url && m.url === doc.url) || (doc.file && m.file === doc.file && m.chars === doc.chars));
    if (old) { doc.id = old.id; doc.added = old.added; doc.opened = old.opened; if (old.pos < doc.n) doc.pos = Math.max(doc.pos, old.pos); }
    const d = await db(), t = d.transaction(['meta', 'text'], 'readwrite');
    t.objectStore('meta').put(META(doc));
    t.objectStore('text').put({ id: doc.id, blocks: doc.blocks, ch: doc.ch });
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
  globalThis.MRSLib = { clean, langOf, list, get, add, update, remove };
})();
