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
  assert.ok(p[4] >= 14 * DAY && p[4] <= 17 * DAY, SL.srs.fmt(p[4])); // Easy on a new card: FSRS's first stability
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
  // Answers stay in order: Hard ≤ Good < Easy, Hard never past the last interval.
  const q = SL.srs.preview(s, s.due);
  assert.ok(q[2] <= s.ivl * DAY && q[2] < q[3] && q[3] < q[4]);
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
