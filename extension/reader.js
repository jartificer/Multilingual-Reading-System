const X = globalThis.__mrsX || globalThis.browser || globalThis.chrome;

const $ = s => document.querySelector(s),
  E = (t, c, x) => {
    const e = document.createElement(t);
    if (c) e.className = c;
    if (x != null) e.textContent = x;
    return e;
  };
let S = {
  sl: 'auto',
  tl: 'en',
  eng: 'google',
  rd: 'off',
  tm: false,
  tab: 'dict',
  ...JSON.parse(localStorage.getItem('pr_s') || '{}'),
};
const save = () => {
  localStorage.setItem('pr_s', JSON.stringify(S));
  try {
    X.storage.local.set({ sl: S.sl });
  } catch {}
};
let cur,
  yt,
  KT,
  PY,
  DICTS = [],
  LIB = [],
  pn = 0,
  pend;
try {
  LIB = JSON.parse(localStorage.getItem('pr_l') || '[]');
} catch {}
const dc = $('#doc'),
  vid = $('#vid'),
  pop = $('#pop'),
  st = t => ($('#st').textContent = t);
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
const bl = l => (l == 'zh-TW' ? 'zh' : l);
const opts = LG.map(([c, n]) => `<option value=${c}>${n}</option>`).join('');
const mkOpts = (sel, auto) => {
  sel.replaceChildren();
  if (auto) {
    const o = E('option', '', 'Source: auto');
    o.value = 'auto';
    sel.append(o);
  }
  for (const [c, n] of LG) {
    const o = E('option', '', n);
    o.value = c;
    sel.append(o);
  }
};
mkOpts($('#sl'), 1);
mkOpts($('#tl'));
const FF = /Firefox\//.test(navigator.userAgent),
  addOpt = (v, n, first) => {
    const o = E('option', '', n);
    o.value = v;
    first ? $('#eng').prepend(o) : $('#eng').append(o);
  };
if ('Translator' in self) addOpt('browser', 'Browser on-device');
addOpt('dict', 'Dictionary', 1);
addOpt('firefox', 'On device', 1);
if (!S.engUser || S.eng == 'lingva') S.eng = 'firefox';
for (const k of ['sl', 'tl', 'eng', 'rd']) {
  $('#' + k).value = S[k];
  $('#' + k).onchange = e => {
    S[k] = e.target.value;
    if (k == 'eng') S.engUser = 1;
    save();
    if (k == 'sl') {
      VL = null;
      updBtn();
      fillVoices();
    }
    if (k == 'sl' || k == 'rd') cur && render(cur);
    else retrans();
  };
}
$('#tm').checked = S.tm;
$('#tm').onchange = e => {
  S.tm = e.target.checked;
  save();
  retrans();
};
$('#tg').value = S.tg || 'par';
$('#tg').onchange = e => {
  S.tg = e.target.value;
  save();
  retrans();
};
/* ---------- language helpers ---------- */
const detect = t =>
  /[\u3040-\u30ff]/.test(t)
    ? 'ja'
    : /[\uac00-\ud7af]/.test(t)
      ? 'ko'
      : /[\u4e00-\u9fff]/.test(t)
        ? 'zh'
        : /[\u0400-\u04ff]/.test(t)
          ? 'ru'
          : /[\u0600-\u06ff]/.test(t)
            ? 'ar'
            : /[\u0370-\u03ff]/.test(t)
              ? 'el'
              : /[\u0e00-\u0e7f]/.test(t)
                ? 'th'
                : /[\u0900-\u097f]/.test(t)
                  ? 'hi'
                  : 'en';
const curLang = () => (S.sl != 'auto' ? S.sl : cur?.lang || 'en'),
  isNL = s => /[^\x00-\u024f\u2000-\u206f]/.test(s) && /\p{L}/u.test(s),
  L = c => (c == 'zh' ? 'zh-CN' : c);
const KM = {};
'あa いi うu えe おo かka きki くku けke こko さsa しshi すsu せse そso たta ちchi つtsu てte とto なna にni ぬnu ねne のno はha ひhi ふfu へhe ほho まma みmi むmu めme もmo やya ゆyu よyo らra りri るru れre ろro わwa をo んn がga ぎgi ぐgu げge ごgo ざza じji ずzu ぜze ぞzo だda ぢji づzu でde どdo ばba びbi ぶbu べbe ぼbo ぱpa ぴpi ぷpu ぺpe ぽpo ぁa ぃi ぅu ぇe ぉo'
  .split(' ')
  .forEach(x => (KM[x[0]] = x.slice(1)));
const hira = s => s.replace(/[\u30a1-\u30f6]/g, c => String.fromCharCode(c.charCodeAt(0) - 96));
function romaji(k) {
  k = hira(k);
  let o = '',
    g = 0;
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
      continue;
    }
    if ('ゃゅょ'.includes(k[i + 1])) {
      const v = { ゃ: 'a', ゅ: 'u', ょ: 'o' }[k[++i]];
      r = /^(sh|ch|j)i$/.test(r) ? r.slice(0, -1) + v : r.slice(0, -1) + 'y' + v;
    }
    if (g) {
      r = (r[0] == 'c' ? 't' : r[0]) + r;
      g = 0;
    }
    o += r;
  }
  return o;
}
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
    return KT.tokenize(t).map(k => ({
      s: k.surface_form,
      r: k.reading && k.reading != '*' ? hira(k.reading) : '',
      b: k.basic_form != '*' ? k.basic_form : '',
    }));
  try {
    return [...new Intl.Segmenter(l, { granularity: 'word' }).segment(t)].map(x => ({ s: x.segment }));
  } catch {
    return t.split(/(\s+)/).map(s => ({ s }));
  }
}
function rdg(k, l) {
  const m = S.rd;
  if (m == 'off') return '';
  if (l == 'ja') return k.r && (m == 'rom' ? romaji(k.r) : /[\u4e00-\u9fff]/.test(k.s) ? k.r : '');
  if (!isNL(k.s)) return '';
  if (l == 'zh') return PY ? PY.pinyin(k.s, { toneType: 'symbol' }) : '';
  if (l == 'ko') return romKo(k.s);
  return /[\u0400-\u04ff]/.test(k.s) ? romRu(k.s) : '';
}
function mkSlot(D, k) {
  const x = E('span', 'trl'),
    v = D.tr?.[k];
  x.dataset.s = k;
  if (v) setSlot(x, v);
  return x;
}
function setSlot(x, v) {
  x.textContent = v.t;
  if (v.ff) {
    x.lang = L(curLang());
    x.translate = true;
  } else {
    x.lang = L(S.tl);
    x.translate = false;
  }
}
const isW = x => /[\p{L}\p{N}]/u.test(x);
function fill(el, t, l, groups) {
  const key = t + '|' + l + '|' + S.rd + (KT ? 1 : 0) + (PY ? 1 : 0);
  let D = el.__d;
  if (!D || D.key != key) {
    const tk = toks(t, l),
      ti = [],
      wi = [];
    tk.forEach((k, i) => {
      if (isW(k.s)) {
        wi.push(ti.length);
        ti.push(i);
      } else wi.push(-1);
    });
    let o = 0;
    D = el.__d = { key, tk, ti, wi, off: tk.map(k => (o += k.s.length)) };
  }
  const gs = (groups || []).filter(g => g.b < D.ti.length),
    at = new Map(gs.map(g => [D.ti[g.a], g])),
    sel = new Set();
  gs.forEach(g => {
    for (let i = g.a; i <= g.b; i++) sel.add(i);
  });
  const f = document.createDocumentFragment(),
    sl = new Map(),
    pend = [];
  let tgt = f,
    end = -1;
  if (S.tm && S.tg == 'sent' && el.classList.contains('src')) {
    if (!D.sn) {
      let sg = [];
      try {
        sg = [...new Intl.Segmenter(l, { granularity: 'sentence' }).segment(t)];
      } catch {}
      if (!sg.length) sg = [{ segment: t, index: 0 }];
      D.sn = sg.map(x => ({ s: x.segment.trim(), e: x.index + x.segment.length })).filter(x => x.s);
    }
    let q = 0;
    D.sn.forEach((x, k) => {
      while (q < D.tk.length - 1 && D.off[q] < x.e) q++;
      if (k == D.sn.length - 1) q = D.tk.length - 1;
      (sl.get(q) || sl.set(q, []).get(q)).push(k);
    });
  }
  D.tk.forEach((k, i) => {
    const wi = D.wi[i];
    let node;
    if (wi < 0) {
      node = E('span', 'nt', k.s);
      node.translate = false;
    } else {
      node = E('span', 'w');
      node.translate = false;
      node.dataset.k = wi;
      node.dataset.t = k.s;
      if (k.b) node.dataset.b = k.b;
      if (sel.has(wi)) node.classList.add('sel');
      const r = rdg(k, l);
      if (r) {
        const ru = E('ruby');
        ru.append(k.s, E('rt', '', r));
        node.append(ru);
      } else node.append(k.s);
    }
    const g = at.get(i);
    if (g) {
      const box = E('span', 'ag'),
        base = E('span', 'ab');
      g.ag = box;
      box.append(mkAnn(g), base);
      f.append(box);
      tgt = base;
      end = D.ti[g.b];
    }
    tgt.append(node);
    if (i == end) {
      tgt = f;
      end = -1;
    }
    if (sl.has(i)) pend.push(...sl.get(i));
    if (tgt === f) while (pend.length) f.append(mkSlot(D, pend.shift()));
  });
  el.__sl = sl.size > 0;
  el.replaceChildren(f);
}
/* ---------- translation ---------- */
const J = async u => {
    const r = await fetch(u);
    if (!r.ok) throw Error('HTTP ' + r.status);
    return r.json();
  },
  Q = encodeURIComponent;
