// The built-in Anki note type against a mock AnkiConnect: fresh install, upgrade from 1.0.0, decks, word cards.
import test from 'node:test';
import assert from 'node:assert/strict';
import { load } from './load.mjs';

const store = {};
globalThis.chrome = {
  storage: {
    sync: { get: async (k) => ({ [k]: store[k] }), set: async (o) => Object.assign(store, o) },
    local: { get: async (k) => ({ [k]: store['local:' + k] }), set: async (o) => Object.entries(o).forEach(([k, v]) => (store['local:' + k] = v)) },
    onChanged: { addListener() {} },
  },
};
const SL = load('shared/langs.js', 'shared/settings.js', 'bg/anki.js');

// ---------- mock AnkiConnect (API v6), strict about parameter shapes ----------
const V1_CSS = '.card{font-family:-apple-system}\n.sl-sentence{font-size:28px}';
const V1 = {
  Front: '<div class="sl-sentence">{{Sentence}}</div>',
  Back: `{{FrontSide}}
<hr id="answer">
{{SentenceAudio}}
<div class="sl-trans">{{SentenceTranslation}}</div>
{{#Word}}<div class="sl-word">{{Word}}<span class="sl-reading">{{Reading}}</span> {{WordAudio}}</div>{{/Word}}
<div class="sl-def">{{Definition}}</div>
{{#Image}}<div class="sl-img">{{Image}}</div>{{/Image}}
{{#Notes}}<div class="sl-notes">{{Notes}}</div>{{/Notes}}
<div class="sl-src">{{Source}}</div>`,
};
const OLD_FIELDS = ['Sentence', 'SentenceTranslation', 'Word', 'Reading', 'Definition', 'Image', 'SentenceAudio', 'WordAudio', 'Source', 'Notes'];

