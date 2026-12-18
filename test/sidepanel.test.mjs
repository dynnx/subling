import test from 'node:test';
import assert from 'node:assert/strict';
import { load } from './load.mjs';

const SL = load('sidepanel/lines.js');
const L = SL.SideLines;
const cue = (start, end, text) => ({ start, end, text });

test('beside the page: lines from the page are cleaned and put in order', () => {
  const got = L.clean([[5, 7, 'Dos'], [1, 3, '<i>Uno</i>\n y medio'], ['x', 2, 'bad'], [2, 1, 'no end'], [9, 10, '   '], 'junk', null]);
  assert.deepEqual(got, [cue(1, 3, 'Uno y medio'), cue(2, 4, 'no end'), cue(5, 7, 'Dos')]);
  assert.deepEqual(L.clean(null), []);
});

test('beside the page: the line being said is the last one started', () => {
  const c = [cue(1, 3, 'a'), cue(4, 6, 'b'), cue(10, 12, 'c')];
  assert.equal(L.activeIndex(c, 0), -1);
  assert.equal(L.activeIndex(c, 1), 0);
  assert.equal(L.activeIndex(c, 5), 1);
  assert.equal(L.activeIndex(c, 8), 1, 'between lines, the last one stays');
  assert.equal(L.activeIndex(c, 99), 2);
  assert.equal(L.activeIndex([], 3), -1);
});

test('beside the page: a translation line goes to the line it overlaps most', () => {
  const c = [cue(0, 2, 'Hola.'), cue(2, 6, 'Me llamo Ana y vivo aquí.'), cue(8, 9, 'Sí.')];
  const tr = [cue(0.1, 2.1, 'Hi.'), cue(2, 4, 'My name is Ana'), cue(4, 6, 'and I live here.'), cue(20, 21, 'Later.')];
  assert.deepEqual(L.pair(c, tr), ['Hi.', 'My name is Ana and I live here.', '']);
  assert.deepEqual(L.pair(c, []), ['', '', '']);
  assert.deepEqual(L.pair([], tr), []);
});

test('beside the page: search ignores case and accents and looks in translations too', () => {
  const c = [cue(0, 1, 'Vivo aquí'), cue(1, 2, 'El perro'), cue(2, 3, 'Nada')];
  assert.equal(L.search(c, [], '  '), null);
  assert.deepEqual(L.search(c, [], 'AQUI'), [0]);
  assert.deepEqual(L.search(c, ['', 'The dog', ''], 'dog'), [1]);
  assert.deepEqual(L.search(c, [], 'zzz'), []);
});

test('beside the page: reading the page needs nothing but the player\'s own tracks', () => {
  const before = globalThis.SL;
  try {
    globalThis.SL = undefined;
    assert.equal(L.readFromPage(['a']), null);
    const tracks = new Map([['a', { lang: 'es', label: 'Español', cues: [{ start: 1, end: 2, text: 'Hola', extra: 1 }] }]]);
    globalThis.SL = { Tracks: { get: (id) => tracks.get(id) } };
    assert.deepEqual(L.readFromPage(['a', 'missing']), { a: { lang: 'es', label: 'Español', live: false, cues: [[1, 2, 'Hola']] } });
    // It runs in the tab on its own, so it must not use anything from this file.
    assert.doesNotMatch(String(L.readFromPage), /\b(clean|pair|search|activeIndex|SideLines)\b/);
  } finally {
    globalThis.SL = before;
  }
});