const ENG = {
  google: async (q, s, t) =>
    (
      await J(
        `https://translate.googleapis.com/translate_a/single?client=gtx&sl=${s == 'auto' ? s : Q(L(s))}&tl=${Q(L(t))}&dt=t&q=${Q(q)}`,
      )
    )[0]
      .map(x => x[0])
      .join(''),
  mymemory: async (q, s, t) =>
    (
      await J(
        `https://api.mymemory.translated.net/get?q=${Q(q.slice(0, 480))}&langpair=${Q(L(s == 'auto' ? detect(q) : s) + '|' + L(t))}`,
      )
    ).responseData.translatedText,
};
const shownNotes = new Set();
ENG.firefox = async (q, s, t) => {
  const r = await X.runtime.sendMessage({ type: 'tr', eng: 'firefox', q, sl: s, tl: t });
  if (!r) throw Error('on-device translation is unavailable');
  if (r.via == 'none') throw Error(r.note + ' Choose another engine to translate it online.');
  if (r.note && !shownNotes.has(r.note)) {
    shownNotes.add(r.note);
    st(r.note);
  }
  return r.t;
};
const TRC = new Map(),
  mc = c => (c == 'zh-TW' ? 'zh-Hant' : c.split('-')[0]);
async function browserTr(t, s, tl) {
  const k = mc(s) + '>' + mc(tl);
  if (!TRC.has(k)) {
    const o = { sourceLanguage: mc(s), targetLanguage: mc(tl) };
    if ((await Translator.availability(o)) == 'unavailable')
      throw Error('this language pair is not available in your browser');
    TRC.set(
      k,
      Translator.create(o).catch(e => {
        TRC.delete(k);
        throw e;
      }),
    );
  }
  return (await TRC.get(k)).translate(t);
}
if ('Translator' in self) ENG.browser = browserTr;
const EN = () => (ENG[S.eng] ? S.eng : 'firefox');
const TC = new Map();
function tr(q, e) {
  const s = curLang(),
    k = [e, s, S.tl, q].join('|');
  if (!TC.has(k))
    TC.set(
      k,
      ENG[e](q, s, S.tl).catch(x => {
        TC.delete(k);
        throw x;
      }),
    );
  return TC.get(k);
}
const obs = new IntersectionObserver(es => es.forEach(e => e.isIntersecting && S.tm && fillTr(e.target)), {
  rootMargin: '250px',
});
async function fillTr(p) {
  const t = p.querySelector('.tr');
  if (t.dataset.d) return;
  t.dataset.d = 1;
  const src = cur.blocks[p.dataset.i].t;
  if (S.tg == 'sent') {
    const el = p.querySelector('.src');
    if (!el.__sl) relayout(p);
    const D = el.__d;
    if (!D?.sn) {
      delete t.dataset.d;
      return;
    }
    const R = (D.tr = D.tr || {});
    for (let k = 0; k < D.sn.length; k++) {
      if (R[k]) continue;
      let v;
      {
        try {
          v = { t: await tr(D.sn[k].s, EN()) };
        } catch (e) {
          v = { t: '⚠ ' + e.message };
        }
      }
      if (el.__d !== D || D.tr !== R) return;
      R[k] = v;
      const x = el.querySelector(`.trl[data-s="${k}"]`);
      if (x) setSlot(x, v);
    }
    return;
  }
  try {
    t.textContent = await tr(src, EN());
  } catch (e) {
    t.textContent = 'Translation failed: ' + e.message;
    delete t.dataset.d;
  }
}
function retrans() {
  const ff = false;
  dc.classList.toggle('tm', S.tm);
  dc.classList.toggle('sent', S.tg == 'sent');
  document.documentElement.lang = 'en';
  if (ff)
    st(
      'Firefox mode: use Firefox’s Translate button (address bar or menu). The copy under each line gets translated; choose “Show original” to undo.',
    );
  dc.querySelectorAll('.blk').forEach(p => {
    const sr = p.querySelector('.src');
    if (sr.__d) sr.__d.tr = null;
    sr.querySelectorAll('.trl').forEach(x => {
      x.textContent = '';
      x.removeAttribute('lang');
    });
    const t = p.querySelector('.tr');
    t.textContent = '';
    t.removeAttribute('lang');
    delete t.dataset.d;
    obs.unobserve(p);
    obs.observe(p);
  });
}
/* ---------- rendering ---------- */
const fmt = s => Math.floor(s / 60) + ':' + String(Math.floor(s % 60)).padStart(2, '0');
function render(d) {
  PIN = [];
  pop.hidden = true;
  stopSpeak();
  cur = d;
  dc.replaceChildren();
  dc.className = d.type == 'v' ? 'vv' : '';
  d.blocks.forEach((b, i) => {
    const p = E(d.type == 'v' ? 'div' : b.h ? 'h3' : 'p', 'blk');
    p.dataset.i = i;
    if (d.type == 'v') {
      const a = E('a', 'ts', fmt(b.s));
      a.onclick = () => yt?.seekTo?.(b.s, true);
      p.append(a);
    }
    const sc = E('span', 'src');
    const sk = E('a', 'ts sp', '🔊');
    sk.onclick = () => speak(b.t, curLang());
    p.append(sc, sk, E('div', 'tr'));
    dc.append(p);
  });
  const l = bl(curLang()),
    all = () => {
      if (cur !== d) return;
      dc.querySelectorAll('.blk').forEach(p => fill(p.querySelector('.src'), d.blocks[p.dataset.i].t, l));
    };
  all();
  const need = (l == 'ja' && !KT) || (l == 'zh' && !PY && S.rd != 'off');
  if (need) {
    st('Loading reading tools…');
    ensure(l)
      .then(
        () => {
          st('');
          all();
          retrans();
        },
        () => st('Could not load the reading library (offline?). Word lookup still works.'),
      )
      .catch(() => {});
  }
  retrans();
  if (d.type == 'v') player(d.vid);
  else {
    vid.hidden = true;
    vid.replaceChildren();
    yt = null;
  }
  VL = null;
  updBtn();
  fillVoices();
  if (d.pos && d.type != 'v') dc.children[d.pos]?.scrollIntoView();
}
/* how this add-on identifies itself to YouTube's embedded player, as YouTube asks of apps without a web address:
   an https address made of the app's name and its store ID (same value in background.js and sw.js) */
