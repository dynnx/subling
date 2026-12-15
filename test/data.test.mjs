// Background data lane: Microsoft's free translator in the provider chain, word-card ordering,
// glosses, frequency ranks, grammatical gender, openPage, settings migration and sync patches.
// fetch is mocked; no network.
import test from 'node:test';
import assert from 'node:assert/strict';
import { load } from './load.mjs';

// ---------- fake browser ----------
function area() {
  const data = {};
  return {
    data,
    async get(k) {
      if (k == null) return structuredClone(data);
      const out = {};
      for (const key of Array.isArray(k) ? k : [k]) if (key in data) out[key] = structuredClone(data[key]);
      return out;
    },
    async set(o) {
      for (const [k, v] of Object.entries(o)) data[k] = structuredClone(v);
    },
    async remove(k) {
      for (const key of Array.isArray(k) ? k : [k]) delete data[key];
    },
  };
}
const msgHandlers = [];
const created = [];
globalThis.chrome = {
  storage: { local: area(), sync: area(), session: area(), onChanged: { addListener() {} } },
  runtime: { onMessage: { addListener: (f) => msgHandlers.push(f) }, onInstalled: { addListener() {} }, onStartup: { addListener() {} }, getURL: (x) => 'chrome-extension://id/' + x, sendMessage: async () => {} },
  alarms: { get: async () => ({}), create() {}, onAlarm: { addListener() {} } },
  action: { setBadgeBackgroundColor: async () => {}, setBadgeText: async () => {} },
  tabs: { create: async (o) => (created.push(o.url), { id: created.length }), query: async () => [] },
};
const sync = chrome.storage.sync.data;
const local = chrome.storage.local.data;
// An install from round 2 that saved the video bar as 'auto'.
sync.settings = { toolbar: 'auto', targetLang: 'fr' };

let routes = [];
const calls = [];
globalThis.fetch = async (url, opts = {}) => {
  calls.push({ url: String(url), opts });
  for (const [re, fn] of routes) if (re.test(url)) return fn(String(url), opts);
  return new Response('not found', { status: 404 });
};
const json = (o, status = 200) => new Response(JSON.stringify(o), { status, headers: { 'content-type': 'application/json' } });
const sorry = () => new Response('<HTML>302 Moved</HTML>', { status: 302, headers: { location: 'https://www.google.com/sorry/index?continue=x', 'content-type': 'text/html' } });
const GOOGLE = /translate\.googleapis\.com|translate\.google\.com\/translate_a|clients5\.google\.com/;
const EDGE_AUTH = /edge\.microsoft\.com\/translate\/auth/;
const EDGE_API = /api-edge\.cognitive\.microsofttranslator\.com/;
const BING = /www\.bing\.com/;
const JWT = 'eyJhbGciOiJIUzI1NiJ9.eyJyZWdpb24iOiJnbG9iYWwifQ.c2lnbmF0dXJl';
const BING_PAGE = '<html><script>_G={IG:"ABCDEF0123456789",x:1};</script><div data-iid="translator.5023"></div><script>var params_AbusePreventionHelper = [1796676771228,"tok_123",3600000];</script></html>';
const count = (re) => calls.filter((c) => re.test(c.url)).length;
const bodyOf = (c) => (typeof c.opts.body === 'string' ? c.opts.body : '');

const SL = load('shared/langs.js', 'shared/settings.js', 'bg/net.js', 'bg/pinyin-data.js', 'bg/pinyin.js', 'bg/slang-data.js', 'bg/slang.js', 'bg/translate.js', 'bg/dict.js', 'bg/anki.js', 'bg/sync.js', 'shared/srs.js', 'bg/cards.js', 'bg/home.js', 'bg/background.js');

function send(type, data) {
  return new Promise((resolve) => msgHandlers[0](Object.assign({ type }, data), {}, resolve));
}

async function reset() {
  for (const n of ['google', 'google.web', 'google.dict', 'google.tts', 'mymemory', 'microsoft', 'microsoft.edge', 'wiktionary']) await SL.net.unblock(n);
  SL._msReset();
  calls.length = 0;
}

/** Edge's translator answering "EN:<text>" for each item. */
function edgeOk(extra = {}) {
  return [
    [EDGE_AUTH, () => new Response(JWT, { status: 200, headers: { 'content-type': 'text/plain' } })],
    [
      /microsofttranslator\.com\/translate\?/,
      (u, o) => json(JSON.parse(o.body).map((x) => ({ detectedLanguage: { language: 'es', score: 1 }, translations: [{ text: 'EN:' + x.Text, to: 'en' }] }))),
    ],
    ...(extra.lookup ? [[/microsofttranslator\.com\/dictionary\/lookup/, extra.lookup]] : []),
  ];
}

// ======================================================================= settings
test('settings migration: an old bottom-bar value gives way to the top bar, once', async () => {
  await SL.getSettings();
  assert.equal(sync.settingsVersion, SL.SETTINGS_VERSION);
  assert.ok(!('toolbar' in sync.settings), 'auto removed');
  assert.equal(sync.settings.targetLang, 'fr', 'other settings untouched');
  assert.equal((await SL.getSettings()).toolbar, 'top');
  // Picking 'folded' or 'hidden' afterwards sticks: the migration doesn't run twice.
  await SL.setSettings({ toolbar: 'hidden' });
  assert.equal((await SL.getSettings()).toolbar, 'hidden');
  // the pure steps
  assert.deepEqual(SL.migrateStored({ toolbar: 'auto', x: 1 }, 0), { x: 1 });
  assert.deepEqual(SL.migrateStored({ toolbar: 'always' }, 0), {});
  assert.deepEqual(SL.migrateStored({ toolbar: 'hidden' }, 1), {});
  assert.deepEqual(SL.migrateStored({ toolbar: 'folded' }, 1), { toolbar: 'folded' });
  assert.deepEqual(SL.migrateStored({ toolbar: 'hidden' }, 2), { toolbar: 'hidden' });
});

test('new defaults: secondaryDelay, customMode, separate Anki audio padding', () => {
  const D = SL.DEFAULTS;
  assert.equal(D.secondaryDelay, 0);
  assert.deepEqual(D.customMode, { pauseBefore: false, beforeShow: 'target', pauseAfter: true, hidePlaying: false, showOnPause: false, onlyI1: false });
  assert.equal(D.ankiAudioPadStart, null);
  assert.equal(D.ankiAudioPadEnd, null);
});

test('sync: the new video and lookup settings travel, checked against their defaults', () => {
  const { portable, settingsPatch } = SL.sync;
  const p = portable(Object.assign({}, SL.DEFAULTS, { playMode: 'hybrid', wordGlosses: 'unknown', keyPlayMode: 'm', secondaryDelay: 0.5 }));
  for (const k of ['playMode', 'customMode', 'skipSilence', 'stripBrackets', 'hideTarget', 'hideSecondary', 'secondaryScale', 'secondaryDelay', 'subShade', 'subShadeOpacity', 'wordGlosses', 'genderColors', 'hoverLookup', 'hoverLookupUnknownOnly', 'pauseOnLookup', 'resumeAfterLookup', 'autoLookupOnPause', 'unpauseAfter', 'arrowKeys', 'cornerButton', 'theme', 'ankiAudioPadStart', 'ankiAudioPadEnd']) {
    assert.ok(k in p, k);
  }
  for (const k of Object.keys(SL.DEFAULTS).filter((k) => /^key[A-Z]/.test(k))) assert.ok(k in p, k);
  assert.equal(p.playMode, 'hybrid');
  assert.ok(!('renderMode' in p) && !('toolbar' in p) && !('deeplKey' in p));

  const patch = settingsPatch({
    customMode: { pauseBefore: true, beforeShow: 7, junk: 1 },
    ankiAudioPadStart: 0.4,
    ankiAudioPadEnd: 'x',
    secondaryDelay: '1',
    playMode: 'reading',
  });
  assert.deepEqual(patch.customMode, Object.assign({}, SL.DEFAULTS.customMode, { pauseBefore: true }), 'known keys of the right type only');
  assert.equal(patch.ankiAudioPadStart, 0.4);
  assert.ok(!('ankiAudioPadEnd' in patch), 'null defaults take null or a number');
  assert.ok(!('secondaryDelay' in patch));
  assert.equal(patch.playMode, 'reading');
  assert.ok(!('customMode' in settingsPatch({ customMode: null })), 'an older device’s null keeps ours');
  assert.equal(settingsPatch({ ankiAudioPadEnd: null }).ankiAudioPadEnd, null);
});

