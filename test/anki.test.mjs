// The built-in Anki note type against a mock AnkiConnect: fresh install, upgrades from 1.0.0 and v2, decks, word cards, queue.
import test from 'node:test';
import assert from 'node:assert/strict';
import { load } from './load.mjs';

const store = {};
globalThis.chrome = {
  storage: {
    sync: { get: async (k) => ({ [k]: store[k] }), set: async (o) => Object.assign(store, o) },
    local: {
      get: async (k) => ({ [k]: store['local:' + k] }),
      set: async (o) => {
        // localQuota: bytes storage.local may hold (a browser without unlimitedStorage).
        if (store.localQuota && JSON.stringify(o).length > store.localQuota) throw new Error('QUOTA_BYTES quota exceeded');
        Object.entries(o).forEach(([k, v]) => (store['local:' + k] = v));
      },
    },
    onChanged: { addListener() {} },
  },
};
const SL = load('shared/langs.js', 'shared/settings.js', 'bg/anki.js', 'bg/sync.js');

// ---------- mock AnkiConnect (API v6), strict about parameter shapes ----------
// Exactly as Subling shipped them (git cbc57cb and aaec9c1).
const V1_CSS = ".card{font-family:-apple-system,BlinkMacSystemFont,\"Segoe UI\",\"Hiragino Sans\",\"Noto Sans\",sans-serif;font-size:22px;line-height:1.5;text-align:center;color:#1d1d1f;background:#fff;padding:12px}\n.nightMode.card,.night_mode .card{color:#f2f2f7;background:#1c1c1e}\n.sl-sentence{font-size:28px;margin:12px auto;max-width:900px}\n.sl-sentence b{color:#0a84ff;font-weight:600}\n.sl-trans{color:#6e6e73;font-size:19px;margin:10px auto;max-width:900px}\n.sl-word{font-size:26px;font-weight:600;margin-top:18px}\n.sl-reading{font-weight:400;color:#6e6e73;font-size:18px;margin-left:6px}\n.sl-def{font-size:18px;max-width:760px;margin:8px auto;text-align:left}\n.sl-img img{max-width:min(640px,100%);border-radius:10px;margin-top:14px}\n.sl-notes{font-size:16px;color:#6e6e73;margin-top:10px}\n.sl-src{font-size:13px;color:#8e8e93;margin-top:16px}\n.sl-src a{color:inherit}";
const V2 = {"css":"/* subling-template v2. Subling keeps this note type up to date. To keep your own changes, delete this line. */\n.card{--sl-fg:#1d1d1f;--sl-fg2:#6e6e73;--sl-fg3:#8e8e93;--sl-bg:#fff;--sl-line:rgba(0,0,0,.1);--sl-fill:#f2f2f7;--sl-accent:#0a7cf0;\nfont-family:-apple-system,BlinkMacSystemFont,\"Segoe UI\",Roboto,\"Helvetica Neue\",\"Hiragino Sans\",\"Hiragino Kaku Gothic ProN\",\"Yu Gothic UI\",\"Meiryo\",\"PingFang SC\",\"PingFang TC\",\"Microsoft YaHei\",\"Apple SD Gothic Neo\",\"Malgun Gothic\",\"Noto Sans\",\"Noto Sans CJK JP\",sans-serif;\nfont-size:20px;line-height:1.55;color:var(--sl-fg);background:var(--sl-bg);text-align:center;margin:0;padding:32px 20px 44px;-webkit-text-size-adjust:100%;text-size-adjust:100%}\n.card.nightMode,.card.night_mode,.nightMode .card,.night_mode .card{--sl-fg:#f2f2f7;--sl-fg2:#aeaeb2;--sl-fg3:#8e8e93;--sl-bg:#1c1c1e;--sl-line:rgba(255,255,255,.12);--sl-fill:#2c2c2e;--sl-accent:#4aa3ff}\n.sl{max-width:680px;margin:0 auto}\n.sl-sentence{font-size:30px;line-height:1.5;font-weight:500;letter-spacing:-.005em;overflow-wrap:anywhere;text-wrap:balance}\n.sl-sentence b,.sl-sentence strong{color:var(--sl-accent);font-weight:700}\n.sl-img{margin:22px auto 0}\n.sl-img img{display:block;margin:0 auto;max-width:100%;max-height:42vh;width:auto;height:auto;border-radius:12px;object-fit:contain}\n#answer{border:0;height:1px;background:var(--sl-line);max-width:680px;margin:26px auto}\n.sl-line{font-size:19px;line-height:1.5}\n.sl-line .replay-button{margin:0 6px 0 0;vertical-align:-8px}\n.sl-trans{display:inline;color:var(--sl-fg2);overflow-wrap:anywhere}\n.sl-entry{margin:22px auto 0;max-width:560px;text-align:left;border:1px solid var(--sl-line);border-radius:14px;padding:14px 18px 16px}\n.sl-head{display:flex;align-items:center;flex-wrap:wrap;gap:4px 10px}\n.sl-w{font-size:26px;font-weight:700;line-height:1.3}\n.sl-r{font-size:17px;color:var(--sl-fg2)}\n.sl-head:has(.sl-r ruby) .sl-w,.sl-big:has(.sl-r ruby) .sl-w{display:none}\n.sl-head:has(.sl-r ruby) .sl-r{font-size:26px;font-weight:700;color:var(--sl-fg);line-height:1.6}\nruby rt{font-size:.48em;font-weight:500;color:var(--sl-fg2)}\n.sl-def{font-size:17px;line-height:1.5;margin-top:6px;overflow-wrap:anywhere}\n.sl-def i,.sl-def em{font-style:normal;font-size:12.5px;font-weight:600;color:var(--sl-fg2);background:var(--sl-fill);border-radius:6px;padding:1px 6px;margin-right:4px;vertical-align:1px}\n.sl-def ol,.sl-def ul{margin:6px 0 0;padding-left:1.3em}\n.sl-def li{margin:2px 0}\n.sl-def li::marker{color:var(--sl-fg3)}\n.sl-notes{margin:16px auto 0;max-width:560px;font-size:16px;line-height:1.5;color:var(--sl-fg2)}\n.sl-src{margin-top:24px;font-size:13px;color:var(--sl-fg3)}\n.sl-src a{color:inherit;text-decoration:none;border-bottom:1px solid var(--sl-line)}\n.sl-big{display:flex;flex-direction:column;align-items:center;gap:2px}\n.sl-big .sl-w{font-size:44px;line-height:1.25;font-weight:700;letter-spacing:-.01em}\n.sl-big .sl-r{font-size:20px}\n.sl-big:has(.sl-r ruby) .sl-r{font-size:44px;font-weight:700;color:var(--sl-fg);line-height:1.7}\n.sl-ctx{margin:26px auto 0;max-width:620px}\n.sl-ctx .sl-line{margin-top:6px;font-size:17px}\n.sl-ctx .sl-sentence{font-size:21px;font-weight:400}\n.sl-ctx .sl-img img{max-height:28vh}\n.replay-button{display:inline-flex;vertical-align:middle;margin:0;text-decoration:none}\n.replay-button svg{width:32px;height:32px}\n.replay-button svg circle{fill:var(--sl-fill)!important;stroke:none!important}\n.replay-button svg path{fill:var(--sl-accent)!important;transform-box:fill-box;transform-origin:50% 50%;transform:scale(.42)}\n.sl-head .replay-button svg{width:28px;height:28px}\n@media (max-width:480px){.card{font-size:18px;padding:20px 14px 32px}.sl-sentence{font-size:24px}.sl-line{font-size:17px}.sl-entry{padding:12px 14px 14px;border-radius:12px}.sl-w,.sl-head:has(.sl-r ruby) .sl-r{font-size:23px}.sl-def{font-size:16px}.sl-big .sl-w,.sl-big:has(.sl-r ruby) .sl-r{font-size:36px}#answer{margin:20px auto}}","templates":{"Sentence":{"Front":"<div class=\"sl\">\n<div class=\"sl-sentence\" dir=\"auto\">{{Sentence}}</div>\n{{#Image}}<div class=\"sl-img\">{{Image}}</div>{{/Image}}\n</div>","Back":"{{FrontSide}}\n<hr id=\"answer\">\n<div class=\"sl\">\n<div class=\"sl-line\">{{SentenceAudio}}{{#SentenceTranslation}}<div class=\"sl-trans\" dir=\"auto\">{{SentenceTranslation}}</div>{{/SentenceTranslation}}</div>\n{{#Word}}<div class=\"sl-entry\">\n<div class=\"sl-head\"><span class=\"sl-w\" dir=\"auto\">{{Word}}</span>{{#Reading}}<span class=\"sl-r\">{{furigana:Reading}}</span>{{/Reading}}{{WordAudio}}</div>\n{{#Definition}}<div class=\"sl-def\">{{Definition}}</div>{{/Definition}}\n</div>{{/Word}}\n{{#Notes}}<div class=\"sl-notes\">{{Notes}}</div>{{/Notes}}\n{{#Source}}<div class=\"sl-src\">{{Source}}</div>{{/Source}}\n</div>"},"Word":{"Front":"{{#WordCard}}{{#Word}}<div class=\"sl\"><div class=\"sl-big\"><span class=\"sl-w\" dir=\"auto\">{{Word}}</span></div></div>{{/Word}}{{/WordCard}}","Back":"<div class=\"sl\">\n<div class=\"sl-big\"><span class=\"sl-w\" dir=\"auto\">{{Word}}</span>{{#Reading}}<span class=\"sl-r\">{{furigana:Reading}}</span>{{/Reading}}{{WordAudio}}</div>\n</div>\n<hr id=\"answer\">\n<div class=\"sl\">\n{{#Definition}}<div class=\"sl-entry\"><div class=\"sl-def\">{{Definition}}</div></div>{{/Definition}}\n<div class=\"sl-ctx\">\n<div class=\"sl-sentence\" dir=\"auto\">{{Sentence}}</div>\n<div class=\"sl-line\">{{SentenceAudio}}{{#SentenceTranslation}}<div class=\"sl-trans\" dir=\"auto\">{{SentenceTranslation}}</div>{{/SentenceTranslation}}</div>\n{{#Image}}<div class=\"sl-img\">{{Image}}</div>{{/Image}}\n</div>\n{{#Notes}}<div class=\"sl-notes\">{{Notes}}</div>{{/Notes}}\n{{#Source}}<div class=\"sl-src\">{{Source}}</div>{{/Source}}\n</div>"}}};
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
// Fingerprint of the current note type (see the last tests).
const CURRENT_FP = {"css":"16sm6b17gzbnu","Sentence":["qdf5v01uk23x9","jmfkpbdt0w4"],"Word":["1i3rhf61jmq137","at7ekg1xa6umx"]};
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
      if (!anki.decks.includes(p.deck)) anki.decks.push(p.deck);
      return anki.decks.indexOf(p.deck) + 1;
    case 'storeMediaFile':
      need(typeof p.filename === 'string' && /^[\w.-]+$/.test(p.filename), 'filename');
      need(typeof p.data === 'string' && !p.data.startsWith('data:'), 'media data must be bare base64');
      (anki.media = anki.media || []).push(p);
      return p.filename;
    case 'addNote': {
      const n = p.note;
      need(n && n.deckName && n.modelName && n.fields, 'note');
      need(anki.decks.includes(n.deckName), 'deck was not found');
      const mod = m(n.modelName);
      for (const f of Object.keys(n.fields)) need(mod.fields.includes(f), 'unknown field ' + f);
      need(String(n.fields[mod.fields[0]] || '').trim(), 'cannot create note because it is empty');
      anki.notes.push(n);
      return anki.notes.length;
    }
    case 'findNotes': {
      // Only what Subling asks: one quoted word, matched anywhere in the stored field text (HTML included), as Anki does.
      const m = /^"([a-z0-9]+)"$/.exec(p.query);
      need(m, 'findNotes query ' + p.query);
      return anki.notes.flatMap((n, i) => (Object.values(n.fields).some((v) => String(v).includes(m[1])) ? [i + 1] : []));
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
    if (anki.offline) throw new TypeError('Failed to fetch');
    let result = null;
    let error = null;
    try {
      result = handle(action, params || {});
    } catch (e) {
      error = e.message;
    }
    // Anki did the work but the answer never came back (a timeout).
    if (anki.lostReply === action) {
      anki.lostReply = null;
      throw new Error('Timed out: 127.0.0.1:8765');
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
  assert.match(mod.css, new RegExp('subling-template v' + SL.anki.TEMPLATE.version + '\\b'));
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

  // Second card in the same session: no model or deck checks again.
  log.length = 0;
  await SL.anki.addNote(payload({ word: 'パン', reading: '' }));
  assert.ok(!log.includes('modelNames') && !log.includes('deckNames'), log.join(','));
});

