'use strict';
/* Multilingual Reading System for Chrome: service worker.
   The toolbar button, context menus and message routing live here. The translation engine, reading aids,
   dictionaries and saved words (bg-engine.js, bg-core.js, shared with the Firefox version) run in an
   offscreen document, because a service worker has no localStorage and cannot start Web Workers.
   Replies are wrapped as { v: value } or { e: error message }; compat.js unwraps them. */
const C = chrome, OFF = 'offscreen.html';
importScripts('library.js');   // the reading list (IndexedDB), shared with the pages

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

/* ---------- settings and practice page (app.html, also the options page) ---------- */
const VIEWS = new Set(['practice', 'settings', 'list']);
async function openApp(view) {
  if (!VIEWS.has(view)) view = 'practice';
  await C.storage.local.set({ appView: view });   // read by a freshly opened page
  await C.runtime.openOptionsPage();
  C.runtime.sendMessage({ type: 'showView', view }).catch(() => {});
}

/* ---------- toolbar button: reading mode on/off in this tab ---------- */
/* activeTab lets the extension into this tab only, and only after the click. Pages where extensions may not run
   (the Web Store, chrome:// pages) open the practice page instead. */
const CSS = new Set(), ON = new Set();
const badge = (tabId, on) => { if (on) ON.add(tabId); else ON.delete(tabId); C.action.setBadgeText({ tabId, text: on ? 'on' : '' }).catch(() => {}); C.action.setBadgeBackgroundColor({ tabId, color: '#0e6a6e' }).catch(() => {}) };
const READER = C.runtime.getURL('reader.html');
async function toggleOverlay(tab) {
  if (tab.url && tab.url.startsWith(READER)) return C.runtime.sendMessage({ type: 'readerToggle', tabId: tab.id }).catch(() => {});   // the reader runs reading mode itself
  try {
    if (!CSS.has(tab.id)) { await C.scripting.insertCSS({ target: { tabId: tab.id }, files: ['overlay.css'] }); CSS.add(tab.id) }
    const r = await C.scripting.executeScript({ target: { tabId: tab.id }, files: ['compat.js', 'overlay.js'] });
    badge(tab.id, !!(r && r[0] && r[0].result));
  } catch (e) { openApp('practice') }
}
C.action.onClicked.addListener(toggleOverlay);
C.tabs.onUpdated.addListener((id, ch) => { if (ch.status === 'loading') { CSS.delete(id); badge(id, false) } });
C.tabs.onRemoved.addListener(id => { CSS.delete(id); ON.delete(id) });

/* ---------- "Add to reading list": reads the article (or the selected text) from the tab, through activeTab ---------- */
async function saveTab(tab) {
  if (!tab || !/^https?:/.test(tab.url || 'https:')) throw Error('Only web pages can be added to the reading list.');
  const r = await C.scripting.executeScript({ target: { tabId: tab.id }, files: ['lib/readability/Readability.js', 'blocks.js', 'grab.js'] });
  const g = r && r[0] && r[0].result;
  const raw = Object.assign({}, g, { fmt: 'web', id: null, pos: 0, added: 0, opened: 0, ch: null });
  let pics = null;
  if (Array.isArray(raw.blocks) && (await C.storage.local.get('limg')).limg === true) {   // "Import images" (off unless switched on)
    const m = await C.scripting.executeScript({ target: { tabId: tab.id }, files: ['grab-img.js'] }).catch(() => null), got = (m && m[0] && m[0].result) || {};
    pics = await MRSLib.attachImages(raw, src => (typeof got[src] === 'string' ? MRSLib.dataBytes(got[src]) : null));
  } else if (Array.isArray(raw.blocks)) await MRSLib.dropImages(raw);
  const doc = MRSLib.clean(raw);
  if (!doc) throw Error('No readable text found on this page.');
  if (!doc.lang) doc.lang = await C.i18n.detectLanguage(doc.blocks.slice(0, 30).map(b => b.t).join(' ').slice(0, 3000))
    .then(x => { const l = x && x.languages && x.languages[0]; return l && l.percentage >= 60 ? l.language : '' }, () => '');
  const { replaced } = await MRSLib.add(doc);
  flash(tab.id, '✓');
  return { title: doc.title, replaced, part: !!(g && g.part), imgs: pics && { found: pics.found, kept: doc.imgN } };
}
function flash(tabId, text) {
  C.action.setBadgeText({ tabId, text }).catch(() => {});
  C.action.setBadgeBackgroundColor({ tabId, color: text === '✓' ? '#0e6a6e' : '#b4470d' }).catch(() => {});
  setTimeout(() => badge(tabId, ON.has(tabId)), 2500);
}

C.runtime.onInstalled.addListener(() => {
  C.contextMenus.removeAll(() => {
    C.contextMenus.create({ id: 'save', title: 'Add this page to the reading list', contexts: ['action'] });
    C.contextMenus.create({ id: 'list', title: 'Reading list', contexts: ['action'] });
    C.contextMenus.create({ id: 'practice', title: 'Practice flashcards', contexts: ['action'] });
    C.contextMenus.create({ id: 'settings', title: 'Settings and dictionaries', contexts: ['action'] });
    C.contextMenus.create({ id: 'savePage', title: 'Add to the reading list', contexts: ['page', 'selection'], documentUrlPatterns: ['http://*/*', 'https://*/*'] });
  });
});
C.contextMenus.onClicked.addListener((info, tab) => {
  if (info.menuItemId === 'save' || info.menuItemId === 'savePage') return saveTab(tab).catch(() => tab && flash(tab.id, '!'));
  openApp(info.menuItemId);
});

/* ---------- messages from the overlay, app.html and the offscreen document ---------- */
C.runtime.onMessage.addListener((m, sender, reply) => {
  if (!m || typeof m.type !== 'string' || m.__off || sender.id !== C.runtime.id || m.type === 'showView' || m.type === 'readerToggle') return;
  const tab = sender.tab;
  let p;
  switch (m.type) {
    case 'state': if (tab) badge(tab.id, !!m.on); p = Promise.resolve(true); break;
    case 'openApp': p = openApp(m.view).then(() => true); break;
    case 'savePage': p = saveTab(tab); break;
    case '__detect': p = C.i18n.detectLanguage(String(m.text || '').slice(0, 3000)); break;   // asked by the offscreen document
    default:   // translation, reading aids, dictionaries, saved words, online voice
      p = ensureOff().then(() => C.runtime.sendMessage({ ...m, __off: true })).then(r => { if (r && 'e' in r) throw Error(r.e); return r ? r.v : null });
  }
  p.then(v => reply({ v: v === undefined ? null : v }), e => reply({ e: String((e && e.message) || e) }));
  return true;
});