const EMBEDDER = 'https://multilingual-reading-system.' + String(X.runtime.id).toLowerCase().replace(/[^a-z0-9-]+/g, '-') + '/';
let ytF = null,
  ytT = 0,
  ytGot = 0;
function player(id) {
  if (!/^[\w-]{11}$/.test(id || '')) return st('That is not a valid YouTube video.');
  vid.hidden = false;
  vid.replaceChildren();
  const f = E('iframe');
  ytF = f;
  ytT = 0;
  ytGot = 0;
  // YouTube shows "Error 153" unless the embedder identifies itself (see background.js / sw.js for the Referer)
  f.src = 'https://www.youtube.com/embed/' + id + '?enablejsapi=1&rel=0&playsinline=1&widget_referrer=' + encodeURIComponent(EMBEDDER);
  f.referrerPolicy = 'strict-origin-when-cross-origin';
  f.allow = 'autoplay; encrypted-media; picture-in-picture; fullscreen';
  f.allowFullscreen = true;
  vid.append(f);
  const post = o => {
    try {
      f.contentWindow.postMessage(JSON.stringify({ ...o, id: 1, channel: 'widget' }), 'https://www.youtube.com');
    } catch {}
  };
  const iv = setInterval(() => {
    if (ytGot || !f.isConnected) return clearInterval(iv);
    post({ event: 'listening' });
  }, 500);
  yt = {
    seekTo: s => {
      post({ event: 'command', func: 'seekTo', args: [s, true] });
      post({ event: 'command', func: 'playVideo', args: [] });
    },
    getCurrentTime: () => ytT,
  };
}
addEventListener('message', e => {
  if (e.origin != 'https://www.youtube.com' || !ytF || e.source !== ytF.contentWindow) return;
  try {
    const d = JSON.parse(e.data);
    ytGot = 1;
    const t = d.info && d.info.currentTime;
    if (typeof t == 'number') ytT = t;
  } catch {}
});
let last = -1;
setInterval(() => {
  if (cur?.type != 'v' || !yt?.getCurrentTime) return;
  const t = yt.getCurrentTime();
  let i = -1;
  cur.blocks.forEach((b, j) => {
    if (b.s <= t) i = j;
  });
  if (i != last) {
    last = i;
    dc.querySelectorAll('.blk.on').forEach(e => e.classList.remove('on'));
    const p = dc.children[i];
    if (p) {
      p.classList.add('on');
      p.scrollIntoView({ block: 'center', behavior: 'smooth' });
    }
  }
}, 300);
/* ---------- import ---------- */
const isYT = u => /^https:\/\/(www\.|m\.)?youtube\.com\//.test(u),
  ALL = { origins: ['<all_urls>'] };
