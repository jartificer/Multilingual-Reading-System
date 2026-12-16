'use strict';
/* Multilingual Reading System: the reader for reading-list items (web articles and imported files).
   Shows one chapter (or part of about 250 paragraphs) at a time, remembers where you are, and switches reading mode
   on with the same overlay.js that runs on web pages, so tapping words, translation mode, reading aids and read-aloud
   work here just as they do there. */
const X = globalThis.__mrsX || globalThis.browser || globalThis.chrome;
const $ = s => document.querySelector(s),
  E = (t, c, x) => {
    const e = document.createElement(t);
    if (c) e.className = c;
    if (x != null) e.textContent = x;
    return e;
  };
const id = new URLSearchParams(location.search).get('id') || '';
const PER = 250;
let D = null, SECS = [], cur = -1;

/* ---------- text size ---------- */
let FS = Math.max(14, Math.min(36, +localStorage.getItem('pr_rfs') || 20));
const setFS = d => {
  FS = Math.max(14, Math.min(36, FS + d));
  localStorage.setItem('pr_rfs', String(FS));
  document.documentElement.style.setProperty('--fs', FS + 'px');
  $('#fm').disabled = FS <= 14;
  $('#fp').disabled = FS >= 36;
};
setFS(0);
$('#fm').onclick = () => setFS(-2);
$('#fp').onclick = () => setFS(2);
$('#back').onclick = () => (location.href = 'app.html#list');

/* ---------- chapters and parts ---------- */
function sections(d) {
  const starts = d.ch.length ? d.ch.map(c => ({ i: c.i, t: c.t })) : [{ i: 0, t: '' }];
  if (starts[0].i > 0) {   // text before the first chapter: its own part, unless it is only a title page
    let n = 0; for (let i = 0; i < starts[0].i; i++) n += d.blocks[i].t.length;
    if (n > 400) starts.unshift({ i: 0, t: 'Start' }); else starts[0] = { i: 0, t: starts[0].t };
  }
  const out = [];
  starts.forEach((c, k) => {
    const s = c.i, e = k + 1 < starts.length ? starts[k + 1].i : d.blocks.length;
    if (e <= s) return;
    const parts = Math.ceil((e - s) / PER);
    for (let p = 0; p < parts; p++) {
      const name = c.t || (parts > 1 || starts.length > 1 ? 'Part' : '');
      out.push({ s: s + p * PER, e: Math.min(e, s + (p + 1) * PER), t: parts > 1 ? `${name} (${p + 1}/${parts})`.trim() : name });
    }
  });
  return out;
}
const secOf = i => Math.max(0, SECS.findIndex(x => i >= x.s && i < x.e));

/* images are kept in the item itself (Blobs), shown through blob: addresses made on demand */
const URLS = new Map();
const imgURL = n => { if (!URLS.has(n)) URLS.set(n, D.imgs && D.imgs[n] ? URL.createObjectURL(D.imgs[n]) : ''); return URLS.get(n) };
function blockEl(b, i) {
  if (b.k === 'img') {
    const f = E('figure', 'pic'), im = E('img');
    im.src = imgURL(b.i); im.alt = b.t || ''; im.loading = 'lazy'; im.decoding = 'async';
    f.append(im);   // the alt text stays on the image (a caption, if the source has one, is the next block)
    f.dataset.i = i;
    return f;
  }
  const el = b.h ? E(b.h === 3 ? 'h3' : 'h2') : b.k === 'q' ? E('blockquote') : E('p', b.k === 'li' ? 'li' : b.k === 'pre' ? 'mono' : '');
  el.dataset.i = i;
  b.t.split('\n').forEach((line, k) => { if (k) el.append(E('br')); el.append(line) });
  return el;
}
function render(k, at) {
  cur = k;
  const sec = SECS[k], box = $('#txt'), frag = document.createDocumentFragment();
  for (let i = sec.s; i < sec.e; i++) frag.append(blockEl(D.blocks[i], i));
  box.replaceChildren(frag);
  $('#hd').hidden = k > 0;
  const b0 = D.blocks[sec.s];   // a book's own title heading makes ours unnecessary
  $('#ttl').hidden = k == 0 && b0.h && b0.t.toLowerCase() == D.title.toLowerCase();
  $('#toc').value = String(k);
  $('#prev').disabled = k <= 0;
  $('#next').disabled = k >= SECS.length - 1;
  $('#where').textContent = SECS.length > 1 ? `${k + 1} of ${SECS.length}` : '';
  $('#pager').hidden = SECS.length < 2;
  const el = at != null && at > sec.s && box.querySelector(`[data-i="${at}"]`);
  if (el) el.scrollIntoView(); else scrollTo(0, 0);
  progress(at != null ? at : sec.s);
}
const go = k => { if (k >= 0 && k < SECS.length) { render(k); savePos(SECS[k].s) } };
$('#prev').onclick = () => go(cur - 1);
$('#next').onclick = () => go(cur + 1);
$('#toc').onchange = e => go(+e.target.value);

