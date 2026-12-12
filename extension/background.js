'use strict';
const X = browser;

/* The settings and practice page (also the add-on's options page). Opens it, or switches the open one to `view`. */
async function openApp(view) {
  await X.storage.local.set({ appView: view });   // read by a freshly opened page
  await X.runtime.openOptionsPage();
  X.runtime.sendMessage({ type: 'showView', view }).catch(() => {});
}

/* Toolbar button: switch reading mode on/off in the current tab. activeTab lets the add-on into that tab only,
   and only after the click. Pages where add-ons may not run (add-on store, about: pages) open the practice page instead. */
const CSS = new Set();
const badge = (tabId, on) => { try { X.browserAction.setBadgeText({ tabId, text: on ? 'on' : '' }); X.browserAction.setBadgeBackgroundColor({ tabId, color: '#0e6a6e' }) } catch (e) {} };
async function toggleOverlay(tab) {
  try {
    if (!CSS.has(tab.id)) { await X.tabs.insertCSS(tab.id, { file: 'overlay.css' }); CSS.add(tab.id) }
    const r = await X.tabs.executeScript(tab.id, { file: 'overlay.js' });
    badge(tab.id, !!(r && r[0]));
  } catch (e) { openApp('practice') }
}
X.browserAction.onClicked.addListener(toggleOverlay);
X.tabs.onUpdated.addListener((id, ch) => { if (ch.status === 'loading') { CSS.delete(id); badge(id, false) } });
X.tabs.onRemoved.addListener(id => CSS.delete(id));

if (X.contextMenus) {
  X.runtime.onInstalled.addListener(() => {
    X.contextMenus.removeAll().then(() => {
      X.contextMenus.create({ id: 'practice', title: 'Practice flashcards', contexts: ['browser_action'] });
      X.contextMenus.create({ id: 'settings', title: 'Settings and dictionaries', contexts: ['browser_action'] });
    });
  });
  X.contextMenus.onClicked.addListener(info => openApp(info.menuItemId === 'settings' ? 'settings' : 'practice'));
}

X.runtime.onMessage.addListener((m, sender) => {
  if (!m || typeof m.type !== 'string' || m.type === 'showView') return;
  const tab = sender && sender.tab;
  if (m.type === 'state') { if (tab) badge(tab.id, !!m.on); return Promise.resolve(true) }
  if (m.type === 'openApp') return openApp(m.view === 'settings' ? 'settings' : 'practice').then(() => true);
  return handle(m);
});