// ======================================================================= Microsoft
test('Google refusing → Microsoft (Edge token), with codes Microsoft understands and a note', async () => {
  await reset();
  routes = [[GOOGLE, sorry], ...edgeOk()];
  const r = await SL.translate('¿Dónde está el perro?', 'es', 'en');
  assert.equal(r.text, 'EN:¿Dónde está el perro?');
  assert.equal(r.via, 'microsoft');
  assert.equal(r.provider, 'microsoft');
  assert.match(r.note, /Google is limiting requests — using Microsoft/);
  const tr = calls.find((c) => /\/translate\?/.test(c.url));
  assert.match(tr.url, /from=es&to=en/);
  assert.equal(tr.opts.headers.Authorization, 'Bearer ' + JWT);
  assert.deepEqual(JSON.parse(tr.opts.body), [{ Text: '¿Dónde está el perro?' }]);

  await SL.translate('你好', 'zh-CN', 'zh-TW');
  assert.match(calls.at(-1).url, /from=zh-Hans&to=zh-Hant/);
  await SL.translate('hei', 'no', 'he');
  assert.match(calls.at(-1).url, /from=nb&to=he/);
  assert.equal(count(EDGE_AUTH), 1, 'the token is reused');
});

test('Edge token: refreshed once on 401', async () => {
  await reset();
  let n = 0;
  routes = [
    [GOOGLE, sorry],
    [EDGE_AUTH, () => new Response(JWT, { status: 200 })],
    [/microsofttranslator\.com\/translate\?/, (u, o) => (++n === 1 ? json({ error: { code: 401000, message: 'expired' } }, 401) : json(JSON.parse(o.body).map((x) => ({ translations: [{ text: 'ok ' + x.Text }] }))))],
  ];
  const r = await SL.translate('Hola', 'es', 'en');
  assert.equal(r.text, 'ok Hola');
  assert.equal(count(EDGE_AUTH), 2);
});

test('Edge token gone (404) → Bing Translator session; lines batched with blank lines', async () => {
  await reset();
  const bodies = [];
  routes = [
    [GOOGLE, sorry],
    [EDGE_AUTH, () => new Response('', { status: 404 })],
    [/bing\.com\/translator/, () => new Response(BING_PAGE, { status: 200, headers: { 'content-type': 'text/html' } })],
    [
      /bing\.com\/ttranslatev3/,
      (u, o) => {
        const p = new URLSearchParams(o.body);
        bodies.push(Object.fromEntries(p));
        return json([{ detectedLanguage: { language: 'es' }, translations: [{ text: p.get('text').split('\n\n').map((t) => 'EN:' + t).join('\n\n'), to: 'en' }] }]);
      },
    ],
  ];
  const out = await SL.translateBatch(['uno', 'dos', '', 'tres'], 'es', 'en');
  assert.deepEqual(out, ['EN:uno', 'EN:dos', '', 'EN:tres']);
  assert.equal(bodies.length, 1, 'one request for the batch');
  assert.equal(bodies[0].token, 'tok_123');
  assert.equal(bodies[0].key, '1796676771228');
  assert.equal(bodies[0].fromLang, 'es');
  assert.match(calls.find((c) => /ttranslatev3/.test(c.url)).url, /IG=ABCDEF0123456789&IID=translator\.5023\.1/);
  assert.ok(await SL.net.blocked('microsoft.edge'), 'Edge is left alone for a while');
  const st = await SL.translateStatus();
  assert.ok(!st.some((x) => x.provider === 'microsoft.edge'), 'not shown as a refusal');

  // Sentences one at a time too, the session reused.
  calls.length = 0;
  const r = await SL.translate('La casa es grande.', 'es', 'en');
  assert.equal(r.text, 'EN:La casa es grande.');
  assert.equal(count(/bing\.com\/translator/), 0);
  assert.equal(count(EDGE_AUTH), 0);
});

test('Bing merged the lines: each line again on its own', async () => {
  await reset();
  routes = [
    [GOOGLE, sorry],
    [EDGE_AUTH, () => new Response('', { status: 404 })],
    [/bing\.com\/translator/, () => new Response(BING_PAGE, { status: 200 })],
    [/bing\.com\/ttranslatev3/, (u, o) => {
      const t = new URLSearchParams(o.body).get('text');
      return json([{ translations: [{ text: t.includes('\n\n') ? 'all in one' : 'EN:' + t }] }]);
    }],
  ];
  assert.deepEqual(await SL.translateBatch(['a b', 'c d'], 'es', 'en'), ['EN:a b', 'EN:c d']);
});

test('whole tracks go to Microsoft when Google refuses (no more line-by-line only)', async () => {
  await reset();
  routes = [[GOOGLE, sorry], ...edgeOk()];
  const many = Array.from({ length: 150 }, (_, i) => 'línea número ' + i);
  const out = await SL.translateBatch(many, 'es', 'en');
  assert.equal(out[149], 'EN:línea número 149');
  assert.equal(count(/microsofttranslator\.com\/translate\?/), 2, '100 lines a request');
});

test('Microsoft refusing (429, captcha) backs off; everything refusing is a clear error', async () => {
  await reset();
  routes = [
    [GOOGLE, sorry],
    [EDGE_AUTH, () => new Response('', { status: 404 })],
    [/bing\.com\/translator/, () => new Response(BING_PAGE, { status: 200 })],
    [/bing\.com\/ttranslatev3/, () => json({ ShowCaptcha: true })],
    [/mymemory/, () => json({ responseData: { translatedText: '' }, quotaFinished: true, responseDetails: 'QUOTA', responseStatus: 429 })],
  ];
  await assert.rejects(SL.translate('Una frase más', 'es', 'en'), /limiting requests/);
  assert.ok(await SL.net.blocked('microsoft'));
  calls.length = 0;
  await assert.rejects(SL.translate('Otra frase', 'es', 'en'));
  assert.equal(count(BING), 0, 'not asked during the back-off');
  const many = Array.from({ length: 30 }, (_, i) => 'línea ' + i);
  await assert.rejects(SL.translateBatch(many, 'es', 'en'), (e) => e.blocked === true);
});

test('Microsoft as the chosen translator goes first', async () => {
  await reset();
  sync.settings = Object.assign({}, sync.settings, { translator: 'microsoft' });
  routes = [[GOOGLE, () => json({ sentences: [{ trans: 'from google' }] })], ...edgeOk()];
  const r = await SL.translate('Buenos días', 'es', 'en');
  assert.equal(r.via, 'microsoft');
  assert.equal(count(GOOGLE), 0);
  delete sync.settings.translator;
});

test('language codes per provider', () => {
  const c = SL.langCode;
  assert.deepEqual(['zh-CN', 'zh-TW', 'he', 'no', 'fil', 'sr', 'pt'].map((x) => c('microsoft', x)), ['zh-Hans', 'zh-Hant', 'he', 'nb', 'fil', 'sr-Cyrl', 'pt']);
  assert.deepEqual(['zh-CN', 'zh-TW', 'he', 'no', 'fil', 'jv'].map((x) => c('google', x)), ['zh-CN', 'zh-TW', 'iw', 'no', 'tl', 'jw']);
  assert.deepEqual(['zh-CN', 'zh-TW', 'no', 'pt', 'en'].map((x) => c('deepl', x)), ['ZH-HANS', 'ZH-HANT', 'NB', 'PT-BR', 'EN-US']);
  assert.equal(c('deepl', 'zh-CN', false), 'ZH');
  assert.deepEqual(['zh-CN', 'zh-TW', 'no', 'fil'].map((x) => c('libre', x)), ['zh', 'zt', 'nb', 'tl']);
  assert.equal(c('microsoft', 'iw'), 'he');
  assert.equal(c('microsoft', 'pt-BR'), 'pt');
});

