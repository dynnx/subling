# Contributing

Issues and pull requests are welcome — especially fixes for streaming sites, which change their players often.

- `src/` is the extension as it runs; there is no bundler. Content scripts share one global (`SL`) and load in the order listed in `src/manifest.json`.
- Site-specific knowledge (where native subtitles are drawn) lives in `src/content/sites.js`. Subtitle capture is in `src/content/inject.js` (page world) and `src/content/main.js`.
- Run `npm test` and `npm run build && npm run e2e` before sending a change. The build checks each target (`scripts/check-build.mjs`): a file the manifest, a page, a stylesheet or a script names must be there, and a file nothing uses fails it. A new page goes in `OPEN_PAGES` (bg/background.js) or a link; a new background script in `BG` (scripts/build.mjs) and the `importScripts` line of bg/background.js.
- Anything that contacts a new host goes in [PRIVACY.md](PRIVACY.md).
- Keep the interface quiet: system font, solid surfaces, no decorative effects.
