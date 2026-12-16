# Multilingual Reading System: Firefox add-on (developer notes)

What the add-on does, its permissions and how to build it are in the [main README](../README.md). This page is for
working on the code.

## Files

| File | Role |
|---|---|
| `manifest.json` | ID, version, permissions, which scripts run where |
| `background.js` | Toolbar button, context menus, opening the practice page, message routing |
| `bg-core.js` | Settings, language detection, online engines, reading aids, dictionaries, saved words, online voice |
| `bg-engine.js` | On-device translation: picks, downloads, verifies and caches Mozilla's language models |
| `lib/bergamot/engine-worker.js` | Runs Firefox's translation engine in a worker |
| `overlay.js`, `overlay.css` | Reading mode on the page: annotations, selection, popup, translation mode, YouTube/Netflix subtitles, controls |
| `app.html`, `app.js`, `app.css` | Reading list, practice and settings page (also the options page): reading list, flashcards, saved words, settings, dictionaries, backup |
| `library.js` | The reading list's storage (IndexedDB `pr-lib`): shared by the pages and the background |
| `blocks.js` | Turns HTML into the plain text blocks the reading list keeps (no markup, links or images) |
| `grab.js` | *Add this page to the reading list* / *Save to reading list*: injected into the tab (after `lib/readability/Readability.js` and `blocks.js`) to read the article or the selection |
| `grab-img.js` | With *Import images* on: injected after `grab.js` to download the article's images (same site or CORS-allowed only) |
| `importers.js` | Reads local files: EPUB, PDF (`lib/pdfjs/`), DOCX, ODT, FB2, RTF, MOBI/AZW3, HTML, Markdown, text |
| `reader.html`, `reader.js`, `reader.css` | The reader for reading-list items: one chapter at a time, remembers the position, runs `overlay.js` for reading mode |

The Chrome version reuses all of these except `manifest.json` and `background.js`; see [`../chrome`](../chrome/).

## Try it and release it

* **Add-on ID:** `polyglot-reader@jartificer`. Keep it unchanged in every version; Firefox and addons.mozilla.org use it
  to recognise updates.
* **Try it:** `about:debugging` → *This Firefox* → *Load Temporary Add-on* → choose `manifest.json`. It is removed
  when Firefox restarts.
* **Release a new version:** raise `"version"` in `manifest.json`, run `npx web-ext lint` and `npx web-ext build`, and
  upload on the [addons.mozilla.org Developer Hub](https://addons.mozilla.org/developers/addons) (*Upload New
  Version*). There is no build step, minification or bundling, so answer **No** to the source-code question.

## On-device translation

"On device" runs Bergamot, the engine behind Firefox Translations, inside the add-on (`lib/bergamot/`, Firefox's
bergamot-translator v0.6.0). The first time a language pair is used, `bg-engine.js` downloads that pair's model
(about 20-40 MB) from Mozilla's Remote Settings (`translations-models-v2`), checks it against Mozilla's published
SHA-256 hash and stores it in IndexedDB (`pr-models`). If Mozilla has no model for a pair (directly or through English), the add-on
says so and translates nothing; the user can then choose an online engine.

Long texts are translated in pieces of about 300 characters, and the engine restarts itself after a WebAssembly crash.

## Storage

Settings and saved words: the background page's `localStorage` keys `pr_s` and `pr_w`; dictionaries: IndexedDB `pr`;
language models: IndexedDB `pr-models`; reading list: IndexedDB `pr-lib` (`meta` for the list, `text` for the blocks and images, kept as Blobs;
the reading list of versions before 2.4.0, `pr_l` in localStorage, is copied there once). Progress
backups are labelled `polyglot-reader` in Firefox and `multilingual-reading-system` in Chrome; both versions import
either.

## Licence

Mozilla Public License 2.0 (see `LICENSE`). Bundled libraries keep their own licences, included next to them in `lib/`.