let anki;
const log = [];
function reset(models = {}) {
  anki = { models, decks: ['Default'], notes: [] };
  log.length = 0;
  SL.anki._resetCache();
}
function handle(action, p) {
  const m = (n) => {
    if (!anki.models[n]) throw new Error('model was not found: ' + n);
    return anki.models[n];
  };
  const need = (cond, what) => {
    if (!cond) throw new Error('bad params for ' + action + ': ' + what);
  };
  switch (action) {
    case 'modelNames':
      return Object.keys(anki.models);
    case 'modelFieldNames':
      return m(p.modelName).fields.slice();
    case 'createModel':
      need(p.modelName && Array.isArray(p.inOrderFields) && typeof p.css === 'string' && p.isCloze === false, 'fields');
      need(Array.isArray(p.cardTemplates) && p.cardTemplates.every((t) => t.Name && t.Front && t.Back), 'cardTemplates');
      anki.models[p.modelName] = { fields: p.inOrderFields.slice(), css: p.css, templates: Object.fromEntries(p.cardTemplates.map((t) => [t.Name, { Front: t.Front, Back: t.Back }])) };
      return {};
    case 'modelFieldAdd':
      need(p.modelName && p.fieldName && Number.isInteger(p.index), 'modelFieldAdd');
      m(p.modelName).fields.splice(p.index, 0, p.fieldName);
      return null;
    case 'modelStyling':
      return { css: m(p.modelName).css };
    case 'modelTemplates':
      return JSON.parse(JSON.stringify(m(p.modelName).templates));
    case 'updateModelStyling':
      need(p.model && p.model.name && typeof p.model.css === 'string', 'updateModelStyling');
      m(p.model.name).css = p.model.css;
      return null;
    case 'updateModelTemplates': {
      need(p.model && p.model.name && p.model.templates, 'updateModelTemplates');
      const mod = m(p.model.name);
      for (const [n, t] of Object.entries(p.model.templates)) {
        need(mod.templates[n], 'unknown template ' + n);
        Object.assign(mod.templates[n], t);
      }
      return null;
    }
    case 'modelTemplateAdd': {
      need(p.modelName && p.template && p.template.Name && p.template.Front && p.template.Back, 'modelTemplateAdd');
      const mod = m(p.modelName);
      need(!mod.templates[p.template.Name], 'template exists');
      for (const [, f] of p.template.Front.matchAll(/\{\{[#^/]?([A-Za-z]+)\}\}/g)) need(mod.fields.includes(f) || f === 'FrontSide', 'template uses missing field ' + f);
      mod.templates[p.template.Name] = { Front: p.template.Front, Back: p.template.Back };
      return null;
    }
    case 'deckNames':
      return anki.decks.slice();
    case 'createDeck':
      need(typeof p.deck === 'string', 'createDeck');
      anki.decks.push(p.deck);
      return 1;
    case 'storeMediaFile':
      return p.filename;
    case 'addNote': {
      const n = p.note;
      need(n && n.deckName && n.modelName && n.fields, 'note');
      need(anki.decks.includes(n.deckName), 'deck was not found');
      const mod = m(n.modelName);
      for (const f of Object.keys(n.fields)) need(mod.fields.includes(f), 'unknown field ' + f);
      anki.notes.push(n);
      return anki.notes.length;
    }
    default:
      throw new Error('unsupported action ' + action);
  }
}
SL.net = {
  fetchT: async (url, init) => {
    const { action, params, version } = JSON.parse(init.body);
    assert.equal(version, 6);
    log.push(action);
    let result = null;
    let error = null;
    try {
      result = handle(action, params || {});
    } catch (e) {
      error = e.message;
    }
    return { status: 200, json: async () => ({ result, error }) };
  },
};
SL.dict = { ttsAudio: async () => 'bXAz' };

async function settings(patch) {
  store.settings = Object.assign({ onboarded: true }, patch);
}
const payload = (over) =>
  Object.assign(
    {
      word: '食べる',
      reading: 'たべる',
      sentence: '毎朝パンを食べる。',
      sentenceTranslation: 'I eat bread every morning.',
      definitionHtml: '<div><i>verb</i> eat</div><ol><li>to eat</li></ol>',
      lang: 'ja',
      title: 'Morning <video>',
      url: 'https://www.youtube.com/watch?v=abc',
      time: 75.4,
      image: 'aW1n',
      audio: { data: 'YXVk', ext: 'webm' },
    },
    over || {}
  );

test('fresh install creates the note type with both card types and a versioned stylesheet', async () => {
  reset({ Basic: { fields: ['Front', 'Back'], css: '', templates: { 'Card 1': { Front: '{{Front}}', Back: '{{Back}}' } } } });
  await settings({});
  const r = await SL.anki.addNote(payload());
  const mod = anki.models['Subling Sentence'];
  assert.ok(mod, 'model created');
  assert.deepEqual(mod.fields, OLD_FIELDS.concat('WordCard'));
  assert.deepEqual(Object.keys(mod.templates), ['Sentence', 'Word']);
  assert.match(mod.css, /subling-template v2/);
  assert.equal(r.deck, 'Subling');
  assert.ok(anki.decks.includes('Subling'), 'deck created');
  const n = anki.notes[0];
  assert.equal(n.fields.Sentence, '毎朝パンを<b>食べる</b>。');
  assert.equal(n.fields.Reading, '食[た]べる');
  assert.equal(n.fields.WordCard, '', 'no word card unless asked');
  assert.match(n.fields.Source, /t=75s/);
  assert.match(n.fields.Source, /Morning &lt;video&gt;/);
  assert.match(n.fields.Image, /<img src="subling_/);
  assert.match(n.fields.SentenceAudio, /\[sound:subling_.*\.webm\]/);
  assert.deepEqual(anki.models.Basic.templates['Card 1'], { Front: '{{Front}}', Back: '{{Back}}' }, 'other note types untouched');

  // Second card in the same session: no model checks again.
  log.length = 0;
  await SL.anki.addNote(payload({ word: 'パン', reading: '' }));
  assert.ok(!log.includes('modelNames'), log.join(','));
});

test('upgrade from 1.0.0 keeps fields and notes, updates templates and styling', async () => {
  reset({ 'Subling Sentence': { fields: OLD_FIELDS.slice(), css: V1_CSS, templates: { Sentence: { ...V1 } } } });
  await settings({});
  await SL.anki.addNote(payload());
  const mod = anki.models['Subling Sentence'];
  assert.deepEqual(mod.fields, OLD_FIELDS, 'no schema change while word cards are off');
  assert.deepEqual(Object.keys(mod.templates), ['Sentence']);
  assert.match(mod.css, /subling-template v2/);
  assert.match(mod.templates.Sentence.Front, /sl-sentence" dir="auto"/);
  assert.match(mod.templates.Sentence.Back, /furigana:Reading/);
  assert.ok(log.includes('updateModelTemplates') && log.includes('updateModelStyling'));
  assert.ok(!('WordCard' in anki.notes[0].fields), 'no unknown field sent');

  // Turning word cards on adds the field and the card type, once.
  await settings({ ankiWordCard: true });
  await SL.anki.addNote(payload());
  assert.deepEqual(mod.fields, OLD_FIELDS.concat('WordCard'));
  assert.deepEqual(Object.keys(mod.templates), ['Sentence', 'Word']);
  assert.equal(anki.notes[1].fields.WordCard, '1');
  SL.anki._resetCache();
  log.length = 0;
  await SL.anki.addNote(payload());
  assert.ok(!log.includes('modelTemplateAdd') && !log.includes('modelFieldAdd') && !log.includes('updateModelTemplates'), log.join(','));
});

test('a note type the user edited is left alone', async () => {
  const mine = { Front: '<div class="mine">{{Sentence}}</div>', Back: '{{FrontSide}}<hr id=answer>{{Definition}}' };
  reset({ 'Subling Sentence': { fields: OLD_FIELDS.slice(), css: '.card{color:red}', templates: { Sentence: { ...mine } } } });
  await settings({});
  await SL.anki.addNote(payload());
  const mod = anki.models['Subling Sentence'];
  assert.deepEqual(mod.templates.Sentence, mine);
  assert.equal(mod.css, '.card{color:red}');
  assert.ok(!log.includes('updateModelTemplates'));
});

test('deck: payload deck, then the language deck, then the default deck', async () => {
  reset({});
  await settings({ ankiDeck: 'Mining', ankiDeckByLang: { ja: 'Japanese::Mining' } });
  assert.equal((await SL.anki.addNote(payload())).deck, 'Japanese::Mining');
  assert.equal((await SL.anki.addNote(payload({ lang: 'es', word: 'perro', reading: '', sentence: 'el perro' }))).deck, 'Mining');
  assert.equal((await SL.anki.addNote(payload({ deck: 'Other' }))).deck, 'Other');
  assert.ok(['Japanese::Mining', 'Mining', 'Other'].every((d) => anki.decks.includes(d)));
  assert.equal(SL.deckFor({ ankiDeck: '', ankiDeckByLang: {} }, 'fr'), 'Subling');
  assert.equal(SL.deckFor({ ankiDeck: 'A', ankiDeckByLang: { 'zh-CN': 'Chinese' } }, 'zh-Hans'), 'Chinese');
});

test('a note type deleted in Anki mid-session is created again', async () => {
  reset({});
  await settings({});
  await SL.anki.addNote(payload());
  delete anki.models['Subling Sentence'];
  await SL.anki.addNote(payload());
  assert.ok(anki.models['Subling Sentence']);
  assert.equal(anki.notes.length, 2);
});

test('furigana readings', () => {
  const f = SL.anki.furiganaReading;
  assert.equal(f('食べる', 'たべる', 'ja'), '食[た]べる');
  assert.equal(f('お茶', 'おちゃ', 'ja'), 'お 茶[ちゃ]');
  assert.equal(f('日本語', 'にほんご', 'ja'), '日本語[にほんご]');
  assert.equal(f('カタカナ', 'かたかな', 'ja'), 'かたかな', 'no kanji: unchanged');
  assert.equal(f('食べる', 'taberu', 'ja'), 'taberu');
  assert.equal(f('你好', 'nǐ hǎo', 'zh-CN'), '你好[nǐ hǎo]');
  assert.equal(f('perro', 'ˈpe.ro', 'es'), 'ˈpe.ro');
});

test('the template renders like Anki: sections, furigana, FrontSide, sounds', () => {
  const fields = {
    Sentence: '毎朝パンを<b>食べる</b>。',
    SentenceTranslation: 'I eat bread.',
    Word: '食べる',
    Reading: '食[た]べる',
    Definition: '<i>verb</i> eat',
    Image: '',
    SentenceAudio: '[sound:a.webm]',
    WordAudio: '',
    Source: 'src',
    Notes: '',
    WordCard: '',
  };
  const c = SL.anki.renderCard('Sentence', fields);
  assert.ok(!/\{\{/.test(c.front + c.back), 'no unrendered tags');
  assert.ok(!/sl-img/.test(c.front), 'empty image section dropped');
  assert.match(c.back, /<ruby>食<rt>た<\/rt><\/ruby>べる/);
  assert.ok(c.back.startsWith(c.front), 'FrontSide');
  assert.match(c.back, /replay-button/);
  assert.equal(SL.anki.renderCard('Word', fields).front.trim(), '', 'no word card when WordCard is empty');
  assert.match(SL.anki.renderCard('Word', Object.assign({}, fields, { WordCard: '1' })).front, /sl-big/);
});

test('source links jump to the moment', () => {
  assert.equal(SL.anki.sourceUrl('https://www.youtube.com/watch?v=x', 61.9), 'https://www.youtube.com/watch?v=x&t=61s');
  assert.equal(SL.anki.sourceUrl('https://youtu.be/x', 5), 'https://youtu.be/x?t=5');
  assert.equal(SL.anki.sourceUrl('https://www.netflix.com/watch/1', 5), 'https://www.netflix.com/watch/1');
  assert.equal(SL.anki.sourceUrl('https://www.youtube.com/watch?v=x', null), 'https://www.youtube.com/watch?v=x');
});
