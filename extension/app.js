'use strict';
/* Multilingual Reading System: settings and flashcard practice.
   Saved words (pr_w) and settings (pr_s) live in this add-on's localStorage, which the background
   services (bg-core.js) share, so words saved in reading mode show up here. */
const X = globalThis.__mrsX || globalThis.browser || globalThis.chrome;

const $ = s => document.querySelector(s),
  E = (t, c, x) => {
    const e = document.createElement(t);
    if (c) e.className = c;
    if (x != null) e.textContent = x;
    return e;
  };
let S = { sl: 'auto', tl: 'en', eng: 'firefox', rd: 'off', tm: false, tg: 'par', tts: 'auto' };
try {
  Object.assign(S, JSON.parse(localStorage.getItem('pr_s') || '{}') || {});
} catch {}
if (!S.engUser) S.eng = 'firefox';
const HEX = /^#[0-9a-f]{6}$/i;
/* reading aid size and colour on flashcards follow the settings */
const rdSize = () => {
  const h = document.documentElement.style;
  h.setProperty('--pr-rds', String(Math.max(50, Math.min(200, +S.rds || 100)) / 100));
  if (HEX.test(S.cr || '')) h.setProperty('--pr-cr', S.cr);
  else h.removeProperty('--pr-cr');
};
rdSize();
const save = () => (localStorage.setItem('pr_s', JSON.stringify(S)), rdSize());
let KT,
  PY,
  DICTS = [];
const st = t => ($('#st').textContent = t);
const CODES =
    'af sq am ar hy as ay az bm eu be bn bho bs bg ca ceb ny zh zh-TW co hr cs da dv doi nl en eo et ee tl fi fr fy gl ka de el gn gu ht ha haw he hi hmn hu is ig ilo id ga it ja jv kn kk km rw gom ko kri ku ckb ky lo la lv ln lt lg lb mk mai mg ms ml mt mi mr mni-Mtei lus mn my ne no or om ps fa pl pt pa qu ro ru sm sa gd nso sr st sn sd si sk sl so es su sw sv tg ta tt te th ti ts tr tk ak uk ur ug uz vi cy xh yi yo zu'.split(
      ' ',
    ),
  NM = { zh: 'Chinese (Simplified) – 中文', 'zh-TW': 'Chinese (Traditional) – 繁體中文' };
const LG = CODES.map(c => {
  let n = NM[c] || c;
  if (!NM[c])
    try {
      const en = new Intl.DisplayNames(['en'], { type: 'language' }).of(c),
        nat = new Intl.DisplayNames([c], { type: 'language' }).of(c);
      n = en;
      if (nat && nat.toLowerCase() != en.toLowerCase() && nat != c) n += ' – ' + nat;
    } catch {}
  return [c, n];
}).sort((a, b) => a[1].localeCompare(b[1], 'en'));
const bl = l => (l == 'zh-TW' ? 'zh' : l),
  lname = c => (LG.find(x => x[0] == c) || [c, c])[1],
  isNL = s => /[^\x00-ɏ -⁯]/.test(s) && /\p{L}/u.test(s),
  L = c => (c == 'zh' ? 'zh-CN' : c),
  detect = t =>
    /[぀-ヿ]/.test(t) ? 'ja' : /[가-힯]/.test(t) ? 'ko' : /[一-鿿]/.test(t) ? 'zh'
      : /[Ѐ-ӿ]/.test(t) ? 'ru' : /[؀-ۿ]/.test(t) ? 'ar' : /[Ͱ-Ͽ]/.test(t) ? 'el'
      : /[฀-๿]/.test(t) ? 'th' : /[ऀ-ॿ]/.test(t) ? 'hi' : 'en';

/* ---------- views ---------- */
const VIEWS = ['list', 'practice', 'words', 'settings', 'dicts', 'backup'];
function show(v) {
  if (!VIEWS.includes(v)) v = 'practice';
  for (const k of VIEWS) $('#v-' + k).hidden = k != v;
  for (const b of $('#nav').children) b.className = b.dataset.v == v ? 'p' : '';
  if (v == 'list') showList();
  if (v == 'practice') startPractice();
  if (v == 'words') wlist();
  if (v == 'dicts') listDicts();
  if (v == 'backup') $('#km').textContent = '';
  if (location.hash != '#' + v) history.replaceState(null, '', '#' + v);
}
for (const b of $('#nav').children) b.onclick = () => show(b.dataset.v);

