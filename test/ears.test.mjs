// What listens to a video (src/offscreen): hints, going on with another engine when one goes away,
// the second pass and the voices. The engines themselves are played by small fakes.
import test from 'node:test';
import assert from 'node:assert/strict';
import { load } from './load.mjs';

const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const until = async (fn, ms = 2000) => {
  for (const end = Date.now() + ms; Date.now() < end; ) {
    const v = fn();
    if (v) return v;
    await wait(5);
  }
  assert.fail('never happened: ' + fn);
};

globalThis.chrome = Object.assign(globalThis.chrome || {}, { runtime: { id: 'x', getURL: (p) => 'chrome-extension://x/' + p, onConnect: { addListener() {} } } });
const SL = load('offscreen/hans.js', 'offscreen/ears-parts.js', 'offscreen/second.js', 'offscreen/voices.js', 'offscreen/ears.js');
const { Recent, handover, rank, hints } = SL.EarsParts;
const { judge, Stretches } = SL.Second;
const { Session, ENGINES, T, X, MacEngine } = SL.Ears;

const words = (text, t0 = 0, d = 0.3) => (text.match(/\s*\S+/g) || []).map((w, i) => [w, t0 + i * d, t0 + (i + 1) * d]);
const textOf = (ws) => ws.map((w) => w[0]).join('');
const RATE = 16000;
const loud = (sec, level = 3000) => Int16Array.from({ length: Math.round(sec * RATE) }, (_, i) => (i % 2 ? level : -level));
const b64 = (i16) => Buffer.from(i16.buffer, i16.byteOffset, i16.byteLength).toString('base64');

// ---------------------------------------------------------------- the parts
test('the last seconds of sound: a slice across pieces, what is too old is gone', () => {
  const r = new Recent(2);
  for (let i = 0; i < 10; i++) r.push(new Int16Array(RATE / 2).fill(i));
  assert.equal(r.now, 5);
  assert.ok(r.from >= 2.5 && r.from <= 3);
  const s = r.slice(3.9, 4.1);
  assert.equal(s.length, 3200);
  assert.deepEqual([s[0], s[3199]], [7, 8]);
  assert.equal(r.slice(0, 5).length, (5 - r.from) * RATE);
  assert.equal(r.slice(5, 9).length, 0);
});

test('a pause in speech is much quieter than what came before it', () => {
  const r = new Recent();
  for (let i = 0; i < 20; i++) r.push(loud(0.13));
  assert.equal(r.quiet(), false);
  for (let i = 0; i < 4; i++) r.push(loud(0.13, 60));
  assert.equal(r.quiet(), true);
});

test('handover: what was written is kept, the half-heard last word is heard again', () => {
  let h = handover({ draft: words('on va jouer une parti', 10), finalTo: 8, now: 11.8 });
  assert.equal(textOf(h.words), 'on va jouer une');
  assert.ok(Math.abs(h.from - 11.2) < 1e-9);
  // A finished sentence, or a last word that has been there for a while, stays whole.
  assert.equal(textOf(handover({ draft: words('on va jouer.', 10), now: 11 }).words), 'on va jouer.');
  h = handover({ draft: words('on va jouer', 10), now: 14 });
  assert.equal(textOf(h.words), 'on va jouer');
  assert.ok(Math.abs(h.from - 10.9) < 1e-9);
  // Nothing open: on from the last finished stretch, but no further back than the next one can go.
  assert.deepEqual(handover({ finalTo: 5, now: 9 }), { words: [], from: 5 });
  assert.deepEqual(handover({ finalTo: 5, now: 60, reach: 15 }), { words: [], from: 45 });
});

test('which engines, best first; only those that are ready when one takes over', () => {
  const mac = { ok: true, langs: ['fr', 'zh'] };
  assert.deepEqual(rank({ mac, ai: true, chrome: 'available' }, 'fr'), ['mac', 'ai', 'chrome']);
  assert.deepEqual(rank({ mac, ai: false, chrome: 'downloadable' }, 'pl'), ['chrome']);
  assert.deepEqual(rank({ mac: null, ai: false, chrome: 'downloadable' }, 'zh-TW', true), []);
  assert.deepEqual(rank({ mac, chrome: 'unavailable' }, 'zh-TW', true), ['mac']);
});

