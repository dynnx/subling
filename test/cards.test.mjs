import test from 'node:test';
import assert from 'node:assert/strict';
import { load } from './load.mjs';

// A tiny storage.local (no IndexedDB in node: media falls back to storage.local 'cm:<id>').
const data = {};
globalThis.chrome = {
  storage: {
    local: {
      async get(k) {
        const out = {};
        for (const key of Array.isArray(k) ? k : [k]) if (key in data) out[key] = structuredClone(data[key]);
        return out;
      },
      async set(o) {
        for (const [k, v] of Object.entries(o)) data[k] = structuredClone(v);
      },
      async remove(k) {
        for (const key of Array.isArray(k) ? k : [k]) delete data[key];
      },
    },
    sync: { async get() { return {}; }, async set() {} },
    onChanged: { addListener() {} },
  },
  runtime: { sendMessage: async () => {}, getURL: (x) => x },
};
const SL = load('shared/langs.js', 'shared/settings.js', 'shared/srs.js', 'bg/cards.js');
SL.getSettings = async () => Object.assign({}, SL.DEFAULTS, { targetLang: 'es', cardsNewPerDay: 2 });

const MIN = 60e3;
const DAY = 864e5;
const T0 = new Date(2026, 11, 7, 12, 0, 0).getTime(); // noon local

test('srs: new card learning steps, then days that grow (FSRS)', () => {
  let s = SL.srs.fresh();
  const p = SL.srs.preview(s, T0);
  assert.equal(p[1], 1 * MIN);
  assert.equal(p[2], 6 * MIN);
  assert.equal(p[3], 10 * MIN);
  assert.ok(p[4] >= 13 * DAY && p[4] <= 19 * DAY, SL.srs.fmt(p[4])); // Easy on a new card: FSRS's first stability (15.7 days), spread
  assert.equal(SL.srs.fmt(p[1]), '1m');
  s = SL.srs.next(s, 3, T0); // Good → 10 min step
  assert.equal(s.state, 'learning');
  assert.equal(s.due, T0 + 10 * MIN);
  assert.ok(s.stab > 3 && s.diff > 1 && s.diff < 10);
  s = SL.srs.next(s, 3, T0 + 10 * MIN); // Good → graduate, in a few days
  assert.equal(s.state, 'review');
  assert.ok(s.ivl >= 3 && s.ivl <= 5, String(s.ivl));
  const day4 = new Date(2026, 11, 7 + s.ivl, 4, 0, 0).getTime();
  assert.equal(s.due, day4);
  // Each Good on time: the interval grows a lot (recall was at about 90 %).
  let prev = s.ivl;
  for (let i = 0; i < 3; i++) {
    s = SL.srs.next(s, 3, s.due + 3600e3);
    assert.ok(s.ivl > prev * 2, `${prev} → ${s.ivl}`);
    prev = s.ivl;
  }
  // Answers stay in order: Hard < Good < Easy.
  const q = SL.srs.preview(s, s.due);
  assert.ok(q[2] < q[3] && q[3] < q[4]);
});

// Reference values from the published FSRS-5 formulas and default weights (computed separately).
const near = (a, b, msg) => assert.ok(Math.abs(a - b) < 2e-3, `${msg || ''} ${a} ≠ ${b}`);

test('FSRS-5 reference: default weights, first answer, forgetting curve, interval for a target', () => {
  assert.deepEqual(SL.srs.W, [0.40255, 1.18385, 3.173, 15.69105, 7.1949, 0.5345, 1.4604, 0.0046, 1.54575, 0.1192, 1.01925, 1.9395, 0.11, 0.29605, 2.2698, 0.2315, 2.9898, 0.51655, 0.6621]);
  const first = { 1: [0.40255, 7.1949], 2: [1.18385, 6.4883], 3: [3.173, 5.2824], 4: [15.69105, 3.2245] };
  for (const g of [1, 2, 3, 4]) {
    const n = SL.srs.next(SL.srs.fresh(), g, T0);
    near(n.stab, first[g][0], 'S0 ' + g);
    near(n.diff, first[g][1], 'D0 ' + g);
  }
  near(SL.srs.recall(10, 10), 0.9);
  near(SL.srs.recall(5, 10), 0.94606);
  near(SL.srs.recall(100, 10), 0.546711);
  near(SL.srs.recall(0, 3), 1);
});

