# Multilingual Reading System

A browser extension for reading real web pages in the language you're learning. Click the toolbar button on any page
and its words become tappable: the translation appears right above the word, and the page keeps its own look.
Translation runs on your device by default, with the engine behind Firefox Translations.

Available for **Firefox** (desktop and Android) and **Chrome**, Brave, Edge and other Chromium browsers on desktop.

| | |
|---|---|
| **Firefox** | [Get it on Firefox Add-ons](https://addons.mozilla.org/en-US/firefox/addon/multilingual-reading-system/) |
| **Chrome, Brave, Edge** | [Get it on the Chrome Web Store](https://chromewebstore.google.com/detail/multilingual-reading-syst/kppbjnpgpefolfgcikonijmfgpjpkpac) |

![Tap words on a French page to see their translations above them](docs/screenshots/french-glosses.png)

## What it does

- **Tap a word** to see its translation above it; tap again to hide it. Drag across words for a phrase.
- **Translation mode** adds a translation under each paragraph, or line by line.
- **Reading aids:** furigana or romaji for Japanese, pinyin for Chinese, romanisation for Korean and Cyrillic.
- **YouTube and Netflix:** tap words in the subtitles on the video (it pauses), with translation mode and reading aids
  there too. The translated subtitle stays on the video, just below or above the original, and never covers it.
- **Text size and colour** of translations, tapped-word translations and the reading aid can each be set separately (colours on the settings page).
- **Read aloud** with your device's voices: a play button by each paragraph or sentence.
  On Linux, Firefox uses the voices installed through Speech Dispatcher (espeak-ng, RHVoice, Piper…). Chromium,
  Chrome and Brave use them only when started with `--enable-speech-dispatcher` (for example in
  `~/.config/chromium-flags.conf` or `~/.config/brave-flags.conf`); otherwise choose Google's online voice.
- **Reading list:** save web articles to read later, and add your own books and documents (EPUB, PDF, Word .docx,
  OpenDocument .odt, FB2, RTF, Kindle MOBI/AZW3 without DRM, HTML, Markdown, plain text). They open in a clean reader
  with chapters, which remembers where you stopped, and reading mode works there as on any page. Files are read in the
  browser and stay there. With *Import images* switched on (off by default), their pictures are kept too (not from
  PDFs yet), and so are a saved article's, when the site allows copying them.
- **Offline dictionaries:** import your own (StarDict, DSL, TSV/CSV, JSON).
- **Flashcards:** every word you look up is saved for spaced-repetition practice, with Anki export and backups that
  move between the Firefox and Chrome versions.
- Switch it off with ✕ or the toolbar button, and the page is back exactly as it was.

![Japanese page with romaji and the settings panel](docs/screenshots/japanese-settings.png)

![Flashcard practice page](docs/screenshots/flashcards.png)

## How to use it

1. Open any article and click the toolbar button. Reading mode switches on in that tab.
2. Tap words. The 文A button holds the settings: text language, target language, engine, reading aid, translation mode,
   read-aloud and voice.
3. For flashcards, saved words, dictionaries and backup, right-click the toolbar button and choose
   *Practice flashcards* or *Settings and dictionaries* (also the extension's Options page).
4. To keep an article for later, right-click the toolbar button (or the page) and choose *Add this page to the reading
   list*, or press *Save to reading list* under 文A in reading mode (this also works on Android). Select text first to
   keep only that part. Books and documents: *Reading list* → *Add files…* (or drop files on it).

**Translation engines.** *On device* (the default) uses Firefox Translations' Bergamot engine, bundled with the
extension. The first time you use a language pair it downloads that pair's model from Mozilla (about 20-40 MB), checks
it against Mozilla's published SHA-256 hash and keeps it, so later translation works offline and your text stays on
your device. In Chrome, the settings page asks once for permission to download models from Mozilla's model storage.
You can also choose *Google* or *MyMemory* (online) or *Dictionary* (your imported dictionaries).

## Permissions

The extension has no access to websites on its own. It works only in the tab where you click its button, and only
until that page reloads.

| Permission | Browser | Why |
|---|---|---|
| `activeTab` | both | Turns reading mode on in the tab where you click the toolbar button, and only there. |
| `scripting` | Chrome | Injects the reading-mode script into that tab when you click the button (together with `activeTab`). |
| `storage`, `unlimitedStorage` | both | Keeps settings, saved words, the practice schedule, imported dictionaries and downloaded language models (20-40 MB per language pair) on your device. |
| `contextMenus` | both | Adds *Add this page to the reading list*, *Reading list*, *Practice flashcards* and *Settings and dictionaries* to the toolbar button's right-click menu, and *Add to the reading list* to the page's. Choosing *Add* gives the extension access to that tab once (activeTab), to read the article. |
| `offscreen` | Chrome | Runs the translation engine in a hidden page, because a Chrome service worker can't start Web Workers. |
| `firefox.settings.services.mozilla.com`, `firefox-settings-attachments.cdn.mozilla.net` | Firefox | Download Mozilla's language models. |
| `storage.googleapis.com/moz-fx-translations-data--303e-prod-translations-data/*` | Chrome, optional | Mozilla's public model storage. Asked for once on the settings page, used only to download language models. |
| `translate.googleapis.com`, `api.mymemory.translated.net`, `translate.google.com` | Firefox | Google and MyMemory translation and Google's online voice, used only when you choose them. Chrome reaches these services without a host permission. |

## Privacy

No accounts, no analytics, no ads, and nothing is sent to the developer. Text goes to an online service only when you
choose one (Google or MyMemory as the engine, or Google's online voice). Full policy: [PRIVACY.md](PRIVACY.md).

## Building from source

There is no build step, minification or bundling: the files in `extension/` are the source and the package.

**Firefox** (needs Node.js for `web-ext`):

```sh
cd extension
npx web-ext lint     # one known warning: DANGEROUS_EVAL in the unmodified kuromoji library
npx web-ext build    # writes web-ext-artifacts/multilingual_reading_system-<version>.zip
```

To try it without installing: `about:debugging` → *This Firefox* → *Load Temporary Add-on* → choose
`extension/manifest.json`. It stays until Firefox restarts.

**Chrome** (needs Python 3):

```sh
python3 chrome/build.py   # writes dist/chrome/ and dist/multilingual-reading-system-<version>.zip
```

To try it: `chrome://extensions` → switch on *Developer mode* → *Load unpacked* → choose `dist/chrome`.

## Repository layout

| Folder | What it is |
|---|---|
| [`extension/`](extension/) | The Firefox add-on, and the code shared with the Chrome version. |
| [`chrome/`](chrome/) | Chrome-only parts (Manifest V3 manifest, service worker, offscreen page, icons) and the build script. |
| [`web/`](web/) | An older standalone version: one HTML page plus a small local Python helper. Not needed for the extension. |

Developer notes: [`extension/README.md`](extension/README.md) and [`chrome/README.md`](chrome/README.md).

### Third-party files (unmodified)

- `extension/lib/bergamot/bergamot-translator.wasm`: Firefox's bergamot-translator v0.6.0, from Mozilla Remote Settings
  record `ce71828c-5e7a-4024-8f18-03064bf0b9f0` (`translations-wasm-v2`), SHA-256
  `f38ef807636a7c994afedaab7ff8ffe0d590d21897f05139f747b80fd7bbe926`
- `extension/lib/bergamot/bergamot-translator.js`: from the Firefox source tree,
  `toolkit/components/translations/bergamot-translator/` (MPL-2.0)
- `extension/lib/kuromoji/`: kuromoji 0.1.2 (Apache-2.0), Japanese readings
- `extension/lib/pinyin-pro.js`: pinyin-pro 3.19.6 (MIT)
- `extension/lib/fzstd.js`: fzstd 0.1.1 (MIT)
- `extension/lib/readability/Readability.js`: Mozilla Readability 0.6.0 (Apache-2.0), npm `@mozilla/readability`,
  SHA-256 `34dcab3d0832d0019f02990eed6b6124e029e8c32b9f0c6f2550544ff8dff174`. Finds the article text on a page.
- `extension/lib/pdfjs/`: Mozilla pdf.js 5.7.284 (Apache-2.0), npm `pdfjs-dist`, `legacy/build/pdf.min.mjs`
  (SHA-256 `93a1c3b8106822070313c9a001623d086be33bc1f7743081eef27353f7266959`), `legacy/build/pdf.worker.min.mjs`
  (`cd10f3bdfa9bb5eb7632776675385f5948f4b09afe6b8b563b6199aa99d5da52`) and `cmaps/`. Reads the text of PDF files.

The language models are not in this repository; the extension downloads them from Mozilla on first use of each language
pair.

## Feedback

Bug reports and suggestions: [open an issue](https://github.com/jartificer/Multilingual-Reading-System/issues).

## Licence

The project's own code is licensed under the [Mozilla Public License 2.0](LICENSE). Bundled third-party files keep
their own licences, included next to them.

## Credits

Written with the help of an AI assistant (Claude). Translation engine and language models: Mozilla's Firefox
Translations (Bergamot).
