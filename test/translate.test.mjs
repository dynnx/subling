// Translation fallbacks: Google refusing us (captcha redirect, 429, HTML), back-off,
// MyMemory / Wiktionary instead, local romanization. fetch is mocked; no network.
import test from 'node:test';
import assert from 'node:assert/strict';

const session = {};
globalThis.chrome = {
  storage: {
    sync: { get: async () => ({ settings: { translator: 'google' } }), set: async () => {} },
    local: { get: async () => ({}), set: async () => {} },
    session: { get: async (k) => ({ [k]: session[k] }), set: async (o) => Object.assign(session, JSON.parse(JSON.stringify(o))) },
    onChanged: { addListener() {} },
  },
  runtime: { sendMessage() {}, onMessage: { addListener() {} } },
};

let routes = [];
const calls = [];
globalThis.fetch = async (url, opts = {}) => {
  calls.push(String(url));
  for (const [re, fn] of routes) if (re.test(url)) return fn(url, opts);
  return new Response('not found', { status: 404 });
};
const json = (o, status = 200) => new Response(JSON.stringify(o), { status, headers: { 'content-type': 'application/json' } });
const sorry = () => new Response('<HTML>302 Moved</HTML>', { status: 302, headers: { location: 'https://www.google.com/sorry/index?continue=x', 'content-type': 'text/html' } });
const GOOGLE = /translate\.googleapis\.com|translate\.google\.com\/translate_a|clients5\.google\.com/;
const MS = /edge\.microsoft\.com|microsofttranslator\.com|www\.bing\.com/;
const msRefuses = () => new Response('Too many', { status: 429 });
const mm = (text, matches = []) => json({ responseData: { translatedText: text, match: 1 }, quotaFinished: false, responseDetails: '', responseStatus: 200, matches });

const { load } = await import('./load.mjs');
const SL = load('shared/langs.js', 'shared/settings.js', 'bg/net.js', 'bg/pinyin-data.js', 'bg/pinyin.js', 'bg/slang-data.js', 'bg/slang.js', 'bg/translate.js', 'bg/dict.js');

async function reset() {
  for (const k of Object.keys(session)) delete session[k];
  for (const n of ['google', 'google.web', 'google.dict', 'google.tts', 'mymemory', 'microsoft', 'microsoft.edge', 'wiktionary']) await SL.net.unblock(n);
  SL._msReset();
  calls.length = 0;
}
const googleCalls = () => calls.filter((u) => GOOGLE.test(u)).length;

test('a Chinese gloss that came back as pinyin is not kept', async () => {
  assert.equal(SL.romanizedGloss('nǐ zěnme le', 'zh', 'en'), true);
  assert.equal(SL.romanizedGloss('I miss you', 'zh', 'en'), false);
  assert.equal(SL.romanizedGloss('nǐ zěnme le', 'ja', 'en'), false);
  assert.equal(SL.romanizedGloss('méi guānxi', 'zh', 'en'), true);
  assert.equal(SL.romanizedGloss('chídào', 'zh', 'en'), true);
  assert.equal(SL.romanizedGloss('llegar tarde', 'zh', 'es'), false);
  assert.equal(SL.romanizedGloss('está bien', 'zh', 'es'), false, 'Spanish accents are Spanish');
  assert.equal(SL.romanizedGloss('café', 'zh', 'en'), false, 'one accent in an English word stays');
  assert.equal(SL.romanizedGloss('fiancé', 'zh', 'de'), false);
  assert.equal(SL.romanizedGloss('shuō de duì', 'zh', 'en'), true);
  assert.equal(SL.romanizedGloss('nǚ'.normalize('NFD') + 'rén', 'zh', 'en'), true, 'tone marks as combining characters');
  // a long word that is nearly pinyin is answered at once (a nested regex took seconds to minutes)
  const t0 = Date.now();
  assert.equal(SL.romanizedGloss('á ' + 'nana'.repeat(40) + 'q à', 'zh', 'en'), false);
  assert.equal(SL.romanizedGloss('à ' + 'ia'.repeat(40) + 'x é', 'zh', 'en'), false);
  assert.ok(Date.now() - t0 < 200);
});

