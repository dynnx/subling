# Contributing

Issues and pull requests are welcome — especially fixes for streaming sites, which change their players often.

- `src/` is the extension as it runs; there is no bundler. Content scripts share one global (`SL`) and load in the order listed in `src/manifest.json`.
- Site-specific knowledge (where native subtitles are drawn) lives in `src/content/sites.js`. Subtitle capture is in `src/content/inject.js` (page world) and `src/content/main.js`.
- Run `npm test` and `npm run build && npm run e2e` before sending a change.
- Keep the interface quiet: system font, solid surfaces, no decorative effects.
