import test from 'node:test';
import assert from 'node:assert/strict';
import { load } from './load.mjs';
const SL = load('shared/transcripts.js');
const store = {};
const copy = (x) => JSON.parse(JSON.stringify(x));
SL.api = {
  storage: {
    local: {
      get: async (k) => Object.fromEntries([].concat(k).filter((x) => x in store).map((x) => [x, copy(store[x])])),
      set: async (o) => void Object.assign(store, copy(o)),
      remove: async (k) => [].concat(k).forEach((x) => delete store[x]),
    },
  },
};
const T = SL.Transcripts;
const reset = () => Object.keys(store).forEach((k) => delete store[k]);
const send = (type, d) => (type === 'transcript.save' ? T.save(copy(d)) : T.last(d.key, d.lang, d.live));

test('a transcript as .srt, .vtt and .txt', () => {
  const lines = [
    [1.2, 3, 'Salut à tous !', 'Hi everyone!'],
    [3.5, 2, 'C’est <parti>', ''],
    [3725.04, 2.5, 'On y va', 'Let’s go'],
  ];
  assert.equal(T.file(lines, 'srt'), '1\n00:00:01,200 --> 00:00:03,500\nSalut à tous !\nHi everyone!\n\n2\n00:00:03,500 --> 00:00:05,500\nC’est <parti>\n\n3\n01:02:05,040 --> 01:02:07,540\nOn y va\nLet’s go\n');
  assert.match(T.file(lines, 'vtt'), /^WEBVTT\n\n00:00:01\.200 --> 00:00:03\.500\nSalut/);
  assert.match(T.file(lines, 'vtt'), /C’est &lt;parti&gt;/);
  assert.equal(T.file(lines, 'txt'), '[00:00:01] Salut à tous !\n           Hi everyone!\n[00:00:03] C’est <parti>\n[01:02:05] On y va\n           Let’s go\n');
  assert.doesNotMatch(T.file(lines, 'srt', false), /Hi everyone/);
  assert.equal(T.fileName('a/b: "c" ', 'fr', 'srt'), 'a b c.fr.srt');
});

test('what it writes, Subling reads back', () => {
  load('content/parse.js');
  const lines = [[0, 2, 'un', 'one'], [2, 2, 'deux', 'two']];
  for (const f of ['srt', 'vtt']) {
    const cues = SL.parse.parseAny(T.file(lines, f));
    assert.equal((cues.cues || cues).length, 2, f);
  }
});

test('only the last streams are kept, within a size; the one being written always', () => {
  const e = (id, end, size) => ({ id, end, parts: 1, from: 0, size, sizes: [size] });
  const many = Array.from({ length: 25 }, (_, i) => e('s' + i, i, 10));
  let r = T.prune(many, 's0');
  assert.equal(r.list.length, 20);
  assert.ok(r.list.some((x) => x.id === 's0') && !r.list.some((x) => x.id === 's5'));
  assert.ok(r.gone.includes('tr:s5:0'));
  r = T.prune([e('a', 3, 50), e('b', 2, 40), e('c', 1, 40)], 'a', { max: 100 });
  assert.deepEqual(r.list.map((x) => x.id), ['a', 'b']);
  // One endless stream: its beginning goes, never its end.
  r = T.prune([{ id: 'x', end: 9, parts: 4, from: 0, size: 100, sizes: [25, 25, 25, 25] }], 'x', { one: 60 });
  assert.deepEqual([r.list[0].from, r.list[0].size, r.gone], [2, 50, ['tr:x:0', 'tr:x:1']]);
});

const cue = (start, text, d = 2) => ({ start, end: start + d, text });
const scribe = (track, o) =>
  new SL.Scribe(track, Object.assign({ live: true, time: () => track.now, text: (c) => c.text, translation: (c) => c.tr || '', meta: () => ({ key: 'twitch:x', lang: 'fr', title: 't', url: 'https://www.twitch.tv/x' }), send }, o));

test('a live stream is written down by the clock on the wall, through a clock that starts again', async (t) => {
  reset();
  t.mock.timers.enable({ apis: ['Date'], now: 1e12 });
  const tr = { now: 1000, cues: [cue(995, 'un'), { start: 998, end: Infinity, text: 'deu', draft: true }] };
  const s = scribe(tr);
  s.see();
  t.mock.timers.tick(10000);
  tr.now = 1010;
  tr.cues = [tr.cues[0], cue(1006, 'deux')];
  assert.equal(await s.save(), true);
  // Paused for a minute; the clock starts at 0, the lines so far were moved before it.
  t.mock.timers.tick(60000);
  tr.cues.forEach((c) => ((c.start -= 1020), (c.end -= 1020)));
  tr.now = 8;
  tr.cues.push(cue(5, 'trois'));
  tr.cues[0].tr = 'one';
  assert.equal(await s.save(), true);
  const [e] = await T.list();
  assert.equal(e.n, 3);
  const l = await T.lines(e);
  assert.deepEqual(l.map((x) => [x[0], x[2], x[3]]), [[0, 'un', 'one'], [11, 'deux', ''], [72, 'trois', '']]);
});

test('long streams are stored in parts, and only what changed is written again', async () => {
  reset();
  const tr = { now: 0, cues: [] };
  for (let i = 0; i < 950; i++) tr.cues.push(cue(i * 3, 'ligne ' + i));
  tr.now = 950 * 3;
  let sent = [];
  const s = scribe(tr, { send: (type, d) => (type === 'transcript.save' && sent.push(Object.keys(d.parts)), send(type, d)) });
  await s.save();
  tr.cues.push(cue(tr.now, 'encore'));
  await s.save();
  await s.save();
  assert.deepEqual(sent, [['0', '1', '2', '3'], ['3']]);
  const [e] = await T.list();
  assert.deepEqual([e.parts, e.n], [4, 951]);
  assert.equal((await T.lines(e)).length, 951);
});

test('the page loaded again goes on with the same stream; a removed one is not brought back', async () => {
  reset();
  const a = { now: 100, cues: [cue(90, 'un')] };
  await scribe(a).save();
  const b = { now: 10, cues: [cue(5, 'deux')] };
  const s = scribe(b);
  await s.save();
  let list = await T.list();
  assert.equal(list.length, 1);
  assert.deepEqual((await T.lines(list[0])).map((x) => x[2]), ['un', 'deux']);
  await T.remove(list[0].id);
  assert.deepEqual(Object.keys(store), ['transcripts']);
  b.now = 20;
  b.cues.push(cue(15, 'trois'));
  await s.save();
  assert.equal((await T.list()).length, 0);
  b.now = 30;
  b.cues.push(cue(25, 'quatre'));
  await s.save();
  list = await T.list();
  assert.deepEqual((await T.lines(list[0])).map((x) => x[2]), ['quatre']);
});

test('a recording listened to again keeps the parts not listened to this time', async () => {
  reset();
  const rec = (cues) => scribe({ now: 0, cues }, { live: false });
  await rec([cue(10, 'a'), cue(20, 'b'), cue(30, 'c')]).save();
  await rec([cue(19.5, 'B'), cue(40, 'd')]).save();
  const list = await T.list();
  assert.equal(list.length, 1);
  assert.deepEqual((await T.lines(list[0])).map((x) => x[0] + x[2]), ['10a', '19.5B', '30c', '40d']);
});