/* ---------- reading position ---------- */
const progress = i => ($('#pct').textContent = D.blocks.length > 1 ? Math.round((i / (D.blocks.length - 1)) * 100) + '%' : '');
let posT = 0, lastPos = -1;
function savePos(i) {
  if (i === lastPos) return;
  lastPos = i;
  progress(i);
  MRSLib.update(id, { pos: i, opened: Date.now() }).catch(() => {});
}
addEventListener('scroll', () => {
  clearTimeout(posT);
  posT = setTimeout(() => {
    const top = $('#top').getBoundingClientRect().bottom + 4;
    for (const el of $('#txt').querySelectorAll('[data-i]')) if (el.getBoundingClientRect().bottom > top) return savePos(+el.dataset.i);
  }, 500);
}, { passive: true });

/* ---------- reading mode (overlay.js, as on web pages) ---------- */
const rmBtn = $('#rm');
const rmState = () => rmBtn.setAttribute('aria-pressed', String(document.documentElement.classList.contains('pr-on')));
new MutationObserver(rmState).observe(document.documentElement, { attributes: true, attributeFilter: ['class'] });
function toggleReading() {
  if (globalThis.__PR) return globalThis.__PR.toggle();
  const s = E('script');
  s.src = 'overlay.js';
  document.body.append(s);
}
rmBtn.onclick = toggleReading;
/* the toolbar button, pressed while this page is open */
let myTab = null;
if (X.tabs && X.tabs.getCurrent) X.tabs.getCurrent().then(t => { myTab = t && t.id }, () => {});
X.runtime.onMessage.addListener(m => { if (m && m.type === 'readerToggle' && m.tabId === myTab) toggleReading() });

/* ---------- start ---------- */
(async () => {
  try { D = await MRSLib.get(id) } catch (e) { D = null }
  if (!D) {
    $('#hd').hidden = true; $('#pager').hidden = true;
    $('#txt').replaceChildren(E('p', 'empty', 'This item is no longer in your reading list.'));
    return;
  }
  document.title = D.title + ' – Multilingual Reading System';
  if (D.lang) document.documentElement.lang = D.lang; else document.documentElement.removeAttribute('lang');
  $('#ttl').textContent = D.title;
  const by = $('#by');
  if (D.author) by.append(D.author);
  if (D.url) {
    if (D.author) by.append(' · ');
    let host = D.url; try { host = new URL(D.url).hostname.replace(/^www\./, '') } catch (e) { /* shown as it is */ }
    const a = E('a', '', host);
    a.href = D.url; a.target = '_blank'; a.rel = 'noopener noreferrer';
    by.append(a);
  } else if (D.file) { if (D.author) by.append(' · '); by.append(D.file) }
  SECS = sections(D);
  if (SECS.length > 1) {
    for (const [k, s] of SECS.entries()) { const o = E('option', '', s.t || 'Part ' + (k + 1)); o.value = String(k); $('#toc').append(o) }
    $('#toc').hidden = false;
  }
  lastPos = D.pos || 0;
  render(secOf(lastPos), lastPos);
  MRSLib.update(id, { opened: Date.now() }).catch(() => {});
  toggleReading();   // reading mode on from the start
})();