test('Microsoft: Serbian source in its own script (sr-Latn for Latin text, sr-Cyrl for Cyrillic)', async () => {
  await reset();
  routes = edgeOk();
  await SL.msTranslate(['Gde je biblioteka?'], 'sr', 'en');
  await SL.msTranslate(['Где је библиотека?'], 'sr', 'en');
  const urls = calls.filter((x) => /microsofttranslator\.com\/translate\?/.test(x.url)).map((x) => x.url);
  assert.match(urls[0], /from=sr-Latn/);
  assert.match(urls[1], /from=sr-Cyrl/);
});

// ======================================================================= word card
test('card headline: Google’s translation first, then dictionary terms by score', () => {
  const g = SL.dict.parseGoogleWord(
    {
      sentences: [{ trans: 'dog', orig: 'perro' }],
      dict: [
        { pos: 'noun', entry: [{ word: 'clothes peg', score: 0.002 }, { word: 'clothespin', score: 0.001 }], base_form: 'perro' },
        { pos: 'noun', entry: [{ word: 'pooch', score: 0.001 }, { word: 'dog', score: 0.61 }], base_form: 'perro' },
        { pos: 'adjective', entry: [{ word: 'lousy', score: 0.05 }] },
      ],
      src: 'es',
    },
    'es'
  );
  assert.equal(g.translation, 'dog');
  assert.deepEqual(g.dict[0].terms, ['dog', 'pooch']);
  assert.deepEqual(g.dict.map((d) => d.terms[0]), ['dog', 'lousy', 'clothes peg']);
  assert.equal(g.provider, 'google');
});

test('Wiktionary gloss: the main sense even when it is long (perro is not "clothes peg")', () => {
  const w = { entries: [{ pos: 'Noun', defs: [
    { text: 'dog (any member of the subspecies Canis lupus familiaris (sometimes designated as species Canis familiaris), domesticated for thousands of years)' },
    { text: 'clothes peg, clothespin' },
  ] }] };
  assert.equal(SL.dict.wikiGloss(w), 'dog');
  assert.equal(SL.dict.wikiGloss({ entries: [{ defs: [{ text: 'house, building (structure)' }] }] }), 'house, building');
});

test('word lookup without Google: Microsoft translation as headline, its dictionary by confidence', async () => {
  await reset();
  routes = [
    [GOOGLE, sorry],
    ...edgeOk({
      lookup: () => json([{ normalizedSource: 'perro', translations: [
        { normalizedTarget: 'hound', displayTarget: 'hound', posTag: 'NOUN', confidence: 0.1, backTranslations: [] },
        { normalizedTarget: 'dog', displayTarget: 'dog', posTag: 'NOUN', confidence: 0.85, backTranslations: [{ displayText: 'perro' }] },
        { normalizedTarget: 'lousy', displayTarget: 'lousy', posTag: 'ADJ', confidence: 0.05, backTranslations: [] },
      ] }]),
    }),
    [/microsofttranslator\.com\/translate\?/, () => json([{ translations: [{ text: 'Dog' }] }])],
    [/wiktionary\.org\/api\/rest_v1\/page\/definition\/perros/, () => json({ es: [{ partOfSpeech: 'Noun', definitions: [{ definition: 'plural of <a>perro</a>' }] }] })],
  ];
  // edgeOk's translate route comes first: replace it with the plain "Dog" answer
  routes = routes.filter(([re]) => String(re) !== String(/microsofttranslator\.com\/translate\?/)).concat([[/microsofttranslator\.com\/translate\?/, () => json([{ translations: [{ text: 'dogs' }] }])]]);
  const g = await SL.dict.googleWord('perros', 'es', 'en');
  assert.equal(g.translation, 'dogs');
  assert.equal(g.via, 'microsoft');
  assert.deepEqual(g.dict, [{ pos: 'noun', terms: ['dog', 'hound'], base: 'perro' }, { pos: 'adjective', terms: ['lousy'], base: 'perro' }]);
  assert.equal(g.base, 'perro');
  assert.match(g.note, /using Microsoft/);
  const look = calls.find((c) => /dictionary\/lookup/.test(c.url));
  assert.match(look.url, /from=es&to=en/);
  assert.deepEqual(JSON.parse(look.opts.body), [{ Text: 'perros' }]);
});

test('Wiktionary: the forms an “inflection of” definition lists are not repeated as definitions of their own', async () => {
  await reset();
  routes = [
    [/wiktionary\.org\/api\/rest_v1\/page\/definition\/allons/, () => json({ fr: [{ partOfSpeech: 'Verb', definitions: [
      { definition: 'inflection of <a>aller</a>:<span>\n</span><ol><li>first-person plural present indicative</li>\n<li>first-person plural imperative</li></ol>' },
      { definition: 'first-person plural present indicative' },
      { definition: 'first-person plural imperative' },
    ] }] })],
  ];
  const r = await SL.dict.wiktionary('allons', 'fr');
  assert.equal(r.entries[0].defs.length, 1);
  assert.match(r.entries[0].defs[0].text, /^inflection of aller:\nfirst-person plural present indicative\nfirst-person plural imperative$/);
});

test('word lookup when Google and Microsoft refuse: MyMemory, with Wiktionary’s main sense first', async () => {
  await reset();
  routes = [
    [GOOGLE, sorry],
    [EDGE_AUTH, () => new Response('', { status: 404 })],
    [BING, () => new Response('busy', { status: 429 })],
    [/mymemory/, () => json({ responseData: { translatedText: 'Dog', match: 1 }, responseStatus: 200, matches: [{ segment: 'perro', translation: 'Dog', quality: 74, match: 1 }] })],
    [/wiktionary\.org\/api\/rest_v1\/page\/definition\/perro/, () => json({ es: [{ partOfSpeech: 'Noun', definitions: [
      { definition: 'dog (any member of the subspecies <i>Canis lupus familiaris</i> (sometimes designated as species <i>Canis familiaris</i>), domesticated for thousands of years)' },
      { definition: '<span class="usage-label-sense"></span> clothes peg, clothespin' },
    ] }] })],
  ];
  const g = await SL.dict.googleWord('perro', 'es', 'en');
  assert.equal(g.translation, 'dog');
});

// ======================================================================= glosses
test('glosses: one Google request for many words, short glosses, cached in memory and storage', async () => {
  await reset();
  routes = [[GOOGLE, (u, o) => {
    const q = decodeURIComponent(new URLSearchParams(o.body).get('q'));
    const map = { perro: 'Dog', casa: 'house', comer: 'to eat something tasty quickly', 'méxico': 'méxico', gatos: 'cats.' };
    return json({ sentences: [{ trans: q.split('\n').map((w) => map[w] || w).join('\n') }] });
  }]];
  const r = await send('glosses', { words: ['Perro', 'casa', 'comer', 'México', 'gatos', 'casa', '¡'], sl: 'es', tl: 'en' });
  assert.equal(r.ok, true);
  assert.deepEqual(r.data, { perro: 'dog', casa: 'house', comer: 'to eat something', 'méxico': '', gatos: 'cats' });
  assert.equal(count(GOOGLE), 1);
  calls.length = 0;
  const again = await send('glosses', { words: ['casa', 'perro'], sl: 'es', tl: 'en' });
  assert.deepEqual(again.data, { casa: 'house', perro: 'dog' });
  assert.equal(calls.length, 0, 'from memory');
  await new Promise((res) => setTimeout(res, 1700));
  assert.equal(local['gl2:es-en'].perro, 'dog');
  // a restarted worker reads them back without asking anyone
  SL._msReset();
  calls.length = 0;
  assert.deepEqual((await send('glosses', { words: ['gatos'], sl: 'es', tl: 'en' })).data, { gatos: 'cats' });
  assert.equal(calls.length, 0);
  // same language: nothing to do
  assert.deepEqual((await send('glosses', { words: ['dog'], sl: 'en', tl: 'en' })).data, {});
});

