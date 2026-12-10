import test from 'node:test';
import assert from 'node:assert/strict';
import { load } from './load.mjs';
const SL = load('content/kana.js');

test('romaji to hiragana', () => {
  const cases = { Haba: 'はば', Taberu: 'たべる', 'Tōkyō': 'とうきょう', 'Gakkō': 'がっこう', Shinbun: 'しんぶん', Kitte: 'きって', Matcha: 'まっちゃ', "Ren'ai": 'れんあい', Kyō: 'きょう', Jidōsha: 'じどうしゃ' };
  for (const [r, h] of Object.entries(cases)) assert.equal(SL.kana.toHiragana(r), h, r);
  assert.equal(SL.kana.toHiragana('xyz q'), null);
});

test('ruby keeps okurigana and prefixes outside', () => {
  assert.deepEqual(SL.kana.rubyParts('食べる', 'たべる'), [{ t: '食', r: 'た' }, { t: 'べる', r: '' }]);
  assert.deepEqual(SL.kana.rubyParts('お茶', 'おちゃ'), [{ t: 'お', r: '' }, { t: '茶', r: 'ちゃ' }]);
  assert.deepEqual(SL.kana.rubyParts('ひらがな', 'ひらがな'), [{ t: 'ひらがな', r: '' }]);
});

test('kana readings from a dictionary pass through as hiragana', () => {
  assert.equal(SL.kana.toHiragana('たべました'), 'たべました');
  assert.equal(SL.kana.toHiragana('タベル'), 'たべる');
  assert.equal(SL.kana.toHiragana(''), '');
});

test('ō at the start of words led by 大 多 通 遠 氷 … is おお', () => {
  assert.equal(SL.kana.toHiragana('Ōkī', '大きい'), 'おおきい');
  assert.equal(SL.kana.toHiragana('Tōru', '通る'), 'とおる');
  assert.equal(SL.kana.toHiragana('Kōri', '氷'), 'こおり');
  assert.equal(SL.kana.toHiragana('Tōkyō', '東京'), 'とうきょう');
  assert.equal(SL.kana.toHiragana('Daitōryō', '大統領'), 'だいとうりょう');
  assert.equal(SL.kana.toHiragana('Ōkī'), 'おうきい', 'without the word: the usual おう');
});

test('ruby leaves the kana between kanji outside too', () => {
  assert.deepEqual(SL.kana.rubyParts('取り消す', 'とりけす'), [{ t: '取', r: 'と' }, { t: 'り', r: '' }, { t: '消', r: 'け' }, { t: 'す', r: '' }]);
  assert.deepEqual(SL.kana.rubyParts('話し合う', 'ハナシアウ'), [{ t: '話', r: 'はな' }, { t: 'し', r: '' }, { t: '合', r: 'あ' }, { t: 'う', r: '' }]);
  assert.deepEqual(SL.kana.rubyParts('お見舞い', 'おみまい'), [{ t: 'お', r: '' }, { t: '見舞', r: 'みま' }, { t: 'い', r: '' }]);
  // a reading that does not line up: one ruby over the word, as before
  assert.deepEqual(SL.kana.rubyParts('取り消す', 'とりけした'), [{ t: '取り消す', r: 'とりけした' }]);
});

test('ē is ええ (Hepburn writes えい as ei)', () => {
  assert.equal(SL.kana.toHiragana('Onēsan'), 'おねえさん');
  assert.equal(SL.kana.toHiragana('Sensei'), 'せんせい');
});
