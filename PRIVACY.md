# Multilingual Reading System: privacy policy

Last updated: 16 December 2026 (2.6.0)

This policy covers the Multilingual Reading System add-on for Firefox and extension for Chrome and other Chromium
browsers. It has no accounts, no analytics, no advertising and no servers of its own. The developer collects no data
about you.

**What the extension can see.** The extension reads a web page only after you click its toolbar button in that tab,
and only until the page reloads or closes. It does not see your other tabs, your browsing history or any page you have
not activated it on. When you choose *Add this page to the reading list* (from the toolbar button's right-click menu) or *Save to reading list* (in the reading-mode panel),
it reads that page's article text once and keeps a copy for you. If you switched on *Import images*, it also
downloads the article's pictures from that site at that moment (as the page itself would, usually from the browser's
cache), so that reading the saved copy later never contacts the site.

**What stays on your device.** Settings, saved words, your practice schedule, your reading list (saved articles and
the books and documents you add, which are read in your browser and never uploaded), imported dictionaries and
downloaded language models are stored in your browser, in the extension's own storage. They stay there until you remove the
extension or delete them on its settings page. Backups are files you export and keep yourself.

**When data leaves your device.** Only in these cases, and only to the service named:

- On-device translation (the default): the first time you use a language pair, the extension downloads that pair's
  language model from Mozilla (firefox.settings.services.mozilla.com; in Firefox also
  firefox-settings-attachments.cdn.mozilla.net; in Chrome, Mozilla's public model storage at storage.googleapis.com).
  It checks Mozilla's list of models once a day and, if Mozilla publishes a newer model for a pair you have, downloads
  that too. The requests ask for model files and contain none of your text. Translation then happens on your device.
- Google or MyMemory translation, if you choose one as the engine: the words or sentences you translate are sent to
  Google (translate.googleapis.com) or MyMemory (api.mymemory.translated.net). With translation mode on, that means
  the text of each paragraph as it comes into view (also in articles and books from your reading list), and on YouTube or Netflix each subtitle line as it appears, not
  only the words you tap. Their own privacy policies apply.
- Google online voice, if you choose "Online voice (Google)": the text read aloud is sent to Google
  (translate.google.com).

Model downloads and translation requests are sent without your cookies. Online voice is played as ordinary audio, so
your browser may send Google its usual cookies for translate.google.com with it. Nothing is sent to the developer. No data is
sold, shared with anyone else, or used for any purpose other than translating and reading aloud what you ask for.

**On the page.** Reading mode adds its translations, and the text sizes and colours you chose for them, to the page you
are viewing, so that site's own scripts could see them while reading mode is on.

**Contact.** Questions: open an issue at
<https://github.com/jartificer/Multilingual-Reading-System/issues>, or write a review on the extension's page on
[addons.mozilla.org](https://addons.mozilla.org/en-US/firefox/addon/multilingual-reading-system/) or the
[Chrome Web Store](https://chromewebstore.google.com/detail/multilingual-reading-syst/kppbjnpgpefolfgcikonijmfgpjpkpac).