/* ---------- settings ---------- */
for (const [c, n] of LG) {
  const o = E('option', '', n);
  o.value = c;
  $('#tl').append(o);
}
function showSettings() {
  $('#tl').value = S.tl;
  $('#eng').value = [...$('#eng').options].some(o => o.value == S.eng) ? S.eng : 'firefox';
  $('#rd').value = S.rd || 'off';
  $('#tm').value = S.tm ? S.tg || 'par' : 'off';
  $('#pm').value = ['cont', 'par', 'sent'].includes(S.pm) ? S.pm : 'cont';
  showSizes();
  showColours();
  fillVoices();
}
$('#tl').onchange = e => { S.tl = e.target.value; save(); };
$('#eng').onchange = e => { S.eng = e.target.value; S.engUser = true; save(); };
$('#rd').onchange = e => { S.rd = e.target.value; save(); };
$('#tm').onchange = e => {
  const v = e.target.value;
  S.tm = v != 'off';
  if (S.tm) S.tg = v;
  save();
};
$('#tts').onchange = e => { S.tts = e.target.value; save(); };
$('#pm').onchange = e => { S.pm = e.target.value; save(); };
/* colours ('' = the add-on's own, which differ on light and dark pages) */
function showColours() {
  for (const d of document.querySelectorAll('.clr')) {
    const v = S[d.dataset.k],
      set = HEX.test(v || '');
    d.querySelector('input').value = set ? v : d.dataset.def;
    d.querySelector('button').disabled = !set;
  }
}
for (const d of document.querySelectorAll('.clr')) {
  d.querySelector('input').oninput = e => {
    S[d.dataset.k] = e.target.value;
    save();
    d.querySelector('button').disabled = false;
  };
  d.querySelector('button').onclick = () => {
    S[d.dataset.k] = '';
    save();
    showColours();
  };
}
/* text sizes: − 100% + (50–200%, in steps of 10) */
const sizeOf = v => (Number.isFinite(+v) && +v ? Math.max(50, Math.min(200, Math.round(+v / 10) * 10)) : 100);
function showSizes() {
  for (const d of document.querySelectorAll('.stp')) {
    const v = sizeOf(S[d.dataset.k]), [minus, plus] = d.querySelectorAll('button');
    d.querySelector('output').textContent = v + '%';
    minus.disabled = v <= 50;
    plus.disabled = v >= 200;
  }
}
for (const d of document.querySelectorAll('.stp'))
  for (const b of d.querySelectorAll('button'))
    b.onclick = () => {
      S[d.dataset.k] = sizeOf(sizeOf(S[d.dataset.k]) + +b.dataset.d);
      save();
      showSizes();
    };

/* ---------- reading aid (furigana, pinyin, romanisation) on flashcards ---------- */
const KM = {};
'あa いi うu えe おo かka きki くku けke こko さsa しshi すsu せse そso たta ちchi つtsu てte とto なna にni ぬnu ねne のno はha ひhi ふfu へhe ほho まma みmi むmu めme もmo やya ゆyu よyo らra りri るru れre ろro わwa をo んn がga ぎgi ぐgu げge ごgo ざza じji ずzu ぜze ぞzo だda ぢji づzu でde どdo ばba びbi ぶbu べbe ぼbo ぱpa ぴpi ぷpu ぺpe ぽpo ぁa ぃi ぅu ぇe ぉo ゔvu ゎwa ゐi ゑe ゕka ゖke'
  .split(' ')
  .forEach(x => (KM[x[0]] = x.slice(1)));
const hira = s => s.replace(/[\u30a1-\u30f6]/g, c => String.fromCharCode(c.charCodeAt(0) - 96));
function romaji(k) {
  k = hira(k);
  let o = '',
    g = 0,
    n = 0;
  for (let i = 0; i < k.length; i++) {
    const c = k[i];
    if (c == 'っ') {
      g = 1;
      continue;
    }
    if (c == 'ー') {
      o += o.slice(-1);
      continue;
    }
    let r = KM[c];
    if (r == null) {
      o += c;
      n = 0;
      continue;
    }
    if ('ゃゅょ'.includes(k[i + 1])) {
      const v = { ゃ: 'a', ゅ: 'u', ょ: 'o' }[k[++i]];
      r = /^(sh|ch|j)i$/.test(r) ? r.slice(0, -1) + v : r.slice(0, -1) + 'y' + v;
    } else if ('ぁぃぅぇぉ'.includes(k[i + 1]) && (r.length > 1 || 'いう'.includes(c)) && !r.endsWith(KM[k[i + 1]])) {
      /* small vowels in loanwords: ファ fa, ティ ti, ウィ wi, チェ che, イェ ye, クォ kwo */
      const v = KM[k[++i]];
      r =
        c == 'う'
          ? 'w' + v
          : /^(sh|ch|j)i$/.test(r)
            ? r.slice(0, -1) + v
            : /i$/.test(r)
              ? r.slice(0, -1) + 'y' + v
              : /^[kg]u$/.test(r)
                ? r[0] + 'w' + v
                : r.slice(0, -1) + v;
    }
    if (n && /^[aiueoy]/.test(r)) o += "'";
    n = c == 'ん';
    if (g) {
      r = (r[0] == 'c' ? 't' : r[0]) + r;
      g = 0;
    }
    o += r;
  }
  return o;
}
/* a word's reading for the reading aid: particles は/へ are read wa/e, and words missing from the dictionary
   (new loanwords, names, slang) are read as written when they are all kana */
const jaR = k =>
  k.pos == '助詞' && (k.surface_form == 'は' || k.surface_form == 'へ')
    ? k.surface_form == 'は'
      ? 'わ'
      : 'え'
    : k.reading && k.reading != '*'
      ? hira(k.reading)
      : /^[\u3041-\u3096\u30a1-\u30f6\u30fc]+$/.test(k.surface_form)
        ? hira(k.surface_form)
        : '';
const romKo = s =>
  [...s]
    .map(c => {
      const n = c.charCodeAt(0) - 44032;
      if (n < 0 || n > 11171) return c;
      return (
        ['g', 'kk', 'n', 'd', 'tt', 'r', 'm', 'b', 'pp', 's', 'ss', '', 'j', 'jj', 'ch', 'k', 't', 'p', 'h'][
          (n / 588) | 0
        ] +
        [
          'a',
          'ae',
          'ya',
          'yae',
          'eo',
          'e',
          'yeo',
          'ye',
          'o',
          'wa',
          'wae',
          'oe',
          'yo',
          'u',
          'wo',
          'we',
          'wi',
          'yu',
          'eu',
          'ui',
          'i',
        ][((n % 588) / 28) | 0] +
        [
          '',
          'k',
          'kk',
          'ks',
          'n',
          'nj',
          'nh',
          't',
          'l',
          'lg',
          'lm',
          'lb',
          'ls',
          'lt',
          'lp',
          'lh',
          'm',
          'p',
          'ps',
          't',
          't',
          'ng',
          't',
          't',
          'k',
          't',
          'p',
          'h',
        ][n % 28]
      );
    })
    .join('');