async function get(u) {
  if (!isYT(u) && !(await X.permissions.contains(ALL))) throw Error('permission to read websites has not been granted');
  let r;
  try {
    r = await fetch(u, { credentials: isYT(u) ? 'include' : 'omit' });
  } catch (e) {
    throw Error('could not reach the site (' + e.message + ')');
  }
  if (!r.ok) throw Error('HTTP ' + r.status);
  const b = await r.arrayBuffer();
  let cs = ((r.headers.get('content-type') || '').match(/charset=([\w-]+)/i) || [])[1];
  if (!cs) cs = (new TextDecoder('latin1').decode(b.slice(0, 3000)).match(/<meta[^>]+charset=["']?([\w-]+)/i) || [])[1];
  try {
    return new TextDecoder(cs || 'utf-8').decode(b);
  } catch {
    return new TextDecoder().decode(b);
  }
}
async function impArticle(u, h) {
  const d = new DOMParser().parseFromString(h ?? (await get(u)), 'text/html'),
    title = d.querySelector('meta[property="og:title"]')?.content || d.title || u;
  d.querySelectorAll('script,style,nav,footer,aside,header,form,noscript,figure,iframe,svg').forEach(e => e.remove());
  let c = d.querySelector('article,[role=main],main');
  if (!c) {
    let best = 0;
    d.querySelectorAll('div,section').forEach(e => {
      const n = [...e.children].filter(x => x.tagName == 'P').length;
      if (n > best) {
        best = n;
        c = e;
      }
    });
  }
  const b = [...(c || d.body).querySelectorAll('h1,h2,h3,h4,p,li,blockquote')]
    .filter(e => !e.querySelector('p'))
    .map(e => ({ t: e.textContent.replace(/\s+/g, ' ').trim(), h: /^H/.test(e.tagName) }))
    .filter(x => x.t.length > (x.h ? 1 : 7));
  if (!b.length) throw Error('No readable text found on that page');
  return {
    id: Date.now(),
    type: 'a',
    url: u,
    title,
    lang: await dlang(
      b
        .slice(0, 8)
        .map(x => x.t)
        .join(' '),
      d.documentElement.lang,
    ),
    blocks: b,
  };
}
const yid = u => (u.match(/(?:v=|youtu\.be\/|shorts\/|embed\/)([\w-]{11})/) || [])[1],
  tsec = t =>
    t
      .replace(',', '.')
      .split(':')
      .map(parseFloat)
      .reduce((a, x) => a * 60 + x, 0);
function cues(t) {
  t = t.trim();
  if (t[0] == '{')
    return JSON.parse(t)
      .events.filter(e => e.segs)
      .map(e => ({
        s: e.tStartMs / 1e3,
        e: (e.tStartMs + (e.dDurationMs || 0)) / 1e3,
        t: e.segs
          .map(x => x.utf8)
          .join('')
          .replace(/\s+/g, ' ')
          .trim(),
      }))
      .filter(c => c.t);
  if (!t.includes('-->')) {
    const o = [];
    let c;
    for (const l of t
      .split(/\r?\n/)
      .map(x => x.trim())
      .filter(Boolean)) {
      if (/^(\d+:)?\d{1,2}:\d{2}$/.test(l)) {
        c = { s: tsec(l), e: 0, t: '' };
        o.push(c);
      } else if (c) c.t += (c.t ? ' ' : '') + l;
    }
    o.forEach((x, i) => (x.e = o[i + 1]?.s ?? x.s + 5));
    return o.filter(x => x.t);
  }
  return t
    .replace(/^WEBVTT[^\n]*\n/, '')
    .split(/\r?\n\s*\r?\n/)
    .map(b => {
      const l = b.split(/\r?\n/),
        i = l.findIndex(x => x.includes('-->'));
      if (i < 0) return;
      const m = l[i].match(/([\d:.,]+)\s*-->\s*([\d:.,]+)/);
      return {
        s: tsec(m[1]),
        e: tsec(m[2]),
        t: l
          .slice(i + 1)
          .join(' ')
          .replace(/<[^>]+>/g, '')
          .trim(),
      };
    })
    .filter(c => c && c.t);
}
const mk = d => {
    if (S.sl != 'auto') d.lang = S.sl;
    add(d);
    render(d);
    st('');
  },
  vdoc = (c, l) => ({
    id: Date.now(),
    type: 'v',
    vid: pend.id,
    title: pend.title,
    lang:
      S.sl != 'auto'
        ? S.sl
        : l
          ? l.slice(0, 2)
          : detect(
              c
                .slice(0, 5)
                .map(x => x.t)
                .join(' '),
            ),
    blocks: c,
  });
function fallback(msg, yv) {
  const ta = E('textarea');
  ta.rows = 4;
  ta.style.cssText = 'width:100%;margin-top:4px';
  ta.placeholder = yv
    ? 'Paste the transcript (timestamp lines followed by text) or SRT/VTT content'
    : 'Paste the article text';
  const b = E('button', '', 'Import pasted text');
  b.onclick = async () => {
    try {
      const v = ta.value.trim();
      if (yv) {
        const c = cues(v);
        if (!c.length) throw 0;
        mk(vdoc(c));
      } else {
        const bl = v
          .split(/\n+/)
          .map(t => t.trim())
          .filter(t => t.length > 1)
          .map(t => ({ t }));
        mk({
          id: Date.now(),
          type: 'a',
          url: 'paste:' + Date.now(),
          title: bl[0].t.slice(0, 60),
          lang: await dlang(v.slice(0, 1500)),
          blocks: bl,
        });
      }
    } catch {
      st('Could not read that text');
    }
  };
  const l = E('label', '', yv ? 'Load a caption file (.srt/.vtt/.json3)' : 'Open a saved web page (.html)'),
    f = E('input');
  f.type = 'file';
  f.hidden = true;
  f.accept = yv ? '.srt,.vtt,.json,.json3,.txt' : '.html,.htm';
  f.onchange = async () => {
    try {
      const x = await f.files[0].text();
      mk(yv ? vdoc(cues(x)) : await impArticle(f.files[0].name, x));
    } catch {
      st('Could not read that file');
    }
  };
  l.append(f);
  $('#st').replaceChildren(msg + ' ', l, E('br'), ta, E('br'), b);
}
const decEnt = s => new DOMParser().parseFromString(s, 'text/html').documentElement.textContent;
function parseCaps(raw) {
  raw = (raw || '').trim();
  if (!raw) throw Error('YouTube returned an empty caption track');
  if (raw[0] == '{' || raw.startsWith('WEBVTT')) return cues(raw);
  const d = new DOMParser().parseFromString(raw, 'text/xml'),
    o = [];
  d.querySelectorAll('text').forEach(e => {
    const s = +e.getAttribute('start') || 0;
    o.push({ s, e: s + (+e.getAttribute('dur') || 0), t: decEnt(e.textContent).replace(/\s+/g, ' ').trim() });
  });
  d.querySelectorAll('p').forEach(e => {
    const s = (+e.getAttribute('t') || 0) / 1e3;
    o.push({ s, e: s + (+e.getAttribute('d') || 0) / 1e3, t: decEnt(e.textContent).replace(/\s+/g, ' ').trim() });
  });
  const r = o.filter(c => c.t);
  if (!r.length) throw Error('no caption text found');
  return r;
}
const pickTrack = (tr, l) =>
  (l && (tr.find(t => t.languageCode == l) || tr.find(t => t.languageCode.startsWith(l + '-')))) ||
  tr.find(t => t.kind != 'asr') ||
  tr[0];
const ytTitle = async id => {
  try {
    return (
      await (
        await fetch('https://www.youtube.com/oembed?format=json&url=' + Q('https://www.youtube.com/watch?v=' + id))
      ).json()
    ).title;
  } catch {
    return '';
  }
};
async function capFetch(u) {
  const h = new URL(u);
  if (h.protocol != 'https:' || !/^(www\.|m\.)?youtube\.com$/.test(h.hostname))
    throw Error('unexpected caption address');
  for (const x of u.includes('fmt=') ? [u] : [u + '&fmt=json3', u]) {
    const r = await fetch(x, { credentials: 'include' });
    if (r.ok) {
      const t = await r.text();
      if (t.trim()) return parseCaps(t);
    }
  }
  throw Error('empty caption track');
}
async function viaPlayer(id) {
  // the caption file the YouTube player itself received, kept by the background (Firefox) or yt-hook.js (Chrome)
  const got = await X.runtime.sendMessage({ type: 'timedRaw', vid: id }).catch(() => null);
  if (got && typeof got.raw === 'string' && got.raw.trim()) return { cues: parseCaps(got.raw), lang: got.lang || undefined };
  const u = await X.runtime.sendMessage({ type: 'timed', vid: id });
  if (!u) throw Error('no captions were requested by a YouTube tab (turn on CC in the player first)');
  return { cues: await capFetch(u) };
}
async function viaAndroid(id, l) {
  const key = ((await get('https://www.youtube.com/watch?v=' + id)).match(/"INNERTUBE_API_KEY":"([^"]+)"/) || [])[1],
    r = await fetch('https://www.youtube.com/youtubei/v1/player' + (key ? '?key=' + key : ''), {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ context: { client: { clientName: 'ANDROID', clientVersion: '20.10.38' } }, videoId: id }),
    }),
    d = await r.json(),
    tr =
      d.captions &&
      d.captions.playerCaptionsTracklistRenderer &&
      d.captions.playerCaptionsTracklistRenderer.captionTracks;
  if (!tr || !tr.length) throw Error('no caption tracks');
  const t = pickTrack(tr, l);
  return {
    cues: await capFetch(t.baseUrl.replace('&fmt=srv3', '')),
    lang: t.languageCode,
    title: d.videoDetails && d.videoDetails.title,
  };
}
async function viaPage(id, l) {
  const h = await get('https://www.youtube.com/watch?v=' + id),
    m = h.match(/"captionTracks":(\[.*?\]),"(?:audioTracks|translationLanguages)/);
  if (!m) throw Error('no caption tracks on the watch page');
  const t = pickTrack(JSON.parse(m[1]), l);
  return { cues: await capFetch(t.baseUrl.replace(/\\u0026/g, '&')), lang: t.languageCode };
}
async function ytCaps(id, l) {
  const errs = [];
  for (const f of [viaPlayer, viaAndroid, viaPage])
    try {
      return await f(id, l);
    } catch (e) {
      errs.push(f.name.slice(3) + ': ' + String(e.message).slice(0, 90));
    }
  throw Error(errs.join(' | '));
}
async function importYT(id, pre) {
  if (!/^[\w-]{11}$/.test(id || '')) return st('That is not a valid YouTube video.');
  pend = { id, title: 'YouTube ' + id };
  st('Fetching captions…');
  try {
    let j;
    if (pre && pre.raw) {
      pend.title = pre.title || pend.title;
      j = { cues: parseCaps(pre.raw), lang: pre.lang };
    } else {
      j = await ytCaps(id, S.sl == 'auto' ? '' : S.sl);
      pend.title = j.title || (await ytTitle(id)) || pend.title;
    }
    mk(vdoc(j.cues, j.lang));
  } catch (e) {
    fallback(
      'Could not get captions: ' +
        e.message +
        '. Turn on captions (CC) in the YouTube player and press the toolbar button again, or provide the transcript:',
      1,
    );
  }
}
$('#imp').onclick = async () => {
  const u = $('#url').value.trim();
  if (!/^https?:\/\//.test(u)) return st('Enter a full URL starting with http(s)://');
  if (/youtu/.test(u) && yid(u)) return importYT(yid(u));
  let ok;
  try {
    ok = await X.permissions.request(ALL);
  } catch {
    ok = await X.permissions.contains(ALL).catch(() => false);
  }
  if (!ok) {
    const b = E('button', 'p', 'Allow and import');
    b.onclick = () => $('#imp').click();
    $('#st').replaceChildren(
      'To import a link, Multilingual Reading System needs permission to read websites (the toolbar button works without it). ',
      b,
    );
    return;
  }
  st('Importing…');
  try {
    mk(await impArticle(u));
  } catch (e) {
    fallback('Import failed: ' + e.message + '.');
  }
};
/* documents handed over by the toolbar button / context menu */
const OKL = new Set(CODES);
async function dlang(txt, h) {
  const c = (h || '').toLowerCase().replace('_', '-');
  if (/^zh-(tw|hk|hant)/.test(c)) return 'zh-TW';
  if (OKL.has(c.split('-')[0])) return c.split('-')[0];
  try {
    const r = await X.i18n.detectLanguage(txt.slice(0, 1500)),
      l = r.languages && r.languages[0];
    if (l && l.percentage >= 60) {
      const k = l.language.toLowerCase();
      if (k == 'zh-tw' || k == 'zh-hant') return 'zh-TW';
      if (OKL.has(k.split('-')[0])) return k.split('-')[0];
    }
  } catch {}
  return detect(txt);
}
async function takePending() {
  let p;
  try {
    p = (await X.storage.local.get('pending')).pending;
    if (p) await X.storage.local.remove('pending');
  } catch {
    return;
  }
  if (!p) return;
  try {
    if (p.kind == 'article') {
      const d = p.doc;
      d.id = Date.now();
      d.lang = await dlang(
        d.blocks
          .slice(0, 8)
          .map(x => x.t)
          .join(' '),
        d.lang,
      );
      mk(d);
    } else if (p.kind == 'yt') await importYT(p.vid, p.raw ? p : null);
    else if (p.kind == 'text') {
      const bl = (p.text || '')
        .split(/\n+/)
        .map(t => t.trim())
        .filter(t => t.length > 1)
        .map(t => ({ t }));
      if (!bl.length) return;
      mk({
        id: Date.now(),
        type: 'a',
        url: 'sel:' + Date.now(),
        title: bl[0].t.slice(0, 60),
        lang: await dlang(p.text.slice(0, 1500)),
        blocks: bl,
      });
    } else if (p.kind == 'url') {
      $('#url').value = p.url;
      $('#imp').click();
    }
  } catch (e) {
    st('Could not open that page: ' + e.message);
  }
}
X.runtime.onMessage.addListener(m => {
  if (m && m.type == 'pending') takePending();
});
$('#url').addEventListener('keydown', e => {
  if (e.key == 'Enter') $('#imp').click();
});
$('#cl').onclick = () => {
  $('#url').value = '';
  st('');
  $('#url').focus();
};
$('#url').onfocus = e => e.target.select();
function add(d) {
  LIB = [d, ...LIB.filter(x => (x.url != d.url && x.vid != d.vid) || !(x.url || x.vid))].slice(0, 40);
  saveLib();
}
function saveLib() {
  try {
    localStorage.setItem('pr_l', JSON.stringify(LIB));
  } catch {
    st('Library storage is full; delete old items.');
  }
}
function openLib() {
  const box = $('#ldb'),
    l = VLang(),
    top = E('div', 'row');
  box.replaceChildren(top);
  top.append(E('b', '', 'Reading list'), langSel(LIB, 'lang', openLib));
  const items = LIB.filter(d => d.lang == l);
  if (!items.length)
    box.append(E('p', 'ctx', 'Nothing in the ' + lname(l) + ' list yet. Imported articles and videos are added here.'));
  items.forEach(d => {
    const r = E('div', 'wr'),
      a = E('span', '', (d.type == 'v' ? '▶ ' : '') + d.title),
      x = E('button', '', '×');
    a.style.cursor = 'pointer';
    a.onclick = () => {
      $('#ld').close();
      render(d);
    };
    x.onclick = () => {
      LIB = LIB.filter(y => y != d);
      saveLib();
      openLib();
    };
    r.append(a, x);
    box.append(r);
  });
  if (!$('#ld').open) $('#ld').showModal();
}
$('#bl').onclick = openLib;
let sT;
dc.addEventListener('scroll', () => {
  clearTimeout(sT);
  sT = setTimeout(() => {
    if (!cur || cur.type == 'v') return;
    const top = dc.getBoundingClientRect().top,
      i = [...dc.children].findIndex(e => e.getBoundingClientRect().bottom > top + 4);
    if (i >= 0 && i != cur.pos) {
      cur.pos = i;
      saveLib();
    }
  }, 600);
});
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
      alert(n + ': ' + err.message);
    }
  }
  e.target.value = '';
};
$('#bd').onclick = () => {
  listDicts();
  $('#dd').showModal();
};
idb
  .then(() => tx('readonly', s => s.getAll()))
  .then(a => a.forEach(register))
  .catch(() => {});
