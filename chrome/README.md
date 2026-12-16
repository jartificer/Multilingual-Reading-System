# Multilingual Reading System (Chrome extension)

The Chrome version of the Firefox add-on in [`../extension`](../extension). It works the same way: the toolbar
button switches reading mode on and off in the current tab, and the practice and settings page holds your
flashcards, saved words, settings, dictionaries and backups (right-click the toolbar button, or the extension's Options). It also runs in Edge, Brave, Vivaldi and other Chromium browsers on desktop.
Chrome on Android does not support extensions.

## How it is put together

Almost all the code is shared with the Firefox add-on, so a fix there reaches both. This folder holds only what
Chrome needs differently:

| File | Role |
|---|---|
| `manifest.json` | Manifest V3: permissions, service worker, PNG icons |
| `sw.js` | Service worker: toolbar button, context menus, opening the practice page, message routing. Chrome's replacement for `background.js`. |
| `offscreen.html`, `offscreen.js` | A hidden page that runs the shared `bg-engine.js` and `bg-core.js` (on-device translation, reading aids, dictionaries, saved words). A Chrome service worker can't start Web Workers or use localStorage, so these live here instead. |
| `compat.js` | Gives the shared scripts (`overlay.js`, `app.js`, `reader.js`) the `browser` object they expect, and labels backups `multilingual-reading-system` |
| `icons/` | PNG icons (Chrome does not accept SVG icons) |
| `build.py` | Copies the shared files from `../extension`, adds the files above, and makes the package |

On-device translation uses the same engine as the Firefox version (Firefox Translations' Bergamot engine, bundled),
with Mozilla's language models downloaded the first time each language pair is used. Nothing from Chrome's own
translation features is involved. Mozilla's attachment CDN refuses browsers whose user agent says "Chrome", so this
version downloads the same model files from Mozilla's public model bucket on Google Cloud Storage
(`moz-fx-translations-data--303e-prod-translations-data`, documented by [mozilla/translations](https://github.com/mozilla/translations)),
matched to the Remote Settings record by SHA-256 and checked against Remote Settings' hashes.

The extension asks for no host permissions at install. The model bucket is an `optional_host_permissions` entry: the
settings page (`app.html`) shows an *Allow model downloads* button until the user grants it. Remote Settings and
Google's translation endpoints answer cross-origin requests, so they need no host permission.

## Build

```sh
python3 chrome/build.py
```

This writes `dist/chrome/` (the unpacked extension) and `dist/multilingual-reading-system-<version>.zip`.
`dist/` is not kept in git.

## Try it

`chrome://extensions` → switch on *Developer mode* → *Load unpacked* → choose `dist/chrome`. After changing any
file, run the build again and press the reload button on the extension's card.

## Publish on the Chrome Web Store

1. Register at the [Chrome Web Store Developer Dashboard](https://chrome.google.com/webstore/devconsole) (one-time fee).
2. *New item* → upload `dist/multilingual-reading-system-<version>.zip`.
3. Fill in the listing, the privacy tab (single purpose, a reason for each permission, data use) and the privacy
   policy link ([`PRIVACY.md`](../PRIVACY.md) on GitHub), then submit for review.
4. For later versions: raise `"version"` in `chrome/manifest.json`, build, and upload the new zip on the item's
   *Package* page.

Chrome assigns the extension's ID itself (a string of 32 letters), so there is no ID to set in the manifest.

## Licence

Mozilla Public License 2.0, as for the rest of the project. Bundled libraries keep their own licences, included
next to them in `lib/`.
