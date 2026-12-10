import test, { mock } from 'node:test';
import assert from 'node:assert/strict';
import { load } from './load.mjs';

// core.js expects a browser; give it the little it touches, with storage kept in memory.
const local = { 'w:es': { perro: 1 } };
const changed = [];
globalThis.chrome = {
  runtime: { id: 'test' },
  i18n: null,
  storage: {
    local: { get: async (k) => (typeof k === 'string' ? { [k]: local[k] } : Object.fromEntries([].concat(k).map((x) => [x, local[x]]))) },
    sync: { get: async () => ({}) },
    onChanged: { addListener: (fn) => changed.push(fn) },
  },
};
globalThis.window = globalThis.window || globalThis;
globalThis.addEventListener = globalThis.addEventListener || (() => {});
globalThis.removeEventListener = globalThis.removeEventListener || (() => {});
globalThis.location = globalThis.location || new URL('https://example.com/');
globalThis.document = globalThis.document || { addEventListener() {}, documentElement: {}, createElement: () => ({ style: {} }) };
const SL = load('shared/langs.js', 'shared/settings.js', 'content/core.js', 'content/player.js');
const settings = (s) => changed.forEach((fn) => fn({ settings: { newValue: s } }, 'sync'));
const tick = () => new Promise((r) => setImmediate(r));

test('word level: common words count as known; when they do not come, they are asked for again', async () => {
  mock.timers.enable({ apis: ['setTimeout'] });
  try {
    const W = SL.Words;
    let answer = null; // null: the background is not there
    let asked = 0;
    SL.send = async (type, m) => {
      if (type !== 'words.top') return null;
      asked++;
      if (!answer) throw new Error('Subling was updated. Reload this page.');
      return { words: answer.slice(0, m.n) };
    };
    settings({ targetLang: 'es', knownLevel: { es: 1 } });
    await W.use('es');
    await tick();
    assert.equal(asked, 1);
    assert.equal(W.status('de'), W.NEW, 'nothing came yet');
    // The background answers now: the next try picks the words up by itself.
    answer = Array.from({ length: 300 }, (_, i) => (i ? 'w' + i : 'de'));
    mock.timers.tick(5000);
    await tick();
    await tick();
    assert.equal(asked, 2);
    assert.equal(W.status('de'), W.KNOWN, 'the most common words count as known');
    assert.equal(W.status('perro'), W.LEARNING, 'a word with its own status keeps it');
    // Level off, then on again: the answer is kept, not asked for again.
    settings({ targetLang: 'es', knownLevel: {} });
    assert.equal(W.status('de'), W.NEW);
    settings({ targetLang: 'es', knownLevel: { es: 1 } });
    await tick();
    assert.equal(W.status('de'), W.KNOWN);
    assert.equal(asked, 2);
  } finally {
    mock.timers.reset();
  }
});

test('word level: a language with no list is asked for three more times at most', async () => {
  mock.timers.enable({ apis: ['setTimeout'] });
  try {
    const W = SL.Words;
    let asked = 0;
    SL.send = async (type) => (type === 'words.top' && asked++, { words: [] });
    local['w:fr'] = {};
    settings({ targetLang: 'fr', knownLevel: { fr: 2 } });
    await W.use('fr');
    await tick();
    for (let i = 0; i < 6; i++) {
      mock.timers.tick(200000);
      await tick();
      await tick();
    }
    assert.equal(asked, 4);
    assert.equal(W.status('le'), W.NEW);
  } finally {
    mock.timers.reset();
  }
});

test('the overlay goes inside the element in fullscreen, through players kept in shadow roots', () => {
  const html = { tagName: 'HTML' };
  const doc = (fs) => ({ documentElement: html, fullscreenElement: fs });
  assert.equal(SL.hostParent(doc(null)), html, 'not in fullscreen: the page');
  const div = { tagName: 'DIV', shadowRoot: null };
  assert.equal(SL.hostParent(doc(div)), div);
  assert.equal(SL.hostParent(doc({ tagName: 'VIDEO', shadowRoot: null })), html, 'a video alone in fullscreen shows nothing over it');
  // <x-player> in fullscreen, its own box inside its shadow root.
  const box = { tagName: 'DIV', shadowRoot: null };
  const player = { tagName: 'X-PLAYER', shadowRoot: { fullscreenElement: box } };
  assert.equal(SL.hostParent(doc(player)), box);
  // The custom element itself in fullscreen: into its shadow root, where it shows.
  const root = { fullscreenElement: null };
  const el = { tagName: 'X-VIDEO', shadowRoot: root };
  assert.equal(SL.hostParent(doc(el)), root);
  // Old WebKit names.
  assert.equal(SL.hostParent({ documentElement: html, webkitFullscreenElement: div }), div);
});

// A Player's play-mode check with only what it reads: a video, the time and the lines.
function modePlayer(cues) {
  const pl = Object.create(SL.Player.prototype);
  Object.assign(pl, { video: { paused: false, seeking: false, currentTime: 0, playbackRate: 1 }, lastAutoPause: -1, lastBefore: -1, apPrev: null, stops: [] });
  pl.primary = () => ({ cues });
  pl.cueCounts = () => true;
  pl.autoPause = (i, kind) => pl.stops.push(kind + i);
  return pl;
}

test('play modes: a seek that lands between two checks is no line ending (Netflix seeks a moment after it is asked)', () => {
  SL.S = Object.assign({}, SL.DEFAULTS, { playMode: 'hybrid', subtitleDelay: 0 });
  const cues = [{ start: 0.2, end: 2.8, text: 'a' }, { start: 3, end: 5.5, text: 'b' }];
  const pl = modePlayer(cues);
  const at = (t, seeking) => {
    pl.video.currentTime = t;
    pl.video.seeking = !!seeking;
    pl.modeCheck();
  };
  at(2.3);
  at(2.35);
  at(2.95, true); // the next-line key: Netflix's seek lands now
  at(3.0);
  assert.deepEqual(pl.stops, [], 'no stop for the line jumped past');
  for (let t = 3.05; t < 5.6; t += 0.05) at(t);
  assert.deepEqual(pl.stops, ['after1'], 'the next line still stops at its end');
});
