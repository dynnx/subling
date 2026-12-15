# Privacy

Subling has no account, no server of its own and no analytics.

**Stored on your device:** your settings, your word lists (which words are new, learning, known or ignored), the words you looked up, your cards with their pictures and audio, your bookmarks, the videos you watched with Subling, and cards waiting for Anki. Settings also go between your own browsers through the browser's built-in sync, if you have it on.

**Sync (off until you turn it on):** after you sign in with GitHub (or paste a token) in Settings → Sync, your words, settings, bookmarks and cards are written to a secret Gist in your own GitHub account (api.github.com) and read back on your other devices. Nothing goes anywhere else. See [docs/SYNC.md](docs/SYNC.md).

**Sent to outside services, only when you use the feature:**

| What | Where | Why |
|---|---|---|
| The word or line you look up, and subtitle lines of the video you're watching | Google Translate (translate.googleapis.com, translate.google.com, clients5.google.com); when Google refuses, Microsoft's free translator (edge.microsoft.com, api-edge.cognitive.microsofttranslator.com, www.bing.com); DeepL (api.deepl.com, api-free.deepl.com) or your LibreTranslate server if you set one up; MyMemory (api.mymemory.translated.net) | Translations, word meanings, readings |
| The word or line to be spoken | Google Translate (translate.google.com) | The computer voice |
| The word you look up | Wiktionary (en.wiktionary.org), Wikimedia Commons (upload.wikimedia.org), Tatoeba (api.tatoeba.org, tatoeba.org), Jisho (jisho.org, Japanese only) | Definitions, native speakers' recordings, example sentences |
| What you say in Dictation's **Say it** | Your browser's speech recognition (in Chrome the audio goes to Google) | Writing down what you said |
| Nothing about you: the name of a list | GitHub (raw.githubusercontent.com) | Word frequency lists and word forms, downloaded once per language |
| Nothing about you | GitHub (api.github.com), at most every 12 hours while the home page is open | Whether a newer Subling is out |
| Nothing about you: a YouTube video id | YouTube (i.ytimg.com, www.youtube-nocookie.com) | Thumbnails, and clips played on the Cards page |
| The title, artist, album and length of the song playing (Mac app only) | Apple Music, through Cider on your Mac when it is connected; LRCLIB (lrclib.net); lyrics.ovh; Apple's iTunes Search (itunes.apple.com) when the player has no cover | Lyrics and the cover |
| What you open and search for in Browse Music (Mac app only) | Apple: Apple Music through Cider, or Apple's public search and charts (itunes.apple.com, rss.marketingtools.apple.com) | Your library, playlists, charts and search results |
| Nothing about you: the AI speech model, only when you press Download | Hugging Face (huggingface.co) | Subtitles made from the sound, on your computer |
| Nothing about you: the number of the past broadcast, or the name of the channel, you make subtitles for | Twitch (gql.twitch.tv, usher.ttvnw.net and its video servers) | Its sound, read ahead (also on a live stream you hold back); its language, title and game |
| Your cards (text, screenshot, audio) | AnkiConnect on your own computer (127.0.0.1:8765, or the address you set) | Adding cards to Anki |

**Subtitles made from the sound:** the video's sound is listened to on your own computer, by the Subling app on your Mac (127.0.0.1:47821), Chrome's on-device speech recognition or an AI model in the browser. It is not recorded or sent anywhere. The last 90 seconds are kept in memory to hear a line again, and are gone when you leave the page. The words it listens for (the stream's title, its game, words from the chat) stay on your computer too, without who wrote them. Nothing from a live chat is kept or sent, except the word or message you ask about. The text of your last 20 streams is kept on this computer only, until you delete it or turn it off. The lines are translated like any subtitles; Chrome's own translator does it on your computer once you download it.

**The sites you watch:** subtitle files are downloaded from the site that offers them, the way its own player does (on RTVE, from its subtitle service api.rtve.es). In the iPhone app, **Watch** shows YouTube itself. Cookies go only to Netflix, whose subtitles need them; every other subtitle file is fetched without your cookies.

These services have their own privacy policies. Subling sends no identifiers of its own with these requests.

**Page access:** Subling reads pages you visit to find videos and subtitle files and to let you look up words. It does not read or send anything else from those pages. Your shadowing recordings never leave your device.

**Limited use:** Subling uses the data above only to show, look up, save and sync what you are learning. It is never sold, never used for advertising or credit decisions, and no person reads it. The use of information received from Google APIs will adhere to the Chrome Web Store User Data Policy, including the Limited Use requirements.

**Deleting it:** remove Subling and everything stored in that browser goes with it. If you used sync, also delete the Subling gist at gist.github.com.

Questions: open an issue at https://github.com/dynnx/subling/issues.