test('FSRS-5 reference: a review days later — stability after recall and after forgetting', () => {
  const card = (late) => ({ state: 'review', due: T0 + 10 * DAY, ivl: 10, ease: 2.5, step: 0, reps: 4, lapses: 0, last: T0, stab: 10, diff: 5, late });
  // On time (10 days, recall 90 %).
  const want = { 1: [2.107696, 6.607035], 2: [15.313912, 5.799434], 3: [32.954264, 4.991833], 4: [78.628658, 4.184232] };
  for (const g of [1, 2, 3, 4]) {
    const n = SL.srs.next(card(), g, T0 + 10 * DAY);
    near(n.stab, want[g][0], 'S ' + g);
    near(n.diff, want[g][1], 'D ' + g);
  }
  // 30 days on (recall 76.6 %): a bigger step up, and forgetting is no surprise.
  near(SL.srs.next(card(), 3, T0 + 30 * DAY).stab, 67.584407);
  near(SL.srs.next(card(), 2, T0 + 30 * DAY).stab, 23.330790);
  near(SL.srs.next(card(), 4, T0 + 30 * DAY).stab, 182.16586);
  near(SL.srs.next(card(), 1, T0 + 30 * DAY).stab, 2.856085);
  // The interval: days until recall falls to the target, rounded (and spread, within Anki's range).
  const good = SL.srs.next(card(), 3, T0 + 10 * DAY);
  assert.ok(good.ivl >= 30 && good.ivl <= 36, String(good.ivl)); // 33 ± (1 + 0.675 + 1.3 + 0.65)
  assert.equal(good.due, new Date(2026, 11, 17 + good.ivl, 4, 0, 0).getTime());
  const lo = SL.srs.next(card(), 3, T0 + 10 * DAY, { retain: 0.85 });
  const hi = SL.srs.next(card(), 3, T0 + 10 * DAY, { retain: 0.95 });
  // 32.954 days at 90 % → 53.96 at 85 %, 15.18 at 95 %
  assert.ok(lo.ivl >= 51 && lo.ivl <= 57, String(lo.ivl));
  assert.ok(hi.ivl >= 13 && hi.ivl <= 17, String(hi.ivl));
});

test('FSRS-5 reference: answers on the same study day use the short-term formula', () => {
  const lrn = { state: 'learning', due: T0 + 10 * MIN, ivl: 0, ease: 2.5, step: 1, reps: 1, lapses: 0, last: T0, stab: 3.173, diff: 5.282434 };
  const want = { 1: [1.589764, 6.796933], 2: [2.664817, 6.03495], 3: [4.466858, 5.272968], 4: [7.487502, 4.510986] };
  for (const g of [1, 2, 3, 4]) {
    const n = SL.srs.next(lrn, g, T0 + 10 * MIN);
    near(n.stab, want[g][0], 'S ' + g);
    near(n.diff, want[g][1], 'D ' + g);
  }
  assert.equal(SL.srs.next(lrn, 3, T0 + 10 * MIN).ivl, 4); // round(4.47), too short to spread
  // Days are study days (4 am to 4 am), as Anki counts them: 1 am and 3 am are the same day…
  const night = Object.assign({}, lrn, { last: new Date(2026, 11, 8, 1, 0).getTime() });
  near(SL.srs.next(night, 3, new Date(2026, 11, 8, 3, 0).getTime()).stab, 4.466858);
  // …11 pm and 5 am the next morning are a day apart, so recall after one day counts.
  const late = Object.assign({}, lrn, { last: new Date(2026, 11, 7, 23, 0).getTime() });
  const r1 = SL.srs.recall(1, 3.173);
  const s1 = 3.173 * (1 + Math.exp(1.54575) * (11 - 5.282434) * Math.pow(3.173, -0.1192) * (Math.exp(1.01925 * (1 - r1)) - 1));
  near(SL.srs.next(late, 3, new Date(2026, 11, 8, 5, 0).getTime()).stab, s1);
  // A review card due at 4 am, answered that morning, is exactly the planned number of days on.
  const rev = { state: 'review', due: new Date(2026, 11, 8, 4, 0).getTime(), ivl: 1, ease: 2.5, step: 0, reps: 3, lapses: 0, last: new Date(2026, 11, 7, 23, 0).getTime(), stab: 1, diff: 5 };
  const g = SL.srs.next(rev, 3, new Date(2026, 11, 8, 6, 0).getTime());
  const sg = 1 * (1 + Math.exp(1.54575) * 6 * 1 * (Math.exp(1.01925 * 0.1) - 1));
  near(g.stab, sg);
});

