# Cards (2.3.0)

Subling keeps its own copy of every card you make: the word, the line, the translation and meaning, a picture of the moment, the line's audio, and the video address and time. You can browse them and study them on a schedule in Subling (the Cards page in the browser, Words → Cards on iPhone). Anki still gets the card when it is set up, so Subling's cards and Anki live side by side.

## Where cards come from

Every `anki.add` (the lookup card's **Add card**, the player's "add this line", a bookmark's **Add as a card**, the right-click menu) first saves the card in Subling (`SL.cards.add`, `bg/cards.js`). Then, depending on `ankiUse`:

| `ankiUse` | Anki |
|---|---|
| `'auto'` (default) | Sent when Anki answers. On a computer that has never reached Anki (`storage.local.ankiSeen` unset), nothing is queued: the card lives in Subling only. On iPhone/iPad, cards wait in the Anki queue for a desktop browser, as before. |
| `'on'` | Sent, or queued while Anki is closed. |
| `'off'` | Never sent. |

`anki.add` answers `{ cardId, saved, noteId?, deck?, queued?, offline?, error?, queueFull?, anki? }`; `SL.cardSavedText(res, deck)` turns that into the message shown.

The Anki queue (`storage.local.ankiQueue`) never drops a card to make room. The first 300 keep their picture and sound; later cards made in Subling keep only their card's id (`mediaFrom`) and take the media from Subling's copy when they go out. Past 20 000 cards, or when storage is full, the card is not queued and the message says so (`queueFull`); it stays in Subling, and **Send to Anki** on its card sends it later.

Each card sent to Anki carries a mark (`ankiMark`, kept in the queue and the gist) that the note keeps as an HTML comment in its Source field (else its address field, else its first field). A card that may have reached Anki already (a queued card whose first try timed out, a flush cut short, a phone's card relayed again) is looked for with `findNotes` before it is added, so a retry never makes a second note, even with duplicates allowed.

The same card made twice (same language, word, line, video and time to 0.1 s) is one card (`SL.cards.cardId`): it keeps its schedule and takes the new text and media.

## Storage

- `storage.local.deck = { [id]: card }`, written only by `bg/cards.js`, one change at a time.
- Card: `{ id, ts, updated, lang, word, reading, sentence, sentenceTranslation, wordTranslation, definition (plain text), notes, title, url, key (SL.videoKey), site, time, end, media: { image, audio }, intro ('YYYY-MM-DD' study day it was first answered), suspended, srs, srsAt, editAt }`. `srsAt` is when the schedule (`srs`, `intro`, `suspended`) last changed, `editAt` when anything else did (an edit, the card made again); both default to `updated`. Removed: `{ id, updated, deleted: true }`, kept 30 days. At most 20 000 cards.
- Media: IndexedDB `subling` (version 2), store `media`, key = card id, value `{ image: 'data:image/jpeg;base64,…', audio: { data, ext } }`. Where IndexedDB is missing, `storage.local['cm:<id>']` keeps the picture alone. Media never syncs.

## Schedule (`shared/srs.js`)

FSRS-5, the scheduler Anki uses today, with its published default weights. `srs = { state: 'new'|'learning'|'review'|'relearning', due (ms), ivl (days), ease, step, reps, lapses, last, stab, diff }`: `stab` is the stability (days until the chance of remembering falls to 90 %), `diff` the difficulty (1–10). A review is due when recall falls to the target set by **Remember** on the Cards page (`settings.cardsRetain`: 0.85, 0.9 by default, or 0.95; other values count as 0.9). A lower target spaces cards out further: fewer reviews, more forgetting.

- Time between answers is counted in whole study days, as Anki does (11 pm and 5 am the next morning are a day apart). Answers on the same study day change the stability with FSRS's short-term formula, whatever the card's state.
- New and learning: steps of 1 and 10 minutes. Again → first step; Hard → the same step a bit longer; Good → next step, then graduate; Easy → graduate (about 16 days on a new card, always longer than Good would give).
- Review: Again → relearning (10 minutes) with the stability after forgetting; Hard, Good and Easy → the stability after recall, in FSRS's order: Hard no longer than Good, Good and Easy each at least a day more than the one before. Intervals of 3 days and more get Anki's spread (±15 % up to a week, ±10 % to 20 days, ±5 % beyond, at least a day; never before the day after the last answer), the same for a card all day, different between cards (`SL.srs.next(…, { id })`).
- A card forgotten for the 8th time (Again on a review card), and every 4th time after, is paused (`suspended`); `cards.grade` returns `leech: true` and the study page says so with an **Edit** button. Undo puts `suspended` back too. The list shows such cards as Paused · often forgotten.
- The page shows the reviews of the next 7 days (`SL.srs.forecast`: per study day, overdue in today, new and paused cards left out) and the true retention: review cards answered Hard/Good/Easy (`activity.recalled`) against Again (`activity.forgot`) over 30 days, on this device, once there are 10.
- Daily reminder (browser): `storage.local.remindHour` (0 off, else 7–22, per computer) sets a daily alarm `sl-remind`; at it, if cards are due, one notification a study day (`remindDay`), a click opens Cards. `notifications` is an optional permission, asked for when the reminder is turned on; not in the app or Safari builds (the iPhone app has its own, docs/IOS.md).
- Cards made before FSRS start from their interval (as the stability) and ease (2.5 → middle difficulty). `ease` is kept in step with the difficulty, for older copies of Subling and the Most forgotten sort.
- The card’s details show **Recall now**, the chance of remembering it at this moment, counted in whole study days as the schedule is (`SL.srs.recallNow`).
- A study day starts at 4 am. Review cards due before the next 4 am are due today. Learning cards due within 20 minutes are shown now.
- New cards per day: `cardsNewPerDay` (default 20), counted by `intro`.

## Background messages

| Message | Payload | Returns |
|---|---|---|
| `cards.list` | `{ lang? }` | live cards, newest first |
| `cards.get` | `{ id }` | card or `null` |
| `cards.media` | `{ id }` | `{ image, audio }` or `null` |
| `cards.queue` | `{ lang? }` | `{ lang, today, learning: [id], review: [id], fresh: [id], counts: { total, learning, review, fresh, newTotal, newToday, newLimit, due }, nextDue }` |
| `cards.summary` | `{}` | `{ lang: { total, due, nextDue } }` |
| `cards.grade` | `{ id, grade: 1–4 }` | `{ card, prev: { srs, intro } }` (adds `reviews: 1` to the day's activity) |
| `cards.update` | `{ id, patch, undone? }` | card. `patch`: text fields, `suspended`, `srs` + `intro` (Undo), `reset: true`. `undone` (the grade Undo takes back) takes the day's review count back too |
| `cards.remove` | `{ id }` | `true` |
| `cards.restore` | `{ deck }` (a backup file's `deck`) | how many changed: a card not here, or removed here, comes back (newer than its removal, so sync brings it back too); a card here too keeps the newer schedule and the newer text; nothing is removed |
| `cards.open` | `{ id, lead? = 1 }` | opens the video at `time − lead` (same as `bookmarks.open`) |
| `cards.sendToAnki` | `{ id }` | the `anki.add` answer |

After every change the background sends `{ type: 'cards.changed', ids }` to extension pages.

## The page (`cards/cards.html`)

Today's counts and **Study**; search, filters (All / New / Learning / Due / Paused) and sort; a grid of cards with the picture of their moment (YouTube's own picture when there is none). A card opens with its answer, schedule and actions (Look up words, Pause, Start over, Send to Anki, Delete, Edit).

Studying: the front shows the picture, the line with the word marked, **Play audio** (plays by itself when `cardsAutoplay`), **Play clip** (YouTube) and **Watch from**. Space shows the answer; 1–4 or Space (Good) answer (Space or Enter on a grade button reached with Tab takes that one); R plays the audio, V the clip, Z undoes, E edits, P pauses the card (it stops coming up until resumed from the list; Z puts it back), Esc stops. With the answer, when Wiktionary has native speakers' recordings of the word (`lookup.audio`, asked while the front is up), a button beside the word plays them (`audio.native`), the next speaker on each press or W, with their accent beside it. `cards.html#study` starts studying, `#card=<id>` opens one card.

Fill the gap (`cardsFront: 'gap'`): the line shows with the card's word replaced by a box, and the word's meaning under it; Enter (or **Check**) checks what was typed with `SL.srs.check`: right (case and spaces don't count), right but for accents, close (one letter off, words of 4+ letters), wrong or blank. The answer puts the word in, coloured by the result, shows what was typed, plays the line, and makes the suggested grade the default (Good, Hard, or Again), which Space and Enter pick. Cards whose word isn't in their line are shown as Read.

Say it (`cardsFront: 'say'`): the front shows the card's translation (the line's, else the word's) and asks for the line in the language you learn; the answer shows the line and plays it. Cards without a translation are shown as Read.

Taking the line from what just played (`cardsNoRewind`, on by default; `content/tape.js`): while a video plays, `SL.LineTape` keeps its sound (from `video.captureStream()`, 24 kHz mono, the last 45 s, in memory) and one JPEG per line taken past its middle. `captureNow` takes a card's picture and sound from there when the tape heard the whole line in one go at normal speed (the padding may be cut short, the line by up to 0.2 s at its end, where play modes stop), waiting up to 2 s for a line still ending; the sound goes as a 16-bit WAV. Otherwise (protected videos give silence or black, Firefox and Safari have no `captureStream`, a line not heard yet) the video goes back and records it as before.

Mark remembered words known (`cardsKnown`, on by default): when a review takes a card's interval to 21 days or more for the first time, `cards.grade` marks its word Known (only from New or Learning, never over Ignored), counts it on the home base, and returns `known: { word, lang, was }`; the page says so, and Z puts the word back with the card.

Mix (`cardsFront: 'mix'`): each card is studied one of the ways it can be (Read and Listening, Fill the gap when its word is in its line, Say it when it has a translation), chosen from its id and the number of times it was reviewed, so it comes back a different way each time. The study face carries the way in `#rMain[data-mode]`.

Listening (`cardsFront: 'listen'`, **Card front** on the page): the front shows the picture and a big play button, and plays the line by itself (its recorded audio, else `tts.play`, else the browser's voice); the line's text stays hidden until the answer, which adds **Play again**. R plays it again.

Listen (hands-free, the button by the sort menu): the cards shown, in their order, one after another: the line (its recording, else a voice), its translation in your language, the line again. A bar at the bottom has Pause (Space), Next (→) and Stop (Esc). Starting to study stops it.

**Play clip** embeds `youtube-nocookie.com/embed/<id>?start=&end=`. YouTube's player needs an http(s) referrer, and extension pages have none, so a session rule (`declarativeNetRequest`, rule 7101) sets `Referer: https://io.github.dynnx.subling/` on that embed when Subling's own pages load it (initiator = the extension). That is the app identifier YouTube asks apps to send.

## iPhone app

Studying is a native screen (`ios/Subling/Study`), opened from Today. It asks the engine for the queue and sends it every answer, so the schedule is the same one. Words → Cards shows this page for browsing, opened with `?native=1`: its Study button then opens the native screen. The page talks to the app with `__slShim.call('app.event', { name, … })`:

- `clip { videoId, start, end, title }`: the app plays the clip in a sheet, in a web view whose base address is `https://io.github.dynnx.subling/`;
- `tab { tab }`: switch tabs, or open studying with `study`.


## Sync

`deck` in the gist (docs/SYNC.md): text and schedule, no media.
