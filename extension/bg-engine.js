'use strict';
/* On-device translation with the engine and language models Firefox Translations uses.
   The engine (lib/bergamot/bergamot-translator.wasm, Firefox's bergamot-translator v0.6.0, engine 4.0,
   unpacked from Mozilla's Remote Settings record ce71828c-5e7a-4024-8f18-03064bf0b9f0, SHA-256
   f38ef807636a7c994afedaab7ff8ffe0d590d21897f05139f747b80fd7bbe926) is shipped inside the add-on.
   Language models are data: like Firefox, the add-on reads Mozilla's public Remote Settings collection,
   downloads each model once per language pair, checks it against Mozilla's published SHA-256 hashes,
   and keeps it in the add-on's own storage. Text never leaves the device. */

const RS_ROOT = 'https://firefox.settings.services.mozilla.com/v1/';
const RS_COLL = RS_ROOT + 'buckets/main/collections/';
const MODELS_COLL = 'translations-models-v2';
const MODEL_MAJOR_MIN = 3, MODEL_MAJOR_MAX = 3;   // models that the bundled engine (4.x) runs, as in Firefox's TranslationsParent
const PIVOT = 'en';
const ALIASES = { zh: ['zh', 'zh-Hans', 'zh-CN'], 'zh-TW': ['zh-Hant', 'zh-TW'], no: ['nb', 'no', 'nn'], tl: ['tl', 'fil'], he: ['he', 'iw'] };

class NoModel extends Error {}
/* Chrome version: the model bucket is an optional host permission, granted on the settings page */
class NeedPerm extends Error {}
const bucketFetch = u => fetch(u, { credentials: 'omit' }).catch(e => { throw e instanceof TypeError ? new NeedPerm('permission to download Mozilla’s language models has not been given') : e });

/* ---- Mozilla-style version comparison (e.g. "3.0a1" < "3.0" < "3.1") ---- */
function vparts(v) { return String(v).split('.').map(p => { const m = /^(\d*)([^\d]*)(\d*)(.*)$/.exec(p); return [+m[1] || 0, m[2], +m[3] || 0, m[4]] }) }
function vcmp(a, b) {
  const A = vparts(a), B = vparts(b), Z = [0, '', 0, ''];
  for (let i = 0; i < Math.max(A.length, B.length); i++) {
    const x = A[i] || Z, y = B[i] || Z;
    if (x[0] !== y[0]) return x[0] - y[0];
    for (const k of [1, 3]) if (x[k] !== y[k]) { if (!x[k]) return 1; if (!y[k]) return -1; return x[k] < y[k] ? -1 : 1 }
    if (x[2] !== y[2]) return x[2] - y[2];
  }
  return 0;
}
const inMajor = (v, min, max) => vcmp(min + '.0a', v) <= 0 && vcmp((max + 1) + '.0a', v) > 0;

/* ---- tiny evaluator for Remote Settings filter expressions (JEXL subset) ---- */
const UA = navigator.userAgent, IN_FIREFOX = /Firefox\//.test(UA);
/* Mozilla marks some models as meant for recent Firefox versions only. Outside Firefox (the Chrome version) there
   is no Firefox version to compare with, so the current Firefox release is estimated from the date: Firefox 140
   shipped on 24 June 2025 and a new version follows about every four weeks. Which models the bundled engine can
   run is decided separately, by their format version (MODEL_MAJOR_MIN/MAX). */
const FF_VERSION = IN_FIREFOX ? UA.match(/Firefox\/([\d.]+)/)[1]
  : Math.max(140, 139 + Math.floor((Date.now() - Date.UTC(2025, 5, 24)) / (28 * 864e5))) + '.0';
