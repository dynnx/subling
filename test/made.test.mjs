import test from 'node:test';
import assert from 'node:assert/strict';
import { load } from './load.mjs';
const SL = load('content/made-lines.js');

// "Hola chicos," → words 0.3 s each, one after the other from t0.
const words = (text, t0 = 0, d = 0.3) => (text.match(/\s*\S+/g) || []).map((w, i) => [w, t0 + i * d, t0 + (i + 1) * d]);

test('a line is kept once its sentence has ended and settled, and never twice', () => {
  const m = new SL.MadeLines({ lang: 'es' });
  let r = m.update({ words: words('Hola chicos, bienvenidos al directo de hoy.'), heard: 2.1 });
  assert.deepEqual(r.done, []);
  assert.equal(r.open.text, 'Hola chicos, bienvenidos al directo de hoy.');
  r = m.update({ words: words('Hola chicos, bienvenidos al directo de hoy. Vamos a jugar'), heard: 3.4 });
  assert.equal(r.done.length, 1);
  assert.equal(r.done[0].text, 'Hola chicos, bienvenidos al directo de hoy.');
  assert.equal(r.open.text, 'Vamos a jugar');
  r = m.update({ words: words('Hola chicos, bienvenidos al directo de hoy. Vamos a jugar una partida.'), heard: 3.6, final: true });
  assert.deepEqual(r.done.map((x) => x.text), ['Vamos a jugar una partida.']);
  assert.equal(r.open, null);
});

test('a word the engine changes its mind about is not kept early', () => {
  const m = new SL.MadeLines({ lang: 'es' });
  let r = m.update({ words: words('una partida del valor'), heard: 1.3 });
  assert.equal(r.open.text, 'una partida del valor');
  r = m.update({ words: words('una partida de Valorant con mis amigos.'), heard: 2.2 });
  assert.deepEqual(r.done, []);
  r = m.update({ words: words('una partida de Valorant con mis amigos.'), heard: 4 });
  assert.deepEqual(r.done.map((x) => x.text), ['una partida de Valorant con mis amigos.']);
});

test('speech without punctuation is cut at pauses and at a readable length', () => {
  const m = new SL.MadeLines({ lang: 'es' });
  const long = 'bueno pues este si hay uno de los coches que se pueden conseguir que está bastante guapo hay que decirlo lo voy a dejar ahí';
  const r = m.update({ words: words(long), heard: 30, final: true });
  assert.ok(r.done.length >= 2);
  for (const l of r.done) assert.ok(l.text.length <= 73, l.text);
  assert.equal(r.done.map((l) => l.text).join(' '), long);
  const p = new SL.MadeLines({ lang: 'es' });
  const two = words('viene la poli', 0).concat(words(' a ver en el mapa', 3));
  assert.deepEqual(p.update({ words: two, heard: 4.4 }).done.map((x) => x.text), ['viene la poli']);
});

test('a comma is preferred to the middle of a phrase', () => {
  const m = new SL.MadeLines({ lang: 'es' });
  const r = m.update({ words: words('yo pensaba que me moría ahí mismo con el creeper, pero al final he podido abrir el inventario a tiempo y salvarme'), heard: 99, final: true });
  assert.equal(r.done[0].text, 'yo pensaba que me moría ahí mismo con el creeper,');
});

test('a stuck repeat is shortened', () => {
  const m = new SL.MadeLines({ lang: 'es' });
  const r = m.update({ words: words('cuidado ' + 'vente '.repeat(40) + 'ya', 0, 0.05), heard: 9, final: true });
  assert.equal(r.done.map((l) => l.text).join(' '), 'cuidado vente vente vente ya');
});

test('pieces of words are joined; Japanese lines are cut without spaces', () => {
  const m = new SL.MadeLines({ lang: 'es' });
  const r = m.update({ words: [['bien', 0, 0.2], ['venidos', 0.2, 0.5], [' ', 0.5, 0.5], ['¿', 0.5, 0.5], ['qué', 0.6, 0.7], ['?', 0.7, 0.7]], heard: 9, final: true });
  assert.equal(r.done[0].text, 'bienvenidos ¿qué?');
  const j = new SL.MadeLines({ lang: 'ja' });
  const ja = [...'今日はみんなでゲームをやります。よろしくお願いします。'].map((c, i) => [c, i * 0.1, i * 0.1 + 0.1]);
  assert.deepEqual(j.update({ words: ja, heard: 20 }).done.map((x) => x.text), ['今日はみんなでゲームをやります。', 'よろしくお願いします。']);
});

