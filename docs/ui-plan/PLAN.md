# Subling UI plan

Written 2026-12-15 from the real screens of the Chrome extension (2.81.0 plus the uncommitted `made-subtitles` work). **Built on branch `new-menu` the same day: Phase 0, Phase 1 and Search everything** (pictures in `before-after/`). **Phase 2, the new main menu, was built and dropped: it looked AI-made, and the old layout (big flag, known words, Off/On on this site, round buttons) was liked better. Keep that layout.** It only gained a Make subtitles button. The rest is still a plan. The new main menu was first drawn in `menu.html` (pictures: `menu-light.png`, `menu-dark.png`).

## What makes it look unfinished today

Subling already does more than most paid tools. The problem is that everything is shown at once, at the same volume.

| What | Measured or seen |
|---|---|
| The main menu is too long | 1,477 px of content in a 600 px window, 35 controls on the first page with no video open |
| Too many sizes | 27 text sizes and 19 corner radii; several are half a pixel apart (11, 11.5, 12, 12.5, 13, 13.5) |
| Two versions of Settings | The menu has 10 groups, the full page has 11 sections, with different names ("Translation & dictionary" / "Dictionary & translation") |
| Mixed controls | Subling's own menus and switches in some places, the browser's plain ones on Cards, Settings and Reader |
| Icons drawn several times | Each page carries its own copies; Home alone exists in two drawings and the gear in two |
| The video bar is a row of riddles | Nine icon buttons with no text on the right side |
| The word card covers the video bar | Opening a word hides the bar's left half |
| Empty pages feel dead | A new user's Home is five zeros, an empty graph and an empty year |
| Release notes take the best spot | "What's new" is the top right of Home, in long paragraphs |
| Two places to study | "Practice your words" on Home and "Study" on Cards, with different grading |
| Flags | Cropped, tilted emoji that look different on every system |

## Rules for everything below

1. **One main action per screen.** One blue button. Everything else is grey.
2. **Show what matters now.** A video is playing: show the video. Nothing is playing: show what to do next.
3. **Nothing is deleted.** Every setting stays, has one home, and is found by search.
4. **Say it once.** One name per thing, the same in the menu, on the video and in Settings.
5. **Fast.** The menu shows real content in under 100 ms, with no jumping as numbers arrive.

Sizes: **S** = one sitting, **M** = a few, **L** = a project of its own.

---

## Phase 0: fix first (S)

- Commit the `made-subtitles` work, so the redesign starts from a clean branch.
- Recap after a video: the Shadowing line breaks into columns. It uses the class `rs`, which is also the grid for the numbers (`player.js:1123`, `styles.js:315`).
- Word card: place it below the video bar, never over it.
- Shorten the notes for 2.81.0 to one line each.

## Phase 1: one look (M)

Do this before any screen, or every screen gets done twice.

- **Type:** 6 sizes: 11, 13, 15, 17, 22, 28. Nothing under 11. *(Built with nine: 11, 12, 13, 14, 16, 20, 24, 28, 40.)*
- **Corners:** 3: 6 for small things, 8 for buttons, 12 for cards. Circles and pills stay.
- **Space:** steps of 4.
- **Colour:** blue means "press this". Green, orange and blue on words mean Known, Learning and New, and are used for nothing else on the same screen.
- **One icon file**, one line weight, used by every page and the video.
- **One set of parts:** button, switch, segmented control, menu, search field, list row, empty state, message at the bottom, window. Plain browser controls go.
- **Flags:** drawn, round, the same on every system, with the language's letters as a fallback.
- **Loading, empty, error, offline:** one design for each.
- A hidden `parts.html` page that shows every part in light and dark, and a test that fails when a new size or colour sneaks in.

## Phase 2: the main menu (M)

Drawn in `menu.html`. One screen, no scrolling, five tabs at the bottom.

- **Top:** language, search, on/off.
- **Now**, which changes with the tab you are on:
  - *Watching:* picture, title, % understood, new words, All lines, Video settings.
  - *No video:* Continue watching with Resume, then Find videos.
  - *No subtitles:* says so and offers Make subtitles or Load a file.
  - *Turned off on this site, page needs a reload, no permission:* one sentence and one button that fixes it.
- **Three quick controls:** Translation, Word meanings, Play mode.
- **Today:** goal ring, streak, Study button with the number due.
- **Tabs:** Now, Home, Cards, Library (Words, Bookmarks, History), Settings.

Where the rest goes:

| Today on the front | New place |
|---|---|
| Light / Full mode, Light / Dark look | Settings → Appearance |
| My level | Language menu, beside the language it belongs to |
| On / off on this site | Hold or right-click the on/off switch, and Settings → Sites |
| Picture and audio on cards, deck | Settings → Cards |
| Anki | Settings → Cards; the front shows it only when cards are stuck |
| Let Chrome record this tab | Appears only on protected sites, when it is needed |
| Check this tab | Inside the "something needs fixing" state, and Settings → Help |
| Reader | No-video state, and Library |

## Phase 3: on the video (L)

This is where you spend your time, so it gets the most care.