test('hints from a page are short texts, once each, 100 at most', () => {
  assert.deepEqual(hints([' Rocket League ', 'Rocket League', 3, null, '', 'x'.repeat(61), 'a\nb']), ['Rocket League', 'a b']);
  assert.equal(hints(Array.from({ length: 300 }, (_, i) => 'w' + i)).length, 100);
  assert.deepEqual(hints('no list'), []);
});

test('the AI model’s Chinese is made simplified for a learner of simplified Chinese only', () => {
  const w = [['按右鍵去尋找那個齒輪', 1, 2], ['看著。', 2, 3]];
  const s = SL.EarsParts.simplified;
  assert.deepEqual(s(w, 'zh-CN'), [['按右键去寻找那个齿轮', 1, 2], ['看着。', 2, 3]]);
  assert.equal(s(w, 'zh-TW'), w);
  assert.equal(s(w, 'ja'), w);
});

test('one full stop at the end is enough', () => {
  const end = (...w) => textOf(SL.EarsParts.oneStop(w.map((x, i) => [x, i, i + 1])));
  assert.equal(end('Ça va', '..'), 'Ça va.');
  assert.equal(end(' le bonnet', ' d’âne..'), ' le bonnet d’âne.');
  assert.equal(end('Et toi?.'), 'Et toi?');
  assert.equal(end('le Spanish,', '.'), 'le Spanish.');
  assert.equal(end('en fait...'), 'en fait...');
  assert.equal(end('en fait....'), 'en fait...');
  assert.equal(end('Non', '.'), 'Non.');
  assert.equal(end(), '');
});

// ---------------------------------------------------------------- the second pass
const live1 = words('salut tout le monde on va faire une partie de roquette ligue ce soir', 10);
test('a better version of a stretch is taken, on the same clock', () => {
  const r = judge({ live: live1, again: words('Salut tout le monde, on va faire une partie de Rocket League ce soir.', 10.1), lang: 'fr' });
  assert.equal(r.text, 'Salut tout le monde, on va faire une partie de Rocket League ce soir.');
  assert.equal(r.start, 10);
  assert.ok(Math.abs(r.end - live1.at(-1)[2]) < 1e-9);
  for (const [, a, b] of r.words) assert.ok(a >= r.start && b <= r.end + 0.01 && a <= b);
  assert.equal(textOf(r.words), r.text);
});

test('a good line is never replaced by nothing, another language, a loop or a guess', () => {
  const no = (again, lang = 'fr', live = live1) => judge({ live, again, lang }).no;
  assert.equal(no([]), 'empty');
  assert.equal(no(words('[music] ...', 10).map((w) => ['…', w[1], w[2]])), 'empty');
  assert.equal(no(words('привет всем сегодня мы сыграем одну игру вечером', 10)), 'language');
  assert.equal(no(words('Hi everyone, we are going to play a game of Rocket League tonight.', 10)), 'far');
  assert.equal(no(words('salut ' + 'tout '.repeat(12) + 'le monde', 10, 0.2)), 'loop');
  assert.equal(no(words('Merci d’avoir regardé cette vidéo !', 10)), 'far');
  assert.equal(no(words('Salut tout le monde on va faire une partie de roquette ligue ce soir.', 10)), undefined); // it had no marks at all
  assert.equal(no(words('salut, tout le monde, on va faire une partie.', 10), 'fr', words('Salut tout le monde on va faire une partie.', 10)), 'same');
  assert.equal(judge({ live: [], again: live1, lang: 'fr' }).no, 'empty');
});

