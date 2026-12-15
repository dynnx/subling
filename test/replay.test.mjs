import test from 'node:test';
import assert from 'node:assert/strict';
import { load } from './load.mjs';
globalThis.btoa = globalThis.btoa || ((s) => Buffer.from(s, 'latin1').toString('base64'));
const SL = load('content/replay.js');
const R = 16000;
const B = 2048;

// A sound that says which second of "spoken" time each sample is from: sample i = i / 200 % 30000.
const voice = (from, n) => Int16Array.from({ length: n }, (_, i) => ((from + i) / 200) % 30000);
/** Feeds `sec` seconds in blocks, the first at video time v; jitter: how wrong the time is read. */
function feed(ring, v, sec, o = {}) {
  const rate = o.rate || 1;
  for (let s = 0, k = 0; s < sec * R; s += B, k++) {
    const j = o.jitter ? (k % 3 - 1) * o.jitter : 0;
    ring.feed(v + (s / R) * rate + j, voice((o.from || 0) * R + s, B), rate);
  }
}
const second = (c, i = 0) => (c.pcm[i] * 200) / R;

test('a line is cut where it was said, however the times wobble', () => {
  const r = new SL.SoundRing(90);
  feed(r, 100, 30, { jitter: 0.08 });
  const c = r.cut(110, 113);
  assert.ok(Math.abs(c.pcm.length / R - 3) < 0.01);
  assert.ok(Math.abs(second(c) - 10) < 0.15, String(second(c)));
  const p = r.cut(110, 113, 0.5, 0.25);
  assert.ok(Math.abs(p.pcm.length / R - 3.75) < 0.01);
  assert.equal(r.runs.length, 1);
});

test('only the last seconds are kept, across the end of the buffer', () => {
  const r = new SL.SoundRing(90);
  feed(r, 0, 250);
  assert.equal(r.cut(100, 103), null);
  assert.equal(r.find(0, 2), null);
  for (const t of [165, 178, 200, 245]) {
    const c = r.cut(t, t + 4);
    assert.ok(Math.abs(second(c) - t) < 0.03, `${t}: ${second(c)}`);
    assert.ok(Math.abs(second(c, c.pcm.length - 1) - t - 4) < 0.03);
  }
  // The padding in front may be gone already; the line is not.
  const first = (r.n - r.size) / R;
  assert.ok(r.cut(first + 0.1, first + 2, 1));
  assert.ok(r.cut(248, 250, 0, 5), 'padding past the end is left off');
  assert.equal(r.cut(249, 252), null, 'a line not heard to its end is not there yet');
});

test('a pause leaves a hole in time, not in the lines on either side', () => {
  const r = new SL.SoundRing(90);
  feed(r, 10, 10);
  feed(r, 40, 10, { from: 10 }); // the stream went on without us
  assert.equal(r.runs.length, 2);
  assert.ok(Math.abs(second(r.cut(15, 17)) - 5) < 0.03);
  assert.ok(Math.abs(second(r.cut(42, 44)) - 12) < 0.03);
  assert.equal(r.cut(18, 42), null, 'nothing across it');
  assert.equal(r.cut(25, 27), null);
  // Padding stops at the hole.
  assert.ok(Math.abs(r.cut(40.1, 42, 3).pcm.length / R - 2) < 0.15);
});

test('a small stutter does not lose the line it is in', () => {
  const r = new SL.SoundRing(90);
  feed(r, 10, 5);
  feed(r, 15.6, 5, { from: 5 });
  const c = r.cut(13, 17);
  assert.ok(c && Math.abs(second(c) - 3) < 0.03);
});

test('a clock that starts again: the lines before move back with their sound', () => {
  const r = new SL.SoundRing(90);
  feed(r, 500, 20);
  r.shift(525); // as made.js moves the cues
  feed(r, 0, 20, { from: 20 });
  assert.ok(Math.abs(second(r.cut(510 - 525, 512 - 525)) - 10) < 0.03);
  assert.ok(Math.abs(second(r.cut(3, 5)) - 23) < 0.03);
});

test('a stretch played twice: the last time counts; a faster one says how fast', () => {
  const r = new SL.SoundRing(90);
  feed(r, 0, 10);
  feed(r, 2, 6, { from: 50 });
  assert.ok(Math.abs(second(r.cut(3, 5)) - 51) < 0.03);
  const f = new SL.SoundRing(90);
  feed(f, 0, 10, { rate: 1.5 });
  const c = f.cut(3, 6);
  assert.equal(c.rate, 1.5);
  assert.ok(Math.abs(c.pcm.length / R - 2) < 0.03);
});