const ENV = {
  'env.appinfo.OS': /Android/.test(UA) ? 'Android' : /Windows/.test(UA) ? 'WINNT' : /Mac OS X/.test(UA) ? 'Darwin' : 'Linux',
  'env.channel': 'release', 'env.version': FF_VERSION, 'env.locale': navigator.language,
};
function evalFilter(src) {
  const toks = []; const re = /\s*(?:(\d+(?:\.\d+)*)|('(?:[^'\\]|\\.)*'|"(?:[^"\\]|\\.)*")|(==|!=|<=|>=|&&|\|\||[<>!()\[\],|])|([A-Za-z_][\w.]*))/y;
  let m; re.lastIndex = 0; while (re.lastIndex < src.length && (m = re.exec(src))) { if (m[1]) toks.push({ v: m[1] }); else if (m[2]) toks.push({ v: m[2].slice(1, -1) }); else if (m[3]) toks.push({ o: m[3] }); else if (m[4]) toks.push({ id: m[4] }) }
  if (src.slice(re.lastIndex).trim()) throw Error('filter');
  let i = 0; const peek = () => toks[i], take = o => { if (toks[i] && toks[i].o === o) { i++; return true } return false };
  const or = () => { let l = and(); while (take('||')) { const r = and(); l = l || r } return l };
  const and = () => { let l = not(); while (take('&&')) { const r = not(); l = l && r } return l };
  const not = () => take('!') ? !not() : cmp();
  const cmp = () => { const l = post(); const t = peek();
    if (t && t.o && ['==', '!=', '<', '>', '<=', '>='].includes(t.o)) { i++; const r = post();
      return t.o === '==' ? l == r : t.o === '!=' ? l != r : t.o === '<' ? l < r : t.o === '>' ? l > r : t.o === '<=' ? l <= r : l >= r }
    if (t && t.id === 'in') { i++; const r = post(); return Array.isArray(r) ? r.includes(l) : String(r).includes(l) }
    return l };
  const post = () => { let v = prim();
    while (take('|')) { const f = toks[i++]; if (!f || !f.id) throw Error('filter'); const args = [];
      if (take('(')) { if (!take(')')) { do args.push(or()); while (take(',')); if (!take(')')) throw Error('filter') } }
      if (f.id === 'versionCompare') v = vcmp(v, args[0]); else throw Error('filter') }
    return v };
  const prim = () => { const t = toks[i++]; if (!t) throw Error('filter');
    if (t.o === '(') { const v = or(); if (!take(')')) throw Error('filter'); return v }
    if (t.o === '[') { const a = []; if (!take(']')) { do a.push(or()); while (take(',')); if (!take(']')) throw Error('filter') } return a }
    if ('v' in t) return t.v;
    if (t.id) { if (t.id === 'true') return true; if (t.id === 'false') return false; return ENV[t.id] }
    throw Error('filter') };
  const v = or(); if (i !== toks.length) throw Error('filter'); return !!v;
}
const passes = r => { if (!r.filter_expression) return true; try { return evalFilter(r.filter_expression) } catch (_) { return null } };

/* ---- Remote Settings records (refreshed daily; the last list is kept, so models already downloaded keep working
   offline, when Mozilla can't be reached, and across updates of the add-on) ---- */
const REC = {};
async function records(coll) {
  const memo = REC[coll]; if (memo && Date.now() - memo.at < 864e5) return memo.data;
  let old = memo; try { const c = JSON.parse(localStorage.getItem('pr_rs_' + coll) || 'null'); if (c && Array.isArray(c.data)) { if (Date.now() - c.at < 864e5) { REC[coll] = c; return c.data } old = old || c } } catch (_) {}
  try {
    const r = await fetch(RS_COLL + coll + '/records', { credentials: 'omit' });
    if (!r.ok) throw Error('could not get the list of language models (HTTP ' + r.status + ')');
    const data = (await r.json()).data || []; REC[coll] = { at: Date.now(), data };
    try { localStorage.setItem('pr_rs_' + coll, JSON.stringify(REC[coll])) } catch (_) {}
    return data;
  } catch (e) {
    if (old) { REC[coll] = { at: Date.now() - 864e5 + 36e5, data: old.data }; return old.data }   // try again in an hour
    throw e;
  }
}
let ATT = null;
async function attachmentBase() {
  if (ATT) return ATT;
  try { const j = await (await fetch(RS_ROOT, { credentials: 'omit' })).json(); ATT = j.capabilities.attachments.base_url } catch (_) { ATT = 'https://firefox-settings-attachments.cdn.mozilla.net/' }
  if (!ATT.endsWith('/')) ATT += '/'; return ATT;
}
function pickPassing(list) {
  const ok = list.filter(r => passes(r) === true); if (ok.length) return ok;
  const unknown = list.filter(r => passes(r) === null); if (unknown.length || IN_FIREFOX) return unknown;
  return list;   // outside Firefox, a model meant for another Firefox version still runs in the bundled engine
}

