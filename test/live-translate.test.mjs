// Lines made from the sound: whole sentences, a part for each line, drafts and their limits
// (content/tracks.js, bg/translate.js), and the slang lists (bg/slang.js). No network.
import test from 'node:test';
import assert from 'node:assert/strict';

let settings = {};
globalThis.chrome = {
  storage: {
    sync: { get: async () => ({ settings }), set: async () => {} },
    local: { get: async () => ({}), set: async () => {} },
    session: { get: async () => ({}), set: async () => {} },
    onChanged: { addListener() {} },
  },
  runtime: { sendMessage() {}, onMessage: { addListener() {} } },
};
const calls = [];
let bing = null; // what Bing answers: (text) => translation, or null: it refuses
globalThis.fetch = async (url, opts = {}) => {
  url = String(url);
  calls.push(url);
  if (/bing\.com\/translator/.test(url)) return new Response('IG:"ABC123" data-iid="translator.5025" params_AbusePreventionHelper = [' + Date.now() + ',"tok",3600000];', { status: 200 });
  if (/ttranslatev3/.test(url) && bing) {
    const text = new URLSearchParams(opts.body).get('text');
    asked.push(text);
    return new Response(JSON.stringify([{ translations: [{ text: bing(text), to: 'en' }], detectedLanguage: { language: 'fr' } }]), { status: 200, headers: { 'content-type': 'application/json' } });
  }
  return new Response('no', { status: 429 });
};
const asked = [];

const { load } = await import('./load.mjs');
const SL = load('shared/langs.js', 'shared/settings.js', 'bg/net.js', 'bg/pinyin-data.js', 'bg/pinyin.js', 'bg/slang-data.js', 'bg/slang.js', 'bg/translate.js', 'bg/dict.js', 'content/tracks.js');
async function fresh() {
  for (const n of ['google', 'google.web', 'google.dict', 'mymemory', 'microsoft', 'microsoft.edge']) await SL.net.unblock(n);
  SL._msReset();
  settings = {};
  bing = null;
  SL.deviceCall = undefined;
  asked.length = calls.length = 0;
}

const cue = (text, start, end, more) => ({ text, start, end, ...more });

// ---------------------------------------------------------------- sentences over lines
test('a line is joined with the rest of its sentence, from any of its lines', () => {
  const c = [cue('Salut le chat.', 0, 1), cue("Il a raté son aérien parce qu'il", 1.2, 3), cue("n'avait plus de boost.", 3.1, 5), cue('On y va.', 5.1, 6)];
  assert.deepEqual(SL.sentenceLines(c, 0), [0, 0]);
  assert.deepEqual(SL.sentenceLines(c, 1), [1, 2]);
  assert.deepEqual(SL.sentenceLines(c, 2), [1, 2]);
  assert.deepEqual(SL.sentenceLines(c, 3), [3, 3]);
});

test('a sentence id decides where there is one; a pause or another voice ends a sentence', () => {
  const id = [cue('un', 0, 1, { sid: 1 }), cue('deux.', 4, 5, { sid: 1 }), cue('trois', 5, 6, { sid: 2 }), cue('quatre', 6, 7, { sid: 3 })];
  assert.deepEqual(SL.sentenceLines(id, 0), [0, 1]);
  assert.deepEqual(SL.sentenceLines(id, 2), [2, 2], 'no full stop, but another sentence');
  assert.deepEqual(SL.sentenceLines([cue('je pense', 0, 1), cue('voilà', 3, 4)], 0), [0, 0]);
  assert.deepEqual(SL.sentenceLines([cue('je pense', 0, 1, { voice: 0 }), cue('voilà', 1, 2, { voice: 1 })], 0), [0, 0]);
});

test('without any punctuation sentences stay short, and all their lines agree', () => {
  const c = Array.from({ length: 11 }, (_, i) => cue('des mots sans fin', i, i + 1));
  for (let i = 0; i < c.length; i++) {
    const [a, b] = SL.sentenceLines(c, i);
    assert.ok(a <= i && i <= b && b - a < 4, `${i}: ${a}-${b}`);
  }
  assert.deepEqual(SL.sentenceLines(c, 0), SL.sentenceLines(c, 3));
  assert.deepEqual(SL.sentenceLines(c, 4), SL.sentenceLines(c, 7));
});

