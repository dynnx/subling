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
const SL = load('shared/langs.js', 'shared/settings.js', 'content/core.js');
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

