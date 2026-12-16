'use strict';
const X = browser;

/* The settings and practice page (also the add-on's options page). Opens it, or switches the open one to `view`. */
const VIEWS = new Set(['practice', 'settings', 'list']);
async function openApp(view) {
  if (!VIEWS.has(view)) view = 'practice';
  await X.storage.local.set({ appView: view });   // read by a freshly opened page
  await X.runtime.openOptionsPage();
  X.runtime.sendMessage({ type: 'showView', view }).catch(() => {});
}

/* Toolbar button: switch reading mode on/off in the current tab. activeTab lets the add-on into that tab only,
   and only after the click. Pages where add-ons may not run (add-on store, about: pages) open the practice page instead. */
const CSS = new Set(), ON = new Set();
const badge = (tabId, on) => { if (on) ON.add(tabId); else ON.delete(tabId); try { X.browserAction.setBadgeText({ tabId, text: on ? 'on' : '' }); X.browserAction.setBadgeBackgroundColor({ tabId, color: '#0e6a6e' }) } catch (e) {} };
const READER = X.runtime.getURL('reader.html');
async function toggleOverlay(tab) {
  if (tab.url && tab.url.startsWith(READER)) return X.runtime.sendMessage({ type: 'readerToggle', tabId: tab.id }).catch(() => {});   // the reader runs reading mode itself
  try {
    if (!CSS.has(tab.id)) { await X.tabs.insertCSS(tab.id, { file: 'overlay.css' }); CSS.add(tab.id) }
    const r = await X.tabs.executeScript(tab.id, { file: 'overlay.js' });
    badge(tab.id, !!(r && r[0]));
  } catch (e) { openApp('practice') }
}
X.browserAction.onClicked.addListener(toggleOverlay);
X.tabs.onUpdated.addListener((id, ch) => { if (ch.status === 'loading') { CSS.delete(id); badge(id, false) } });
X.tabs.onRemoved.addListener(id => { CSS.delete(id); ON.delete(id) });

/* "Add to reading list": reads the article (or the selected text) from the tab, through activeTab, and keeps it. */
async function saveTab(tab) {
  if (!tab || !/^https?:/.test(tab.url || 'https:')) throw Error('Only web pages can be added to the reading list.');
  for (const file of ['lib/readability/Readability.js', 'blocks.js']) await X.tabs.executeScript(tab.id, { file });
  const r = await X.tabs.executeScript(tab.id, { file: 'grab.js' });
  const raw = Object.assign({}, r && r[0], { fmt: 'web', id: null, pos: 0, added: 0, opened: 0, ch: null });
  let pics = null;
  if (Array.isArray(raw.blocks) && (await X.storage.local.get('limg')).limg === true) {   // "Import images" (off unless switched on)
    const m = await X.tabs.executeScript(tab.id, { file: 'grab-img.js' }).catch(() => null), got = (m && m[0]) || {};
    pics = await MRSLib.attachImages(raw, src => (typeof got[src] === 'string' ? MRSLib.dataBytes(got[src]) : null));
  } else if (Array.isArray(raw.blocks)) await MRSLib.dropImages(raw);
  const doc = MRSLib.clean(raw);
  if (!doc) throw Error('No readable text found on this page.');
  if (!doc.lang && typeof detectLang === 'function') doc.lang = await detectLang(doc.blocks.slice(0, 30).map(b => b.t).join(' ').slice(0, 3000), '').catch(() => '');
  const { replaced } = await MRSLib.add(doc);
  flash(tab.id, '✓');
  return { title: doc.title, replaced, part: !!(r && r[0] && r[0].part), imgs: pics && { found: pics.found, kept: doc.imgN } };
}
function flash(tabId, text) {
  try { X.browserAction.setBadgeText({ tabId, text }); X.browserAction.setBadgeBackgroundColor({ tabId, color: text === '✓' ? '#0e6a6e' : '#b4470d' }) } catch (e) {}
  setTimeout(() => badge(tabId, ON.has(tabId)), 2500);
}

if (X.contextMenus) {
  X.runtime.onInstalled.addListener(() => {
    X.contextMenus.removeAll().then(() => {
      X.contextMenus.create({ id: 'save', title: 'Add this page to the reading list', contexts: ['browser_action'] });
      X.contextMenus.create({ id: 'list', title: 'Reading list', contexts: ['browser_action'] });
      X.contextMenus.create({ id: 'practice', title: 'Practice flashcards', contexts: ['browser_action'] });
      X.contextMenus.create({ id: 'settings', title: 'Settings and dictionaries', contexts: ['browser_action'] });
      X.contextMenus.create({ id: 'savePage', title: 'Add to the reading list', contexts: ['page', 'selection'], documentUrlPatterns: ['http://*/*', 'https://*/*'] });
    });
  });
  X.contextMenus.onClicked.addListener((info, tab) => {
    if (info.menuItemId === 'save' || info.menuItemId === 'savePage') return saveTab(tab).catch(() => tab && flash(tab.id, '!'));
    openApp(info.menuItemId);
  });
}

X.runtime.onMessage.addListener((m, sender) => {
  if (!m || typeof m.type !== 'string' || m.type === 'showView' || m.type === 'readerToggle') return;
  const tab = sender && sender.tab;
  if (m.type === 'state') { if (tab) badge(tab.id, !!m.on); return Promise.resolve(true) }
  if (m.type === 'openApp') return openApp(m.view).then(() => true);
  if (m.type === 'savePage') return saveTab(tab);
  return handle(m);
});
