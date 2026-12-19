# Subling

**Learn a language from almost anything you watch, read or listen to.**

Subling works on almost any website, not just YouTube. Watch with two subtitles, the language you're learning and your own, and click any word to see what it means. There's a Mac app for your music and movies too.

Free and open source. No account, no ads, no tracking.

**[Install](#install)** · [Guide](docs/GUIDE.md) · [Get help](#need-help)

![A video with Spanish and English subtitles and a card showing what the word "olor" means](store/2-click-a-word.png)

## Use it almost anywhere

### 🎬 Movies and shows

Netflix, Disney+, Prime Video, Hulu, Max, Crunchyroll and [many more](docs/GUIDE.md#sites). If a site has a video with subtitles, Subling will most likely work on it. You can also drop your own subtitle file on a video.

![The film Sintel with Spanish subtitles and the English translation underneath](docs/images/movies.jpg)

### 🌍 Any web page

News, blogs, Wikipedia, anything with text. Hold <kbd>Shift</kbd> and point at a word to look it up. Subling can also underline the words you don't know yet.

![Spanish Wikipedia's page about the Moon, with a card explaining the word "satélite"](docs/images/any-website.jpg)

### 🎵 Music and movies on your Mac

The Mac app shows lyrics with translations, in time with the song, for **Apple Music** and Cider. It also puts Subling on top of movies in Harbor, IINA and mpv.

![The Mac app showing a Spanish song's lyrics with English translations](docs/images/mac-lyrics.jpg)

## What it can do

- **Two subtitles at once**, in more than 110 languages.
- **Explain any word in one click**, with its meaning, examples and pronunciation.
- **Remember the words you know**, so new ones stand out.
- **Help you listen.** Replay, loop or slow down a line, or type what you hear.
- **Make flashcards from real scenes.** Press <kbd>Q</kbd> to save a line with its picture and sound. Study in Subling, or send it to Anki.

| See every line of a video | Study your flashcards |
|---|---|
| ![Every subtitle line of the video in a list, with translations](store/3-every-line.png) | ![A flashcard with the scene, the line and the word's meaning](store/4-study-cards.png) |

## Install

### Chrome, Edge, Brave and similar

Takes about 2 minutes.

1. Download **subling-chrome** from the [latest release](https://github.com/dynnx/subling/releases/latest) and unzip it. Keep the folder somewhere safe, like Documents.
2. Go to `chrome://extensions` and turn on **Developer mode** (top right).
3. Click **Load unpacked** and pick the folder.
4. Open a YouTube video, click the Subling button (behind the puzzle piece, top right) and choose your languages. That's it!

### Mac app

For Apple Music, Cider, Harbor, IINA and mpv. Paste this into Terminal (needs macOS 14 or newer):

```bash
curl -fsSL https://raw.githubusercontent.com/dynnx/subling/main/mac/scripts/install.sh | sh
```

### iPhone and iPad

No Xcode needed, just a free Apple account and a Mac or PC for the setup. Needs iOS 17 or newer.

1. Set up [AltStore Classic](https://faq.altstore.io) on your iPhone.
2. On the iPhone, open **[Add Subling to AltStore](https://altstore.io/source/raw.githubusercontent.com/dynnx/subling/main/altstore.json)**.
3. Tap **Free** next to Subling. That's it!

Use Sideloadly or SideStore instead? Download **[Subling-iOS.ipa](https://github.com/dynnx/subling/releases/latest/download/Subling-iOS.ipa)** and follow the [iPhone steps](docs/INSTALL.md#iphone-and-ipad).

### Firefox

[Quick to add](docs/INSTALL.md#firefox-140-or-newer), but Firefox removes it each time it restarts.

Updating, Anki and syncing between devices are in the [full install guide](docs/INSTALL.md).

## Handy keys

| Key | What it does |
|---|---|
| <kbd>A</kbd> / <kbd>D</kbd> | Previous / next line |
| <kbd>S</kbd> | Hear the line again |
| <kbd>Q</kbd> | Save the line as a flashcard |
| <kbd>X</kbd> | Show, blur or hide the translation |
| <kbd>G</kbd> | See every line in the video |

[All the keys](docs/GUIDE.md#keyboard-shortcuts)

## Need help?

**No subtitles showing?** Turn on subtitles in the video player, then reload the page. Still stuck? Click the Subling button and press **Check this tab** to see what's wrong.

Found a bug or have an idea? [Tell us here](https://github.com/dynnx/subling/issues).

## More

[Guide to every feature](docs/GUIDE.md) · [Privacy](PRIVACY.md) · [Contributing](CONTRIBUTING.md) · [Credits](docs/CREDITS.md) · [MIT license](LICENSE)
