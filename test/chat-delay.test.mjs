// The live chat's language test (content/chat.js) and a live stream held back (content/delay.js, offscreen/twitch-live.js).
import test from 'node:test';
import assert from 'node:assert/strict';
import { load } from './load.mjs';
const SL = load('shared/langs.js', 'content/chat.js', 'content/delay.js', 'offscreen/twitch-live.js');
const { chatLang } = { chatLang: SL.Chat.langOfText };
const T = SL.TwitchLive;

test('chat: French among English, Spanish and names', () => {
  for (const s of ['c’est incroyable ce but', 'je suis mort mdr', 'Il y a pas d’autre drop que ça ?', 'trop bien joué frère', '@mawkzy_ tu joues quand']) assert.equal(chatLang(s, 'fr', 'fr'), 'yes', s);
  for (const s of ['this is so good bro', 'what is the rank of this guy', 'no me lo puedo creer', 'よろしくお願いします', '😂😂', 'https://example.com/le/la/les', '!drops']) assert.equal(chatLang(s, 'fr', 'fr'), 'no', s);
});

test('chat: a message that says nothing about its language goes by the stream’s', () => {
  assert.equal(chatLang('incroyable', 'fr', 'fr'), 'yes');
  assert.equal(chatLang('incroyable', 'fr', 'en'), 'no');
  assert.equal(chatLang('gg', 'fr', ''), 'maybe');
});

test('chat: Chinese, Japanese and Korean by their signs', () => {
  assert.equal(chatLang('大幅提升 LUL', 'zh-TW', 'zh-TW'), 'yes');
  assert.equal(chatLang('拉閘', 'zh-CN', ''), 'yes');
  assert.equal(chatLang('今日はすごい', 'zh-CN', ''), 'no');
  assert.equal(chatLang('今日はすごい', 'ja', ''), 'yes');
  assert.equal(chatLang('草', 'ja', 'ja'), 'yes');
  assert.equal(chatLang('草', 'ja', 'zh-CN'), 'no');
  assert.equal(chatLang('ㅋㅋㅋ 진짜', 'ko', ''), 'yes');
  assert.equal(chatLang('hello 好', 'zh-CN', ''), 'no');
  assert.equal(chatLang('привет', 'ru', ''), 'yes');
  assert.equal(chatLang('D: ??', 'zh-CN', 'zh-CN'), 'no');
});

test('delay: the channel in an address', () => {
  const c = SL.Delay.channelOf;
  assert.equal(c('https://www.twitch.tv/Mawkzy_'), 'mawkzy_');
  assert.equal(c('https://www.twitch.tv/mawkzy_?referrer=raid'), 'mawkzy_');
  assert.equal(c('https://player.twitch.tv/?channel=mawkzy_&parent=x'), 'mawkzy_');
  for (const u of ['https://www.twitch.tv/', 'https://www.twitch.tv/directory', 'https://www.twitch.tv/videos/123456789', 'https://www.twitch.tv/mawkzy_/clip/Abc', 'https://kick.com/mawkzy_', 'x']) assert.equal(c(u), '', u);
});

test('delay: the player is moved back only when it can go there, and left alone near its place', () => {
  const h = SL.Delay.holdStep;
  assert.equal(h({ lag: 2, room: 4, target: 7 }), 'wait');
  assert.equal(h({ lag: 2, room: 20, target: 7 }), 'back');
  assert.equal(h({ lag: 6.5, room: 20, target: 7 }), 'ok');
  assert.equal(h({ lag: 12, room: 20, target: 7 }), 'ok');
});

test('delay: where a probe began, with one late clock reading', () => {
  assert.ok(Math.abs(SL.Delay.startOf([[10.13, 0.13], [10.25, 0.26], [10.39, 0.39], [10.9, 0.51]]) - 10) < 0.011);
});

const LIST = `#EXTM3U
#EXT-X-VERSION:3
#EXT-X-MEDIA-SEQUENCE:100
#EXT-X-PROGRAM-DATE-TIME:2026-12-15T19:52:50.150Z
#EXTINF:2.000,live
https://x.net/a.ts
#EXT-X-PROGRAM-DATE-TIME:2026-12-15T19:52:52.150Z
#EXTINF:2.000,live
https://x.net/b.ts
#EXT-X-TWITCH-PREFETCH:https://x.net/c.ts
#EXT-X-TWITCH-PREFETCH:https://x.net/d.ts
`;

test('live playlist: dates, and the pieces still being made', () => {
  const { segments: s, ended } = T.parseLive(LIST, 'https://x.net/p.m3u8');
  assert.equal(ended, false);
  assert.deepEqual(s.map((x) => [x.seq, x.url.slice(14), x.ad]), [[100, 'a.ts', false], [101, 'b.ts', false], [102, 'c.ts', false], [103, 'd.ts', false]]);
  assert.deepEqual(s.map((x) => +(x.at - s[0].at).toFixed(3)), [0, 2, 4, 6]);
  assert.equal(s[0].at, Date.parse('2026-12-15T19:52:50.150Z') / 1000);
});

test('live playlist: an ad, and nothing read early behind it', () => {
  const { segments: s } = T.parseLive(LIST.replace('#EXTINF:2.000,live\nhttps://x.net/b.ts', '#EXTINF:2.000,Amazon|247\nhttps://x.net/ad.ts'), 'https://x.net/p.m3u8');
  assert.deepEqual(s.map((x) => x.ad), [false, true]);
  assert.equal(T.parseLive(LIST + '#EXT-X-ENDLIST\n', 'https://x.net/').ended, true);
});

