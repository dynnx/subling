# Subling

**Learn languages from the videos you already watch.** Subling is a free, open-source browser extension that puts two subtitles on any video, shows what the words mean, keeps track of the words you know, and turns a line into an Anki card with its screenshot and audio.

Free and unlimited for everyone. No account, no subscription, no ads, no tracking. Your words stay in your browser, and in your own GitHub Gist if you turn on sync.

It runs in **Chrome, Edge, Brave, Firefox** and other browsers, on the **iPhone and iPad**, and on the **Mac** with songs in **Apple Music** or Cider and films in Harbor. **[Install it →](#install)**

![Lookup card on a video](docs/lookup-card.png)

## Install

Free, and a couple of minutes. Pick where you watch or listen:

| Where | What you get | How long |
|---|---|---|
| **Chrome, Edge, Brave, Arc, Opera, Vivaldi** | The browser extension | 2 minutes, [steps](#chrome-edge-brave-arc-opera-vivaldi) |
| **Firefox** | The browser extension | 2 minutes, [steps](#firefox-140-or-newer) |
| **Apple Music** or **Cider** on a Mac | Lyrics with translations, in time with the song: **Subling for the Mac** | 1 minute, [one line](#apple-music-and-cider) |
| **[Harbor](https://github.com/AlinCGG/harbor)**, IINA or mpv on a Mac | Subling over the film: the same Mac app | 1 minute, [one line](#harbor-iina-and-mpv) |
| **iPhone and iPad** | The Subling app | 10 minutes with Xcode, [steps](#iphone-and-ipad) |

Use more than one? Turn on [sync](#keep-everything-in-step) and your words, cards and settings follow you everywhere.

### Chrome, Edge, Brave, Arc, Opera, Vivaldi

1. **Download** `subling-chrome-….zip` from the [latest release](https://github.com/dynnx/subling/releases/latest) (under *Assets*).
2. **Unzip it** (double-click) and move the folder it makes somewhere it can stay, such as Documents, and call it *Subling*. The browser runs Subling from that folder, so don't delete it.
3. **Open the extensions page:** type `chrome://extensions` in the address bar (`edge://extensions` in Edge, `brave://extensions` in Brave) and turn on **Developer mode** (top right).
4. **Click Load unpacked** and choose the unzipped folder.
5. **Pin it:** click the puzzle piece in the toolbar, then the pin beside Subling.
6. **Try it:** click the Subling button, pick the language you're learning (the round flag) and your own, then open a YouTube video.

**Updating:** download and unzip the new zip, copy everything in it into your *Subling* folder (choose **Replace**), then press the reload arrow on Subling's card at `chrome://extensions`. Your words, cards and settings stay.

*From the source:* `npm run install:local` builds and copies Subling to `~/Documents/Projects/Subling` (or a folder you pass after `--`). Load `Subling-Chrome` from there once; after that each `npm run install:local` updates it, and the loaded Subling reloads itself within about 30 seconds (refresh open video tabs afterwards).

### Firefox (140 or newer)

1. **Download** `subling-firefox-….zip` from the [latest release](https://github.com/dynnx/subling/releases/latest).
2. **Open** `about:debugging#/runtime/this-firefox`, click **Load Temporary Add-on…** and pick the zip.
3. **Click the Subling button** and press **Allow**, so it can read subtitles on websites.

Firefox removes temporary add-ons when it restarts. To keep Subling for good, use Firefox Developer Edition or Nightly with `xpinstall.signatures.required` set to `false` in `about:config`, or sign the zip on addons.mozilla.org.

### Mac: Apple Music, Cider and Harbor

One small Mac app, **Subling**, does all three. It has a Dock icon and a menu bar icon (a speech bubble); right-click the Dock icon for the same menu.

**Install it:** open **Terminal** (press <kbd>⌘</kbd>+<kbd>Space</kbd>, type *Terminal*, press <kbd>Return</kbd>), paste this line and press <kbd>Return</kbd>:

```bash
curl -fsSL https://raw.githubusercontent.com/dynnx/subling/main/mac/scripts/install.sh | sh
```

It downloads the app from the latest release, puts it in Applications and opens it. Run the same line again any time to update. You need macOS 14 (Sonoma) or newer; Apple silicon and Intel Macs both work.

<details>
<summary>Rather not use Terminal?</summary>

1. Download `subling-mac-….zip` from the [latest release](https://github.com/dynnx/subling/releases/latest) and double-click it.
2. Drag **Subling** into your **Applications** folder.
3. Open it. macOS asks once whether to open an app from the internet: choose **Open**. (Apple has checked the app: it is notarized.)

To build it yourself: `git clone https://github.com/dynnx/subling.git && cd subling && sh mac/scripts/build-app.sh --install` (needs Node.js 18+ and Xcode's command line tools).
</details>

#### Apple Music and Cider

Play a song and a lyrics window opens: the cover, and the lyrics moving with the song, the line being sung big and bright, each line with its translation. Click a word to look it up, click a line to jump there in the song, replay a line, or make a card from it. Skip songs from the bar at the bottom, and pick another look there: one line at a time below, above or beside the cover, or big with no cover. Lyrics come from Apple Music itself (through Cider), [LRCLIB](https://lrclib.net) and [lyrics.ovh](https://lyrics.ovh), whichever has the song.

**Browse Music** (the button at the bottom right of the lyrics, or right-click Subling's Dock icon) brings up your whole library over the lyrics, in the same window: playlists, albums, artists, songs, covers, search. Pick **Play with: Cider** to get all of Apple Music (your home page, charts, radio, search), or **Apple Music** to play through the Music app.

1. **Install** the app (the line above).
2. **Apple Music:** play a song. When macOS asks whether *Subling* may control *Music*, choose **OK**. That's all.
3. **Cider:** menu bar icon → **Connect to Cider…**, then follow the three steps it shows (turn on Cider's WebSockets API, make an access key in Cider, paste it).

Close the lyrics window to hide it for that song. To get it back, open **Subling** again (from Spotlight, say) while the song plays. Menu bar icon (a music note during a song) → **Lyrics for Apple Music and Cider** turns it off for good.

#### Harbor, IINA and mpv

Harbor plays films in its own window, where a browser extension can't reach, so the app lays all of Subling over Harbor's video instead: dual subtitles, word colours, click-to-look-up, play modes, the subtitle browser, dictation, shadowing, and cards with the picture and sound cut from the file.

1. **Install** the app (the line above).
2. **Connect Harbor once:** the first time, Subling offers to connect to Harbor. Choose **Add It for Me** (it adds one line to Harbor's player settings). Missed it? Menu bar icon → **Connect to Harbor…**.
3. **Play something** in Harbor and pick a subtitle track in the language you're learning: Subling's subtitles appear over the video.

**Your words from the browser or iPhone:** menu bar icon → **Sync with GitHub…** → **Sign in with GitHub**. More in [docs/HARBOR.md](docs/HARBOR.md).

### iPhone and iPad

Subling isn't on the App Store, so you build the app on a Mac with Xcode (free). It takes about ten minutes the first time:

1. Install **Xcode** from the Mac App Store and **Node.js** from [nodejs.org](https://nodejs.org).
2. In Terminal: `git clone https://github.com/dynnx/subling.git && cd subling && npm run build:ios && open ios/Subling.xcodeproj`
3. In Xcode, pick your Apple ID as the **Team** for both targets and give them a bundle id of your own (for example `com.yourname.subling`). [docs/IOS.md](docs/IOS.md) shows where.
4. Plug in your iPhone, pick it at the top of Xcode and press **Run** (<kbd>⌘</kbd>+<kbd>R</kbd>). The iPhone asks you to turn on Developer Mode and to trust your developer account once.

With a free Apple ID the app runs for 7 days at a time; press Run again to renew it (your words stay). After the first time, `sh ios/scripts/install-on-iphone.sh` rebuilds and reinstalls from Terminal.

Then open **Subling** on the iPhone:

- **Shorts:** swipe through real YouTube Shorts in the language you learn and tap any word under the video. Saved words become cards, and a short quiz comes every five clips.
- **Watch:** search YouTube, or paste a video link you copied, and tap a word in the subtitles. **A Video from Files** plays your own video with an `.srt`, `.vtt` or `.ass` file.
- **Cards:** every card you made, with its picture, audio and video moment; **Study** goes through the ones due today.
- **Library:** your **Words** (tap one for its lookup card) and **Bookmarks** (tap a saved line, then **Watch from** plays it again).

The app also contains an optional Safari extension for videos you open in Safari itself (*Settings → Also in Safari*).

### Keep everything in step

Words, settings, bookmarks and cards stay the same in every browser, the Mac app and the iPhone through a secret Gist in your own GitHub account (there is no Subling server). In each one, open **Sync** (Settings → Sync in the browser and on the iPhone; **Sync with GitHub…** in the Mac app's menu) and press **Sign in with GitHub**: copy the code it shows, approve it on github.com, done. See [docs/SYNC.md](docs/SYNC.md).

### Anki (optional)

1. Install [Anki](https://apps.ankiweb.net).
2. In Anki: **Tools → Add-ons → Get Add-ons…**, enter **2055492159** ([AnkiConnect](https://ankiweb.net/shared/info/2055492159)), restart Anki.
3. In Subling's settings, open **Anki** and press **Connect**. Anki asks whether to allow Subling; choose **Yes**.

Anki is optional: every card is kept in Subling's own Cards either way. With Anki set up, keep it open while you watch; cards you make while it's closed are saved and sent later (Settings → Anki → **Send cards to Anki** decides). Cards made on the iPhone travel through sync and are added the next time a desktop browser with Anki syncs.

## What it does

| | |
|---|---|
| **Dual subtitles** | The language you're learning on top, your own language underneath. Uses the site's own subtitles where they exist (YouTube, Netflix and others) and machine translation where they don't. The translation can be shown, blurred until you point at it, or hidden. Size, background shade and opacity are adjustable; either line can be hidden for good. |
| **Word translations under unknown words** | Optional small translations under the words in the subtitle (or above them, if you prefer): off, only for words you don't know yet, or for every word. Each shows the meaning its line has: *cours* reads “class” under “Pour votre premier cours” when the line's translation is “For your first class”. Set expressions get one translation for the whole: *d'accord* “okay”, *echo de menos* “I miss”, *mi rendo conto* “I realize”, *мне всё равно* “I don't care”, *しょうがない* “it can't be helped”, *我想你了* “I miss you” (French, Spanish, German, Italian, Portuguese, English, Russian, Japanese, Chinese and Korean; Japanese and Chinese ones are found wherever the line is split into words). Words that belong together across the line read as one: French *ne … pas* “not” under *ne*, German separable verbs *Hör … auf* “stop” under the verb, with nothing under the second part. Vietnamese words written as several syllables read as one (*cảm ơn* “thank you”, not “feel” and “favour”). Korean and Chinese particles show their role (*가* “subject”, *吗* “question”) instead of the word they look like. An expression has a status of its own, so you see its translation until you know it, even when you know each of its words; click the translation to look the expression up whole. |
| **Look up any word** | Click a word (or just point at it, if you prefer; optionally only for unknown words). The card shows the translation, Wiktionary definitions, Jisho for Japanese, example sentences from Tatoeba, other lines from the same video that use the word, and pronunciation: the computer voice, and real speakers' recordings when Wiktionary has them (the second speaker button; each press plays the next speaker, with their accent, and <kbd>Shift</kbd>+<kbd>P</kbd> does the same). The same recordings are beside the word when you review a card, and go into Anki's word audio instead of the computer voice. The video pauses while the card is open and plays on when it closes. With the video paused, Subling can open the first unknown word for you. It also says how often you have met the word in your videos (**Met 12×**) and shows a line you met it in elsewhere. |
| **Word statuses** | Every word is **New**, **Learning**, **Known** or **Ignored**, coloured on the subtitles (blue, amber, green, grey) so you see at a glance what you don't know. Press <kbd>1</kbd>–<kbd>4</kbd> on the open card or the word under the pointer. Forms of a word share its status: mark *comer* known and *come*, *comemos* and *comió* are known too (in 19 languages, among them Spanish, French, German, Italian, Portuguese and Russian; a status set on one form changes that form only). |
| **Your level** | New to Subling but not to the language? On the Words page a graph splits the language's 10,000 most common words into five levels (the first 250, then up to 1,000, 2,500, 5,000 and 10,000) and shows how many of each you marked known or learning. Pick the level you already know there, under **My level** in the popup, or on the iPhone under Words → **Your Level**, and those words count as known: no underline and no word translation, so these go to the words you don't know yet. Nothing is marked, and words you set yourself keep their status. Words marked known by the level check of earlier versions can be unmarked there in one click. |
| **Play modes** | Normal · Translation first (stop before each line showing only its translation) · Read first (stop before each line to read it) · Listen first (hidden while a line plays, shown when it stops) · Stop after lines · Stop at new words (lines you know play on; it stops after a line with a new or learning word) · Subtitles on pause · One new word (only lines with exactly one new word, each replayed once) · Custom. Optionally carry on by itself after a few seconds; a thin bar under the line runs out meanwhile. |
| **Skip the quiet parts** | Speed through stretches with no dialogue at 2×–8×, or jump straight to the next line. Bracketed text such as *[music]* or *(laughs)* can be removed from subtitles. |
| **Subtitle browser** | The whole episode as a list: click a time to jump, click a word to look it up, search, bookmark or add any line to Anki, and save the subtitles as `.srt`. **New words** lists the video's new words, most frequent first, with how often each comes up: learn the top ones before you watch, mark them learning, known or ignored, or play the first line that uses one. |
| **Cards** | One key makes a card from a word or a line: the line with the word marked, the meaning and translation, a picture of the frame, the audio of the line, and the video moment. Subling keeps every card and studies them with you on a schedule with FSRS, the scheduler Anki uses today (Again / Hard / Good / Easy; each card comes back just before you would forget it, and its details show how likely you are to remember it now; **Remember** picks 85 %, 90 % or 95 % recall, trading fewer reviews against a stronger memory; a card forgotten 8 times is paused so you can make it easier to remember, and P pauses any card while you study; a card you remember three weeks out marks its word Known): play the line's audio, play the clip (YouTube), or jump back into the video from the card. **Listening** fronts play the line first and show its text with the answer, to train your ear (cards without recorded audio are read aloud); **Say it** fronts show the meaning, you say the line yourself, then hear it; **Fill the gap** fronts show the line without your word: type it, and Subling checks it (accents and near misses included). **Mix** studies each card a different way each time it comes back. **Listen** plays the cards shown hands-free, like a podcast: each line, its translation read aloud, the line again. The Subling button in the toolbar shows how many cards are due, and a **daily reminder** (on the Cards page, and in the iPhone app's Settings) tells you at your hour when cards are ready. Works without Anki, on the computer and in the iPhone app, and syncs. See [docs/CARDS.md](docs/CARDS.md). |
| **Anki cards** | The same key also sends the card to Anki when you use it: one key makes a sentence card with the word in bold, the translation, the definition, a screenshot of the frame, the audio of the line (with adjustable start and end padding) and a spoken version of the word. A card made just after its line played takes the sound and picture from what you just watched, so the video doesn't jump back to record them (the last 45 seconds of sound stay in memory on that page only; protected videos are recorded the old way). Or turn off **Picture and audio on cards** in the popup and nothing is recorded. Another opens the card editor first. A note type is made for you, or map the fields to your own. If Anki is closed, cards wait and go out when it opens. |
| **Loop and slow down** | Press <kbd>O</kbd> to play the current line again and again, with a short pause to say it back, until you press <kbd>O</kbd> again. <kbd>Shift</kbd>+<kbd>S</kbd> replays the line at 70 % speed. |
| **Dictation** | Press <kbd>H</kbd> (or the keyboard button beside the line) and the line plays with its text hidden. Type what you hear and press <kbd>Enter</kbd>: each word shows as right, almost (accents), close (a small typo) or missed, then the line appears. <kbd>Enter</kbd> again goes on to the next line. Or press **Say it** and say the line: your browser's speech recognition writes it down (in Chrome the audio goes to Google) and it is checked the same way. Hear it again, or slower, as often as you need; make a card from the line; the words you miss join the end-of-video practice. |
| **Shadowing** | Press <kbd>P</kbd> (or the microphone beside the line): the line plays with its text showing, then it's your turn to say it the same way while Subling records you, then your take and the line play one after the other so you hear the difference. **Once more** and **Next line** keep you going. The site asks for the microphone the first time (on iPhone, iOS asks once for the app); the recording never leaves your device. |
| **Daily goal** | Pick how many minutes of watching a day you aim for (15 by default). The home base shows a ring that fills as you watch, the popup shows today's minutes against the goal, and the video tells you once when you reach it. Its **Continue watching** list shows how much of each video you know (Easy, Comfortable, Challenging, Hard), to pick the next one at your level. |
| **Recap after each video** | When a video ends: minutes watched, words looked up, words now known (and your total for the language) and cards made, with the looked-up words coloured by status. Click one to look it up again, or practise them all in one go. It goes away when the video (or the next one) plays. Can be turned off in Settings. |
| **Bookmarks** | Save a line to come back to. The bookmarks page lists them by video with a thumbnail; one click takes you back to that moment. |
| **Readings** | Furigana above Japanese kanji, pinyin above Chinese, and an optional romanization line for other non-Latin scripts. |
| **Words in live chat** | Click a word in Twitch, Kick or YouTube Live chat to look it up, or press the small button at the end of a message to translate it. Only messages in the language you're learning react. |
| **Slang** | The word card explains stream and chat slang in French, Chinese, Spanish, Japanese, Korean, German, Portuguese and Italian. |
| **Your own subtitles** | Drop an `.srt`, `.vtt`, `.ass` or `.ttml` file on any video. |
| **Subtitles made from the sound** | For a video that has none, like most Twitch streams: press **Make subtitles** and Subling writes them live from the sound, translated and clickable like any others. On past Twitch broadcasts it writes them ahead of the video, in step. It follows the stream's language by itself, learns the words you correct, replays the last line with <kbd>S</kbd> and keeps the text of your last 20 streams. It all runs on your computer, free: with the Mac app (Apple's speech recognition), an AI model you download once, or Chrome's own speech recognition. Chrome and browsers built on it. See [docs/MADE-SUBTITLES.md](docs/MADE-SUBTITLES.md). |
| **Any web page** | Hold <kbd>Shift</kbd> and point at a word to look it up, or right-click a selection. Optionally colour new and learning words in articles, without changing the page. |
| **Word list** | Your known-word count per language at the top, **To learn next** (the words you meet most often in your videos and don't know yet: your own frequency list, each with a line you met it in; practise them, or make cards from them in one go, on the iPhone too), sort and filter, select many words and change them at once, search and edit your words, import a known-word list (text/CSV) or straight from an Anki deck (mature cards become Known), export to CSV, back up everything to a file. |
| **Sync** | Words, settings, bookmarks and cards made on the phone stay in step between your browsers and the iPhone app, through a secret Gist in your own GitHub account. There is no Subling server. See [docs/SYNC.md](docs/SYNC.md). |
| **Harbor, Apple Music and Cider on the Mac** | Films and shows in [Harbor](https://github.com/AlinCGG/harbor) (and IINA or mpv) get all of Subling too: a small app, **Subling for the Mac**, lays the subtitles, cards and bar over Harbor's video, reads the subtitle files Harbor loads, and cuts card pictures and audio from the file. Songs in Apple Music or Cider get a lyrics window: the cover, the line being sung, and all the lyrics with translations, in time with the song. [Install it in one line](#mac-apple-music-cider-and-harbor); more in [docs/HARBOR.md](docs/HARBOR.md). |
| **iPhone and iPad** | An app with Subling built in: watch YouTube or your own videos with dual subtitles, look words up, read articles, study your cards, and keep words and bookmarks in sync. A **daily reminder** (Settings → Cards) tells you at your chosen time how many cards are ready, and stays quiet on days with none. See [docs/IOS.md](docs/IOS.md). |

Over the video, a quiet bar at the top shows while you move the pointer or pause: your language, the words you know, how hard the subtitles are for you, the share you understand and how many lines have one new word (i+1). The flag opens a language menu (the video's own subtitle languages first), and the number next to the bookmark button lists this video's bookmarked lines so you can go back to one. The level opens the subtitle browser, CC picks the subtitle tracks and shows, blurs or hides the translation, and the lock keeps the bar on screen while the video plays. One button each for the rest: subtitles on or off, play mode, a card for the line, bookmarks, video settings (with the keyboard shortcuts) and Subling itself. The switch in the top right corner of the video turns Subling off and on (on YouTube it is a button in the player’s toolbar): while it is off, only the switch comes up when you move the pointer over the video. The arrow folds the bar into a small tab at the top; with the bar off (Settings → Subtitles & video), a small button in the video's corner opens the same settings. The keys below do the rest. While subtitles are on, Subling takes the keyboard from the site's player for its own keys, so for example <kbd>2</kbd> marks a word instead of jumping to 20 % on YouTube.

### Sites

Works on **YouTube, Netflix, Tubi, Pluto TV, Disney+, Prime Video, Hulu, Max, Crunchyroll, Apple TV+, Paramount+, Peacock, Viki, Bilibili, Vimeo, TED, Udemy, Coursera, Twitch, Dailymotion, TVer, ABEMA, RTVE, ARTE** and any other site with an HTML5 video player. Subling picks up the subtitle files the player downloads, `<track>` elements, and as a last resort the subtitles drawn on the screen.

On YouTube, Netflix and Tubi Subling loads your learning language and your own language by itself; on Pluto TV and other sites whose player lists subtitles it can switch on quietly, it does that for you. On most other sites, turn on subtitles in your learning language once in the player; Subling takes it from there and translates.

### Languages

All 110+ languages Google Translate supports, including Japanese, Chinese, Thai, Lao, Khmer and Burmese, which are split into words automatically. Right-to-left scripts (Arabic, Hebrew, Persian, Urdu) are displayed correctly. You pick the language you're learning from a round flag in the Subling menu; it changes only when you mean it to.

## Keyboard shortcuts

Keys work on the video page while subtitles are on, and never while you're typing. All of them except the status keys can be changed in Subling's settings.

| Key | What it does |
|---|---|
| <kbd>A</kbd> / <kbd>←</kbd> | Previous line |
| <kbd>S</kbd> / <kbd>↓</kbd> | Replay the line |
| <kbd>Shift</kbd>+<kbd>S</kbd> | Replay the line slower |
| <kbd>O</kbd> | Loop the line, with a pause to say it back (again to stop) |
| <kbd>P</kbd> | Shadowing: hear the line, say it the same way (recorded), then hear yourself and the line |
| <kbd>H</kbd> | Dictation: the line plays with its text hidden, type what you hear, <kbd>Enter</kbd> checks it (again for the next line), <kbd>Tab</kbd> plays it again, <kbd>Esc</kbd> stops |
| <kbd>D</kbd> / <kbd>→</kbd> | Next line |
| <kbd>Alt</kbd>+<kbd>←</kbd> / <kbd>Alt</kbd>+<kbd>→</kbd> | Back / forward 5 seconds |
| <kbd>Q</kbd> | Make a card from the line in one key (kept by Subling, and sent to Anki too if connected) |
| <kbd>E</kbd> | Open the card editor |
| <kbd>B</kbd> | Bookmark the line |
| <kbd>R</kbd> | Show or hide Subling's subtitles |
| <kbd>W</kbd> / <kbd>↑</kbd> | Show or hide the learning-language line |
| <kbd>Shift</kbd>+<kbd>W</kbd> | Show or hide the translation line |
| <kbd>X</kbd> | Translation: show, blur, hide |
| <kbd>G</kbd> | Subtitle browser |
| <kbd>C</kbd> | Copy the line |
| <kbd>N</kbd> | Look up the next unknown word |
| <kbd>V</kbd> | Next play mode |
| <kbd>Shift</kbd>+<kbd>K</kbd> | Mark every new word in the line Known |
| <kbd>1</kbd> or <kbd>U</kbd> | New |
| <kbd>2</kbd> or <kbd>T</kbd> | Learning |
| <kbd>3</kbd> or <kbd>K</kbd> | Known |
| <kbd>4</kbd> or <kbd>I</kbd> | Ignored |

The status keys act on the open lookup card, or on the word under the pointer. The arrow keys can be turned off in settings.

Three more work from anywhere in the browser and can be changed on the browser's extension shortcuts page (`chrome://extensions/shortcuts` in Chrome): <kbd>Alt</kbd>+<kbd>Shift</kbd>+<kbd>E</kbd> makes a card from the current line, <kbd>Alt</kbd>+<kbd>Shift</kbd>+<kbd>H</kbd> shows or hides the subtitle browser, and in Chrome <kbd>Alt</kbd>+<kbd>R</kbd> allows image and audio capture on the tab (Chrome asks for one press of a Subling key or button on a tab before Subling may record it). Replaying the line has no key there until you give it one.

## How it works

- A small script in the page notices subtitle files as the video player downloads them (WebVTT, SRT, TTML/DFXP, ASS, YouTube's own formats) and hands them to the extension. On Netflix it reads the list of subtitle tracks, so both languages load without you choosing them. On YouTube it asks the player for captions in your languages.
- Words are split with the browser's own `Intl.Segmenter`, which uses dictionaries for languages written without spaces.
- Translations come from Google Translate's free public endpoint by default, with Microsoft's free translator (the one built into Edge, or Bing Translator) and MyMemory as fallbacks; you can use your own DeepL key or LibreTranslate server instead. Definitions and examples come from Wiktionary, Tatoeba and Jisho; native speakers' recordings are the ones Wiktionary lists, played from Wikimedia Commons' MP3 copies. Word frequency lists and word forms are downloaded from GitHub once per language.
- Screenshots are taken from the video frame (or from the visible tab for protected video). Audio is recorded by replaying the line: from the video element, or from the tab on protected services in Chrome.
- Cards go to Anki through AnkiConnect on your own computer.

Everything you save stays on your devices, and in your own Gist if you turn on sync. See [PRIVACY.md](PRIVACY.md).

## Screens

| Subtitle browser | Subling menu | Settings |
|---|---|---|
| ![Subtitle browser](docs/transcript.png) | ![Menu](docs/popup.png) | ![Settings](docs/settings.png) |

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

## When something doesn't work

Open the Subling menu on that page and press **Check this tab**. It shows whether Subling is running there, the video it found, the subtitles (and their language), and whether the bar is ready, with what to do about anything that is off. **Copy report** copies it, to paste into a bug report.

## Notes and limits

- Protected streams (Netflix, Disney+, Prime Video, Max…) show a black frame to screenshots in some browsers; audio is recorded from the tab in Chrome. In Firefox and Safari, cards from those services may come without image or audio.
- Streaming sites change their players often. If subtitles stop appearing on a site, turn on subtitles in the player and reload; if that doesn't help, [open an issue](https://github.com/dynnx/subling/issues).
- The free translation endpoints have rate limits. If you translate a lot, your own DeepL key is faster and more reliable.

## Credits

- Dictionary data from [Wiktionary](https://en.wiktionary.org) (CC BY-SA).
- Example sentences from [Tatoeba](https://tatoeba.org) (CC BY 2.0 FR).
- Native speakers' recordings from [Wikimedia Commons](https://commons.wikimedia.org), most of them made through [Lingua Libre](https://lingualibre.org), each under its own free licence (CC BY-SA and similar).
- Word frequency lists from [hermitdave/FrequencyWords](https://github.com/hermitdave/FrequencyWords) (CC BY-SA 4.0), made from OpenSubtitles.
- Word forms from [michmech/lemmatization-lists](https://github.com/michmech/lemmatization-lists) (Open Database License 1.0), cut down to the forms in the frequency lists.
- Japanese entries from [Jisho](https://jisho.org) (JMdict/EDICT, CC BY-SA).
- Translation through Google Translate's public endpoint, Microsoft's free translator and [MyMemory](https://mymemory.translated.net), used as free services; optionally [DeepL](https://www.deepl.com) or [LibreTranslate](https://libretranslate.com) with your own key or server.
- Speech recognition with [Voxtral Mini 4B Realtime](https://huggingface.co/mistralai/Voxtral-Mini-4B-Realtime-2602) by Mistral AI (Apache 2.0), run by [transformers.js](https://github.com/huggingface/transformers.js) (Apache 2.0) and [ONNX Runtime](https://onnxruntime.ai) (MIT).
- Pinyin of Chinese characters from the [Unicode](https://www.unicode.org/license.txt) CLDR/ICU tables (Unicode License v3).
- Cards through [AnkiConnect](https://foosoft.net/projects/anki-connect/).
- Flags drawn from the Unicode flag emoji of your system.

Subling is an independent project and isn't affiliated with any of the services or sites it works with.

## License

[MIT](LICENSE). Free for everyone, forever.