test('a clip for a card is a WAV of the line; silence and lost lines give none', () => {
  SL.Replay.clear();
  for (let s = 0; s < 10 * R; s += B) SL.Replay.feed(20 + s / R, voice(s + R, B), 1);
  assert.ok(SL.Replay.has(22, 25));
  const url = SL.Replay.clip(22, 25, 0.25, 0.25);
  assert.match(url, /^data:audio\/wav;base64,/);
  const b = Buffer.from(url.slice(22), 'base64');
  assert.equal(b.toString('latin1', 0, 4) + b.toString('latin1', 8, 16), 'RIFFWAVEfmt ');
  assert.equal(b.readUInt32LE(24), 16000);
  assert.equal(b.readUInt32LE(40), b.length - 44);
  assert.ok(Math.abs(b.readUInt32LE(40) / 2 / R - 3.5) < 0.01);
  assert.equal(SL.Replay.clip(5, 8), null);
  SL.Replay.clear();
  assert.equal(SL.Replay.has(22, 25), false);
  for (let s = 0; s < 5 * R; s += B) SL.Replay.feed(s / R, new Int16Array(B), 1);
  assert.equal(SL.Replay.clip(1, 3), null, 'a silent video');
});

test('the picture of a line is from when it was said', () => {
  SL.Replay.clear();
  for (let t = 100; t < 300; t++) SL.Replay.frame(t + 0.3, 'f' + t);
  assert.equal(SL.Replay.frames(250, 253)[0], 'f251');
  assert.deepEqual(SL.Replay.frames(120, 123), [], 'too long ago');
  SL.Replay.shift(305);
  assert.equal(SL.Replay.frames(250 - 305, 253 - 305)[0], 'f251');
  SL.Replay.page('a');
  SL.Replay.frame(1, 'x');
  SL.Replay.page('a');
  assert.equal(SL.Replay.frames(0, 2).length, 1);
  SL.Replay.page('b');
  assert.equal(SL.Replay.frames(0, 2).length, 0, 'another page starts empty');
});

test('the stream is lowered while a line plays, and comes back exactly as it was', async () => {
  let ended;
  globalThis.Audio = class {
    set onended(f) {
      ended = f || ended;
    }
    async play() {}
    pause() {}
  };
  const url = [URL.createObjectURL, URL.revokeObjectURL];
  URL.createObjectURL = () => 'blob:x';
  URL.revokeObjectURL = () => {};
  SL.Replay.clear();
  for (let s = 0; s < 10 * R; s += B) SL.Replay.feed(s / R, voice(s + R, B), 1);
  const v = { volume: 0.37, muted: false };
  let done = 0;
  assert.equal(await SL.Replay.play(2, 4, { video: v, onEnd: () => done++ }), true);
  assert.ok(v.volume < 0.06);
  assert.equal(await SL.Replay.play(3, 5, { video: v, onEnd: () => done++ }), true); // another line meanwhile
  ended();
  assert.equal(done, 1);
  assert.equal(v.volume, 0.37);
  assert.equal(await SL.Replay.play(2, 4, { video: v }), true);
  v.volume = 0.8; // moved by hand while it played: that is what is wanted now
  SL.Replay.stop();
  assert.equal(v.volume, 0.8);
  assert.equal(await SL.Replay.play(50, 52, { video: v }), false);
  assert.equal(v.volume, 0.8);
  [URL.createObjectURL, URL.revokeObjectURL] = url;
});

test('a half-written line is told by its words once it is finished', () => {
  const { like } = SL.Replay;
  assert.ok(like('铁轨巴士那边在哪边我现在女王', '铁轨巴士那边在哪边我现在女王刚坐下。') === 1);
  assert.ok(like('Tunis, c’est quoi ton prénom ? Ah mais il va pas', 'Tunis, c’est quoi ton prénom ?') === 1);
  assert.ok(like('D方面一起看一下进度到哪就好了', '可以啊，我我我开给你看吗。') < 0.5);
  assert.equal(like('', 'oui'), 0);
  assert.equal(like('啊', '啊'), 1);
});