/* every complete set of files (model + vocabulary, optional shortlist) for one direction, newest first */
async function pairVersions(src, tgt) {
  const recs = await records(MODELS_COLL);
  for (const s of ALIASES[src] || [src]) for (const t of ALIASES[tgt] || [tgt]) {
    const cand = pickPassing(recs.filter(r => r.sourceLanguage === s && r.targetLanguage === t && !r.variant && inMajor(r.version, MODEL_MAJOR_MIN, MODEL_MAJOR_MAX)));
    const byVer = new Map(); for (const r of cand) { if (!byVer.has(r.version)) byVer.set(r.version, {}); const g = byVer.get(r.version); if (!g[r.fileType] || vcmp(r.version, g[r.fileType].version) >= 0) g[r.fileType] = r }
    const list = [];
    for (const v of [...byVer.keys()].sort((a, b) => vcmp(b, a))) {
      const g = byVer.get(v); if (g.model && (g.vocab || (g.srcvocab && g.trgvocab))) {
        const files = {}; for (const k of ['model', 'lex', 'vocab', 'srcvocab', 'trgvocab']) if (g[k]) files[k] = g[k];
        list.push(files);
      }
    }
    if (list.length) return { src: s, tgt: t, list };
  }
  return null;
}
/* The model to use for one direction. Normally the newest. When Mozilla publishes a newer model for a pair you
   already have, the one you have keeps working while the newer one downloads in the background; it is used from
   the next translation after it has arrived and been checked, and the older files are then deleted. */
const fkey = r => r.id + ':' + (r.decompressedHash || r.attachment.hash);
const hasAll = async files => (await Promise.all(Object.values(files).map(r => fhas(fkey(r))))).every(Boolean);
async function pairFiles(src, tgt) {
  const v = await pairVersions(src, tgt); if (!v) return null;
  const [newest, ...older] = v.list, sel = files => ({ src: v.src, tgt: v.tgt, files });
  if (!older.length || await hasAll(newest)) { if (older.length) dropOld(newest, older); return sel(newest) }
  for (const o of older) if (await hasAll(o)) { fetchNewer(sel(newest), older); return sel(o) }
  return sel(newest);
}
const UPD = new Map();   // newer models being fetched (or that failed: tried again after an hour)
function fetchNewer(sel, older) {
  const k = fkey(sel.files.model), t = UPD.get(k); if (t === 0 || (t && Date.now() - t < 36e5)) return; UPD.set(k, 0);
  (async () => {
    const urls = IN_FIREFOX ? null : await bucketFiles(sel.files).catch(() => null);
    if (!IN_FIREFOX && !urls) throw Error('not in the model catalog');
    for (const [t, r] of Object.entries(sel.files)) await getFile(r, urls && urls[t], true);
    dropOld(sel.files, older);
  })().catch(() => { UPD.set(k, Date.now()) });
}
function dropOld(keep, older) {
  const k = new Set(Object.values(keep).map(fkey));
  for (const o of older) for (const r of Object.values(o)) if (!k.has(fkey(r))) fdel(fkey(r)).catch(() => {});
}