test('a piece the second hearing left out stays; the neighbours’ words stay out', () => {
  const live = words('Alors là je vais essayer de passer derrière lui et de tirer dans le but.', 20);
  const again = words(' voilà', 19.3).concat(words(' Alors là, je vais essayer', 20), words(' et de tirer dans le but.', 23), words(' ensuite', 25));
  const r = judge({ live, again: again.map((w) => (/tirer/.test(w[0]) ? [' marquer', w[1], w[2]] : w)), lang: 'fr' });
  assert.equal(r.text, 'Alors là, je vais essayer de passer derrière lui et de marquer dans le but.');
});

test('the first words are believed only when the second hearing heard what came before them', () => {
  const live = words('Par contre je ferai un tour de table.', 15);
  const again = words('Prends-nous contre je ferai un tour de piste.', 15);
  assert.equal(judge({ live, again, lang: 'fr' }).text, 'Par contre je ferai un tour de piste.');
  const more = words('Ça marche.', 14.2).concat(words(' Pour contre je ferai un tour de piste.', 15));
  assert.equal(judge({ live, again: more, lang: 'fr' }).text, 'Pour contre je ferai un tour de piste.');
});

test('a name the page knows isn’t lost to the second hearing', () => {
  const live = words('Yo Rocket machin, c’est quoi ce pseudo', 5);
  const again = words('Yo, enquête machin, mais c’est quoi ce pseudo?', 5);
  assert.equal(judge({ live, again, lang: 'fr', hints: ['Rocket League'] }).text, 'Yo, Rocket machin, mais c’est quoi ce pseudo?');
  assert.match(judge({ live, again, lang: 'fr' }).text, /enquête/);
});

test('Chinese is compared sign by sign', () => {
  const live = [['我们', 0, 0.4], ['今天', 0.4, 0.8], ['玩', 0.8, 1], ['一个', 1, 1.4], ['新', 1.4, 1.6], ['有戏', 1.6, 2], ['。', 2, 2]];
  const again = [...'我们今天玩一个新游戏。'].map((c, i) => [c, i * 0.2, i * 0.2 + 0.2]);
  assert.equal(judge({ live, again, lang: 'zh' }).text, '我们今天玩一个新游戏。');
  assert.equal(judge({ live, again: words('We play a new game today', 0), lang: 'zh' }).no, 'language');
});

test('stretches: short ones are put together, long ones cut at a pause', () => {
  const s = new Stretches();
  assert.deepEqual(s.add(words('un deux trois', 0), 0), []);
  let out = s.add(words('quatre cinq six sept huit neuf dix onze douze treize quatorze quinze seize', 1.2, 0.4), 0);
  assert.equal(out.length, 1);
  assert.equal(out[0].start, 0);
  assert.equal(out[0].words.length, 16);
  s.add(words('a b c d', 10), 0);
  out = s.add(words('e f g h', 30), 0); // a long silence in between
  assert.equal(out.length, 1);
  assert.equal(out[0].words.length, 4);
  s.take();
  const long = words(Array(30).fill('mot').join(' '), 0, 0.4).concat(words(Array(30).fill('mot').join(' '), 13, 0.4));
  out = s.add(long, 0);
  assert.equal(out[0].end, 12);
  assert.equal(out.reduce((n, x) => n + x.words.length, 0), 60);
  for (const x of out) assert.ok(x.end - x.start <= 20);
});

test('the second pass: one at a time, the oldest dropped, off after two failures', async () => {
  const sent = [];
  let now = 30;
  let can = true;
  let fails = 0;
  const p = new SL.SecondPass({
    lang: 'fr',
    sound: (a, b) => new Int16Array(Math.round((b - a) * RATE)),
    now: () => now,
    can: async () => can,
    hear: async () => {
      if (fails) throw Object.assign(new Error('no'), { code: 'ai' });
      return words('Salut tout le monde, on va faire une partie de Rocket League ce soir.', 0.6);
    },
    post: (m) => sent.push(m),
  });
  try {
    p.add(live1.concat(words(' voilà', 14.2)), 0);
    can = false;
    await p.look();
    assert.equal(sent.length, 0);
    can = true;
    await p.look();
    assert.equal(sent.length, 1);
    assert.match(sent[0].text, /Rocket League/);
    assert.equal(sent[0].start, 10);
    for (let i = 0; i < 6; i++) p.add(words('un deux trois quatre cinq six sept huit neuf', 30 + i * 10, 0.7), 0);
    assert.equal(p.queue.length, 3);
    assert.equal(p.stats.dropped, 3);
    fails = 1;
    now = 95;
    p.rest = 0;
    await p.look();
    p.rest = 0;
    await p.look();
    assert.equal(p.off, true);
  } finally {
    p.stop();
  }
  const tw = new SL.SecondPass({ lang: 'zh-TW' });
  assert.equal(tw.off, true, 'the model writes simplified Chinese');
});

