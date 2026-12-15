// Pinyin without asking anyone (bg/pinyin.js), and what happens when the dictionaries refuse us.
import test from 'node:test';
import assert from 'node:assert/strict';
import { load } from './load.mjs';

const area = () => ({ get: async () => ({}), set: async () => {}, remove: async () => {} });
globalThis.chrome = { storage: { local: area(), sync: area(), session: area(), onChanged: { addListener() {} } }, runtime: { getURL: (x) => x } };
let calls = [];
let answer = () => new Response('too many requests', { status: 429 });
globalThis.fetch = async (url) => (calls.push(String(url)), answer(String(url)));
const SL = load('shared/langs.js', 'shared/settings.js', 'bg/net.js', 'bg/pinyin-data.js', 'bg/pinyin.js', 'bg/slang-data.js', 'bg/slang.js', 'bg/translate.js', 'bg/dict.js');

const is = (pairs) => {
  for (const [w, r] of Object.entries(pairs)) assert.equal(SL.pinyin(w, true), r, w);
};

test('pinyin: 不 and 一, and words no dictionary has', () => {
  is({ 不: 'bù', 一: 'yī', 一定: 'yīdìng', 不要: 'bùyào', 我家: 'wǒjiā', 五圈: 'wǔquān', 你在: 'nǐzài' });
});

test('pinyin: characters with several readings', () => {
  is({ 银行: 'yínháng', 很长: 'hěncháng', 校长: 'xiàozhǎng', 睡觉: 'shuìjiào', 觉得: 'juéde', 得到: 'dédào', 获得: 'huòdé', 不得不: 'bùdébù', 地方: 'dìfāng', 慢慢地: 'mànmànde', 目的地: 'mùdìdì', 了解: 'liǎojiě', 受得了: 'shòudeliǎo', 为了: 'wèile', 认为: 'rènwéi', 看着: 'kànzhe', 睡着: 'shuìzháo', 重要: 'zhòngyào', 重新: 'chóngxīn', 还有: 'háiyǒu', 还给: 'huángěi' });
});

test('pinyin: light tones, 子 and 儿', () => {
  is({ 朋友: 'péngyou', 老朋友: 'lǎopéngyou', 我们: 'wǒmen', 孩子: 'háizi', 王子: 'wángzǐ', 一点儿: 'yīdiǎnr', 女儿: "nǚ'ér", 爸爸: 'bàba', 萝卜: 'luóbo' });
});

test('pinyin: traditional characters', () => {
  is({ 長大: 'zhǎngdà', 銀行: 'yínháng', 睡覺: 'shuìjiào', 著名: 'zhùmíng', 看著: 'kànzhe', 什麼: 'shénme' });
});

test('pinyin: a line, word by word, with its punctuation', () => {
  assert.equal(SL.pinyin('他们今天去银行。'), 'tāmen jīntiān qù yínháng.');
  assert.equal(SL.romanize('你好吗？', 'zh-CN').replace(/ /g, ''), 'nǐhǎoma?');
  assert.equal(SL.pinyin('hello'), '');
});

test('readings: Chinese needs no network; a refusal is not remembered as "no such word"', async () => {
  calls = [];
  assert.equal(await SL.dict.reading('一定', 'zh-CN'), 'yīdìng');
  assert.equal(calls.length, 0);
  // Cantonese still asks Wiktionary: refused once, answered the next time
  assert.equal(await SL.dict.reading('銀行', 'yue'), '');
  answer = () => new Response(JSON.stringify({ parse: { wikitext: '{{zh-pron\n|m=yínháng\n|c=ngan4 hong4\n}}' } }), { status: 200 });
  assert.equal(await SL.dict.reading('銀行', 'yue'), 'ngan4 hong4');
});