const RU = {
  а: 'a',
  б: 'b',
  в: 'v',
  г: 'g',
  д: 'd',
  е: 'e',
  ё: 'yo',
  ж: 'zh',
  з: 'z',
  и: 'i',
  й: 'y',
  к: 'k',
  л: 'l',
  м: 'm',
  н: 'n',
  о: 'o',
  п: 'p',
  р: 'r',
  с: 's',
  т: 't',
  у: 'u',
  ф: 'f',
  х: 'kh',
  ц: 'ts',
  ч: 'ch',
  ш: 'sh',
  щ: 'shch',
  ъ: '',
  ы: 'y',
  ь: '',
  э: 'e',
  ю: 'yu',
  я: 'ya',
  і: 'i',
  ї: 'yi',
  є: 'ye',
};
const romRu = s => [...s.toLowerCase()].map(c => RU[c] ?? c).join('');
const LS = new Map(),
  ld = u =>
    LS.get(u) ||
    (LS.set(
      u,
      new Promise((ok, no) => {
        const s = E('script');
        s.src = u;
        s.onload = ok;
        s.onerror = no;
        document.head.append(s);
      }),
    ),
    LS.get(u));
async function ensure(l) {
  if (l == 'ja' && !KT) {
    await ld(X.runtime.getURL('lib/kuromoji/kuromoji.js'));
    KT = await new Promise((ok, no) =>
      kuromoji.builder({ dicPath: 'lib/kuromoji/dict/' }).build((e, t) => (e ? no(e) : ok(t))),
    );
  }
  if (l == 'zh' && !PY) {
    await ld(X.runtime.getURL('lib/pinyin-pro.js'));
    PY = pinyinPro;
  }
}
function toks(t, l) {
  if (l == 'ja' && KT)
    return KT.tokenize(t).map(k => ({ s: k.surface_form, r: jaR(k) }));
  try {
    return [...new Intl.Segmenter(l, { granularity: 'word' }).segment(t)].map(x => ({ s: x.segment }));
  } catch {
    return t.split(/(\s+)/).map(s => ({ s }));
  }
}
function rdg(k, l) {
  const m = S.rd;
  if (m == 'off') return '';
  if (l == 'ja') return k.r && (m == 'rom' ? romaji(k.r) : /[一-鿿]/.test(k.s) ? k.r : '');
  if (!isNL(k.s)) return '';
  if (l == 'zh') return PY ? PY.pinyin(k.s, { toneType: 'symbol' }) : '';
  if (l == 'ko') return romKo(k.s);
  return /[Ѐ-ӿ]/.test(k.s) ? romRu(k.s) : '';
}
function fill(el, t, l) {
  el.replaceChildren(
    ...toks(t, l).map(k => {
      const r = rdg(k, l);
      if (!r) return k.s;
      const ru = E('ruby');
      ru.append(k.s, E('rt', '', r));
      return ru;
    }),
  );
}

/* ---------- translation (for flashcard answers) ---------- */
const J = async u => {
    const r = await fetch(u, { credentials: 'omit' });
    if (!r.ok) throw Error('HTTP ' + r.status);
    return r.json();
  },
  Q = encodeURIComponent;
const ENG = {
  google: async (q, s, t) =>
    (await J(`https://translate.googleapis.com/translate_a/single?client=gtx&sl=${s == 'auto' ? s : Q(L(s))}&tl=${Q(L(t))}&dt=t&q=${Q(q)}`))[0]
      .map(x => x[0])
      .join(''),
  mymemory: async (q, s, t) =>
    (await J(`https://api.mymemory.translated.net/get?q=${Q(q.slice(0, 480))}&langpair=${Q(L(s == 'auto' ? detect(q) : s) + '|' + L(t))}`))
      .responseData.translatedText,
  firefox: async (q, s, t) => {
    const r = await X.runtime.sendMessage({ type: 'tr', eng: 'firefox', q, sl: s, tl: t });
    if (!r) throw Error('on-device translation is unavailable');
    if (r.via == 'none') throw Error(r.note + ' Choose another engine in Settings to translate it online.');
    return r.t;
  },
};
const EN = () => (ENG[S.eng] ? S.eng : 'firefox');