test('FSRS fuzz: Anki\'s ranges, never before the day after the last answer, every day in range reachable', () => {
  const { fuzz } = SL.srs;
  assert.equal(fuzz(1, 5), 1);
  assert.equal(fuzz(2, 5), 2);
  const range = (ivl, elapsed = 0) => {
    const seen = new Set();
    for (let seed = 0; seed < 3000; seed++) seen.add(fuzz(ivl, seed, elapsed));
    return [Math.min(...seen), Math.max(...seen), seen.size];
  };
  assert.deepEqual(range(3), [2, 4, 3]); // 3 ± 1.075
  assert.deepEqual(range(10), [8, 12, 5]); // 10 ± 1.975
  assert.deepEqual(range(100), [93, 107, 15]); // 100 ± 6.975
  assert.deepEqual(range(5, 4), [5, 6, 2]); // not before the day after the elapsed days
  // The same card on the same day gets the same day (buttons and answer agree); another card may not.
  const r = { state: 'review', due: T0, ivl: 30, ease: 2.5, step: 0, reps: 6, lapses: 0, last: T0 - 30 * DAY, stab: 30, diff: 5 };
  assert.equal(SL.srs.next(r, 3, T0, { id: 'a' }).ivl, SL.srs.next(r, 3, T0 + 3600e3, { id: 'a' }).ivl);
  const ivls = new Set('abcdefghijklmnop'.split('').map((id) => SL.srs.next(r, 3, T0, { id }).ivl));
  assert.ok(ivls.size > 1, 'cards made together spread out');
});

test('FSRS order: Hard ≤ Good < Easy on review cards; Easy beats a graduating Good', () => {
  for (const stab of [0.5, 1, 2, 3, 7, 15, 40, 200]) {
    for (const diff of [1, 4, 7, 10]) {
      for (const late of [0, 1, 5, 40]) {
        const c = { state: 'review', due: T0, ivl: Math.max(1, Math.round(stab)), ease: 2.5, step: 0, reps: 5, lapses: 0, last: T0 - (Math.round(stab) + late) * DAY, stab, diff };
        const [h, g, e] = [2, 3, 4].map((x) => SL.srs.next(c, x, T0, { id: 'c' + stab }).ivl);
        assert.ok(h >= 1 && h < g && g < e, `${stab}/${diff}/${late}: ${h} ${g} ${e}`);
      }
    }
  }
  const lrn = { state: 'learning', due: T0, ivl: 0, ease: 2.5, step: 1, reps: 1, lapses: 0, last: T0 - 10 * MIN, stab: 0.5, diff: 9 };
  assert.ok(SL.srs.next(lrn, 4, T0).ivl > SL.srs.next(lrn, 3, T0).ivl);
  const rel = { state: 'relearning', due: T0, ivl: 1, ease: 2, step: 0, reps: 9, lapses: 2, last: T0 - 10 * MIN, stab: 0.3, diff: 9 };
  assert.ok(SL.srs.next(rel, 4, T0).ivl > SL.srs.next(rel, 3, T0).ivl);
  // A lower target shortens a Good answer too (FSRS doesn't force a day more than last time).
  const due = { state: 'review', due: T0, ivl: 40, ease: 2.5, step: 0, reps: 5, lapses: 0, last: T0 - 2 * DAY, stab: 3, diff: 5 };
  assert.ok(SL.srs.next(due, 3, T0).ivl < 40);
});

test('srs: a card from before FSRS keeps going from its interval and ease', () => {
  const old = { state: 'review', due: T0, ivl: 20, ease: 2.5, step: 0, reps: 5, lapses: 0, last: T0 - 20 * DAY };
  const g = SL.srs.next(old, 3, T0);
  assert.ok(g.ivl >= 45 && g.ivl <= 75, String(g.ivl));
  assert.ok(Math.abs(g.ease - 2.5) < 0.2 && g.stab > 20);
  assert.deepEqual(Object.keys(SL.srs.clean(g)).sort(), ['diff', 'due', 'ease', 'ivl', 'lapses', 'last', 'reps', 'stab', 'state', 'step']);
});