const OKT = new Set(
    'b i u em strong span div p br ul ol li sub sup small big font table tr td th tbody thead dl dt dd blockquote h1 h2 h3 h4 h5 h6'.split(
      ' ',
    ),
  ),
  BAD = /^(script|style|iframe|object|link|meta|audio|video|img|svg|embed|form|input|button|textarea|select)$/;
function sanFrag(h) {
  const d = new DOMParser().parseFromString(h, 'text/html'),
    f = document.createDocumentFragment();
  const walk = (n, to) => {
    for (const c of n.childNodes) {
      if (c.nodeType == 3) to.append(c.textContent);
      else if (c.nodeType == 1) {
        const t = c.tagName.toLowerCase();
        if (BAD.test(t)) continue;
        if (OKT.has(t)) {
          const e = document.createElement(t);
          walk(c, e);
          to.append(e);
        } else walk(c, to);
      }
    }
  };
  walk(d.body, f);
  return f;
}
function defOf(D, i) {
  if (D.defs) return String(D.defs[i] ?? '');
  if (D.off[i] + D.len[i] > D.buf.byteLength) return '';
  let t = new TextDecoder().decode(new Uint8Array(D.buf, D.off[i], D.len[i]));
  if (!D.sts)
    t = t
      .split('\0')
      .map(p => p.slice(1))
      .join('\n');
  else if (D.sts.length > 1) t = t.split('\0').join('\n');
  return t;
}
function cands(t, b) {
  const o = [],
    add = x => x && !o.includes(x) && o.push(x);
  add(b);
  add(t);
  const l = t.toLowerCase();
  add(l);
  if (/^[a-z]+$/.test(l))
    [
      [/ies$/, 'y'],
      [/(es|s)$/, ''],
      [/ed$/, ''],
      [/d$/, ''],
      [/ing$/, ''],
      [/ing$/, 'e'],
      [/(.)\1(ed|ing)$/, '$1'],
    ].forEach(([r, p]) => add(l.replace(r, p)));
  if (/[\u3040-\u9fff\uac00-\ud7af]/.test(t)) for (let i = t.length - 1; i > 0; i--) add(t.slice(0, i));
  return o;
}
function lookup(t, b) {
  if (!DICTS.length) return [E('div', '', 'No dictionary imported yet. Use the Dictionaries button.')];
  const out = [],
    cs = cands(t, b);
  for (const D of DICTS)
    for (const c of cs) {
      const h = D.map.get(c.toLowerCase());
      if (h) {
        const d = E('div', 'de'),
          dd = E('div', 'def');
        d.append(E('small', '', D.name + ' · ' + c));
        for (const i of h.slice(0, 4)) {
          const s = defOf(D, i),
            x = E('div', 'def');
          /<[a-z][^>]*>/i.test(s) ? x.replaceChildren(sanFrag(s)) : (x.textContent = s);
          d.append(x);
        }
        out.push(d);
        break;
      }
    }
  return out.length ? out : [E('div', '', 'No entry for “' + t + '” in your dictionaries.')];
}
/* ---------- words to practice ---------- */
let WORDS = [],
  Q_ = [],
  VL = null;
try {
  WORDS = JSON.parse(localStorage.getItem('pr_w') || '[]');
} catch {}
const AL = () => (S.sl != 'auto' ? S.sl : cur?.lang || 'en'),
  VLang = () => VL || AL(),
  lname = c => (LG.find(x => x[0] == c) || [c, c])[1];
const saveW = () => {
    try {
      localStorage.setItem('pr_w', JSON.stringify(WORDS));
    } catch {
      st('Word list storage is full');
    }
  },
  WL = () => WORDS.filter(w => w.l == VLang()),
  dueW = () => WL().filter(w => w.due <= Date.now()),
  updBtn = () => ($('#bp').textContent = `Practice (${dueW().length}/${WL().length})`);
function langSel(items, key, fn) {
  const c = VLang(),
    x = E('select');
  for (const v of new Set([c, ...items.map(i => i[key])])) {
    const o = E('option', '', lname(v));
    o.value = v;
    x.append(o);
  }
  x.value = c;
  x.onchange = () => {
    VL = x.value;
    updBtn();
    fn();
  };
  return x;
}
const okSaved = w => w && w.a && (w.tl || S.tl) == S.tl,
  findWord = t => WORDS.find(x => x.k == curLang() + '|' + t.toLowerCase());
