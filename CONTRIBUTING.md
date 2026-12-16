# Contributing

Issues and pull requests are welcome — especially fixes for streaming sites, which change their players often.

- `src/` is the extension as it runs; there is no bundler. Content scripts share one global (`SL`) and load in the order listed in `src/manifest.json`.
- Site-specific knowledge (where native subtitles are drawn) lives in `src/content/sites.js`. Subtitle capture is in `src/content/inject.js` (page world) and `src/content/main.js`.
- Run `npm test` and `npm run build && npm run e2e` before sending a change. The build checks each target (`scripts/check-build.mjs`): a file the manifest, a page, a stylesheet or a script names must be there, and a file nothing uses fails it. A new page goes in `OPEN_PAGES` (bg/background.js) or a link; a new background script in `BG` (scripts/build.mjs) and the `importScripts` line of bg/background.js.
- Anything that contacts a new host goes in [PRIVACY.md](PRIVACY.md).
- Keep the interface quiet: system font, solid surfaces, no decorative effects.

## Build from source

Needs Node 20+.

```sh
npm install           # only needed for the browser tests
npm run build         # -> dist/chrome, dist/firefox and their zips, each checked: every file it names is there, nothing extra
npm run build:ios     # -> dist/app and dist/safari, the web parts of the iPhone/iPad app (docs/IOS.md)
npm run build:mac     # -> dist/mac/Subling.app, the Mac app (docs/HARBOR.md); --install puts it in Applications
npm test              # unit tests (parsers, word splitting, settings, sync, Anki, bookmarks, cards, the background, the builds)
npm run e2e           # loads the extension in headless Chromium against local video pages, one built like Netflix's player
npm run e2e:live      # the same on real sites (needs the network): a YouTube video (subtitles, a lookup, YouTube's own keys still working) a TED talk, a Tubi film and RTVE's news
```

The extension has no dependencies and no build step beyond copying files, except the code its AI subtitle engine runs on, which the Chrome build downloads once from npm ([docs/MADE-SUBTITLES.md](docs/MADE-SUBTITLES.md)): `src/` is what runs, and you can load `src/` itself as an unpacked extension while developing.

```
src/
  bg/          background: translation, dictionaries, Anki, cards, sync, bookmarks, home base
  content/     page side: subtitle capture, parsers, overlay, lookup card, reader
  popup/       the Subling menu
  options/     settings page
  home/        home base: daily goal, continue watching, your cards
  library/     words, bookmarks and history
  cards/       your cards; study/ reviews them
  reader/      read an article or text with lookups
  ui/          parts the pages share (navigation, language sheet, settings)
  shared/      languages, settings, flags, the card scheduler
  offscreen/   Chrome-only audio playback, tab recording and subtitles made from the sound
ios/           the iPhone/iPad app and its Safari extension (SwiftUI, XcodeGen)
```

## How it works

- A small script in the page notices subtitle files as the video player downloads them (WebVTT, SRT, TTML/DFXP, ASS, YouTube's own formats) and hands them to the extension. On Netflix it reads the list of subtitle tracks, so both languages load without you choosing them. On YouTube it asks the player for captions in your languages.
- Words are split with the browser's own `Intl.Segmenter`, which uses dictionaries for languages written without spaces.
- Translations come from Google Translate's free public endpoint by default, with Microsoft's free translator (the one built into Edge, or Bing Translator) and MyMemory as fallbacks; you can use your own DeepL key or LibreTranslate server instead. Definitions and examples come from Wiktionary, Tatoeba and Jisho; native speakers' recordings are the ones Wiktionary lists, played from Wikimedia Commons' MP3 copies. Word frequency lists and word forms are downloaded from GitHub once per language.
- Screenshots are taken from the video frame (or from the visible tab for protected video). Audio is recorded by replaying the line: from the video element, or from the tab on protected services in Chrome.
- Cards go to Anki through AnkiConnect on your own computer.

Everything you save stays on your devices, and in your own Gist if you turn on sync. See [PRIVACY.md](PRIVACY.md).