test('Google captcha redirect → MyMemory, with a note, and Google is left alone afterwards', async () => {
  await reset();
  routes = [
    [GOOGLE, sorry],
    [MS, msRefuses],
    [/mymemory/, () => mm('Where is the bathroom?')],
  ];
  const r = await SL.translate('¿Dónde está el baño?', 'es', 'en');
  assert.equal(r.text, 'Where is the bathroom?');
  assert.equal(r.via, 'mymemory');
  assert.match(r.note, /Google is limiting requests — using MyMemory/);
  assert.equal(googleCalls(), 3, 'each Google host tried once');
  const st = await SL.translateStatus();
  assert.deepEqual(st.map((x) => x.provider).sort(), ['google', 'google.dict', 'google.web', 'microsoft']);
  calls.length = 0;
  await SL.translate('Otra frase.', 'es', 'en');
  assert.equal(googleCalls(), 0, 'blocked hosts are not retried during the back-off');
  assert.ok(session.netBlocks && session.netBlocks.google, 'back-off kept in storage.session');
});

test('back-off grows while Google keeps refusing', async () => {
  await reset();
  const a = await SL.net.block('google', 'x');
  const b = await SL.net.block('google', 'x');
  const c = await SL.net.block('google', 'x');
  const mins = (x) => Math.round((x.until - x.at) / 60000);
  assert.deepEqual([mins(a), mins(b), mins(c)], [10, 20, 40]);
  for (let i = 0; i < 6; i++) await SL.net.block('google', 'x');
  const d = await SL.net.blocked('google');
  assert.equal(Math.round((d.until - d.at) / 60000), 120, 'capped at 2 hours');
});

test('second Google host is used when the first one answers 429; HTML counts as a refusal', async () => {
  await reset();
  routes = [
    [/translate\.googleapis\.com/, () => new Response('Too many', { status: 429 })],
    [/translate\.google\.com\/translate_a/, () => json({ sentences: [{ trans: 'Hello', orig: 'Hola' }, { src_translit: '' }], src: 'es' })],
  ];
  const r = await SL.translate('Hola', 'es', 'en');
  assert.equal(r.text, 'Hello');
  assert.equal(r.via, 'google');
  assert.ok(await SL.net.blocked('google'));
  assert.equal(await SL.net.blocked('google.web'), null);

  await reset();
  routes = [
    [/translate\.googleapis\.com/, () => new Response('<html>unusual traffic</html>', { status: 200, headers: { 'content-type': 'text/html' } })],
    [/translate\.google\.com\/translate_a/, sorry],
    [/clients5/, () => json([['Good morning', 'es']])],
  ];
  const r2 = await SL.translate('Buenos días', 'es', 'en');
  assert.equal(r2.text, 'Good morning');
  assert.ok(await SL.net.blocked('google'));
});

test('word lookup without Google: MyMemory gloss + alternatives, base form from Wiktionary', async () => {
  await reset();
  routes = [
    [GOOGLE, sorry],
    [/mymemory/, () => mm('houses', [{ segment: 'casas', translation: 'houses', quality: 74, match: 1 }, { segment: 'casas', translation: 'homes', quality: 80, match: 0.99 }, { segment: 'casas', translation: 'Week.”', quality: 80, match: 0.99 }, { segment: 'casas', translation: 'a very long translation memory sentence that is noise', quality: 90, match: 1 }])],
    [/wiktionary\.org\/api\/rest_v1\/page\/definition\/casas/, () => json({ es: [{ partOfSpeech: 'Noun', definitions: [{ definition: 'plural of <a>casa</a>' }] }] })],
  ];
  const g = await SL.dict.googleWord('casas', 'es', 'en');
  assert.equal(g.translation, 'houses');
  assert.equal(g.base, 'casa');
  assert.deepEqual(g.dict[0].terms, ['homes']);
  assert.equal(g.via, 'mymemory');
  assert.match(g.note, /using MyMemory/);
});