test('srs: Again on a review card lapses to a 10-minute relearning step', () => {
  const r = { state: 'review', due: T0, ivl: 20, ease: 2.5, step: 0, reps: 5, lapses: 0, last: T0 - 20 * DAY };
  const s = SL.srs.next(r, 1, T0);
  assert.equal(s.state, 'relearning');
  assert.equal(s.due, T0 + 10 * MIN);
  assert.equal(s.lapses, 1);
  assert.ok(s.stab < 5 && s.ivl >= 2 && s.ivl <= 4, `${s.stab} ${s.ivl}`); // forgetting cuts the stability
  assert.ok(s.ease < 2.5);
  const back = SL.srs.next(s, 3, T0 + 10 * MIN);
  assert.equal(back.state, 'review');
  assert.ok(back.ivl >= 3 && back.ivl <= 6, String(back.ivl));
});

test('srs: study day starts at 4 am', () => {
  assert.equal(SL.srs.studyDay(new Date(2026, 11, 8, 2, 0).getTime()), '2026-12-07');
  assert.equal(SL.srs.studyDay(new Date(2026, 11, 8, 5, 0).getTime()), '2026-12-08');
});

test('cards: a note becomes a card; the same moment again is the same card', async () => {
  const note = {
    word: 'cocina', sentence: 'La  cocina está limpia.', sentenceTranslation: 'The kitchen is clean.', lang: 'es',
    definitionHtml: '<ol><li>kitchen</li><li>cooking</li></ol>', title: 'Vlog', url: 'https://www.youtube.com/watch?v=abcdefghijk', time: 12.3,
    image: 'data:image/jpeg;base64,AAAA', audio: { data: 'data:audio/webm;base64,BBBB', ext: 'webm' },
  };
  const c = await SL.cards.add(note);
  assert.equal(c.sentence, 'La cocina está limpia.');
  assert.equal(c.definition, '• kitchen\n• cooking');
  assert.equal(c.key, 'yt:abcdefghijk');
  assert.deepEqual(c.media, { image: true, audio: true });
  assert.equal(SL.cards.youtubeId(c), 'abcdefghijk');
  const m = await SL.cards.getMedia(c.id);
  assert.equal(m.image, 'data:image/jpeg;base64,AAAA');
  const again = await SL.cards.add(Object.assign({}, note, { sentenceTranslation: '', image: undefined, audio: undefined }));
  assert.equal(again.id, c.id);
  assert.equal(again.sentenceTranslation, 'The kitchen is clean.'); // kept
  assert.equal((await SL.cards.list({ lang: 'es' })).length, 1);
});

test('cards: queue respects the daily new-card limit; grading moves cards along', async () => {
  for (const w of ['pan', 'leche', 'agua']) await SL.cards.add({ word: w, sentence: `Quiero ${w}.`, lang: 'es' });
  let q = await SL.cards.queue({ lang: 'es' });
  assert.equal(q.counts.total, 4);
  assert.equal(q.counts.fresh, 2); // limit 2
  assert.equal(q.counts.newTotal, 4);
  const first = q.fresh[0];
  const { card, prev } = await SL.cards.grade(first, 3);
  assert.equal(card.srs.state, 'learning');
  assert.equal(prev.srs.state, 'new');
  assert.ok(card.intro);
  q = await SL.cards.queue({ lang: 'es' });
  assert.equal(q.counts.learning, 1); // 10 min ahead is within the 20-minute look-ahead
  assert.equal(q.counts.fresh, 1); // one new card left today
  // Undo puts the schedule back.
  await SL.cards.update(first, { srs: prev.srs, intro: prev.intro });
  q = await SL.cards.queue({ lang: 'es' });
  assert.equal(q.counts.fresh, 2);
  assert.equal(q.counts.learning, 0);
});