// ---------------------------------------------------------------- the voices
const voice = (k, noise = 0.15) => Float32Array.from({ length: 32 }, (_, i) => (Math.floor(i / 8) === k ? 1 : 0) + (Math.random() - 0.5) * 2 * noise);
test('voices: numbers in the order people speak, the same when they come back', () => {
  const b = new SL.VoiceBook();
  const got = new Map();
  let t = 0;
  const say = (k, n) => {
    for (let i = 0; i < n; i++, t++) for (const x of b.hear({ start: t, end: t + 1, e: voice(k) })) got.set(x.start, x.id);
  };
  say(0, 5);
  say(1, 5);
  say(0, 2);
  say(2, 4);
  say(1, 2);
  assert.deepEqual([...got].sort((a, b) => a[0] - b[0]).map((x) => x[1]).join(''), '000001111100222211');
  // One odd sound is not a new person.
  const before = b.voices.length;
  b.hear({ start: t, end: t + 1, e: voice(3) });
  assert.equal(b.voices.length, before);
  // A shout that sounds like someone else, between two pieces of the same voice, is the same voice.
  say(0, 3);
  const at = t;
  say(1, 1);
  say(0, 1);
  assert.equal(got.get(at), 0);
});

test('two voices that turn out to be one get the first one’s number, and the page is told', () => {
  const b = new SL.VoiceBook();
  const mk = (id, e) => b.voices.push({ id, sum: Float32Array.from(e), n: 1, c: Float32Array.from(e) });
  mk(0, [1, 0]);
  mk(1, [0.98, 0.2]);
  b.parts.push({ start: 3, end: 4, e: [1, 0], id: 1, sure: true });
  assert.deepEqual(b.hear({ start: 5, end: 6, e: [1, 0] }), [{ start: 5, end: 6, id: 0 }, { start: 3, end: 4, id: 0 }]);
  assert.equal(b.voices.length, 1);
});

test('only speech is listened to for its voice, and a failing model is simply off', async () => {
  const sent = [];
  let asked = 0;
  const v = new SL.Voices({ post: (m) => sent.push(m), listen: async () => (asked++, voice(0)) });
  for (let i = 0; i < 20; i++) v.sound(loud(0.5), i * 0.5);
  v.words(words('a b c d e f g h i j', 2, 0.3), 10, false); // words from 2 to 5
  await until(() => v.at > 6);
  assert.ok(asked >= 3 && asked <= 6, String(asked));
  assert.ok(sent.length && sent.every((m) => m.id === 0 && m.end > 2 && m.start < 5.3), JSON.stringify(sent));
  const w = new SL.Voices({ post: () => assert.fail(), listen: () => Promise.reject(new Error('no')) });
  for (let i = 0; i < 20; i++) w.sound(loud(0.5), i * 0.5);
  w.words(words('a b c d e f g h i j', 2, 0.3), 10, false);
  await until(() => w.off);
});

// ---------------------------------------------------------------- one engine after another
Object.assign(T, { back: 60, wait: 20, give: 400, pause: 200, drain: 100, ping: 30, ready: 300 });
X.onMac = () => true;