// Something like speech: noise whose loudness comes and goes.
function sound(sec, seed = 1) {
  const out = new Int16Array(sec * 16000);
  let s = seed;
  let y = 0;
  for (let i = 0; i < out.length; i++) {
    s = (s * 16807) % 2147483647;
    y = y * 0.8 + (s / 2147483647 - 0.5) * 0.2;
    out[i] = 30000 * y * (0.3 + Math.abs(Math.sin(i / 2600 + Math.sin(i / 9100))));
  }
  return out;
}

test('a probe is found in what was read, to the millisecond', () => {
  const hay = sound(40);
  const at = 23.4567;
  const a = Math.round(at * 16000);
  const probe = hay.slice(a, a + 3.2 * 16000).map((x, i) => x * 0.5 + 40 * Math.sin(i)); // quieter, with a hum
  const r = T.align(hay, probe);
  assert.ok(T.sure(r), JSON.stringify(r));
  assert.ok(Math.abs(r.at - at) < 0.001, String(r.at));
  assert.ok(!T.sure(T.align(hay, sound(3.2, 77))), 'another sound is not found');
  assert.equal(T.align(hay, new Int16Array(51200)), null, 'silence has no place');
});

test('a loop of music gives no place', () => {
  const bar = sound(2, 5);
  const hay = new Int16Array(20 * 16000);
  for (let i = 0; i < hay.length; i++) hay[i] = bar[i % bar.length];
  assert.ok(!T.sure(T.align(hay, hay.slice(16000, 16000 + 51200))));
});

test('a probe with a hole in it is found by the part that is whole', () => {
  const hay = sound(40, 3);
  const a = 20 * 16000;
  const probe = new Int16Array(3 * 16000);
  probe.set(hay.subarray(a, a + 16000)); // then 30 ms are lost, twice
  probe.set(hay.subarray(a + 16480, a + 32480), 16000);
  probe.set(hay.subarray(a + 32960, a + 48960), 32000);
  const m = [100, 100, 100.03, 100.03, 100.06, 100.06];
  const r = T.locate(hay, probe, 100.03, m);
  assert.ok(T.sure(r));
  assert.ok(Math.abs(r.v - r.at - 80) < 0.002, JSON.stringify(r)); // video time − place in the sound
});

test('resampling keeps the pitch and the length, in pieces of any size', () => {
  for (const hz of [48000, 44100]) {
    const R = new T.Resample(hz);
    const x = new Float32Array(hz).map((_, i) => 0.5 * Math.sin((2 * Math.PI * 440 * i) / hz));
    const parts = [];
    for (let i = 0; i < x.length; i += 1024) parts.push(...R.push(x.subarray(i, i + 1024)));
    assert.ok(Math.abs(parts.length - 16000) < 40, String(parts.length));
    let ups = 0;
    for (let i = 101; i < 15001; i++) if (parts[i - 1] < 0 && parts[i] >= 0) ups++;
    assert.ok(Math.abs(ups - 410) <= 1, String(ups));
    assert.ok(Math.abs(Math.max(...parts.slice(200, 15000)) - 16383) < 200);
  }
});

test('transport stream and AAC frames, cut anywhere', () => {
  // Two AAC frames (ADTS) in one PES packet, behind a PAT and a PMT.
  const frame = (n, fill) => {
    const f = new Uint8Array(n).fill(fill);
    f.set([0xff, 0xf1, 0x4c, 0x80 | (n >> 11), (n >> 3) & 255, ((n & 7) << 5) | 0x1f, 0xfc]);
    return f;
  };
  const a = frame(60, 1);
  const b = frame(200, 2);
  const packet = (pid, start, body) => {
    const p = new Uint8Array(188).fill(0xff);
    const pad = 184 - body.length;
    p.set([0x47, (start ? 0x40 : 0) | (pid >> 8), pid & 255, pad ? 0x30 : 0x10]);
    if (pad) {
      p[4] = pad - 1;
      if (pad > 1) p[5] = 0;
    }
    p.set(body, 4 + pad);
    return p;
  };
  const pat = [0, 0x00, 0xb0, 13, 0, 1, 0xc1, 0, 0, 0, 1, 0xe1, 0x00, 0, 0, 0, 0];
  const pmt = [0, 0x02, 0xb0, 18, 0, 1, 0xc1, 0, 0, 0xe1, 0x01, 0xf0, 0, 0x0f, 0xe1, 0x01, 0xf0, 0, 0, 0, 0, 0];
  const pes = new Uint8Array([0, 0, 1, 0xc0, 0, 0, 0x80, 0, 0, ...a, ...b]);
  const ts = new Uint8Array([...packet(0, true, pat), ...packet(0x100, true, pmt), ...packet(0x101, true, pes.slice(0, 184)), ...packet(0x101, false, pes.slice(184))]);
  for (const step of [7, 100, 188, 1000]) {
    const D = new T.Demux();
    const F = new T.Frames();
    const got = [];
    for (let i = 0; i < ts.length; i += step) got.push(...F.push(D.push(ts.slice(i, i + step))));
    assert.deepEqual(got.map((x) => [x.length, x[10]]), [[60, 1], [200, 2]], 'step ' + step);
  }
});