/* ---- downloading, checking and caching files ---- */
const fdb = () => new Promise((ok, no) => { const r = indexedDB.open('pr-models', 1); r.onupgradeneeded = () => r.result.createObjectStore('f'); r.onsuccess = () => ok(r.result); r.onerror = no });
async function fget(k) { const db = await fdb(); return new Promise((ok, no) => { const q = db.transaction('f').objectStore('f').get(k); q.onsuccess = () => ok(q.result); q.onerror = no }) }
async function fput(k, v) { const db = await fdb(); return new Promise((ok, no) => { const t = db.transaction('f', 'readwrite'); t.objectStore('f').put(v, k); t.oncomplete = () => ok(); t.onerror = no }) }
async function fhas(k) { const db = await fdb(); return new Promise((ok, no) => { const q = db.transaction('f').objectStore('f').count(k); q.onsuccess = () => ok(q.result > 0); q.onerror = no }) }
async function fdel(k) { const db = await fdb(); return new Promise((ok, no) => { const t = db.transaction('f', 'readwrite'); t.objectStore('f').delete(k); t.oncomplete = () => ok(); t.onerror = no }) }
const hex = b => [...new Uint8Array(b)].map(x => x.toString(16).padStart(2, '0')).join('');
const sha256 = async buf => hex(await crypto.subtle.digest('SHA-256', buf));
const isZstd = u => u[0] === 0x28 && u[1] === 0xb5 && u[2] === 0x2f && u[3] === 0xfd;
async function unzstd(buf) {
  if (typeof DecompressionStream === 'function') { try { return await new Response(new Blob([buf]).stream().pipeThrough(new DecompressionStream('zstd'))).arrayBuffer() } catch (_) {} }
  const out = fzstd.decompress(new Uint8Array(buf)); return out.buffer.slice(out.byteOffset, out.byteOffset + out.byteLength);
}
/* Mozilla's attachment CDN answers HTTP 406 to browsers whose user agent says "Chrome" (Chrome, Brave, Edge...).
   Outside Firefox the same models come from Mozilla's public model bucket instead, which its translations project
   documents for downloading the models (https://github.com/mozilla/translations, MPL-2.0). The bucket's catalog is
   matched to the Remote Settings record by the model's SHA-256, and every file from the bucket is checked against the
   hash Remote Settings publishes for it, exactly as files from the CDN are. */
const BUCKET = 'https://storage.googleapis.com/moz-fx-translations-data--303e-prod-translations-data/';
const BUCKET_KEYS = { model: 'model', lex: 'lexicalShortlist', vocab: 'vocab', srcvocab: 'srcVocab', trgvocab: 'trgVocab' };
let CATALOG = null;
function catalog() {
  if (!CATALOG || Date.now() - CATALOG.at > 864e5) CATALOG = { at: Date.now(), p: (async () => {
    const r = await bucketFetch(BUCKET + 'db/models.json');
    if (!r.ok) throw Error('could not get the model catalog (HTTP ' + r.status + ')');
    const byHash = new Map(), j = await r.json(), base = (j.baseUrl || BUCKET).replace(/\/?$/, '/');
    for (const list of Object.values(j.models || {})) for (const e of list || []) {
      const h = e && e.files && e.files.model && e.files.model.uncompressedHash; if (h) byHash.set(h, { base, files: e.files });
    }
    return byHash;
  })().catch(e => { CATALOG = null; throw e }) };
  return CATALOG.p;
}
/* the bucket address of each file of a language pair, or null when the catalog has no exact match */
async function bucketFiles(files) {
  const h = files.model.decompressedHash; if (!h) return null;
  const e = (await catalog()).get(h); if (!e) return null;
  const out = {};
  for (const [t, rec] of Object.entries(files)) {
    const f = e.files[BUCKET_KEYS[t]]; if (!f || !f.path || !rec.decompressedHash) return null;
    out[t] = e.base + f.path;
  }
  return out;
}
const isGzip = u => u[0] === 0x1f && u[1] === 0x8b;
const gunzip = buf => new Response(new Blob([buf]).stream().pipeThrough(new DecompressionStream('gzip'))).arrayBuffer();

const DL = new Map();
/* files a translation is waiting to download (not read from the cache). The page shows "Downloading…" only while this is
   not empty; starting the engine from cached files after the browser was restarted is not a download. */