function setup() {
  const here = { mac: { ok: true, langs: ['fr'] }, ai: false, chrome: 'available' };
  const engines = [];
  for (const name of ['mac', 'chrome', 'ai']) {
    ENGINES[name] = class {
      constructor(o) {
        Object.assign(this, o, { name, got: 0, settle: 1 });
        this.hinted = [o.hints];
        delete this.hints;
        engines.push(this);
      }
      async start() {
        if (name === 'mac' && !here.mac) throw Object.assign(new Error('closed'), { code: 'mac' });
      }
      push(p) {
        this.got += p.length / RATE;
      }
      hints(h) {
        this.hinted.push(h);
      }
      drain() {
        this.drained = true;
        this.emit({ type: 'text', words: words('fin', this.got - 0.5), final: true, heard: this.got });
      }
      finish() {}
      stop() {
        this.stopped = true;
      }
    };
  }
  X.look = async (lang, mac = true) => ({ ...here, mac: mac ? here.mac : null });
  X.hello = async () => here.mac;
  X.macKnew = () => false;
  const sent = [];
  const s = new Session({ postMessage: (m) => sent.push(m) });
  const pcm = (sec, level) => {
    for (let i = 0; i < sec * 10; i++) s.pcm(b64(loud(0.1, level)));
  };
  const state = () => sent.filter((m) => m.type === 'state').at(-1);
  return { here, engines, sent, s, pcm, state };
}

test('the app closes in the middle: Chrome goes on from there, and the app takes over again at a pause', async () => {
  const { here, engines, sent, s, pcm, state } = setup();
  await s.start({ lang: 'fr', engine: 'auto', hints: ['Rocket League'] });
  const mac = engines[0];
  assert.equal(state().engine, 'mac');
  assert.deepEqual(mac.hinted, [['Rocket League']]);
  s.expect(['mawkzy_']);
  assert.deepEqual(mac.hinted[1], ['mawkzy_']);
  pcm(10);
  assert.ok(Math.abs(mac.got - 10) < 0.01);
  mac.emit({ type: 'text', words: words('salut tout le monde.', 5), final: true, loose: true });
  mac.emit({ type: 'text', words: words('on va jouer une', 8.4), final: false, loose: true });
  here.mac = null;
  mac.emit({ type: 'error', code: 'mac', message: 'The Subling app closed.' });
  pcm(0.5); // the sound goes on meanwhile
  await until(() => state().engine === 'chrome');
  const c = engines.find((e) => e.name === 'chrome');
  assert.equal(state().switched, 'mac');
  assert.equal(mac.stopped, true);
  assert.deepEqual(c.hinted, [['mawkzy_']]);
  // What the app wrote last is finished for the page; the next engine hears its last word again.
  const fin = sent.filter((m) => m.type === 'text').at(-1);
  assert.equal(fin.final, true);
  assert.equal(textOf(fin.words), 'on va jouer');
  assert.ok(Math.abs(c.at - 9.3) < 0.01, String(c.at));
  assert.ok(Math.abs(c.got - (10.5 - 9.3)) < 0.01, 'the sound heard meanwhile');
  // Its times are put on the page's clock.
  c.emit({ type: 'text', words: words('une partie', 0), final: false, heard: 1 });
  assert.ok(Math.abs(sent.at(-1).words[0][1] - 9.3) < 0.01);
  assert.ok(!sent.some((m) => m.type === 'error'));
  // It opens again.
  here.mac = { ok: true, langs: ['fr'] };
  s.trouble = {};
  pcm(3);
  pcm(0.6, 20);
  await until(() => state().engine === 'mac', 4000);
  assert.equal(state().switched, undefined);
  assert.equal(c.drained, true);
  assert.equal(c.stopped, true);
  const again = engines.filter((e) => e.name === 'mac').at(-1);
  assert.ok(again.got > 0.1 && again.got < 1, 'it starts at the pause');
  const was = again.got;
  pcm(1);
  assert.ok(Math.abs(again.got - was - 1) < 0.01);
  s.stop();
});

