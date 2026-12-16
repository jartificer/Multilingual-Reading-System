'use strict';
/* Multilingual Reading System background services, shared by the in-page overlay and the settings / practice page (app.html).
   Everything here runs in the add-on's own (privileged) page; pages never call it directly. */
const BX = globalThis.browser;
const Qe = encodeURIComponent, Lc = c => c == 'zh' ? 'zh-CN' : c;
const CODES='af sq am ar hy as ay az bm eu be bn bho bs bg ca ceb ny zh zh-TW co hr cs da dv doi nl en eo et ee tl fi fr fy gl ka de el gn gu ht ha haw he hi hmn hu is ig ilo id ga it ja jv kn kk km rw gom ko kri ku ckb ky lo la lv ln lt lg lb mk mai mg ms ml mt mi mr mni-Mtei lus mn my ne no or om ps fa pl pt pa qu ro ru sm sa gd nso sr st sn sd si sk sl so es su sw sv tg ta tt te th ti ts tr tk ak uk ur ug uz vi cy xh yi yo zu'.split(' ');
const OKL = new Set(CODES);
const detect=t=>/[\u3040-\u30ff]/.test(t)?'ja':/[\uac00-\ud7af]/.test(t)?'ko':/[\u4e00-\u9fff]/.test(t)?'zh':/[\u0400-\u04ff]/.test(t)?'ru':/[\u0600-\u06ff]/.test(t)?'ar':/[\u0370-\u03ff]/.test(t)?'el':/[\u0e00-\u0e7f]/.test(t)?'th':/[\u0900-\u097f]/.test(t)?'hi':'en';
const KM={};'あa いi うu えe おo かka きki くku けke こko さsa しshi すsu せse そso たta ちchi つtsu てte とto なna にni ぬnu ねne のno はha ひhi ふfu へhe ほho まma みmi むmu めme もmo やya ゆyu よyo らra りri るru れre ろro わwa をo んn がga ぎgi ぐgu げge ごgo ざza じji ずzu ぜze ぞzo だda ぢji づzu でde どdo ばba びbi ぶbu べbe ぼbo ぱpa ぴpi ぷpu ぺpe ぽpo ぁa ぃi ぅu ぇe ぉo ゔvu ゎwa ゐi ゑe ゕka ゖke'.split(' ').forEach(x=>KM[x[0]]=x.slice(1));
const hira=s=>s.replace(/[\u30a1-\u30f6]/g,c=>String.fromCharCode(c.charCodeAt(0)-96));
function romaji(k){k=hira(k);let o='',g=0,n=0;for(let i=0;i<k.length;i++){const c=k[i];if(c=='っ'){g=1;continue}if(c=='ー'){o+=o.slice(-1);continue}let r=KM[c];if(r==null){o+=c;n=0;continue}
 if('ゃゅょ'.includes(k[i+1])){const v={ゃ:'a',ゅ:'u',ょ:'o'}[k[++i]];r=/^(sh|ch|j)i$/.test(r)?r.slice(0,-1)+v:r.slice(0,-1)+'y'+v}
 else if('ぁぃぅぇぉ'.includes(k[i+1])&&(r.length>1||'いう'.includes(c))&&!r.endsWith(KM[k[i+1]])){const v=KM[k[++i]];r=c=='う'?'w'+v:/^(sh|ch|j)i$/.test(r)?r.slice(0,-1)+v:/i$/.test(r)?r.slice(0,-1)+'y'+v:/^[kg]u$/.test(r)?r[0]+'w'+v:r.slice(0,-1)+v}
 if(n&&/^[aiueoy]/.test(r))o+="'";n=c=='ん';
 if(g){r=(r[0]=='c'?'t':r[0])+r;g=0}o+=r}return o}
/* a word's reading for the reading aid: particles は/へ are read wa/e, and words missing from the dictionary (new loanwords, names, slang) are read as written when they are all kana */
const jaR=k=>k.pos=='助詞'&&(k.surface_form=='は'||k.surface_form=='へ')?(k.surface_form=='は'?'わ':'え'):k.reading&&k.reading!='*'?hira(k.reading):/^[\u3041-\u3096\u30a1-\u30f6\u30fc]+$/.test(k.surface_form)?hira(k.surface_form):'';
const romKo=s=>[...s].map(c=>{const n=c.charCodeAt(0)-44032;if(n<0||n>11171)return c;return['g','kk','n','d','tt','r','m','b','pp','s','ss','','j','jj','ch','k','t','p','h'][n/588|0]+['a','ae','ya','yae','eo','e','yeo','ye','o','wa','wae','oe','yo','u','wo','we','wi','yu','eu','ui','i'][n%588/28|0]+['','k','kk','ks','n','nj','nh','t','l','lg','lm','lb','ls','lt','lp','lh','m','p','ps','t','t','ng','t','t','k','t','p','h'][n%28]}).join('');
const RU={а:'a',б:'b',в:'v',г:'g',д:'d',е:'e',ё:'yo',ж:'zh',з:'z',и:'i',й:'y',к:'k',л:'l',м:'m',н:'n',о:'o',п:'p',р:'r',с:'s',т:'t',у:'u',ф:'f',х:'kh',ц:'ts',ч:'ch',ш:'sh',щ:'shch',ъ:'',ы:'y',ь:'',э:'e',ю:'yu',я:'ya',і:'i',ї:'yi',є:'ye'};
const romRu=s=>[...s.toLowerCase()].map(c=>RU[c]??c).join('');