const NET = new Set();
const engState = () => ({ dl: NET.size > 0 });
function getFile(rec, bucketUrl, bg) {   // bg: a newer model fetched in the background, nothing waits for it
  const key = fkey(rec);
  if (!DL.has(key)) DL.set(key, (async () => {
    const cached = await fget(key).catch(() => null); if (cached) return cached;
    let buf; if (!bg) NET.add(key);
    try {
      if (bucketUrl) {
        const r = await bucketFetch(bucketUrl);
        if (!r.ok) throw Error('download failed (HTTP ' + r.status + ')');
        buf = await r.arrayBuffer();
        const u = new Uint8Array(buf, 0, Math.min(4, buf.byteLength));
        if (isGzip(u)) buf = await gunzip(buf); else if (isZstd(u)) buf = await unzstd(buf);
      } else {
        const r = await fetch((await attachmentBase()) + rec.attachment.location, { credentials: 'omit' });
        if (!r.ok) throw Error('download failed (HTTP ' + r.status + ')' + (r.status === 406 && !IN_FIREFOX ? ': Mozilla’s server does not serve this browser' : ''));
        buf = await r.arrayBuffer();
        if (rec.attachment.hash && await sha256(buf) !== rec.attachment.hash) throw Error('downloaded file failed its integrity check');
        if (isZstd(new Uint8Array(buf, 0, 4))) buf = await unzstd(buf);
      }
      if (rec.decompressedHash && await sha256(buf) !== rec.decompressedHash) throw Error('unpacked file failed its integrity check');
      await fput(key, buf).catch(() => {});
      return buf;
    } finally { NET.delete(key) }
  })().finally(() => DL.delete(key)));
  return DL.get(key);
}

/* ---- the engine worker ---- */
let W = null, WID = 0, WASM = null; const WP = new Map(), LOADED = new Map(), LOADING = new Map();
function worker() {
  if (W) return W;
  W = new Worker('lib/bergamot/engine-worker.js');
  W.onmessage = ({ data }) => { const p = WP.get(data.id); if (!p) return; WP.delete(data.id); if (data.ok) return p.res(data.out); const e = new Error(data.err); e.fatal = !!data.fatal || /Aborted/.test(data.err); p.rej(e); if (e.fatal) resetEngine() };
  W.onerror = e => { for (const p of WP.values()) { const x = new Error(e.message || 'translation engine crashed'); x.fatal = true; p.rej(x) } WP.clear(); resetEngine() };
  return W;
}
/* after a crash the engine can't be reused: start a fresh one next time */
function resetEngine() { try { W && W.terminate() } catch (_) {} for (const p of WP.values()) { const x = new Error('translation engine restarted'); x.fatal = true; p.rej(x) } WP.clear(); W = null; WASM = null; LOADED.clear() }
const call = (cmd, data, transfer) => new Promise((res, rej) => { const id = ++WID; WP.set(id, { res, rej }); worker().postMessage({ id, cmd, ...data }, transfer || []) });
function ensureWasm() {
  if (!WASM) WASM = (async () => { const r = await fetch('lib/bergamot/bergamot-translator.wasm'); if (!r.ok) throw Error('the bundled engine is missing'); const buf = await r.arrayBuffer(); await call('init', { wasm: buf }, [buf]) })().catch(e => { WASM = null; throw e });
  return WASM;
}
async function ensurePair(sel) {
  const pair = sel.src + '>' + sel.tgt, key = pair + '@' + sel.files.model.id;
  if (LOADED.has(key)) { LOADED.set(key, Date.now()); return key }
  if (!LOADING.has(key)) LOADING.set(key, (async () => {
    const have = await Promise.all(Object.values(sel.files).map(r => fhas(fkey(r)).catch(() => false)));
    const urls = IN_FIREFOX || have.every(Boolean) ? null : await bucketFiles(sel.files).catch(e => { if (e instanceof NeedPerm) throw e; return null });   // see BUCKET
    const buffers = {}; for (const [t, r] of Object.entries(sel.files)) buffers[t] = (await getFile(r, urls && urls[t])).slice(0);
    await call('load', { key, src: sel.src, tgt: sel.tgt, buffers, modelName: sel.files.model.name }, Object.values(buffers));
    LOADED.set(key, Date.now());
    for (const old of [...LOADED.keys()]) if (old !== key && old.startsWith(pair + '@')) { LOADED.delete(old); call('unload', { key: old }).catch(() => {}) }   // an older model of the same pair
    while (LOADED.size > 4) { const [old] = [...LOADED.entries()].sort((a, b) => a[1] - b[1])[0]; LOADED.delete(old); call('unload', { key: old }).catch(() => {}) }
  })().finally(() => LOADING.delete(key)));
  await LOADING.get(key); return key;
}
/* Text goes to the engine in pieces of a few sentences. One long piece (a whole paragraph of Japanese, or a run of
   repeated words) can make the engine's memory grow until it fails, above all when translating through English. */
