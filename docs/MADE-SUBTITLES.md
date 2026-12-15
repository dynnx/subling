# Subtitles made from the sound

Most Twitch streams have no subtitles. Subling (in Chrome and browsers built on it) can write them from the video's sound, live, and then treats them like any other subtitles: translation, word colours, lookups, cards, the subtitle browser.

Press **Make subtitles** on the note that appears over a video without any, or in the subtitles menu (CC). **Always…** in the same menu starts them by themselves on that site; on Twitch only when the channel says it is in your learning language.

The sound never leaves the computer. Three things can listen, all free; pick one in Settings → Subtitles & video, or leave it on **The best one available** (in this order):

| | Needs | Download | Good to know |
|---|---|---|---|
| **The Subling app** (Mac) | macOS 26 or later, the app open | Apple's speech files for the language, by itself, the first time | Punctuation; light on the battery. About 100 times playing speed on past broadcasts |
| **AI model** ([Voxtral Mini 4B Realtime](https://huggingface.co/mistralai/Voxtral-Mini-4B-Realtime-2602), Apache 2.0) | A fast graphics card with WebGPU and about 5 GB of free memory | 2.8 GB, once, from huggingface.co, with the Download button in Settings | The most accurate. English, French, Spanish, German, Russian, Chinese, Japanese, Italian, Portuguese, Dutch, Arabic, Hindi and Korean |
| **Chrome** | Chrome 139 or later on a computer | A small speech pack per language, with the Download button in Settings | Less punctuation; listens at playing speed only |

**Live:** words appear one to two seconds after they are said, dimmer while they may still change. A finished line turns white, gets its translation and stays long enough to read. They can't be exactly in step: the player is under two seconds behind the streamer, so there is no sound to read ahead.

**Past Twitch broadcasts** (the Subling app and the AI model): Subling reads the broadcast's own audio-only version up to 15 minutes ahead, so the lines are ready before they are said, at their exact times, and you can jump around. A broadcast it can't read (subscribers only) is listened to as it plays.

**Subtitles on time.** On a live Twitch stream, open the subtitles menu and switch on *Hold the stream back 5 seconds, so subtitles are on time*. The picture and sound stay the same, just a little later than live, while chat stays live. Settings also has 8 and 12 seconds. When Twitch puts ads in the sound Subling reads ahead, lines come live until they end. If a stream can't be read ahead, Subling says so and goes back to live.

**The language follows the stream.** On a stream in another language you study, Subling uses that language in that tab: subtitles, lookups and word colours. Your learning language stays the same everywhere else. A dot on the flag shows it, and the flag's menu goes back. Turn it off with *Follow the language of a stream*.

**Names and game words.** Subling tells the engine on your computer which words to expect, from the stream's title, game and chat. It never uses who wrote a message, and the words stay on your computer. The AI model can't take any.

**A wrong word:** point at a made line and press the pencil. Type what was really said and choose this channel or everywhere. Later lines are corrected too. The list is in Settings.

**Translation:** whole sentences are translated, even when they are cut over several lines. While a line is still being said there is a quick translation in lighter text, and the final one replaces it. Chrome can translate on your computer (Chrome 138 or later, about 80 MB per language, once); pressing *Make subtitles* gets it, or the Download button in Settings. Finished lines go to Microsoft first, or to your own choice if you picked DeepL, LibreTranslate or MyMemory.

**If the Subling app closes**, the next engine that is ready goes on from the last finished words, and the app takes over again at a pause once it is open. If nothing else can listen, Subling waits for the app (*Open Subling* on the note opens it) and starts by itself.

**Correct lines with the AI model:** with the model downloaded, lines another engine wrote are heard a second time and wrong words are corrected a few seconds later. It stops when the computer can't keep up, and waits while on battery. Not for Traditional Chinese or Cantonese.

**Mark who is speaking** (off at first): a small model on this computer tells up to 8 voices apart. Very short replies can go to the wrong person.

**Hear a line again on live:** S plays the last line over the stream, Shift+S slower, A goes further back, D comes forward and Esc stops. The last minute and a half can be replayed. Cards made from a live line get its sound and picture from when it was said.

**After a stream:** *Recap and transcript so far* in the subtitles menu shows your time, new words and the words said most that you don't know yet. The text of your last 20 streams is in Library → History → Streams, to search, copy or save as a file. It stays on this computer. Turn it off with *Keep the text of streams*.

**Other sites:** Kick, YouTube and any site that lets its sound be read.

**Not possible:** protected video (Netflix, Disney+ and the like) and the few sites that don't let their sound be read.

## How it works

- `src/content/made.js` taps the video (`captureStream`, 16 kHz mono), keeps which moment of the video each piece of sound belongs to, and puts the lines into a subtitle track with `made: true`.
- `src/content/made-lines.js` cuts the recognized words into lines. Recognizers change their minds, so a line is kept only once it has settled, and never changes after.
- `src/offscreen/ears.js` runs the engines in the offscreen document and talks to the page over a port. `src/offscreen/twitch-vod.js` reads past broadcasts. `src/offscreen/ears-ai.js` is the AI model's worker.
- The AI engine's code (transformers.js and ONNX Runtime Web) is packaged with the Chrome build: `scripts/vendor.mjs` downloads fixed versions from npm, checks their checksums, and keeps them in `node_modules/.cache`. Only the model's weights come from the web, at a fixed revision. Loading `src/` unpacked works for everything but this engine.
- The Mac app's side is `mac/Sources/SublingHarbor/Ears.swift`: a WebSocket on `127.0.0.1:47821` that only answers browser extensions, with Apple's SpeechAnalyzer behind it. Apple's main model ignores word hints, so `EarsHints.swift` swaps a hint in itself when the recognizer was unsure and it sounds close. `TEST_COPY=1 sh mac/scripts/build-app.sh` builds a copy with its own port and data.
- `ears-parts.js` has the hand-over between engines, `second.js` the second hearing, `voices.js` and `voices-ai.js` the voices, `translate.js` Chrome's translator, all in `src/offscreen`. `hans.js` (traditional to simplified Chinese) is made by `scripts/hans-data.swift`.
- The voice model is ReDimNet2-B0, distilled (RogerioFreitas, CC BY 4.0; original by PalabraAI, MIT). `scripts/vendor.mjs` pins and checks it, and its licence is packaged with it.
- `stream.js` knows the stream, `fixes.js` the corrections, `replay.js` the last 90 seconds of sound, `shared/transcripts.js` the kept texts. `bg/slang.js` and `slang-data.js` hold the slang.
