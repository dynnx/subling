// The iPhone app's stand-in for the offscreen page (ios/web/ios-ears.js): which videos it can hear,
// and the stream's time of day ↔ the video's clock.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const code = readFileSync(fileURLToPath(new URL('../ios/web/ios-ears.js', import.meta.url)), 'utf8');

function world(handler = true) {
  const sent = [];
  const video = { currentTime: 10, paused: false, duration: Infinity, currentSrc: '', buffered: { length: 0 }, start: 1000000000, getStartDate() { return new Date(this.start * 1000); } };
  video.start = 1797364800;
  const tracks = [];
  const SL = {
    Made: { ENGINE_NAME: {}, run: { key: '/chan', video }, supported: () => false },
    Tracks: { list: () => tracks, emits: 0, emit() { this.emits++; } },
    api: { runtime: { connect: () => 'other' } },
    send: async (t) => `sent ${t}`,
  };
  const g = { SL, webkit: handler ? { messageHandlers: { ears: { postMessage: async (m) => void sent.push(m) } } } : undefined };
  const location = { hostname: 'm.twitch.tv', pathname: '/chan', search: '' };
  const timers = [];
  new Function('globalThis', 'self', 'document', 'location', 'addEventListener', 'setInterval', 'clearInterval', code)(
    g, g, { querySelector: () => video }, location, () => {}, (f) => timers.push(f), () => {},
  );
  return { SL, g, sent, video, tracks, location, tick: () => timers.at(-1)() };
}

test('nothing changes where the app has no ears', () => {
  const { SL, g } = world(false);
  assert.equal(SL.Made.supported(), false);
  assert.equal(g.__slEars, undefined);
  assert.equal(SL.api.runtime.connect({ name: 'subling-ears' }), 'other');
});

test('which videos it can hear', () => {
  const { SL } = world();
  const at = (u, src) => SL.PhoneEars.source({ currentSrc: src || '' }, new URL(u));
  assert.deepEqual(at('https://m.twitch.tv/mawkzy_'), { channel: 'mawkzy_' });
  assert.deepEqual(at('https://www.twitch.tv/videos/123456789?t=1h'), { vod: '123456789' });
  assert.deepEqual(at('https://player.twitch.tv/?channel=abc&parent=x'), { channel: 'abc' });
  assert.deepEqual(at('https://player.twitch.tv/?video=v123456789&parent=x'), { vod: '123456789' });
  assert.equal(at('https://m.twitch.tv/chan/clip/Some-Clip', 'https://x/y.mp4'), null);
  assert.deepEqual(at('https://m.twitch.tv/videos/123456789', 'https://x/v.m3u8?sig=1'), { vod: '123456789', stream: 'https://x/v.m3u8?sig=1' });
  assert.equal(at('https://m.twitch.tv/'), null);
  assert.deepEqual(at('https://kick.com/abc', 'https://x.net/live.m3u8?token=1'), { stream: 'https://x.net/live.m3u8?token=1' });
  assert.equal(at('https://kick.com/abc', 'blob:https://kick.com/1'), null);
  assert.equal(at('https://www.youtube.com/watch?v=1', 'https://x/videoplayback'), null);
});

test('a live stream: words come in the video’s time, and the lines follow when its clock starts again', async () => {
  const { SL, g, sent, video, tracks, tick } = world();
  assert.deepEqual(await SL.send('ears.open'), { ok: true });
  assert.equal(await SL.send('translate'), 'sent translate');
  const port = SL.api.runtime.connect({ name: 'subling-ears' });
  const got = [];
  port.onMessage.addListener((m) => got.push(m));
  port.postMessage({ type: 'start', lang: 'fr', hints: ['Rocket League'] });
  const { id, ...start } = sent[0];
  assert.deepEqual(start, { do: 'start', lang: 'fr', hints: ['Rocket League'], t: video.start + 10, channel: 'chan' });
  g.__slEars({ id: 'old', type: 'state', phase: 'done' });
  g.__slEars({ id, type: 'state', phase: 'listening', live: true, code: '', message: '' });
  assert.deepEqual(got, [{ type: 'state', phase: 'listening', engine: 'phone', settle: 0, ahead: true }]);

  const words = (a, text = 'bonjour') => ({ id, type: 'text', words: [[text, video.start + a, video.start + a + 1]], heard: video.start + a + 1, job: 1 });
  g.__slEars(words(20));
  assert.deepEqual(got[1], { type: 'text', words: [['bonjour', 20, 21]], final: true, heard: 21, job: 1 });
  tracks.push({ made: true, id: 'made:/chan:fr', rev: 1, cues: [{ start: 20, end: 21 }] }, { made: true, id: 'made:/else:fr', rev: 1, cues: [{ start: 5, end: 6 }] });
  tick();
  assert.equal(tracks[0].cues[0].start, 20, 'written with this clock');
  // Twitch starts again at 0 after a pause, 60 seconds later.
  video.start += 60;
  video.currentTime = 2;
  tick();
  assert.deepEqual([tracks[0].cues[0], tracks[0].rev], [{ start: -40, end: -39 }, 2]);
  assert.equal(tracks[1].cues[0].start, 5, 'another channel’s lines stay');
  assert.equal(sent.at(-1).t, video.start + 2);
  port.disconnect();
  assert.deepEqual(sent.at(-1), { do: 'stop', id });
  g.__slEars(words(30));
  assert.equal(got.length, 2, 'nothing after the end');
});

test('a recording keeps its own times; an error closes the port', () => {
  const { SL, g, sent, video, location } = world();
  location.pathname = '/videos/123456789';
  video.duration = 5000;
  const port = SL.api.runtime.connect({ name: 'subling-ears' });
  const got = [];
  port.onMessage.addListener((m) => got.push(m));
  port.postMessage({ type: 'start', lang: 'fr' });
  assert.equal(sent[0].vod, '123456789');
  assert.equal(sent[0].t, 10);
  const id = sent[0].id;
  g.__slEars({ id, type: 'text', words: [['a', 12, 13]], heard: 13, job: 1 });
  assert.equal(got[0].words[0][1], 12);
  g.__slEars({ id, type: 'state', phase: 'waiting', live: false, code: 'network', message: 'Waiting…' });
  assert.equal(got[1].code, 'network');
  g.__slEars({ id, type: 'error', code: 'sound', message: 'No.' });
  assert.deepEqual(got[2], { type: 'error', code: 'sound', message: 'No.' });
  assert.equal(sent.at(-1).do, 'stop');
});

test('lines that would come too late are put later together, and go back when they needn’t be', () => {
  const { Late } = world().SL.PhoneEars;
  const l = new Late();
  for (let i = 0; i < 6; i++) assert.equal(l.of(100 + i, 101 + i, 90 + i), 0, 'ahead: exact');
  for (let i = 0; i < 4; i++) l.of(200 + i, 201 + i, 204 + i);
  assert.equal(l.by, 4.5);
  for (let i = 0; i < 4; i++) l.of(300 + i, 301 + i, 290 + i);
  assert.equal(l.by, 0);
});