const PIECE = 300;
function pieces(q, lang) {
  let segs = null;
  try { segs = [...new Intl.Segmenter(lang, { granularity: 'sentence' }).segment(q)].map(x => x.segment) } catch (_) {}
  if (!segs) segs = q.match(/[^.!?。！？]+[.!?。！？]*[\s"”’」』)]*|.+$/gs) || [q];
  const out = []; let cur = '';
  const push = x => { if (x.trim()) out.push(x) };
  for (let sg of segs) {
    while (sg.length > PIECE) {   // one very long sentence: cut after a comma or space, else at the limit
      let k = Math.max(sg.lastIndexOf('、', PIECE), sg.lastIndexOf('，', PIECE), sg.lastIndexOf(', ', PIECE) + 1, sg.lastIndexOf(' ', PIECE));
      if (k < PIECE / 3) k = PIECE;
      push(cur); cur = ''; push(sg.slice(0, k)); sg = sg.slice(k);
    }
    if (cur && cur.length + sg.length > PIECE) { push(cur); cur = '' }
    cur += sg;
  }
  push(cur);
  return out;
}
const NOSPACE = new Set(['ja', 'zh', 'zh-TW', 'ko', 'th', 'lo', 'km', 'my']);
/* the model(s) for s → t: direct, or through English */
async function deviceSels(s, t) {
  const direct = await pairFiles(s, t);
  if (direct) return [direct];
  if (s !== PIVOT && t !== PIVOT) { const a = await pairFiles(s, PIVOT), b = await pairFiles(PIVOT, t); if (a && b) return [a, b] }
  return null;
}
/* Start the engine and load the models for s → t ahead of the first tap, when reading mode is switched on.
   After the browser was restarted this takes a few seconds on a phone (engine start, models read from the cache).
   Only models already on the device are loaded: nothing is downloaded and no permission is asked for here. */
const WARM = new Map();
function warmDevice(s, t) {
  const k = s + '>' + t; if (s === t || WARM.has(k)) return;
  WARM.set(k, (async () => {
    const sels = await deviceSels(s, t); if (!sels) return;
    for (const sel of sels) if (!await hasAll(sel.files)) return;
    await ensureWasm();
    for (const sel of sels) await ensurePair(sel);
  })().catch(() => {}).finally(() => WARM.delete(k)));
}
async function onDevice(q, s, t) {
  if (s === t || !q.trim()) return q;
  const sels = await deviceSels(s, t);
  if (!sels) throw new NoModel('no on-device model for ' + s + ' → ' + t);
  const src = s === 'zh-TW' ? 'zh' : s, out = [];
  for (const piece of pieces(q, src)) {
    for (let attempt = 0; ; attempt++) {   // after a crash the engine restarts; try that piece once more
      try {
        await ensureWasm();
        const keys = []; for (const sel of sels) keys.push(await ensurePair(sel));
        out.push((await call('translate', { keys, text: piece, src })).trim()); break;
      } catch (e) { if (!e.fatal || attempt) throw e }
    }
  }
  const ws = /^(\s*)[\s\S]*?(\s*)$/.exec(q);
  return ws[1] + out.join(NOSPACE.has(t) ? '' : ' ') + ws[2];
}
