# Subling on iPhone and iPad

Subling on the iPhone is an app, not a Safari add-on. Everything happens inside it:

- **Shorts**: swipe through real YouTube Shorts in the language you learn. The line being said is in a panel at the bottom; tap a word for its meaning. See [Shorts](#shorts).
- **Today**: one button for the next thing to do: five new words, then the cards due, then something to watch. Each finished step lights a window in the house at the top. Below are videos to go on with and your progress. Settings is the gear at the top.
- **Watch**: a browser for videos with Subling built in. Open YouTube (or any video site), search, or paste a link you copied. You get dual subtitles, tap-a-word lookups, word colours and bookmarks, the same as in Chrome or Firefox. Turn the phone sideways for a full-screen picture that keeps the subtitles. You can also play **your own video from Files**, with an optional `.srt`, `.vtt` or `.ass` subtitle file.
- **Words**: your language and level, the words you are learning and know, your cards, **Saved Lines** (bookmarked subtitle lines; tap one and Watch opens the video there), words heard often and words you looked up. Swipe a word to mark it Known, Learning, Ignored or New.
- **Read Something** (in Words): paste an article or open a web address, then tap words to look them up and mark them.
- **Settings** (the gear at the top of Today): everything that applies on the phone, with search. The AnkiConnect address and key, Anki note types and card design, recording options and keyboard shortcuts are only in the browser's settings.

The app also contains an optional Safari extension. It adds Subling to videos you open in Safari itself (*Settings → Also in Safari*). The app doesn't need it.

Subling is not on the App Store. The easy way to get it is [AltStore or Sideloadly](INSTALL.md#iphone-and-ipad), without Xcode. The rest of this part is for building it yourself on a Mac, which takes about ten minutes.

## What you need to build it

- A Mac with **Xcode 16 or newer** (free on the Mac App Store) and **Node.js 18+**.
- An iPhone or iPad with **iOS 17 or newer**, and a USB cable (or the same Wi-Fi after the first run).
- An **Apple ID**. A free one works; see [Signing](#signing) for the difference.

## Build and install

```sh
git clone https://github.com/dynnx/subling.git
cd subling
npm run build:ios    # puts the app's web part in dist/app and the Safari extension in dist/safari
open ios/Subling.xcodeproj
```

In Xcode:

1. Click the **Subling** project in the sidebar. For **each** of the two targets, **Subling** and **SublingExtension**, open **Signing & Capabilities** and pick your **Team** (your Apple ID; add it under *Xcode → Settings → Accounts* if the list is empty).
2. The bundle id `io.github.dynnx.subling` already belongs to the maintainer's account (team `2VR5L58D7U`, set in the project). Change it to your own in both targets, for example `com.yourname.subling` and `com.yourname.subling.Extension`. The extension's id must start with the app's id. The app uses no special capabilities, so nothing else needs changing.
3. Connect your iPhone, unlock it, and pick it at the top of the Xcode window.
4. Press **Run** (⌘R). The first time, the iPhone asks you to trust the developer: *Settings → General → VPN & Device Management → your Apple ID → Trust*. Also turn on *Settings → Privacy & Security → Developer Mode* when iOS asks for it.

Xcode runs `node scripts/build.mjs app` before each build (`ios/scripts/build-web.sh`), so changes in `src/` show up on the phone after a Run. If Xcode can't find Node.js, run `npm run build:ios` yourself first; the build stops with a message when `dist/app` is missing.

### One command (without opening Xcode)

Once the bundle ids and team are yours (step 2 above, or `DEVELOPMENT_TEAM` in `ios/project.yml` and `ios/Subling.xcodeproj`), and Xcode has made a profile for your iPhone once (step 4), a plain Terminal command rebuilds and reinstalls:

```sh
ios/scripts/install-on-iphone.sh            # first available iPhone/iPad
ios/scripts/install-on-iphone.sh <udid>     # a given one (xcrun devicectl list devices)
```

It builds the web parts, signs automatically, installs and opens the app. If `~/.secrets/asc.env` holds an App Store Connect API key (`ASC_KEY_PATH`, `ASC_KEY_ID`, `ASC_ISSUER_ID`), Xcode may use it to update profiles.

The phone must be unlocked, connected by cable (or on the same Wi-Fi after the first time), with **Developer Mode** on (*Settings → Privacy & Security → Developer Mode*). If iOS says the developer isn't trusted: *Settings → General → VPN & Device Management → your developer account → Trust*.

If you change targets or add Swift files, regenerate the project with [XcodeGen](https://github.com/yonaskolb/XcodeGen): `brew install xcodegen`, then `cd ios && xcodegen`. The generated project is committed, so this isn't needed for a plain build.

### The file for AltStore and Sideloadly

`ios/scripts/make-ipa.sh` builds `dist/Subling-iOS.ipa`, unsigned. Every `v*` tag does the same on GitHub and adds it to the release. After that, `node ios/scripts/altstore.mjs "What's new"` adds the version to `altstore.json`; commit and push it, and AltStore offers the update.

### Signing

- **Free Apple ID:** the app works for **7 days**, then iOS won't open it until you press Run in Xcode again (your words and settings stay). Up to 3 apps at a time.
- **Paid Apple Developer Program ($99/year):** builds last a year, and you can share the app with friends through **TestFlight** (*Product → Archive → Distribute App → TestFlight & App Store*), which handles installs and updates for them.

## Watching

- **Start page:** search YouTube or type an address. If you copied a link (for example a YouTube share link), a **Paste** button appears; iOS shows no "pasted from" notice because nothing is read until you tap it.
- **YouTube** opens as the mobile site (`m.youtube.com`) with Subling's subtitles over the player. Pick videos with subtitles in the language you learn. The **full-screen** button on YouTube's player, or turning the phone sideways, gives a landscape picture that keeps Subling's subtitles. iOS's own full-screen player would hide them, so the app uses its own.
- **Tap a word** for its card. On the phone it opens as a sheet from the bottom (on the side in landscape). Tap the bookmark beside a line to save it.
- **Your own video:** *Watch → A Video from Files* (or the ⋯ menu). Pick the video and, if you have one, a subtitle file in the language you learn. Subling adds the translation line. The video is copied into the app's cache while it plays.
- Links you open from Words, Bookmarks or the Reader open in Watch.

## Subtitles made from the sound (iOS 26 and later)

In Watch, Twitch channels, past broadcasts and Kick can get subtitles written on the iPhone with Apple's speech recognition. The app reads the stream's sound separately (about 90 MB an hour on Twitch) and sends no sound out. The phone plays some seconds behind live, so lines are usually ready before they are said. The switches are in Settings. To test in the simulator, which has no recognizer, run `ios/scripts/ears-tool/run.sh serve 47899` on the Mac and launch the debug build with `-ears 47899`.

## Shorts

- **Swipe up** for the next clip, anywhere on the screen. Clips repeat until you do.
- **Tap a word**: the video stops and a card shows its meaning, how common it is and sentences that use it. **I Know This** marks it known and plays on; **Save Word** makes a review card. A tapped word becomes Learning (you can turn that off).
- **Tap a dimmed line** to play it. The buttons on the video pause, repeat the line, change the text (translation, furigana or pinyin, size) and the speed, and save the clip.
- **Every five clips** there is a short quiz on the words you tapped and met.
- The ring above the line is the same **daily goal** as on Today.
- The stars at the top right pick the **topic**; **Options** (the sliders below them): stop after each line, go on by itself, channels on or off, your own channels by link or @name, saved clips.
- A YouTube Shorts link shared to Subling plays in the feed.

Clips come from a list of channels for each language (`ios/web/feed/channels.js`), read from YouTube's public RSS feeds, and play in YouTube's own player. Nothing is downloaded. The video fills the screen, with the buttons on it and the subtitles over its lowest part. YouTube's rules for embedded players don't allow anything in front of them, so this needs changing before the app goes to a store. The feed prefers clips made for learners while you know few words, then channels whose words you mostly know, and channels whose clips you watch to the end or save.

Only clips with subtitles in your language are in the feed: each one's YouTube page is checked before it gets in. The feed never moves on by itself unless you turn on **Go On to the Next Clip**. The speaker button uses Google's voice, as in the browser, and the best voice installed on the iPhone when offline. There are lists for Spanish, French, German, Italian, Portuguese, Japanese, Korean, Russian, English, Dutch, Turkish, Polish and Arabic (Japanese, Turkish, Polish and Arabic have few channels). **Chinese has none:** of 44 clips tried from five channels for learners, none had a subtitle file, only text in the picture.

## Daily reminder

Settings → Cards → **Daily Reminder** schedules a local notification at the chosen time with how many cards will be due then (`Reminders.swift` asks the engine's `cards.queue` with `now` set to that moment). It schedules a week ahead and again each time the app becomes active or goes to the background, when the learning language changes, and when the day or time zone changes, so the counts follow your studying; a day with nothing due gets none. The reminder keeps its time of day on the clock wherever the iPhone is (`ReminderSchedule.swift`). The setting stays on the iPhone (UserDefaults), iOS asks for permission when it is turned on, and tapping the notification opens Cards.

## Your level

Words → **Your Level** (`WordLevel.swift`) is the word level of the browser's Words page and the popup's **My level**. A graph splits the language's 10,000 most common words into five levels (the first 250, then up to 1,000, 2,500, 5,000 and 10,000) and shows how many of each you marked known or learning; the engine counts them (`words.levelBands`). Tap a column, or pick Off or 1–5 above it, and the words up to that level count as known in Watch and the Reader: no underline and no word translation. Nothing is marked: the level is the synced setting `knownLevel`, and words you set yourself keep their status. Words marked known by the level check of earlier versions can be unmarked in one tap (`words.knowTop.undo`). At accessibility text sizes the columns become rows. The launch argument `-level` opens the sheet; with `-demo` it shows sample counts, offline (`SublingUITests/WordLevelTests`).

## Sync

1. Make a GitHub token as described in [SYNC.md](SYNC.md#setting-it-up) (Gists: Read and write).
2. In the app: **Settings → Sync** → paste the token → **Connect**. The app finds the gist your browsers already use, or creates it.

What syncs: your words and their statuses, the shared settings (languages, subtitle display, Anki deck names, …), bookmarks, and Anki cards made on the phone. The app syncs when you open it, a few seconds after you change something, and when you pull down on a list.

The optional Safari extension keeps its own data and has its own sync setting: paste the token in its settings too if you use it. The two then stay in step through the gist.

### Anki from the iPhone

Anki on iPhone (AnkiMobile) can't take cards from other apps. Cards you make on the iPhone wait in the app (*Settings → Anki* shows how many) and travel through your sync gist. The next time Subling syncs in a **desktop browser with Anki and AnkiConnect running**, it adds them to Anki, and Anki's own sync (AnkiWeb) brings them to AnkiMobile.

## How the app works

The app runs Subling's own JavaScript from `src/`, unchanged. Nothing is rewritten in Swift.

- **Engine.** A hidden `WKWebView` loads the extension's background scripts (`src/bg/*`) from `subling://app/ios/engine.html`. A small shim (`ios/web/shim.js`) gives them the `chrome.*` API they expect:
  - **Storage** (`local`, `sync`, `session`): kept by Swift in *Application Support/subling-storage.json*, with `onChanged` sent to every page.
  - **Messaging**: `runtime.sendMessage`, `runtime.onMessage` and `tabs.sendMessage`.
  - **Tabs**: the Watch view is the one "tab".
  - **Other APIs**: `alarms`, `i18n`, `getURL`, `getPlatformInfo` (`ios`).
  - **Network**: a `fetch` that goes through `URLSession`, because the engine's own requests would be blocked by CORS. It carries status, headers, the final address, POST bodies and cancelling.
  - **Missing APIs**: offscreen documents, tab capture, context menus and keyboard commands aren't there; the code already checks for them.
- **Watch.** A `WKWebView` with the content scripts installed:
  - `content/inject.js` and `ios/ios-page.js` run in the page's own world.
  - The isolated content scripts plus `ios/ios-content.js` run in a separate `WKContentWorld` named `subling`, so pages can't see them.
  - `ios-content.js` adds the phone layout (card as a bottom sheet, bigger touch targets, larger subtitles) and the landscape full screen.
- **Extension pages** (Reader, Cards) load from `subling://app/…` in their own web views, with the same shim.
- **The Shorts feed.** `ios/web/feed/feed.js` runs in the engine (what plays next, subtitle files into lines, the quiz); `player.html`, `player.js` and `frame.js` run YouTube's IFrame player in one web view that moves from clip to clip. The subtitles are the file the player itself loads, passed on by `content/inject.js`. Automatic captions are put back together into sentences (`regroup`). The screens are in `ios/Subling/Shorts`.
- **Native screens.** Today, Words, Saved Lines, studying and Settings (`ios/Subling/Home`, `ios/Subling/Study`, `ios/Subling/Settings`) read the engine's storage directly, so they always match what the subtitles show. They write through the engine (`words.set`, `bookmarks.remove`, `app.settings.set`, `sync.*`), so a change made natively reaches an open video at once, and the other way round. Sync is the extension's own (`src/bg/sync.js`) running in the engine. The Swift sync code in `ios/Shared` (`GistClient`, `SyncEngine`, `SyncMerge`) isn't part of the app any more; the tests keep it as a check on the merge rules.

`node scripts/build.mjs app` writes `dist/app/Web`, which the Xcode project bundles as the folder `Web`:

- `src/` without the offscreen document;
- `ios/web` as `Web/ios`;
- `ios/app.json`, which lists the scripts for each world;
- `ios/engine.html`.

## Developing

- Simulator build without signing:
  ```sh
  npm run build:ios
  xcodebuild -project ios/Subling.xcodeproj -scheme Subling \
    -destination 'platform=iOS Simulator,name=iPhone 17' CODE_SIGNING_ALLOWED=NO build
  ```
- **Tests**: the same command with `test` instead of `build`. They cover sync merge, the GitHub client against a mock, bookmarks and video keys, the app's storage file and when reminders come.
  - `MergeParityTests` merges 300 document pairs produced by `node ios/scripts/merge-fixtures.mjs` with the extension's own merge (`src/bg/sync.js`).
  - `npm test` checks that the extension still gives those results.
  - When the merge rules change on purpose, change both sides and regenerate the fixtures.
- **Screenshots with sample data**: launch with `-demo` (and `-tab shorts|watch|words|bookmarks|reader|settings`, `-lang es`, `-languages`). For example: `xcrun simctl launch booted io.github.dynnx.subling -demo -tab bookmarks`. Demo data is never saved or synced.
- **Debug builds** can be driven without touching the screen. Write a JSON array of commands to `Documents/debug/cmd.json` in the app's data container. Results arrive one line each in `Documents/debug/out.jsonl`. The commands are listed in `ios/Subling/DebugHooks.swift`:
  - run JavaScript in Watch, Shorts, the engine or a page;
  - open an address;
  - switch tabs;
  - rotate;
  - message the engine;
  - play a file.

  `-open <url>` at launch opens a page in Watch.
- `node ios/scripts/languages.mjs` regenerates the app's language list from `src/shared/langs.js`.
- CI builds the app for the simulator and runs the tests on every push (`.github/workflows/ci.yml`, job `ios`).

### How the Safari build differs

`node scripts/build.mjs safari` writes `dist/safari` from `src/`, for the optional extension:

- No offscreen document or tab capture (Chrome-only); the code checks for both. No tab-audio recording in Safari.
- `nativeMessaging` is added. Without a shared App Group the extension and the app keep separate data, so the extension's `sync.config` request finds no token: paste it in the extension's settings.
- `content/inject.js` must run in the page's own JavaScript world.
  - The `world: "MAIN"` entry stays for Safari versions that honour it.
  - A small loader (`content/inject-loader.js`) also adds the script to the page, and `inject.js` runs only once.
  - When the loader can only add it after the page started, `inject.js` reads again the subtitle files the page already downloaded.
- Keyboard shortcuts (`commands`) don't exist on iPhone and iPad; Safari on the Mac has them.