function addWord(t, b, ctx) {
  if (t.length > 200) return null;
  let w = findWord(t);
  if (!w) {
    const l = curLang();
    w = {
      k: l + '|' + t.toLowerCase(),
      t,
      l,
      b,
      c: ctx || '',
      n: 0,
      at: Date.now(),
      due: Date.now(),
      ivl: 0,
      ease: 2.5,
    };
    WORDS.push(w);
  }
  w.n++;
  w.last = Date.now();
  if (ctx && !w.c) w.c = ctx;
  saveW();
  updBtn();
  return w;
}
function saveAns(t, r) {
  const w = findWord(t);
  if (w && !okSaved(w)) {
    w.a = r;
    w.tl = S.tl;
    saveW();
  }
}
function saveDef(t, d) {
  const w = findWord(t);
  if (w && !w.d) {
    w.d = d;
    saveW();
  }
}
const sent = (blk, t) => {
  try {
    for (const x of new Intl.Segmenter(bl(curLang()), { granularity: 'sentence' }).segment(blk))
      if (x.segment.toLowerCase().includes(t.toLowerCase())) return x.segment.trim();
  } catch {}
  return blk.slice(0, 200);
};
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
function practice() {
  Q_ = dueW().sort((a, b) => a.due - b.due);
  $('#pd').showModal();
  pview('cards');
}
function pview(v) {
  const box = $('#pdb'),
    tabs = E('div', 'row');
  box.replaceChildren(tabs);
  tabs.append(
    langSel(WORDS, 'l', () => {
      Q_ = dueW().sort((a, b) => a.due - b.due);
      pview(v);
    }),
  );
  for (const [k, n] of [
    ['cards', 'Flashcards'],
    ['list', 'Words (' + WL().length + ')'],
  ]) {
    const b = E('button', k == v ? 'p' : '', n);
    b.onclick = () => pview(k);
    tabs.append(b);
  }
  v == 'cards' ? cards(box) : wlist(box);
}
function cards(box) {
  const w = Q_[0];
  if (!w) {
    box.append(
      E(
        'p',
        '',
        WL().length ? 'No cards are due right now.' : 'Words and phrases you look up are added here automatically.',
      ),
    );
    if (WL().length) {
      const b = E('button', '', 'Review all words');
      b.onclick = () => {
        Q_ = WL().sort(() => Math.random() - 0.5);
        pview('cards');
      };
      box.append(b);
    }
    return;
  }
  const c = E('div', 'card'),
    f = E('div', 'big'),
    back = E('div', 'back'),
    row = E('div', 'row'),
    show = E('button', 'p', 'Show answer');
  back.hidden = row.hidden = true;
  ensure(bl(w.l))
    .catch(() => {})
    .then(() => fill(f, w.t, bl(w.l)));
  c.append(f);
  {
    const k = E('button', '', '🔊');
    k.onclick = () => speak(w.t, w.l);
    c.append(k);
  }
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
      grade(w, g);
      saveW();
      Q_.shift();
      if (!g) Q_.push(w);
      updBtn();
      pview('cards');
    };
    row.append(b);
  });
  show.onclick = async () => {
    show.hidden = true;
    back.hidden = row.hidden = false;
    back.textContent = '…';
    if (!okSaved(w))
      try {
        w.a = await ENG[EN()](w.t, w.l, S.tl);
        w.tl = S.tl;
        saveW();
      } catch {}
    back.replaceChildren(E('div', '', w.a || '(translation unavailable)'));
    if (w.d) back.append(E('div', 'def', w.d));
  };
  box.append(E('div', 'ctx', Q_.length + ' in this session'), c, show, row);
}
function wlist(box) {
  const ex = E('button', '', 'Export as TSV (for Anki)');
  ex.onclick = () => {
    const a = E('a');
    a.href = URL.createObjectURL(
      new Blob(
        [
          WL()
            .map(w => [w.t, w.a || '', w.d || '', w.c || ''].map(x => x.replace(/[\t\n]+/g, ' ')).join('\t'))
            .join('\n'),
        ],
        { type: 'text/tab-separated-values' },
      ),
    );
    a.download = 'words-' + VLang() + '.tsv';
    a.click();
  };
  box.append(ex);
  WL()
    .sort((a, b) => b.last - a.last)
    .forEach(w => {
      const r = E('div', 'wr'),
        x = E('button', '', '×');
      x.onclick = () => {
        WORDS = WORDS.filter(y => y != w);
        Q_ = Q_.filter(y => y != w);
        saveW();
        updBtn();
        pview('list');
      };
      const sp = E('span', '', w.t + (w.a ? ' — ' + w.a : ''));
      r.append(sp, E('small', '', '×' + w.n), x);
      box.append(r);
    });
}
$('#bp').onclick = practice;
updBtn();
/* ---------- inline annotations & word selection ---------- */
let PIN = [],
  G = null;
const wds = b => b.querySelectorAll('.w'),
  unmark = () => dc.querySelectorAll('.w.sel').forEach(e => e.classList.remove('sel'));
function selText(b, x, y) {
  const D = b.querySelector('.src').__d;
  return D.tk
    .slice(D.ti[x], D.ti[y] + 1)
    .map(k => k.s)
    .join('')
    .replace(/\s+/g, ' ')
    .trim();
}
function remark() {
  unmark();
  const on = (b, x, y) => {
    const w = wds(b);
    for (let i = x; i <= y; i++) w[i]?.classList.add('sel');
  };
  PIN.forEach(p => on(p.blk, p.a, p.b));
  if (G && G.mode) on(G.blk, G.a, G.b);
}
function relayout(blk) {
  fill(
    blk.querySelector('.src'),
    cur.blocks[blk.dataset.i].t,
    bl(curLang()),
    PIN.filter(q => q.blk === blk).sort((x, y) => x.a - y.a),
  );
}
function pinDrop(p) {
  PIN = PIN.filter(q => q !== p);
  if (pop.p === p) pop.hidden = true;
  p.mo?.disconnect();
  relayout(p.blk);
}
function clearPins() {
  const bs = new Set(PIN.map(p => p.blk));
  PIN = [];
  pop.hidden = true;
  bs.forEach(relayout);
}
function pinCreate(blk, a, b) {
  const D = blk.querySelector('.src').__d;
  PIN = PIN.filter(q => q.blk !== blk || q.b < a || q.a > b);
  const t = selText(blk, a, b),
    base = a == b ? D.tk[D.ti[a]].b || '' : '',
    p = { blk, a, b, t, base, eng: S.eng };
  PIN.push(p);
  addWord(t, base, sent(cur.blocks[blk.dataset.i].t, t));
  relayout(blk);
  load(p);
  return p;
}
/* annotation text: saved translation, or the engine's result; in Firefox mode the source word is placed there for Firefox to translate */
function applyTxt(p) {
  const x = p.x;
  if (!x) return;
  x.textContent = p.txt ?? '…';
  x.classList.toggle('ld', p.kind == 'load' || p.kind == 'ff');
  x.title =
    p.kind == 'ff' ? 'Waiting for Firefox to translate this page' : p.kind == 'saved' ? 'Saved translation' : '';
  if (p.kind == 'ff') {
    x.translate = true;
    x.lang = L(curLang());
  } else {
    x.translate = false;
    x.lang = L(S.tl);
  }
}
function setTxt(p, txt, kind) {
  p.txt = txt;
  p.kind = kind;
  applyTxt(p);
  watch(p);
}
function watch(p) {
  p.mo?.disconnect();
  if (p.kind != 'ff' || !p.x) return;
  const x = p.x;
  p.mo = new MutationObserver(() => {
    const t = x.textContent.trim();
    if (p.kind == 'ff' && t) {
      p.mo.disconnect();
      p.kind = 'tr';
      p.txt = t;
      applyTxt(p);
      if (t != p.t) saveAns(p.t, t);
    }
  });
  p.mo.observe(x, { childList: true, characterData: true, subtree: true });
}
function mkAnn(p) {
  const at = E('span', 'at'),
    x = E('span', 'atx'),
    r = PIN.find(q => q.blk === p.blk && q.a == p.b + 1);
  at._p = p;
  at.append(x);
  p.at = at;
  p.x = x;
  if (r) {
    const c = E('button', 'atc', '＋');
    c.title = 'Combine with “' + r.t + '”';
    at.append(c);
  }
  applyTxt(p);
  watch(p);
  return at;
}
function gloss(p) {
  const e = lookup(p.t, p.base)[0],
    d = e?.querySelector?.('.def');
  if (!d) return '—';
  const t = d.textContent.trim();
  saveDef(p.t, t.slice(0, 400));
  return t.split('\n')[0].slice(0, 60);
}
let ffHint = 0,
  ffHint2 = 0;
