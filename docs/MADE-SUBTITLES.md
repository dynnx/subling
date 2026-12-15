# Subtitles made from the sound

Most Twitch streams have no subtitles. Subling (in Chrome and browsers built on it) can write them from the video's sound, live, and then treats them like any other subtitles: translation, word colours, lookups, cards, the subtitle browser.

Press **Make subtitles** on the note that appears over a video without any, or in the subtitles menu (CC). **Always…** in the same menu starts them by themselves on that site; on Twitch only when the channel says it is in your learning language.

The sound never leaves the computer. Three things can listen, all free; pick one in Settings → Subtitles & video, or leave it on **The best one available** (in this order):

| | Needs | Download | Good to know |
|---|---|---|---|
| **The Subling app** (Mac) | macOS 26 or later, the app open | Apple's speech files for the language, by itself, the first time | Punctuation; light on the battery. About 100 times playing speed on past broadcasts |
| **AI model** ([Voxtral Mini 4B Realtime](https://huggingface.co/mistralai/Voxtral-Mini-4B-Realtime-2602), Apache 2.0) | A fast graphics card with WebGPU and about 5 GB of free memory | 2.8 GB, once, from huggingface.co, with the Download button in Settings | The most accurate. English, French, Spanish, German, Russian, Chinese, Japanese, Italian, Portuguese, Dutch, Arabic, Hindi and Korean |
| **Chrome** | Chrome 139 or later on a computer | A small speech pack per language, with the Download button in Settings | No punctuation; listens at playing speed only |

**Live:** words appear one to two seconds after they are said, dimmer while they may still change. A finished line turns white, gets its translation and stays long enough to read. They can't be exactly in step: the player is under two seconds behind the streamer, so there is no sound to read ahead.

**Past Twitch broadcasts** (the Subling app and the AI model): Subling reads the broadcast's own audio-only version up to 15 minutes ahead, so the lines are ready before they are said, at their exact times, and you can jump around. A broadcast it can't read (subscribers only) is listened to as it plays.

**Not possible:** protected video (Netflix, Disney+ and the like) and the few sites that don't let their sound be read.

## How it works

- `src/content/made.js` taps the video (`captureStream`, 16 kHz mono), keeps which moment of the video each piece of sound belongs to, and puts the lines into a subtitle track with `made: true`.
- `src/content/made-lines.js` cuts the recognized words into lines. Recognizers change their minds, so a line is kept only once it has settled, and never changes after.
- `src/offscreen/ears.js` runs the engines in the offscreen document and talks to the page over a port. `src/offscreen/twitch-vod.js` reads past broadcasts. `src/offscreen/ears-ai.js` is the AI model's worker.
- The AI engine's code (transformers.js and ONNX Runtime Web) is packaged with the Chrome build: `scripts/vendor.mjs` downloads fixed versions from npm, checks their checksums, and keeps them in `node_modules/.cache`. Only the model's weights come from the web, at a fixed revision. Loading `src/` unpacked works for everything but this engine.
- The Mac app's side is `mac/Sources/SublingHarbor/Ears.swift`: a WebSocket on `127.0.0.1:47821` that only answers browser extensions, with Apple's SpeechAnalyzer behind it.
