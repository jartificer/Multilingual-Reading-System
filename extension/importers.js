/* Multilingual Reading System: reads local files for the reading list. Everything happens in this page:
   the file you pick is read here and nothing is uploaded. Each reader returns
   { title, author, lang, fmt, blocks: [{ t, h?, k? }], ch: [{ t, i }] } (see blocks.js); chapters point at a block.
   Formats: EPUB, PDF, DOCX, ODT, FB2, RTF, MOBI/AZW3 (without DRM), HTML, Markdown and plain text. */
(() => {
'use strict';
const B = (...a) => globalThis.__mrsBlocks(...a);
let IMG = false;   // "Import images" for the file being read
const hrefOf = el => { for (const a of el.attributes) if (a.localName === 'href' || a.localName === 'src') return a.value; return '' };
const dataImg = h => (/^data:image\//i.test(h) ? h : null);
const X = globalThis.__mrsX || globalThis.browser || globalThis.chrome;

/* ---------- text decoding ---------- */
function decode(buf, hint) {
  const u = new Uint8Array(buf);
  if (u[0] === 0xef && u[1] === 0xbb && u[2] === 0xbf) return new TextDecoder('utf-8').decode(u.subarray(3));
  if (u[0] === 0xff && u[1] === 0xfe) return new TextDecoder('utf-16le').decode(u.subarray(2));
  if (u[0] === 0xfe && u[1] === 0xff) return new TextDecoder('utf-16be').decode(u.subarray(2));
  if (hint) try { return new TextDecoder(hint).decode(u) } catch (e) { /* unknown label */ }
  try { return new TextDecoder('utf-8', { fatal: true }).decode(u) } catch (e) { /* not UTF-8 */ }
  /* an older single-byte or multi-byte encoding: pick the one that decodes with the fewest odd characters */
  let best = null, bestBad = Infinity;
  for (const enc of ['windows-1252', 'windows-1251', 'shift_jis', 'gb18030', 'euc-kr', 'big5', 'iso-8859-2']) {
    let t; try { t = new TextDecoder(enc).decode(u.subarray(0, 200000)) } catch (e) { continue }
    const bad = (t.match(/[�\u0080-\u009f]/g) || []).length + (enc === 'windows-1252' ? (t.match(/[ÃÐÑ][\u0080-¿]/g) || []).length : 0);
    if (bad < bestBad) { best = enc; bestBad = bad }
  }
  return new TextDecoder(best || 'windows-1252').decode(u);
}
const charsetOf = buf => {
  const head = new TextDecoder('latin1').decode(new Uint8Array(buf).subarray(0, 4000));
  return (head.match(/<meta[^>]+charset=["']?([\w-]+)/i) || head.match(/<\?xml[^>]+encoding=["']([\w-]+)/i) || [])[1];
};

/* ---------- ZIP (EPUB, DOCX, ODT) ---------- */
const MAX_PART = 256 * 2 ** 20;   // largest single file inside a ZIP that is unpacked (256 MB)
async function unzip(buf) {
  const u = new Uint8Array(buf), v = new DataView(buf), files = new Map();
  let e = -1;
  for (let i = u.length - 22; i >= Math.max(0, u.length - 65557); i--) if (v.getUint32(i, true) === 0x06054b50) { e = i; break }
  if (e < 0) throw Error('this file is damaged or is not a ZIP-based file');
  const n = v.getUint16(e + 10, true);
  let p = v.getUint32(e + 16, true);
  for (let k = 0; k < n && p + 46 <= u.length && v.getUint32(p, true) === 0x02014b50; k++) {
    const method = v.getUint16(p + 10, true), csize = v.getUint32(p + 20, true), nl = v.getUint16(p + 28, true),
      xl = v.getUint16(p + 30, true), cl = v.getUint16(p + 32, true), lo = v.getUint32(p + 42, true), flags = v.getUint16(p + 8, true);
    const name = new TextDecoder(flags & 0x800 ? 'utf-8' : 'utf-8').decode(u.subarray(p + 46, p + 46 + nl));
    files.set(name, { method, csize, usize: v.getUint32(p + 24, true), lo, enc: flags & 1 });
    p += 46 + nl + xl + cl;
  }
  const read = async name => {
    let f = files.get(name);
    if (!f) try { f = files.get(decodeURIComponent(name)) } catch (e) { /* not %-encoded */ }
    if (!f) return null;
    if (f.enc) throw Error('this file is encrypted');
    const start = f.lo + 30 + v.getUint16(f.lo + 26, true) + v.getUint16(f.lo + 28, true), data = u.subarray(start, start + f.csize);
    if (f.method === 0) return data;
    if (f.method !== 8) throw Error('unsupported compression in this file');
    /* stop at the size the file claims (and at MAX_PART), so a "ZIP bomb" can't fill the memory */
    const limit = Math.min(f.usize || MAX_PART, MAX_PART), parts = [];
    let got = 0;
    const rd = new Blob([data]).stream().pipeThrough(new DecompressionStream('deflate-raw')).getReader();
    for (;;) {
      const { done, value } = await rd.read();
      if (done) break;
      got += value.length;
      if (got > limit) { rd.cancel().catch(() => {}); throw Error('a part of this file is too large or damaged') }
      parts.push(value);
    }
    const out = new Uint8Array(got);
    let o = 0; for (const x of parts) { out.set(x, o); o += x.length }
    return out;
  };
  const text = async name => { const b = await read(name); return b && decode(b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength)) };
  return { files, read, text };
}
const xml = (s, type) => {
  const d = new DOMParser().parseFromString(s, type || 'application/xml');
  return d.getElementsByTagName('parsererror').length ? null : d;
};
const byName = (root, name) => [...root.getElementsByTagName('*')].filter(e => e.localName === name);
const first = (root, name) => byName(root, name)[0] || null;
const resolve = (base, href) => {
  const parts = (base.replace(/[^/]*$/, '') + href.split('#')[0]).split('/'), out = [];
  for (const p of parts) { if (p === '..') out.pop(); else if (p !== '.' && p !== '') out.push(p) }
  return out.join('/');
};

/* ---------- EPUB ---------- */
async function epub(buf) {
  const z = await unzip(buf);
  const cont = xml(await z.text('META-INF/container.xml') || '');
  const opfPath = cont && (first(cont, 'rootfile') || {}).getAttribute && first(cont, 'rootfile').getAttribute('full-path');
  if (!opfPath) throw Error('this EPUB has no package file');
  const opf = xml(await z.text(opfPath) || '');
  if (!opf) throw Error('this EPUB\'s package file cannot be read');
  const meta = n => { const e = first(opf, n); return e ? e.textContent.trim() : '' };
  const items = new Map();
  for (const it of byName(opf, 'item')) items.set(it.getAttribute('id'), { href: resolve(opfPath, it.getAttribute('href') || ''), type: it.getAttribute('media-type') || '', props: it.getAttribute('properties') || '' });
  const spine = first(opf, 'spine');
  const order = byName(opf, 'itemref').filter(r => r.getAttribute('linear') !== 'no').map(r => items.get(r.getAttribute('idref'))).filter(Boolean);

  /* chapter names from the table of contents: EPUB 3 nav document, else EPUB 2 NCX */
  const names = new Map();
  const navItem = [...items.values()].find(i => /\bnav\b/.test(i.props));
  if (navItem) {
    const nd = xml(await z.text(navItem.href) || '', 'application/xhtml+xml') || new DOMParser().parseFromString(await z.text(navItem.href) || '', 'text/html');
    const toc = byName(nd, 'nav').find(n => /toc/.test(n.getAttribute('epub:type') || '')) || first(nd, 'nav');
    if (toc) for (const a of byName(toc, 'a')) { const h = resolve(navItem.href, a.getAttribute('href') || ''); if (h && !names.has(h)) names.set(h, a.textContent.replace(/\s+/g, ' ').trim()) }
  }
  const ncxItem = items.get(spine && spine.getAttribute('toc')) || [...items.values()].find(i => i.type === 'application/x-dtbncx+xml');
  if (!names.size && ncxItem) {
    const nd = xml(await z.text(ncxItem.href) || '');
    if (nd) for (const np of byName(nd, 'navPoint')) {
      const c = first(np, 'content'), l = first(np, 'text');
      const h = c && resolve(ncxItem.href, c.getAttribute('src') || '');
      if (h && l && !names.has(h)) names.set(h, l.textContent.replace(/\s+/g, ' ').trim());
    }
  }
  const blocks = [], ch = [];
  for (const it of order) {
    if (blocks.length >= 100000) break;   // the most the reading list keeps
    if (!/html|xml/.test(it.type) && !/\.x?html?$/i.test(it.href)) continue;
    const s = await z.text(it.href); if (!s) continue;
    const d = xml(s, 'application/xhtml+xml') || new DOMParser().parseFromString(s, 'text/html');
    const body = first(d, 'body'); if (!body) continue;
    const bl = B(body, { notes: false, img: IMG ? el => { const h = (el.getAttribute('src') || hrefOf(el) || '').trim(); return dataImg(h) || (h && !/^[a-z][\w+.-]*:/i.test(h) ? resolve(it.href, h) : null) } : null });
    if (!bl.length) continue;
    const name = names.get(it.href) || (bl.find(b => b.h) || {}).t;
    if (name || !ch.length) ch.push({ t: (name || 'Start').slice(0, 200), i: blocks.length });
    for (const b of bl) blocks.push(b);
  }
  return { title: meta('title'), author: meta('creator'), lang: meta('language'), blocks, ch, fmt: 'epub', load: src => (src.startsWith('data:') ? MRSLib.dataBytes(src) : z.read(src)) };
}

/* ---------- DOCX (Word) ---------- */
async function docx(buf) {
  const z = await unzip(buf);
  const d = xml(await z.text('word/document.xml') || '');
  if (!d) throw Error('this Word file has no readable text (is it a .doc file? Save it as .docx first)');
  const core = xml(await z.text('docProps/core.xml') || '<x/>');
  /* style ids → heading level (style names are "heading 1", "Title"… whatever the language of Word) */
  const lvl = new Map(), st = xml(await z.text('word/styles.xml') || '<x/>');
  if (st) for (const s of byName(st, 'style')) {
    const id = s.getAttribute('w:styleId') || '', nm = ((first(s, 'name') || { getAttribute: () => '' }).getAttribute('w:val') || '').toLowerCase();
    const ol = first(s, 'outlineLvl'), m = /^heading (\d)$/.exec(nm);
    if (nm === 'title') lvl.set(id, 1); else if (m) lvl.set(id, +m[1]); else if (ol) lvl.set(id, +ol.getAttribute('w:val') + 1);
  }
  const blocks = [], rels = new Map();
  const rx = IMG && xml(await z.text('word/_rels/document.xml.rels') || '<x/>');
  if (rx) for (const r of byName(rx, 'Relationship')) if (r.getAttribute('TargetMode') !== 'External' && /image/.test(r.getAttribute('Type') || '')) rels.set(r.getAttribute('Id'), resolve('word/', r.getAttribute('Target') || ''));
  const lang = (st && (first(st, 'lang') || { getAttribute: () => '' }).getAttribute('w:val')) || '';
  for (const p of byName(d, 'p')) {
    if (p.parentNode && p.parentNode.localName === 'txbxContent') continue;
    let t = '', alt = '';
    const pics = [];
    const walk = n => {
      for (let c = n.firstChild; c; c = c.nextSibling) {
        if (c.nodeType !== 1) continue;
        const l = c.localName;
        if (l === 't') t += c.textContent;
        else if (l === 'tab') t += ' ';
        else if (l === 'br' || l === 'cr') t += '\n';
        else if (l === 'noBreakHyphen') t += '‑';
        else if (l === 'docPr' && IMG) alt = c.getAttribute('descr') || c.getAttribute('title') || '';   // comes before the picture itself
        else if (l === 'blip' && IMG) { const id = c.getAttribute('r:embed'); if (rels.has(id)) pics.push({ k: 'img', src: rels.get(id), t: alt }); alt = '' }
        else if (l === 'pPr' || l === 'rPr' || l === 'instrText' || l === 'delText' || l === 'footnoteReference' || l === 'endnoteReference' || l === 'p') continue;
        else walk(c);
      }
    };
    walk(p);
    t = t.trim();
    if (!t) { for (const x of pics) blocks.push(x); continue }
    const ps = first(p, 'pStyle'), sid = ps ? ps.getAttribute('w:val') : '', ol = first(p, 'outlineLvl');
    const h = lvl.get(sid) || (ol ? +ol.getAttribute('w:val') + 1 : 0);
    const b = { t };
    if (h && h <= 6 && t.length < 300) b.h = Math.min(3, h); else if (first(p, 'numPr')) b.k = 'li';
    blocks.push(b);
    for (const x of pics) blocks.push(x);
  }
  const cm = n => { const e = core && first(core, n); return e ? e.textContent.trim() : '' };
  return { title: cm('title'), author: cm('creator'), lang: cm('language') || lang, blocks, fmt: 'docx', load: src => z.read(src) };
}

/* ---------- ODT (LibreOffice / OpenDocument) ---------- */
async function odt(buf) {
  const z = await unzip(buf);
  const d = xml(await z.text('content.xml') || '');
  if (!d) throw Error('this OpenDocument file has no readable text');
  const body = first(d, 'text') || d.documentElement, blocks = [];
  const txt = n => {
    let t = '';
    for (let c = n.firstChild; c; c = c.nextSibling) {
      if (c.nodeType === 3) t += c.data;
      else if (c.nodeType === 1) {
        const l = c.localName;
        if (l === 's') t += ' '.repeat(+(c.getAttribute('text:c') || 1));
        else if (l === 'tab') t += ' ';
        else if (l === 'line-break') t += '\n';
        else if (l === 'note' || l === 'annotation' || l === 'bookmark-start' || l === 'tracked-changes') continue;
        else t += txt(c);
      }
    }
    return t;
  };
  const walk = (n, k) => {
    for (let c = n.firstChild; c; c = c.nextSibling) {
      if (c.nodeType !== 1) continue;
      const l = c.localName;
      if (l === 'h' || l === 'p') {
        const t = txt(c).trim();
        const pics = IMG ? byName(c, 'image').map(e => hrefOf(e)).filter(h => h && !/^[a-z][\w+.-]*:/i.test(h)).map(h => ({ k: 'img', src: resolve('', h), t: '' })) : [];
        if (t) {
          const b = { t };
          if (l === 'h') b.h = Math.min(3, +(c.getAttribute('text:outline-level') || 1)); else if (k) b.k = k;
          blocks.push(b);
        }
        for (const x of pics) blocks.push(x);
      } else if (l === 'list-item') walk(c, 'li');
      else if (l !== 'tracked-changes' && l !== 'sequence-decls' && l !== 'variable-decls') walk(c, k);
    }
  };
  walk(body, null);
  const md = xml(await z.text('meta.xml') || '<x/>');
  const mt = n => { const e = md && first(md, n); return e ? e.textContent.trim() : '' };
  return { title: mt('title'), author: mt('initial-creator') || mt('creator'), lang: mt('language'), blocks, fmt: 'odt', load: src => z.read(src) };
}

/* ---------- FB2 (FictionBook) ---------- */
async function fb2(buf, name) {
  if (/\.zip$/i.test(name)) { const z = await unzip(buf); const f = [...z.files.keys()].find(k => /\.fb2$/i.test(k)); if (!f) throw Error('no .fb2 file inside this ZIP'); const b = await z.read(f); buf = b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength) }
  const d = xml(decode(buf, charsetOf(buf)));
  if (!d) throw Error('this FB2 file cannot be read');
  const ti = first(d, 'title-info') || d;
  const g = (root, n) => { const e = root && first(root, n); return e ? e.textContent.replace(/\s+/g, ' ').trim() : '' };
  const au = first(ti, 'author');
  const blocks = [], ch = [];
  const para = (e, extra) => { const t = e.textContent.replace(/\s+/g, ' ').trim(); if (t) blocks.push(Object.assign({ t }, extra)) };
  const walk = (n, depth, k) => {
    for (let c = n.firstChild; c; c = c.nextSibling) {
      if (c.nodeType !== 1) continue;
      const l = c.localName;
      if (l === 'title') {
        const t = c.textContent.replace(/\s+/g, ' ').trim();
        if (t) { if (depth <= 2) ch.push({ t: t.slice(0, 200), i: blocks.length }); blocks.push({ t, h: Math.min(3, Math.max(1, depth)) }) }
      } else if (l === 'section') walk(c, depth + 1, k);
      else if (l === 'p' || l === 'subtitle' || l === 'text-author') para(c, l === 'subtitle' ? { h: 3 } : k ? { k } : null);
      else if (l === 'v') para(c, { k: 'q' });
      else if (l === 'epigraph' || l === 'cite' || l === 'poem' || l === 'stanza') walk(c, depth, 'q');
      else if (l === 'image') { const h = hrefOf(c); if (IMG && h.startsWith('#')) blocks.push({ k: 'img', src: h.slice(1), t: c.getAttribute('title') || c.getAttribute('alt') || '' }) }
      else if (l === 'empty-line' || l === 'binary') continue;
      else walk(c, depth, k);
    }
  };
  const bodies = byName(d, 'body').filter(b => b.getAttribute('name') !== 'notes' && b.getAttribute('name') !== 'comments');
  for (const b of bodies) walk(b, 0, null);
  const bins = new Map();
  if (IMG) for (const b of byName(d, 'binary')) if (/^image\//.test(b.getAttribute('content-type') || '')) bins.set(b.getAttribute('id'), b);
  const load = id => { const b = bins.get(id); return b ? MRSLib.dataBytes('data:image/x;base64,' + b.textContent.replace(/\s+/g, '')) : null };
  return { title: g(ti, 'book-title'), author: au ? [g(au, 'first-name'), g(au, 'last-name')].filter(Boolean).join(' ') : '', lang: g(ti, 'lang'), blocks, ch, fmt: 'fb2', load };
}

/* ---------- RTF ---------- */
function rtf(buf) {
  const s = new TextDecoder('latin1').decode(new Uint8Array(buf));
  if (!/^\{\\rtf/.test(s)) throw Error('this is not an RTF file');
  const SKIPD = new Set(['fonttbl', 'colortbl', 'stylesheet', 'info', 'pict', 'header', 'footer', 'headerl', 'headerr', 'footerl', 'footerr', 'headerf', 'footerf', 'object', 'field', 'fldinst', 'themedata', 'datastore', 'latentstyles', 'listtable', 'listoverridetable', 'rsidtbl', 'generator', 'xmlnstbl', 'mmathPr', 'footnote', 'revtbl', 'pgdsctbl', 'colorschememapping']);
  let cp = 'windows-1252', out = '', bytes = [], uc = 1, skipN = 0;
  const stack = [];
  let skip = false;
  const flushBytes = () => { if (bytes.length) { try { out += new TextDecoder(cp).decode(new Uint8Array(bytes)) } catch (e) { out += new TextDecoder('windows-1252').decode(new Uint8Array(bytes)) } bytes = [] } };
  const put = t => { if (skip) return; if (skipN > 0) { skipN--; return } flushBytes(); out += t };
  for (let i = 0; i < s.length; i++) {
    const c = s[i];
    if (c === '{') { stack.push({ skip, uc }); continue }
    if (c === '}') { flushBytes(); const o = stack.pop(); if (o) { skip = o.skip; uc = o.uc } continue }
    if (c === '\\') {
      const n = s[i + 1];
      if (n === '\'') { const h = parseInt(s.substr(i + 2, 2), 16); i += 3; if (!skip) { if (skipN > 0) skipN--; else bytes.push(h) } continue }
      if (n === '*') { skip = true; i++; continue }
      if (n === '\\' || n === '{' || n === '}') { put(n); i++; continue }
      if (n === '~') { put(' '); i++; continue }
      if (n === '-' || n === '_') { i++; continue }
      if (n === '\n' || n === '\r') { put('\n'); i++; continue }
      const m = /^([a-zA-Z]+)(-?\d+)? ?/.exec(s.slice(i + 1, i + 40));
      if (!m) { i++; continue }
      i += m[0].length;
      const w = m[1], arg = m[2] !== undefined ? +m[2] : null;
      if (SKIPD.has(w)) skip = true;
      else if (w === 'ansicpg' && arg) cp = arg === 65001 ? 'utf-8' : arg === 932 ? 'shift_jis' : arg === 936 ? 'gbk' : arg === 949 ? 'euc-kr' : arg === 950 ? 'big5' : 'windows-' + arg;
      else if (w === 'uc') uc = arg || 0;
      else if (w === 'u') { put(String.fromCharCode(arg < 0 ? arg + 65536 : arg)); skipN = uc }
      else if (w === 'par' || w === 'sect' || w === 'page') put('\n\n');
      else if (w === 'line') put('\n');
      else if (w === 'tab' || w === 'cell') put(' ');
      else if (w === 'row') put('\n\n');
      else if (w === 'emdash') put('—'); else if (w === 'endash') put('–');
      else if (w === 'lquote') put('‘'); else if (w === 'rquote') put('’');
      else if (w === 'ldblquote') put('“'); else if (w === 'rdblquote') put('”');
      else if (w === 'bullet') put('•');
      continue;
    }
    if (c === '\r' || c === '\n') continue;
    if (!skip) { if (skipN > 0) { skipN--; continue } bytes.push(c.charCodeAt(0)) }
  }
  flushBytes();
  return Object.assign(plain(out, true), { fmt: 'rtf' });
}

/* ---------- plain text and Markdown ---------- */
const CHAP_WORD = /^(\S+\s+){0,2}(chapter|chapitre|kapitel|capítulo|capitolo|hoofdstuk|rozdział|kapitola|глава|часть|teil|partie|part|book|buch|livre|libro|akt|act|acte)\b/i;
const CHAP = /^(chapter|chapitre|kapitel|capítulo|capitolo|hoofdstuk|rozdział|kapitola|глава|część|part|partie|teil|libro|book|livre|prologue?|prólogo|epilogue?|epílogo|第[\d一二三四五六七八九十百千〇零]+[章回部篇節话話])\b/i;
const CJK = /[぀-ヿ㐀-鿿가-힯＀-￯]/;
const joinLines = ls => ls.reduce((a, l) => !a ? l : (CJK.test(a.slice(-1)) && CJK.test(l[0]) ? a + l : /[^\s-]-$/.test(a) && /^\p{Ll}/u.test(l) ? a.slice(0, -1) + l : a + ' ' + l), '');
function plain(text, keepLines) {
  text = text.replace(/\r\n?/g, '\n').replace(/\u000c/g, '\n\n');
  const paras = /\n[ \t]*\n/.test(text) ? text.split(/\n[ \t]*\n+/) : text.split('\n');
  const blocks = [], ch = [];
  for (const p of paras) {
    const lines = p.split('\n').map(l => l.trim()).filter(Boolean);
    if (!lines.length) continue;
    /* short lines (poetry, lists, dialogue) keep their line breaks; long hard-wrapped lines are joined */
    const verse = keepLines || (lines.length > 1 && lines.every(l => l.length < 45));
    const t = verse ? lines.join('\n') : joinLines(lines);
    const b = { t };
    if (lines.length === 1 && t.length < 80 && (CHAP.test(t) || CHAP_WORD.test(t) || /^([IVXLC]+|\d{1,3})\.?$/.test(t) || (t === t.toUpperCase() && /\p{Lu}{3}/u.test(t) && !/[.!?,;]$/.test(t)))) { b.h = 2; ch.push({ t, i: blocks.length }) }
    blocks.push(b);
  }
  /* a short first line without a full stop, before the text starts: the title */
  const title = blocks.length > 2 && blocks[0].t.length < 80 && !/[.!?,;:]$/.test(blocks[0].t) && !blocks[0].t.includes('\n') ? blocks[0].t : '';
  return { title, blocks, ch: ch.length > 1 ? ch : [] };
}
function markdown(text) {
  const blocks = [], fm = {};
  text = text.replace(/^\uFEFF?---\r?\n([\s\S]*?)\r?\n(---|\.\.\.)\r?\n/, (m, y) => {   // YAML front matter: title, author, lang
    for (const l of y.split(/\r?\n/)) { const kv = /^(\w+):\s*["']?(.*?)["']?\s*$/.exec(l); if (kv) fm[kv[1].toLowerCase()] = kv[2] }
    return '';
  });
  let fence = false, para = [];
  const inl = s => s.replace(/!\[([^\]]*)\]\([^)]*\)/g, '$1').replace(/\[([^\]]+)\]\([^)]*\)/g, '$1').replace(/<[^>]+>/g, '').replace(/(\*\*|__|\*|_|`|~~)(?=\S)(.+?)(?<=\S)\1/g, '$2');
  const flush = () => { if (para.length) { const t = inl(joinLines(para)).trim(); if (t) blocks.push({ t }) } para = [] };
  for (const raw of text.replace(/\r\n?/g, '\n').split('\n')) {
    const l = raw.trimEnd();
    if (/^\s*(```|~~~)/.test(l)) { flush(); fence = !fence; continue }
    if (fence) { if (l.trim()) blocks.push({ t: l, k: 'pre' }); continue }
    let m;
    if (!l.trim()) { flush(); continue }
    if ((m = /^(#{1,6})\s+(.*?)\s*#*$/.exec(l))) { flush(); blocks.push({ t: inl(m[2]), h: Math.min(3, m[1].length) }); continue }
    if (/^\s*([-*_])(\s*\1){2,}\s*$/.test(l)) { flush(); continue }
    if ((m = /^\s*([-*+]|\d+[.)])\s+(.*)$/.exec(l))) { flush(); blocks.push({ t: inl(m[2]), k: 'li' }); continue }
    if ((m = /^\s*>\s?(.*)$/.exec(l))) { flush(); if (m[1].trim()) blocks.push({ t: inl(m[1]), k: 'q' }); continue }
    if (/^\s*\|.*\|\s*$/.test(l)) { flush(); if (!/^[\s|:-]+$/.test(l)) blocks.push({ t: inl(l.replace(/^\s*\||\|\s*$/g, '').split('|').map(x => x.trim()).join(' · ')) }); continue }
    para.push(l.trim());
  }
  flush();
  const tl = blocks.find(b => b.h === 1);
  return { title: fm.title || (tl ? tl.t : ''), author: fm.author || '', lang: fm.lang || fm.language || '', blocks, fmt: 'md' };
}

/* ---------- HTML ---------- */
function html(buf) {
  const s = decode(buf, charsetOf(buf));
  const d = new DOMParser().parseFromString(s, 'text/html');
  let blocks = [], title = d.title, author = '';
  try {
    const a = new Readability(d.cloneNode(true), { charThreshold: 300 }).parse();
    const full = (d.body && d.body.textContent || '').replace(/\s+/g, ' ').length;
    if (a && a.content && a.textContent && a.textContent.replace(/\s+/g, ' ').length > Math.min(2000, full * 0.4)) {
      blocks = B(new DOMParser().parseFromString(a.content, 'text/html').body, { img: IMG ? el => dataImg(el.getAttribute('src') || '') : null });
      title = a.title || title; author = a.byline || '';
    }
  } catch (e) { /* use the whole page */ }
  if (blocks.length < 2 && d.body) blocks = B(d.body, { img: IMG ? el => dataImg(el.getAttribute('src') || '') : null });
  return { title, author, lang: d.documentElement.lang || '', blocks, fmt: 'html', load: src => MRSLib.dataBytes(src) };
}

/* ---------- MOBI / AZW / AZW3 (Kindle, without DRM) ---------- */
function palmdoc(src) {
  const out = []; let i = 0;
  while (i < src.length) {
    const c = src[i++];
    if (c === 0 || (c >= 9 && c <= 0x7f)) out.push(c);
    else if (c >= 1 && c <= 8) { for (let k = 0; k < c && i < src.length; k++) out.push(src[i++]) }
    else if (c >= 0xc0) out.push(0x20, c ^ 0x80);
    else {   // 0x80-0xbf: copy from the text already decoded
      const x = (c << 8) | src[i++], dist = (x >> 3) & 0x7ff, len = (x & 7) + 3;
      for (let k = 0; k < len; k++) out.push(out[out.length - dist]);
    }
  }
  return out;
}
function trailing(rec, flags) {
  let end = rec.length;
  for (let b = 15; b >= 1; b--) {   // each "extra data" entry stores its size, backwards, at the end
    if (!(flags & (1 << b))) continue;
    let size = 0, shift = 0;
    for (let k = end - 1; k >= Math.max(0, end - 4); k--) { size |= (rec[k] & 0x7f) << shift; shift += 7; if (rec[k] & 0x80) break }
    end -= Math.min(size, end);
  }
  if (flags & 1) end -= (rec[end - 1] & 3) + 1;
  return rec.subarray(0, Math.max(0, end));
}
function mobi(buf) {
  const u = new Uint8Array(buf), v = new DataView(buf);
  const type = new TextDecoder('latin1').decode(u.subarray(60, 68));
  if (type !== 'BOOKMOBI' && type !== 'TEXtREAd') throw Error('this is not a Kindle (MOBI/AZW) book');
  const nrec = v.getUint16(76), off = k => v.getUint32(78 + 8 * k);
  const recEnd = k => (k + 1 < nrec ? off(k + 1) : u.length);
  const r0 = off(0);
  const comp = v.getUint16(r0), textRecs = v.getUint16(r0 + 8), enc = v.getUint16(r0 + 12);
  if (enc) throw Error('this book is protected with DRM and cannot be read');
  if (comp === 17480) throw Error('this Kindle book uses a compression that is not supported (HUFF/CDIC)');
  let codec = 'windows-1252', flags = 0, title = '', author = '', lang = '', firstImg = 0;
  if (type === 'BOOKMOBI' && new TextDecoder('latin1').decode(u.subarray(r0 + 16, r0 + 20)) === 'MOBI') {
    const m = r0 + 16, hl = v.getUint32(m + 4);
    if (v.getUint32(m + 12) === 65001) codec = 'utf-8';
    if (hl >= 0xe4) flags = v.getUint16(m + 0xe2);
    firstImg = v.getUint32(r0 + 108);
    const tOff = v.getUint32(r0 + 84), tLen = v.getUint32(r0 + 88);
    title = new TextDecoder(codec).decode(u.subarray(r0 + tOff, r0 + tOff + tLen));
    if (v.getUint32(m + 0x70) & 0x40) {   // EXTH metadata
      const e = m + hl;
      if (new TextDecoder('latin1').decode(u.subarray(e, e + 4)) === 'EXTH') {
        let p = e + 12;
        for (let k = 0, n = v.getUint32(e + 8); k < n && p + 8 <= u.length; k++) {
          const t = v.getUint32(p), l = v.getUint32(p + 4), val = () => new TextDecoder(codec).decode(u.subarray(p + 8, p + l));
          if (l < 8) break;   // damaged record: stop rather than loop
          if (t === 100 && !author) author = val(); else if (t === 503) title = val(); else if (t === 524) lang = val();
          p += l;
        }
      }
    }
  }
  const parts = [];
  for (let k = 1; k <= textRecs && k < nrec; k++) {
    const rec = trailing(u.subarray(off(k), recEnd(k)), flags);
    parts.push(comp === 2 ? palmdoc(rec) : Array.from(rec));
  }
  const all = new Uint8Array(parts.reduce((a, p) => a + p.length, 0));
  let p = 0; for (const x of parts) { all.set(x, p); p += x.length }
  const s = new TextDecoder(codec).decode(all);
  const d = new DOMParser().parseFromString(/<\w/.test(s.slice(0, 5000)) ? s : '<pre>' + s.replace(/[<&]/g, c => (c === '<' ? '&lt;' : '&amp;')) + '</pre>', 'text/html');
  /* Kindle images are records after the text: <img recindex="00012"> (MOBI) or src="kindle:embed:000C" (AZW3, base 32) */
  const img = IMG && firstImg && firstImg < nrec ? el => {
    const ri = el.getAttribute('recindex') || el.getAttribute('hirecindex'), m = /^kindle:embed:([0-9A-V]+)/i.exec(el.getAttribute('src') || '');
    const n = ri ? parseInt(ri, 10) : m ? parseInt(m[1], 32) : 0;
    return n > 0 && firstImg + n - 1 < nrec ? 'rec:' + (firstImg + n - 1) : null;
  } : null;
  const blocks = /<\w/.test(s.slice(0, 5000)) ? B(d.body, { img }) : plain(s).blocks;
  return { title, author, lang, blocks, fmt: 'mobi', load: src => { const k = +src.slice(4); return k > 0 && k < nrec ? u.slice(off(k), recEnd(k)) : null } };
}

/* ---------- PDF (Mozilla's pdf.js, bundled) ---------- */
let pdfjs = null;
async function pdf(buf) {
  if (!pdfjs) {
    pdfjs = await import('./lib/pdfjs/pdf.min.mjs');
    pdfjs.GlobalWorkerOptions.workerSrc = X.runtime.getURL('lib/pdfjs/pdf.worker.min.mjs');
  }
  const doc = await pdfjs.getDocument({
    data: new Uint8Array(buf), cMapUrl: X.runtime.getURL('lib/pdfjs/cmaps/'), cMapPacked: true,
    isEvalSupported: false, disableFontFace: true, useSystemFonts: false, stopAtErrors: false, enableXfa: false,
  }).promise;
  try {
    const pages = [];   // per page: lines { t, x, y, h, w }
    for (let n = 1; n <= doc.numPages; n++) {
      const pg = await doc.getPage(n), vp = pg.getViewport({ scale: 1 }), tc = await pg.getTextContent();
      const lines = []; let cur = null;
      for (const it of tc.items) {
        if (typeof it.str !== 'string') continue;
        if (!it.str) { if (it.hasEOL && cur) { lines.push(cur); cur = null } continue }   // end-of-line markers carry the next line's position
        const x = it.transform[4], y = vp.height - it.transform[5], h = Math.abs(it.transform[3]) || it.height || 10;
        if (cur && it.str && Math.abs(y - cur.y) > Math.max(2, h * 0.5)) { lines.push(cur); cur = null }
        if (!cur) { if (!it.str.trim()) { continue } cur = { t: '', x, y, h, r: x } }
        const gap = x - cur.r;
        if (cur.t && it.str && gap > h * 0.15 && !/\s$/.test(cur.t) && !/^\s/.test(it.str) && !(CJK.test(cur.t.slice(-1)) && CJK.test(it.str[0]))) cur.t += ' ';
        cur.t += it.str; cur.r = Math.max(cur.r, x + (it.width || 0)); cur.h = Math.max(cur.h, h);
        if (it.hasEOL) { lines.push(cur); cur = null }
      }
      if (cur) lines.push(cur);
      pages.push(lines.map(l => ({ ...l, t: l.t.replace(/\s+/g, ' ').trim() })).filter(l => l.t));
      pg.cleanup();
    }
    /* running headers, footers and page numbers: lines that repeat at the top or bottom of many pages */
    const all = []; for (const ls of pages) for (const l of ls) all.push(l.h);
    const body = all.sort((a, b) => a - b)[Math.floor(all.length / 2)] || 10;   // the usual text size
    const key = t => t.replace(/\d+/g, '#').toLowerCase();
    const top = new Map(), bottom = new Map(), bump = (m, l) => l && m.set(key(l.t), (m.get(key(l.t)) || 0) + 1);
    for (const ls of pages) { bump(top, ls[0]); bump(top, ls[1]); bump(bottom, ls[ls.length - 1]); bump(bottom, ls[ls.length - 2]) }
    const many = n => pages.length > 3 && n >= Math.max(3, pages.length * 0.5);
    const noise = (l, atTop) => /^[\divxlc\s.\-–—/|]*$/i.test(l.t) || (l.t.length < 90 && many((atTop ? top : bottom).get(key(l.t)) || 0));
    const blocks = [], pageStart = [];
    for (const ls of pages) {
      pageStart.push(blocks.length);
      const keep = ls.filter((l, i) => !(l.h <= body * 1.15 && ((i < 2 && noise(l, true)) || (i >= ls.length - 2 && noise(l, false)))));
      const left = Math.min(...keep.map(l => l.x)), right = Math.max(...keep.map(l => l.r));
      let para = [], prev = null, ph = 0, firstOnPage = true;
      const flush = () => {
        if (!para.length) return;
        const t = joinLines(para), b = { t }, last = blocks[blocks.length - 1];
        if (ph > body * 1.25 && t.length < 150) b.h = ph > body * 1.6 ? 1 : 2;
        /* a paragraph that runs on from the previous page */
        if (firstOnPage && !b.h && last && !last.h && !/[.!?…:;"»”’)\]。！？」』]$/.test(last.t) && /^[\p{Ll}\p{Lo}]/u.test(t)) last.t = joinLines([last.t, t]);
        else blocks.push(b);
        para = []; ph = 0; firstOnPage = false;
      };
      for (const l of keep) {
        const big = l.h > body * 1.25, gap = prev ? l.y - prev.y : 0;
        const newPara = prev && (gap > Math.max(prev.h, l.h) * 1.6 || gap < 0 || big !== (prev.h > body * 1.25) || (l.x > left + body * 1.2 && l.x - prev.x > body * 0.8) || prev.r < right - body * 6);
        if (newPara) flush();
        para.push(l.t); ph = Math.max(ph, l.h); prev = l;
      }
      flush();
    }
    /* chapters from the PDF's bookmarks */
    const ch = [];
    try {
      const ol = await doc.getOutline();
      for (const o of ol || []) {
        let dest = o.dest; if (typeof dest === 'string') dest = await doc.getDestination(dest);
        if (!Array.isArray(dest) || !dest[0]) continue;
        const pi = await doc.getPageIndex(dest[0]);
        if (!(pi >= 0 && pi < pageStart.length && pageStart[pi] < blocks.length)) continue;
        const t = (o.title || '').replace(/\s+/g, ' ').trim(), end = pi + 1 < pageStart.length ? pageStart[pi + 1] : blocks.length;
        let i = pageStart[pi];   // the heading on that page, if it can be found
        for (let k = i; k < end; k++) if (t && blocks[k].t.toLowerCase().startsWith(t.toLowerCase().slice(0, 40))) { i = k; break }
        ch.push({ t: t || 'Page ' + (pi + 1), i });
      }
    } catch (e) { /* no bookmarks */ }
    let title = '', author = '';
    try { const m = await doc.getMetadata(); title = (m.info && m.info.Title) || ''; author = (m.info && m.info.Author) || '' } catch (e) { /* no metadata */ }
    if (!blocks.length) throw Error('this PDF has no text layer (it is probably scanned images), so there is nothing to read');
    return { title, author, lang: '', blocks, ch, fmt: 'pdf' };
  } finally { doc.destroy() }
}

/* ---------- entry point ---------- */
const KINDS = [
  [/\.epub$/i, 'epub'], [/\.pdf$/i, 'pdf'], [/\.docx$/i, 'docx'], [/\.(odt|ott)$/i, 'odt'], [/\.fb2(\.zip)?$/i, 'fb2'],
  [/\.rtf$/i, 'rtf'], [/\.(mobi|azw3?|prc|pdb)$/i, 'mobi'], [/\.(x?html?|xht|mht)$/i, 'html'], [/\.(md|markdown|mkd)$/i, 'md'],
  [/\.(txt|text|log|csv|srt|vtt)$/i, 'txt'],
];
const ACCEPT = '.epub,.pdf,.docx,.odt,.ott,.fb2,.rtf,.mobi,.azw,.azw3,.prc,.pdb,.html,.htm,.xhtml,.xht,.md,.markdown,.txt,.text,.srt,.vtt';
function sniff(u) {
  const h = new TextDecoder('latin1').decode(u.subarray(0, 512));
  if (h.startsWith('%PDF')) return 'pdf';
  if (h.startsWith('{\\rtf')) return 'rtf';
  if (u.length > 68 && /BOOKMOBI|TEXtREAd/.test(new TextDecoder('latin1').decode(u.subarray(60, 68)))) return 'mobi';
  if (h.startsWith('PK\x03\x04')) return /mimetypeapplication\/epub/.test(h) ? 'epub' : /word\//.test(h) || /\[Content_Types\]/.test(h) ? 'docx' : /opendocument/.test(h) ? 'odt' : 'zip';
  if (/<FictionBook/i.test(h)) return 'fb2';
  if (/^\s*(<!doctype html|<html|<\?xml[^>]*>\s*<html)/i.test(h)) return 'html';
  if (/\x00/.test(h.slice(0, 200)) && !/^\xff\xfe|^\xfe\xff/.test(h)) return 'bin';
  return '';
}
async function readFile(file, opt) {
  IMG = !!(opt && opt.images);
  const buf = await file.arrayBuffer(), u = new Uint8Array(buf), name = file.name || '';
  let kind = sniff(u) || (KINDS.find(([re]) => re.test(name)) || [])[1] || 'txt';
  if (kind === 'zip') kind = /\.fb2\.zip$/i.test(name) ? 'fb2' : (KINDS.find(([re]) => re.test(name)) || [])[1] || 'zip';
  if (/\.doc$/i.test(name) && kind === 'bin') throw Error('old Word (.doc) files are not supported. Save it as .docx first');
  if (kind === 'zip' || kind === 'bin') throw Error('this kind of file is not supported');
  let r;
  if (kind === 'epub') r = await epub(buf);
  else if (kind === 'pdf') r = await pdf(buf);
  else if (kind === 'docx') r = await docx(buf);
  else if (kind === 'odt') r = await odt(buf);
  else if (kind === 'fb2') r = await fb2(buf, name);
  else if (kind === 'rtf') r = rtf(buf);
  else if (kind === 'mobi') r = mobi(buf);
  else if (kind === 'html') r = html(buf);
  else if (kind === 'md') r = markdown(decode(buf));
  else r = Object.assign(plain(decode(buf)), { fmt: 'txt' });
  r.file = name;
  if (!r.title || /^(untitled|unknown|document\d*|microsoft word - .*)$/i.test(r.title.trim())) r.title = name.replace(/\.[^.]+$/, '').replace(/[_]+/g, ' ');
  /* no chapter list: use the main headings, if there are enough of them */
  if (!r.ch || !r.ch.length) {
    const top = Math.min(...r.blocks.filter(b => b.h).map(b => b.h));
    const hs = []; r.blocks.forEach((b, i) => { if (b.h === top) hs.push({ t: b.t.slice(0, 200), i }) });
    r.ch = hs.length > 1 ? hs : [];
  }
  if (!r.blocks.some(b => b.k !== 'img')) throw Error('no readable text found');
  if (IMG && r.load) await MRSLib.attachImages(r, r.load); else await MRSLib.dropImages(r);
  delete r.load;
  return r;
}
globalThis.MRSImport = { readFile, ACCEPT };
})();