test('cards: remove leaves a tombstone and drops media; merge picks the newer entry', async () => {
  const [c] = await SL.cards.list({ lang: 'es' }).then((l) => l.filter((x) => x.word === 'cocina'));
  assert.ok(await SL.cards.remove(c.id));
  assert.equal(await SL.cards.get(c.id), null);
  assert.equal(await SL.cards.getMedia(c.id), null);
  const map = await SL.cards.forSync();
  assert.equal(map[c.id].deleted, true);
  // Another device answered it earlier than the removal: the removal wins.
  const other = { [c.id]: Object.assign({}, c, { updated: c.updated - 5 }) };
  const merged = SL.cards.mergeMaps(map, other);
  assert.equal(merged[c.id].deleted, true);
  // A newer edit elsewhere wins over an older local one.
  const pan = (await SL.cards.list()).find((x) => x.word === 'pan');
  const newer = { [pan.id]: Object.assign({}, pan, { notes: 'bread', updated: pan.updated + 1000 }) };
  const n = await SL.cards.applySync(SL.cards.mergeMaps(await SL.cards.forSync(), newer));
  assert.equal(n, 1);
  assert.equal((await SL.cards.get(pan.id)).notes, 'bread');
});

test('cards: bad input is cleaned', () => {
  assert.equal(SL.cards.clean({ id: 'x', sentence: '', word: '' }), null);
  const c = SL.cards.clean({ id: 'x', word: 'hola', url: 'javascript:alert(1)', srs: { state: 'weird', ease: 0.2 } });
  assert.equal(c.url, '');
  assert.equal(c.srs.state, 'new');
  assert.equal(c.srs.ease, 2.5);
});

test('srs: a higher recall to aim for brings cards back sooner', () => {
  const r = { state: 'review', due: T0, ivl: 20, ease: 2.5, step: 0, reps: 5, lapses: 0, last: T0 - 20 * DAY, stab: 20, diff: 5 };
  const lo = SL.srs.next(r, 3, T0, { retain: 0.85 }).ivl;
  const mid = SL.srs.next(r, 3, T0).ivl;
  const hi = SL.srs.next(r, 3, T0, { retain: 0.95 }).ivl;
  assert.ok(lo > mid && mid > hi, `${lo} ${mid} ${hi}`);
  assert.equal(SL.srs.next(r, 3, T0, { retain: 0.5 }).ivl, mid); // out of range: the default
});

test('srs.check: a typed word against the answer', () => {
  const c = SL.srs.check;
  assert.equal(c('Cocina ', 'cocina'), 'right');
  assert.equal(c('cancion', 'canción'), 'accent');
  assert.equal(c('cocinna', 'cocina'), 'close');
  assert.equal(c('cosa', 'cocina'), 'wrong');
  assert.equal(c('  ', 'cocina'), 'blank');
  assert.equal(c('el', 'la'), 'wrong'); // short words: one letter is a different word
  assert.equal(c('l’eau', "l'eau"), 'right');
  assert.equal(c('猫', '猫'), 'right');
});

test('cards: a card forgotten 8 times is paused as hard to remember; Undo resumes it', async () => {
  const c = await SL.cards.add({ word: 'lentejas', sentence: 'Hoy comemos lentejas.', lang: 'es' });
  const now = Date.now();
  const review = (lapses) => ({ state: 'review', due: now, ivl: 3, ease: 2.3, step: 0, reps: 12, lapses, last: now - 3 * 864e5, stab: 3, diff: 8 });
  await SL.cards.update(c.id, { srs: review(6) });
  let r = await SL.cards.grade(c.id, 1, now);
  assert.equal(r.card.srs.lapses, 7);
  assert.ok(!r.leech && !r.card.suspended);
  await SL.cards.update(c.id, { srs: review(7) });
  r = await SL.cards.grade(c.id, 1, now);
  assert.ok(r.leech && r.card.suspended, 'the 8th lapse pauses it');
  assert.equal(r.prev.suspended, false);
  await SL.cards.update(c.id, { srs: r.prev.srs, suspended: r.prev.suspended });
  assert.equal((await SL.cards.get(c.id)).suspended, false);
  // Good on a card already past 8 lapses doesn't pause it; the 12th lapse does again.
  r = await SL.cards.grade(c.id, 3, now);
  assert.ok(!r.leech);
  await SL.cards.update(c.id, { srs: review(11) });
  r = await SL.cards.grade(c.id, 1, now);
  assert.ok(r.leech);
  await SL.cards.remove(c.id);
});