const isNL = s => /[^\x00-ɏ -⁯]/.test(s) && /\p{L}/u.test(s);
const blang = l => l == 'zh-TW' ? 'zh' : l;

/* ---------- settings (shared with app.html through localStorage) ---------- */
const FFX = /Firefox\//.test(navigator.userAgent);
function getS() { let s = {}; try { s = JSON.parse(localStorage.getItem('pr_s') || '{}') || {} } catch {}
  const d = { sl: 'auto', tl: 'en', eng: 'google', rd: 'off', tm: false, tg: 'par', tts: 'auto', tab: 'dict', ...s };
  if (!d.engUser || !['firefox', 'dict', 'google', 'mymemory', 'browser'].includes(d.eng)) d.eng = 'firefox'; return d }
const SKEYS = new Set(['tl', 'eng', 'engUser', 'rd', 'tm', 'tg', 'tts', 'pm', 'mini', 'trs', 'ats', 'rds', 'cs', 'ca', 'cr', 'ct']);
function setS(p) { const s = getS(); for (const [k, v] of Object.entries(p || {})) if (SKEYS.has(k) && (typeof v == 'string' || typeof v == 'boolean' || typeof v == 'number')) s[k] = v;
  if (s.tl && !OKL.has(s.tl)) s.tl = 'en'; localStorage.setItem('pr_s', JSON.stringify(s)); return s }

/* ---------- language detection ---------- */
async function detectLang(text, hint) {
  text = String(text || '').slice(0, 3000);
  try { const r = await (globalThis.__mrsX || globalThis.browser).i18n.detectLanguage(text), l = r && r.languages && r.languages[0];
    if (l && l.percentage >= 60) { const k = l.language.toLowerCase(); if (k == 'zh-tw' || k == 'zh-hant') return 'zh-TW'; if (OKL.has(k.split('-')[0])) return k.split('-')[0] } } catch {}
  const c = String(hint || '').toLowerCase().replace('_', '-'); if (/^zh-(tw|hk|hant)/.test(c)) return 'zh-TW'; if (OKL.has(c.split('-')[0])) return c.split('-')[0];
  return detect(text) }

/* ---------- translation engines ---------- */
/* Online engines get a few requests at a time, a little apart, rather than a burst: switching the engine with
   translation mode on (or many tapped words) used to send dozens at once, and Google answers a burst with
   HTTP 429 (too many requests). A 429 or 503 is tried again after a pause (as long as the service asks, up to 8 s). */
const LANES = {}, wait = ms => new Promise(r => setTimeout(r, ms));
function lane(name, fn) {
  const L = LANES[name] || (LANES[name] = { busy: 0, q: [], last: 0, pause: 0 });
  return new Promise((res, rej) => {
    L.q.push({ fn, res, rej });
    const next = async () => {
      if (L.busy >= 3 || !L.q.length) return;
      const job = L.q.shift(); L.busy++;
      const gap = Math.max(L.last + 120, L.pause) - Date.now(); L.last = Date.now() + Math.max(0, gap);
      try { if (gap > 0) await wait(gap); job.res(await job.fn()) } catch (e) { job.rej(e) } finally { L.busy--; next() }
    };
    next();
  });
}
async function J(u, name) {
  for (let i = 0; ; i++) {
    const r = await lane(name, () => fetch(u, { credentials: 'omit' }));
    if (r.ok) return r.json();
    if ((r.status == 429 || r.status == 503) && i < 3) {
      const ra = +r.headers.get('retry-after'), ms = Math.min(8000, ra > 0 ? ra * 1000 : 1000 * 2 ** i);
      const L = LANES[name]; L.pause = Math.max(L.pause, Date.now() + ms); await wait(ms); continue;
    }
    throw Error(r.status == 429 ? 'the service is limiting requests right now (HTTP 429), try again in a minute' : 'HTTP ' + r.status);
  }
}
const ENG = {
  google: async (q, s, t) => (await J(`https://translate.googleapis.com/translate_a/single?client=gtx&sl=${s == 'auto' ? s : Qe(Lc(s))}&tl=${Qe(Lc(t))}&dt=t&q=${Qe(q)}`, 'google'))[0].map(x => x[0]).join(''),
  mymemory: async (q, s, t) => (await J(`https://api.mymemory.translated.net/get?q=${Qe(q.slice(0, 480))}&langpair=${Qe(Lc(s == 'auto' ? detect(q) : s) + '|' + Lc(t))}`, 'mymemory')).responseData.translatedText };
