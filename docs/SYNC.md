# Sync

Subling keeps your word list, settings, bookmarks and cards made on the go in step between browsers and the iPhone app. There is no Subling server: data goes to a **secret GitHub Gist in your own account**, through a GitHub token you create.

## Setting it up

1. In Subling's settings → **Sync**, choose **Sign in with GitHub**. Subling shows a code; **Copy Code and Open GitHub** opens github.com/login/device, where you paste it and authorize Subling (it asks for gists only). The page connects by itself when you do. The first device creates the gist; the others find it.
2. Or, under **Use a token instead**: on GitHub, **Settings → Developer settings → Personal access tokens → Fine-grained tokens → Generate new token**, set **Gists** to *Read and write* under *Account permissions* (a classic token with the `gist` scope also works), and paste it in Subling's settings → **Sync** (browser) or in the Subling app → **Sync** (iPhone).

## The gist

- Description: `Subling sync` — file name: `subling-sync.json`. Secret (not public).
- Devices find it by listing the user's gists (`GET /gists`, paginated) and taking the newest one that has a file named `subling-sync.json`. Its id is then remembered.
- When the file is larger than ~1 MB, the API marks it `truncated`; read `raw_url` instead.

## Document (version 1)

```json
{
  "format": "subling-sync",
  "version": 1,
  "updated": 1765100000000,
  "words": {
    "es": { "perro": [2, 1765100000000], "cocina": [1, 1765000000000], "gato": [0, 1765050000000] }
  },
  "settings": { "_ts": 1765100000000, "targetLang": "es", "nativeLang": "en" },
  "cards": [
    { "id": "k9x2…", "ts": 1765100000000, "from": "iphone", "note": { "…": "same payload the extension sends to anki.add" } }
  ],
  "sentCards": { "k9x2…": 1765100500000 },
  "bookmarks": {
    "b7f1…": { "id": "b7f1…", "ts": 1765100000000, "key": "yt:dQw4w9WgXcQ", "url": "https://www.youtube.com/watch?v=…", "title": "…", "site": "youtube", "time": 83.2, "end": 86.0, "text": "¿Dónde está la biblioteca?", "translation": "Where is the library?", "lang": "es", "thumb": "data:image/jpeg;base64,…" },
    "c2a9…": { "id": "c2a9…", "ts": 1765100900000, "deleted": true }
  },
  "deck": {
    "teki8digik2y": { "id": "teki8digik2y", "ts": 1765100000000, "updated": 1765101000000, "lang": "es", "word": "perro", "sentence": "El perro come pan.", "…": "…", "srs": { "state": "review", "due": 1765180000000, "ivl": 3, "ease": 2.5, "step": 0, "reps": 3, "lapses": 0, "last": 1765101000000 } }
  }
}
```