test('srs.forecast: reviews per day ahead, overdue counted today, new and paused left out', () => {
  const now = SL.srs.dayEnd(T0) - 3600e3; // an hour before the study day ends
  const at = (due, extra) => Object.assign({ srs: { state: 'review', due } }, extra);
  const f = SL.srs.forecast([at(now - 5 * DAY), at(now + 1000), at(now + 2 * 3600e3), at(now + 2 * 3600e3, { suspended: true }), { srs: { state: 'new', due: 0 } }, at(now + 5.5 * DAY), at(now + 30 * DAY)], now);
  assert.deepEqual(f, [2, 1, 0, 0, 0, 0, 1]);
});

test('cards.queue at a later moment: tomorrow’s reviews count, and a new day brings a full set of new cards', async () => {
  const c = await SL.cards.add({ word: 'mañana', sentence: 'Hasta mañana.', lang: 'fr' });
  const now = Date.now();
  await SL.cards.update(c.id, { srs: { state: 'review', due: SL.srs.dayEnd(now) + 3600e3, ivl: 1, ease: 2.5, step: 0, reps: 2, lapses: 0, last: now, stab: 1, diff: 5 } });
  assert.equal((await SL.cards.queue({ lang: 'fr', now })).counts.review, 0);
  assert.equal((await SL.cards.queue({ lang: 'fr', now: SL.srs.dayEnd(now) + 2 * 3600e3 })).counts.review, 1);
  await SL.cards.remove(c.id);
});

test('sync merge: an answer on one device and an edit on another are both kept, in any order', async () => {
  const c = await SL.cards.add({ word: 'queso', sentence: 'Me gusta el queso.', lang: 'es' });
  const base = SL.cards.clean(c);
  const t = base.updated;
  // The phone edits the notes at t+200; the browser answered the card at t+100 (before the edit).
  const phone = Object.assign({}, base, { notes: 'cheese', updated: t + 200, editAt: t + 200 });
  const answered = SL.srs.next(base.srs, 3, t + 100);
  const browser = Object.assign({}, base, { srs: answered, intro: '2026-12-07', updated: t + 100, srsAt: t + 100 });
  const ab = SL.cards.mergeMaps({ [c.id]: phone }, { [c.id]: browser })[c.id];
  const ba = SL.cards.mergeMaps({ [c.id]: browser }, { [c.id]: phone })[c.id];
  assert.deepEqual(ab, ba);
  assert.equal(ab.notes, 'cheese');
  assert.deepEqual(ab.srs, SL.srs.clean(answered));
  assert.equal(ab.intro, '2026-12-07');
  assert.ok(ab.updated > t + 200, 'newer than both, so older copies of Subling take it whole');
  // Merging again changes nothing (both devices settle on the same card).
  assert.deepEqual(SL.cards.mergeMaps({ [c.id]: ab }, { [c.id]: phone })[c.id], ab);
  assert.deepEqual(SL.cards.mergeMaps({ [c.id]: browser }, { [c.id]: ab })[c.id], ab);
  // A clock an hour fast on the phone doesn't cost the answer made later on the browser.
  const fast = Object.assign({}, base, { notes: 'queso = cheese', updated: t + 3600e3, editAt: t + 3600e3 });
  const later = Object.assign({}, browser, { updated: t + 300, srsAt: t + 300 });
  const m = SL.cards.mergeMaps({ [c.id]: fast }, { [c.id]: later })[c.id];
  assert.equal(m.notes, 'queso = cheese');
  assert.equal(m.srs.reps, 1);
  await SL.cards.remove(c.id);
});

test('sync merge: removals go by time as a whole; copies from older Subling (no part times) too', async () => {
  const c = SL.cards.clean(await SL.cards.add({ word: 'uva', sentence: 'Una uva.', lang: 'es' }));
  const t = c.updated;
  const gone = { id: c.id, updated: t + 50, deleted: true };
  const edited = Object.assign({}, c, { notes: 'grape', updated: t + 100, editAt: t + 100 });
  assert.equal(SL.cards.mergeMaps({ [c.id]: gone }, { [c.id]: edited })[c.id].notes, 'grape');
  assert.equal(SL.cards.mergeMaps({ [c.id]: Object.assign({}, gone, { updated: t + 150 }) }, { [c.id]: edited })[c.id].deleted, true);
  // An older copy of Subling writes the card without srsAt/editAt: its newer card wins whole.
  const old = Object.assign({}, c, { notes: 'old app', srs: SL.srs.next(c.srs, 4, t + 400), updated: t + 400 });
  delete old.srsAt;
  delete old.editAt;
  const mine = Object.assign({}, c, { notes: 'mine', updated: t + 300, editAt: t + 300 });
  const m = SL.cards.mergeMaps({ [c.id]: mine }, { [c.id]: old })[c.id];
  assert.equal(m.notes, 'old app');
  assert.equal(m.srs.state, 'review');
  await SL.cards.remove(c.id);
});