test('glosses: Google refusing → one Microsoft request; never more than two', async () => {
  await reset();
  routes = [[GOOGLE, sorry], ...edgeOk()];
  const r = await send('glosses', { words: ['uno', 'dos', 'tres'], sl: 'es', tl: 'en' });
  assert.deepEqual(r.data, { uno: 'EN:uno', dos: 'EN:dos', tres: 'EN:tres' });
  assert.ok(calls.length <= 5, 'Google hosts once each + Edge token + one batch');
  assert.equal(count(/microsofttranslator\.com\/translate\?/), 1);

  await reset();
  routes = [
    [GOOGLE, sorry],
    [EDGE_AUTH, () => new Response('', { status: 404 })],
    [/bing\.com\/translator/, () => new Response(BING_PAGE, { status: 200 })],
    [/bing\.com\/ttranslatev3/, (u, o) => {
      const t = new URLSearchParams(o.body).get('text');
      // numbered lists come back numbered (seis missing here); anything else merged
      const EN = { cuatro: 'four', cinco: 'Five.' };
      const back = t.startsWith('1. ') ? t.split('\n').map((l) => /^(\d+)\. (.*)$/.exec(l)).filter((m) => m && EN[m[2]]).map((m) => `${m[1]}. ${EN[m[2]]}`).join('\n') : 'merged';
      return json([{ translations: [{ text: back }] }]);
    }],
  ];
  const r2 = await send('glosses', { words: ['cuatro', 'cinco', 'seis'], sl: 'es', tl: 'en' });
  assert.deepEqual(r2.data, { cuatro: 'four', cinco: 'five' }, 'unanswered words are left out, to be asked again');
  assert.equal(count(/ttranslatev3/), 1, 'no line-by-line retry for glosses');
  assert.equal(new URLSearchParams(calls.find((c) => /ttranslatev3/.test(c.url)).opts.body).get('text'), '1. cinco\n2. cuatro\n3. seis'); // alphabetical: a list, not a sentence
});

// ======================================================================= frequency
const FREQ_TXT = 'de 100\nque 90\n. 80\nno 70\nla 60\nEl 50\nperro 10\nqué 5\n';
test('frequency: parse "word count" lines, letters only, normalised', () => {
  assert.deepEqual(SL.dict.parseFreq(FREQ_TXT, 'es'), ['de', 'que', 'no', 'la', 'el', 'perro', 'qué']);
  assert.equal(SL.dict.freqUrl('es'), 'https://raw.githubusercontent.com/hermitdave/FrequencyWords/master/content/2018/es/es_50k.txt');
  assert.match(SL.dict.freqUrl('pt'), /\/pt_br\/pt_br_50k\.txt$/);
  assert.match(SL.dict.freqUrl('zh-TW'), /\/zh_tw\/zh_tw_50k\.txt$/);
  assert.match(SL.dict.freqUrl('ja'), /\/ja\/ja_full\.txt$/);
  assert.match(SL.dict.freqUrl('fil'), /\/tl\/tl_full\.txt$/);
  assert.match(SL.dict.freqUrl('hi'), /\/hi\/hi_full\.txt$/); // no 50k list for smaller corpora
  assert.equal(SL.dict.freqUrl('sw'), '');
});

test('frequency: the list downloads once, ranks come from memory, missing words are null', async () => {
  await reset();
  routes = [[/raw\.githubusercontent\.com\/hermitdave\/FrequencyWords\/master\/content\/2018\/es\/es_50k\.txt/, () => new Response(FREQ_TXT, { status: 200 })]];
  const r = await send('freq', { lang: 'es', words: ['Perro', 'de', 'xyzzy'] });
  assert.equal(r.ok, true);
  assert.deepEqual(r.data.ranks, { Perro: 6, perro: 6, de: 1, xyzzy: null });
  assert.equal(local['fq:es'], 'de\nque\nno\nla\nel\nperro\nqué', 'kept as one string (storage.local without IndexedDB)');
  const r2 = await send('freq', { lang: 'es', words: ['qué'] });
  assert.deepEqual(r2.data.ranks, { 'qué': 7 });
  assert.equal(calls.length, 1);
  const none = await send('freq', { lang: 'sw', words: ['mbwa'] });
  assert.deepEqual(none.data, { ranks: {}, unavailable: true });
});

test('frequency: Serbian Cyrillic words are found in the Latin list', async () => {
  await reset();
  routes = [[/\/sr\/sr_50k\.txt/, () => new Response('da 10\nje 9\nšta 8\n', { status: 200 })]];
  const r = await send('freq', { lang: 'sr', words: ['шта', 'je'] });
  assert.deepEqual(r.data.ranks, { 'шта': 3, 'šta': 3, je: 2 });
});

// ======================================================================= gender
const head = (lang, pos, genders, extra = '') =>
  `<h2 id="${lang}">${lang}</h2><h4 id="${pos}">${pos}</h4><p><span class="headword-line" data-mw='{"x":"(y)"}'><strong class="headword">w</strong> ` +
  genders.map((g) => `<span class="gender"><abbr title="${g} gender">${g[0]}</abbr></span>`).join(' or ') +
  ` ${extra}</span></p><ol><li>sense</li></ol>`;

test('gender from Wiktionary’s HTML: the right language, the noun’s headword, not its other forms', () => {
  const G = SL.dict.genderFromHtml;
  const page = head('English', 'Noun', []) + head('Italian', 'Noun', ['masculine']) + head('Spanish', 'Noun', ['feminine'], '(<i>plural</i> casas, <span class="gender"><abbr title="masculine gender">m</abbr></span>)');
  assert.equal(G(page, 'es'), 'f');
  assert.equal(G(page, 'it'), 'm');
  assert.equal(G(page, 'fr'), '');
  assert.equal(G(head('Spanish', 'Noun', ['masculine', 'feminine']), 'es'), 'm/f');
  assert.equal(G(head('Swedish', 'Noun', ['common']), 'sv'), 'c');
  assert.equal(G(head('Dutch', 'Noun_2', ['neuter']), 'nl'), 'n');
  assert.equal(G(head('Norwegian_Bokmål', 'Noun', ['masculine']), 'no'), 'm');
  assert.equal(G(head('Spanish', 'Adjective', ['masculine']), 'es'), '', 'only nouns');
  assert.equal(G(head('Spanish', 'Verb', []) + '<h4 id="Noun_3">Noun</h4><p><span class="headword-line"><span class="gender"><abbr title="feminine gender">f</abbr></span></span></p>', 'es'), 'f');
});

test('gender message: German nouns asked with a capital, ≤ 10 new words a call, cached', async () => {
  await reset();
  routes = [
    [/page\/html\/Hund\?/, () => new Response(head('German', 'Noun', ['masculine']), { status: 200, headers: { 'content-type': 'text/html' } })],
    [/page\/html\/Katze\?/, () => new Response(head('German', 'Noun', ['feminine']), { status: 200 })],
    [/page\/html\/[^?]+\?/, () => new Response('', { status: 404 })],
  ];
  const r = await send('gender', { lang: 'de', word: 'Hund', words: ['Hund', 'katze', 'schnell'] });
  assert.deepEqual(r.data, { Hund: 'm', hund: 'm', katze: 'f', schnell: null });
  assert.equal(calls.find((c) => /Hund/.test(c.url)).opts.headers['Api-User-Agent'].startsWith('Subling'), true);
  calls.length = 0;
  const r2 = await send('gender', { lang: 'de', words: ['hund'] });
  assert.deepEqual(r2.data, { hund: 'm' });
  assert.equal(calls.length, 0);
  const many = Array.from({ length: 25 }, (_, i) => 'wort' + i);
  const r3 = await send('gender', { lang: 'de', words: many });
  assert.equal(Object.keys(r3.data).length, 10, 'the rest is left for later calls');
  const none = await send('gender', { lang: 'ja', words: ['犬'] });
  assert.deepEqual(none.data, { '犬': null });
  await new Promise((res) => setTimeout(res, 1700));
  assert.equal(local['gd:de'].hund, 'm');
});

