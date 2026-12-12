'use strict';
/* Multilingual Reading System for Chrome: service worker.
   The toolbar button, context menus and YouTube helpers live here. The translation engine, reading aids,
   dictionaries and saved words (bg-engine.js, bg-core.js, shared with the Firefox version) run in an
   offscreen document, because a service worker has no localStorage and cannot start Web Workers.
   Replies are wrapped as { v: value } or { e: error message }; compat.js unwraps them. */
const C = chrome, READER = C.runtime.getURL('reader.html'), OFF = 'offscreen.html';

/* ---------- offscreen document ---------- */
let creating = null;
async function ensureOff() {
  const have = await C.runtime.getContexts({ contextTypes: ['OFFSCREEN_DOCUMENT'], documentUrls: [C.runtime.getURL(OFF)] });
  if (have.length) return;
  if (!creating) creating = C.offscreen.createDocument({
    url: OFF, reasons: ['WORKERS', 'LOCAL_STORAGE'],
    justification: 'Runs the on-device translation engine (a Web Worker), reading aids, dictionaries and saved words.'
  }).catch(e => { if (!/single offscreen/i.test(String(e && e.message))) throw e }).finally(() => { creating = null });
  await creating;
}

/* ---------- reader tab ---------- */
async function openReader(payload) {
  await C.storage.local.set({ pending: { ...payload, at: Date.now() } });
  const tabs = await C.tabs.query({ url: READER + '*' });
  if (tabs.length) {
    await C.tabs.update(tabs[0].id, { active: true });
    C.windows.update(tabs[0].windowId, { focused: true }).catch(() => {});
    C.runtime.sendMessage({ type: 'pending' }).catch(() => {});
  } else await C.tabs.create({ url: READER });
}
async function openReaderAt(what) {
  const url = READER + '#' + what, tabs = await C.tabs.query({ url: READER + '*' });
  if (tabs.length) { await C.tabs.update(tabs[0].id, { active: true, url }); C.windows.update(tabs[0].windowId, { focused: true }).catch(() => {}) }
  else await C.tabs.create({ url });
}

/* ---------- running the shared page scripts ---------- */
const run = async (tabId, file) => {
  const r = await C.scripting.executeScript({ target: { tabId }, files: ['compat.js', file] });
  return r && r[0] ? r[0].result : undefined;
};
async function fromTab(tab) {
  if (!tab || !/^https?:/.test(tab.url || '')) return { kind: 'blank' };
  try { const r = await run(tab.id, 'content.js'); if (r) return r } catch (e) { /* restricted page: fetch the URL instead */ }
  return { kind: 'url', url: tab.url };
}

/* ---------- toolbar button: reading mode on/off in this tab ---------- */
const CSS = new Set();
const badge = (tabId, on) => { C.action.setBadgeText({ tabId, text: on ? 'on' : '' }).catch(() => {}); C.action.setBadgeBackgroundColor({ tabId, color: '#0e6a6e' }).catch(() => {}) };
async function toggleOverlay(tab) {
  if (!tab || !/^https?:/.test(tab.url || '')) return openReader({ kind: 'blank' });
  try {
    if (!CSS.has(tab.id)) { await C.scripting.insertCSS({ target: { tabId: tab.id }, files: ['overlay.css'] }); CSS.add(tab.id) }
    badge(tab.id, !!(await run(tab.id, 'overlay.js')));
  } catch (e) { openReader(await fromTab(tab)) }
}
C.action.onClicked.addListener(toggleOverlay);
C.tabs.onUpdated.addListener((id, ch) => { if (ch.status === 'loading') { CSS.delete(id); badge(id, false) } });
C.tabs.onRemoved.addListener(id => CSS.delete(id));

C.runtime.onInstalled.addListener(() => {
  C.contextMenus.removeAll(() => {
    C.contextMenus.create({ id: 'page', title: 'Open page in Multilingual Reading System', contexts: ['page'] });
    C.contextMenus.create({ id: 'sel', title: 'Read selection in Multilingual Reading System', contexts: ['selection'] });
    C.contextMenus.create({ id: 'link', title: 'Open link in Multilingual Reading System', contexts: ['link'] });
    C.contextMenus.create({ id: 'practice', title: 'Multilingual Reading System: practice & reading list', contexts: ['action'] });
  });
});
C.contextMenus.onClicked.addListener(async (info, tab) => {
  if (info.menuItemId === 'practice') openReaderAt('practice');
  else if (info.menuItemId === 'sel') openReader({ kind: 'text', text: info.selectionText, url: tab && tab.url });
  else if (info.menuItemId === 'link') openReader({ kind: 'url', url: info.linkUrl });
  else openReader(await fromTab(tab));
});

