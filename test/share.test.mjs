import test from 'node:test';
import assert from 'node:assert/strict';
import { load } from './load.mjs';

globalThis.chrome = globalThis.chrome || { storage: { sync: { get: async () => ({}), set: async () => {} }, onChanged: { addListener() {} } } };
const SL = load('shared/langs.js', 'shared/settings.js', 'shared/share.js');
const S = SL.share;

test('a shared word list holds only the words, once each', () => {
  const d = S.makeWords('es', ['casa', 'Casa', ' perro ', '', 42, 'x'.repeat(500)], 'Food');
  assert.equal(d.format, 'subling-share');
  assert.equal(d.kind, 'words');
  assert.equal(d.lang, 'es');
  assert.equal(d.title, 'Food');
  assert.deepEqual(d.items.slice(0, 2), ['casa', 'perro']);
  assert.equal(d.items[2].length, 100);
  assert.deepEqual(Object.keys(d).sort(), ['format', 'items', 'kind', 'lang', 'made', 'title', 'version']);
  assert.throws(() => S.makeWords('es', []), /no words/);
  assert.throws(() => S.makeWords('', ['a']), /language/);
});

test('a shared deck carries card text only: no schedule, notes, pictures or other languages', () => {
  const cards = [
    { id: 'a', lang: 'es', word: 'perro', sentence: 'El perro come.', wordTranslation: 'dog', notes: 'mine', srs: { due: 1 }, media: { image: true }, url: 'https://youtube.com/watch?v=x', time: 12.345, suspended: true },
    { id: 'b', lang: 'fr', word: 'chien' },
    { id: 'c', lang: 'es', sentence: 'Hola.', url: 'javascript:alert(1)', time: 3 },
  ];
  const d = S.makeDeck('es', cards);
  assert.equal(d.items.length, 2);
  assert.deepEqual(d.items[0], { word: 'perro', sentence: 'El perro come.', wordTranslation: 'dog', url: 'https://youtube.com/watch?v=x', time: 12.35 });
  assert.deepEqual(d.items[1], { sentence: 'Hola.' });
});

test('reading a shared list checks everything and cuts it to size', () => {
  const back = S.parse(JSON.stringify(S.makeWords('ja', ['猫', '犬'])));
  assert.equal(back.kind, 'words');
  assert.deepEqual(back.items, ['猫', '犬']);
  const deck = S.parse({ format: 'subling-share', version: 1, kind: 'deck', lang: 'es', items: [{ word: 'a', srs: { due: 0 }, notes: 'x', url: 'http://plain.example' }, 'junk', null, []] });
  assert.deepEqual(deck.items, [{ word: 'a' }]);
  assert.throws(() => S.parse('not json'), /isn’t a Subling shared list/);
  assert.throws(() => S.parse({ format: 'subling-sync', items: [] }), /isn’t a Subling shared list/);
  assert.throws(() => S.parse({ format: 'subling-share', version: 9, kind: 'words', lang: 'es', items: ['a'] }), /newer Subling/);
  assert.throws(() => S.parse({ format: 'subling-share', version: 1, kind: 'script', lang: 'es', items: ['a'] }), /damaged/);
  assert.throws(() => S.parse({ format: 'subling-share', version: 1, kind: 'words', lang: '<b>', items: ['a'] }), /damaged/);
});

test('a shared link gives its gist id, and nothing else is taken for one', () => {
  const id = 'aa11bb22cc33dd44ee55ff6677889900';
  assert.equal(S.gistId(id), id);
  assert.equal(S.gistId(`https://gist.github.com/someone/${id}`), id);
  assert.equal(S.gistId(`https://gist.github.com/${id}`), id);
  assert.equal(S.gistId(`https://api.github.com/gists/${id}`), id);
  assert.equal(S.gistId(`http://gist.github.com/someone/${id}`), '');
  assert.equal(S.gistId(`https://evil.example/${id}`), '');
  assert.equal(S.gistId('https://gist.github.com/someone/not-an-id'), '');
  assert.equal(S.gistId(''), '');
});