test('picked the app, and nothing else can listen: wait for it, then start by itself', async () => {
  const { here, engines, sent, s, state } = setup();
  Object.assign(here, { mac: null, chrome: 'downloadable' });
  s.start({ lang: 'fr', engine: 'mac' });
  await until(() => sent.some((m) => m.phase === 'waiting'));
  assert.equal(state().code, 'mac');
  assert.ok(!sent.some((m) => m.type === 'error'));
  here.mac = { ok: true, langs: ['fr'] };
  await until(() => state().phase === 'listening');
  assert.equal(engines.at(-1).name, 'mac');
  s.stop();
  // It never opens: said after a while.
  const b = setup();
  Object.assign(b.here, { mac: null, chrome: 'downloadable' });
  b.s.start({ lang: 'fr', engine: 'mac' });
  await until(() => b.sent.some((m) => m.type === 'error'));
  assert.equal(b.sent.at(-1).code, 'mac');
});

test('picked the app, closed, and Chrome is ready: Chrome, and it says so', async () => {
  const { here, s, state } = setup();
  here.mac = null;
  await s.start({ lang: 'fr', engine: 'mac' });
  assert.deepEqual([state().phase, state().engine, state().switched], ['listening', 'chrome', 'mac']);
  s.stop();
});

test('nothing at all, and an engine picked by hand that fails: an error, once', async () => {
  const a = setup();
  Object.assign(a.here, { mac: null, chrome: 'unavailable' });
  await a.s.start({ lang: 'fr', engine: 'auto' });
  assert.deepEqual(a.sent.filter((m) => m.type === 'error').map((m) => m.code), ['setup']);
  const b = setup();
  await b.s.start({ lang: 'fr', engine: 'chrome' });
  b.engines[0].emit({ type: 'error', code: 'network', message: 'x' });
  await until(() => b.sent.some((m) => m.type === 'error'));
  assert.equal(b.sent.filter((m) => m.type === 'error').length, 1);
  assert.equal(b.engines.length, 1);
});

test('the computer knew the app before: it is worth waiting for, whatever is picked', async () => {
  const { here, s, state, sent } = setup();
  Object.assign(here, { mac: null, chrome: 'unavailable' });
  X.macKnew = () => true;
  s.start({ lang: 'fr', engine: 'auto' });
  await until(() => sent.some((m) => m.phase === 'waiting'));
  assert.equal(state().code, 'mac');
  s.stop();
});

test('an engine that keeps failing isn’t started over and over', async () => {
  const { here, engines, sent, s } = setup();
  here.chrome = 'unavailable';
  await s.start({ lang: 'fr', engine: 'auto' });
  engines[0].emit({ type: 'error', code: 'failed', message: 'x' });
  await until(() => engines.length === 2);
  await until(() => engines[1].up);
  engines[1].emit({ type: 'error', code: 'failed', message: 'x' });
  await until(() => sent.some((m) => m.type === 'error'));
  assert.equal(engines.length, 2);
});

test('a past broadcast goes on ahead with the AI model, after the last finished words', async () => {
  const { here, engines, sent, s, state } = setup();
  here.ai = true;
  const segments = Array.from({ length: 30 }, (_, i) => ({ t: i * 10, d: 10 }));
  SL.TwitchVod = { open: async (id) => ({ id, segments, pcm: async () => new Int16Array(10 * RATE) }) };
  await s.start({ lang: 'fr', engine: 'auto', vod: { id: '12345678', at: 40 } });
  const mac = engines[0];
  assert.equal(state().ahead, true);
  await until(() => mac.got > 60);
  mac.emit({ type: 'text', words: words('un deux trois', 11), final: true, to: 25 });
  here.mac = null;
  mac.emit({ type: 'error', code: 'mac', message: 'closed' });
  await until(() => state().engine === 'ai');
  assert.deepEqual([state().ahead, state().switched], [true, 'mac']);
  const n = engines.at(-1);
  await until(() => n.got > 0);
  n.emit({ type: 'text', words: words('quatre', 2), final: true, to: 10 });
  assert.equal(sent.at(-1).words[0][1], 52, 'from the piece that holds the last finished word');
  s.stop();
});