// ======================================================================= openPage
test('openPage opens only Subling’s own pages', async () => {
  created.length = 0;
  assert.equal((await send('openPage', { path: 'library/library.html' })).ok, true);
  assert.equal((await send('openPage', { path: 'options/options.html#anki' })).ok, true);
  assert.equal((await send('openPage', { path: '/reader/reader.html' })).ok, true);
  assert.deepEqual(created, ['chrome-extension://id/library/library.html', 'chrome-extension://id/options/options.html#anki', 'chrome-extension://id/reader/reader.html']);
  for (const bad of ['popup/popup.html', '../library/library.html', 'https://evil.example/', 'options/options.html#"><script>', 'library/library.html?x=1', '', null]) {
    const r = await send('openPage', { path: bad });
    assert.equal(r.ok, false, String(bad));
  }
  assert.equal(created.length, 3);
});

test('readings: Japanese words led by 大 多 通 … get "oo" (おお), not ō (おう)', () => {
  assert.equal(SL.jaOo('Ōkī', '大きい'), 'Ookī');
  assert.equal(SL.jaOo('tōru', '通る'), 'tooru');
  assert.equal(SL.jaOo('Tōkyō', '東京'), 'Tōkyō');
  assert.equal(SL.jaOo('Daitōryō', '大統領'), 'Daitōryō');
});

test('gender of an inflected form comes from its lemma (Häuser → Haus)', async () => {
  await reset();
  const form = '<h2 id="German">German</h2><h3 id="Noun">Noun</h3><p><span class="headword-line"><strong>Häuser</strong></span></p><ol><li><span class="form-of-definition use-with-mention"><a rel="mw:WikiLink" href="./Appendix:Glossary#plural">plural</a> of <a rel="mw:WikiLink" href="./Haus#German" title="Haus">Haus</a></span></li></ol>';
  assert.equal(SL.dict.formOfFromHtml(form, 'de'), 'Haus');
  routes = [
    [/page\/html\/H%C3%A4user\?/, () => new Response(form, { status: 200 })],
    [/page\/html\/Haus\?/, () => new Response(head('German', 'Noun', ['neuter']), { status: 200 })],
  ];
  assert.deepEqual(await SL.dict.gender('de', ['häuser']), { 'häuser': 'n' });
});

// ======================================================================= native speakers' recordings
const WT_CHIEN = `==French==
===Pronunciation===
* {{fr-IPA}}
* {{audio|fr|Fr-chien.ogg|a=France}}
* {{audio|fr|LL-Q150 (fra)-DenisdeShawi-chien.wav|a=<<Canada>> (<<Shawinigan>>)}}
* {{audio|fr|Fr-un chien-fr-ouest.ogg|a=[[w:Western France|Western France]]}}
===Noun===
{{fr-noun|m}}

==Norman==
* {{audio|nrf|Nrf-chien.ogg}}
`;
const WT_PERRO = `==Spanish==
===Pronunciation===
{{es-pr|+<audio:LL-Q1321 (spa)-Marreromarco-perro.wav<a:Spain>>}}
===Noun===
`;

test('recordings: only the language’s own section, the word first, accents kept', () => {
  const fr = SL.dict.audioFiles(WT_CHIEN, ['French'], 'chien');
  assert.deepEqual(fr.map((x) => x.file), ['Fr-chien.ogg', 'LL-Q150 (fra)-DenisdeShawi-chien.wav', 'Fr-un chien-fr-ouest.ogg']);
  assert.deepEqual(fr.map((x) => x.accent), ['France', 'Canada (Shawinigan)', 'Western France']);
  assert.deepEqual(SL.dict.audioFiles(WT_CHIEN, ['Norman'], 'chien').map((x) => x.file), ['Nrf-chien.ogg']);
  assert.deepEqual(SL.dict.audioFiles(WT_CHIEN, ['Spanish'], 'chien'), []);
  // inside a pronunciation template, as Spanish entries have them
  assert.deepEqual(SL.dict.audioFiles(WT_PERRO, ['Spanish'], 'perro'), [{ file: 'LL-Q1321 (spa)-Marreromarco-perro.wav', accent: 'Spain' }]);
});

test('recordings: Commons paths (md5 of the name) and their MP3 copies', async () => {
  const { createHash } = await import('node:crypto');
  for (const s of ['', 'abc', 'x'.repeat(55), 'y'.repeat(64), 'Ru-собака.ogg', '日本'.repeat(40)]) assert.equal(SL.dict.md5(s), createHash('md5').update(s).digest('hex'));
  assert.deepEqual(SL.dict.commonsUrls('LL-Q150 (fra)-GrandCelinien-chien.wav'), {
    orig: 'https://upload.wikimedia.org/wikipedia/commons/a/a3/LL-Q150_(fra)-GrandCelinien-chien.wav',
    mp3: 'https://upload.wikimedia.org/wikipedia/commons/transcoded/a/a3/LL-Q150_(fra)-GrandCelinien-chien.wav/LL-Q150_(fra)-GrandCelinien-chien.wav.mp3',
  });
  assert.equal(SL.dict.commonsUrls('fr-chien.ogg').orig, 'https://upload.wikimedia.org/wikipedia/commons/7/7c/Fr-chien.ogg'); // first letter capitalised, as Commons does
});

test('recordings: lookup.audio asks Wiktionary once, tries the lower-case page, plays the MP3 copy (or the file)', async () => {
  await reset();
  routes = [
    [/action=parse&page=Chien&/, () => json({ parse: { wikitext: '==German==\n' } })],
    [/action=parse&page=chien&/, () => json({ parse: { wikitext: WT_CHIEN } })],
    [/action=parse&page=xyzzy&/, () => json({ error: { code: 'missingtitle' } })],
  ];
  const r = await send('lookup.audio', { word: 'Chien', lang: 'fr' });
  assert.equal(r.ok, true);
  assert.equal(r.data[0].file, 'Fr-chien.ogg');
  assert.equal(r.data.length, 3);
  await send('lookup.audio', { word: 'Chien', lang: 'fr' });
  assert.equal(count(/action=parse&page=chien&/), 1, 'cached');
  assert.deepEqual((await send('lookup.audio', { word: 'xyzzy', lang: 'fr' })).data, []);

  const played = [];
  globalThis.Audio = class { constructor(src) { this.src = src; played.push(src.slice(0, 22)); } async play() {} };
  const mp3 = new Uint8Array(400).fill(7);
  routes = [[/transcoded\/7\/7c\/Fr-chien\.ogg\/Fr-chien\.ogg\.mp3$/, () => new Response(mp3, { status: 200 })]];
  assert.equal((await send('audio.native', { file: 'Fr-chien.ogg' })).ok, true);
  assert.deepEqual(played, ['data:audio/mpeg;base64']);
  // no MP3 copy yet (a new upload): the WAV itself
  routes = [[/commons\/a\/a3\/LL-Q150_\(fra\)-GrandCelinien-chien\.wav$/, () => new Response(mp3, { status: 200 })]];
  assert.equal((await send('audio.native', { file: 'LL-Q150 (fra)-GrandCelinien-chien.wav' })).ok, true);
  assert.equal(played[1], 'data:audio/wav;base64,');
  // nothing at all: a clear error (the card then reads the word aloud)
  routes = [];
  const bad = await send('audio.native', { file: 'Fr-nothing.ogg' });
  assert.equal(bad.ok, false);
  assert.match(bad.error, /recording is unavailable/);
  delete globalThis.Audio;
});

// ======================================================================= word level
test('word level: SL.levelWords reads the per-language level (0–5)', () => {
  assert.deepEqual(SL.WORD_LEVELS, [0, 250, 1000, 2500, 5000, 10000]);
  assert.equal(SL.levelWords({ knownLevel: { es: 3 } }, 'es'), 2500);
  assert.equal(SL.levelWords({ knownLevel: { es: 3 } }, 'fr'), 0);
  assert.equal(SL.levelWords({ knownLevel: { es: 9 } }, 'es'), 10000, 'clamped');
  assert.equal(SL.levelWords({}, 'es'), 0);
  assert.deepEqual(SL.DEFAULTS.knownLevel, {});
});

