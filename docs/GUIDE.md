# Subling guide

Everything Subling does, in detail. New here? Start with the [README](../README.md).

- [Features](#features)
- [The bar over the video](#the-bar-over-the-video)
- [Sites](#sites)
- [Languages](#languages)
- [Keyboard shortcuts](#keyboard-shortcuts)
- [When something doesn't work](#when-something-doesnt-work)
- [Notes and limits](#notes-and-limits)

## Features

### Dual subtitles

The language you're learning on top, your own language underneath. Uses the site's own subtitles where they exist (YouTube, Netflix and others) and machine translation where they don't. The translation can be shown, blurred until you point at it, or hidden. Size, background shade and opacity are adjustable; either line can be hidden for good.

### Word translations under unknown words

Optional small translations under the words in the subtitle (or above them, if you prefer): off, only for words you don't know yet, or for every word. Each shows the meaning its line has: *cours* reads “class” under “Pour votre premier cours” when the line's translation is “For your first class”. Set expressions get one translation for the whole: *d'accord* “okay”, *echo de menos* “I miss”, *mi rendo conto* “I realize”, *мне всё равно* “I don't care”, *しょうがない* “it can't be helped”, *我想你了* “I miss you” (French, Spanish, German, Italian, Portuguese, English, Russian, Japanese, Chinese and Korean; Japanese and Chinese ones are found wherever the line is split into words). Words that belong together across the line read as one: French *ne … pas* “not” under *ne*, German separable verbs *Hör … auf* “stop” under the verb, with nothing under the second part. Vietnamese words written as several syllables read as one (*cảm ơn* “thank you”, not “feel” and “favour”). Korean and Chinese particles show their role (*가* “subject”, *吗* “question”) instead of the word they look like. An expression has a status of its own, so you see its translation until you know it, even when you know each of its words; click the translation to look the expression up whole.

### Look up any word

Click a word (or just point at it, if you prefer; optionally only for unknown words). The card shows the translation, Wiktionary definitions, Jisho for Japanese, example sentences from Tatoeba, other lines from the same video that use the word, and pronunciation: the computer voice, and real speakers' recordings when Wiktionary has them (the second speaker button; each press plays the next speaker, with their accent, and <kbd>Shift</kbd>+<kbd>P</kbd> does the same). The same recordings are beside the word when you review a card, and go into Anki's word audio instead of the computer voice. The video pauses while the card is open and plays on when it closes. With the video paused, Subling can open the first unknown word for you. It also says how often you have met the word in your videos (**Met 12×**) and shows a line you met it in elsewhere.

### Word statuses

Every word is **New**, **Learning**, **Known** or **Ignored**, coloured on the subtitles (blue, amber, green, grey) so you see at a glance what you don't know. Press <kbd>1</kbd>–<kbd>4</kbd> on the open card or the word under the pointer. Forms of a word share its status: mark *comer* known and *come*, *comemos* and *comió* are known too (in 19 languages, among them Spanish, French, German, Italian, Portuguese and Russian; a status set on one form changes that form only).

### Your level

New to Subling but not to the language? On the Words page a graph splits the language's 10,000 most common words into five levels (the first 250, then up to 1,000, 2,500, 5,000 and 10,000) and shows how many of each you marked known or learning. Pick the level you already know there, under **My level** in the popup, or on the iPhone under Words → **Your Level**, and those words count as known: no underline and no word translation, so these go to the words you don't know yet. Nothing is marked, and words you set yourself keep their status. Words marked known by the level check of earlier versions can be unmarked there in one click.

### Play modes

Normal · Translation first (stop before each line showing only its translation) · Read first (stop before each line to read it) · Listen first (hidden while a line plays, shown when it stops) · Stop after lines · Stop at new words (lines you know play on; it stops after a line with a new or learning word) · Subtitles on pause · One new word (only lines with exactly one new word, each replayed once) · Custom. Optionally carry on by itself after a few seconds; a thin bar under the line runs out meanwhile.

### Skip the quiet parts

Speed through stretches with no dialogue at 2×–8×, or jump straight to the next line. Bracketed text such as *[music]* or *(laughs)* can be removed from subtitles.

### Subtitle browser

The whole episode as a list: click a time to jump, click a word to look it up, search, bookmark or add any line to Anki, and save the subtitles as `.srt`. **New words** lists the video's new words, most frequent first, with how often each comes up: learn the top ones before you watch, mark them learning, known or ignored, or play the first line that uses one.

### Cards

One key makes a card from a word or a line: the line with the word marked, the meaning and translation, a picture of the frame, the audio of the line, and the video moment. Subling keeps every card and studies them with you on a schedule with FSRS, the scheduler Anki uses today (Again / Hard / Good / Easy; each card comes back just before you would forget it, and its details show how likely you are to remember it now; **Remember** picks 85 %, 90 % or 95 % recall, trading fewer reviews against a stronger memory; a card forgotten 8 times is paused so you can make it easier to remember, and P pauses any card while you study; a card you remember three weeks out marks its word Known): play the line's audio, play the clip (YouTube), or jump back into the video from the card. **Listening** fronts play the line first and show its text with the answer, to train your ear (cards without recorded audio are read aloud); **Say it** fronts show the meaning, you say the line yourself, then hear it; **Fill the gap** fronts show the line without your word: type it, and Subling checks it (accents and near misses included). **Mix** studies each card a different way each time it comes back. **Listen** plays the cards shown hands-free, like a podcast: each line, its translation read aloud, the line again. The Subling button in the toolbar shows how many cards are due, and a **daily reminder** (on the Cards page, and in the iPhone app's Settings) tells you at your hour when cards are ready. Works without Anki, on the computer and in the iPhone app, and syncs. See [docs/CARDS.md](CARDS.md).

### Anki cards

The same key also sends the card to Anki when you use it: one key makes a sentence card with the word in bold, the translation, the definition, a screenshot of the frame, the audio of the line (with adjustable start and end padding) and a spoken version of the word. A card made just after its line played takes the sound and picture from what you just watched, so the video doesn't jump back to record them (the last 45 seconds of sound stay in memory on that page only; protected videos are recorded the old way). Or turn off **Picture and audio on cards** in the popup and nothing is recorded. Another opens the card editor first. A note type is made for you, or map the fields to your own. If Anki is closed, cards wait and go out when it opens.

### Loop and slow down

Press <kbd>O</kbd> to play the current line again and again, with a short pause to say it back, until you press <kbd>O</kbd> again. <kbd>Shift</kbd>+<kbd>S</kbd> replays the line at 70 % speed.

### Dictation

Press <kbd>H</kbd> (or the keyboard button beside the line) and the line plays with its text hidden. Type what you hear and press <kbd>Enter</kbd>: each word shows as right, almost (accents), close (a small typo) or missed, then the line appears. <kbd>Enter</kbd> again goes on to the next line. Or press **Say it** and say the line: your browser's speech recognition writes it down (in Chrome the audio goes to Google) and it is checked the same way. Hear it again, or slower, as often as you need; make a card from the line; the words you miss join the end-of-video practice.

### Shadowing

Press <kbd>P</kbd> (or the microphone beside the line): the line plays with its text showing, then it's your turn to say it the same way while Subling records you, then your take and the line play one after the other so you hear the difference. **Once more** and **Next line** keep you going. The site asks for the microphone the first time (on iPhone, iOS asks once for the app); the recording never leaves your device.

### Daily goal

Pick how many minutes of watching a day you aim for (15 by default). The home base shows a ring that fills as you watch, the popup shows today's minutes against the goal, and the video tells you once when you reach it. Its **Continue watching** list shows how much of each video you know (Easy, Comfortable, Challenging, Hard), to pick the next one at your level.

### Recap after each video

When a video ends: minutes watched, words looked up, words now known (and your total for the language) and cards made, with the looked-up words coloured by status. Click one to look it up again, or practise them all in one go. It goes away when the video (or the next one) plays. Can be turned off in Settings.

### Bookmarks

Save a line to come back to. The bookmarks page lists them by video with a thumbnail; one click takes you back to that moment.

### Readings

Furigana above Japanese kanji, pinyin above Chinese, and an optional romanization line for other non-Latin scripts.

### Words in live chat

*Newer than the 2.81.0 download: for now, [build from source](../CONTRIBUTING.md#build-from-source) to get it.*

Click a word in Twitch, Kick or YouTube Live chat to look it up, or press the small button at the end of a message to translate it. Only messages in the language you're learning react.

### Slang

*Newer than the 2.81.0 download: for now, [build from source](../CONTRIBUTING.md#build-from-source) to get it.*

The word card explains stream and chat slang in French, Chinese, Spanish, Japanese, Korean, German, Portuguese and Italian.

### Your own subtitles

Drop an `.srt`, `.vtt`, `.ass` or `.ttml` file on any video.

### Subtitles made from the sound

*Newer than the 2.81.0 download: for now, [build from source](../CONTRIBUTING.md#build-from-source) to get it.*

For a video that has none, like most Twitch streams: press **Make subtitles** and Subling writes them live from the sound, translated and clickable like any others. On past Twitch broadcasts it writes them ahead of the video, in step. It follows the stream's language by itself, learns the words you correct, replays the last line with <kbd>S</kbd> and keeps the text of your last 20 streams. It all runs on your computer, free: with the Mac app (Apple's speech recognition), an AI model you download once, or Chrome's own speech recognition. Chrome and browsers built on it. See [docs/MADE-SUBTITLES.md](MADE-SUBTITLES.md).

### Any web page

Hold <kbd>Shift</kbd> and point at a word to look it up, or right-click a selection. Optionally colour new and learning words in articles, without changing the page.

### Word list

Your known-word count per language at the top, **To learn next** (the words you meet most often in your videos and don't know yet: your own frequency list, each with a line you met it in; practise them, or make cards from them in one go, on the iPhone too), sort and filter, select many words and change them at once, search and edit your words, import a known-word list (text/CSV) or straight from an Anki deck (mature cards become Known), export to CSV, back up everything to a file.

### Sync

Words, settings, bookmarks and cards made on the phone stay in step between your browsers and the iPhone app, through a secret Gist in your own GitHub account. There is no Subling server. See [docs/SYNC.md](SYNC.md).

### Harbor, Apple Music and Cider on the Mac

Films and shows in [Harbor](https://github.com/AlinCGG/harbor) (and IINA or mpv) get all of Subling too: a small app, **Subling for the Mac**, lays the subtitles, cards and bar over Harbor's video, reads the subtitle files Harbor loads, and cuts card pictures and audio from the file. Songs in Apple Music or Cider get a lyrics window: the cover, the line being sung, and all the lyrics with translations, in time with the song. [Install it in one line](INSTALL.md#mac-apple-music-cider-and-harbor); more in [docs/HARBOR.md](HARBOR.md).

### iPhone and iPad

An app with Subling built in: watch YouTube or your own videos with dual subtitles, look words up, read articles, study your cards, and keep words and bookmarks in sync. A **daily reminder** (Settings → Cards) tells you at your chosen time how many cards are ready, and stays quiet on days with none. See [docs/IOS.md](IOS.md).

## The bar over the video

Over the video, a quiet bar at the top shows while you move the pointer or pause: your language, the words you know, how hard the subtitles are for you, the share you understand and how many lines have one new word (i+1). The flag opens a language menu (the video's own subtitle languages first), and the number next to the bookmark button lists this video's bookmarked lines so you can go back to one. The level opens the subtitle browser, CC picks the subtitle tracks and shows, blurs or hides the translation, and the lock keeps the bar on screen while the video plays. One button each for the rest: subtitles on or off, play mode, a card for the line, bookmarks, video settings (with the keyboard shortcuts) and Subling itself. The switch in the top right corner of the video turns Subling off and on (on YouTube it is a button in the player’s toolbar): while it is off, only the switch comes up when you move the pointer over the video. The arrow folds the bar into a small tab at the top; with the bar off (Settings → Subtitles & video), a small button in the video's corner opens the same settings. The keys below do the rest. While subtitles are on, Subling takes the keyboard from the site's player for its own keys, so for example <kbd>2</kbd> marks a word instead of jumping to 20 % on YouTube.

## Sites

Works on **YouTube, Netflix, Tubi, Pluto TV, Disney+, Prime Video, Hulu, Max, Crunchyroll, Apple TV+, Paramount+, Peacock, Viki, Bilibili, Vimeo, TED, Udemy, Coursera, Twitch, Dailymotion, TVer, ABEMA, RTVE, ARTE** and any other site with an HTML5 video player. Subling picks up the subtitle files the player downloads, `<track>` elements, and as a last resort the subtitles drawn on the screen.

On YouTube, Netflix and Tubi Subling loads your learning language and your own language by itself; on Pluto TV and other sites whose player lists subtitles it can switch on quietly, it does that for you. On most other sites, turn on subtitles in your learning language once in the player; Subling takes it from there and translates.

## Languages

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

## When something doesn't work

Open the Subling menu on that page and press **Check this tab**. It shows whether Subling is running there, the video it found, the subtitles (and their language), and whether the bar is ready, with what to do about anything that is off. **Copy report** copies it, to paste into a bug report.

## Notes and limits

- Protected streams (Netflix, Disney+, Prime Video, Max…) show a black frame to screenshots in some browsers; audio is recorded from the tab in Chrome. In Firefox and Safari, cards from those services may come without image or audio.
- Streaming sites change their players often. If subtitles stop appearing on a site, turn on subtitles in the player and reload; if that doesn't help, [open an issue](https://github.com/dynnx/subling/issues).
- The free translation endpoints have rate limits. If you translate a lot, your own DeepL key is faster and more reliable.
