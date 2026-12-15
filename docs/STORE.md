# Publishing Subling: Chrome Web Store, notarized Mac app, TestFlight

Everything to paste is below. The pictures are in `store/` (`npm run build && node scripts/store-shots.mjs` takes them again).

## Chrome Web Store

**Once:** sign in at [the developer dashboard](https://chrome.google.com/webstore/devconsole), accept the agreement and pay the one-time registration fee. The Google account needs 2-Step Verification. A new account can have two published extensions, so Subling and CueDeck fit.

**Then:** `npm run build` → **Add new item** → choose `dist/subling-chrome-<version>.zip` → fill in the tabs → **Submit for review**. Subling asks for access to all sites, so expect a longer review. Copies from the store update themselves and don't show the "new version" notice.

### Store listing

- **Category:** Education. **Language:** English.
- **Screenshots:** `store/1-…png` to `store/4-…png`. **Small promo tile:** `store/promo-440x280.png`.
- **Homepage:** https://github.com/dynnx/subling. **Support:** https://github.com/dynnx/subling/issues.
- **Description:**

> Subling turns the videos you already watch into language lessons: two subtitles at once, the meaning of any word with a click, and flashcards from the lines you want to keep.
>
> WATCH
> • The language you're learning on top, your own underneath.
> • Words are coloured by how well you know them, so new ones stand out.
> • Replay a line, stop after each line, or pause only at new words.
> • Every line in a list beside the video: search it, or click to jump there.
>
> LOOK UP
> • Click a word for its translation, dictionary entry, example sentences and pronunciation.
> • Works on web pages too.
>
> REMEMBER
> • One click makes a card with the line, its picture and its sound.
> • Study cards in Subling with spaced repetition, or send them to Anki.
> • Dictation and shadowing to practise listening and speaking.
>
> Works on YouTube, Netflix and most sites with a video player and subtitles.
>
> Free and open source. No account, no ads, no tracking, no limits. Subling is an independent project, not affiliated with the services named here.

### Privacy tab

- **Single purpose:** Help people learn a language from subtitles and text: show them in two languages, look up words, and save them as flashcards.
- **Remote code:** No, I am not using remote code. (The word lists and the optional speech model's weights it downloads are data; all code, WebAssembly included, is in the package.)
- **Privacy policy:** https://github.com/dynnx/subling/blob/main/PRIVACY.md
- **Data use:** tick **Website content** (words and subtitle lines go to the translation services) and **Authentication information** (the user's own GitHub sign-in for sync, kept in the browser and sent only to GitHub). Then tick the three statements at the bottom; all are true.

| Permission | Justification to paste |
|---|---|
| storage | Keeps the user's words, cards and settings in their browser. |
| unlimitedStorage | Cards hold pictures and audio clips, which pass the normal storage limit. |
| contextMenus | Adds "Look up" and "Add as a card" for selected text to the right-click menu. |
| alarms | Sends cards that are waiting for Anki every few minutes, and runs the daily study reminder if the user turns it on. |
| offscreen | Records the sound of one subtitle line for a card in a hidden document; a service worker can't. Also runs on-device speech recognition that writes subtitles for videos that have none. |
| tabCapture | Captures the picture and sound of a line for a flashcard on players that block the normal way, only after the user allows it for that tab. |
| declarativeNetRequestWithHostAccess | Adds a Referer that names Subling to the YouTube player embedded in Subling's own Cards page; YouTube refuses to play a clip without one (error 153). The requests of web pages are not changed. |
| scripting | Starts Subling in tabs that were already open when it was installed or updated, and runs the popup's "why are there no subtitles" check. |
| notifications (optional) | Shows the daily study reminder, asked for only when the user turns it on. |
| Host permission (all sites) | Subling works with any site that has a video player: it finds the video and its subtitle file, draws the subtitles over it, and looks up words on any page the user reads. Subtitle files load when the page does, so it has to be there from the start. |

## The Mac app, notarized

Notarized means Apple checked the app, so it opens on any Mac with no "Open Anyway" step.

```sh
UNIVERSAL=1 sh mac/scripts/build-app.sh --notarize
```

It signs with the Mac's **Developer ID Application** certificate, sends the app to Apple with the key in `~/.secrets/asc.env`, waits (a few minutes), attaches Apple's ticket and writes `dist/subling-mac-<version>.zip`. The name on the certificate is visible to anyone who inspects the app.

The release workflow has no certificate, so a new tag first gets an app that isn't notarized. When its **mac** job is done, replace it:

```sh
gh release upload v<version> dist/subling-mac-<version>.zip --clobber
```

## iPhone app on TestFlight

TestFlight gives people a link that installs the app; no Xcode and no 7-day limit.

1. **Create the app, once:** [App Store Connect](https://appstoreconnect.apple.com/apps) → **+** → **New App**: iOS, name *Subling: Learn by Watching* (a name must be free on the App Store), English, bundle id `io.github.dynnx.subling`, SKU `subling`.
2. **Upload:** `ios/scripts/testflight.sh`. It builds, checks and uploads in one command (`--check` uploads nothing).
3. **Make the link:** TestFlight → make an internal group first, then **External Testing +** → add the build. Fill in the beta description and review contact, submit, and after Apple approves that first build press **Create Public Link**.

- **Beta description:** Learn languages from videos: two subtitles, tap a word for its meaning, and cards from the lines you want to keep.
- **Review notes:** No account or sign-in is needed. To try it: open Watch, play your own video from Files with an .srt subtitle file, and tap a word. "Sign in with GitHub" is optional and only syncs words through the user's own GitHub account.

Apple reviews the first build. **Watch** shows other sites' videos with Subling's subtitles over them, and a reviewer may ask about the rights to that content; the app plays the sites' own pages and downloads no videos.
