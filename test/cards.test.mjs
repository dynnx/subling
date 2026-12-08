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

test('srs: new card learning steps, then days that grow', () => {
  let s = SL.srs.fresh();
  const p = SL.srs.preview(s, T0);
  assert.equal(p[1], 1 * MIN);
  assert.equal(p[3], 10 * MIN);
  assert.ok(p[4] >= 3 * DAY && p[4] <= 5 * DAY);
  assert.equal(SL.srs.fmt(p[1]), '1m');
  s = SL.srs.next(s, 3, T0); // Good → 10 min step
  assert.equal(s.state, 'learning');
  assert.equal(s.due, T0 + 10 * MIN);
  s = SL.srs.next(s, 3, T0 + 10 * MIN); // Good → graduate, tomorrow
  assert.equal(s.state, 'review');
  assert.equal(s.ivl, 1);
  const tomorrow4 = new Date(2026, 11, 8, 4, 0, 0).getTime();
  assert.equal(s.due, tomorrow4);
  s = SL.srs.next(s, 3, tomorrow4 + 3600e3);
  assert.equal(s.ivl, 3); // 1 × 2.5 rounded up with the late bonus, at least +1
  const s2 = SL.srs.next(s, 3, s.due);
  assert.ok(s2.ivl >= 7 && s2.ivl <= 8, String(s2.ivl));
});

test('srs: Again on a review card lapses to a 10-minute relearning step', () => {
  const r = { state: 'review', due: T0, ivl: 20, ease: 2.5, step: 0, reps: 5, lapses: 0, last: T0 - 20 * DAY };
  const s = SL.srs.next(r, 1, T0);
  assert.equal(s.state, 'relearning');
  assert.equal(s.due, T0 + 10 * MIN);
  assert.equal(s.lapses, 1);
  assert.equal(s.ivl, 10);
  assert.ok(Math.abs(s.ease - 2.3) < 1e-9);
  const back = SL.srs.next(s, 3, T0 + 10 * MIN);
  assert.equal(back.state, 'review');
  assert.equal(back.ivl, 10);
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
