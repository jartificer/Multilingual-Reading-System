/* Multilingual Reading System: reading mode inside the page you are viewing.
   Injected by the toolbar button (runs again to switch off). Every change made to the page is recorded
   and undone in reverse order when reading mode is switched off. The value of the last expression
   (true = on, false = off) is returned to the background script. */
(() => {
'use strict';
if (globalThis.__PR) return globalThis.__PR.toggle();

const X = globalThis.__mrsX || globalThis.browser;   // __mrsX: Chrome build (compat.js)
const send = (type, data) => X.runtime.sendMessage({ type, ...(data || {}) });
const FF = /Firefox\//.test(navigator.userAgent);
const YT = /(^|\.)youtube\.com$/.test(location.hostname);
const CODES = 'af sq am ar hy as ay az bm eu be bn bho bs bg ca ceb ny zh zh-TW co hr cs da dv doi nl en eo et ee tl fi fr fy gl ka de el gn gu ht ha haw he hi hmn hu is ig ilo id ga it ja jv kn kk km rw gom ko kri ku ckb ky lo la lv ln lt lg lb mk mai mg ms ml mt mi mr mni-Mtei lus mn my ne no or om ps fa pl pt pa qu ro ru sm sa gd nso sr st sn sd si sk sl so es su sw sv tg ta tt te th ti ts tr tk ak uk ur ug uz vi cy xh yi yo zu'.split(' ');
const DN = (() => { try { return new Intl.DisplayNames(['en'], { type: 'language' }) } catch { return null } })();
const lname = c => c === 'zh' ? 'Chinese (Simplified)' : c === 'zh-TW' ? 'Chinese (Traditional)' : (DN && (() => { try { return DN.of(c) } catch { return c } })()) || c;
const LG = CODES.map(c => [c, lname(c)]).sort((a, b) => a[1].localeCompare(b[1], 'en'));
const ENGINES = [['firefox', 'On device'], ['dict', 'Dictionary'], ['google', 'Google'], ['mymemory', 'MyMemory']];
const AID_LANGS = new Set(['ja', 'zh', 'zh-TW', 'ko', 'ru', 'uk', 'be', 'bg', 'mk', 'sr', 'kk', 'ky', 'mn', 'tg', 'tt']);
const hasL = s => /\p{L}/u.test(s);
/* text we never touch, and text that is not part of the page's reading text */
const IGN = 'pr-ui,pr-at,pr-tr,pr-tl,pr-captr,pr-play,rt,script,style,noscript,template,textarea,input,select,option,button,[contenteditable=""],[contenteditable="true"],code,pre,kbd,samp,svg,math,iframe,video,audio,canvas';
const EXCL = 'pr-at,pr-tr,pr-tl,pr-ui,pr-captr,pr-play,rt,script,style,noscript,template';
const LOW = 'nav,[role=navigation],[role=menu],[role=menubar],[role=tablist],[role=toolbar],footer,aside,[aria-hidden=true],label,button,.ytp-caption-window-container,.ytp-chrome-bottom,.ytp-chrome-top,.player-timedtext,[data-uia="controls-standard"]';

let ON = false, S = {}, LANG = 'en', LANG_SET = false, J = [], ANNS = [], G = null, suppressUntil = 0, bypass = false;
let io = null, mo = null, ui = null, bar = null, sheet = null, pop = null, selLayer = null, toastEl = null, popAnn = null, RD = null;
let PM = false, PBG = new Map();   // play mode: play buttons by block
let BLOCKS = new Set(), TRG = new Map(), AIDB = new WeakSet(), OURS = new WeakSet(), AIDED = new WeakSet();   // AIDED: text the reading aid made

/* ---------- change journal ---------- */
function rec(grp, undo) { const e = { undo, done: false }; J.push(e); if (grp) grp.push(e); return e }
function undoEntry(e) { if (e.done) return; e.done = true; try { e.undo() } catch (_) {} }
function undoGroup(grp) { for (let i = grp.length - 1; i >= 0; i--) undoEntry(grp[i]); grp.length = 0 }
function undoAll() { for (let i = J.length - 1; i >= 0; i--) undoEntry(J[i]); J = [] }
function splitAt(n, off, grp) {
  const b = n.splitText(off); OURS.add(b);
  rec(grp, () => { if (n.isConnected && b.isConnected && n.nextSibling === b) { n.data += b.data; b.remove() } });
  return b;
}

/* ---------- text helpers ---------- */
const INL = /^(inline|ruby|contents)/;
function blockOf(n) {
  let e = n.nodeType === 1 ? n : n.parentElement;
  while (e && e !== document.body && e !== document.documentElement) {
    if (e.tagName !== 'PR-AG' && e.tagName !== 'PR-AB' && !INL.test(getComputedStyle(e).display)) return e;
    e = e.parentElement;
  }
  return e || document.body;
}
function textNodes(root) {
  const out = [], w = document.createTreeWalker(root, NodeFilter.SHOW_TEXT, { acceptNode: n => n.parentElement && n.parentElement.closest(EXCL) ? NodeFilter.FILTER_REJECT : NodeFilter.FILTER_ACCEPT });
  let n; while ((n = w.nextNode())) out.push(n); return out;
}
function ownText(blk) { const memo = new Map(); return textNodes(blk).filter(n => { const p = n.parentElement; if (!memo.has(p)) memo.set(p, blockOf(n) === blk); return memo.get(p) }) }
const joinText = list => list.map(n => n.data).join('');
function readable(frag) { frag.querySelectorAll('br').forEach(b => b.replaceWith(' ')); frag.querySelectorAll(EXCL).forEach(e => e.remove()); return frag.textContent.replace(/\s+/g, ' ').trim() }
const elText = el => { const r = document.createRange(); r.selectNodeContents(el); return readable(r.cloneContents()) };
function offsetIn(list, node, off) { let c = 0; for (const n of list) { if (n === node) return c + off; c += n.data.length } return -1 }
function posIn(list, idx, end) {
  let c = 0;
  for (const n of list) { const l = n.data.length; if (end ? (idx > c && idx <= c + l) : (idx >= c && idx < c + l)) return { n, o: idx - c }; c += l }
  if (!list.length) return null; const last = list[list.length - 1];
  return end ? (idx <= 0 ? { n: list[0], o: 0 } : { n: last, o: last.data.length }) : { n: last, o: last.data.length };
}
const segCache = {};
function segmenter(kind) { const k = LANG + kind; if (!(k in segCache)) { try { segCache[k] = new Intl.Segmenter(LANG === 'zh-TW' ? 'zh' : LANG, { granularity: kind }) } catch (_) { segCache[k] = null } } return segCache[k] }
function words(t) { const sg = segmenter('word'); if (sg) return [...sg.segment(t)].map(x => ({ s: x.segment, i: x.index })); const o = []; t.replace(/\S+/g, (m, i) => o.push({ s: m, i })); return o }
function sentences(t) {
  const sg = segmenter('sentence'), out = [];
  const add = (seg, i) => { const tr = seg.replace(/\s+$/, ''); if (hasL(tr)) out.push({ s: i, e: i + tr.length, text: tr.trim() }) };
  if (sg) for (const x of sg.segment(t)) add(x.segment, x.index); else add(t, 0);
  return out;
}
function sentenceOf(text, at) { for (const x of sentences(text)) if (at >= x.s && at <= x.e) return x.text; return text.trim().slice(0, 300) }
function caretAt(x, y) {
  if (document.caretPositionFromPoint) { const c = document.caretPositionFromPoint(x, y); return c && { n: c.offsetNode, o: c.offset } }
  if (document.caretRangeFromPoint) { const r = document.caretRangeFromPoint(x, y); return r && { n: r.startContainer, o: r.startOffset } }
  return null;
}
/* the word under a point, if the point really is on a word of readable text */
function wordAt(x, y) {
  const c = caretAt(x, y); if (!c || !c.n || c.n.nodeType !== 3) return null;
  const n = c.n, el = n.parentElement; if (!el || el.closest(IGN)) return null;
  for (const w of words(n.data)) {
    if (!hasL(w.s) || c.o < w.i || c.o > w.i + w.s.length) continue;
    const r = document.createRange(); r.setStart(n, w.i); r.setEnd(n, w.i + w.s.length);
    for (const q of r.getClientRects()) if (x >= q.left - 2 && x <= q.right + 2 && y >= q.top - 2 && y <= q.bottom + 2) return { n, a: w.i, b: w.i + w.s.length };
  }
  return null;
}
const E = (tag, cls, txt) => { const e = document.createElement(tag); if (cls) e.className = cls; if (txt != null) e.textContent = txt; return e };
function htmlToText(h) { return /<[a-z][^>]*>/i.test(h) ? new DOMParser().parseFromString(h.replace(/<br\s*\/?>/gi, '\n'), 'text/html').body.textContent : h }
/* dictionary HTML is rebuilt from an allowlist of formatting tags (no attributes, no links or media) */
const OKT = new Set('b i u em strong span div p br ul ol li sub sup small big font table tr td th tbody thead dl dt dd blockquote h1 h2 h3 h4 h5 h6'.split(' '));
const BADT = /^(script|style|iframe|object|link|meta|audio|video|img|svg|embed|form|input|button|textarea|select|template|noscript|base|math)$/;
function sanFrag(h) {
  const d = new DOMParser().parseFromString(h, 'text/html'), f = document.createDocumentFragment();
  const walk = (n, to) => { for (const c of n.childNodes) { if (c.nodeType === 3) to.append(c.textContent); else if (c.nodeType === 1) { const t = c.tagName.toLowerCase(); if (BADT.test(t)) continue; if (OKT.has(t)) { const e = document.createElement(t); walk(c, e); to.append(e) } else walk(c, to) } } };
  walk(d.body, f); return f;
}
function toast(msg, ms, act) { if (!toastEl) return; toastEl.replaceChildren(msg); if (act) { const b = E('button', 'p', act[0]); b.onclick = act[1]; toastEl.append(' ', b) } toastEl.hidden = false; clearTimeout(toast.t); toast.t = setTimeout(() => { toastEl.hidden = true }, ms || 6000) }
const okSaved = w => w && w.a && (w.tl || S.tl) === S.tl;
const engFor = e => (e === 'dict' ? 'firefox' : e);

/* ---------- annotations above words ---------- */
function annIdx(a) {
  const list = textNodes(a.blk), inner = textNodes(a.base); if (!inner.length) return [0, 0];
  const s = offsetIn(list, inner[0], 0); return [s, s + joinText(inner).length];
}
function wrapRange(sn, so, en, eo, grp) {
  if (eo < en.data.length) splitAt(en, eo, grp);
  let start = sn; if (so > 0) { start = splitAt(sn, so, grp); if (en === sn) en = start }
  const wrap = E('pr-ag'), at = E('pr-at'), base = E('pr-ab');
  wrap.append(at, base); at.translate = false;
  /* a word with a reading aid is wrapped together with its reading (the whole <ruby>), so the reading stays on the word */
  const rubyOf = n => n.parentElement && n.parentElement.closest('ruby[data-pr]');
  const a = rubyOf(start) || start, b = rubyOf(en) || en;
  if (a.parentNode === b.parentNode) {
    a.parentNode.insertBefore(wrap, a);
    let cur = a; while (cur) { const nx = cur.nextSibling; base.append(cur); if (cur === b) break; cur = nx }
  } else {
    const r = document.createRange(); r.setStartBefore(a); r.setEndAfter(b);
    const frag = r.extractContents(); r.insertNode(wrap); base.append(frag);
  }
  rec(grp, () => { if (!wrap.parentNode) return; const p = wrap.parentNode; while (base.firstChild) p.insertBefore(base.firstChild, wrap); wrap.remove() });
  return { wrap, at, base };
}
/* keep: an annotation being put back after the page's additions were rebuilt (reading aid or language changed) */
function annotate(blk, s, e, keep) {
  if (e <= s) return null;
  for (const a of ANNS.filter(a => a.blk === blk)) { const [as, ae] = annIdx(a); if (as < e && ae > s) removeAnn(a, true) }
  const list = textNodes(blk), full = joinText(list);
  let p0 = posIn(list, s, false), p1 = posIn(list, e, true); if (!p0 || !p1) return null;
  /* never cut a word with a reading aid in two: take all of it */
  const rb0 = p0.n.parentElement.closest('ruby[data-pr]'), rb1 = p1.n.parentElement.closest('ruby[data-pr]');
  if (rb0) { const t0 = textNodes(rb0)[0]; if (t0) p0 = { n: t0, o: 0 } }
  if (rb1) { const tl = textNodes(rb1).pop(); if (tl) p1 = { n: tl, o: tl.data.length } }
  const rg = document.createRange(); rg.setStart(p0.n, p0.o); rg.setEnd(p1.n, p1.o); const t = readable(rg.cloneContents());
  if (!t || !hasL(t)) return null;
  const grp = [], w = wrapRange(p0.n, p0.o, p1.n, p1.o, grp);
  const x = E('span'), chip = E('b', null, '+'); chip.hidden = true; w.at.append(x, chip);
  const b = '';
  const a = { blk, grp, wrap: w.wrap, at: w.at, base: w.base, x, chip, t, b, eng: S.eng, kind: '', txt: '', lang: LANG };
  ANNS.push(a); w.at._pr = a;
  if (keep) { a.eng = keep.eng; if (keep.lang === LANG && /^(tr|saved|dict)$/.test(keep.kind)) setTxt(a, keep.txt, keep.kind, keep.title); else loadAnn(a) }
  else { send('word', { op: 'add', lang: LANG, t, b, c: sentenceOf(full, s) }).catch(() => {}); loadAnn(a) }
  refreshChips(blk);
  return a;
}
function removeAnn(a, quiet) {
  a.mo && a.mo.disconnect(); undoGroup(a.grp); ANNS = ANNS.filter(x => x !== a);
  if (popAnn === a) closePop(); if (!quiet) refreshChips(a.blk); alignSoon();
}
function setTxt(a, txt, kind, title) {
  a.txt = txt; a.kind = kind; const x = a.x; x.textContent = txt; x.classList.toggle('ld', kind === 'load');
  x.title = title || (kind === 'saved' ? 'Saved translation' : ''); x.lang = S.tl; alignSoon();
}
/* Translations of tapped words on the same line sit at the same height, above any reading aid on that line
   (furigana, pinyin…), whether or not the tapped word itself has a reading. Browsers lay out <ruby> inside the
   word's box differently (Firefox makes the box taller, Chrome lets the reading overflow), so this measures
   the line and gives each word's box the room it needs above the text. */
let alignT = 0;
function alignSoon() { if (!alignT) alignT = requestAnimationFrame(() => { alignT = 0; if (ON) alignAll() }) }
function textTopOf(a) {
  const n = textNodes(a.base)[0]; if (!n) return null;
  const r = document.createRange(); r.selectNodeContents(n); const q = r.getClientRects()[0]; return q ? q.top : null;
}
function alignAll() {
  const byBlk = new Map(); for (const a of ANNS) if (a.wrap.isConnected) { if (!byBlk.has(a.blk)) byBlk.set(a.blk, []); byBlk.get(a.blk).push(a) }
  for (const [blk, list] of byBlk) {
    for (const a of list) a.base.style.setProperty('padding-top', '0px', 'important');
    const rts = [...blk.querySelectorAll('ruby[data-pr] > rt')];
    let left = list;
    while (left.length) {
      const m = left.map(a => ({ a, t: textTopOf(a), ab: a.base.getBoundingClientRect().top, fs: parseFloat(getComputedStyle(a.base).fontSize) || 16 })).filter(x => x.t != null);
      if (!m.length) break;
      const top = Math.min(...m.map(x => x.t)), row = m.filter(x => x.t - top < x.fs * 0.5), fs = row[0].fs;
      /* the room the readings on this line take above the text */
      let room = 0;
      for (const rt of rts) { const q = rt.getBoundingClientRect(); if (q.height && q.bottom <= top + fs * 0.5 && q.bottom >= top - fs * 0.7) room = Math.max(room, top - q.top) }
      /* every word box on the line gets the same height above its text: the largest one, or the readings' */
      const gap = Math.max(room, ...row.map(x => x.t - x.ab)), pad = new Map(row.map(x => [x.a, 0]));
      for (let k = 0; k < 4; k++) {   /* adding room can change how the browser lays out the reading, so check again */
        let moved = false;
        for (const x of row) { const t = textTopOf(x.a); if (t == null) continue; const d = gap - (t - x.a.base.getBoundingClientRect().top);
          if (Math.abs(d) > 0.5) { const v = Math.max(0, pad.get(x.a) + d); if (Math.abs(v - pad.get(x.a)) > 0.5) { pad.set(x.a, v); moved = true } } }
        if (!moved) break;
        for (const [a, v] of pad) a.base.style.setProperty('padding-top', v.toFixed(1) + 'px', 'important');
      }
      left = left.filter(a => !row.some(x => x.a === a));
    }
  }
}
let slowHint = 0, noteShown = new Set();
/* Chrome version: the first time a model is needed, a large card in the middle of the page asks for the permission
   (granted on the settings page, because it needs a click there). After "Not now" only a short reminder shows. */
let askShown = false;
function askPerm(note) {
  const open = () => { if (ui) ui.querySelectorAll('.pr-ask').forEach(c => c.remove()); toastEl.hidden = true; send('openApp', { view: 'settings' }).catch(() => {}) };
  if (askShown || !ui) return toast(note, 12000, ['Allow…', open]);
  askShown = true;
  const card = E('div', 'pr-ask'), ok = E('button', 'p', 'Allow model downloads'), no = E('button', null, 'Not now'), row = E('div', 'pr-row');
  card.setAttribute('role', 'alertdialog'); card.setAttribute('aria-label', 'Allow on-device translation');
  card.append(E('b', null, 'Allow on-device translation'),
    E('p', null, 'To translate on this device, the extension needs your permission to download Mozilla’s language model for this language pair (once, about 20–40 MB). None of your text is sent.'),
    E('p', null, 'Allow it on the settings page that opens, then tap a word again.'), row);
  ok.onclick = open; no.onclick = () => card.remove(); row.append(ok, no);
  ui.append(card); ok.focus({ preventScroll: true });
}
/* While an on-device translation is slow, ask the background whether it is waiting for a model download.
   Only then say so: starting the engine from models already on the device (after the browser was restarted,
   a few seconds on a phone) is not a download, and the '…' on the word shows that it is working. */
function dlHint(p) {
  if (slowHint) return;
  let done = false, t = 0; p.finally(() => { done = true; clearTimeout(t) }).catch(() => {});
  const check = async () => {
    if (done || slowHint) return;
    const s = await send('engState').catch(() => null); if (done || slowHint) return;
    if (s && s.dl) { slowHint = 1; toast('Downloading Firefox’s language model for this language pair (once, about 20–40 MB). After that it works offline.', 9000) }
    else t = setTimeout(check, 1500);
  };
  t = setTimeout(check, 1500);
}
/* translation through the background (on-device engine, or an online one) */
function translateText(eng, q, quiet) {
  const p = send('tr', { eng: engFor(eng), q, sl: LANG, tl: S.tl });
  if (engFor(eng) === 'firefox') dlHint(p);
  return p.then(r => { if (r && r.why === 'perm') { if (!quiet) askPerm(r.note); return r }
    if (r && r.note && !noteShown.has(r.note)) { noteShown.add(r.note); toast(r.note + (r.via === 'none' ? ' Tap a translation to choose an online engine instead.' : '')) } return r });
}
async function loadAnn(a, quiet) {
  const n = a.ln = (a.ln || 0) + 1; PERMQ.delete(a);
  if (!a.force) { const w = await send('word', { op: 'find', lang: LANG, t: a.t }).catch(() => null); if (n !== a.ln) return; if (okSaved(w)) return setTxt(a, w.a, 'saved') }
  if (a.eng === 'dict') {
    const r = await send('dict', { q: a.t, b: a.b }).catch(() => null); if (n !== a.ln) return;
    const d = r && r.out[0] && r.out[0].defs[0];
    if (d) { const plain = htmlToText(d).trim(); send('word', { op: 'def', lang: LANG, t: a.t, d: plain.slice(0, 400) }).catch(() => {}); setTxt(a, plain.split('\n')[0].slice(0, 60), 'dict') }
    else setTxt(a, r && r.have ? '—' : 'no dictionary', 'dict');
    return;
  }
  setTxt(a, '…', 'load');
  try { const r = await translateText(a.eng, a.t, quiet); if (n !== a.ln) return r;
    if (r.via === 'none' && r.why === 'perm') PERMQ.add(a);
    if (r.via === 'none') { setTxt(a, r.why === 'perm' ? 'allow model download' : r.why === 'error' ? 'on-device translation failed' : 'no on-device model', 'nomodel', r.note + ' Tap to choose another engine.'); return r }
    setTxt(a, r.t, 'tr', r.via === 'firefox' ? 'Translated on this device' : 'Translated by ' + r.via); send('word', { op: 'ans', lang: LANG, t: a.t, a: r.t, tl: S.tl }).catch(() => {}); return r }
  catch (e) { if (n === a.ln) setTxt(a, '⚠ ' + String(e && e.message || e).slice(0, 80), 'err') }
}
function neighbours(a) {
  const list = textNodes(a.blk), full = joinText(list), [as, ae] = annIdx(a); let prev = null, next = null;
  for (const b of ANNS) { if (b === a || b.blk !== a.blk) continue; const [bs, be] = annIdx(b);
    if (be <= as && !hasL(full.slice(be, as))) prev = b; if (bs >= ae && !hasL(full.slice(ae, bs))) next = b }
  return { prev, next };
}
function refreshChips(blk) { for (const a of ANNS) if (a.blk === blk) { const nx = neighbours(a).next; a.chip.hidden = !nx; a.chip.title = nx ? 'Combine with “' + nx.t + '”' : '' } }
function combine(a, b) { const [as] = annIdx(a), [, be] = annIdx(b), blk = a.blk; removeAnn(a, true); removeAnn(b, true); const n = annotate(blk, as, be); if (n && pop && !pop.hidden) openDetail(n) }

/* ---------- detail popup ---------- */
function closePop() { if (pop) pop.hidden = true; popAnn = null }
function placePop() {
  if (!popAnn || pop.hidden) return; const r = popAnn.wrap.getBoundingClientRect(), h = pop.offsetHeight, w = pop.offsetWidth;
  let y = r.bottom + 6; if (y + h > innerHeight - 4) y = r.top - h - 6; y = Math.max(4, Math.min(y, innerHeight - h - 4));
  pop.style.setProperty('left', Math.max(8, Math.min((r.left + r.right) / 2 - w / 2, innerWidth - w - 8)) + 'px', 'important');
  pop.style.setProperty('top', y + 'px', 'important');
}
function openDetail(a) {
  popAnn = a; pop.replaceChildren(); pop.hidden = false;
  const head = E('div', 'pr-head'), btns = E('span'), sp = E('button', null, '🔊'), x = E('button', null, '×'), tabs = E('div', 'pr-tabs'), body = E('div', 'pr-body'), act = E('div', 'pr-act');
  sp.title = 'Listen'; x.title = 'Close'; sp.onclick = () => speak(a.t); x.onclick = closePop;
  head.append(E('span', null, a.t.length > 60 ? a.t.slice(0, 60) + '…' : a.t), btns); btns.append(sp, x);
  const { prev, next } = neighbours(a);
  for (const [q, lbl] of [[prev, 'Combine with previous'], [next, 'Combine with next']]) if (q) { const b = E('button', 'p', lbl + ' “' + (q.t.length > 20 ? q.t.slice(0, 20) + '…' : q.t) + '”'); b.onclick = () => q === prev ? combine(prev, a) : combine(a, next); act.append(b) }
  const rm = E('button', null, 'Remove'); rm.onclick = () => removeAnn(a); act.append(rm);
  let n = 0;
  const run = async (k, pick) => {
    const m = ++n; [...tabs.children].forEach(b => b.classList.toggle('a', b.dataset.k === k)); body.textContent = '…'; a.eng = k; a.force = 1;
    if (pick && S.eng !== k) { S = { ...S, eng: k, engUser: true }; send('setSettings', { patch: { eng: k, engUser: true } }).then(v => { if (v) S = v }).catch(() => {}) }
    if (k === 'dict') {
      const r = await send('dict', { q: a.t, b: a.b }).catch(() => null); if (m !== n) return;
      if (!r || !r.out.length) body.textContent = r && r.have ? 'No entry for “' + a.t + '” in your dictionaries.' : 'No dictionary yet. Add one under Dictionaries on the settings page.';
      else body.replaceChildren(...r.out.map(e => { const d = E('div', 'pr-de'); d.append(E('small', null, e.name + ' · ' + e.word)); for (const s of e.defs) { const x = E('div', 'pr-def'); if (/<[a-z][^>]*>/i.test(s)) x.append(sanFrag(s)); else x.textContent = s; d.append(x) } return d }));
      loadAnn(a);
    } else { await loadAnn(a); if (m === n) body.textContent = a.kind === 'nomodel' ? a.x.title.replace(' Tap to choose another engine.', '') + ' Choose another engine above to translate it online.' : a.txt + (a.x.title ? '\n\n' + a.x.title : '') }
    placePop();
  };
  for (const [k, nm] of ENGINES) { const b = E('button', null, nm); b.dataset.k = k; b.onclick = () => run(k, true); tabs.append(b) }
  pop.append(head, tabs, body, act);
  if (a.kind === 'saved') { body.textContent = a.txt; send('word', { op: 'find', lang: LANG, t: a.t }).then(w => { if (popAnn === a && w && w.d) body.append(E('div', 'pr-def', '\n' + w.d)); placePop() }).catch(() => {}) }
  else run(a.eng);
  placePop();
}

/* ---------- selection while dragging ---------- */
function drawSel(blk, s, e) {
  selLayer.replaceChildren(); const list = textNodes(blk), p0 = posIn(list, s, false), p1 = posIn(list, e, true); if (!p0 || !p1) return;
  const r = document.createRange(); r.setStart(p0.n, p0.o); r.setEnd(p1.n, p1.o);
  for (const q of r.getClientRects()) { const d = E('i'); for (const [k, v] of [['left', q.left], ['top', q.top], ['width', q.width], ['height', q.height]]) d.style.setProperty(k, v + 'px', 'important'); selLayer.append(d) }
}
const clearSel = () => selLayer && selLayer.replaceChildren();
function gRange(g) { const list = textNodes(g.blk), a0 = offsetIn(list, g.w0.n, g.w0.a), b0 = offsetIn(list, g.w0.n, g.w0.b), a1 = offsetIn(list, g.w1.n, g.w1.a), b1 = offsetIn(list, g.w1.n, g.w1.b); return [Math.min(a0, a1), Math.max(b0, b1)] }
const inCaptions = el => !!(el && el.closest && el.closest(SUBSEL));

function onDown(e) {
  if (!ON || !e.isTrusted || e.button > 0 || e.ctrlKey || e.metaKey || e.shiftKey || e.altKey || !e.isPrimary) return;
  const t = e.target; if (t.closest && t.closest('pr-ui')) return;
  if (t.closest && t.closest('pr-play')) { e.stopPropagation(); return }
  if (t.closest && t.closest('pr-at')) { e.stopPropagation(); return }
  const w = wordAt(e.clientX, e.clientY) || subWordAt(e.clientX, e.clientY); if (!w) return;
  e.stopPropagation();
  const blk = blockOf(w.n), ag = w.n.parentElement.closest('pr-ag'), own = ag && ANNS.find(a => a.wrap === ag);
  clearTimeout(G && G.timer);
  const g = G = { blk, w0: w, w1: w, x: e.clientX, y: e.clientY, id: e.pointerId, mode: 0, t0: Date.now(), link: t.closest && t.closest('a[href]'), own, touch: e.pointerType !== 'mouse' };
  const begin = () => { if (G === g) { g.mode = 1; const [s, en] = gRange(g); drawSel(blk, s, en) } };
  if (!g.touch) begin(); else g.timer = setTimeout(begin, 170);
}
function onMove(e) {
  const g = G; if (!g || e.pointerId !== g.id) return;
  if (!g.mode) { if (Math.hypot(e.clientX - g.x, e.clientY - g.y) > 10) { clearTimeout(g.timer); G = null } return }
  const w = wordAt(e.clientX, e.clientY) || subWordAt(e.clientX, e.clientY); if (!w || blockOf(w.n) !== g.blk) return;
  if (w.n === g.w1.n && w.a === g.w1.a) return; g.w1 = w; const [s, en] = gRange(g); drawSel(g.blk, s, en);
}
function onUp(e) {
  const g = G;
  if (!g || e.pointerId !== g.id) { if (pop && !pop.hidden && !(e.target.closest && e.target.closest('pr-ui,pr-at'))) closePop(); return }
  clearTimeout(g.timer); G = null; clearSel(); e.stopPropagation(); suppressUntil = Date.now() + 700;
  const same = g.w1.n === g.w0.n && g.w1.a === g.w0.a;
  if (same && g.link && Date.now() - g.t0 >= 550) { bypass = true; try { g.link.click() } finally { bypass = false } return }
  if (same && g.own) { removeAnn(g.own); return }
  if (inCaptions(g.blk)) { const v = document.querySelector('#movie_player video, [data-uia="player"] video, .watch-video video, video'); if (v && !v.paused) v.pause() }
  const [s, en] = gRange(g); const a = annotate(g.blk, s, en);
  if (!a) return;
}
function onClick(e) {
  if (!ON || bypass) return;
  if (!e.isTrusted && e.target.closest && e.target.closest('pr-at')) { e.preventDefault(); e.stopImmediatePropagation(); return }
  const at = e.target.closest && e.target.closest('pr-at');
  if (at && at._pr) { e.preventDefault(); e.stopImmediatePropagation(); const a = at._pr; if (e.target.tagName === 'B') { const nx = neighbours(a).next; if (nx) combine(a, nx) } else openDetail(a); return }
  if (Date.now() < suppressUntil && !(e.target.closest && e.target.closest('pr-ui'))) { e.preventDefault(); e.stopImmediatePropagation(); suppressUntil = 0 }
}
const stopIfG = e => { if (ON && G) { e.stopPropagation(); if (e.type !== 'touchstart') e.preventDefault() } };
addEventListener('pointerdown', onDown, true);
addEventListener('pointermove', onMove, true);
addEventListener('pointerup', onUp, true);
addEventListener('pointercancel', e => { if (G && e.pointerId === G.id) { clearTimeout(G.timer); G = null; clearSel() } }, true);
addEventListener('click', onClick, true);
addEventListener('mousedown', stopIfG, true);
addEventListener('touchstart', e => { if (ON && G) e.stopPropagation() }, true);
addEventListener('touchmove', e => { if (ON && G && G.mode) e.preventDefault() }, { capture: true, passive: false });
addEventListener('dragstart', e => { if (ON && G) e.preventDefault() }, true);
addEventListener('selectstart', e => { if (ON && G) e.preventDefault() }, true);
addEventListener('contextmenu', e => { if (ON && G && G.touch) e.preventDefault() }, true);
addEventListener('keydown', e => { if (ON && e.key === 'Escape') { closePop(); if (sheet) sheet.hidden = true; if (ui) ui.querySelectorAll('.pr-ask').forEach(c => c.remove()) } }, true);
addEventListener('scroll', () => { if (ON) { clearSel(); placePop() } }, true);
addEventListener('resize', () => { if (ON) { placePop(); alignSoon() } });

/* ---------- translation mode ---------- */
function okForTr(blk, txt) { return blk !== document.body && txt.replace(/\s+/g, ' ').trim().length >= 6 && hasL(txt) && !blk.closest(LOW) && !blk.closest('pr-ui') }
function fillTr(el, text, quiet) {
  el.translate = false; el.lang = S.tl; el.textContent = '…'; PERMQ.delete(el); const n = el._prn = (el._prn || 0) + 1;
  return translateText(S.eng, text, quiet).then(r => { if (n !== el._prn) return r;
    if (r.via === 'none' && r.why === 'perm') { el._prq = text; PERMQ.add(el) }
    el.textContent = r.via === 'none' ? '— ' + r.note + ' Choose an engine in 文A.' : r.t; return r },
    e => { if (n === el._prn) el.textContent = '⚠ ' + String(e && e.message || e).slice(0, 80) });
}
/* Chrome version: translations that waited for the model download permission. When you come back to the page
   (after allowing it on the settings page), they are translated again: one first, quietly, to see whether the
   permission is there now, then the rest. */
const PERMQ = new Set(); let permBusy = false;
async function retryPerm() {
  if (!ON || permBusy || !PERMQ.size) return; permBusy = true;
  const run = x => x.blk ? (x.wrap.isConnected ? loadAnn(x, true) : (PERMQ.delete(x), null)) : x === capEl ? (capLast = '', capUpdate(), null) : x.isConnected ? fillTr(x, x._prq, true) : (PERMQ.delete(x), null);
  try {
    let first = null; for (const x of [...PERMQ]) { first = await run(x); if (first) break }
    if (first && first.why === 'perm') return;   // still not allowed
    if (ui) ui.querySelectorAll('.pr-ask').forEach(c => c.remove());   // allowed now: the request card has done its job
    await Promise.all([...PERMQ].map(run));
  } finally { permBusy = false }
}
addEventListener('focus', e => { if (e.isTrusted) retryPerm() });
document.addEventListener('visibilitychange', e => { if (e.isTrusted && document.visibilityState === 'visible') retryPerm() });
const AFTER_INSIDE = /^(LI|TD|TH|DD|DT|SUMMARY|CAPTION|FIGCAPTION)$/;
function trBlock(blk) {
  if (!S.tm || TRG.has(blk) || !blk.isConnected) return;
  const nodes = ownText(blk), txt = joinText(nodes); if (!okForTr(blk, txt)) return;
  const grp = []; TRG.set(blk, grp);
  if (S.tg !== 'sent') {
    const el = E('pr-tr'); if (AFTER_INSIDE.test(blk.tagName) || /^(list-item|table-cell)/.test(getComputedStyle(blk).display)) blk.append(el); else blk.after(el);
    rec(grp, () => el.remove()); fillTr(el, txt.replace(/\s+/g, ' ').trim());
  } else {
    const ss = sentences(txt);
    for (let k = ss.length - 1; k >= 0; k--) {
      const p = posIn(nodes, ss[k].e, true); if (!p) continue;
      if (p.o < p.n.data.length) splitAt(p.n, p.o, grp);
      const el = E('pr-tl'); p.n.after(el); rec(grp, () => el.remove()); fillTr(el, ss[k].text);
    }
  }
}
function rebuildTr() { for (const g of TRG.values()) undoGroup(g); TRG.clear(); reobserve() }

/* ---------- reading aid ---------- */
const needsAid = t => /[^\x00-ɏ\s\p{P}\p{N}\p{S}]/u.test(t);
async function aidNodes(nodes, retry) {
  nodes = nodes.filter(n => n.isConnected && !AIDED.has(n) && needsAid(n.data)); if (!nodes.length) return;
  let res; try { res = await send('aid', { lang: LANG, mode: S.rd, texts: nodes.map(n => n.data) }) } catch (_) { return }
  if (!ON || !Array.isArray(res)) return; const again = [];
  nodes.forEach((n, i) => {
    const segs = res[i]; if (!n.isConnected || !Array.isArray(segs) || !segs.some(x => x[1])) return;
    if (segs.map(x => x[0]).join('') !== n.data) { if (!retry) again.push(n); return }
    const made = [], frag = document.createDocumentFragment();
    for (const [s, r] of segs) {
      let node; if (r) { node = document.createElement('ruby'); node.setAttribute('data-pr', ''); const tn = document.createTextNode(s); OURS.add(tn); AIDED.add(tn); node.append(tn); const rt = document.createElement('rt'); rt.textContent = r; node.append(rt) }
      else { node = document.createTextNode(s); OURS.add(node); AIDED.add(node) }
      made.push(node); frag.append(node);
    }
    n.parentNode.insertBefore(frag, n); n.remove(); alignSoon();
    rec(null, () => { const first = made.find(m => m.isConnected); if (!first) return; first.parentNode.insertBefore(n, first); made.forEach(m => m.remove()) });
  });
  if (again.length) return aidNodes(again, true);
}
function aidBlock(blk) { if (S.rd === 'off' || !AID_LANGS.has(LANG) || AIDB.has(blk)) return Promise.resolve(); AIDB.add(blk); return aidNodes(ownText(blk)) }

/* ---------- finding readable text, lazily ---------- */
function scan(root) {
  if (!root || !ON) return;
  if (root.nodeType === 3) root = root.parentElement; if (!root || root.closest(IGN)) return;
  const w = document.createTreeWalker(root, NodeFilter.SHOW_TEXT, { acceptNode: n => !hasL(n.data) ? NodeFilter.FILTER_SKIP : (n.parentElement && n.parentElement.closest(IGN)) ? NodeFilter.FILTER_REJECT : NodeFilter.FILTER_ACCEPT });
  const seen = new Set(); let n;
  while ((n = w.nextNode())) { const p = n.parentElement; if (seen.has(p)) continue; seen.add(p); const b = blockOf(n); if (!BLOCKS.has(b)) { BLOCKS.add(b); io.observe(b) } else if (AIDB.has(b) && !OURS.has(n)) aidNodes([n]) }
}
function onIO(entries) { for (const en of entries) if (en.isIntersecting) { const b = en.target; aidBlock(b).then(() => { if (ON) { trBlock(b); playBlock(b) } }, () => {}) } }
function reobserve() { if (!io) return; io.disconnect(); for (const b of BLOCKS) if (b.isConnected) io.observe(b); else BLOCKS.delete(b) }
const ours = n => OURS.has(n) || (n.nodeType === 1 && (/^PR-/.test(n.tagName) || (n.tagName === 'RUBY' && n.hasAttribute('data-pr')) || n.tagName === 'RT'));
let moQ = [], moT = 0;
function onMO(list) {
  for (const m of list) for (const n of m.addedNodes) if (!ours(n) && !(n.parentElement && n.parentElement.closest('pr-ui,pr-at,pr-tr,pr-tl,pr-captr'))) moQ.push(n);
  if (moQ.length && !moT) moT = setTimeout(() => { moT = 0; const q = moQ; moQ = []; for (const n of q) if (n.isConnected) scan(n) }, 400);
  ANNS = ANNS.filter(a => { if (a.wrap.isConnected) return true; a.mo && a.mo.disconnect(); return false });
}

/* ---------- speech ---------- */
/* Device voices. Some browsers (Firefox on Linux, Chrome) fill the voice list only after a moment, so wait for it.
   "Automatic" picks the best offline voice for the language: the region you use (or the usual one), then the system default.
   If the browser marks no voice at all as offline (localService), every installed voice that isn't a known online one counts. */
function voicesReady() {
  const now = speechSynthesis.getVoices();
  if (now.length) return Promise.resolve(now);
  return new Promise(ok => {
    const done = () => { clearTimeout(t); speechSynthesis.removeEventListener('voiceschanged', done); ok(speechSynthesis.getVoices()) };
    const t = setTimeout(done, 2500);
    speechSynthesis.addEventListener('voiceschanged', done);
  });
}
const VREG = { en: 'en-us', fr: 'fr-fr', de: 'de-de', es: 'es-es', pt: 'pt-br', it: 'it-it', nl: 'nl-nl', ru: 'ru-ru', ja: 'ja-jp', ko: 'ko-kr', zh: 'zh-cn', ar: 'ar-sa', hi: 'hi-in', sv: 'sv-se', pl: 'pl-pl', tr: 'tr-tr' };
const netVoice = v => /^google\b|\b(online|network)\b/i.test(v.name);   // Chrome's Google voices, Edge's online voices
/* Firefox on Linux reads its voices from Speech Dispatcher (espeak-ng, RHVoice, Piper…), which are installed on the
   computer, but marks all of them except "default" as not local. There, every voice that isn't a known online one
   counts as on this device. */
const SPEECHD = /Firefox\//.test(navigator.userAgent) && /Linux/.test(navigator.userAgent) && !/Android/.test(navigator.userAgent);
const onDeviceVoice = v => v.localService || (SPEECHD && !netVoice(v));
const voiceLabel = v => v.name + (onDeviceVoice(v) ? ' (on device)' : ' (online)');
/* Chromium, Chrome and Brave on Linux use the system's voices (Speech Dispatcher) only when started with
   --enable-speech-dispatcher; without it they have no device voices at all. */
const CHROMIUM_LINUX = /Linux/.test(navigator.userAgent) && !/Android|CrOS|Firefox\//.test(navigator.userAgent);
const noVoiceNote = (vs, name) => CHROMIUM_LINUX && !vs.some(onDeviceVoice)
  ? 'This browser can’t use the voices installed on your computer yet. On Linux, Chromium-based browsers (Chromium, Chrome, Brave) use them only when started with --enable-speech-dispatcher: add that line to the browser’s flags file (for example ~/.config/chromium-flags.conf or ~/.config/brave-flags.conf on Arch), or to its launcher, and restart the browser. Or choose Google’s online voice under Voice.'
  : 'This device has no offline voice for ' + name + '. You can choose another voice, or Google’s online voice, under Voice.';
function autoVoice(vs, lang) {
  const norm = v => String(v.lang || '').toLowerCase().replace(/_/g, '-');
  const want = lang === 'zh' ? 'zh-cn' : String(lang).toLowerCase(), b = want.split('-')[0];
  let c = vs.filter(v => { const l = norm(v); return l === b || l.startsWith(b + '-') });
  const local = c.filter(onDeviceVoice);
  if (local.length) c = local; else if (vs.some(onDeviceVoice)) return null; else c = c.filter(v => !netVoice(v));
  if (!c.length) return null;
  const pref = (navigator.languages || []).map(x => x.toLowerCase());
  const score = v => {
    const l = norm(v);
    return (l === want && want.includes('-') ? 16 : 0) + (pref.includes(l) ? 8 : 0) + (l === VREG[b] ? 4 : 0) + (v.default ? 2 : 0);
  };
  return c.reduce((a, v) => (score(v) > score(a) ? v : a));
}
/* the voice chosen in settings if it speaks this language, otherwise the automatic one */
function voiceFor(vs, m, lang) {
  const b = (lang === 'zh' ? 'zh-cn' : String(lang).toLowerCase()).split('-')[0];
  const v = m.startsWith('v:') && vs.find(x => 'v:' + x.voiceURI === m);
  return v && String(v.lang || '').toLowerCase().replace(/_/g, '-').split('-')[0] === b ? v : autoVoice(vs, lang);
}
function speak(t) {
  const m = S.tts || 'auto', lang = LANG;
  return new Promise(async res => {
    const online = () => send('speakOnline', { text: t, lang }).then(res, () => res(false));
    if (m === 'online') return online();
    if (!('speechSynthesis' in window)) { toast('This browser has no built-in voices. To use Google’s online voice, choose it under Voice in 文A.'); return res(false) }
    const vs = await voicesReady();
    const v = voiceFor(vs, m, lang);
    if (!v) { toast(noVoiceNote(vs, lname(lang)).replace(/under Voice\.$/, 'under Voice in 文A.'), 15000); return res(false) }
    try { speechSynthesis.cancel() } catch (_) {}
    const u = new SpeechSynthesisUtterance(t); u.lang = v.lang || (lang === 'zh' ? 'zh-CN' : lang); u.voice = v; u.onend = () => res(true); u.onerror = () => res(false); speechSynthesis.speak(u);
  });
}
function stopSpeak() { try { speechSynthesis.cancel() } catch (_) {} send('stopSpeak').catch(() => {}) }
/* ---------- play mode: a play button by each paragraph (or sentence); ■ stops ---------- */
const PMODES = [['cont', 'Keep playing until stopped'], ['par', 'Play paragraph'], ['sent', 'Play sentence']];
const pmode = () => (PMODES.some(x => x[0] === S.pm) ? S.pm : 'cont');
const docOrder = (a, b) => (a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING ? -1 : 1);
const clean = t => t.replace(/\s+/g, ' ').trim();
function mkPlay(grp, text, blk) {
  const el = E('pr-play'); el.setAttribute('role', 'button'); el.setAttribute('tabindex', '0'); el.setAttribute('translate', 'no');
  el.title = 'Play'; el.setAttribute('aria-label', 'Play'); el._pr = { text, blk }; rec(grp, () => el.remove()); return el;
}
function playBlock(blk) {
  if (!PM || PBG.has(blk) || !blk.isConnected) return PBG.get(blk) || null;
  const nodes = ownText(blk), txt = joinText(nodes); if (!okForTr(blk, txt)) return null;
  const grp = []; grp.btns = []; PBG.set(blk, grp);
  if (pmode() !== 'sent') { const el = mkPlay(grp, clean(txt), blk); nodes[0].before(el); grp.btns.push(el) }
  else {
    const ss = sentences(txt);
    for (let k = ss.length - 1; k >= 0; k--) {
      const p = posIn(nodes, ss[k].s, false); if (!p) continue;
      const at = p.o > 0 ? splitAt(p.n, p.o, grp) : p.n, el = mkPlay(grp, ss[k].text, blk); at.before(el); grp.btns.unshift(el);
    }
  }
  return grp;
}
function playOff() { for (const g of PBG.values()) undoGroup(g); PBG.clear() }
function setPM(on) {
  stopRead(); PM = on; if (!on) playOff(); else reobserve();
  const b = bar && bar.querySelector('.rd'); if (b) { b.setAttribute('aria-pressed', String(on)); b.title = on ? 'Hide the play buttons' : 'Read aloud: show a play button by each ' + (pmode() === 'sent' ? 'sentence' : 'paragraph') }
  if (on) toast(pmode() === 'cont' ? 'Press ▶ by a paragraph to read from there until you stop it.' : pmode() === 'sent' ? 'Press ▶ by a sentence to hear it.' : 'Press ▶ by a paragraph to hear it.');
}
function stopRead() {
  RD = null; stopSpeak();
  document.querySelectorAll('.pr-reading').forEach(b => b.classList.remove('pr-reading'));
  document.querySelectorAll('pr-play[data-on]').forEach(b => { b.removeAttribute('data-on'); b.title = 'Play'; b.setAttribute('aria-label', 'Play') });
}
function playing(btn, on) { if (on) btn.setAttribute('data-on', ''); else btn.removeAttribute('data-on'); btn.title = on ? 'Stop' : 'Play'; btn.setAttribute('aria-label', btn.title) }
async function playFrom(btn) {
  const was = btn.hasAttribute('data-on'); stopRead(); if (was) return;   // ■ stops
  const id = RD = {};
  if (pmode() !== 'cont') {
    playing(btn, true); if (pmode() === 'par') btn._pr.blk.classList.add('pr-reading');
    await speak(btn._pr.text); if (RD === id) stopRead(); return;
  }
  const blocks = [...BLOCKS].filter(b => b.isConnected).sort(docOrder);
  for (let i = Math.max(0, blocks.indexOf(btn._pr.blk)); i < blocks.length && RD === id; i++) {
    const b = blocks[i], g = b === btn._pr.blk ? PBG.get(b) : playBlock(b); if (!g || !g.btns.length) continue;
    const el = g.btns[0]; playing(el, true); b.classList.add('pr-reading');
    if (i > 0 && b !== btn._pr.blk) b.scrollIntoView({ block: 'center', behavior: 'smooth' });
    const ok = await speak(el._pr.text);
    if (RD !== id) return; if (!ok) return stopRead(); playing(el, false); b.classList.remove('pr-reading');
  }
  if (RD === id) stopRead();
}
/* play buttons answer only to the user's own clicks (or Enter / Space), never to the page's scripts */
addEventListener('click', e => {
  const btn = ON && e.target.closest && e.target.closest('pr-play'); if (!btn) return;
  e.preventDefault(); e.stopImmediatePropagation(); if (e.isTrusted && btn._pr) playFrom(btn);
}, true);
addEventListener('keydown', e => {
  const btn = ON && (e.key === 'Enter' || e.key === ' ') && e.target.closest && e.target.closest('pr-play'); if (!btn) return;
  e.preventDefault(); e.stopImmediatePropagation(); if (e.isTrusted && btn._pr) playFrom(btn);
}, true);

/* ---------- text size of translations (translation mode, video subtitles), tapped words and the reading aid ---------- */
const SZ_MIN = 50, SZ_MAX = 200, SZ_STEP = 10;
const sizeOf = v => (Number.isFinite(+v) && +v ? Math.max(SZ_MIN, Math.min(SZ_MAX, Math.round(+v / SZ_STEP) * SZ_STEP)) : 100);
/* − 100% + */
function stepper(label, key) {
  const box = E('div', 'pr-stp'), row = E('span'), minus = E('button', null, '−'), val = E('output'), plus = E('button', null, '+');
  const show = () => { const v = sizeOf(S[key]); val.textContent = v + '%'; minus.disabled = v <= SZ_MIN; plus.disabled = v >= SZ_MAX };
  const step = d => { const v = sizeOf(sizeOf(S[key]) + d); S = { ...S, [key]: v }; show(); setSetting({ [key]: v }) };
  minus.title = 'Smaller'; plus.title = 'Larger'; minus.setAttribute('aria-label', label + ': smaller'); plus.setAttribute('aria-label', label + ': larger');
  minus.onclick = () => step(-SZ_STEP); plus.onclick = () => step(SZ_STEP);
  row.append(minus, val, plus); box.append(E('span', null, label), row); show(); return box;
}
function applySizes() {
  const h = document.documentElement;
  h.style.setProperty('--pr-trs', String(sizeOf(S.trs) / 100)); h.style.setProperty('--pr-ats', String(sizeOf(S.ats) / 100)); h.style.setProperty('--pr-rds', String(sizeOf(S.rds) / 100));
}
/* colours are chosen on the settings page only; unset means the add-on's own (lighter on dark pages) */
const CVARS = { cs: '--pr-cs', ca: '--pr-ca', cr: '--pr-cr', ct: '--pr-ct' }, HEX = /^#[0-9a-f]{6}$/i;
function applyColours() {
  const h = document.documentElement;
  for (const [k, v] of Object.entries(CVARS)) if (HEX.test(S[k] || '')) h.style.setProperty(v, S[k]); else h.style.removeProperty(v);
  h.toggleAttribute('data-pr-ct', HEX.test(S.ct || ''));
}
function removeSizes() {
  const h = document.documentElement; h.style.removeProperty('--pr-trs'); h.style.removeProperty('--pr-ats'); h.style.removeProperty('--pr-rds');
  for (const v of Object.values(CVARS)) h.style.removeProperty(v); h.removeAttribute('data-pr-ct');
  if (h.getAttribute('style') === '') h.removeAttribute('style');
}

/* ---------- controls ---------- */
let dot = null, dotT = 0;
function minimise(on, quiet) {
  if (!bar) return; bar.hidden = on; dot.hidden = !on; if (on) { sheet.hidden = true; closePop(); wake() } else dot.classList.remove('gone');
  if (!quiet && !!S.mini !== on) { S = { ...S, mini: on }; send('setSettings', { patch: { mini: on } }).catch(() => {}) }
  if (!on) bar.querySelector('button').focus({ preventScroll: true });
}
/* the dot shows while you move the mouse or touch the screen, and fades out after a few quiet seconds */
function wake() { if (!ON || !dot || dot.hidden) return; dot.classList.remove('gone'); clearTimeout(dotT); dotT = setTimeout(() => { if (!dot.matches(':hover, :focus-visible')) dot.classList.add('gone') }, 3000) }
for (const ev of ['mousemove', 'pointerdown', 'touchstart', 'wheel', 'keydown']) addEventListener(ev, wake, { capture: true, passive: true });

function sel(label, opts, val, on) {
  const l = E('label', null, label), s = E('select');
  for (const [v, n] of opts) { const o = E('option', null, n); o.value = v; s.append(o) }
  s.value = val; s.onchange = () => on(s.value); l.append(s); return l;
}
/* the voice list can fill in a moment after reading mode starts (Speech Dispatcher on Linux, Chrome): update it */
if ('speechSynthesis' in window) speechSynthesis.addEventListener('voiceschanged', () => {
  const s = ON && sheet && !sheet.hidden && [...sheet.querySelectorAll('label')].find(l => l.firstChild && l.firstChild.textContent === 'Voice');
  if (!s) return; const box = s.querySelector('select'), cur = box.value; box.replaceChildren();
  for (const [v, n] of voiceOpts()) { const o = E('option', null, n); o.value = v; box.append(o) }
  box.value = [...box.options].some(o => o.value === cur) ? cur : 'auto';
});
function voiceOpts() {
  const b = LANG.toLowerCase().split('-')[0], vs = 'speechSynthesis' in window ? speechSynthesis.getVoices().filter(v => v.lang.toLowerCase().replace('_', '-').startsWith(b)) : [];
  return [['auto', 'Automatic (this device)'], ['online', 'Online voice (Google)'], ...vs.map(v => ['v:' + v.voiceURI, voiceLabel(v)])];
}
async function setSetting(patch) {
  const old = S; S = await send('setSettings', { patch }).catch(() => ({ ...S, ...patch }));
  if ('trs' in patch || 'ats' in patch || 'rds' in patch) { applySizes(); capKey = ''; capPlace(); alignSoon() }
  else if ('rd' in patch) rebuildAll();
  else if ('pm' in patch) { if (PM) { stopRead(); playOff(); reobserve() } }
  else if ('tm' in patch || 'tg' in patch || 'eng' in patch || 'tl' in patch) {
    rebuildTr();
    if ('eng' in patch || 'tl' in patch) for (const a of ANNS) { a.eng = S.eng; a.force = 0; loadAnn(a) }
  }
  return old;
}
function buildSheet() {
  sheet.replaceChildren(
    sel('Text language', [['auto', 'Detected: ' + lname(LANG)], ...LG], LANG_SET ? LANG : 'auto', async v => { LANG_SET = v !== 'auto'; LANG = v === 'auto' ? await detectPage() : v; rebuildAll(); buildSheet() }),
    sel('Translate into', LG, S.tl, v => setSetting({ tl: v })),
    sel('Translation engine', ENGINES, ENGINES.some(x => x[0] === S.eng) ? S.eng : 'google', v => setSetting({ eng: v, engUser: true })),
    sel('Reading aid', [['off', 'Off'], ['kana', 'Kana / native script'], ['rom', 'Romaji / Latin letters']], S.rd || 'off', v => setSetting({ rd: v })),
    sel('Translation mode', [['off', 'Off'], ['par', 'Under each paragraph'], ['sent', 'Line by line']], S.tm ? (S.tg || 'par') : 'off', v => setSetting(v === 'off' ? { tm: false } : { tm: true, tg: v })),
    stepper('Translation text size', 'trs'),
    stepper('Tapped word text size', 'ats'),
    stepper('Reading aid text size', 'rds'),
    sel('Read aloud', PMODES, pmode(), v => setSetting({ pm: v })),
    sel('Voice', voiceOpts(), S.tts || 'auto', v => setSetting({ tts: v })),
  );
  const row = E('div', 'pr-row'), pr = E('button', 'p', 'Practice flashcards'), more = E('button', null, 'More settings'), list = E('button', null, 'Reading list');
  pr.onclick = () => send('openApp', { view: 'practice' }); more.onclick = () => send('openApp', { view: 'settings' }); list.onclick = () => send('openApp', { view: 'list' });
  if (/^https?:$/.test(location.protocol)) {   // web pages: keep this article (or the selected text) in the reading list
    const add = E('button', null, 'Save to reading list');
    add.onclick = () => {
      add.disabled = true; sheet.hidden = true;
      const pics = r => !r || !r.imgs || !r.imgs.found ? '' : r.imgs.kept === r.imgs.found ? ` (with ${r.imgs.kept} image${r.imgs.kept === 1 ? '' : 's'})` : ` (${r.imgs.kept} of ${r.imgs.found} images; the others are small icons or the site doesn't allow copying them)`;
      send('savePage').then(r => toast((r && r.part ? 'The selected text was' : '“' + ((r && r.title) || 'This page') + '” was') + (r && r.replaced ? ' updated in' : ' added to') + ' your reading list' + pics(r) + '.', 6000, ['Open list', () => send('openApp', { view: 'list' })]),
        e => toast('Could not save this page: ' + ((e && e.message) || e), 6000)).finally(() => { add.disabled = false });
    };
    row.append(add);
  }
  row.append(list, pr, more); sheet.append(row);
}
function buildUI() {
  document.querySelectorAll('pr-ui').forEach(e => e.remove());
  ui = E('pr-ui'); ui.setAttribute('translate', 'no');
  bar = E('div', 'pr-bar'); sheet = E('div', 'pr-sheet'); pop = E('div', 'pr-pop'); selLayer = E('div', 'pr-sel'); toastEl = E('div', 'pr-toast');
  sheet.hidden = pop.hidden = toastEl.hidden = true;
  const bs = E('button', 'q', '文A'), br = E('button', 'rd', '▶'), bh = E('button', 'q', '›'), bx = E('button', 'q', '✕');
  bs.title = 'Settings'; br.title = 'Read aloud: show play buttons'; br.setAttribute('aria-pressed', 'false'); bh.title = 'Hide these controls'; bx.title = 'Turn reading mode off';
  bh.onclick = () => minimise(true);
  dot = E('button', 'pr-dot'); dot.append(E('i')); dot.title = 'Show Multilingual Reading System controls'; dot.setAttribute('aria-label', dot.title); dot.hidden = true;
  dot.onclick = () => minimise(false);
  bs.onclick = () => { if (sheet.hidden) buildSheet(); sheet.hidden = !sheet.hidden };
  br.onclick = () => setPM(!PM); bx.onclick = () => disable();
  bar.append(bs, br, bh, bx);
  ui.append(selLayer, pop, sheet, toastEl, bar, dot);
  for (const ev of ['click', 'pointerdown', 'pointerup', 'mousedown', 'keydown']) ui.addEventListener(ev, e => e.stopPropagation());
  /* the page's own scripts can't press the add-on's buttons or change its settings */
  for (const ev of ['click', 'change', 'input']) ui.addEventListener(ev, e => { if (!e.isTrusted) { e.stopImmediatePropagation(); e.preventDefault() } }, true);
  (document.fullscreenElement || document.documentElement).append(ui);
}
document.addEventListener('fullscreenchange', () => { if (ON && ui) (document.fullscreenElement || document.documentElement).append(ui) });
function isDark() {
  for (let e = document.body; e; e = e.parentElement) { const m = getComputedStyle(e).backgroundColor.match(/[\d.]+/g); if (m && (m[3] === undefined || +m[3] > .5)) return (0.299 * m[0] + 0.587 * m[1] + 0.114 * m[2]) / 255 < 0.45 }
  return matchMedia('(prefers-color-scheme: dark)').matches;
}
async function detectPage() {
  /* the reading list's reader: the language was found from the whole book or article when it was added */
  if (location.href.startsWith(X.runtime.getURL('reader.html')) && document.documentElement.lang) return document.documentElement.lang;
  const t = (document.querySelector('article,main,[role=main]') || document.body).innerText || '';
  return send('detect', { text: t.slice(0, 3000), hint: document.documentElement.lang }).catch(() => 'en');
}
/* Tapped words stay: they are put back at the same place in the text after everything else is rebuilt.
   Only tapping a highlighted word again (or switching reading mode off) removes it. */
function rebuildAll() {
  closePop(); stopRead(); for (const a of ANNS) a.mo && a.mo.disconnect();
  const kept = ANNS.filter(a => a.wrap.isConnected).map(a => { const [s, e] = annIdx(a); return { blk: a.blk, s, e, eng: a.eng, kind: a.kind, txt: a.txt, title: a.x.title, lang: a.lang, raw: joinText(textNodes(a.base)) } });
  undoAll(); ANNS = []; TRG.clear(); PBG.clear(); PERMQ.clear(); AIDB = new WeakSet(); capLast = ''; if (capEl) capEl.hidden = true;
  document.querySelectorAll('.ytp-caption-segment[data-pr-aid]').forEach(s => s.removeAttribute('data-pr-aid'));
  /* only where the same text is still there (YouTube reuses parts of the page for the next video) */
  for (const k of kept) if (k.blk.isConnected && joinText(textNodes(k.blk)).slice(k.s, k.e) === k.raw) annotate(k.blk, k.s, k.e, k);
  reobserve(); capUpdate();
}

/* ---------- subtitles on video sites (YouTube, Netflix) ---------- */
const SUBS = [
  { host: /(^|\.)youtube\.com$/, box: '#movie_player .ytp-caption-window-container', seg: '.ytp-caption-segment', win: '.caption-window', player: b => b.closest('#movie_player'),
    bar: '.ytp-chrome-bottom', barHidden: pl => pl.classList.contains('ytp-autohide') || pl.classList.contains('ytp-hide-controls') },
  { host: /(^|\.)netflix\.com$/, box: '.player-timedtext', seg: '.player-timedtext-text-container', win: null,
    player: b => b.closest('[data-uia="player"], .watch-video--player-view, .watch-video, .NFPlayer') || b.parentElement },
].find(p => p.host.test(location.hostname)) || null;
const SUBSEL = '.ytp-caption-window-container,.player-timedtext';
let capPos = null, capMo = null, capEl = null, capT = 0, capLast = '', capBox = null, capTimer = 0, capRaf = 0, capKey = '', capSide = 'below', subLangText = '', subLangDone = false, subLangStep = 0;
function subSetup() {
  if (!SUBS || !ON) return;
  const box = document.querySelector(SUBS.box);
  if (!box || capBox === box) return;
  capMo && capMo.disconnect(); capBox = box; capKey = ''; subLangText = ''; subLangDone = LANG_SET; subLangStep = 0; capLast = '';
  const pl = SUBS.player(box) || box.parentElement;
  if (!capEl) { capEl = E('pr-captr'); capEl.hidden = true }
  if (getComputedStyle(pl).position === 'static') { pl.style.setProperty('position', 'relative'); capPos = pl }
  pl.append(capEl); capLoop();
  capMo = new MutationObserver(() => { clearTimeout(capT); capT = setTimeout(capUpdate, 120) });
  capMo.observe(box, { childList: true, subtree: true, characterData: true });
  capUpdate();
}
function subRect(segs) {
  let l = Infinity, t = Infinity, r = -Infinity, b = -Infinity;
  for (const s of segs) for (const q of s.getClientRects()) { if (!q.width) continue; l = Math.min(l, q.left); t = Math.min(t, q.top); r = Math.max(r, q.right); b = Math.max(b, q.bottom) }
  return l === Infinity ? null : { left: l, top: t, right: r, bottom: b, width: r - l };
}
async function subLanguage(text) {
  if (subLangDone || LANG_SET || subLangText.endsWith(text)) return; subLangText += ' ' + text;
  const need = subLangStep === 0 ? 25 : 200; if (subLangText.trim().length < need) return;
  if (++subLangStep >= 2) subLangDone = true; const l = await send('detect', { text: subLangText.slice(0, 1500) }).catch(() => null);
  if (ON && l && l !== LANG) { LANG = l; capLast = ''; toast('Subtitle language: ' + lname(l)); capUpdate() }
}
function capUpdate() {
  if (!ON || !capBox || !capBox.isConnected) return;
  const segs = [...capBox.querySelectorAll(SUBS.seg)];
  const text = segs.map(elText).join(' ').replace(/\s+/g, ' ').trim();
  if (text) subLanguage(text);
  if (S.rd !== 'off' && AID_LANGS.has(LANG)) for (const s of segs) if (!s.hasAttribute('data-pr-aid')) { s.setAttribute('data-pr-aid', ''); aidNodes(textNodes(s)) }
  if (!S.tm || !text) { capEl.hidden = true; capLast = ''; return }
  if (text !== capLast) { capLast = text; fillTr(capEl, text) }
  capEl.hidden = false; capKey = ''; capPlace();
}
/* The translated line sits just below the original subtitle (or just above it when there is no room below),
   always inside the player and never over the original. It is placed again on every frame in which anything
   it depends on moved: the subtitle (the site moves it when its controls show, and YouTube lets you drag it),
   the player (resize, theatre mode, full screen, mini player) or the translation's own text. */
function capRects(pl) {
  const segs = [...capBox.querySelectorAll(SUBS.seg)], win = SUBS.win && capBox.querySelector(SUBS.win);
  let r = subRect(segs);
  if (r && win) { const q = win.getBoundingClientRect(); if (q.width && q.height) r = { left: Math.min(r.left, q.left), top: Math.min(r.top, q.top), right: Math.max(r.right, q.right), bottom: Math.max(r.bottom, q.bottom) } }
  if (!r) return null; r.width = r.right - r.left;
  const p = pl.getBoundingClientRect(); if (p.width < 40 || p.height < 40) return null;
  const b = { left: p.left + pl.clientLeft, top: p.top + pl.clientTop, right: p.right, bottom: p.bottom };
  /* YouTube's control bar, while it shows, is not part of the picture */
  const bar = SUBS.bar && !SUBS.barHidden(pl) && pl.querySelector(SUBS.bar), bq = bar && bar.getBoundingClientRect();
  if (bq && bq.height && bq.top > b.top + p.height / 2 && bq.top < b.bottom && r.bottom <= bq.top + 2) b.bottom = bq.top;
  const tn = textNodes(capBox)[0], fs = parseFloat(getComputedStyle(tn ? tn.parentElement : capBox).fontSize) || 16;
  return { r, b, ox: b.left, oy: b.top, fs };
}
function capPlace() {
  if (!capEl || capEl.hidden || !capBox || !capBox.isConnected) return;
  const pl = SUBS.player(capBox) || capBox.parentElement; if (!pl) return;
  if (capEl.parentElement !== pl) { if (getComputedStyle(pl).position === 'static') { pl.style.setProperty('position', 'relative'); capPos = pl } pl.append(capEl) }
  const g = capRects(pl); if (!g) { capEl.style.setProperty('visibility', 'hidden', 'important'); return }
  const { r, b } = g, k = [r.left, r.top, r.right, r.bottom, b.left, b.top, b.right, b.bottom, g.fs, S.trs, capEl.textContent].map(x => typeof x === 'number' ? Math.round(x) : x).join('|');
  if (k === capKey) return; capKey = k;
  const st = (n, v) => capEl.style.setProperty(n, v, 'important'), GAP = 4, PAD = 4;
  const W = Math.max(40, b.right - b.left - 2 * PAD), space = { below: b.bottom - r.bottom - GAP - PAD, above: r.top - b.top - GAP - PAD };
  const order = capSide === 'above' ? ['above', 'below'] : ['below', 'above'];
  const f0 = Math.max(12, g.fs * 0.75) * (sizeOf(S.trs) / 100), fMin = Math.min(f0, Math.max(9, f0 * 0.6));
  st('visibility', 'visible'); st('max-height', 'none'); st('overflow', 'visible');
  let fit = null;
  /* first the size you chose, then wider (fewer lines), then a smaller font, until it fits beside the subtitle */
  for (let f = f0; !fit; f = Math.max(fMin, f * 0.88)) {
    st('font-size', f.toFixed(1) + 'px');
    for (const w of [Math.min(W, Math.max(r.width, W * 0.5)), W]) {
      st('width', w + 'px'); const h = capEl.offsetHeight;
      const side = order.find(sd => h <= space[sd]); if (side) { fit = { w, h, side }; break }
    }
    if (f === fMin && !fit) break;
  }
  if (!fit) {   /* nothing fits: use the larger gap and cut the text there, rather than cover the subtitle or leave the video */
    const side = space.below >= space.above ? 'below' : 'above', h = Math.max(0, space[side]);
    st('width', W + 'px'); st('max-height', h + 'px'); st('overflow', 'hidden'); fit = { w: W, h, side };
    if (h < 8) st('visibility', 'hidden');
  }
  capSide = fit.side;
  const cx = (r.left + r.right) / 2 - g.ox, left = Math.max(PAD, Math.min(cx - fit.w / 2, b.right - b.left - fit.w - PAD));
  const top = fit.side === 'below' ? r.bottom - g.oy + GAP : r.top - g.oy - GAP - fit.h;
  st('left', left + 'px'); st('top', top + 'px');
}
function capLoop() {
  cancelAnimationFrame(capRaf);
  const tick = n => { if (!ON) return; capRaf = requestAnimationFrame(() => tick(n + 1));
    if (!capBox || !capBox.isConnected) { if (capEl) capEl.hidden = true; if (n % 15 === 0) subSetup(); return }
    capPlace() };
  tick(0);
}
/* Netflix lays an invisible control layer over its subtitles, so find the word by position */
function subWordAt(x, y) {
  if (!capBox || !capBox.isConnected) return null;
  for (const n of textNodes(capBox)) {
    const p = n.parentElement, pr = p && p.getBoundingClientRect(); if (!pr || x < pr.left - 4 || x > pr.right + 4 || y < pr.top - 4 || y > pr.bottom + 4) continue;
    for (const w of words(n.data)) { if (!hasL(w.s)) continue; const r = document.createRange(); r.setStart(n, w.i); r.setEnd(n, w.i + w.s.length);
      for (const q of r.getClientRects()) if (x >= q.left - 2 && x <= q.right + 2 && y >= q.top - 2 && y <= q.bottom + 2) return { n, a: w.i, b: w.i + w.s.length } }
  }
  return null;
}
if (YT) document.addEventListener('yt-navigate-finish', async () => { if (!ON) return; if (!LANG_SET) LANG = await detectPage(); rebuildAll(); scan(document.body); subSetup() });

/* ---------- on / off ---------- */
async function enable() {
  ON = true; LANG_SET = false;
  const h = document.documentElement;
  h.classList.add('pr-on'); if (isDark()) h.setAttribute('data-pr-dark', '');
  buildUI();
  S = await send('settings').catch(() => ({ tl: 'en', eng: 'google', rd: 'off', tm: false, tg: 'par', tts: 'auto' }));
  applySizes(); applyColours(); if (S.mini) minimise(true, true);
  if ('speechSynthesis' in window) speechSynthesis.getVoices();   // starts loading the voice list
  LANG = await detectPage();
  if (!ON) return;
  if (engFor(S.eng) === 'firefox') send('warm', { sl: LANG, tl: S.tl }).catch(() => {});   // start the on-device engine before the first tap
  io = new IntersectionObserver(onIO, { rootMargin: '300px 0px' });
  scan(document.body);
  mo = new MutationObserver(onMO); mo.observe(document.body, { childList: true, subtree: true });
  subSetup(); clearInterval(capTimer); if (SUBS) capTimer = setInterval(subSetup, 2000);
  toast('Reading mode on (' + lname(LANG) + '). Tap a word to translate it; hold and drag for a phrase. Long-press a link to open it.', 5000);
  send('state', { on: true }).catch(() => {});
}
function disable() {
  ON = false; stopRead(); PM = false; closePop(); G = null;
  io && io.disconnect(); mo && mo.disconnect(); capMo && capMo.disconnect(); io = mo = capMo = null; capBox = null; clearInterval(capTimer); cancelAnimationFrame(capRaf);
  for (const a of ANNS) a.mo && a.mo.disconnect();
  undoAll(); ANNS = []; TRG.clear(); PBG.clear(); PERMQ.clear(); AIDB = new WeakSet(); BLOCKS = new Set();
  document.querySelectorAll('.ytp-caption-segment[data-pr-aid]').forEach(s => s.removeAttribute('data-pr-aid'));
  clearTimeout(dotT); ui && ui.remove(); ui = null; dot = null; capEl && capEl.remove(); capEl = null;
  if (capPos) { capPos.style.removeProperty('position'); if (!capPos.getAttribute('style')) capPos.removeAttribute('style'); capPos = null }
  const h = document.documentElement; h.classList.remove('pr-on'); h.removeAttribute('data-pr-dark'); removeSizes();
  send('state', { on: false }).catch(() => {});
  return false;
}
/* An earlier copy of the add-on (before an update or reload) leaves its additions in pages that stayed open.
   Remove them, so its controls don't linger under these ones. */
function cleanupLeftovers() {
  const fix = new Set();
  document.querySelectorAll('pr-ui, pr-captr, pr-tr, pr-tl, pr-play').forEach(e => e.remove());
  document.querySelectorAll('pr-ag').forEach(ag => { const base = ag.querySelector(':scope > pr-ab'), p = ag.parentNode; if (!p) return; if (base) while (base.firstChild) p.insertBefore(base.firstChild, ag); ag.remove(); fix.add(p) });
  document.querySelectorAll('ruby[data-pr]').forEach(r => { const p = r.parentNode; r.querySelectorAll('rt').forEach(x => x.remove()); r.replaceWith(...r.childNodes); if (p) fix.add(p) });
  document.querySelectorAll('.pr-reading').forEach(e => e.classList.remove('pr-reading'));
  document.querySelectorAll('[data-pr-aid]').forEach(e => e.removeAttribute('data-pr-aid'));
  for (const p of fix) if (p.isConnected) p.normalize();
  const h = document.documentElement; h.classList.remove('pr-on'); h.removeAttribute('data-pr-dark');
}
globalThis.__PR = { toggle() { if (ON) return disable(); enable(); return true } };
cleanupLeftovers();
enable();
return true;
})();