async function load(p) {
  const n = (p.ln = (p.ln || 0) + 1),
    w = findWord(p.t);
  if (!p.force && okSaved(w)) return setTxt(p, w.a, 'saved');
  if (p.eng == 'dict') return setTxt(p, gloss(p), 'dict');
  setTxt(p, '…', 'load');
  try {
    const r = await tr(p.t, p.eng);
    if (n == p.ln) {
      setTxt(p, r, 'tr');
      saveAns(p.t, r);
    }
  } catch (e) {
    if (n == p.ln) setTxt(p, '⚠ ' + e.message, 'err');
  }
}
/* detail popup: other engines, full dictionary entry, combine, remove */
function placeDetail(p) {
  const r = (p.ag || p.at).getBoundingClientRect(),
    h = pop.offsetHeight,
    w = pop.offsetWidth;
  let y = r.bottom + 6;
  if (y + h > innerHeight - 4) y = r.top - h - 6;
  y = Math.max(4, Math.min(y, innerHeight - h - 4));
  pop.style.left = Math.max(8, Math.min((r.left + r.right) / 2 - w / 2, innerWidth - w - 8)) + 'px';
  pop.style.top = y + 'px';
}
function openDetail(p) {
  pop.p = p;
  const c = E('div', 'pcard'),
    h = E('div', 'ph'),
    bt = E('span'),
    sp = E('button', '', '🔊'),
    x = E('button', '', '×'),
    tb = E('div', 'pt'),
    pb = E('div', 'pb'),
    ac = E('div', 'row');
  h.append(E('b', '', p.t.length > 60 ? p.t.slice(0, 60) + '…' : p.t), bt);
  bt.append(sp, x);
  sp.onclick = () => speak(p.t, curLang());
  x.onclick = () => (pop.hidden = true);
  for (const [q, lbl] of [
    [PIN.find(q => q.blk === p.blk && q.b + 1 == p.a), 'Combine with previous'],
    [PIN.find(q => q.blk === p.blk && q.a == p.b + 1), 'Combine with next'],
  ])
    if (q) {
      const b = E('button', 'p', lbl + ' “' + (q.t.length > 20 ? q.t.slice(0, 20) + '…' : q.t) + '”');
      b.onclick = () => pinCreate(p.blk, Math.min(p.a, q.a), Math.max(p.b, q.b));
      ac.append(b);
    }
  const rm = E('button', '', 'Remove');
  rm.onclick = () => pinDrop(p);
  ac.append(rm);
  const tabs = [
    ['dict', 'Dictionary'],
    ['firefox', 'On device'],
    ...(ENG.browser ? [['browser', 'Browser']] : []),
    ['google', 'Google'],
    ['mymemory', 'MyMemory'],
  ];
  let n = 0;
  const run = async (k, pick) => {
    const m = ++n;
    [...tb.children].forEach(y => y.classList.toggle('a', y.dataset.k == k));
    pb.textContent = '…';
    try {
      if (k == 'saved') {
        const v = findWord(p.t);
        pb.replaceChildren(E('div', '', v.a));
        if (v.d) pb.append(E('div', 'def', v.d));
        setTxt(p, v.a, 'saved');
      } else {
        p.eng = k;
        p.force = 1;
        if (pick && S.eng !== k) {
          S.eng = k;
          S.engUser = 1;
          save();
          $('#eng').value = k;
        }
        if (k == 'dict') {
          pb.replaceChildren(...lookup(p.t, p.base));
          await load(p);
        } else {
          await load(p);
          if (m == n) pb.textContent = p.txt;
        }
      }
    } catch (e) {
      if (m == n) pb.textContent = 'Failed: ' + e.message;
    }
    placeDetail(p);
  };
  tabs.forEach(([k, nm]) => {
    const y = E('button', '', nm);
    y.dataset.k = k;
    y.onclick = () => run(k, true);
    tb.append(y);
  });
  c.append(h, tb, pb, ac);
  $('#pl').replaceChildren(c);
  pop.hidden = false;
  run(p.kind == 'saved' ? 'saved' : p.eng);
}
$('#pclr').onclick = clearPins;
addEventListener('keydown', e => {
  if (e.key == 'Escape') {
    pop.hidden = true;
    stopSpeak();
  }
});
dc.addEventListener(
  'scroll',
  () => {
    if (!pop.hidden && pop.p) placeDetail(pop.p);
  },
  { passive: true },
);
addEventListener('resize', () => {
  if (!pop.hidden && pop.p) placeDetail(pop.p);
});
dc.addEventListener('click', e => {
  const c = e.target.closest('.atc'),
    x = e.target.closest('.atx');
  if (c) {
    const p = c.closest('.at')._p,
      r = PIN.find(q => q.blk === p.blk && q.a == p.b + 1);
    if (r) pinCreate(p.blk, p.a, r.b);
  } else if (x) openDetail(x.closest('.at')._p);
});
/* tap a word: annotation appears when you lift your finger (so the text doesn't jump under it); tap it again to remove.
   hold and drag (touch) or just drag (mouse) to extend the selection over adjacent words */
dc.addEventListener('pointerdown', e => {
  const w = e.target.closest('.w');
  if (!w || e.button > 0) return;
  const k = +w.dataset.k,
    blk = w.closest('.blk');
  clearTimeout(G?.timer);
  const g = (G = {
    blk,
    k,
    a: k,
    b: k,
    x: e.clientX,
    y: e.clientY,
    id: e.pointerId,
    mode: 0,
    own: PIN.find(q => q.blk === blk && k >= q.a && k <= q.b),
  });
  const begin = () => {
    if (G === g) {
      g.mode = 1;
      remark();
    }
  };
  if (e.pointerType == 'mouse') begin();
  else g.timer = setTimeout(begin, 170);
});
addEventListener('pointermove', e => {
  const g = G;
  if (!g || e.pointerId != g.id) return;
  if (!g.mode) {
    if (Math.hypot(e.clientX - g.x, e.clientY - g.y) > 10) {
      clearTimeout(g.timer);
      G = null;
    }
    return;
  }
  const w = document.elementFromPoint(e.clientX, e.clientY)?.closest('.w');
  if (!w || w.closest('.blk') !== g.blk) return;
  const k = +w.dataset.k,
    a = Math.min(k, g.k),
    b = Math.max(k, g.k);
  if (a != g.a || b != g.b) {
    g.a = a;
    g.b = b;
    remark();
  }
});
addEventListener('pointerup', e => {
  if (!pop.hidden && !e.target.closest('#pop,.at')) pop.hidden = true;
  const g = G;
  if (!g || e.pointerId != g.id) return;
  clearTimeout(g.timer);
  G = null;
  if (g.own && g.a == g.b && g.a == g.k) pinDrop(g.own);
  else pinCreate(g.blk, g.a, g.b);
});
addEventListener('pointercancel', e => {
  if (G && e.pointerId == G.id) {
    clearTimeout(G.timer);
    G = null;
    remark();
  }
});
dc.addEventListener(
  'touchmove',
  e => {
    if (G && G.mode) e.preventDefault();
  },
  { passive: false },
);
dc.addEventListener('contextmenu', e => e.preventDefault());
/* ---------- text to speech: device voices (local or web) or Google online voice ---------- */
let AU,
  SPK = 0;