test('no line goes across a seek', () => {
  const m = new SL.MadeLines({ lang: 'es' });
  m.breakAt(0.6);
  const r = m.update({ words: words('hola chicos vamos allá'), heard: 9, final: true });
  assert.deepEqual(r.done.map((x) => x.text), ['hola chicos', 'vamos allá']);
});

test('drafts without times: lines are kept by their place, and get their exact times at the end', () => {
  const m = new SL.MadeLines({ lang: 'es', settle: 1 });
  const at = (text, t) => words(text, t - words(text).length * 0.4, 0.4); // first heard up to t
  const a = 'Bueno, pero es que también te digo una cosa.';
  let r = m.update({ words: at(a, 6), heard: 6.1, loose: true });
  assert.equal(r.done.length, 0);
  const w1 = at(a, 6);
  r = m.update({ words: w1.concat(at(' Me pones a mí', 8)), heard: 8, loose: true });
  assert.deepEqual(r.done.map((l) => l.text), [a]);
  assert.equal(r.open.text, 'Me pones a mí');
  const line = r.done[0];
  // The final version: “es que” became one word, every time is earlier, the rest goes on.
  const f = words('Bueno, pero esque también te digo una cosa. Me pones a mí al lado.', 1, 0.2);
  r = m.update({ words: f, heard: 9, final: true, loose: true });
  assert.deepEqual(r.done.map((l) => l.text), ['Me pones a mí al lado.']);
  assert.equal(r.moved[0], line);
  assert.equal(line.start, 1);
  assert.ok(Math.abs(line.end - 2.6) < 0.01, String(line.end));
  // The next stretch starts from nothing.
  r = m.update({ words: at('Cosa.', 12), heard: 12, final: true, loose: true });
  assert.deepEqual(r.done.map((l) => l.text), ['Cosa.']);
});

test('a Twitch playlist and the sound inside its older pieces', async () => {
  const { readFileSync } = await import('node:fs');
  const V = load('offscreen/twitch-vod.js').TwitchVod;
  const url = 'https://cdn.example/abc/audio_only/index-dvr.m3u8';
  assert.deepEqual(V.parse('#EXTM3U\n#EXT-X-MAP:URI="init-0.mp4"\n#EXTINF:10.000,\n0.mp4\n#EXTINF:2.5,\n1-muted.mp4\n#EXT-X-ENDLIST\n', url), [
    { url: 'https://cdn.example/abc/audio_only/0.mp4', t: 0, d: 10, map: 'https://cdn.example/abc/audio_only/init-0.mp4' },
    { url: 'https://cdn.example/abc/audio_only/1-muted.mp4', t: 10, d: 2.5, map: 'https://cdn.example/abc/audio_only/init-0.mp4' },
  ]);
  const ts = new Uint8Array(readFileSync(new URL('./fixtures/tone.ts', import.meta.url)));
  const aac = V.adts(ts);
  // ADTS frames end to end: every frame's length leads exactly to the next one.
  let o = 0;
  let frames = 0;
  while (o < aac.length) {
    assert.equal(aac[o], 0xff);
    assert.equal(aac[o + 1] & 0xf0, 0xf0);
    o += ((aac[o + 3] & 3) << 11) | (aac[o + 4] << 3) | (aac[o + 5] >> 5);
    frames++;
  }
  assert.equal(o, aac.length);
  assert.ok(frames >= 24, String(frames));
  assert.equal(V.adts(new Uint8Array(400)), null);
});

test('a video’s clock: pauses, jumps and speed', () => {
  globalThis.HTMLMediaElement = globalThis.HTMLMediaElement || class {};
  load('content/made.js');
  const c = new SL.MadeClock();
  c.mark(0, 100, 1);
  c.mark(5, 105, 1);
  assert.equal(c.marks.length, 1);
  c.mark(10, 300, 2); // jumped, and now at double speed
  assert.equal(c.video(4), 104);
  assert.equal(c.video(12), 304);
});