test('sync apply: a card answered here while the sync ran keeps its answer and takes the edit', async () => {
  const c = SL.cards.clean(await SL.cards.add({ word: 'pera', sentence: 'La pera.', lang: 'es' }));
  const snapshot = await SL.cards.forSync(); // sync reads…
  await SL.cards.grade(c.id, 3); // …the card is answered here meanwhile…
  const remote = { [c.id]: Object.assign({}, c, { notes: 'pear', updated: c.updated + 1, editAt: c.updated + 1 }) };
  const merged = SL.cards.mergeMaps(snapshot, remote); // …and the merge only knew the old schedule.
  assert.equal(merged[c.id].srs.state, 'new');
  assert.equal(await SL.cards.applySync(merged), 1);
  const now = await SL.cards.get(c.id);
  assert.equal(now.notes, 'pear');
  assert.equal(now.srs.state, 'learning');
  // Two copies with the same time but different content: both sides settle on the same one.
  const a = Object.assign({}, now, { notes: 'a' });
  const b = Object.assign({}, now, { notes: 'b' });
  const w = SL.cards.mergeMaps({ [c.id]: a }, { [c.id]: b })[c.id];
  assert.deepEqual(SL.cards.mergeMaps({ [c.id]: b }, { [c.id]: a })[c.id], w);
  await SL.cards.update(c.id, { notes: 'a' });
  const stored = await SL.cards.get(c.id);
  const tie = { [c.id]: Object.assign({}, stored, { notes: 'zz' }) }; // same updated and editAt
  await SL.cards.applySync(SL.cards.mergeMaps(await SL.cards.forSync(), tie));
  assert.equal((await SL.cards.get(c.id)).notes, SL.cards.mergeMaps(await SL.cards.forSync(), tie)[c.id].notes);
  await SL.cards.remove(c.id);
});

test('cards.update: only what changed moves its part forward; an edit leaves the schedule time alone', async () => {
  const c = SL.cards.clean(await SL.cards.add({ word: 'sal', sentence: 'Pasa la sal.', lang: 'es' }));
  const g = (await SL.cards.grade(c.id, 3)).card;
  assert.ok(g.srsAt > c.srsAt || g.srsAt === g.updated);
  const e = await SL.cards.update(c.id, { notes: 'salt' });
  assert.equal(e.srsAt, g.srsAt);
  assert.equal(e.editAt, e.updated);
  const same = await SL.cards.update(c.id, { notes: 'salt' }); // nothing new
  assert.equal(same.editAt, e.editAt);
  const u = await SL.cards.update(c.id, { srs: c.srs, intro: '' }); // Undo
  assert.equal(u.srsAt, u.updated);
  assert.equal(u.editAt, e.editAt);
  // Made again from the video: new text, same schedule time.
  const again = await SL.cards.add({ word: 'sal', sentence: 'Pasa la sal.', lang: 'es', sentenceTranslation: 'Pass the salt.' });
  assert.equal(again.srsAt, u.srsAt);
  assert.ok(again.editAt > u.editAt || again.editAt === again.updated);
  await SL.cards.remove(c.id);
});