test('a line still being said grows; another line is not it', () => {
  assert.ok(SL.growsFrom('Il a raté', 'Il a raté son aérien parce'));
  assert.ok(SL.growsFrom('je vais la', "je vais l'avoir tout de suite"));
  assert.ok(SL.growsFrom('今天要', '今天要上分，不掉分'));
  assert.ok(!SL.growsFrom('Il a raté son aérien', 'On va gagner celle-là'));
  assert.equal(SL.amountSaid("Il n'a plus"), 3);
  assert.equal(SL.amountSaid('今天要上分，'), 3);
});

// ---------------------------------------------------------------- a part for each line
test('a translated sentence is cut where its lines were cut', () => {
  const cut = (w, l, a) => SL.splitSentence(w, l, a, 'en');
  assert.deepEqual(cut('He missed his aerial because he had no boost at all.', ["Il a raté son aérien parce qu'il", "n'avait plus de boost du tout."], ['He missed his aerial because he', 'had no boost at all.']), ['He missed his aerial because he', 'had no boost at all.']);
  assert.deepEqual(cut("That's why I tell you not to stay in the cages all the time.", ["C'est pour ça que je vous dis de pas", 'rester dans les cages tout le temps.'], ["That's why I'm telling you not", 'Stay in the cages all the time.'])[1].includes('cages all the time.'), true);
  const three = cut('one two three, four five six, seven eight', ['un deux trois,', 'quatre cinq six,', 'sept huit']);
  assert.deepEqual(three, ['one two three,', 'four five six,', 'seven eight']);
  assert.equal(cut('completely other words here now', ['un deux', 'trois quatre'], ['first thing', 'second thing']), null, 'nothing in common: no guess');
  assert.equal(cut('Yes', ['ou', 'i']), null);
  assert.deepEqual(SL.splitSentence('如果我们防守，就赢了', ['si on avait', 'défendu on gagnait'], null, 'zh-CN').join(''), '如果我们防守，就赢了');
});

// ---------------------------------------------------------------- who is asked
test('a budget: so many at once, then so many a minute', () => {
  let t = 0;
  const b = new SL.Budget(3, 60, () => t);
  assert.deepEqual([b.take(), b.take(), b.take(), b.take()], [true, true, true, false]);
  assert.equal(b.wait(), 1000);
  t = 1000;
  assert.ok(b.take());
  assert.ok(!b.take());
  t = 1e7;
  assert.equal(b.left(), 3, 'never more than its size');
});

test('a sentence goes to Microsoft in one piece, with the lines before it, and each line gets its part', async () => {
  await fresh();
  bing = (t) => t.split(/\n+/).map((x, i) => `T${i}`).join('\n\n');
  const r = await SL.translateLive({ lines: ["si on avait", 'défendu on gagnait.'], before: ['Salut.'], sl: 'fr', tl: 'en' });
  assert.deepEqual(r, { parts: ['T1', 'T2'], via: 'microsoft' });
  assert.equal(asked.length, 1);
  assert.match(asked[0], /^Salut\.\s+si on avait\s+défendu on gagnait\.$/);
  await SL.translateLive({ lines: ["si on avait", 'défendu on gagnait.'], sl: 'fr', tl: 'en' });
  assert.equal(asked.length, 1, 'known already');
});

test('Microsoft refusing: Chrome’s translator answers, with the slang in plain words', async () => {
  await fresh();
  const got = [];
  SL.deviceCall = async (m) => (got.push(m), { texts: m.texts.map((x) => 'en:' + x) });
  const r = await SL.translateLive({ lines: ["C'est chelou."], sl: 'fr', tl: 'en' });
  assert.equal(r.via, 'chrome');
  assert.deepEqual([got[0].sl, got[0].tl, got[0].texts], ['fr', 'en', ["C'est bizarre."]]);
});

test('drafts use Chrome’s translator, and nobody online when Google is refusing', async () => {
  await fresh();
  SL.deviceCall = async (m) => ({ texts: m.texts.map(() => 'quick') });
  assert.deepEqual(await SL.translateLive({ lines: ['on va la gagner'], sl: 'fr', tl: 'en', draft: true }), { parts: ['quick'], via: 'chrome' });
  assert.equal(calls.length, 0);
  bing = () => 'well done';
  assert.deepEqual((await SL.translateLive({ lines: ['on va la gagner'], sl: 'fr', tl: 'en' })).parts, ['well done'], 'the finished line is asked anew');
  calls.length = 0;
  SL.deviceCall = async () => ({ no: 'pack' });
  for (const n of ['google', 'google.web', 'google.dict']) await SL.net.block(n, 60000);
  const r = await SL.translateLive({ lines: ['on va la perdre'], sl: 'fr', tl: 'en', draft: true });
  assert.equal(r.parts, null);
  assert.ok(r.wait > 0);
  assert.equal(calls.length, 0);
});