test('MyMemory quota used up → Wiktionary sense as the gloss; then a clear error', async () => {
  await reset();
  routes = [
    [GOOGLE, sorry],
    [MS, msRefuses],
    [/mymemory/, () => json({ responseData: { translatedText: 'MYMEMORY WARNING: YOU USED ALL AVAILABLE FREE TRANSLATIONS FOR TODAY' }, quotaFinished: true, responseDetails: 'MYMEMORY WARNING: YOU USED ALL AVAILABLE FREE TRANSLATIONS FOR TODAY', responseStatus: 429 })],
    [/wiktionary\.org\/api\/rest_v1\/page\/definition\/perro/, () => json({ es: [{ partOfSpeech: 'Noun', definitions: [{ definition: 'dog' }] }] })],
  ];
  const g = await SL.dict.googleWord('perro', 'es', 'en');
  assert.equal(g.translation, 'dog');
  assert.equal(g.via, 'wiktionary');
  assert.ok(await SL.net.blocked('mymemory'));
  await assert.rejects(SL.translate('Una frase', 'es', 'en'), /limiting requests/);
});

test('batch: small batches go line by line through MyMemory, big ones stop prefetching', async () => {
  await reset();
  routes = [
    [GOOGLE, sorry],
    [/mymemory/, (u) => mm('EN:' + decodeURIComponent(new URL(u).searchParams.get('q')))],
  ];
  const out = await SL.translateBatch(['uno', 'dos', '', 'tres'], 'es', 'en');
  assert.deepEqual(out, ['EN:uno', 'EN:dos', '', 'EN:tres']);
  const many = Array.from({ length: 30 }, (_, i) => 'línea número ' + i);
  await assert.rejects(SL.translateBatch(many, 'es', 'en'), (e) => e.blocked === true);
});

test('readings without Google: local romanization, no MyMemory quota spent', async () => {
  await reset();
  routes = [[GOOGLE, sorry]];
  const r = await SL.translate('будинок', 'uk', 'en', { translit: true, provider: 'google' });
  assert.equal(r.translit, 'budynok');
  assert.equal(calls.filter((u) => /mymemory/.test(u)).length, 0);
});

test('local romanization', () => {
  const R = SL.romanize;
  assert.equal(R('한국어', 'ko'), 'hangugeo');
  assert.equal(R('학교', 'ko'), 'hakgyo');
  assert.equal(R('집', 'ko'), 'jip');
  assert.equal(R('서울', 'ko'), 'seoul');
  assert.equal(R('дом', 'ru'), 'dom');
  assert.equal(R('Всё хорошо', 'ru'), 'Vsyo khorosho');
  assert.equal(R('будинок', 'uk'), 'budynok');
  assert.equal(R('къща', 'bg'), 'kashta');
  assert.equal(R('кућа', 'sr'), 'kuća');
  assert.equal(R('σπίτι', 'el'), 'spiti');
  assert.equal(R('Ευχαριστώ', 'el'), 'Evcharisto');
  assert.equal(R('სახლი', 'ka'), 'sakhli');
  assert.equal(R('տուն', 'hy'), 'tun');
  assert.equal(R('Երևան', 'hy'), 'Yerevan');
  assert.equal(R('घर', 'hi'), 'ghar');
  assert.equal(R('सबसे', 'hi'), 'sabse');
  assert.equal(R('नमस्ते', 'hi'), 'namaste');
  assert.equal(R('hola', 'es'), '');
});

test('Japanese reading of an inflected word from its dictionary form', () => {
  const f = SL.dict.jaReadingFromDict;
  assert.equal(f('食べました', '食べる', 'たべる'), 'たべました');
  assert.equal(f('行かない', '行く', 'いく'), 'いかない');
  assert.equal(f('学校', '学校', 'がっこう'), 'がっこう');
  assert.equal(f('勉強', '勉強', 'ベンキョウ'), 'べんきょう');
  assert.equal(f('食べ物', '食べる', 'たべる'), '');
});

test('MyMemory: junk answers are skipped, bad language pairs are errors, not a back-off', async () => {
  await reset();
  routes = [
    [GOOGLE, sorry],
    [/mymemory.*q=casas/, () => json({ responseData: { translatedText: '()', match: 0.99 }, responseStatus: 200, matches: [{ segment: 'casas', translation: '()', quality: 74, match: 0.99 }, { segment: 'casas', translation: 'houses', quality: 74, match: 0.98, 'usage-count': 3 }] })],
    [/mymemory.*q=x/, () => json({ responseData: { translatedText: "'XX' IS AN INVALID TARGET LANGUAGE" }, responseDetails: "'XX' IS AN INVALID TARGET LANGUAGE", responseStatus: 403 }, 403)],
  ];
  assert.equal((await SL.mymemory('casas', 'es', 'en')).text, 'houses');
  await assert.rejects(SL.mymemory('x', 'es', 'xx'), /INVALID/);
  assert.equal(await SL.net.blocked('mymemory'), null);
});

