# Multilingual Reading System

Read web pages, YouTube videos and Netflix shows in the language you're learning. Tap a word to see its translation
right above it; drag across words for a phrase. Reading aids (kana/romaji, pinyin, romanisation), translation mode
(under each paragraph or line by line), offline dictionaries, read-aloud, a reading list and flashcards.

This repository holds three versions:

| Folder | What it is |
|---|---|
| [`extension/`](extension/) | The Firefox add-on (desktop and Android). Reading mode works on the page you're viewing, keeping its look. Translation runs on your device by default, using Firefox's own translation engine and Mozilla's language models. |
| [`chrome/`](chrome/) | The Chrome version (also works in Edge, Brave and other Chromium browsers on desktop). It shares almost all its code with the Firefox add-on; this folder holds only the Chrome-specific parts and a build script. |
| [`web/`](web/) | The standalone version: one HTML page (`multilingual-reading-system.html`) plus a small local helper (`reader.py`) that fetches articles and YouTube captions for it. |

## Firefox add-on

* **Add-on ID:** `polyglot-reader@jartificer`. Keep it unchanged in every version; Firefox and addons.mozilla.org use it
  to recognise updates.
* **Try it without signing (desktop):** `about:debugging` → *This Firefox* → *Load Temporary Add-on* → choose
  `extension/manifest.json`. It's removed when Firefox restarts.
* **Build the package:**
  ```sh
  cd extension
  npx web-ext lint     # one known warning: DANGEROUS_EVAL in the unmodified kuromoji library
  npx web-ext build    # writes web-ext-artifacts/multilingual_reading_system-<version>.zip; rename to .xpi
  ```
* **Release a new version:** raise `"version"` in `extension/manifest.json`, build, and upload on
  [addons.mozilla.org Developer Hub](https://addons.mozilla.org/developers/addons) (*Upload New Version*). There is no
  build step, minification or bundling, so answer **No** to the source-code question.
* **Install on Android:** use the signed file from addons.mozilla.org. In Firefox: *Settings → About Firefox*, tap the
  logo five times, then *Settings → Install extension from file*.

More detail on using the add-on, on-device translation and privacy is in [`extension/README.md`](extension/README.md).

## Chrome extension

See [`chrome/README.md`](chrome/README.md). In short: `python3 chrome/build.py`, then load `dist/chrome` in
`chrome://extensions` (*Developer mode* → *Load unpacked*), or upload `dist/multilingual-reading-system-<version>.zip`
to the Chrome Web Store.

Progress backups move freely between the two: Firefox writes them with the label `polyglot-reader`, Chrome with
`multilingual-reading-system`, and both import either.

### Layout

| File | Role |
|---|---|
| `manifest.json` | ID, version, permissions, which scripts run where |
| `background.js` | Toolbar button, context menus, opening the reader page, message routing |
| `bg-core.js` | Settings, language detection, online engines, reading aids, dictionaries, saved words, online voice |
| `bg-engine.js` | On-device translation: picks, downloads, verifies and caches Mozilla's language models |
| `lib/bergamot/engine-worker.js` | Runs Firefox's translation engine in a worker |
| `overlay.js`, `overlay.css` | Reading mode on the page: annotations, selection, popup, translation mode, YouTube/Netflix subtitles, controls |
| `content.js` | Extracts a page's article (or YouTube captions) for the reader view |
| `reader.html`, `reader.js`, `reader.css` | Reader page: reading list, flashcards, dictionaries, backup |

### Third-party files (unmodified)

* `lib/kuromoji/` — kuromoji 0.1.2 (Apache-2.0), Japanese readings
* `lib/pinyin-pro.js` — pinyin-pro 3.19.6 (MIT)
* `lib/fzstd.js` — fzstd 0.1.1 (MIT)
* `lib/bergamot/bergamot-translator.js` — from the Firefox source tree, `toolkit/components/translations/bergamot-translator/` (MPL-2.0)
* `lib/bergamot/bergamot-translator.wasm` — Firefox's bergamot-translator v0.6.0, unpacked from Mozilla Remote Settings
  record `ce71828c-5e7a-4024-8f18-03064bf0b9f0` (`translations-wasm-v2`),
  SHA-256 `f38ef807636a7c994afedaab7ff8ffe0d590d21897f05139f747b80fd7bbe926`

The language models themselves are not in this repository; the add-on downloads them from Mozilla on first use of each
language pair and checks them against Mozilla's published hashes.

## Standalone web version

* Open `web/multilingual-reading-system.html` directly to read pasted text or imported files.
* To import articles and YouTube captions by address, run the helper and use the page through it:
  ```sh
  cd web
  python3 reader.py        # then open http://localhost:8000
  ```
  The helper only listens on your own computer. Installing [`yt-dlp`](https://github.com/yt-dlp/yt-dlp) makes YouTube
  captions more reliable.

## Privacy

No accounts, no analytics, no data collected by the developer. Text is sent to an online service only when you choose
it (Google or MyMemory as the translation engine, or Google's online voice). On-device translation keeps text on your
device.

## Licence

Multilingual Reading System's own code is licensed under the [Mozilla Public License 2.0](LICENSE). The bundled third-party files
keep their own licences, included next to them: Firefox's translation engine (MPL-2.0, `extension/lib/bergamot/LICENSE`),
kuromoji (Apache-2.0, `extension/lib/kuromoji/LICENSE-2.0.txt`), pinyin-pro (MIT, `extension/lib/pinyin-pro.LICENSE`)
and fzstd (MIT, `extension/lib/fzstd.LICENSE`).

## Credits

Written with the help of an AI assistant (Claude). Translation engine and language models: Mozilla's Firefox
Translations (Bergamot).