test('drafts without Chrome’s translator: a few through Microsoft, then they wait; finished lines still go', async () => {
  await fresh();
  bing = (t) => 'ms ' + t;
  let n = 0;
  for (let i = 0; i < 12; i++) if ((await SL.translateLive({ lines: ['essai numéro ' + i], sl: 'fr', tl: 'en', draft: true })).parts) n++;
  assert.ok(n >= 1 && n <= 5, String(n));
  assert.equal((await SL.translateLive({ lines: ['une ligne finie'], sl: 'fr', tl: 'en' })).via, 'microsoft');
});

// ---------------------------------------------------------------- slang
test('slang lists: enough entries, no form twice, as many meanings as forms', () => {
  const least = { fr: 250, zh: 250, es: 80, ja: 80, ko: 70, de: 80, pt: 80, it: 80 };
  for (const [lang, min] of Object.entries(least)) {
    const lines = SL.SLANG_DATA[lang].split('\n').filter((l) => l.trim());
    const seen = new Set();
    let forms = 0;
    for (const l of lines) {
      const m = /^([!?@]*)(.+?) = (.+)$/.exec(l);
      assert.ok(m, lang + ': ' + l);
      const f = m[2].split(',').map((x) => x.trim());
      const [gl, pl] = m[3].split('|').map((x) => x.trim());
      const n = gl.split(/\s*;;\s*/).length;
      assert.ok(n === 1 || n === f.length, lang + ' meanings: ' + l);
      const p = pl ? pl.split(',').length : 1;
      assert.ok(p === 1 || p === f.length, lang + ' plain words: ' + l);
      for (const x of f) {
        forms++;
        for (const y of new Set(x.split('/'))) {
          assert.ok(!seen.has(m[1].replace('!', '') + y), `${lang}: ${y} twice`);
          seen.add(m[1].replace('!', '') + y);
        }
      }
    }
    assert.ok((lang === 'zh' || lang === 'ko' ? forms : lines.length) >= min, `${lang}: ${lines.length} entries, ${forms} forms`);
    if (lang === 'zh') assert.ok([...seen].length > 300);
  }
});

test('slang: whole words only, endings, capitals, expressions before words', () => {
  assert.match(SL.slang('relous', 'fr').gloss, /annoying|pain/);
  assert.ok(SL.slang('Chelou', 'fr'));
  assert.equal(SL.slang('table', 'fr'), null);
  assert.equal(SL.slangIn('le grossiste du bledard', 'fr').length, 0);
  assert.equal(SL.slang('dingue', 'fr', "Ouais c'est une dingue").word.includes('dingue'), true);
  assert.equal(SL.slangPlain("C'est chelou, il bouge même pas.", 'fr'), "C'est bizarre, il bouge même pas.");
  assert.equal(SL.slangPlain('un gros bateau', 'fr'), 'un gros bateau', 'only when somebody is spoken to');
  assert.notEqual(SL.slangPlain('Non mais gros, arrête', 'fr'), 'Non mais gros, arrête');
  assert.equal(SL.slangPlain('Er ist lost', 'de'), 'Er ist lost', 'only for languages it was seen to help');
});

test('slang in Chinese, Japanese and Korean: both scripts, longest first, inside a sentence', () => {
  assert.ok(SL.slang('牛逼', 'zh-CN'));
  assert.ok(SL.slang('上分', 'zh-TW'));
  assert.ok(SL.slangIn('这个人绝对开挂', 'zh-CN').some((x) => x.word === '开挂'));
  assert.ok(SL.slangIn('這個人絕對開掛', 'zh-TW').some((x) => x.word === '開掛'));
  assert.equal(SL.slangIn('16660元', 'zh-CN').length, 0, '666 in a number');
  assert.ok(SL.slang('草', 'ja'));
  assert.ok(SL.slang('대박이네', 'ko'));
  assert.ok(!SL.slangPlain('今晚吃鸡', 'zh-CN').includes('吃鸡'));
});