/* 'firefox' = on-device (the engine and models of Firefox Translations, see bg-engine.js).
   If there is no on-device model for the language pair, nothing is sent anywhere: the answer says so,
   and the user can choose an online engine themselves. */
const TC = new Map();
async function viaDevice(q, s, t) {
  const src = s == 'auto' ? detect(q) : s;
  try { return { t: await onDevice(q, src, t), via: 'firefox' } }
  catch (e) { if (typeof NeedPerm == 'function' && e instanceof NeedPerm) return { t: '', via: 'none', why: 'perm', note: 'On-device translation needs your permission to download Mozilla’s language models (once).' };
    return { t: '', via: 'none', why: e instanceof NoModel ? 'nomodel' : 'error', note: e instanceof NoModel ? 'There is no on-device model for ' + src + ' → ' + t + '.' : 'On-device translation is unavailable (' + String(e.message || e).slice(0, 120) + ').' } } }
function translate(eng, q, s, t) {
  q = String(q || '').slice(0, 5000); if (!q.trim()) return Promise.resolve({ t: '', via: eng });
  if (!ENG[eng] && eng != 'firefox') eng = 'google'; if (!OKL.has(t)) t = 'en'; if (s != 'auto' && !OKL.has(s)) s = 'auto';
  const k = [eng, s, t, q].join('|');
  if (!TC.has(k)) { if (TC.size > 3000) TC.clear();
    const p = eng == 'firefox' ? viaDevice(q, s, t) : ENG[eng](q, s, t).then(r => ({ t: r, via: eng }));
    TC.set(k, p.then(r => { if (r.via != eng) TC.delete(k); return r }, e => { TC.delete(k); throw e })) }
  return TC.get(k) }

/* ---------- reading aid (kana / romaji / pinyin / romanisation) ---------- */
let KT = null, KTp = null;
function ensureJa() { if (KT) return Promise.resolve(); if (!KTp) KTp = new Promise((ok, no) => kuromoji.builder({ dicPath: 'lib/kuromoji/dict/' }).build((e, t) => { if (e) { KTp = null; no(e) } else { KT = t; ok() } })); return KTp }
function toks(t, l) {
  if (l == 'ja' && KT) return KT.tokenize(t).map(k => ({ s: k.surface_form, r: jaR(k) }));
  try { return [...new Intl.Segmenter(l, { granularity: 'word' }).segment(t)].map(x => ({ s: x.segment })) } catch { return t.split(/(\s+)/).map(s => ({ s })) } }
function rdg(k, l, m) {
  if (m == 'off') return '';
  if (l == 'ja') return k.r ? (m == 'rom' ? romaji(k.r) : /[一-鿿]/.test(k.s) ? k.r : '') : '';
  if (!isNL(k.s)) return '';
  if (l == 'zh') return globalThis.pinyinPro ? pinyinPro.pinyin(k.s, { toneType: 'symbol' }) : '';
  if (l == 'ko') return romKo(k.s);
  return /[Ѐ-ӿ]/.test(k.s) ? romRu(k.s) : '' }
async function aid(lang, mode, texts) {
  const l = blang(String(lang || '')); if (!Array.isArray(texts)) return [];
  if (l == 'ja') await ensureJa();
  return texts.slice(0, 400).map(t => { t = String(t || '').slice(0, 5000); return toks(t, l).map(k => [k.s, rdg(k, l, mode)]) }) }

/* ---------- offline dictionaries (imported on app.html, stored in IndexedDB) ---------- */
const idb = () => new Promise((ok, no) => { const r = indexedDB.open('pr', 1); r.onupgradeneeded = () => r.result.createObjectStore('d', { keyPath: 'id' }); r.onsuccess = () => ok(r.result); r.onerror = no });
let DICTS = null;
async function loadDicts() {
  if (DICTS) return DICTS; const db = await idb();
  const all = await new Promise((ok, no) => { const q = db.transaction('d', 'readonly').objectStore('d').getAll(); q.onsuccess = () => ok(q.result); q.onerror = no });
  DICTS = all.map(D => { D.map = new Map(); D.keys.forEach((k, i) => { k = String(k).toLowerCase(); (D.map.get(k) || D.map.set(k, []).get(k)).push(i) }); return D }); return DICTS }