test('word level: the graph bands count your marks; words.top gives the level’s words; nothing is marked', async () => {
  await reset();
  const words = Array.from({ length: 6000 }, (_, i) => 'w' + i);
  const was = SL.dict.topWords;
  SL.dict.topWords = async (lang, n) => words.slice(0, n);
  try {
    local['w:it'] = { w3: 2, w4: 1, w300: 2 };
    const r = await send('words.levelBands', { lang: 'it' });
    assert.equal(r.ok, true, r.error);
    assert.deepEqual(
      r.data.bands.map((b) => [b.level, b.from, b.to, b.total, b.known, b.learning]),
      [[1, 1, 250, 250, 1, 1], [2, 251, 1000, 750, 1, 0], [3, 1001, 2500, 1500, 0, 0], [4, 2501, 5000, 2500, 0, 0], [5, 5001, 6000, 1000, 0, 0]],
      'a short list: the last band is cut to it'
    );
    assert.equal(r.data.undo, 0);
    const t = await send('words.top', { lang: 'it', n: 1000 });
    assert.equal(t.data.words.length, 1000);
    assert.equal(t.data.words[0], 'w0');
    assert.equal((await send('words.top', { lang: 'it', n: 99999 })).data.words.length, 6000, 'at most the top level');
    assert.deepEqual(local['w:it'], { w3: 2, w4: 1, w300: 2 }, 'the word list is untouched');
    // Words the old "most common" step marked are offered for undo on the graph.
    await send('words.knowTop', { lang: 'it', n: 250 });
    assert.equal((await send('words.levelBands', { lang: 'it' })).data.undo, 248, 'every word of the first 250 but the two with a status');
    assert.equal((await send('words.knowTop.undo', { lang: 'it' })).data.removed, 248);
    assert.equal((await send('words.levelBands', { lang: 'it' })).data.undo, 0);
  } finally {
    SL.dict.topWords = was;
  }
});

test('word families: forms kept only when they cannot take a wrong word\'s status', () => {
  // ranks: the 150 most common words first, then the rest
  const order = Array.from({ length: 150 }, (_, i) => 'top' + i).concat(['ser', 'es', 'comer', 'comemos', 'comió', 'casa', 'casas', 'casar', 'fue', 'ir', 'nada', 'nadar', 'perro', 'perros']);
  for (let i = 0; i < 5000; i++) order.push('filler' + i);
  order.push('rarebase');
  const ranks = new Map(order.map((w, i) => [w, i + 1]));
  ranks.set('nadar', 9000); // 30× rarer than nada
  ranks.set('top0', 1);
  const text = '﻿' + [
    'comer\tcomemos', 'comer\tComió', 'comer\tcomeríamos', // comeríamos: not in the frequency list
    'casar\tcasa', 'casa\tcasas', // casa is a base form itself
    'ir\tfue', 'ser\tfue', // two bases
    'nadar\tnada', // far more frequent than its base
    'top0\tes', // a form of one of the 150 most common words
    'perro\tperros',
  ].join('\r\n');
  const out = SL.dict.parseFamilies(text, 'es', ranks).split('\n').sort();
  assert.deepEqual(out, ['casas\tcasa', 'comemos\tcomer', 'comió\tcomer', 'perros\tperro']);
});

test('word families: a form takes its base form\'s status, or the one two of its forms share', () => {
  const fam = new Map([['comemos', 'comer'], ['comes', 'comer'], ['comió', 'comer'], ['perros', 'perro'], ['gatos', 'gato'], ['gatas', 'gato'], ['nombres', 'nombre']]);
  const r = (map, times) => SL.familyResolver(map, fam, times);
  // the base form known: every form known
  assert.deepEqual(r({ comer: 2 })('comemos'), { status: 2, base: 'comer' });
  // one form alone passes nothing on
  assert.equal(r({ comes: 2 })('comemos'), null);
  assert.equal(r({ comes: 2 })('comer'), null);
  // two forms: the others and the base form take it (Learning when they differ)
  assert.deepEqual(r({ comes: 2, comió: 2 })('comemos'), { status: 2, base: 'comer' });
  assert.deepEqual(r({ comes: 2, comió: 2 })('comer'), { status: 2, base: 'comer' });
  assert.deepEqual(r({ comes: 1, comió: 2 })('comemos'), { status: 1, base: 'comer' });
  // a word's own status, and New set by hand (a time without a status), win
  assert.equal(r({ comer: 2, comemos: 1 })('comemos'), null);
  assert.equal(r({ comer: 2 }, { comemos: 5 })('comemos'), null);
  // an ignored base form passes nothing on, nor does New or a word outside any family
  assert.equal(r({ gato: 3, gatas: 2, gatos: 2 })('gatos'), null);
  assert.equal(r({ nombre: 3 })('nombres'), null);
  assert.equal(r({ comer: 2 })('mesa'), null);
});