- `words[lang][word] = [status, ts]` — `lang` is a normalised code (`SL.normLang`), `word` is `SL.normWord(word, lang)`. Status: `0` new/removed (a tombstone), `1` learning, `2` known, `3` ignored. `ts` is milliseconds since 1970 of the last change.
- `settings` — the portable settings only (`SL.sync` `PORTABLE` in `src/bg/sync.js`): languages; subtitle display (`subsEnabled`, `translationMode`, `translationSource`, `showRomanization`, `showReadings`, `subtitleScale`, `subtitleBottom`, `hideNativeSubs`, `hideSubsUntilHover`, `hideTarget`, `hideSecondary`, `secondaryScale`, `secondaryDelay`, `subShade`, `subShadeOpacity`, `stripBrackets`, `wordGlosses`, `genderColors`, `cornerButton`, `arrowKeys`); play modes (`playMode`, `customMode` = `{ pauseBefore, beforeShow: 'target'|'secondary', pauseAfter, hidePlaying, showOnPause, onlyI1 }`, `skipSilence`, `autoPause`, `unpauseAfter`, `pauseOnHover`); colours; lookup options (`lookupTrigger`, `hoverLookup`, `hoverLookupUnknownOnly`, `pauseOnLookup`, `resumeAfterLookup`, `autoLookupOnPause`, dictionaries, `translator`, TTS rate, `externalLinks`, page lookup); Anki deck names and card options (incl. `ankiAudioPadStart` / `ankiAudioPadEnd`: seconds or `null` = use `ankiAudioPad`); every shortcut (`key*`); page `theme`. A reader takes a value only when its type matches the default's (`null` defaults take `null` or a number; object settings keep only known keys of the right type). Not `toolbar` (the bar at the top of the video: `'top'`, `'folded'` or `'hidden'`): it is a per-device choice. Never tokens, URLs or keys, and nothing tied to one device (TTS voice, Anki note type and field mapping, `renderMode` — light mode is picked per device). `_ts` is when they last changed; the newer object wins as a whole. Readers ignore keys they don't know.
- `cards` — Anki cards made on a device that can't reach Anki (the iPhone). A desktop browser that uses Anki adds them to Anki (or its own Anki queue while Anki is closed), then records their ids in `sentCards`. A browser with `ankiUse: 'off'`, or on `'auto'` before it ever reached Anki and while Anki doesn't answer, leaves them in the gist for one that does. Images are at most 480 px wide JPEG; no audio. Cards older than 30 days and `sentCards` entries older than 30 days are dropped.

- `bookmarks[id]` — saved subtitle lines to come back to. `id` = `SL.hash(key + '|' + round(time × 10))`, so the same line bookmarked twice is one entry. `key` is the video key (`SL.videoKey(url)`: `yt:<id>`, `nf:<id>`, else origin + path); it is optional when reading — recompute it from `url` if missing. `time`/`end` are seconds in the video; `title` ≤ 300 chars, `text`/`translation` ≤ 1000, `site` (`youtube`, `netflix`, …) and `lang` (normalised code). `thumb` is an optional `data:image/jpeg;base64,…` URL at most 192 px wide; in the gist it is at most 16 384 characters (≈ 12 KB) — a longer one is left out of the gist (the device that made it keeps it). All thumbnails in the gist together stay within 3 000 000 characters: after merging, the newest live bookmarks keep theirs and older ones are written without one (devices that have it keep it locally; with equal `ts` the entry without a thumbnail wins the tie, so this settles). `url` must be http(s); entries that aren't readable are skipped. A removed bookmark becomes `{ id, ts, deleted: true }`; tombstones older than 30 days are dropped. At most 5 000 live bookmarks per device: beyond that the oldest become tombstones.

- `deck[id]` — Subling's own cards (docs/CARDS.md), in the stored shape of `storage.local.deck` without media: text, video address and time, `media` flags, `intro`, `suspended` and the schedule `srs`. A removed card is `{ id, updated, deleted: true }`, dropped after 30 days. Left out of the document when there are none.

## Merging

Every sync is read → merge → write:

- **Words:** for each `(lang, word)` keep the entry with the larger `ts` (ties: the higher status). Local status `0` with a `ts` means "removed here" and wins over an older remote status.
- **Settings:** keep whichever side has the larger `_ts`.
- **Cards:** union by `id`, minus ids in `sentCards`.
- **Deck:** per `id`, two live copies keep the schedule with the larger `srsAt` and the rest with the larger `editAt` (on a tie the larger stable JSON of that part), so an answer given on one device and an edit on another are both kept; a copy put together from both gets `updated` one more than the larger of the two, so older copies of Subling, which take the newer entry whole, take it too. A removal against a live copy: the larger `updated` wins (on a tie the removal). Entries without `srsAt`/`editAt` count both as `updated`.
- **Bookmarks:** per `id`, the entry with the larger `ts` wins (a tombstone included). Equal `ts`: the tombstone wins; two live entries with equal `ts` keep the one whose stable JSON (sorted keys) sorts last. Bookmarking a removed line again gives it a `ts` newer than its tombstone.
- Write back only when the merged document differs from the remote one. Merging is idempotent, so two devices syncing at once heal on the next sync.

