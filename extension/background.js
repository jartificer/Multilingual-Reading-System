'use strict';
const X = browser, READER = X.runtime.getURL('reader.html');

/* Hand a document to the reader tab (reuse it if already open). */
async function openReader(payload) {
  await X.storage.local.set({ pending: { ...payload, at: Date.now() } });
  const tabs = await X.tabs.query({ url: READER + '*' });
  if (tabs.length) {
    await X.tabs.update(tabs[0].id, { active: true });
    X.windows.update(tabs[0].windowId, { focused: true }).catch(() => {});
    X.runtime.sendMessage({ type: 'pending' }).catch(() => {});
  } else {
    await X.tabs.create({ url: READER });
  }
}

async function openReaderAt(what) {
  const url = READER + '#' + what, tabs = await X.tabs.query({ url: READER + '*' });
  if (tabs.length) { await X.tabs.update(tabs[0].id, { active: true, url }); X.windows.update(tabs[0].windowId, { focused: true }).catch(() => {}) }
  else await X.tabs.create({ url });
}

/* Extract the live page (article text, or YouTube captions) with content.js. */
async function fromTab(tab) {
  if (!tab || !/^https?:/.test(tab.url || '')) return { kind: 'blank' };
  try {
    const r = await X.tabs.executeScript(tab.id, { file: 'content.js' });
    if (r && r[0]) return r[0];
  } catch (e) { /* restricted page (e.g. addons.mozilla.org): fall back to fetching the URL */ }
  return { kind: 'url', url: tab.url };
}

/* Toolbar button: switch reading mode on/off in the current tab. Pages where add-ons may not run open the reader instead. */
const CSS = new Set();
const badge = (tabId, on) => { try { X.browserAction.setBadgeText({ tabId, text: on ? 'on' : '' }); X.browserAction.setBadgeBackgroundColor({ tabId, color: '#0e6a6e' }) } catch (e) {} };
async function toggleOverlay(tab) {
  if (!tab || !/^https?:/.test(tab.url || '')) return openReader({ kind: 'blank' });
  try {
    if (!CSS.has(tab.id)) { await X.tabs.insertCSS(tab.id, { file: 'overlay.css' }); CSS.add(tab.id) }
    const r = await X.tabs.executeScript(tab.id, { file: 'overlay.js' });
    badge(tab.id, !!(r && r[0]));
  } catch (e) { openReader(await fromTab(tab)) }
}
X.browserAction.onClicked.addListener(toggleOverlay);
X.tabs.onUpdated.addListener((id, ch) => { if (ch.status === 'loading') { CSS.delete(id); badge(id, false) } });
X.tabs.onRemoved.addListener(id => CSS.delete(id));

if (X.contextMenus) {
  X.runtime.onInstalled.addListener(() => {
    X.contextMenus.create({ id: 'page', title: 'Open page in Multilingual Reading System', contexts: ['page'] });
    X.contextMenus.create({ id: 'sel', title: 'Read selection in Multilingual Reading System', contexts: ['selection'] });
    X.contextMenus.create({ id: 'link', title: 'Open link in Multilingual Reading System', contexts: ['link'] });
    X.contextMenus.create({ id: 'practice', title: 'Multilingual Reading System: practice & reading list', contexts: ['browser_action'] });
  });
  X.contextMenus.onClicked.addListener(async (info, tab) => {
    if (info.menuItemId === 'practice') openReaderAt('practice');
    else if (info.menuItemId === 'sel') openReader({ kind: 'text', text: info.selectionText, url: tab && tab.url });
    else if (info.menuItemId === 'link') openReader({ kind: 'url', url: info.linkUrl });
    else openReader(await fromTab(tab));
  });
}

/* Remember the caption URL the YouTube player itself requests (it carries the tokens YouTube requires). */
const timed = {};
X.webRequest.onBeforeRequest.addListener(d => {
  if (d.tabId < 0) return;
  try {
    const u = new URL(d.url), v = u.searchParams.get('v');
    u.searchParams.delete('tlang');
    if (v && /^[\w-]{11}$/.test(v) && u.pathname === '/api/timedtext') timed[v] = u.href;
  } catch (e) {}
}, { urls: ['*://www.youtube.com/api/timedtext*'] });
/* YouTube's caption files now only answer the player's own request (its tokens can't be reused), so keep a copy of
   what the player receives. Newest few videos only, in memory. */
const caps = new Map();
if (X.webRequest.filterResponseData) X.webRequest.onBeforeRequest.addListener(d => {
  let v; try { v = new URL(d.url).searchParams.get('v') } catch (e) { return }
  if (d.tabId < 0 || !v || !/^[\w-]{11}$/.test(v)) return;
  const f = X.webRequest.filterResponseData(d.requestId), parts = [];
  f.ondata = e => { parts.push(e.data); f.write(e.data) };
  f.onstop = () => { f.close();
    try { const dec = new TextDecoder(); let raw = ''; for (const b of parts) raw += dec.decode(b, { stream: true }); raw += dec.decode();
      if (raw.trim()) { caps.delete(v); caps.set(v, { lang: (new URL(d.url).searchParams.get('lang') || '').slice(0, 20), raw: raw.slice(0, 5e6) }); while (caps.size > 4) caps.delete(caps.keys().next().value) } } catch (e) {} };
  f.onerror = () => {};
}, { urls: ['*://www.youtube.com/api/timedtext*', '*://m.youtube.com/api/timedtext*'] }, ['blocking']);
X.runtime.onMessage.addListener((m, sender) => {
  if (!m || typeof m.type !== 'string') return;
  if (m.type === 'timed') return Promise.resolve(timed[m.vid] || null);
  if (m.type === 'timedRaw') return Promise.resolve(caps.get(m.vid) || null);
  if (m.type === 'pending') return;                       // meant for the reader page
  const tab = sender && sender.tab;
  if (m.type === 'state') { if (tab) badge(tab.id, !!m.on); return Promise.resolve(true) }
  if (m.type === 'openReader') {
    if (m.what === 'page' && tab) return fromTab(tab).then(openReader).then(() => true);
    return openReaderAt(m.what === 'lists' ? 'lists' : 'practice').then(() => true);
  }
  return handle(m);
});

/* YouTube refuses embeds that arrive without a Referer ("Error 153"); extension pages send none. As YouTube asks of apps,
   the add-on identifies itself with an https address made of its name and store ID (the same value as reader.js). */
const EMBEDDER = 'https://multilingual-reading-system.' + String(X.runtime.id).toLowerCase().replace(/[^a-z0-9-]+/g, '-') + '/';
X.webRequest.onBeforeSendHeaders.addListener(d => {
  if (!String(d.originUrl || d.documentUrl || '').startsWith(X.runtime.getURL(''))) return;
  const h = d.requestHeaders.filter(x => x.name.toLowerCase() !== 'referer');
  h.push({ name: 'Referer', value: EMBEDDER });
  return { requestHeaders: h };
}, { urls: ['*://www.youtube.com/embed/*', '*://www.youtube-nocookie.com/embed/*'], types: ['sub_frame'] }, ['blocking', 'requestHeaders']);