function defOf(D,i){if(D.defs)return String(D.defs[i]??'');if(D.off[i]+D.len[i]>D.buf.byteLength)return'';let t=new TextDecoder().decode(new Uint8Array(D.buf,D.off[i],D.len[i]));if(!D.sts)t=t.split('\0').map(p=>p.slice(1)).join('\n');else if(D.sts.length>1)t=t.split('\0').join('\n');return t}
function cands(t,b){const o=[],add=x=>x&&!o.includes(x)&&o.push(x);add(b);add(t);const l=t.toLowerCase();add(l);
 if(/^[a-z]+$/.test(l))[[/ies$/,'y'],[/(es|s)$/,''],[/ed$/,''],[/d$/,''],[/ing$/,''],[/ing$/,'e'],[/(.)\1(ed|ing)$/,'$1']].forEach(([r,p])=>add(l.replace(r,p)));
 if(/[\u3040-\u9fff\uac00-\ud7af]/.test(t))for(let i=t.length-1;i>0;i--)add(t.slice(0,i));return o}
async function dictLookup(t, b) {
  t = String(t || '').slice(0, 200); b = String(b || '').slice(0, 200); const D = await loadDicts(), out = [], cs = cands(t, b);
  for (const d of D) for (const c of cs) { const h = d.map.get(c.toLowerCase()); if (h) { out.push({ name: String(d.name), word: c, defs: h.slice(0, 4).map(i => defOf(d, i).slice(0, 20000)) }); break } }
  return { have: D.length > 0, out } }

/* ---------- saved words (practised on app.html) ---------- */
const loadW = () => { try { return JSON.parse(localStorage.getItem('pr_w') || '[]') || [] } catch { return [] } };
function wordOp(m) {
  const t = String(m.t || '').slice(0, 200), lang = String(m.lang || ''); if (!t.trim() || !OKL.has(lang)) return null;
  const W = loadW(), k = lang + '|' + t.toLowerCase(), save = () => localStorage.setItem('pr_w', JSON.stringify(W)); let w = W.find(x => x.k == k);
  if (m.op == 'find') return w || null;
  if (m.op == 'add') { if (!w) { w = { k, t, l: lang, b: String(m.b || '').slice(0, 200), c: String(m.c || '').slice(0, 1000), n: 0, at: Date.now(), due: Date.now(), ivl: 0, ease: 2.5 }; W.push(w) }
    w.n++; w.last = Date.now(); if (m.c && !w.c) w.c = String(m.c).slice(0, 1000); save(); return w }
  if (!w) return null;
  if (m.op == 'ans' && OKL.has(m.tl) && !(w.a && (w.tl || m.tl) == m.tl)) { w.a = String(m.a || '').slice(0, 2000); w.tl = m.tl; save() }
  if (m.op == 'def' && !w.d) { w.d = String(m.d || '').slice(0, 4000); save() }
  return w }

/* ---------- online voice (device voices are used directly in the page) ---------- */
const chunk=t=>{const o=[];let c='';for(const x of t.match(/[^.!?。！？]+[.!?。！？]*\s*/g)||[t]){if((c+x).length>180&&c){o.push(c);c=''}c+=x;while(c.length>180){o.push(c.slice(0,180));c=c.slice(180)}}if(c.trim())o.push(c);return o};
let AUD = null, SPK = 0;
function stopOnline() { SPK++; try { AUD && AUD.pause() } catch {} AUD = null }
function speakOnline(text, lang) {
  stopOnline(); const id = SPK, q = chunk(String(text || '').slice(0, 20000)); let i = 0; lang = OKL.has(lang) ? lang : 'en';
  return new Promise(res => { const nx = () => { if (id != SPK) return res(false); if (i >= q.length) return res(true);
    AUD = new Audio(`https://translate.google.com/translate_tts?ie=UTF-8&client=tw-ob&tl=${Qe(Lc(lang))}&q=${Qe(q[i++])}`); AUD.onended = nx; AUD.onerror = () => res(false); AUD.play().catch(() => res(false)) }; nx() }) }

/* ---------- message entry point ---------- */
async function handle(m) {
  switch (m.type) {
    case 'settings': return getS();
    case 'setSettings': return setS(m.patch);
    case 'detect': return detectLang(m.text, m.hint);
    case 'tr': return translate(String(m.eng || ''), m.q, String(m.sl || 'auto'), String(m.tl || 'en'));
    case 'engState': return engState();
    case 'warm': { const sl = String(m.sl || ''), tl = String(m.tl || 'en'); if (OKL.has(sl) && OKL.has(tl)) warmDevice(sl, tl); return true }
    case 'aid': return aid(m.lang, m.mode, m.texts);
    case 'dict': return dictLookup(m.q, m.b);
    case 'dictsChanged': DICTS = null; return true;
    case 'word': return wordOp(m);
    case 'speakOnline': return speakOnline(m.text, m.lang);
    case 'stopSpeak': stopOnline(); return true;
  } }
