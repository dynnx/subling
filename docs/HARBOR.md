# Subling for the Mac: songs in Apple Music and Cider, films in Harbor

[Harbor](https://github.com/AlinCGG/harbor) plays films and shows in its own window with mpv, so a
browser extension can't reach its video. **Subling for the Mac** is a small app that lays
Subling over Harbor's video instead: the same dual subtitles, word colours, click-to-look-up cards,
play modes, subtitle browser, dictation, shadowing, bookmarks and cards as on YouTube, drawn on top
of the picture while Harbor plays.

It also works with IINA and with mpv itself (anything that plays with mpv and can share its socket).

## Install

Open **Terminal**, paste this line and press Return:

```bash
curl -fsSL https://raw.githubusercontent.com/dynnx/subling/main/mac/scripts/install.sh | sh
```

It downloads `subling-mac-<version>.zip` from the latest release, puts the app in
Applications (replacing an older copy; your words, cards and settings stay) and opens it. Run it
again to update. macOS 14 or newer, Apple silicon or Intel.

Without Terminal: download the zip from the [latest release](https://github.com/dynnx/subling/releases/latest),
drag the app to Applications and open it. macOS asks once whether to open an app from the internet;
choose **Open**. Apple has notarized the app, so there is nothing to allow in System Settings.

From the source (needs Node.js 18+ and Xcode's command line tools, `xcode-select --install`):

```sh
npm run build:mac                       # dist/mac/Subling.app
sh mac/scripts/build-app.sh --install   # or: build, copy to /Applications and open
```

A build on your Mac is signed with your Apple Development certificate if you have one (so macOS
remembers its permissions across builds), otherwise for this Mac only. Releases build a universal
app (`UNIVERSAL=1 sh mac/scripts/build-app.sh --zip`, in `.github/workflows/release.yml`); [STORE.md](STORE.md#the-mac-app-notarized)
says how to make the notarized one that replaces it in the release.

It has a Dock icon and a menu bar icon (a speech bubble; a music note while a song plays);
right-click the Dock icon for the same menu. Opening it
shows the song's lyrics while one plays, and Subling's Home otherwise. Up to 2.81.0 it was called
*Subling for Harbor*; installing the new one replaces that copy and keeps your words and settings.

## Connect Harbor (once)

Harbor's player has to share where it is. Add this line in **Harbor → Settings → Playback →
mpv.conf → Advanced (mpv.conf)**:

```
input-ipc-server=/Users/<you>/.subling-mpv.sock
```

The menu bar icon's **Connect to Harbor…** shows the exact line, copies it, or adds it for you (it
quits Harbor for a moment, because Harbor writes its settings file while it runs; a copy of the
file as it was is kept as `settings.json.before-subling`).

Then play something in Harbor. Harbor applies the line when a video starts.

## Using it

- **Subtitles.** Pick a subtitle track in Harbor, in the language you're learning (the CC button).
  Subling reads every subtitle *file* Harbor has loaded (addons, OpenSubtitles, your own), so the
  whole episode is there at once: subtitle browser, next/previous line, play modes. A subtitle
  *inside* the video file fills in line by line as it plays, with exact timings, and lines you've
  passed work like any other. Picture subtitles (PGS, VobSub) have no text to read.
- **Translation line.** As everywhere: another subtitle in your own language if Harbor has one,
  machine translation otherwise.
- **Clicks.** Over Subling's line, bar, buttons and cards the click is Subling's. Anywhere else it
  goes to Harbor (its controls, its seek bar, pausing).
- **Keys.** After you click anything of Subling's, its keys work (A / S / D, 1–4, Q, H, P…) until you
  click Harbor again. **⌃⌥S** gives Subling the keyboard from anywhere, without a click.
- **Cards.** The picture and the line's audio are cut straight from the file Harbor plays (with the
  ffmpeg Harbor ships), so the video doesn't jump back to record them. The frame on screen comes
  from mpv itself, HDR included.
- **Your own subtitles.** Load them in Harbor (it adds them to mpv); Subling picks them up.
- The overlay shows only while Harbor is the app in front and something plays.

**Home**, **Cards**, **Words**, **Bookmarks**, **History**, **Reader** and **Settings** share one window with
a sidebar. They are in the **Go** menu too (⌘1–⌘6), Settings under ⌘, and the menu bar icon opens them as well.
The house button in the lyrics window goes there.

## Music: Apple Music and Cider

When a song plays in **Apple Music** (the Music app) or **Cider**, Subling opens a lyrics window:
the cover, and the song's lyrics moving in time with the song, every line with its translation. With
one line at a time (below), **all the lyrics** are in a list beside it: click one to go there in the
song; close the list and it stays closed for later songs, open it again from the bar. Everything a video gets works: the translation line, word colours, word translations under the words, click to look up, the
lyrics browser, replay and next/previous line (they move the song), play modes such as pausing
after each line, bookmarks, dictation and shadowing. Cards get the cover and the line; the sound of
a song from Apple Music is protected, so cards from songs have no audio.

- **Apple Music:** nothing to set up. The first time, macOS asks whether Subling may
  control Music: choose OK (it reads what plays and where, and pauses or seeks when you ask).
- **Cider:** menu bar icon → **Connect to Cider…**. In Cider, turn on Settings → Connectivity →
  WebSockets API, create an access key under *Manage External Application Access*, and paste it.
- **Lyrics** are looked for in this order: Apple Music's own (through Cider, when it is open and
  connected; this works for songs playing in the Music app too), [LRCLIB](https://lrclib.net), a
  free, open lyrics library, and [lyrics.ovh](https://lyrics.ovh). They are asked for the song's
  title, artist, album and length (nothing else), and the answer is kept, so a song with timed
  lyrics is asked about once. When only the words are known, without timings, Subling spreads them
  over the song and says the line is a guess. When no site answers, it tries again by itself.
- **Browse Music** (the button at the bottom right of the lyrics, ⌘B, or the Dock icon's
  menu) comes up over the lyrics in the same window, and the button there goes back to them: playlists and folders, recently added, artists, albums and songs, with search. Double-click
  a song or use the play button on its cover; the rest of the list follows. **Play with**, at the
  bottom left, chooses the player:
  - **Cider:** all of Apple Music, with your home page, charts, radio, artist pages and search.
    Right-click for Play Next and Play Last. Songs after the first hundred of a long playlist, and
    shuffled ones, are added to Cider's queue while Subling is open.
  - **Apple Music:** your library in the Music app. Apple doesn't let other apps play songs that
    aren't in the library there, so charts and search results from outside it open in Music.
- A video playing in Harbor wins over a song; a song you start while the video is paused takes
  over until the video plays again. Close the lyrics window to hide it for that song; the next song
  opens it again (or turn **Lyrics for Apple Music and Cider** off in the menu).
- **Controls:** along the bottom, previous song, play or pause, next song, and where in the song it
  is (drag to move). Next and Previous Song are in the Dock icon's menu too.
- **All the lyrics, moving with the song** is the usual look: the line being sung big and bright, the
  ones before it above and the next ones below, each with its translation (the button at the bottom
  left turns those on and off). Click a word of the bright line to look it up, any other line to go
  there; scroll to look around, and it comes back by itself. The two voices of a duet are on
  opposite sides (from Apple's lyrics).
- **Where the line sits:** the other buttons at the bottom left show one line at a time, below, above
  or beside the cover, or big with no cover. Drag the line itself for a place of your own; click the chosen button
  again to put it back. This is apart from film subtitles, which stay where you have them. A narrow
  window shows one button that goes through them.
- **Moving the window:** drag it by any empty spot, the cover included.
- To get the window back for the same song, open **Subling** again (Spotlight, the Dock or
  Applications) while the song plays, or use the menu bar icon (a music note while Subling follows a
  song) → **Show the Lyrics Window**.

## Your words

The app keeps its own words, settings and cards in `~/Library/Application Support/Subling/`. To
share them with Subling in your browser and on your iPhone, turn on **Sync** in its Settings (the
same secret Gist as the others; see [SYNC.md](SYNC.md)).

## How it works

```
Harbor (mpv inside)  ──IPC socket──▶  Subling  ──▶  see-through panel over Harbor's window
                                         │                       └ web view: Subling's content scripts
                                         └ hidden web view: Subling's background (the engine)
```

- `MusicSource.swift` follows Apple Music (AppleScript) and Cider (its API on port 10767);
  `Lyrics.swift` asks for lyrics (Apple's in `AppleLyrics.swift`) and caches them in
  `~/Library/Application Support/Subling/lyrics/`;
  `MusicBrowser.swift` is the music browser over the lyrics, fed and played by `CiderProvider.swift` (Apple
  Music's API through Cider's, `CiderAPI.swift`) or `AppleMusicProvider.swift` (AppleScript);
  `OverlayMusic.swift` moves the same page into a window of its own for a song, with the cover
  (`#art` in `overlay.html`) as its picture and the LRC lyrics as its track (`mpv-glue.js`);
  `flow.js` draws the moving lyrics.
- `mac/Sources/SublingHarbor/Mpv.swift` follows mpv over its JSON IPC socket (time, pause, speed,
  tracks, the current subtitle line, where the picture is) and sends commands back.
- `Overlay.swift` is a borderless, non-activating panel kept exactly over Harbor's window. Its web
  view loads `mac/web/overlay.html` with Subling's content scripts, exactly as a browser tab would.
  Thirty times a second it asks the page whether the pointer is over Subling's own parts, and lets
  clicks through to Harbor everywhere else.
- `mac/web/mpv-glue.js` (run just before `content/main.js`) turns the page's `<video>` into a
  stand-in for mpv: `currentTime`, `paused`, `playbackRate`, `play()`, `pause()` and the media events
  follow mpv, and what Subling changes goes back to it. Subtitle files become tracks; a subtitle
  inside the video becomes a track that fills in as it plays. `SL.mediaHost` gives cards their
  picture and audio (`player.js` asks it first).
- The runtime that runs Subling's JavaScript is the iPhone app's (`ios/Subling/Runtime`, linked
  into the package), with the Mac's differences behind `#if os(…)`.
- `node scripts/build.mjs mac` builds `dist/mac/Web` (the app's web code plus `mac/web`, with
  `mac/app.json` listing the overlay's scripts); `mac/scripts/build-app.sh` makes the app.

### Checking it

`swift test` in `mac/` runs the unit tests (track list, where the picture is, subtitle encodings,
the Harbor option line). With `SUBLING_DEBUG_DIR=<folder>` set, the app keeps a `status.json`
there, runs a `cmd.js` dropped there in the overlay (answer in `cmd.out`), and saves a picture of
the overlay when a file named `snap` appears (`DebugHooks.swift`). Harbor's bundled mpv
(`/Applications/Harbor.app/Contents/MacOS/mpv --input-ipc-server=…`) plays a test file without
Harbor.

## Opening at login

Subling for the Mac opens by itself when you log in and stays out of the way: no window, only the speech bubble at the top of the screen. To turn that off: its menu → **Open Subling at Login**. If it's closed, **Open Subling** in the browser starts it in the background.