test('a burst of first requests asks each refusing Google host only once', async () => {
  await reset();
  routes = [
    [GOOGLE, sorry],
    [/mymemory/, () => mm('house')],
    [/wiktionary/, () => json({})],
  ];
  // Google refused before; the back-off has run out and a card opens (several lookups at once).
  await SL.translate('uno', 'es', 'en');
  await reset();
  const rs = await Promise.all(['casa', 'perro', 'gato', 'mesa'].map((w) => SL.translate(w, 'es', 'en', { translit: true, provider: 'google' })));
  assert.equal(rs.length, 4);
  assert.equal(googleCalls(), 3, 'one probe per host, the rest waited for its answer');
});

test('MyMemory: a misaligned corpus hit for a sentence is replaced by its machine translation', async () => {
  await reset();
  const junk = (seg) => ({ segment: seg, translation: 'Thank you.', quality: '0', 'created-by': 'Public_Corpora', match: 0.99, 'usage-count': 12 });
  routes = [
    [/mymemory.*q=Las%20casas/, () => json({ responseData: { translatedText: 'Thank you.', match: 0.99 }, responseStatus: 200, matches: [junk('Las casas son grandes.')] })],
    [/mymemory.*q=las%20casas/, () => json({ responseData: { translatedText: 'Thank you.', match: 0.97 }, responseStatus: 200, matches: [junk('Las casas son grandes.'), { segment: 'las casas son grandes.', translation: 'The houses are big.', quality: 70, 'created-by': 'MT!', match: 0.85 }] })],
    [/mymemory.*q=Los%20perros/, () => json({ responseData: { translatedText: 'Thank you.', match: 0.99 }, responseStatus: 200, matches: [junk('Los perros son grandes.')] })],
    [/mymemory.*q=los%20perros/, () => json({ responseData: { translatedText: 'Thank you.', match: 0.99 }, responseStatus: 200, matches: [junk('los perros son grandes.')] })],
  ];
  assert.equal((await SL.mymemory('Las casas son grandes.', 'es', 'en')).text, 'The houses are big.');
  await assert.rejects(SL.mymemory('Los perros son grandes.', 'es', 'en'), /no translation/);
});

test('word translations ask for the words as a list (alphabetical), and map each answer back to its word', async () => {
  await reset();
  const DICT = { avant: 'before', commencer: 'start', de: 'of', si: 'if' };
  let asked = '';
  routes = [
    [/translate\.googleapis\.com/, (url, opts) => {
      const q = new URL(url).searchParams.get('q') || new URLSearchParams(opts.body || '').get('q') || '';
      asked = q;
      const out = q.split('\n').map((w) => DICT[w] || w).join('\n');
      return json({ sentences: [{ trans: out, orig: q }, { src_translit: '' }], src: 'fr' });
    }],
  ];
  const r = await SL.glosses(['avant', 'de', 'commencer', 'si'], 'fr', 'en');
  assert.equal(asked, 'avant\ncommencer\nde\nsi'); // not "avant de commencer si", which reads as a sentence
  assert.deepEqual(r, { avant: 'before', de: 'of', commencer: 'start', si: 'if' });
});

test('word translations: an elided French word (l’, d’, m’) is asked by its full form', async () => {
  await reset();
  const DICT = { le: 'the', de: 'of', me: 'me', chat: 'cat', 'il a': 'he has', 'il y a': 'there is', constructor: 'builder' };
  let asked = '';
  routes = [
    [/translate\.googleapis\.com/, (url, opts) => {
      const q = new URL(url).searchParams.get('q') || new URLSearchParams(opts.body || '').get('q') || '';
      asked = q;
      return json({ sentences: [{ trans: q.split('\n').map((w) => DICT[w] || w).join('\n'), orig: q }, { src_translit: '' }], src: 'fr' });
    }],
  ];
  const r = await SL.glosses(['l', 'chat', 'd', 'm', 'de', 'a', 'il y a', 'constructor'], 'fr', 'en');
  assert.equal(asked, 'chat\nconstructor\nde\nil a\nil y a\nle\nme', 'd and de asked once, as de; a as “il a”; “constructor” as itself');
  assert.deepEqual(r, { l: 'the', chat: 'cat', d: 'of', m: 'me', de: 'of', a: 'has', 'il y a': 'there is', constructor: 'builder' }, '“a” reads “has”, not the English article; an expression keeps all its words');
});

