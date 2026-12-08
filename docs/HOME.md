# Home base, popup with every setting, activity data (2.1.0)

Contract shared by the four lanes that build 2.1.0. Each lane owns its files exclusively (listed at the end); lanes talk only through the messages below.

## Background messages (lane DATA implements; others call them with `SL.send(type, payload)`)

All dates are **local** calendar days as `YYYY-MM-DD`. `lang` is a normalised code (`SL.normLang`).

| Message | Payload | Returns |
|---|---|---|
| `activity.add` | `{ lang, watch?, lines?, lookups?, cards?, reviews? }` (numbers to add; `watch` in seconds) | `true` |
| `activity.get` | `{ days? = 371, lang? }` (no `lang` = all languages summed) | `{ days: { 'YYYY-MM-DD': { watch, lines, lookups, cards, known, learning, reviews } }, streak, best, today: {…same counts}, week: {…same counts, last 7 days incl. today} }` |
| `stats.words` | `{ lang? }` (default: target language) | `{ lang, known, learning, ignored, total, byDay: { 'YYYY-MM-DD': { known, learning } } }` — `byDay` from `wt:<lang>` (day each word last changed, by its current status) |
| `recent.update` | `{ entry: { url, title, site, lang, time, duration, thumb?, used } }` | `true`, or `false` when skipped — key = `SL.videoKey(url)`; newest first, ≤ 50 entries; `at` = now. Kept only when `used` (Subling was used on the video: lookup, marked word, card, bookmark, dictation, shadowing) or the video is already listed; entries without `used` (from before 2.80) are dropped |
| `recent.list` | `{}` | `[{ key, url, title, site, lang, time, duration, thumb, used, at }]` newest first, only `used` entries |
| `recent.remove` | `{ key }` | `true` |
| `recent.open` | `{ key }` | `{ tabId }` — opens the video and resumes at `time` (same pending-jump mechanism as `bookmarks.open`, YouTube gets `&t=<s>s`) |
| `anki.stats` | `{ lang? }` | `{ ok, error?, deck, due, new, total, madeBySubling, reviewsByDay: { 'YYYY-MM-DD': n } }` — AnkiConnect `getNumCardsReviewedByDay`, `findCards` (`deck:"<deck>" is:due`, `is:new`), `findNotes` (`note:"Subling Sentence"`); `deck` = `SL.deckFor(settings, lang)`. `ok:false` when Anki is closed; never throws. Cached 60 s. |
| `anki.review` | `{ deck? }` | `{ ok, error? }` — AnkiConnect `guiDeckReview` (default deck = the language's deck) |
| `updates.get` | `{ force? }` | `{ current, latest, available, url, notes, checkedAt }` — GitHub `releases/latest` of `dynnx/subling`, at most every 12 h (cached in `storage.local.updateCheck`); offline → last cached, `latest:null` |
| `openPage` | `{ path }` | whitelist now also has `home/home.html` |

The background also counts on its own (no message needed): every `words.set` that moves a word to known/learning adds to that day's `known` / `learning`; every successful `anki.add` adds `cards: 1`; every `history.add` adds `lookups: 1`.

Storage: `storage.local.activity = { 'YYYY-MM-DD': { [lang]: { watch, lines, lookups, cards, known, learning } } }`, days older than 400 dropped; `storage.local.recent = [...]`. Neither is synced (docs/SYNC.md says so). Both are included in Backup export.

`SL.CHANGELOG` (in `src/shared/changelog.js`, loaded by pages that need it) = `[{ version, date: 'YYYY-MM-DD', items: ['…'] }]`, newest first.

## Content (lane PLAYER)

- While a video plays with Subling on: every 15 s `activity.add { lang, watch: <seconds played since last send>, lines: <new cues shown> }` and `recent.update` with the current time/duration (thumb: YouTube `https://i.ytimg.com/vi/<id>/mqdefault.jpg`; others none). Flush on pause/pagehide.
- Nothing is sent from incognito tabs or when Subling is off for the site.

## Pages

- `src/home/home.html` (lane HOME) — the home base. The popup's "Open Subling" and the toolbar context menu open it.
- Every extension page (home, library, reader, options) shows the same left sidebar from `src/ui/nav.js` + `src/ui/nav.css` (lane HOME): Home, Words, Bookmarks, History, Reader, Settings.
- The popup (lane POPUP) holds every setting itself, in pages that slide in, and links to Home.
- `src/cards/cards.html` (2.3.0) — Subling's own cards and studying them (docs/CARDS.md). In the sidebar under Home; Home's Review section has a "Your cards" panel.
- `src/study/study.html` (2.2.0) — one word or one saved line with every word tappable (the lookup card). Hash: `#s=<line>&t=<translation>&w=<word to open>&l=<lang>&title=&url=&time=`. The iPhone app opens it from Words (tap a word) and Bookmarks (tap a line).

## Lanes and files

- **DATA**: `src/bg/*`, `src/shared/changelog.js` (new), `src/shared/settings.js` (only if needed), `src/manifest.json`, `scripts/build.mjs`, `package.json`, `docs/SYNC.md`, `test/*.test.mjs` (new tests), `options/options.js` backup export lines only.
- **PLAYER**: `src/content/*`.
- **HOME**: `src/home/*` (new), `src/ui/nav.js`, `src/ui/nav.css` (new), `src/library/*`, `src/reader/*`, `src/options/options.html` + `options.css` (sidebar include only).
- **POPUP**: `src/popup/*`, `src/ui/settings-schema.js`, `src/ui/settings-ui.js`, `src/ui/settings-ui.css` (new).