test('a past broadcast with lines ahead: Chrome starts only when they run out, or the app is back first', async () => {
  const vod = () => {
    const segments = Array.from({ length: 30 }, (_, i) => ({ t: i * 10, d: 10 }));
    SL.TwitchVod = { open: async (id) => ({ id, segments, pcm: async () => new Int16Array(10 * RATE) }) };
  };
  for (const back of [false, true]) {
    const { here, engines, sent, s, state } = setup();
    vod();
    await s.start({ lang: 'fr', engine: 'auto', vod: { id: '12345678', at: 40 } });
    const mac = engines[0];
    await until(() => mac.got > 60);
    mac.emit({ type: 'text', words: words('un deux trois', 41), final: true, to: 50 });
    const app = here.mac;
    here.mac = null;
    mac.emit({ type: 'error', code: 'mac', message: 'closed' });
    await wait(60);
    assert.equal(engines.length, 1, 'nothing new while there are lines to show');
    if (back) here.mac = app;
    else s.where(79);
    await until(() => engines.length > 1);
    assert.equal(engines[1].name, back ? 'mac' : 'chrome');
    await until(() => state().ahead === back && state().phase === 'listening');
    assert.equal(sent.some((m) => m.switched), !back);
    s.stop();
  }
});

// ---------------------------------------------------------------- the app's protocol, with a fake socket
test('the app: hints at the start and later, and a silent one is noticed', async () => {
  const sockets = [];
  const real = globalThis.WebSocket;
  globalThis.WebSocket = class {
    constructor() {
      this.readyState = 1;
      this.sent = [];
      sockets.push(this);
      setTimeout(() => this.onopen && this.onopen());
    }
    send(m) {
      this.sent.push(m);
      if (this.deaf || typeof m !== 'string') return;
      const t = JSON.parse(m).type;
      if (t === 'start') setTimeout(() => this.onmessage({ data: '{"type":"ready"}' }));
      if (t === 'hello') setTimeout(() => this.onmessage({ data: '{"type":"hello","ok":true}' }));
    }
    close() {
      this.readyState = 3;
    }
  };
  try {
    const got = [];
    const m = new MacEngine({ lang: 'fr', live: true, hints: ['Valorant'], emit: (x) => got.push(x) });
    await m.start();
    const ws = sockets[0];
    assert.deepEqual(JSON.parse(ws.sent[0]), { type: 'start', lang: 'fr', live: true, hints: ['Valorant'] });
    m.hints(['Rocket League']);
    assert.deepEqual(JSON.parse(ws.sent.at(-1)), { type: 'hints', hints: ['Rocket League'] });
    await wait(T.ping * 6);
    assert.deepEqual(got, [], 'it answers: all is well');
    ws.deaf = true;
    await until(() => got.length);
    assert.deepEqual([got[0].type, got[0].code], ['error', 'mac']);
    await wait(T.ping * 3);
    assert.equal(got.length, 1);
    // One that takes the connection but never gets ready.
    const n = new MacEngine({ lang: 'fr', live: true, emit() {} });
    const start = n.start();
    sockets[1].deaf = true;
    await assert.rejects(start, { code: 'mac' });
  } finally {
    globalThis.WebSocket = real;
  }
});