test('word translations: French slang is asked of Microsoft first, and keeps Google’s answer when Microsoft refuses; “as” is asked as “tu as”', async () => {
  await reset();
  const DICT = { 'tu as': 'you have', crevé: 'flattened', chat: 'cat' };
  let asked = '';
  let ms = 0;
  routes = [
    [/translate\.googleapis\.com/, (url, opts) => {
      const q = new URL(url).searchParams.get('q') || new URLSearchParams(opts.body || '').get('q') || '';
      asked = q;
      return json({ sentences: [{ trans: q.split('\n').map((w) => DICT[w] || w).join('\n'), orig: q }, { src_translit: '' }], src: 'fr' });
    }],
    [MS, () => (ms++, msRefuses())],
  ];
  const r = await SL.glosses(['as', 'crevé', 'chat'], 'fr', 'en');
  assert.equal(asked, 'chat\ncrevé\ntu as');
  assert.ok(ms > 0, 'Microsoft asked for the slang word');
  assert.deepEqual(r, { as: 'have', crevé: 'flattened', chat: 'cat' });
});

test('word translations: slang expressions with an apostrophe are asked of Microsoft first too', async () => {
  await reset();
  let ms = 0;
  routes = [
    [/translate\.googleapis\.com/, (url, opts) => {
      const q = new URL(url).searchParams.get('q') || new URLSearchParams(opts.body || '').get('q') || '';
      return json({ sentences: [{ trans: q, orig: q }, { src_translit: '' }], src: 'fr' });
    }],
    [MS, () => (ms++, msRefuses())],
  ];
  await SL.glosses(['j’ai capté'], 'fr', 'en');
  assert.ok(ms > 0);
});

test('word translations are tidy: no notes in brackets, each meaning once, no loose ends; expressions may be longer', () => {
  assert.equal(SL.shortGloss('you (object)', 'te', 'en'), 'you');
  assert.equal(SL.shortGloss('what / what', "qu'est-ce que", 'en'), 'what');
  assert.equal(SL.tidyGloss('see again /'), 'see again');
  assert.equal(SL.tidyGloss('you (object'), 'you');
  assert.equal(SL.shortGloss('it makes me happy', 'ça me fait plaisir', 'en'), 'it makes me happy');
  assert.equal(SL.shortGloss('it makes me very happy indeed', 'plaisir', 'en'), 'it makes me');
  assert.equal(SL.shortGloss('film / movie', 'film', 'en'), 'film / movie');
  assert.equal(SL.shortGloss("I feel like / I can't wait to", 'tengo ganas de', 'en'), 'I feel like', 'an alternative is kept whole or left out');
  assert.equal(SL.shortGloss('happens / passes', 'pasa', 'en'), 'happens / passes');
  assert.equal(SL.shortGloss('did / Done', 'した', 'en'), 'did / done', 'each meaning in lower case');
  assert.equal(SL.shortGloss('i / me', 'ik', 'en'), 'I / me', 'English I is a capital');
  assert.equal(SL.shortGloss('Japan', '日本', 'en'), 'Japan', 'names English writes with a capital keep it');
  assert.equal(SL.shortGloss('God willing', 'إن شاء الله', 'en'), 'God willing');
  assert.equal(SL.shortGloss('Done', 'した', 'en'), 'done');
  assert.equal(SL.shortGloss("i'm here", 'ben', 'en'), "I'm here");
  assert.equal(SL.shortGloss('it is', 'het', 'en'), 'it is');
  assert.equal(SL.shortGloss('thank you for your hard work', 'お疲れ様でした', 'en'), 'thank you for your hard work', 'a long Japanese phrase may take five words (one more when short)');
  assert.equal(SL.shortGloss('Hund / Dog', 'dog', 'de'), 'Hund / Dog', 'German keeps its capitals');
});