test('word families: downloaded once, cut down and kept; New on an inherited form is kept New', async () => {
  await reset();
  const freq = ['de 900', 'que 800'].concat(Array.from({ length: 200 }, (_, i) => `x${String.fromCharCode(97 + (i % 26))}${String.fromCharCode(97 + Math.floor(i / 26))} 100`), ['gat 50', 'gats 40', 'menjar 30', 'mengem 20']).join('\n');
  routes = [
    [/FrequencyWords.*\/ca\//, () => new Response(freq)],
    [/lemmatization-ca\.txt/, () => new Response('gat\tgats\r\nmenjar\tmengem\r\nmenjar\tmengéssim\r\n')],
  ];
  try {
    const r = await send('words.families', { lang: 'ca' });
    assert.equal(r.ok, true, r.error);
    assert.deepEqual(r.data.pairs.trim().split('\n').sort(), ['gats\tgat', 'mengem\tmenjar']);
    await send('words.families', { lang: 'ca' });
    assert.equal(count(/lemmatization-ca/), 1, 'one download');
    assert.equal(count(/lemmatization-ja|lemmatization-xx/), 0);
    assert.equal((await send('words.families', { lang: 'ja' })).data.pairs, '', 'no list for Japanese');
    // New set by hand on a form with no status of its own: a change time, so it stays New
    await send('words.set', { lang: 'ca', words: ['gats'], status: 0, explicit: true });
    assert.ok(local['wt:ca'] && local['wt:ca'].gats > 0);
    assert.equal('gats' in (local['w:ca'] || {}), false);
    // explicit names the words: the others in the same set keep following their family
    await send('words.set', { lang: 'ca', words: ['mengem', 'mengéssim'], status: 0, explicit: ['mengem'] });
    assert.ok(local['wt:ca'].mengem > 0);
    assert.equal('mengéssim' in local['wt:ca'], false, 'only the words named');
  } finally {
    routes = [];
  }
});

test('word translation that fits the line: the usual one, else the meaning the line has', () => {
  const alts = ['course', 'class', 'lesson', 'price', 'flow'];
  assert.equal(SL.pickGloss('course', alts, 'For your first class.'), 'class');
  assert.equal(SL.pickGloss('course', alts, 'Of course you can.'), 'course', 'the usual one when the line has it');
  assert.equal(SL.pickGloss('course', alts, 'Lessons start today.'), 'lesson', 'another ending: lesson / lessons');
  assert.equal(SL.pickGloss('course', alts, 'Nothing to see here.'), 'course', 'none fits: the usual one');
  assert.equal(SL.pickGloss('course', [], 'For your first class.'), 'course');
  assert.equal(SL.pickGloss('to eat', ['eat', 'have dinner'], 'We have dinner at eight.'), 'have dinner', 'a phrase, whole');
  assert.equal(SL.pickGloss('to eat', ['eat'], 'They are eating.'), 'to eat', 'to eat fits eating');
  assert.equal(SL.pickGloss('图书馆', ['书店'], '我去书店'), '书店', 'scripts without spaces');
  assert.equal(SL.glossFits('Cats.')('cat'), false, 'a short word only counts as it is');
  assert.equal(SL.glossFits('A cat.')('cat'), true);
});

test('word translation that fits the line: other meanings asked once per word, then kept', async () => {
  await reset();
  routes = [[GOOGLE, (u) => {
    const q = decodeURIComponent((u.match(/[?&]q=([^&]*)/) || [])[1] || '');
    return json({ sentences: [{ trans: q === 'cours' ? 'course' : 'x', orig: q }], dict: q === 'cours' ? [{ pos: 'noun', entry: [{ word: 'course', score: 0.5 }, { word: 'class', score: 0.2 }, { word: 'lesson', score: 0.1 }] }] : [], src: 'fr' });
  }]];
  try {
    const r = await send('glossAlts', { words: ['cours'], sl: 'fr', tl: 'en' });
    assert.equal(r.ok, true, r.error);
    assert.deepEqual(r.data.cours, ['course', 'class', 'lesson']);
    const n = calls.length;
    await send('glossAlts', { words: ['cours'], sl: 'fr', tl: 'en' });
    assert.equal(calls.length, n, 'kept: no second request');
  } finally {
    routes = [];
  }
});

test('cards: remembered three weeks out, the card’s word becomes Known (once, not over Ignored)', async () => {
  const now = Date.now();
  const review = (ivl) => ({ state: 'review', due: now, ivl, ease: 2.5, step: 0, reps: 6, lapses: 0, last: now - ivl * 864e5, stab: ivl, diff: 5 });
  await send('words.set', { lang: 'es', words: ['alcachofa'], status: 1 });
  const c = await SL.cards.add({ word: 'Alcachofa', sentence: 'Una alcachofa grande.', lang: 'es' });
  await SL.cards.update(c.id, { srs: review(12) });
  let r = await send('cards.grade', { id: c.id, grade: 3 });
  assert.equal(r.ok, true, r.error);
  assert.ok(r.data.card.srs.ivl >= 21, String(r.data.card.srs.ivl));
  assert.equal(r.data.known.word, 'alcachofa');
  assert.equal(r.data.known.was, 1);
  assert.equal(local['w:es'].alcachofa, 2);
  // already mature: no second time
  r = await send('cards.grade', { id: c.id, grade: 3 });
  assert.equal(r.data.known, undefined);
  // a word you ignore stays ignored; the setting off leaves words alone
  await send('words.set', { lang: 'es', words: ['alcachofa'], status: 3 });
  await SL.cards.update(c.id, { srs: review(12) });
  r = await send('cards.grade', { id: c.id, grade: 3 });
  assert.equal(r.data.known, undefined);
  assert.equal(local['w:es'].alcachofa, 3);
  await send('words.set', { lang: 'es', words: ['alcachofa'], status: 1 });
  await SL.setSettings({ cardsKnown: false });
  await SL.cards.update(c.id, { srs: review(12) });
  r = await send('cards.grade', { id: c.id, grade: 3 });
  assert.equal(r.data.known, undefined);
  assert.equal(local['w:es'].alcachofa, 1);
  await SL.setSettings({ cardsKnown: true });
  await SL.cards.remove(c.id);
});

test('cards: Undo of a word a card marked Known puts back its status, its change time and the day’s count', async () => {
  const now = Date.now();
  const review = (ivl) => ({ state: 'review', due: now, ivl, ease: 2.5, step: 0, reps: 6, lapses: 0, last: now - ivl * 864e5, stab: ivl, diff: 5 });
  delete (local['w:es'] || {}).berenjena;
  delete (local['wt:es'] || {}).berenjena;
  const c = await SL.cards.add({ word: 'berenjena', sentence: 'Una berenjena.', lang: 'es' });
  await SL.cards.update(c.id, { srs: review(12) });
  const knownToday = async () => ((await send('activity.get', { lang: 'es' })).data.today || {}).known || 0;
  const k0 = await knownToday();
  const r = await send('cards.grade', { id: c.id, grade: 3 });
  assert.deepEqual(r.data.known, { word: 'berenjena', lang: 'es', was: 0, time: null });
  assert.equal(await knownToday(), k0 + 1);
  await send('words.restore', { lang: 'es', word: 'berenjena', status: 0, time: null, undoKnown: true });
  assert.equal('berenjena' in local['w:es'], false);
  assert.equal('berenjena' in (local['wt:es'] || {}), false, 'no change time: it follows its family again');
  assert.equal(await knownToday(), k0);
  await SL.cards.remove(c.id);
});

test('Anki import: furigana and sounds stripped, a missing field is an error, words only ever go up', async () => {
  const notes = {
    1: { noteId: 1, fields: { Front: { value: 'x', order: 0 }, Word: { value: '<b>Comer</b> [sound:comer.mp3]', order: 1 } } }, // mature
    2: { noteId: 2, fields: { Word: { value: 'perro', order: 0 } } }, // young, but Known here
    3: { noteId: 3, fields: { Word: { value: 'gato', order: 0 } } }, // young, ignored here
    4: { noteId: 4, fields: { Word: { value: 'casa', order: 0 } } }, // young, new here
    5: { noteId: 5, fields: { Word: { value: 'mesa', order: 0 } } }, // mature, learning here
    6: { noteId: 6, fields: { Other: { value: 'una frase corta', order: 0 } } }, // no Word field: skipped
  };
  const asked = [];
  routes = [
    [/127\.0\.0\.1:8765/, (u, o) => {
      const { action, params } = JSON.parse(o.body);
      asked.push(action);
      if (action === 'findNotes') return json({ result: /prop:ivl>=21/.test(params.query) ? [1, 5] : [1, 2, 3, 4, 5, 6], error: null });
      if (action === 'notesInfo') return json({ result: params.notes.map((n) => notes[n]), error: null });
      return json({ result: null, error: 'unsupported' });
    }],
  ];
  await send('words.set', { lang: 'es', words: ['perro'], status: 2 });
  await send('words.set', { lang: 'es', words: ['gato'], status: 3 });
  await send('words.set', { lang: 'es', words: ['mesa'], status: 1 });
  await send('words.set', { lang: 'es', words: ['casa'], status: 0 });
  const r = await send('anki.importKnown', { query: 'deck:Spanish', field: 'Word', lang: 'es' });
  assert.equal(r.ok, true, r.error);
  assert.deepEqual(r.data, { known: 2, learning: 1, notes: 6 });
  assert.equal(local['w:es'].comer, 2);
  assert.equal(local['w:es'].mesa, 2);
  assert.equal(local['w:es'].perro, 2, 'Known stays Known');
  assert.equal(local['w:es'].gato, 3, 'Ignored stays Ignored');
  assert.equal(local['w:es'].casa, 1);
  assert.equal(local['w:es']['una frase corta'], undefined);
  const bad = await send('anki.importKnown', { query: 'deck:Spanish', field: 'Wort', lang: 'es' });
  assert.equal(bad.ok, false);
  assert.match(bad.error, /field called “Wort”/);
  assert.equal(SL.anki.fieldWord(' 食[た]べる', 'ja'), '食べる');
  assert.equal(SL.anki.fieldWord('毎朝[まいあさ] パン', 'ja'), '毎朝パン');
  assert.equal(SL.anki.fieldWord('学习[xué xí]', 'zh'), '学习');
  assert.equal(SL.anki.fieldWord('el [la] casa', 'es'), 'el [la] casa');
  routes = [];
});

test('cards: Undo of an answer takes the day’s review (and recalled/forgot) back', async () => {
  const now = Date.now();
  const c = await SL.cards.add({ word: 'ciruela', sentence: 'Una ciruela.', lang: 'es' });
  await SL.cards.update(c.id, { srs: { state: 'review', due: now, ivl: 3, ease: 2.5, step: 0, reps: 4, lapses: 0, last: now - 3 * 864e5, stab: 3, diff: 5 } });
  const today = async () => (await send('activity.get', { lang: 'es' })).data.today || {};
  const t0 = await today();
  const r = await send('cards.grade', { id: c.id, grade: 1 });
  const t1 = await today();
  assert.equal(t1.reviews, (t0.reviews || 0) + 1);
  assert.equal(t1.forgot, (t0.forgot || 0) + 1);
  const p = r.data.prev;
  const u = await send('cards.update', { id: c.id, patch: { srs: p.srs, intro: p.intro, suspended: p.suspended }, undone: 1 });
  assert.equal(u.ok, true, u.error);
  assert.equal(u.data.srs.state, 'review');
  const t2 = await today();
  assert.equal(t2.reviews || 0, t0.reviews || 0);
  assert.equal(t2.forgot || 0, t0.forgot || 0);
  await SL.cards.remove(c.id);
});

test('words named like Object.prototype properties ("constructor", "toString") keep their status', async () => {
  const fam = new Map([['constructors', 'constructor']]);
  assert.equal(SL.familyResolver({}, fam, {})('constructor'), null, 'no status inherited from Object.prototype');
  assert.equal(SL.familyResolver({}, new Map(), { tostring: 1 })('valueof'), null);
  assert.deepEqual(SL.familyResolver({ constructor: 2, constructors: 2 }, new Map([['constructores', 'constructor']]), {})('constructores'), { status: 2, base: 'constructor' });
  const m = SL.wordMap(JSON.parse('{"constructor":2,"__proto__":1}'));
  assert.equal(m.constructor, 2);
  assert.equal(m.__proto__, 1);
  assert.equal(m.toString, undefined);
  assert.equal('valueOf' in m, false);
  delete local['w:en'];
  delete local['wt:en'];
  // set to New by hand without a status of its own: a change time is recorded ("constructor" in {} is true)
  await send('words.set', { lang: 'en', words: ['valueOf'], status: 0, explicit: true });
  assert.ok(local['wt:en'] && local['wt:en'].valueof > 0, 'change time recorded');
  const r = await send('words.set', { lang: 'en', words: ['constructor', 'toString'], status: 2 });
  assert.equal(r.ok, true, r.error);
  assert.equal(local['w:en'].constructor, 2);
  assert.equal(local['w:en'].tostring, 2);
  await send('seen.add', { lang: 'en', words: [['constructor', 'constructor', 2, 'A constructor builds.'], ['__proto__', '__proto__', 1]] });
  const s = await send('seen.get', { lang: 'en', word: 'constructor' });
  assert.deepEqual(s.data, { n: 2, spelling: 'constructor', example: 'A constructor builds.' });
  assert.equal(Object.keys(local['seen:en']).includes('__proto__'), false);
  assert.equal((await send('seen.get', { lang: 'en', word: 'toString' })).data, null);
  delete local['w:en'];
  delete local['wt:en'];
  delete local['seen:en'];
});

test('content scripts on web pages reach only what they need: no sync token, Anki reads, deck or lists', async () => {
  const sendAs = (sender, type, data) => new Promise((resolve) => msgHandlers[0](Object.assign({ type }, data), sender, resolve));
  const page = { url: 'https://evil.example/watch', tab: { id: 7 }, frameId: 0 };
  const ownPage = { url: 'chrome-extension://id/options/options.html', tab: { id: 8 } };
  local.syncConfig = { token: 'ghp_secret', gistId: 'g1', auto: true };
  try {
    for (const [type, data] of [
      ['sync.config.set', { token: 'ghp_attacker' }],
      ['sync.status', {}],
      ['sync.now', {}],
      ['sync.disconnect', {}],
      ['cards.list', {}],
      ['anki.exportQueue', {}],
      ['anki.importKnown', { lang: 'es', query: 'deck:*' }],
      ['anki.call', { action: 'findNotes', params: { query: 'deck:*' } }],
      ['anki.call', { action: 'guiBrowse', params: { query: 'deck:*' } }],
      ['capture.allow', { tabId: 3 }],
      ['recent.list', {}],
      ['stats.words', { lang: 'es' }],
    ]) {
      const r = await sendAs(page, type, data);
      assert.equal(r && r.ok, false, type + ' refused from a web page');
    }
    assert.equal(local.syncConfig.token, 'ghp_secret', 'token unchanged');
    // a type that is no handler of its own ("constructor" is Object.prototype's) gets no answer here
    assert.equal(msgHandlers[0]({ type: 'constructor' }, {}, () => assert.fail('answered')), false);
    // the same from Subling's own page (in a tab) and from the popup works
    const st = await sendAs(ownPage, 'sync.status', {});
    assert.equal(st.ok, true, st.error);
    assert.equal(st.data.gistId, 'g1');
    assert.equal(JSON.stringify(st.data).includes('ghp_'), false, 'the status never carries the token');
    assert.equal((await sendAs({ url: 'chrome-extension://id/popup/popup.html' }, 'stats.words', { lang: 'es' })).ok, true);
    // what the overlay needs still works from a page
    assert.equal((await sendAs(page, 'words.set', { lang: 'es', words: ['zanahoria'], status: 1 })).ok, true);
    assert.equal(local['w:es'].zanahoria, 1);
  } finally {
    delete local.syncConfig;
  }
});

test('fetchText is a plain anonymous GET of an http(s) address: no method, body or headers from the message', async () => {
  routes = [[/subs\.example\/a\.vtt/, () => new Response('WEBVTT\n\n00:00.000 --> 00:01.000\nHola')]];
  try {
    calls.length = 0;
    const r = await send('fetchText', { url: 'https://subs.example/a.vtt', init: { method: 'POST', body: '{"action":"deleteDecks"}', headers: { 'X-A': '1' }, credentials: 'include' } });
    assert.equal(r.ok, true, r.error);
    const c = calls.find((x) => /subs\.example/.test(x.url));
    assert.equal(c.opts.method, undefined);
    assert.equal(c.opts.body, undefined);
    assert.equal(c.opts.headers, undefined);
    assert.equal(c.opts.credentials, 'omit');
    assert.equal((await send('fetchText', { url: 'file:///etc/passwd' })).ok, false);
  } finally {
    routes = [];
  }
});

test('fetchText for a web page never reaches this computer or the local network (AnkiConnect, routers)', async () => {
  const sendAs = (sender, type, data) => new Promise((resolve) => msgHandlers[0](Object.assign({ type }, data), sender, resolve));
  const page = { url: 'https://tubitv.com/movies/1', tab: { id: 7, url: 'https://tubitv.com/movies/1' } };
  routes = [[/./, () => new Response('WEBVTT\n\n00:00.000 --> 00:01.000\nHola')]];
  try {
    for (const url of [
      'http://127.0.0.1:8765/', 'http://localhost:8765', 'http://2130706433/', 'http://0x7f.1/', 'http://[::1]:8765/', 'http://[::ffff:127.0.0.1]/',
      'http://192.168.1.1/', 'http://10.0.0.1/', 'http://172.20.3.4/', 'http://169.254.169.254/latest/meta-data/', 'http://0.0.0.0:8765/',
      'http://router/', 'http://printer.local/', 'http://app.localhost/', 'http://[fe80::1]/', 'http://[fd00::5]/', 'http://user:pw@subs.example/a.vtt',
    ]) {
      calls.length = 0;
      const r = await sendAs(page, 'fetchText', { url });
      assert.equal(r.ok, false, url);
      assert.equal(calls.length, 0, url + ' not requested');
    }
    // subtitle files on the open web still load for any page
    assert.equal((await sendAs(page, 'fetchText', { url: 'https://s.tubi.video/subs/a.srt' })).ok, true);
    assert.equal((await sendAs(page, 'fetchText', { url: 'http://172.32.0.1/a.vtt' })).ok, true, 'outside 172.16/12');
    // a page served from the local network may load its own files; Subling's pages (the Reader) may too
    assert.equal((await sendAs({ url: 'http://127.0.0.1:5000/v.html', tab: { id: 1 } }, 'fetchText', { url: 'http://127.0.0.1:5000/a.vtt' })).ok, true);
    assert.equal((await sendAs({ url: 'chrome-extension://id/reader/reader.html', tab: { id: 2 } }, 'fetchText', { url: 'http://192.168.1.20/article' })).ok, true);
  } finally {
    routes = [];
  }
});