// ---------------------------------------------------------------- pairing with the app (EarsPairing.swift)
test('the app: pairs once, sends its key after, and says what to do when pairing is closed', async () => {
  const store = new Map();
  const realLS = Object.getOwnPropertyDescriptor(globalThis, 'localStorage');
  Object.defineProperty(globalThis, 'localStorage', {
    configurable: true,
    value: { getItem: (k) => (store.has(k) ? store.get(k) : null), setItem: (k, v) => store.set(k, String(v)), removeItem: (k) => store.delete(k) },
  });
  const sockets = [];
  let app = { keys: [], open: true }; // what the fake app knows
  const real = globalThis.WebSocket;
  globalThis.WebSocket = class {
    constructor() {
      this.readyState = 1;
      this.sent = [];
      sockets.push(this);
      setTimeout(() => this.onopen && this.onopen());
    }
    send(raw) {
      this.sent.push(raw);
      if (typeof raw !== 'string') return;
      const m = JSON.parse(raw);
      const reply = (x) => setTimeout(() => this.onmessage({ data: JSON.stringify(x) }));
      if (m.type === 'hello') {
        let paired = app.keys.includes(m.token);
        const out = { type: 'hello', ok: true, langs: ['fr'], features: ['hints', 'pair'] };
        if (!paired && m.pair && app.open) {
          const t = 'key' + (app.keys.length + 1);
          app.keys.push(t);
          app.open = false;
          out.token = t;
          paired = true;
        } else if (!paired && m.pair) out.pairing = 'closed';
        reply(Object.assign(out, { paired }));
      }
      if (m.type === 'start') reply(app.keys.length && !app.keys.includes(m.token) ? { type: 'error', code: 'pair', message: 'x' } : { type: 'ready' });
    }
    close() {
      this.readyState = 3;
    }
  };
  try {
    // First time: asks to pair, keeps the key, and sends it from then on.
    const h = await MacEngine.hello();
    assert.equal(h.paired, true);
    assert.deepEqual(JSON.parse(sockets[0].sent[0]), { type: 'hello', pair: true });
    assert.equal(store.get('ears.token'), 'key1');
    await MacEngine.hello();
    assert.deepEqual(JSON.parse(sockets[1].sent[0]), { type: 'hello', token: 'key1' });
    const m = new MacEngine({ lang: 'fr', live: true, emit() {} });
    await m.start();
    assert.equal(JSON.parse(sockets[2].sent[0]).token, 'key1');
    m.stop();

    // The app forgot this browser and pairing is closed: the key goes, and start says how to pair.
    app = { keys: ['other'], open: false };
    const c = await MacEngine.hello();
    assert.equal(c.pairing, 'closed');
    assert.equal(store.has('ears.token'), false);
    const got = [];
    const n = new MacEngine({ lang: 'fr', live: true, emit: (x) => got.push(x) });
    await assert.rejects(n.start(), (e) => e.code === 'pair' && /Pair a Browser/.test(e.message));

    // An app from before pairing: answers without "paired", and nothing is kept.
    app = { keys: [], open: false };
    const old = await MacEngine.hello();
    assert.equal(old.paired, false);
    assert.equal(store.has('ears.token'), false);
  } finally {
    globalThis.WebSocket = real;
    if (realLS) Object.defineProperty(globalThis, 'localStorage', realLS);
    else delete globalThis.localStorage;
  }
});

test('a session: not paired or fallen behind is said as a note, and another engine goes on', async () => {
  const sent = [];
  const s = new Session({ postMessage: (m) => sent.push(m) });
  const keep = { look: X.look };
  const engines = [];
  const realMac = ENGINES.mac;
  const realChrome = ENGINES.chrome;
  ENGINES.mac = class {
    constructor(o) {
      Object.assign(this, o);
      engines.push('mac');
    }
    start() {
      return Promise.reject(Object.assign(new Error('pair me'), { code: 'pair' }));
    }
    stop() {}
    push() {}
  };
  ENGINES.chrome = class {
    constructor(o) {
      Object.assign(this, o);
      this.settle = 1;
      engines.push('chrome');
    }
    start() {
      return Promise.resolve();
    }
    stop() {}
    push() {}
  };
  X.look = async () => ({ mac: { ok: true, langs: ['fr'] }, ai: false, chrome: 'available' });
  try {
    s.start({ lang: 'fr', engine: 'auto' });
    await until(() => engines.includes('chrome') && sent.some((m) => m.type === 'state' && m.phase === 'listening'));
    const note = sent.find((m) => m.type === 'note');
    assert.deepEqual([note.code, note.message], ['pair', 'pair me']);
    assert.ok(!sent.some((m) => m.type === 'error'));
  } finally {
    s.stop();
    ENGINES.mac = realMac;
    ENGINES.chrome = realChrome;
    X.look = keep.look;
  }
});