/* ---------- YouTube ---------- */
/* Remember the caption URL the YouTube player itself requests (it carries the tokens YouTube requires).
   Kept in session storage because Chrome stops idle service workers. */
C.webRequest.onBeforeRequest.addListener(d => {
  if (d.tabId < 0) return;
  try {
    const u = new URL(d.url), v = u.searchParams.get('v');
    u.searchParams.delete('tlang');
    if (v && /^[\w-]{11}$/.test(v) && u.pathname === '/api/timedtext') C.storage.session.set({ ['t_' + v]: u.href });
  } catch (e) {}
}, { urls: ['*://www.youtube.com/api/timedtext*'] });

/* YouTube refuses embeds that arrive without a Referer ("Error 153"); the reader page sends none. As YouTube asks of apps,
   the add-on identifies itself with an https address made of its name and store ID (the same value as reader.js).
   Applies only to frames this add-on opens. */
const EMBEDDER = 'https://multilingual-reading-system.' + C.runtime.id.toLowerCase().replace(/[^a-z0-9-]+/g, '-') + '/';
C.declarativeNetRequest.updateSessionRules({
  removeRuleIds: [1],
  addRules: [{
    id: 1, priority: 1,
    action: { type: 'modifyHeaders', requestHeaders: [{ header: 'referer', operation: 'set', value: EMBEDDER }] },
    condition: { initiatorDomains: [C.runtime.id], requestDomains: ['youtube.com', 'youtube-nocookie.com'], urlFilter: '/embed/', resourceTypes: ['sub_frame'] }
  }]
}).catch(() => {});

/* ---------- messages from the overlay, the reader page and the offscreen document ---------- */
C.runtime.onMessage.addListener((m, sender, reply) => {
  if (!m || typeof m.type !== 'string' || m.__off || sender.id !== C.runtime.id || m.type === 'pending') return;
  const tab = sender.tab;
  let p;
  switch (m.type) {
    case 'timed': p = C.storage.session.get('t_' + m.vid).then(o => o['t_' + m.vid] || null); break;
    case 'capsSeen':   // the caption file the YouTube player received (yt-hook.js), kept for the reader; newest few only
      p = (/^[\w-]{11}$/.test(m.vid = String(m.v || '')) && typeof m.raw === 'string' && m.raw.trim()
        ? C.storage.session.get('capsOrder').then(o => { const order = (o.capsOrder || []).filter(x => x !== m.vid).concat(m.vid), drop = order.splice(0, Math.max(0, order.length - 4));
            return C.storage.session.remove(drop.map(x => 'c_' + x)).then(() => C.storage.session.set({ capsOrder: order, ['c_' + m.vid]: { lang: String(m.lang || '').slice(0, 20), raw: m.raw.slice(0, 5e6) } })) })
        : Promise.resolve()).then(() => true); break;
    case 'timedRaw': p = C.storage.session.get('c_' + m.vid).then(o => o['c_' + m.vid] || null); break;
    case 'state': if (tab) badge(tab.id, !!m.on); p = Promise.resolve(true); break;
    case 'openReader':
      p = (m.what === 'page' && tab ? fromTab(tab).then(openReader) : openReaderAt(m.what === 'lists' ? 'lists' : 'practice')).then(() => true); break;
    case '__detect': p = C.i18n.detectLanguage(String(m.text || '').slice(0, 3000)); break;   // asked by the offscreen document
    default:   // translation, reading aids, dictionaries, saved words, online voice
      p = ensureOff().then(() => C.runtime.sendMessage({ ...m, __off: true })).then(r => { if (r && 'e' in r) throw Error(r.e); return r ? r.v : null });
  }
  p.then(v => reply({ v: v === undefined ? null : v }), e => reply({ e: String((e && e.message) || e) }));
  return true;
});
