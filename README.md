# Subling

**Learn languages from the videos you already watch.** Subling is a free, open-source browser extension that puts two subtitles on any video, lets you click a word for its meaning, colours the words you don't know yet, and turns any line into an Anki card with its screenshot and audio.

No account, no subscription, no courses — just your shows, a dictionary and Anki.

![Lookup card on a video](docs/lookup-card.png)

## What it does

| | |
|---|---|
| **Dual subtitles** | The language you're learning on top, your own language underneath. Uses the site's real subtitles when they exist (Netflix, YouTube and others) and machine translation when they don't. Translation can be shown, blurred until you point at it, or hidden. |
| **Click any word** | Translation, Wiktionary definitions, Jisho for Japanese, definitions in the language itself, example sentences from Tatoeba with translations, other lines from the same video that use the word, pronunciation, and links to Forvo, Reverso, YouGlish and language-specific dictionaries. |
| **Phrases** | Press <kbd>→</kbd> in the card to add the next word (and <kbd>←</kbd> to remove it) to look up expressions such as *darse cuenta* or *en fait*. |
| **Word colours** | Every word is New, Learning, Known or Ignored. New and learning words are underlined in their own colours, so you see at a glance what you don't know. Press <kbd>1</kbd>–<kbd>4</kbd> in the card. |
| **Comprehension score** | The toolbar shows what share of the words in the current subtitles you know. The transcript marks *i+1* lines — lines with exactly one new word, the best ones to learn from. |
| **Anki cards in one key** | <kbd>E</kbd> makes a sentence card with the word in bold, the translation, the definition, a screenshot of the frame, the audio of the line and a spoken version of the word. A note type is made for you, or map the fields to your own. If Anki is closed, cards wait and go out when it opens. |
| **Study controls** | <kbd>A</kbd> previous line · <kbd>S</kbd> replay · <kbd>D</kbd> next line · <kbd>Q</kbd> pause after every line · <kbd>X</kbd> translation show/blur/hide · <kbd>H</kbd> transcript · <kbd>W</kbd> mark the line's new words known · playback speed and subtitle timing in the menu. |
| **Transcript** | The whole episode as a list: click a time to jump, click a word to look it up, search, add any line to Anki, save the subtitles as `.srt`. |
| **Readings** | Furigana above Japanese kanji, pinyin above Chinese, and an optional romanization line for any non-Latin script. |
| **Your own subtitles** | Drop an `.srt`, `.vtt`, `.ass` or `.ttml` file on any video. |
| **Any web page** | Hold <kbd>Shift</kbd> and point at a word to look it up, or right-click a selection. Optionally colour new and learning words in articles, without changing the page. |
| **Word list** | Search and edit your words, import a known-word list (text/CSV) or straight from an Anki deck (mature cards become Known), export to CSV, back up everything to a file. |

### Sites

Works on **YouTube, Netflix, Disney+, Prime Video, Hulu, Max, Crunchyroll, Apple TV+, Paramount+, Peacock, Viki, Bilibili, Vimeo, Udemy, Twitch, Dailymotion, TVer, ABEMA, RTVE, ARTE** and any other site with an HTML5 video player. Subling picks up the subtitle files the player downloads, `<track>` elements, and — as a last resort — the subtitles drawn on the screen.

On YouTube and Netflix Subling loads your learning language and your own language by itself. On most other sites, turn on subtitles in your learning language once in the player; Subling takes it from there and translates.

### Languages

All 110+ languages Google Translate supports, including Japanese, Chinese, Thai, Lao, Khmer and Burmese, which are split into words automatically. Right-to-left scripts (Arabic, Hebrew, Persian, Urdu) are displayed correctly.

## Install

### Chrome, Edge, Brave, Arc, Opera, Vivaldi