## In the extension

- `storage.local.bookmarks = { [id]: bookmark }` in the same shape as the document (tombstones included; local thumbnails may be up to 48 000 characters), written only by the background: `bookmarks.add { bookmark }` → stored bookmark, `bookmarks.remove { id }` → `true`, `bookmarks.list { key? }` → live ones newest first, `bookmarks.open { id }` (focuses a tab on that video and sends it `{ type: 'seek', time }`, or opens a new tab — YouTube with `&t=<s>s` — and keeps a pending jump for 2 minutes that the player collects with `jump.take { url }` → `{ time } | null`). After any change, sync included, the background sends `{ type: 'bookmarks.changed', key }` to tabs on that video and to extension pages. A bookmark change schedules a sync like a word change.

- `storage.sync.settingsVersion` — which one-time settings migrations ran on this browser profile (`1`: a stored `toolbar: 'auto'` from round 2 becomes the default; `2`, 2.4.0: an old `'hidden'`, `'auto'` or `'always'` is dropped, so the new bar at the top shows). Not in the gist.
- Caches that never sync and are not part of a backup: `storage.local['gl2:<sl>-<tl>'] = { word: gloss }` (short word translations shown above subtitles, `''` = none, newest last, ≤ 20 000), `storage.local['gd:<lang>'] = { word: 'm'|'f'|'n'|'c'|'m/f'|'' }` (noun gender from Wiktionary, ≤ 20 000), and the frequency lists (IndexedDB `subling` / store `freq`, key = language, value = words in rank order joined by newlines; `storage.local['fq:<lang>']` where IndexedDB is missing).
- Local only, never synced: `storage.local.activity` (daily counts for the home base), `storage.local.recent` (continue watching) and `storage.local.updateCheck` (the cached release check). `activity` and `recent` are part of a backup file; `updateCheck` is not.
- `storage.local['wt:<lang>'] = { word: ts }` sits beside `w:<lang>` (`{ word: status }`) and records when each word last changed; removals stay in `wt` with no entry in `w`.
- `storage.local.syncConfig = { token, gistId, auto }`, `storage.local.syncState = { lastSync, lastError, words }`. The token never goes to `storage.sync`.
- **Sign in with GitHub** is GitHub's OAuth device flow: `sync.signin.start` → `{ id, code, url, interval, expiresIn }` (POST github.com/login/device/code, scope `gist`; the device code stays in the engine), then the page sends `sync.signin.poll { id }` every `interval` seconds → `{ pending, interval }` until GitHub gives the token, which goes through `sync.config.set`'s checks and returns its result with `done: true`. `sync.signin.cancel { id }`. It needs Subling's OAuth App client ID (`GITHUB_CLIENT_ID` in `src/bg/sync.js`; public by design, no secret; the app has *Enable Device Flow* on). Without one, `sync.status` says `signin: false` and the page offers the token only.
- Background messages: `sync.now` → `{ ok, pulled, pushed, cards, words, bookmarks }` (`bookmarks` = bookmarks changed here), `sync.status`, `sync.config.set`, `sync.disconnect`.
- When GitHub refuses the token (expired, revoked or without gist access), `syncState.signinAgain` is set: automatic syncs stop, and the Sync screens offer signing in again next to Disconnect. Connecting again or disconnecting clears it.
- Auto sync: on start, 30 s after a word change, and every 15 minutes.
- **Safari (iPhone, iPad, Mac):** if `syncConfig.token` is empty, the extension asks the app for it with `browser.runtime.sendNativeMessage('io.github.dynnx.subling', { type: 'sync.config' })` → `{ token, gistId }` (the app keeps them in its shared App Group).

## In the iPhone app

The app reads and writes the same document with the same rules: it shows the word list and stats, lets you change a word's status, and edits the shared settings.