const hasTTS = 'speechSynthesis' in window;
function fillVoices() {
  const sel = $('#tts'),
    b = L(curLang()).toLowerCase().split('-')[0],
    vs = hasTTS ? speechSynthesis.getVoices().filter(v => v.lang.toLowerCase().replace('_', '-').startsWith(b)) : [];
  sel.replaceChildren();
  const add = (v, n) => {
    const o = E('option', '', n);
    o.value = v;
    sel.append(o);
  };
  add('auto', 'Voice: this device');
  add('online', 'Online voice (Google)');
  vs.forEach(v => add('v:' + v.voiceURI, v.name + (v.localService ? ' (local)' : ' (web)')));
  sel.value = [...sel.options].some(o => o.value == S.tts) ? S.tts : 'auto';
}
$('#tts').onchange = e => {
  S.tts = e.target.value;
  save();
};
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
  $('#stop').hidden = true;
  dc.querySelectorAll('.blk.rd').forEach(e => e.classList.remove('rd'));
}
function speak(t, l, done) {
  stopSpeak();
  const id = SPK,
    m = S.tts || 'auto',
    fin = () => {
      if (id == SPK) {
        $('#stop').hidden = true;
        done?.();
      }
    };
  $('#stop').hidden = false;
  const online = () => {
    const q = chunk(t);
    let i = 0;
    const nx = () => {
      if (id != SPK) return;
      if (i >= q.length) return fin();
      AU = new Audio(`https://translate.google.com/translate_tts?ie=UTF-8&client=tw-ob&tl=${Q(L(l))}&q=${Q(q[i++])}`);
      AU.referrerPolicy = 'no-referrer';
      AU.onended = nx;
      AU.onerror = () => {
        if (id == SPK) {
          st('Online speech failed; choose a device voice.');
          fin();
        }
      };
      AU.play().catch(() => AU.onerror());
    };
    nx();
  };
  if (m == 'online') return online();
  if (!hasTTS) {
    st('This browser has no built-in voices. To use Google’s online voice, choose it in the voice menu.');
    return fin();
  }
  const vs = speechSynthesis.getVoices(),
    b = L(l).toLowerCase().split('-')[0],
    v = m.startsWith('v:')
      ? vs.find(x => 'v:' + x.voiceURI == m)
      : vs.find(x => x.localService && x.lang.toLowerCase().replace('_', '-').startsWith(b)); // Automatic: offline voices only
  if (!v && m == 'auto') {
    st('This device has no offline voice for this language. You can choose another voice, or Google’s online voice, in the voice menu.');
    return fin();
  }
  const u = new SpeechSynthesisUtterance(t);
  u.lang = L(l);
  if (v) u.voice = v;
  u.onend = fin;
  u.onerror = fin;
  speechSynthesis.speak(u);
}
$('#stop').onclick = stopSpeak;
$('#rdall').onclick = () => {
  if (!cur) return;
  const top = dc.getBoundingClientRect().top;
  let i = [...dc.children].findIndex(e => e.getBoundingClientRect().bottom > top + 4);
  if (i < 0) i = 0;
  const next = j => {
    if (j >= cur.blocks.length) return stopSpeak();
    const p = dc.children[j];
    speak(cur.blocks[j].t, curLang(), () => next(j + 1));
    p.classList.add('rd');
    p.scrollIntoView({ block: 'center', behavior: 'smooth' });
  };
  next(i);
};
fillVoices();
/* ---------- export / import progress ---------- */
$('#bk').onclick = () => {
  $('#km').textContent = '';
  $('#kd').showModal();
};
$('#kx').onclick = () => {
  const a = E('a');
  a.href = URL.createObjectURL(
    new Blob([JSON.stringify({ app: globalThis.__mrsApp || 'polyglot-reader', v: 1, at: Date.now(), words: WORDS, lib: LIB })], {
      type: 'application/json',
    }),
  );
  a.download = 'multilingual-reading-progress-' + new Date().toISOString().slice(0, 10) + '.json';
  a.click();
  $('#km').textContent = `Exported ${WORDS.length} words and ${LIB.length} reading-list items.`;
};
$('#ki2').onclick = () => $('#ki').click();
const okLang = c => typeof c == 'string' && /^[a-z]{2,3}(-[A-Za-z0-9]{2,8})?$/.test(c),
  okVid = v => typeof v == 'string' && /^[\w-]{11}$/.test(v),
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
function cleanDoc(d) {
  if (!d || typeof d != 'object' || !okLang(d.lang) || !Array.isArray(d.blocks)) return null;
  const v = d.type == 'v';
  if (v && !okVid(d.vid)) return null;
  const blocks = d.blocks
    .slice(0, 20000)
    .filter(b => b && typeof b.t == 'string' && b.t.trim())
    .map(b =>
      v
        ? { t: b.t.slice(0, 5000), s: Math.max(0, num(b.s) || 0), e: Math.max(0, num(b.e) || 0) }
        : { t: b.t.slice(0, 20000), h: b.h === true },
    );
  if (!blocks.length) return null;
  const url = typeof d.url == 'string' && /^(https?:\/\/|paste:|sel:)/.test(d.url) ? d.url.slice(0, 2000) : undefined;
  return {
    id: num(d.id) || Date.now() + Math.random(),
    type: v ? 'v' : 'a',
    vid: v ? d.vid : undefined,
    url,
    title: str(d.title, 300) || 'Untitled',
    lang: d.lang,
    blocks,
    pos: Math.max(0, num(d.pos) || 0),
  };
}
$('#ki').onchange = async e => {
  try {
    const o = JSON.parse(await e.target.files[0].text());
    if (!o || !['polyglot-reader', 'multilingual-reading-system'].includes(o.app)) throw 0;   // Firefox and Chrome backups
    let nw = 0,
      nl = 0,
      bad = 0;
    const ws = (Array.isArray(o.words) ? o.words : []).map(cleanWord),
      ls = (Array.isArray(o.lib) ? o.lib : []).map(cleanDoc);
    bad = [...ws, ...ls].filter(x => !x).length;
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
    for (const d of ls.filter(Boolean)) {
      const x = LIB.find(y => (d.url && y.url == d.url) || (d.vid && y.vid == d.vid));
      if (!x) {
        LIB.push(d);
        nl++;
      } else if ((d.pos || 0) > (x.pos || 0)) x.pos = d.pos;
    }
    saveW();
    saveLib();
    updBtn();
    $('#km').textContent =
      `Imported: ${nw} new words, ${nl} new reading-list items (existing ones were merged).` +
      (bad ? ` Skipped ${bad} invalid entries.` : '');
  } catch {
    $('#km').textContent = 'That is not a Multilingual Reading System progress file.';
  }
  e.target.value = '';
};

takePending();
/* the in-page overlay saves words and settings through the background page (same storage) */
addEventListener('storage', e => {
  try {
    if (e.key == 'pr_w') {
      WORDS = JSON.parse(e.newValue || '[]') || [];
      updBtn();
    } else if (e.key == 'pr_l') {
      LIB = JSON.parse(e.newValue || '[]') || [];
    } else if (e.key == 'pr_s') {
      Object.assign(S, JSON.parse(e.newValue || '{}') || {});
      for (const k of ['sl', 'tl', 'eng', 'rd', 'tts']) if ($('#' + k) && S[k] != null) $('#' + k).value = S[k];
      $('#tm').checked = !!S.tm;
      $('#tg').value = S.tg || 'par';
    }
  } catch {}
});
const goHash = () => {
  if (location.hash == '#practice') {
    $('#ld').open && $('#ld').close();
    if (!$('#pd').open) practice();
  } else if (location.hash == '#lists') {
    $('#pd').open && $('#pd').close();
    openLib();
  }
};
addEventListener('hashchange', goHash);
goHash();