1. Download `subling-chrome-x.y.z.zip` from the [latest release](https://github.com/dynnx/subling/releases/latest) and unzip it.
2. Open `chrome://extensions` (or `edge://extensions`), turn on **Developer mode**.
3. Click **Load unpacked** and choose the unzipped folder.

### Firefox (140 or newer)

1. Download `subling-firefox-x.y.z.zip` from the [latest release](https://github.com/dynnx/subling/releases/latest).
2. Open `about:debugging#/runtime/this-firefox` → **Load Temporary Add-on…** and pick the zip (temporary add-ons are removed when Firefox restarts; for a permanent install use Firefox Developer Edition / Nightly with `xpinstall.signatures.required` set to `false`, or sign the zip on addons.mozilla.org).
3. Click the Subling button and press **Allow** so it can read subtitles on websites.

### Anki (optional)

1. Install [Anki](https://apps.ankiweb.net).
2. In Anki: **Tools → Add-ons → Get Add-ons…**, enter **2055492159** ([AnkiConnect](https://ankiweb.net/shared/info/2055492159)), restart Anki.
3. In Subling's settings, open **Anki** and press **Connect**. Anki asks whether to allow Subling — choose **Yes**.

Keep Anki open while you watch. Cards you make while it's closed are saved and sent later.

## How it works

- A small script in the page notices subtitle files as the video player downloads them (WebVTT, SRT, TTML/DFXP, ASS, YouTube's own formats) and hands them to the extension. On Netflix it reads the list of subtitle tracks, so both languages load without you choosing them. On YouTube it asks the player for captions in your languages.
- Words are split with the browser's own `Intl.Segmenter`, which uses dictionaries for languages written without spaces.
- Look-ups and translations go to Google Translate's public endpoint (or DeepL, LibreTranslate or MyMemory if you choose), Wiktionary, Tatoeba and Jisho.
- Screenshots are taken from the video frame (or from the visible tab for protected video). Audio is recorded by replaying the line: from the video element, or from the tab on protected services in Chrome.
- Cards go to Anki through AnkiConnect on your own computer.

Everything you save — settings, word lists, history — stays in your browser. See [PRIVACY.md](PRIVACY.md).

## Screens

| Transcript | Toolbar menu | Settings |
|---|---|---|
| ![Transcript](docs/transcript.png) | ![Popup](docs/popup.png) | ![Settings](docs/settings.png) |

## Build from source

Needs Node 20+.

```sh
npm install          # only needed for the browser tests
npm run build        # -> dist/chrome, dist/firefox and zips
npm test             # unit tests (parsers, word splitting, settings)
npm run e2e          # loads the extension in headless Chromium against a local video page
```

The extension itself has no dependencies and no build step beyond copying files: `src/` is what runs.

```
src/
  bg/          background: translation, dictionaries, Anki, screenshots
  content/     page side: subtitle capture, parsers, overlay, lookup card, reader
  popup/       toolbar popup
  options/     settings page
  shared/      languages, settings
  offscreen/   Chrome-only audio playback and tab recording
```

## Notes and limits

- Protected streams (Netflix, Disney+, Prime Video, Max…) show a black frame to screenshots in some browsers; audio is recorded from the tab in Chrome. In Firefox, cards from those services may come without image or audio.
- Streaming sites change their players often. If subtitles stop appearing on a site, turn on subtitles in the player and reload; if that doesn't help, [open an issue](https://github.com/dynnx/subling/issues).
- Subling uses free public endpoints for translation. If you translate a lot, adding your own DeepL key in settings is faster and more reliable.

## Credits

Dictionary data from [Wiktionary](https://en.wiktionary.org) (CC BY-SA), example sentences from [Tatoeba](https://tatoeba.org) (CC BY 2.0 FR), Japanese entries from [Jisho](https://jisho.org) (JMdict/EDICT, CC BY-SA). Cards through [AnkiConnect](https://foosoft.net/projects/anki-connect/). Subling is an independent project and isn't affiliated with any of the services it works with.

## License

[MIT](LICENSE)
