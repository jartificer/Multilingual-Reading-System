# Multilingual Reading System (Firefox add-on)

Read any web page or YouTube video in another language. Tap or drag words for inline translations, use offline
dictionaries (StarDict, DSL, TSV/CSV, JSON), line-by-line translation mode, transliteration (kana/romaji, pinyin, …),
text-to-speech and flashcards. Everything runs inside the browser; no server or Python is needed.

## Using it
* **Reading mode (on the page itself):** click the toolbar button on any page. The page keeps its own look; tap a word to
  see its translation above it, tap it again to hide it. Hold and drag (or drag with the mouse) across words for a phrase;
  a small + joins two neighbouring annotations. Tap an annotation for other engines, the dictionary entry, listening,
  combining or removing. Long-press a link (or Ctrl/Cmd-click) to open it. Saved words always show their saved translation.
  Choosing an engine in that popup makes it the default for later translations, until you pick another.
* The 文A button holds the settings: text language, target language, engine (On device, Dictionary, Google, MyMemory), reading aid (kana/romaji, pinyin, …), translation mode (under each paragraph or line by line) and voice.
  ▶ reads the page aloud from where you are; ■ stops. › hides the controls to a dot on the right edge that fades
  out when you are not using the page; move the mouse or touch the screen to see it, click it to bring the controls back. ✕ (or the toolbar button) switches reading mode off and puts the
  page back exactly as it was.
* **YouTube and Netflix:** tap words in the subtitles on the video (the video pauses), or drag across them for a phrase;
  on YouTube also in the transcript panel. Translation mode adds a translated line under the subtitles, and reading aids
  (kana, pinyin, …) apply to them. The language is detected from the subtitles themselves. Netflix shows some languages
  (often Japanese, Chinese or Korean) as pictures rather than text; those can't be tapped or translated.
* **Reader page:** right-click the toolbar button > "practice & reading list", or 文A > "Practice & reading list", for
  flashcards, the reading list, dictionaries and backup. Right-click a page/link/selection to open it in the reader view.
  Words you look up in reading mode appear in the same practice list.

## Installing
* **Try it now (desktop):** `about:debugging` > This Firefox > Load Temporary Add-on > choose `manifest.json`
  (or the .xpi). It is removed when Firefox restarts.
* **Permanent:** Firefox release only runs signed add-ons. Sign it for yourself (free, "unlisted"):
  `npx web-ext sign --channel=unlisted --api-key=... --api-secret=...` (keys from addons.mozilla.org > Developer Hub > API keys),
  or upload the .xpi at addons.mozilla.org/developers as "On your own". Install the signed .xpi you get back.
  The add-on ID is `polyglot-reader@jartificer`; keep it unchanged for every later version.
* **Firefox for Android:** add-ons must come from addons.mozilla.org (or a custom collection) - list it there, or use Nightly.

## On-device translation (default)
"On device" runs Bergamot, the engine behind Firefox Translations, inside the add-on (the engine ships in the package:
lib/bergamot/bergamot-translator.wasm, Firefox's bergamot-translator v0.6.0). The first time a language pair is used, the
add-on downloads that pair's language model (about 20-40 MB, data only) from Mozilla's public model service
(firefox.settings.services.mozilla.com), checks it against Mozilla's published SHA-256 hash, and stores it in the add-on.
After that it works offline, and the text never leaves your device. If Mozilla has no model for a pair (directly or
through English), the add-on says so and translates nothing; you can then choose an online engine yourself.

## Privacy
Pages are processed locally. Text is sent to an online service only when you choose it: Google or MyMemory as the
translation engine, or "Online voice (Google)" as the voice. "Automatic" voice uses only offline voices on your device.
Imports from the URL box are fetched without your cookies (YouTube excepted). Reading mode adds its annotations to the
page itself, so the site's own scripts can see them.

Bundled: kuromoji 0.1.2 (Apache-2.0, Japanese readings), pinyin-pro 3.19.6 (MIT), fzstd 0.1.1 (MIT) and Firefox's
bergamot-translator.js glue v0.6.0 (MPL-2.0, from mozilla/translations).

## Licence
Multilingual Reading System's own code: Mozilla Public License 2.0 (see LICENSE). Bundled libraries keep their own licences, included next to them in lib/.
