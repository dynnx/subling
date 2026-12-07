# Subling on iPhone and iPad

The iPhone/iPad version is two things in one app:

- **The Safari extension** — the same Subling you use in Chrome or Firefox (dual subtitles, tap a word to look it up, word colours, bookmarks), running in Safari on YouTube and other video sites.
- **The Subling app** — your words, bookmarks and sync. It keeps them in step with Subling in your desktop browsers through your own secret GitHub Gist ([SYNC.md](SYNC.md)).

Subling is not on the App Store. You build it yourself with Xcode on a Mac; it takes about ten minutes.

## What you need

- A Mac with **Xcode 16 or newer** (free on the Mac App Store) and **Node.js 18+**.
- An iPhone or iPad with **iOS 17 or newer**, and a USB cable (or the same Wi-Fi after the first run).
- An **Apple ID**. A free one works; see [Signing](#signing) for the difference.

## Build and install

```sh
git clone https://github.com/dynnx/subling.git
cd subling
npm install          # only needed for the browser tests; the iOS build needs plain Node.js
npm run build:safari # puts the web extension in dist/safari
open ios/Subling.xcodeproj
```

In Xcode:

1. Click the **Subling** project in the sidebar. For **each** of the two targets, **Subling** and **SublingExtension**, open **Signing & Capabilities** and pick your **Team** (your Apple ID; add it under *Xcode → Settings → Accounts* if the list is empty).
2. The bundle ids `io.github.dynnx.subling` and the App Group `group.io.github.dynnx.subling` already belong to someone else's account. Change them to your own in both targets, for example `com.yourname.subling` and `com.yourname.subling.Extension`, and the App Group to `group.com.yourname.subling` (in both targets, and in `ios/Shared/SharedConfig.swift`, `appGroup`). The extension's id must start with the app's id.
3. Connect your iPhone, unlock it, and pick it at the top of the Xcode window.
4. Press **Run** (⌘R). The first time, the iPhone asks you to trust the developer: *Settings → General → VPN & Device Management → your Apple ID → Trust*. Also turn on *Settings → Privacy & Security → Developer Mode* when iOS asks for it.

Xcode rebuilds the web extension each time you press Run (if Node.js is installed where Xcode can find it), so changes in `src/` show up on the phone after a Run.

If you change targets or add Swift files, regenerate the project with [XcodeGen](https://github.com/yonaskolb/XcodeGen): `brew install xcodegen`, then `cd ios && xcodegen`. The generated project is committed, so this isn't needed for a plain build.

### Signing

- **Free Apple ID:** the app works for **7 days**, then iOS won't open it until you press Run in Xcode again (your words and settings stay). Up to 3 apps at a time. If Xcode says personal teams don't support the **App Groups** capability, remove it from both targets (*Signing & Capabilities*, the trash button next to App Groups). Everything still works, except that the Safari extension can't get the sync token from the app: paste the token in Subling's settings in Safari as well.
- **Paid Apple Developer Program ($99/year):** builds last a year, and you can share the app with friends through **TestFlight** (*Product → Archive → Distribute App → TestFlight & App Store*), which handles installs and updates for them.

## Turn on the extension

On the iPhone:

1. **Settings → Apps → Safari → Extensions → Subling.**
2. Turn on **Allow Extension**.
3. Under **Permissions**, set **All Websites** to **Allow** (or allow just the video sites you use).
4. Open a video with subtitles in Safari (YouTube works well). Subling's subtitles appear over the video; tap a word to look it up.

To change Subling's options in Safari, tap the page-menu button at the left of the address bar, then **Subling**. The Subling app's **Setup** tab has the same steps and a button that opens Settings.

## Sync

1. Make a GitHub token as described in [SYNC.md](SYNC.md#setting-it-up) (Gists: Read and write).
2. In the Subling app: **Sync** → paste the token → **Connect**. The app finds the gist your browsers already use, or creates it.
3. The Safari extension on the same iPhone gets the token from the app (through the App Group, using native messaging), so you don't paste it twice. (Builds without the App Group — see [Signing](#signing) — need the token pasted in the extension's settings too.)

What syncs: your words and their statuses, the shared settings (languages, subtitle display, Anki deck names, …), bookmarks, and Anki cards made on the phone. The app syncs when you open it, a few seconds after you change something, and when you pull down on a list.

In the app:

- **Words** — your languages with their counts; tap one for its words, filter by status, search, and swipe (or touch and hold) a word to mark it Known, Learning, Ignored or New. The row at the top (*Learning Spanish · I speak English*) opens the language picker (*I want to learn* / *I speak*); a change there changes Subling's languages everywhere on the next sync. Nothing is written to the shared settings until you change something.
- **Bookmarks** — saved subtitle lines, grouped by video. Tap one to watch from that line in Safari; swipe to delete.
- **Sync** — connection, last sync, *Sync Now*, and the shared settings.

### Anki from the iPhone

Anki on iPhone (AnkiMobile) can't take cards from Safari. Cards you make in Safari on the iPhone are kept in your sync gist instead. The next time Subling syncs in a **desktop browser with Anki and AnkiConnect running**, it adds them to Anki, and Anki's own sync (AnkiWeb) brings them to AnkiMobile. The **Sync** tab shows how many cards are waiting.

## Developing

- Simulator build without signing:
  ```sh
  npm run build:safari
  xcodebuild -project ios/Subling.xcodeproj -scheme Subling \
    -destination 'platform=iOS Simulator,name=iPhone 17' CODE_SIGNING_ALLOWED=NO build
  ```
  Unsigned builds have no App Group: the app keeps the token in its own keychain, and the extension can't ask it for the token (paste the token in the extension's settings instead).
- Tests (sync merge, the GitHub client against a mock, bookmarks, video keys): the same command with `test` instead of `build`. `MergeParityTests` merges 300 document pairs that `node ios/scripts/merge-fixtures.mjs` produced with the extension's own merge (`src/bg/sync.js`); `npm test` checks the extension still gives those results. When the merge rules change on purpose, change both sides and regenerate the fixtures.
- Screenshots with sample data: launch with `-demo` (and `-tab words|bookmarks|sync|setup|about`, `-lang es`, `-languages`), for example `xcrun simctl launch booted io.github.dynnx.subling -demo -tab bookmarks`. Demo data is never saved or synced.
- `node ios/scripts/languages.mjs` regenerates the app's language list from `src/shared/langs.js`.
- CI builds the app for the simulator and runs the tests on every push (`.github/workflows/ci.yml`, job `ios`).

### How the Safari build differs

`node scripts/build.mjs safari` writes `dist/safari` from `src/`:

- No offscreen document or tab capture (Chrome-only); the code checks for both. No tab-audio recording in Safari.
- `nativeMessaging` is added, so the extension can ask the app for the sync token (`{ type: 'sync.config' }` → `{ token, gistId }`) and for the place to jump to after the app opened a bookmark (`{ type: 'jump.take', url }` → `{ time }`).
- `content/inject.js` must run in the page's own JavaScript world. The `world: "MAIN"` entry stays for Safari versions that honour it; a small loader (`content/inject-loader.js`) also adds the script to the page, and `inject.js` runs only once. When the loader can only add it after the page started, `inject.js` reads subtitle files the page already downloaded once more.
- Keyboard shortcuts (`commands`) don't exist on iPhone and iPad; Safari on the Mac has them.