test('restore from a backup file: removed cards come back, newer answers here stay, nothing is lost', async () => {
  const a = SL.cards.clean(await SL.cards.add({ word: 'limón', sentence: 'Un limón.', lang: 'es' }));
  const b = SL.cards.clean(await SL.cards.add({ word: 'fresa', sentence: 'Una fresa.', lang: 'es' }));
  const backup = await SL.cards.forSync(); // the file
  const later = Date.now() + 5000;
  await SL.cards.grade(a.id, 4, later); // answered after the backup
  await SL.cards.remove(b.id); // removed after the backup
  const c = SL.cards.clean(await SL.cards.add({ word: 'piña', sentence: 'La piña.', lang: 'es' })); // made after it
  const tomb = (await SL.cards.forSync())[b.id];
  assert.ok(tomb.deleted);
  const n = await SL.cards.restore(backup);
  assert.equal(n, 1);
  assert.equal((await SL.cards.get(a.id)).srs.state, 'review', 'the newer answer stays');
  const back = await SL.cards.get(b.id);
  assert.equal(back.word, 'fresa');
  // Newer than its removal (still in the gist), so sync brings it back on every device.
  assert.ok(!SL.cards.mergeMaps({ [b.id]: tomb }, { [b.id]: back })[b.id].deleted);
  assert.ok(await SL.cards.get(c.id), 'a card made since the backup stays');
  assert.equal(await SL.cards.restore(backup), 0, 'restoring twice changes nothing');
  assert.equal(await SL.cards.restore({ x: { id: 'y', word: 'mal' }, z: null }), 0);
  for (const id of [a.id, b.id, c.id]) await SL.cards.remove(id);
});

test('sync merge, many devices: any order gives the newest schedule and the newest text; merging again changes nothing', () => {
  let seed = 7;
  const rnd = (n) => ((seed = (seed * 1103515245 + 12345) % 2147483648) % n);
  const base = SL.cards.clean({ id: 'm1', word: 'luz', sentence: 'La luz.', lang: 'es', ts: 1000, updated: 1000 });
  const copy = () => {
    const srsAt = 1000 + rnd(50);
    const editAt = 1000 + rnd(50);
    return SL.cards.clean(Object.assign({}, base, { notes: 'n' + rnd(3), srs: Object.assign(SL.srs.fresh(), { reps: rnd(3) }), srsAt, editAt, updated: Math.max(srsAt, editAt) + rnd(2) }));
  };
  const parts = (c) => JSON.stringify([c.notes, c.srs.reps, c.srsAt, c.editAt]);
  const m = (a, b) => SL.cards.mergeMaps({ m1: a }, { m1: b }, 2000).m1;
  for (let i = 0; i < 400; i++) {
    const [a, b, c] = [copy(), copy(), copy()];
    assert.deepEqual(m(a, b), m(b, a), 'order of two');
    const ab = m(a, b);
    assert.deepEqual(m(ab, a), ab, 'again with a');
    assert.deepEqual(m(ab, b), ab, 'again with b');
    const x = m(m(a, b), c);
    const y = m(a, m(b, c));
    const z = m(m(c, a), b);
    assert.equal(parts(x), parts(y));
    assert.equal(parts(x), parts(z));
    assert.equal(x.srsAt, Math.max(a.srsAt, b.srsAt, c.srsAt));
    assert.equal(x.editAt, Math.max(a.editAt, b.editAt, c.editAt));
    // Two devices holding x and y settle on one card.
    assert.deepEqual(m(x, y), m(y, x));
    assert.deepEqual(m(m(x, y), x), m(x, y));
  }
});

test('Recall now counts whole study days, as the schedule does', async () => {
  const s = { state: 'review', stab: 10, last: new Date(2026, 11, 7, 23, 0).getTime(), ivl: 10, due: 0 };
  // 11 pm to 5 am: one study day on, not a quarter of a day.
  assert.equal(SL.srs.recallNow(s, new Date(2026, 11, 8, 5, 0).getTime()), SL.srs.recall(1, 10));
  // 9 am to 8 pm the same study day: nothing forgotten yet, as the next answer would count it.
  const t = Object.assign({}, s, { last: new Date(2026, 11, 8, 9, 0).getTime() });
  assert.equal(SL.srs.recallNow(t, new Date(2026, 11, 8, 20, 0).getTime()), 1);
  // Ten study days on: 90 %.
  assert.ok(Math.abs(SL.srs.recallNow(s, new Date(2026, 11, 17, 12, 0).getTime()) - 0.9) < 1e-9);
  // The card page shows that one.
  const { readFileSync } = await import('node:fs');
  assert.match(readFileSync(new URL('../src/cards/cards.js', import.meta.url), 'utf8'), /SL\.srs\.recallNow\(c\.srs, now\)/);
});