/* ---------- offline dictionaries (read by the background services for the Dictionary engine) ---------- */
/* ---------- dictionaries ---------- */
const idb = new Promise((ok, no) => {
  const r = indexedDB.open('pr', 1);
  r.onupgradeneeded = () => r.result.createObjectStore('d', { keyPath: 'id' });
  r.onsuccess = () => ok(r.result);
  r.onerror = no;
});
const tx = async (m, f) => {
  const d = await idb;
  return new Promise((ok, no) => {
    const q = f(d.transaction('d', m).objectStore('d'));
    q.onsuccess = () => ok(q.result);
    q.onerror = no;
  });
};
const MAXD = 600 * 2 ** 20;
const gz = async b => {
  const u = new Uint8Array(b);
  if (!(u[0] == 31 && u[1] == 139)) return b;
  const r = new Blob([b]).stream().pipeThrough(new DecompressionStream('gzip')).getReader(),
    parts = [];
  let n = 0;
  for (;;) {
    const { done, value } = await r.read();
    if (done) break;
    n += value.length;
    if (n > MAXD) {
      r.cancel().catch(() => {});
      throw Error('file is too large when decompressed');
    }
    parts.push(value);
  }
  const o = new Uint8Array(n);
  let p = 0;
  for (const x of parts) {
    o.set(x, p);
    p += x.length;
  }
  return o.buffer;
};
function register(D) {
  D.map = new Map();
  D.keys.forEach((k, i) => {
    k = k.toLowerCase();
    (D.map.get(k) || D.map.set(k, []).get(k)).push(i);
  });
  DICTS = DICTS.filter(d => d.id != D.id).concat(D);
  listDicts();
}
function listDicts() {
  $('#dl').replaceChildren(
    ...(DICTS.length ? DICTS : [{ name: 'No dictionaries yet' }]).map(D => {
      const r = E('div', '', D.name + (D.keys ? ` (${D.keys.length.toLocaleString()} entries) ` : ' '));
      if (D.keys) {
        const b = E('button', '', 'Remove');
        b.onclick = async () => {
          await tx('readwrite', s => s.delete(D.id));
          X.runtime.sendMessage({ type: 'dictsChanged' }).catch(() => {});
          DICTS = DICTS.filter(x => x != D);
          listDicts();
        };
        r.append(b);
      }
      return r;
    }),
  );
}
async function stardict(n, x) {
  const I = {};
  (await x.ifo.text()).split('\n').forEach(l => {
    const i = l.indexOf('=');
    if (i > 0) I[l.slice(0, i).trim()] = l.slice(i + 1).trim();
  });
  if (!x.idx || !x.dict) throw Error('needs .idx and .dict files');
  const idx = new DataView(await gz(await x.idx.arrayBuffer())),
    buf = await gz(await x.dict.arrayBuffer()),
    w = I.idxoffsetbits == 64,
    u = new Uint8Array(idx.buffer),
    td = new TextDecoder(),
    keys = [],
    off = [],
    len = [];
  for (let p = 0; p < u.length;) {
    let e = p;
    while (e < u.length && u[e]) e++;
    if (e + 1 + (w ? 12 : 8) > u.length) break;
    keys.push(td.decode(u.subarray(p, e)));
    p = e + 1;
    off.push(w ? Number(idx.getBigUint64(p)) : idx.getUint32(p));
    p += w ? 8 : 4;
    len.push(idx.getUint32(p));
    p += 4;
  }
  return {
    id: n,
    name: I.bookname || n,
    keys,
    off: Uint32Array.from(off),
    len: Uint32Array.from(len),
    buf,
    sts: I.sametypesequence || '',
  };
}
async function plain(n, f) {
  const b = await gz(await f.arrayBuffer()),
    u = new Uint8Array(b),
    t = new TextDecoder(u[0] == 255 && u[1] == 254 ? 'utf-16le' : u[0] == 254 && u[1] == 255 ? 'utf-16be' : 'utf-8')
      .decode(b)
      .replace(/^\uFEFF/, ''),
    ext = f.name
      .replace(/\.(dz|gz)$/i, '')
      .split('.')
      .pop()
      .toLowerCase(),
    keys = [],
    defs = [];
  let name = n;
  if (ext == 'dsl') {
    name = (t.match(/^#NAME\s+"(.*)"/m) || [])[1] || n;
    let hw = [],
      bd = [];
    const fl = () => {
      const d = bd
        .join('\n')
        .replace(/\[[^\]]*\]/g, '')
        .replace(/\{\{.*?\}\}/g, '')
        .trim();
      hw.forEach(h => {
        keys.push(h);
        defs.push(d);
      });
      hw = [];
      bd = [];
    };
    for (const l of t.split(/\r?\n/)) {
      if (l[0] == '#' || !l.trim()) continue;
      if (/^\s/.test(l)) bd.push(l.trim());
      else {
        if (bd.length) fl();
        hw.push(l.trim().replace(/\{.*?\}/g, ''));
      }
    }
    fl();
  } else if (ext == 'json') {
    const o = JSON.parse(t);
    (Array.isArray(o)
      ? o.map(x => [x.word || x.term || x.w, x.def || x.definition || x.meaning || x.d])
      : Object.entries(o)
    ).forEach(([k, v]) => {
      keys.push(String(k));
      defs.push(typeof v == 'string' ? v : JSON.stringify(v));
    });
  } else {
    const sep = ext == 'csv' ? ',' : '\t';
    t.split(/\r?\n/).forEach(l => {
      const i = l.indexOf(sep);
      if (i > 0) {
        keys.push(l.slice(0, i).trim());
        defs.push(
          l
            .slice(i + 1)
            .replace(/\\n/g, '\n')
            .trim(),
        );
      }
    });
  }
  if (!keys.length) throw Error('no entries found');
  return { id: n, name, keys, defs };
}
$('#df').onchange = async e => {
  const g = {};
  for (const f of e.target.files) {
    const m = f.name.match(/^(.*?)\.(ifo|idx|dict|syn|dsl|tsv|csv|txt|json)(\.dz|\.gz)?$/i);
    if (m) (g[m[1]] ??= {})[m[2].toLowerCase()] = f;
  }
  for (const [n, x] of Object.entries(g)) {
    if (x.syn && !x.ifo) continue;
    if (!x.ifo && !x.dsl && !x.tsv && !x.csv && !x.txt && !x.json) continue;
    try {
      const D = await (x.ifo ? stardict(n, x) : plain(n, x.dsl || x.tsv || x.csv || x.txt || x.json));
      await tx('readwrite', s => s.put(D));
      register(D);
      X.runtime.sendMessage({ type: 'dictsChanged' }).catch(() => {});
    } catch (err) {
      st(n + ': ' + err.message);
    }
  }
  e.target.value = '';
};
idb
  .then(() => tx('readonly', s => s.getAll()))
  .then(a => a.forEach(register))
  .catch(() => {});

/* ---------- saved words and flashcards ---------- */
let WORDS = [],
  Q_ = [],
  VL = null;
const loadWords = () => {
  try {
    WORDS = JSON.parse(localStorage.getItem('pr_w') || '[]') || [];
  } catch {
    WORDS = [];
  }
};
loadWords();
const saveW = () => {
    try {
      localStorage.setItem('pr_w', JSON.stringify(WORDS));
    } catch {
      st('Word list storage is full');
    }
  },
  /* practice language: chosen in the menu, else the language of the word looked up most recently */
  VLang = () => VL || (WORDS.length ? WORDS.reduce((a, b) => ((b.last || 0) > (a.last || 0) ? b : a)).l : S.sl != 'auto' ? S.sl : 'en'),
  WL = () => WORDS.filter(w => w.l == VLang()),
  dueW = () => WL().filter(w => w.due <= Date.now()),
  okSaved = w => w && w.a && (w.tl || S.tl) == S.tl;
function langSel(sel) {
  const c = VLang();
  sel.replaceChildren();
  for (const v of new Set([c, ...WORDS.map(w => w.l)])) {
    const o = E('option', '', lname(v));
    o.value = v;
    sel.append(o);
  }
  sel.value = c;
}
$('#pl').onchange = $('#wl').onchange = e => {
  VL = e.target.value;
  fillVoices();
  show(e.target.id == 'pl' ? 'practice' : 'words');
};
const count = () => ($('#nav [data-v=practice]').textContent = `Practice (${dueW().length}/${WL().length})`);
function grade(w, g) {
  const D = 864e5;
  w.rv = Date.now();
  w.ease = w.ease || 2.5;
  if (g == 0) {
    w.ivl = 0;
    w.due = Date.now() + 6e5;
    w.ease = Math.max(1.3, w.ease - 0.2);
  } else {
    w.ivl = Math.round(g == 2 ? Math.max(4, (w.ivl || 1) * w.ease * 1.5) : w.ivl ? w.ivl * w.ease : 1);
    w.due = Date.now() + w.ivl * D;
  }
}
function startPractice() {
  Q_ = dueW().sort((a, b) => a.due - b.due);
  cards();
}
function cards() {
  const box = $('#pdb');
  langSel($('#pl'));
  count();
  box.replaceChildren();
  $('#pc').textContent = Q_.length ? Q_.length + ' in this session' : '';
  const w = Q_[0];
  if (!w) {
    box.append(
      E('p', '', WL().length ? 'No cards are due right now.' : 'Words and phrases you look up in reading mode are added here automatically.'),
    );
    if (WL().length) {
      const b = E('button', '', 'Review all words');
      b.onclick = () => {
        Q_ = WL().sort(() => Math.random() - 0.5);
        cards();
      };
      box.append(b);
    }
    return;
  }
  const c = E('div', 'card'),
    f = E('div', 'big', w.t),
    back = E('div', 'back'),
    row = E('div', 'row'),
    shw = E('button', 'p', 'Show answer');
  back.hidden = row.hidden = true;
  ensure(bl(w.l))
    .catch(() => {})
    .then(() => fill(f, w.t, bl(w.l)));
  const k = E('button', 'say', '🔊');
  k.title = 'Listen';
  k.onclick = () => speak(w.t, w.l);
  c.append(f, k);
  if (w.c) {
    const x = E('div', 'ctx'),
      i = w.c.toLowerCase().indexOf(w.t.toLowerCase());
    if (i < 0) x.textContent = w.c;
    else x.append(w.c.slice(0, i), E('b', '', w.c.slice(i, i + w.t.length)), w.c.slice(i + w.t.length));
    c.append(x);
  }
  c.append(back);
  [
    ['Again', 0],
    ['Good', 1],
    ['Easy', 2],
  ].forEach(([n, g]) => {
    const b = E('button', g == 1 ? 'p' : '', n);
    b.onclick = () => {
      loadWords();   // reading mode in another tab may have changed the list
      const x = WORDS.find(y => y.k == w.k) || w;
      grade(x, g);
      saveW();
      Q_.shift();
      if (!g) Q_.push(x);
      Q_ = Q_.map(y => WORDS.find(z => z.k == y.k)).filter(Boolean);
      cards();
    };
    row.append(b);
  });
  shw.onclick = async () => {
    shw.hidden = true;
    back.hidden = row.hidden = false;
    back.textContent = '…';
    if (!okSaved(w))
      try {
        w.a = await ENG[EN()](w.t, w.l, S.tl);
        w.tl = S.tl;
        const x = WORDS.find(y => y.k == w.k);
        if (x && x !== w) Object.assign(x, { a: w.a, tl: w.tl });
        saveW();
      } catch (e) {
        st(String(e.message || e));
      }
    back.replaceChildren(E('div', '', w.a || '(translation unavailable)'));
    if (w.d) back.append(E('div', 'def', w.d));
  };
  box.append(c, shw, row);
}
function wlist() {
  langSel($('#wl'));
  count();
  const box = $('#wdb');
  box.replaceChildren();
  if (!WL().length) box.append(E('p', 'mut', 'No saved words in this language yet.'));
  WL()
    .sort((a, b) => (b.last || 0) - (a.last || 0))
    .forEach(w => {
      const r = E('div', 'wr'),
        x = E('button', '', '×');
      x.title = 'Remove';
      x.onclick = () => {
        loadWords();
        WORDS = WORDS.filter(y => y.k != w.k);
        Q_ = Q_.filter(y => y.k != w.k);
        saveW();
        wlist();
      };
      r.append(E('span', '', w.t + (w.a ? ' — ' + w.a : '')), E('small', '', '×' + w.n), x);
      box.append(r);
    });
}
$('#wx').onclick = () => {
  const a = E('a');
  a.href = URL.createObjectURL(
    new Blob([WL().map(w => [w.t, w.a || '', w.d || '', w.c || ''].map(x => x.replace(/[\t\n]+/g, ' ')).join('\t')).join('\n')], {
      type: 'text/tab-separated-values',
    }),
  );
  a.download = 'words-' + VLang() + '.tsv';
  a.click();
};

/* ---------- text to speech: device voices (local or web) or Google online voice ---------- */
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
let AU,
  SPK = 0;
const hasTTS = 'speechSynthesis' in window;
function fillVoices() {
  const sel = $('#tts'),
    b = L(VLang()).toLowerCase().split('-')[0],
    vs = hasTTS ? speechSynthesis.getVoices().filter(v => v.lang.toLowerCase().replace('_', '-').startsWith(b)) : [];
  sel.replaceChildren();
  const add = (v, n) => {
    const o = E('option', '', n);
    o.value = v;
    sel.append(o);
  };
  add('auto', 'Automatic (this device)');
  add('online', 'Online voice (Google)');
  vs.forEach(v => add('v:' + v.voiceURI, voiceLabel(v)));
  if (S.tts && ![...sel.options].some(o => o.value == S.tts)) add(S.tts, 'Voice for another language');
  sel.value = S.tts || 'auto';
}
if (hasTTS) speechSynthesis.addEventListener('voiceschanged', fillVoices);
const chunk = t => {
  const o = [];
  let c = '';
  for (const x of t.match(/[^.!?。！？]+[.!?。！？]*\s*/g) || [t]) {
    if ((c + x).length > 180 && c) {
      o.push(c);
      c = '';
    }
    c += x;
    while (c.length > 180) {
      o.push(c.slice(0, 180));
      c = c.slice(180);
    }
  }
  if (c.trim()) o.push(c);
  return o;
};
function stopSpeak() {
  SPK++;
  try {
    speechSynthesis.cancel();
  } catch {}
  try {
    AU?.pause();
  } catch {}
  AU = null;
}
function speak(t, l) {
  stopSpeak();
  const id = SPK,
    m = S.tts || 'auto';
  if (m == 'online') {
    const q = chunk(t);
    let i = 0;
    const nx = () => {
      if (id != SPK || i >= q.length) return;
      AU = new Audio(`https://translate.google.com/translate_tts?ie=UTF-8&client=tw-ob&tl=${Q(L(l))}&q=${Q(q[i++])}`);
      AU.referrerPolicy = 'no-referrer';
      AU.onended = nx;
      AU.onerror = () => id == SPK && st('Online speech failed; choose a device voice in Settings.');
      AU.play().catch(() => AU && AU.onerror());
    };
    return nx();
  }
  if (!hasTTS) return st('This browser has no built-in voices. To use Google’s online voice, choose it in Settings.');
  voicesReady().then(vs => {
    if (id != SPK) return;
    const v = voiceFor(vs, m, l);
    if (!v) return st(noVoiceNote(vs, lname(l)).replace(/under Voice\.$/, 'under Voice in Settings.'));
    const u = new SpeechSynthesisUtterance(t);
    u.lang = v.lang || L(l);
    u.voice = v;
    speechSynthesis.speak(u);
  });
}


/* ---------- reading list (library.js keeps it in IndexedDB; importers.js reads files) ---------- */
const FMT = { web: 'Web', html: 'HTML', txt: 'Text', md: 'Markdown', epub: 'EPUB', pdf: 'PDF', docx: 'Word', odt: 'OpenDocument', fb2: 'FB2', rtf: 'RTF', mobi: 'Kindle', text: 'Text' };
let LIST = [];
const detectDoc = d =>
  X.runtime.sendMessage({ type: 'detect', text: d.blocks.slice(0, 40).map(b => b.t).join(' ').slice(0, 3000), hint: d.lang || '' })
    .then(l => MRSLib.langOf(l) || d.lang, () => d.lang || detect(d.blocks[0].t));
async function showList() {
  try {
    LIST = await MRSLib.list();
  } catch (e) {
    $('#ldb').replaceChildren(E('p', 'mut', 'The reading list cannot be opened in this browser window (' + (e.message || e) + ').'));
    return;
  }
  const sel = $('#ll'), langs = [...new Set(LIST.map(d => d.lang || ''))].sort((a, b) => lname(a).localeCompare(lname(b)));
  const was = sel.value || S.ll || '';
  sel.replaceChildren(E('option', '', 'All (' + LIST.length + ')'));
  sel.firstChild.value = '';
  for (const l of langs) {
    const o = E('option', '', (l ? lname(l) : 'Unknown') + ' (' + LIST.filter(d => (d.lang || '') == l).length + ')');
    o.value = l || '?';
    sel.append(o);
  }
  sel.value = [...sel.options].some(o => o.value == was) ? was : '';
  const want = sel.value, box = $('#ldb');
  box.replaceChildren();
  const items = LIST.filter(d => !want || (d.lang || '?') == want);
  if (!items.length) box.append(E('p', 'mut', LIST.length ? 'Nothing in this language.' : 'Your reading list is empty.'));
  for (const d of items) {
    const r = E('div', 'li-row'), a = E('a', 'li-t', d.title), info = E('div', 'mut small');
    a.href = 'reader.html?id=' + encodeURIComponent(d.id);
    const src = d.url ? (() => { try { return new URL(d.url).hostname.replace(/^www\./, '') } catch { return '' } })() : d.file;
    const pct = d.n > 1 && d.pos ? Math.round((d.pos / (d.n - 1)) * 100) : 0;
    info.textContent = [FMT[d.fmt] || '', src, d.lang ? lname(d.lang).split(' – ')[0] : '', Math.max(1, Math.round(d.chars / 1500)) + ' min' + (d.chars > 90000 ? ' (' + Math.round(d.chars / 90000) + ' h)' : ''), d.imgN ? d.imgN + (d.imgN == 1 ? ' image' : ' images') : '', pct ? pct + '% read' : '']
      .filter(Boolean).join(' · ');
    const x = E('button', '', '×');
    x.title = 'Remove from the reading list';
    x.setAttribute('aria-label', 'Remove ' + d.title);
    x.onclick = () => {
      if (x.dataset.sure) return MRSLib.remove(d.id).then(showList);
      x.dataset.sure = '1';
      x.textContent = 'Remove?';
      setTimeout(() => { if (x.isConnected) { delete x.dataset.sure; x.textContent = '×' } }, 4000);
    };
    const body = E('div', 'li-b');
    body.append(a, info);
    if (pct) { const bar = E('div', 'li-p'); bar.style.setProperty('--p', pct + '%'); body.append(bar) }
    r.append(body, x);
    box.append(r);
  }
  /* items saved from web pages before their language was known */
  for (const d of LIST.filter(d => !d.lang).slice(0, 5))
    MRSLib.get(d.id).then(full => full && detectDoc(full)).then(l => { if (l) { d.lang = l; return MRSLib.update(d.id, { lang: l }).then(() => !$('#v-list').hidden && showList()) } }).catch(() => {});
}
/* "Import images": off unless switched on; kept in storage.local so the background sees it when saving pages */
X.storage.local.get('limg').then(o => { $('#limg').checked = !!(o && o.limg === true) }, () => {});
$('#limg').onchange = e => X.storage.local.set({ limg: e.target.checked });
$('#ll').onchange = e => { S.ll = e.target.value; save(); showList() };
$('#lf').accept = MRSImport.ACCEPT;
$('#lb').onclick = () => $('#lf').click();
async function importFiles(files) {
  const lp = $('#lp');
  lp.hidden = false;
  const done = [], bad = [];
  for (const f of files) {
    lp.textContent = 'Reading ' + f.name + '…';
    try {
      const r = await MRSImport.readFile(f, { images: $('#limg').checked });
      const d = MRSLib.clean(Object.assign(r, { id: null, pos: 0, added: 0, opened: 0 }));
      if (!d) throw Error('no readable text found');
      d.lang = await detectDoc(d);
      await MRSLib.add(d);
      done.push(d);
    } catch (e) {
      bad.push(f.name + ': ' + String((e && e.message) || e));
    }
  }
  lp.textContent = (done.length ? 'Added: ' + done.map(d => d.title).join(', ') + '.' : '') + (bad.length ? ' Could not add ' + bad.join('; ') + '.' : '');
  if (S.ll && done.length && !done.some(d => d.lang == S.ll)) { S.ll = ''; $('#ll').value = ''; save() }
  showList();
}
$('#lf').onchange = e => { const f = [...e.target.files]; e.target.value = ''; if (f.length) importFiles(f) };
const vl = $('#v-list');
vl.addEventListener('dragover', e => { if (e.dataTransfer && [...e.dataTransfer.types].includes('Files')) { e.preventDefault(); vl.classList.add('drop') } });
vl.addEventListener('dragleave', e => { if (e.target === vl) vl.classList.remove('drop') });
vl.addEventListener('drop', e => { e.preventDefault(); vl.classList.remove('drop'); const f = [...e.dataTransfer.files]; if (f.length) importFiles(f) });
/* the reading list of versions before 2.4.0 (articles only; their YouTube items can no longer be opened) */
(async () => {
  if (localStorage.getItem('pr_lm')) return;
  let old = [];
  try { old = JSON.parse(localStorage.getItem('pr_l') || '[]') } catch {}
  for (const o of Array.isArray(old) ? old : []) {
    if (!o || o.type == 'v') continue;
    const d = MRSLib.clean({ ...o, id: null, fmt: o.url && /^https?:/.test(o.url) ? 'web' : 'text', added: typeof o.id == 'number' ? o.id : 0 });
    if (d) await MRSLib.add(d).catch(() => {});
  }
  localStorage.setItem('pr_lm', '1');
  if (!$('#v-list').hidden) showList();
})();

/* ---------- export / import progress ---------- */
$('#kx').onclick = async () => {
  loadWords();
  const out = { app: globalThis.__mrsApp || 'polyglot-reader', v: 1, at: Date.now(), words: WORDS, lib: [] };
  try {
    for (const m of await MRSLib.list()) { const d = await MRSLib.get(m.id); if (d) out.lib.push(await MRSLib.toBackup(d)) }
  } catch {}
  const a = E('a');
  a.href = URL.createObjectURL(new Blob([JSON.stringify(out)], { type: 'application/json' }));
  a.download = 'multilingual-reading-progress-' + new Date().toISOString().slice(0, 10) + '.json';
  a.click();
  $('#km').textContent = `Exported ${WORDS.length} words and ${out.lib.length} reading-list items.`;
};
$('#ki2').onclick = () => $('#ki').click();
const okLang = c => typeof c == 'string' && /^[a-z]{2,3}(-[A-Za-z0-9]{2,8})?$/.test(c),
  str = (v, n) => (typeof v == 'string' ? v.slice(0, n) : undefined),
  num = v => (typeof v == 'number' && isFinite(v) ? v : undefined);
function cleanWord(w) {
  if (!w || typeof w != 'object' || typeof w.t != 'string' || !w.t.trim() || !okLang(w.l)) return null;
  const t = w.t.slice(0, 200);
  return {
    k: w.l + '|' + t.toLowerCase(),
    t,
    l: w.l,
    b: str(w.b, 200) || '',
    c: str(w.c, 1000) || '',
    a: str(w.a, 2000),
    d: str(w.d, 4000),
    tl: okLang(w.tl) ? w.tl : undefined,
    n: Math.max(1, num(w.n) || 1),
    at: num(w.at) || Date.now(),
    last: num(w.last) || 0,
    due: num(w.due) ?? Date.now(),
    ivl: Math.max(0, num(w.ivl) || 0),
    ease: Math.min(5, Math.max(1.3, num(w.ease) || 2.5)),
    rv: num(w.rv),
  };
}
$('#ki').onchange = async e => {
  try {
    const o = JSON.parse(await e.target.files[0].text());
    if (!o || !['polyglot-reader', 'multilingual-reading-system'].includes(o.app)) throw 0;   // Firefox and Chrome backups
    loadWords();
    let nw = 0;
    const ws = (Array.isArray(o.words) ? o.words : []).map(cleanWord),
      bad = ws.filter(x => !x).length;
    for (const w of ws.filter(Boolean)) {
      const x = WORDS.find(y => y.k == w.k);
      if (!x) {
        WORDS.push(w);
        nw++;
        continue;
      }
      const win = (w.rv || 0) > (x.rv || 0) || ((w.rv || 0) == (x.rv || 0) && (w.n || 0) > (x.n || 0)) ? w : x,
        lose = win === w ? x : w;
      Object.assign(x, {
        ...lose,
        ...win,
        n: Math.max(w.n || 0, x.n || 0),
        at: Math.min(w.at || 1e15, x.at || 1e15),
        last: Math.max(w.last || 0, x.last || 0),
        a: win.a || lose.a,
        d: win.d || lose.d,
        c: win.c || lose.c,
      });
    }
    saveW();
    count();
    /* reading list: same web address or same file = same item (keeps the further reading position) */
    let nl = 0, badL = 0;
    const have = await MRSLib.list().catch(() => []);
    for (const x of Array.isArray(o.lib) ? o.lib : []) {
      if (x && x.type == 'v') continue;   // YouTube items from versions before 2.4.0
      const d = x && typeof x == 'object' ? MRSLib.clean({ ...(await MRSLib.fromBackup(x)), id: null, fmt: x.fmt ? x.fmt : x.url ? 'web' : 'text' }) : null;
      if (!d) { badL++; continue }
      if (!have.some(m => (d.url && m.url == d.url) || (d.file && m.file == d.file && m.chars == d.chars))) nl++;
      await MRSLib.add(d);
    }
    $('#km').textContent = `Imported ${nw} new words and ${nl} new reading-list items (existing ones were merged).` + (bad + badL ? ` Skipped ${bad + badL} invalid entries.` : '');
  } catch {
    $('#km').textContent = 'That is not a Multilingual Reading System progress file.';
  }
  e.target.value = '';
};

/* reading mode saves words and settings through the background services (same storage) */
addEventListener('storage', e => {
  try {
    if (e.key == 'pr_w') {
      loadWords();
      if (!$('#v-words').hidden) wlist();
      else count();
    } else if (e.key == 'pr_s') {
      Object.assign(S, JSON.parse(e.newValue || '{}') || {});
      showSettings();
      rdSize();
    }
  } catch {}
});
/* the reading-mode panel's Practice button opens this page (or focuses it) with #practice */
X.runtime.onMessage.addListener(m => {
  if (m && m.type == 'showView') show(m.view);
});
addEventListener('hashchange', () => show(location.hash.slice(1)));
/* Chrome version: Mozilla's model storage is an optional host permission, asked for here (it needs a click) */
const OPT = (X.runtime.getManifest().optional_host_permissions || []).filter(o => o.includes('translations-data'));
const permCheck = () => (OPT.length && X.permissions ? X.permissions.contains({ origins: OPT }) : Promise.resolve(true)).then(ok => { $('#perm').hidden = ok }, () => {});
$('#permok').onclick = () => X.permissions.request({ origins: OPT }).then(ok => { $('#perm').hidden = ok; if (ok) st('Done. Tap a word again to translate it on this device.') }, e => st(String(e.message || e)));
permCheck();
addEventListener('focus', permCheck);
showSettings();
show(location.hash.slice(1));
X.storage.local.get('appView').then(o => {
  if (o && o.appView) {
    X.storage.local.remove('appView');
    show(o.appView);
  }
}).catch(() => {});