- **Bar:** left: language, % understood. Right: Translation, Play mode, Save, More. The other buttons move into More, with names and their keys. You choose which ones stay pinned.
- **Quiet:** the bar fades with the site's own controls and never sits over them.
- **Word card, in this order:** word, reading, sound → one clear meaning → the line you heard it in → New / Learning / Known / Ignored as one control → Add card. Dictionary detail, examples and forms fold underneath.
- **Video settings:** three tabs, Play, Subtitles, Look, in place of one long list. Play modes become a list with one line each, grouped: *Just watch*, *Pause for me*, *Test me*.
- **Subtitle looks:** Clean, Boxed, Cinema, Large, each with a live preview on the video.
- **Subtitle list:** the line being spoken stays centred; filters say what they mean ("One new word", not "i+1").
- **Recap:** one sentence, the words you met, one button: Practise these words.
- **Made subtitles:** clear states: listening, catching up, stopped, with which engine is at work.

## Phase 4: the pages (L)

- **Home** becomes "what next": Continue watching, cards due, today's goal. Progress sits below it. Release notes become one line that closes.
- **First days:** no zeros. A short list in their place: pick a language, set a level, watch one video, save one word.
- **Cards:** the Study button and the cards. Its eight options move behind one Options button.
- **One way to study:** "Practice your words" joins Cards as a quick session, with the same grading.
- **Library:** Words, Bookmarks and History as three tabs of one page, with one search and the same filters.
- **Words:** a side panel opens on a word: meaning, every line you met it in, its card, its history.
- **Reader:** a reading list that keeps your place, text size and width, and a progress bar, in place of an empty form.
- **Study:** full screen, calm, big sentence, keys shown once, a good ending screen.

## Phase 5: one Settings (M)

Both versions are built from the same list (`settings-schema.js`), so they can never disagree again.

Eight groups: **Language · Subtitles · Playing · Looking up words · Cards & Anki · Web pages & sites · Appearance · Sync, backup & help.** Shortcuts get their own window, opened with `?` anywhere.

- Live preview beside Subtitles and Appearance.
- A dot on anything you changed, with "Put back".
- Advanced options folded under each group.

## Phase 6: what is missing

None of these exist in the code today.

| Missing | Why it matters | Size |
|---|---|---|
| **Search everything** (`Ctrl/⌘ K`) | Settings, words, cards, videos and actions from one box | M |
| **Real first run** | Language → level → a practice video where you click a word and make a card | M |
| **Tone colours for Chinese** | Pinyin shows today, but the four tones look alike | S |
| **Presets** | Relax, Study, Listening test: one press changes play mode, translation and meanings together | S |
| **Subling beside the page** (Chrome's side panel) | The line list and word details without covering the video, on any site | M |
| **Videos at your level** | "Find videos" only opens a search today; show a list sorted by % understood | L |
| **Watch later** | Save a video now, see how hard it is before you start | S |
| **Weekly look back** | Minutes, new words, best day, hardest words | S |
| **Days off** for the streak | One missed day should not wipe out a month | S |
| **Tags and groups for cards** | Cards are only split by language | M |
| **Stroke order** for characters | Wanted by anyone learning to write Chinese or Japanese | M |
| **Subling in other languages** | Every word of the interface is English, in an app for language learners | L |
| **High contrast and larger text** | Only "less motion" is respected today | S |
| **Help page** | What works on which site, and fixes for common problems | S |

## Phase 7: the crazy list

Pick favourites. Each one could be a headline feature.

1. **Lobby mode.** Press play: Subling shows the five words that matter most in this video, plays each in its own line, then starts. You enter the video already knowing them.
2. **Word trails.** Open a word and play every moment you ever heard it, one after the other, across all your videos.
3. **Your own channel.** An endless feed of short clips picked so each has exactly one word you are learning.
4. **The knowledge map.** Your vocabulary as a map that fills in: food, work, gaming, slang. Click an empty area to get videos for it.
5. **Boss lines.** The hardest line of a video becomes a challenge: hear it, type it, say it, beat it.
6. **Rewatch proof.** Come back after a month and see "then 54%, now 81%", with the lines you can now follow lit up.
7. **Speak with the scene.** Subling mutes one character and you take their lines.
8. **Cinema mode.** Everything disappears. Words lift on hover, sound only, no boxes.
9. **Stream night.** On a live Twitch stream, the slang of the last ten minutes explained in a small list at the side.
10. **Year in words.** A picture to share each December: hours, words, your most heard word, your hardest channel.

---

## Order

1. Phase 0, then Phase 1.
2. Phase 2 with Search everything, as they share the same top bar. **First release: it already looks new.**
3. Phase 3. **Second release: the video.**
4. Phases 4 and 5 together. **Third release: the pages.**
5. From Phase 6, the small ones first: tone colours, presets, days off, weekly look back.
6. One thing from Phase 7, done very well: **Lobby mode**. The word data, line audio and line timing it needs are already there.

## How each phase is checked

- Screenshots before and after: every screen, light and dark, empty and full, long German words, Chinese, and Arabic (right to left).
- The existing tests (`npm test`, `npm run e2e`), updated with the new layout and always muted.
- Keyboard only, and readable contrast (4.5:1), which the page tests already measure.
- Real YouTube, Netflix and Twitch before each release.

## Watch out for

- The Mac and iPhone apps use the same video code (`src/content`). Phase 3 changes them too, so they need checking each time.
- The tests look for today's buttons by name. Expect to update them in Phases 2 to 4.
- People who know the old menu: the first time, show one short note on what moved.
- Videos at your level, Your own channel and the Knowledge map need a way to get subtitles in bulk. Sites may block that, so try it small before designing it.
