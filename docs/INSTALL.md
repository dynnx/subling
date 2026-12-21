# Installing Subling

Every way to install it, step by step. The short version is in the [README](../README.md#install).

- [Chrome, Edge, Brave, Arc, Opera, Vivaldi](#chrome-edge-brave-arc-opera-vivaldi)
- [Firefox](#firefox-140-or-newer)
- [Mac: Apple Music, Cider and Harbor](#mac-apple-music-cider-and-harbor)
- [iPhone and iPad](#iphone-and-ipad)
- [Sync](#sync-keep-everything-in-step)
- [Anki](#anki-optional)

## Chrome, Edge, Brave, Arc, Opera, Vivaldi

1. **Download** `subling-chrome-….zip` from the [latest release](https://github.com/dynnx/subling/releases/latest) (under *Assets*).
2. **Unzip it** (double-click) and move the folder it makes somewhere it can stay, such as Documents, and call it *Subling*. The browser runs Subling from that folder, so don't delete it.
3. **Open the extensions page:** type `chrome://extensions` in the address bar (`edge://extensions` in Edge, `brave://extensions` in Brave) and turn on **Developer mode** (top right).
4. **Click Load unpacked** and choose the unzipped folder.
5. **Pin it:** click the puzzle piece in the toolbar, then the pin beside Subling.
6. **Try it:** click the Subling button, pick the language you're learning (the round flag) and your own, then open a YouTube video.

**Updating:** download and unzip the new zip, copy everything in it into your *Subling* folder (choose **Replace**), then press the reload arrow on Subling's card at `chrome://extensions`. Your words, cards and settings stay.

*From the source:* `npm run install:local` builds and copies Subling to `~/Documents/Projects/Subling` (or a folder you pass after `--`). Load `Subling-Chrome` from there once; after that each `npm run install:local` updates it, and the loaded Subling reloads itself within about 30 seconds (refresh open video tabs afterwards).

## Firefox (140 or newer)

1. **Download** `subling-firefox-….zip` from the [latest release](https://github.com/dynnx/subling/releases/latest).
2. **Open** `about:debugging#/runtime/this-firefox`, click **Load Temporary Add-on…** and pick the zip.
3. **Click the Subling button** and press **Allow**, so it can read subtitles on websites.

Firefox removes temporary add-ons when it restarts. To keep Subling for good, use Firefox Developer Edition or Nightly with `xpinstall.signatures.required` set to `false` in `about:config`, or sign the zip on addons.mozilla.org.

## Mac: Apple Music, Cider and Harbor

One small Mac app, **Subling**, does all three. It has a Dock icon and a menu bar icon (a speech bubble); right-click the Dock icon for the same menu.

> **In the 2.81.0 download** the app is still called *Subling for Harbor*, has only the menu bar icon, and doesn't have Browse Music yet. The next release does.

**Install it:** open **Terminal** (press <kbd>⌘</kbd>+<kbd>Space</kbd>, type *Terminal*, press <kbd>Return</kbd>), paste this line and press <kbd>Return</kbd>:

```bash
curl -fsSL https://raw.githubusercontent.com/dynnx/subling/main/mac/scripts/install.sh | sh
```

It downloads the app from the latest release, puts it in Applications and opens it. Run the same line again any time to update. You need macOS 14 (Sonoma) or newer; Apple silicon and Intel Macs both work.

<details>
<summary>Rather not use Terminal?</summary>

1. Download the Mac zip (`subling-for-harbor-2.81.0.zip`, or `subling-mac-….zip` in later releases) from the [latest release](https://github.com/dynnx/subling/releases/latest) and double-click it.
2. Drag **Subling** into your **Applications** folder.
3. Open it. macOS asks once whether to open an app from the internet: choose **Open**. (Apple has checked the app: it is notarized.)

To build it yourself: `git clone https://github.com/dynnx/subling.git && cd subling && sh mac/scripts/build-app.sh --install` (needs Node.js 18+ and Xcode's command line tools).
</details>

### Apple Music and Cider

Play a song and a lyrics window opens: the cover, and the lyrics moving with the song, the line being sung big and bright, each line with its translation. Click a word to look it up, click a line to jump there in the song, replay a line, or make a card from it. Skip songs from the bar at the bottom, and pick another look there: one line at a time below, above or beside the cover, or big with no cover. Lyrics come from Apple Music itself (through Cider), [LRCLIB](https://lrclib.net) and [lyrics.ovh](https://lyrics.ovh), whichever has the song.

**Browse Music** (the button at the bottom right of the lyrics, or right-click Subling's Dock icon) brings up your whole library over the lyrics, in the same window: playlists, albums, artists, songs, covers, search. Pick **Play with: Cider** to get all of Apple Music (your home page, charts, radio, search), or **Apple Music** to play through the Music app.

1. **Install** the app (the line above).
2. **Apple Music:** play a song. When macOS asks whether *Subling* may control *Music*, choose **OK**. That's all.
3. **Cider:** menu bar icon → **Connect to Cider…**, then follow the three steps it shows (turn on Cider's WebSockets API, make an access key in Cider, paste it).

Close the lyrics window to hide it for that song. To get it back, open **Subling** again (from Spotlight, say) while the song plays. Menu bar icon (a music note during a song) → **Lyrics for Apple Music and Cider** turns it off for good.

### Harbor, IINA and mpv

Harbor plays films in its own window, where a browser extension can't reach, so the app lays all of Subling over Harbor's video instead: dual subtitles, word colours, click-to-look-up, play modes, the subtitle browser, dictation, shadowing, and cards with the picture and sound cut from the file.

1. **Install** the app (the line above).
2. **Connect Harbor once:** the first time, Subling offers to connect to Harbor. Choose **Add It for Me** (it adds one line to Harbor's player settings). Missed it? Menu bar icon → **Connect to Harbor…**.
3. **Play something** in Harbor and pick a subtitle track in the language you're learning: Subling's subtitles appear over the video.

**Your words from the browser or iPhone:** menu bar icon → **Sync with GitHub…** → **Sign in with GitHub**. More in [docs/HARBOR.md](HARBOR.md).

## iPhone and iPad

Subling isn't on the App Store, but you don't need Xcode. You need iOS 17 or newer, a free Apple account, and a Mac or PC for the setup. Pick one way:

### AltStore (gets updates on the phone)

1. Set up [AltStore Classic](https://faq.altstore.io) on your iPhone.
2. On the iPhone, open **[Add Subling to AltStore](https://altstore.io/source/raw.githubusercontent.com/dynnx/subling/main/altstore.json)**.
3. Tap **Free** next to Subling.

**SideStore** works too. Add this source by hand:

```
https://raw.githubusercontent.com/dynnx/subling/main/altstore.json
```

### Sideloadly (quick, with a cable)

1. Download **[Subling-iOS.ipa](https://github.com/dynnx/subling/releases/latest/download/Subling-iOS.ipa)** on your computer.
2. Install [Sideloadly](https://sideloadly.io) and connect the iPhone with a cable.
3. Drag the file into Sideloadly, enter your Apple account and press **Start**.
4. On the iPhone, trust yourself in **Settings → General → VPN & Device Management**, and turn on **Settings → Privacy & Security → Developer Mode**.

### Good to know

- **7 days:** Apple makes apps signed with a free account stop opening after 7 days. AltStore and SideStore can renew Subling for you. With Sideloadly, install it again over the old one. Don't delete the app first, and your words stay.
- **"App extensions":** if AltStore asks, you can remove them to save space in Apple's limit for free accounts. You only lose the Safari extension and Subling in the share menu.
- **Have Xcode anyway?** You can [build it yourself](IOS.md#build-and-install).

### First steps

Then open **Subling** on the iPhone:

- **Shorts:** swipe through real YouTube Shorts in the language you learn and tap any word under the video. Saved words become cards, and a short quiz comes every five clips.
- **Watch:** search YouTube, or paste a video link you copied, and tap a word in the subtitles. **A Video from Files** plays your own video with an `.srt`, `.vtt` or `.ass` file.
- **Cards:** every card you made, with its picture, audio and video moment; **Study** goes through the ones due today.
- **Library:** your **Words** (tap one for its lookup card) and **Bookmarks** (tap a saved line, then **Watch from** plays it again).

The app also contains an optional Safari extension for videos you open in Safari itself (*Settings → Also in Safari*).

## Sync: keep everything in step

Words, settings, bookmarks and cards stay the same in every browser, the Mac app and the iPhone through a secret Gist in your own GitHub account (there is no Subling server). In each one, open **Sync** (Settings → Sync in the browser and on the iPhone; **Sync with GitHub…** in the Mac app's menu) and press **Sign in with GitHub**: copy the code it shows, approve it on github.com, done. See [docs/SYNC.md](SYNC.md).

## Anki (optional)

1. Install [Anki](https://apps.ankiweb.net).
2. In Anki: **Tools → Add-ons → Get Add-ons…**, enter **2055492159** ([AnkiConnect](https://ankiweb.net/shared/info/2055492159)), restart Anki.
3. In Subling's settings, open **Anki** and press **Connect**. Anki asks whether to allow Subling; choose **Yes**.

Anki is optional: every card is kept in Subling's own Cards either way. With Anki set up, keep it open while you watch; cards you make while it's closed are saved and sent later (Settings → Anki → **Send cards to Anki** decides). Cards made on the iPhone travel through sync and are added the next time a desktop browser with Anki syncs.
