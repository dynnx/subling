import test from 'node:test';
import assert from 'node:assert/strict';
import { load } from './load.mjs';
const SL = load('shared/langs.js', 'shared/settings.js', 'content/tokenize.js');

const words = (t, l) => SL.tokenize(t, l).filter((x) => x.w).map((x) => x.t);

test('Spanish: punctuation dropped, words kept, keys lower-cased', () => {
  const toks = SL.tokenize('¡Hola, Señor García! ¿Qué tal?', 'es');
  assert.deepEqual(toks.filter((t) => t.w).map((t) => t.k), ['hola', 'señor', 'garcía', 'qué', 'tal']);
  // offsets point into the original string
  for (const t of toks) assert.equal('¡Hola, Señor García! ¿Qué tal?'.slice(t.i, t.i + t.t.length), t.t);
});

test('English contractions and hyphens stay whole', () => {
  assert.deepEqual(words("Don't re-enter the well-known room", 'en'), ["Don't", 're-enter', 'the', 'well-known', 'room']);
});

test('French elision splits like a dictionary would', () => {
  const w = words("L'homme qu'il a vu", 'fr');
  assert.ok(w.includes('homme'));
});

test('Japanese is segmented without spaces', () => {
  const w = words('私は毎日日本語を勉強しています。', 'ja');
  assert.ok(w.length >= 5, w.join('|'));
  assert.ok(w.includes('日本語') || w.includes('日本'), w.join('|'));
});

test('Chinese is segmented', () => {
  const w = words('我们今天去图书馆学习中文。', 'zh-CN');
  assert.ok(w.length >= 4, w.join('|'));
});

test('Thai is segmented', () => {
  const w = words('ฉันชอบกินข้าวผัด', 'th');
  assert.ok(w.length >= 3, w.join('|'));
});

test('numbers are not words', () => {
  assert.deepEqual(words('Tengo 25 años', 'es'), ['Tengo', 'años']);
});

test('wordAt and sentenceAt', () => {
  const text = 'Primera frase. La segunda frase tiene palabras.';
  const hit = SL.wordAt(text, text.indexOf('segunda') + 2, 'es');
  assert.equal(hit.token.t, 'segunda');
  assert.equal(SL.sentenceAt(text, text.indexOf('palabras'), 'es').text, 'La segunda frase tiene palabras.');
  assert.equal(SL.wordAt(text, text.indexOf('.'), 'es'), null);
});

test('language helpers', () => {
  assert.equal(SL.normLang('pt-BR'), 'pt');
  assert.equal(SL.normLang('zh-Hant'), 'zh-TW');
  assert.equal(SL.normLang('zh-Hans-CN'), 'zh-CN');
  assert.equal(SL.normLang('iw'), 'he');
  assert.equal(SL.normLang('jpn'), 'ja');
  assert.ok(SL.sameLang('es-419', 'es'));
  assert.ok(!SL.sameLang('es', 'en'));
  assert.equal(SL.wiktionaryKey('zh-TW'), 'zh');
  assert.equal(SL.langInfo('ar').rtl, true);
  assert.ok(SL.LANGS.length > 100);
});

test('normWord', () => {
  assert.equal(SL.normWord('¡Hola!', 'es'), 'hola');
  assert.equal(SL.normWord('İstanbul', 'tr'), 'istanbul');
  assert.equal(SL.normWord('«Слово»', 'ru'), 'слово');
});