test('upgrade from 1.0.0 keeps fields and notes, updates templates and styling', async () => {
  reset({ 'Subling Sentence': { fields: OLD_FIELDS.slice(), css: V1_CSS, templates: { Sentence: { ...V1 } } } });
  await settings({});
  await SL.anki.addNote(payload());
  const mod = anki.models['Subling Sentence'];
  assert.deepEqual(mod.fields, OLD_FIELDS, 'no schema change while word cards are off');
  assert.deepEqual(Object.keys(mod.templates), ['Sentence']);
  assert.equal(mod.css, SL.anki.TEMPLATE.css);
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
  assert.equal(f('カタカナ', 'かな', 'ja'), 'かな', 'no kanji: unchanged');
  assert.equal(f('カタカナ', 'かたかな', 'ja'), '', 'a reading that repeats the word is dropped');
  assert.equal(f('perro', 'Perro', 'es'), '');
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

test('upgrade from v2: untouched copies move to the new version, edited ones stay', async () => {
  const v2 = (over = {}) => ({ fields: OLD_FIELDS.concat('WordCard'), css: V2.css, templates: JSON.parse(JSON.stringify(V2.templates)), ...over });
  reset({ 'Subling Sentence': v2() });
  await settings({ ankiWordCard: true });
  await SL.anki.addNote(payload());
  let mod = anki.models['Subling Sentence'];
  assert.equal(mod.css, SL.anki.TEMPLATE.css);
  assert.deepEqual(mod.templates, SL.anki.TEMPLATE.templates);
  assert.ok(!log.includes('modelFieldAdd') && !log.includes('modelTemplateAdd'), log.join(','));

  // Already current: nothing written, even after the background restarts.
  SL.anki._resetCache();
  log.length = 0;
  await SL.anki.addNote(payload());
  assert.ok(!log.some((a) => /^update|Add$/.test(a) && a !== 'addNote'), log.join(','));

  // Edited stylesheet with the version line kept: left alone.
  const css = V2.css.replace('font-size:30px', 'font-size:40px');
  reset({ 'Subling Sentence': v2({ css }) });
  await SL.anki.addNote(payload());
  assert.equal(anki.models['Subling Sentence'].css, css);
  assert.ok(!log.includes('updateModelTemplates') && !log.includes('updateModelStyling'), log.join(','));

  // Only the Word template edited: the whole note type is left alone.
  reset({ 'Subling Sentence': v2() });
  anki.models['Subling Sentence'].templates.Word.Back += '<div>mine</div>';
  await SL.anki.addNote(payload());
  mod = anki.models['Subling Sentence'];
  assert.equal(mod.css, V2.css);
  assert.ok(mod.templates.Word.Back.endsWith('<div>mine</div>'));

  // A newer Subling (another device) already upgraded it: never downgraded.
  const newer = SL.anki.TEMPLATE.css.replace(/subling-template v\d+/, 'subling-template v99');
  reset({ 'Subling Sentence': v2({ css: newer }) });
  await SL.anki.addNote(payload());
  assert.equal(anki.models['Subling Sentence'].css, newer);
});

test('upgrade from 1.0.0 needs the 1.0.0 stylesheet untouched too', async () => {
  reset({ 'Subling Sentence': { fields: OLD_FIELDS.slice(), css: V1_CSS + '\n.card{font-size:30px}', templates: { Sentence: { ...V1 } } } });
  await settings({});
  await SL.anki.addNote(payload());
  assert.deepEqual(anki.models['Subling Sentence'].templates.Sentence, V1);
  assert.equal(anki.notes.length, 1);
});

test('the user’s own note type: word cards add only what they need, deleted fields stay deleted', async () => {
  const mine = { Front: '<div class="mine">{{Sentence}}</div>', Back: '{{FrontSide}}<hr id=answer>{{Definition}}' };
  const fields = OLD_FIELDS.filter((f) => f !== 'Notes' && f !== 'WordAudio');
  reset({ 'Subling Sentence': { fields: fields.slice(), css: '.card{color:red}', templates: { Sentence: { ...mine } } } });
  await settings({ ankiWordCard: true });
  await SL.anki.addNote(payload({ notes: 'n' }));
  const mod = anki.models['Subling Sentence'];
  assert.deepEqual(mod.fields, fields.concat('WordCard'));
  assert.deepEqual(mod.templates.Sentence, mine);
  assert.equal(mod.css, '.card{color:red}');
  assert.ok(mod.templates.Word, 'Word card type added because word cards were turned on');
  assert.ok(!('Notes' in anki.notes[0].fields));
});

test('a failed upgrade does not cost the card', async () => {
  reset({ 'Subling Sentence': { fields: OLD_FIELDS.slice(), css: V1_CSS, templates: { Sentence: { ...V1 } } } });
  await settings({});
  const orig = SL.net.fetchT;
  SL.net.fetchT = async (url, init) => {
    if (JSON.parse(init.body).action === 'updateModelTemplates' && log.push('updateModelTemplates (failed)')) return { status: 200, json: async () => ({ result: null, error: 'collection is busy' }) };
    return orig(url, init);
  };
  try {
    await SL.anki.addNote(payload());
  } finally {
    SL.net.fetchT = orig;
  }
  assert.ok(log.includes('updateModelTemplates (failed)'), log.join(','));
  assert.equal(anki.notes.length, 1);
});

test('the fingerprint matches this version (bump TEMPLATE.version when CSS or templates change)', () => {
  const fp = SL.anki.fingerprint();
  // When this fails after a template change: bump TPL_VERSION in bg/anki.js, add the OLD values below
  // to SHIPPED there, then paste the new fingerprint here.
  assert.deepEqual(
    { version: SL.anki.TEMPLATE.version, ...fp },
    { version: 3, ...CURRENT_FP },
    'New fingerprint: ' + JSON.stringify(fp)
  );
});

test('a deck deleted in Anki mid-session is created again', async () => {
  reset({});
  await settings({ ankiDeck: 'Mining' });
  await SL.anki.addNote(payload());
  anki.decks = anki.decks.filter((d) => d !== 'Mining');
  await SL.anki.addNote(payload());
  assert.ok(anki.decks.includes('Mining'));
  assert.equal(anki.notes.length, 2);
});

test('fields: bold word, cloze, escaping, media', async () => {
  const b = SL.anki._boldWord;
  assert.equal(b('Del cielo cae el agua', 'el'), 'Del cielo cae <b>el</b> agua', 'whole word first');
  assert.equal(b('Elefante', 'el'), '<b>El</b>efante', 'falls back to part of a word');
  assert.equal(b('a < b & el > c', 'el'), 'a &lt; b &amp; <b>el</b> &gt; c');
  assert.equal(b('amp &amp', 'amp'), '<b>amp</b> &amp;amp');
  assert.equal(b('毎朝パンを食べる。', '食べる'), '毎朝パンを<b>食べる</b>。');
  assert.equal(b('ÉL dijo', 'él'), '<b>ÉL</b> dijo');
  assert.equal(b('line\none', 'one'), 'line<br><b>one</b>');
  assert.equal(b('no match', 'xyz'), 'no match');
  assert.equal(b('a (b) c', '(b)'), 'a <b>(b)</b> c', 'regex characters in the word');
  const c = SL.anki._cloze;
  assert.equal(c('Del cielo cae el agua', 'el'), 'Del cielo cae {{c1::el}} agua');
  assert.equal(c('x', 'y'), 'x {{c1::y}}');
  assert.equal(c('a}}b', ''), '{{c1::a} }b}}');

  reset({});
  await settings({});
  await SL.anki.addNote(payload({ image: 'data:image/jpeg;base64,aW1n', audio: { data: 'YXVk', ext: '../x' } }));
  const n = anki.notes[0];
  assert.match(n.fields.SentenceAudio, /^\[sound:subling_\w+\.webm\]$/);
});

test('definition HTML keeps formatting and nothing that runs', () => {
  const s = SL.anki._safeHtml;
  assert.equal(s('<div><i>verb</i> eat</div><ol><li>to eat</li></ol>'), '<div><i>verb</i> eat</div><ol><li>to eat</li></ol>');
  assert.equal(s('<script>alert(1)</script>ok'), 'ok');
  assert.equal(s('<img src=x onerror=alert(1)>x'), 'x');
  assert.equal(s('<img/src=x/onerror=alert(1)>x'), 'x');
  assert.equal(s('<div onclick="alert(1)" class="pos">a</div>'), '<div class="pos">a</div>');
  assert.equal(s('<a href="javascript:alert(1)">a</a>'), '<a>a</a>');
  assert.equal(s('<a href="jav&#x61;script:alert(1)">a</a>'), '<a>a</a>');
  assert.equal(s('<a href="https://ex.com/?a=1&amp;b=2">a</a>'), '<a href="https://ex.com/?a=1&amp;b=2">a</a>');
  assert.equal(s('<svg><script>x</script></svg>t'), 't');
  assert.equal(s('<style>*{}</style><b>b</b>'), '<b>b</b>');
  assert.equal(s('<b>unclosed <i>x'), '<b>unclosed <i>x</i></b>');
  assert.equal(s('</div>stray'), 'stray');
  assert.equal(s('a <3 b'), 'a &lt;3 b');
  assert.equal(s('<!-- <script>x</script> -->c'), 'c');
  assert.equal(s('<div title="a>b">t</div>'), '<div>t</div>');
  assert.equal(s('x<br/>y<hr>'), 'x<br>y<hr>');
  assert.equal(s('<iframe srcdoc="<script>1</script>"></iframe>z'), 'z');
  assert.equal(s('<form action=x><button formaction=y>b</button></form>'), 'b');
});

test('queue: offline cards wait; takeQueue removes exactly the given ones', async () => {
  reset({});
  await settings({});
  await SL.anki.clearQueue();
  anki.offline = true;
  const r = await SL.anki.add(payload({ word: 'a' }));
  assert.equal(r.queued, true);
  await SL.anki.add(payload({ word: 'b' }));
  await SL.anki.add(payload({ word: 'c' }));
  let q = await SL.anki.queue();
  assert.deepEqual(q.map((p) => p.word), ['a', 'b', 'c']);

  // The default id is the sync card id.
  for (const p of q) assert.equal(SL.anki.queueId(p), SL.sync.cardId(p));
  const idOf = (p) => p.word;
  // A card queued while the take is waiting stays.
  const taking = SL.anki.takeQueue(['a', 'c', 'zzz'], idOf);
  const adding = SL.anki.add(payload({ word: 'd' }));
  const taken = await taking;
  await adding;
  assert.deepEqual(taken.map((p) => p.word), ['a', 'c']);
  q = await SL.anki.queue();
  assert.deepEqual(q.map((p) => p.word), ['b', 'd']);
  assert.deepEqual(await SL.anki.takeQueue(new Set(), idOf), []);

  // Default ids.
  const [first] = await SL.anki.queue();
  const t2 = await SL.anki.takeQueue([SL.anki.queueId(first)]);
  assert.equal(t2.length, 1);
  assert.equal(t2[0].word, 'b');

  // Back online: flush sends the rest.
  anki.offline = false;
  const f = await SL.anki.flush();
  assert.equal(f.sent, 1);
  assert.deepEqual(await SL.anki.queue(), []);
});

test('two cards at once on a fresh install share one note-type check', async () => {
  reset({});
  await settings({ ankiWordCard: true });
  const [a, b] = await Promise.all([SL.anki.addNote(payload()), SL.anki.addNote(payload({ word: 'パン', reading: 'パン' }))]);
  assert.equal(log.filter((x) => x === 'createModel').length, 1, log.join(','));
  assert.equal(anki.notes.length, 2);
  assert.ok(a.noteId && b.noteId);
  assert.equal(anki.notes[1].fields.Reading, '', 'kana reading that repeats the word dropped');
  assert.equal(anki.notes[1].fields.WordCard, '1');

  // A failed check is not cached: the next card checks again.
  reset({});
  anki.offline = true;
  await assert.rejects(SL.anki.addNote(payload()));
  anki.offline = false;
  await SL.anki.addNote(payload());
  assert.ok(anki.models['Subling Sentence']);
});

test('card editor tags replace the default tags (the language tag stays); wordAudio:false skips word audio', async () => {
  reset({});
  await settings({ ankiTags: 'subling mined' });
  await SL.anki.addNote(payload({ tags: 'show::s01  verbs,food' }));
  assert.deepEqual(anki.notes[0].tags, ['show::s01', 'verbs', 'food', 'subling::ja']);
  assert.match(anki.notes[0].fields.WordAudio, /^\[sound:subling_\w+_word\.mp3\]$/);
  await SL.anki.addNote(payload({ sentence: 'またパンを食べる。', wordAudio: false }));
  assert.deepEqual(anki.notes[1].tags, ['subling', 'mined', 'subling::ja'], 'no tags in the payload: the setting');
  assert.equal(anki.notes[1].fields.WordAudio, '');
  await SL.anki.addNote(payload({ sentence: '食べる。', tags: '' }));
  assert.deepEqual(anki.notes[2].tags, ['subling::ja'], 'an emptied tag field means no tags but the language');
});

test('word audio: a native speaker’s recording when Wiktionary has one, else the computer voice', async () => {
  reset({});
  const was = SL.dict;
  SL.dict = Object.assign({}, was, {
    nativeAudio: async (w) => (w === '食べる' ? [{ file: 'Ja-taberu.ogg', accent: '' }] : []),
    nativeAudioData: async () => ({ data: 'bmF0aXZl', mime: 'audio/mpeg' }),
  });
  await SL.anki.addNote(payload({ word: '食べる' }));
  await SL.anki.addNote(payload({ word: 'パン' }));
  SL.dict.nativeAudioData = async () => { throw new Error('429'); };
  await SL.anki.addNote(payload({ word: '食べる', sentence: 'もう一度食べる。' }));
  SL.dict = was;
  const files = anki.media.filter((m) => /_word\.mp3$/.test(m.filename)).map((m) => m.data);
  assert.deepEqual(files, ['bmF0aXZl', 'bXAz', 'bXAz'], 'recording, then the voice for a word without one, and the voice when the recording fails');
});

test('a card whose addNote timed out is not added twice when it is retried, even with duplicates allowed', async () => {
  reset({});
  await settings({ ankiAllowDuplicates: true });
  await SL.anki.clearQueue();
  await SL.anki.addNote(payload({ word: 'warm' })); // the note type and deck are there
  // Anki adds the note but the answer is lost: Subling sees Anki as closed and queues the card.
  anki.lostReply = 'addNote';
  const r = await SL.anki.add(payload());
  assert.equal(r.queued, true);
  assert.equal(anki.notes.length, 2, 'Anki has it already');
  const [q] = await SL.anki.queue();
  assert.match(q.ankiMark, /^sl[a-z0-9]{8,}$/);
  assert.match(anki.notes[1].fields.Source, new RegExp('<!--subling ' + q.ankiMark + '-->$'), 'the mark rides in the Source field');
  assert.doesNotMatch(anki.notes[1].fields.Sentence, /<!--/, 'not in the first field');

  const f = await SL.anki.flush();
  assert.equal(f.sent, 1);
  assert.equal(anki.notes.length, 2, 'the retry found the note instead of adding another');
  assert.deepEqual(await SL.anki.queue(), []);
  assert.ok(log.includes('findNotes'));

  // A card never sent goes out once, and its media keep their names on a retry.
  anki.offline = true;
  await SL.anki.add(payload({ word: 'パン' }));
  anki.offline = false;
  await SL.anki.flush();
  assert.equal(anki.notes.length, 3);
  const again = anki.notes[2];
  assert.ok(again.fields.Image.includes('subling_sl'), 'media named after the mark');

  // A phone's card relayed through the gist (it carries a mark) that is already in Anki: not added again.
  const before = anki.notes.length;
  const res = await SL.anki.add(Object.assign(payload({ word: 'パン' }), { ankiMark: again.fields.Source.match(/subling (sl[a-z0-9]+)/)[1] }));
  assert.equal(res.already, true);
  assert.equal(anki.notes.length, before);
});

test('a custom note type without a source field carries the mark in its link or first field', async () => {
  reset({ Mine: { fields: ['Front', 'Back', 'Link'], css: '', templates: { 'Card 1': { Front: '{{Front}}', Back: '{{Back}}' } } } });
  await settings({ ankiModel: 'Mine', ankiFieldMap: { Front: 'sentenceHtml', Back: 'definition', Link: 'url' } });
  await SL.anki.add(payload());
  assert.match(anki.notes[0].fields.Link, /<!--subling sl[a-z0-9]+-->$/);
  await settings({ ankiModel: 'Mine', ankiFieldMap: { Front: 'sentenceHtml', Back: 'definition' } });
  await SL.anki.add(payload());
  assert.match(anki.notes[1].fields.Front, /食べる<\/b>。<!--subling sl[a-z0-9]+-->$/);
});

test('a long wait for Anki drops no card: later ones keep their media in Subling, and a full queue says so', async () => {
  reset({});
  await settings({});
  await SL.anki.clearQueue();
  const media = {};
  const wasCards = SL.cards;
  SL.cards = { getMedia: async (id) => media[id] || null };
  anki.offline = true;
  const n = SL.anki.QUEUE_MEDIA + 5;
  // Many cards fill the queue directly (adding them one by one would be slow).
  const many = Array.from({ length: n - 1 }, (_, i) => Object.assign(payload({ word: 'w' + i }), { queuedAt: 1000 + i }));
  await chrome.storage.local.set({ ankiQueue: many });
  media.c1 = { image: 'data:image/jpeg;base64,Y2FyZA==', audio: { data: 'Y2FyZGF1', ext: 'wav' } };
  const r = await SL.anki.add(payload({ word: 'last' }), { cardId: 'c1' });
  assert.equal(r.queued, true);
  assert.equal(r.pending, n);
  let q = await SL.anki.queue();
  assert.equal(q.length, n, 'nothing dropped');
  assert.equal(q[0].word, 'w0', 'the oldest card is still there');
  const last = q[q.length - 1];
  assert.equal(last.mediaFrom, 'c1');
  assert.ok(!last.image && !last.audio, 'past the first cards, media stay in Subling only');

  // Storage full: a card with a Subling copy is queued without its media; one without is refused, and says so.
  const big = payload({ word: 'big', image: 'x'.repeat(5000) });
  await chrome.storage.local.set({ ankiQueue: q.slice(0, 3) });
  q = await SL.anki.queue();
  store.localQuota = JSON.stringify({ ankiQueue: q }).length + 900;
  const r2 = await SL.anki.add(big, { cardId: 'c1' });
  assert.equal(r2.queued, true);
  assert.equal((await SL.anki.queue())[3].mediaFrom, 'c1');
  await assert.rejects(SL.anki.add(payload({ word: 'big2', image: 'x'.repeat(5000) })), (e) => e instanceof SL.anki.AnkiQueueFull && /no room/.test(e.message));
  assert.equal((await SL.anki.queue()).length, 4, 'the cards already waiting stay');
  delete store.localQuota;
  assert.deepEqual(SL.cardSavedText({ saved: true, queueFull: true, error: 'Anki isn’t open, and there is no room.' }), { text: 'Saved to Cards. Anki isn’t open, and there is no room.', kind: 'warn' });

  // Back online: the card queued without media goes out with them.
  anki.offline = false;
  const f = await SL.anki.flush();
  assert.equal(f.sent, 4);
  const lastNote = anki.notes[anki.notes.length - 1];
  assert.match(lastNote.fields.Image, /<img src="subling_/);
  assert.ok(anki.media.some((m) => m.data === 'Y2FyZA=='), 'the picture came from Subling’s copy');
  assert.ok(anki.media.some((m) => m.data === 'Y2FyZGF1'), 'and the sound');
  SL.cards = wasCards;
});

test('the queue refuses a card past its limit instead of dropping the oldest', async () => {
  reset({});
  await settings({});
  anki.offline = true;
  const many = Array.from({ length: SL.anki.QUEUE_MAX }, (_, i) => ({ word: 'w' + i, sentence: 's', queuedAt: i }));
  await chrome.storage.local.set({ ankiQueue: many });
  await assert.rejects(SL.anki.add(payload()), SL.anki.AnkiQueueFull);
  const q = await SL.anki.queue();
  assert.equal(q.length, SL.anki.QUEUE_MAX);
  assert.equal(q[0].word, 'w0');
  await SL.anki.clearQueue();
  anki.offline = false;
});
