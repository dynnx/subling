/* Subling — Anki through the AnkiConnect add-on (code 2055492159).
 * Cards that can't be sent (Anki closed) wait in a local queue and go out later.
 */
(function (g) {
  const SL = (g.SL = g.SL || {});
  const api = SL.api;
  const BUILTIN = 'Subling Sentence';

  class AnkiOffline extends Error {}
  class AnkiForbidden extends Error {}

  async function call(action, params = {}, settings) {
    const s = settings || (await SL.getSettings());
    const body = { action, version: 6, params };
    if (s.ankiKey) body.key = s.ankiKey;
    let res;
    try {
      res = await SL.net.fetchT(s.ankiUrl || 'http://127.0.0.1:8765', { method: 'POST', body: JSON.stringify(body) }, action === 'requestPermission' ? 60000 : 20000);
    } catch (e) {
      throw new AnkiOffline('Anki is not running, or AnkiConnect is not installed.');
    }
    if (res.status === 403) throw new AnkiForbidden('Anki has not allowed Subling yet. Look for the AnkiConnect dialog in Anki and choose Yes.');
    let j;
    try {
      j = await res.json();
    } catch {
      throw new Error('AnkiConnect sent an unreadable reply.');
    }
    if (j && typeof j === 'object' && 'error' in j) {
      if (j.error) {
        if (/permission|not allowed|origin|valid api key/i.test(String(j.error)) && action !== 'requestPermission') throw new AnkiForbidden(String(j.error));
        throw new Error(String(j.error));
      }
      return j.result;
    }
    return j;
  }

  async function connect() {
    const p = await call('requestPermission');
    if (p && p.permission === 'denied') throw new Error('Anki denied access. Allow Subling in the AnkiConnect dialog.');
    const version = await call('version');
    const decks = await call('deckNames');
    const models = await call('modelNames');
    return { version, decks, models, requireApiKey: !!(p && p.requireApikey) };
  }

  // ---------- the built-in note type ----------
  // Bump TPL_VERSION whenever CSS or templates change; existing users are upgraded in ensureModel.
  const TPL_VERSION = 2;
  const MARK = 'subling-template v';
  const BASE_FIELDS = ['Sentence', 'SentenceTranslation', 'Word', 'Reading', 'Definition', 'Image', 'SentenceAudio', 'WordAudio', 'Source', 'Notes'];
  const WORD_FIELD = 'WordCard';

  const CSS = `/* ${MARK}${TPL_VERSION}. Subling keeps this note type up to date. To keep your own changes, delete this line. */
.card{--sl-fg:#1d1d1f;--sl-fg2:#6e6e73;--sl-fg3:#8e8e93;--sl-bg:#fff;--sl-line:rgba(0,0,0,.1);--sl-fill:#f2f2f7;--sl-accent:#0a7cf0;
font-family:-apple-system,BlinkMacSystemFont,"Segoe UI",Roboto,"Helvetica Neue","Hiragino Sans","Hiragino Kaku Gothic ProN","Yu Gothic UI","Meiryo","PingFang SC","PingFang TC","Microsoft YaHei","Apple SD Gothic Neo","Malgun Gothic","Noto Sans","Noto Sans CJK JP",sans-serif;
font-size:20px;line-height:1.55;color:var(--sl-fg);background:var(--sl-bg);text-align:center;margin:0;padding:32px 20px 44px;-webkit-text-size-adjust:100%;text-size-adjust:100%}
.card.nightMode,.card.night_mode,.nightMode .card,.night_mode .card{--sl-fg:#f2f2f7;--sl-fg2:#aeaeb2;--sl-fg3:#8e8e93;--sl-bg:#1c1c1e;--sl-line:rgba(255,255,255,.12);--sl-fill:#2c2c2e;--sl-accent:#4aa3ff}
.sl{max-width:680px;margin:0 auto}
.sl-sentence{font-size:30px;line-height:1.5;font-weight:500;letter-spacing:-.005em;overflow-wrap:anywhere;text-wrap:balance}
.sl-sentence b,.sl-sentence strong{color:var(--sl-accent);font-weight:700}
.sl-img{margin:22px auto 0}
.sl-img img{display:block;margin:0 auto;max-width:100%;max-height:42vh;width:auto;height:auto;border-radius:12px;object-fit:contain}
#answer{border:0;height:1px;background:var(--sl-line);max-width:680px;margin:26px auto}
.sl-line{font-size:19px;line-height:1.5}
.sl-line .replay-button{margin:0 6px 0 0;vertical-align:-8px}
.sl-trans{display:inline;color:var(--sl-fg2);overflow-wrap:anywhere}
.sl-entry{margin:22px auto 0;max-width:560px;text-align:left;border:1px solid var(--sl-line);border-radius:14px;padding:14px 18px 16px}
.sl-head{display:flex;align-items:center;flex-wrap:wrap;gap:4px 10px}
.sl-w{font-size:26px;font-weight:700;line-height:1.3}
.sl-r{font-size:17px;color:var(--sl-fg2)}
.sl-head:has(.sl-r ruby) .sl-w,.sl-big:has(.sl-r ruby) .sl-w{display:none}
.sl-head:has(.sl-r ruby) .sl-r{font-size:26px;font-weight:700;color:var(--sl-fg);line-height:1.6}
ruby rt{font-size:.48em;font-weight:500;color:var(--sl-fg2)}
.sl-def{font-size:17px;line-height:1.5;margin-top:6px;overflow-wrap:anywhere}
.sl-def i,.sl-def em{font-style:normal;font-size:12.5px;font-weight:600;color:var(--sl-fg2);background:var(--sl-fill);border-radius:6px;padding:1px 6px;margin-right:4px;vertical-align:1px}
.sl-def ol,.sl-def ul{margin:6px 0 0;padding-left:1.3em}
.sl-def li{margin:2px 0}
.sl-def li::marker{color:var(--sl-fg3)}
.sl-notes{margin:16px auto 0;max-width:560px;font-size:16px;line-height:1.5;color:var(--sl-fg2)}
.sl-src{margin-top:24px;font-size:13px;color:var(--sl-fg3)}
.sl-src a{color:inherit;text-decoration:none;border-bottom:1px solid var(--sl-line)}
.sl-big{display:flex;flex-direction:column;align-items:center;gap:2px}
.sl-big .sl-w{font-size:44px;line-height:1.25;font-weight:700;letter-spacing:-.01em}
.sl-big .sl-r{font-size:20px}
.sl-big:has(.sl-r ruby) .sl-r{font-size:44px;font-weight:700;color:var(--sl-fg);line-height:1.7}
.sl-ctx{margin:26px auto 0;max-width:620px}
.sl-ctx .sl-line{margin-top:6px;font-size:17px}
.sl-ctx .sl-sentence{font-size:21px;font-weight:400}
.sl-ctx .sl-img img{max-height:28vh}
.replay-button{display:inline-flex;vertical-align:middle;margin:0;text-decoration:none}
.replay-button svg{width:32px;height:32px}
.replay-button svg circle{fill:var(--sl-fill)!important;stroke:none!important}
.replay-button svg path{fill:var(--sl-accent)!important;transform-box:fill-box;transform-origin:50% 50%;transform:scale(.42)}
.sl-head .replay-button svg{width:28px;height:28px}
@media (max-width:480px){.card{font-size:18px;padding:20px 14px 32px}.sl-sentence{font-size:24px}.sl-line{font-size:17px}.sl-entry{padding:12px 14px 14px;border-radius:12px}.sl-w,.sl-head:has(.sl-r ruby) .sl-r{font-size:23px}.sl-def{font-size:16px}.sl-big .sl-w,.sl-big:has(.sl-r ruby) .sl-r{font-size:36px}#answer{margin:20px auto}}`;

  const FRONT = `<div class="sl">
<div class="sl-sentence" dir="auto">{{Sentence}}</div>
{{#Image}}<div class="sl-img">{{Image}}</div>{{/Image}}
</div>`;

  const ENTRY = `{{#Word}}<div class="sl-entry">
<div class="sl-head"><span class="sl-w" dir="auto">{{Word}}</span>{{#Reading}}<span class="sl-r">{{furigana:Reading}}</span>{{/Reading}}{{WordAudio}}</div>
{{#Definition}}<div class="sl-def">{{Definition}}</div>{{/Definition}}
</div>{{/Word}}`;

  const BACK = `{{FrontSide}}
<hr id="answer">
<div class="sl">
<div class="sl-line">{{SentenceAudio}}{{#SentenceTranslation}}<div class="sl-trans" dir="auto">{{SentenceTranslation}}</div>{{/SentenceTranslation}}</div>
${ENTRY}
{{#Notes}}<div class="sl-notes">{{Notes}}</div>{{/Notes}}
{{#Source}}<div class="sl-src">{{Source}}</div>{{/Source}}
</div>`;

  // Anki makes the Word card only when its front renders something, so it exists only on notes with WordCard filled.
  const WORD_FRONT = `{{#${WORD_FIELD}}}{{#Word}}<div class="sl"><div class="sl-big"><span class="sl-w" dir="auto">{{Word}}</span></div></div>{{/Word}}{{/${WORD_FIELD}}}`;

  const WORD_BACK = `<div class="sl">
<div class="sl-big"><span class="sl-w" dir="auto">{{Word}}</span>{{#Reading}}<span class="sl-r">{{furigana:Reading}}</span>{{/Reading}}{{WordAudio}}</div>
</div>
<hr id="answer">
<div class="sl">
{{#Definition}}<div class="sl-entry"><div class="sl-def">{{Definition}}</div></div>{{/Definition}}
<div class="sl-ctx">
<div class="sl-sentence" dir="auto">{{Sentence}}</div>
<div class="sl-line">{{SentenceAudio}}{{#SentenceTranslation}}<div class="sl-trans" dir="auto">{{SentenceTranslation}}</div>{{/SentenceTranslation}}</div>
{{#Image}}<div class="sl-img">{{Image}}</div>{{/Image}}
</div>
{{#Notes}}<div class="sl-notes">{{Notes}}</div>{{/Notes}}
{{#Source}}<div class="sl-src">{{Source}}</div>{{/Source}}
</div>`;

  const TEMPLATES = { Sentence: { Front: FRONT, Back: BACK }, Word: { Front: WORD_FRONT, Back: WORD_BACK } };

  // Version 1 (Subling 1.0.0), to recognise untouched old note types.
  const V1_FRONT = `<div class="sl-sentence">{{Sentence}}</div>`;
  const V1_BACK = `{{FrontSide}}
<hr id="answer">
{{SentenceAudio}}
<div class="sl-trans">{{SentenceTranslation}}</div>
{{#Word}}<div class="sl-word">{{Word}}<span class="sl-reading">{{Reading}}</span> {{WordAudio}}</div>{{/Word}}
<div class="sl-def">{{Definition}}</div>
{{#Image}}<div class="sl-img">{{Image}}</div>{{/Image}}
{{#Notes}}<div class="sl-notes">{{Notes}}</div>{{/Notes}}
<div class="sl-src">{{Source}}</div>`;

  const squash = (t) => String(t || '').replace(/\s+/g, ' ').trim();
  function templateVersion(css) {
    const m = new RegExp(MARK.replace(/ /g, '\\s*') + '(\\d+)').exec(String(css || ''));
    return m ? +m[1] : 0;
  }
  function isUntouchedV1(templates) {
    const t = templates && templates.Sentence;
    return !!t && squash(t.Front) === squash(V1_FRONT) && squash(t.Back) === squash(V1_BACK);
  }

  // Remembered per service-worker life so most cards cost no extra AnkiConnect calls.
  let modelCache = null; // { key, fields }

  /** Create or upgrade the built-in note type. Returns its field names. Never touches other note types. */
  async function ensureModel(s) {
    const wantWord = !!s.ankiWordCard;
    const key = (s.ankiUrl || '') + '|' + (wantWord ? 1 : 0);
    if (modelCache && modelCache.key === key) return modelCache.fields;
    const models = (await call('modelNames', {}, s)) || [];
    if (!models.includes(BUILTIN)) {
      const fields = BASE_FIELDS.concat(WORD_FIELD);
      await call(
        'createModel',
        {
          modelName: BUILTIN,
          inOrderFields: fields,
          css: CSS,
          isCloze: false,
          cardTemplates: Object.entries(TEMPLATES).map(([Name, t]) => ({ Name, Front: t.Front, Back: t.Back })),
        },
        s
      );
      modelCache = { key, fields };
      return fields;
    }

    // Existing note type. Adding fields or card types makes Anki ask for a one-way sync once,
    // so the WordCard field and Word card type are only added when the user turns word cards on.
    const fields = ((await call('modelFieldNames', { modelName: BUILTIN }, s)) || []).slice();
    const need = wantWord ? BASE_FIELDS.concat(WORD_FIELD) : BASE_FIELDS;
    for (const f of need) {
      if (fields.includes(f)) continue;
      try {
        await call('modelFieldAdd', { modelName: BUILTIN, fieldName: f, index: fields.length }, s);
        fields.push(f);
      } catch {}
    }

    let css = '';
    let templates = null;
    try {
      const st = await call('modelStyling', { modelName: BUILTIN }, s);
      css = (st && st.css) || '';
      templates = await call('modelTemplates', { modelName: BUILTIN }, s);
    } catch {}
    if (templates && typeof templates === 'object') {
      const ver = templateVersion(css);
      const upgrade = ver ? ver < TPL_VERSION : isUntouchedV1(templates);
      const hasWordField = fields.includes(WORD_FIELD);
      if (wantWord && hasWordField && !templates.Word) {
        try {
          await call('modelTemplateAdd', { modelName: BUILTIN, template: { Name: 'Word', Front: WORD_FRONT, Back: WORD_BACK } }, s);
          templates.Word = TEMPLATES.Word;
        } catch {}
      }
      if (upgrade) {
        const next = {};
        for (const name of Object.keys(TEMPLATES)) if (templates[name]) next[name] = TEMPLATES[name];
        await call('updateModelTemplates', { model: { name: BUILTIN, templates: next } }, s);
        await call('updateModelStyling', { model: { name: BUILTIN, css: CSS } }, s);
      }
    }
    modelCache = { key, fields };
    return fields;
  }

  // ---------- rendering the templates locally (settings preview, tests) ----------
  const PLAY_SVG =
    '<svg class="playImage" viewBox="0 0 64 64" version="1.1"><circle cx="32" cy="32" r="29"></circle><path d="M56.502,32.301l-37.502,20.101l0.329,-40.804l37.173,20.703Z"></path></svg>';
  const fieldEmpty = (v) => !String(v || '').replace(/<br\s*\/?>|<\/?div>|&nbsp;/gi, '').trim();
  function furiganaHtml(v) {
    return String(v || '').replace(/ ?([^ >]+?)\[(.+?)\]/g, '<ruby>$1<rt>$2</rt></ruby>');
  }
  /** A small Anki template renderer: {{Field}}, {{#F}}…{{/F}}, {{^F}}…{{/F}}, {{FrontSide}}, {{furigana:F}}, {{text:F}}, [sound:…]. */
  function renderTemplate(tpl, fields, frontSide = '') {
    let out = String(tpl);
    const sec = /\{\{([#^])\s*([^}]+?)\s*\}\}([\s\S]*?)\{\{\/\s*\2\s*\}\}/;
    for (let i = 0, m; i < 200 && (m = sec.exec(out)); i++) {
      const filled = !fieldEmpty(fields[m[2]]);
      out = out.slice(0, m.index) + ((m[1] === '#') === filled ? m[3] : '') + out.slice(m.index + m[0].length);
    }
    out = out.replace(/\{\{\s*([^}]+?)\s*\}\}/g, (_, name) => {
      if (name === 'FrontSide') return frontSide;
      const parts = name.split(':');
      const f = parts.pop();
      let v = fields[f] == null ? '' : String(fields[f]);
      for (const filter of parts.reverse()) {
        if (filter === 'furigana') v = furiganaHtml(v);
        else if (filter === 'kana') v = v.replace(/ ?([^ >]+?)\[(.+?)\]/g, '$2');
        else if (filter === 'kanji') v = v.replace(/ ?([^ >]+?)\[(.+?)\]/g, '$1');
        else if (filter === 'text') v = v.replace(/<[^>]*>/g, '');
      }
      return v;
    });
    return out.replace(/\[sound:[^\]]+\]/g, `<a class="replay-button soundLink" href="#" onclick="return false">${PLAY_SVG}</a>`);
  }
  function renderCard(name, fields) {
    const t = TEMPLATES[name];
    const front = renderTemplate(t.Front, fields);
    return { front, back: renderTemplate(t.Back, fields, front) };
  }

  // ---------- turning a payload into field values ----------
  const HAN = /\p{Script=Han}/u;
  const KANA = /^[\p{Script=Hiragana}\p{Script=Katakana}ー・\s]+$/u;
  const toHira = (t) => t.replace(/[ァ-ヶ]/g, (c) => String.fromCharCode(c.charCodeAt(0) - 0x60));
  /** Reading in Anki's furigana format, so {{furigana:Reading}} puts it above the word: 食べる + たべる → 食[た]べる. */
  function furiganaReading(word, reading, lang) {
    word = String(word || '').trim();
    reading = String(reading || '').trim();
    if (!word || !reading || !HAN.test(word) || /[\s[\]]/.test(word)) return reading;
    const l = SL.normLang ? SL.normLang(lang || '') : String(lang || '');
    if (l === 'ja' || (!l && KANA.test(reading))) {
      if (!KANA.test(reading)) return reading;
      const w = [...word];
      const r = [...reading];
      let a = 0;
      while (a < w.length - 1 && a < r.length - 1 && !HAN.test(w[a]) && toHira(w[a]) === toHira(r[a])) a++;
      let b = 0;
      while (b < w.length - a - 1 && b < r.length - a - 1 && !HAN.test(w[w.length - 1 - b]) && toHira(w[w.length - 1 - b]) === toHira(r[r.length - 1 - b])) b++;
      const pre = w.slice(0, a).join('');
      const base = w.slice(a, w.length - b).join('');
      const rt = r.slice(a, r.length - b).join('');
      const post = w.slice(w.length - b).join('');
      return (pre ? pre + ' ' : '') + base + '[' + rt + ']' + post;
    }
    if (/^(zh|yue)/.test(l) && !HAN.test(reading)) return word + '[' + reading + ']';
    return reading;
  }

  // Definitions arrive as HTML (built and escaped by the content script or the iPhone app). Keep it inert.
  function safeHtml(h) {
    return String(h || '')
      .replace(/<(script|style|iframe|object|embed|link|meta)\b[\s\S]*?(<\/\1\s*>|$)/gi, '')
      .replace(/\son\w+\s*=\s*("[^"]*"|'[^']*'|[^\s>]+)/gi, '')
      .replace(/(href|src)\s*=\s*(["']?)\s*javascript:[^"'>\s]*\2/gi, '$1="#"');
  }

  /** Link back to the moment in the video (YouTube understands t=). */
  function sourceUrl(url, time) {
    if (!url || time == null || !isFinite(time)) return url || '';
    try {
      const u = new URL(url);
      if (/(^|\.)youtube\.com$/.test(u.hostname) && u.pathname === '/watch') u.searchParams.set('t', Math.floor(time) + 's');
      else if (u.hostname === 'youtu.be') u.searchParams.set('t', String(Math.floor(time)));
      else return url;
      return u.toString();
    } catch {
      return url;
    }
  }

  async function ensureDeck(s, deck) {
    const decks = (await call('deckNames', {}, s)) || [];
    if (!decks.includes(deck)) await call('createDeck', { deck }, s);
  }

  function esc(t) {
    return SL.esc(t).replace(/\n/g, '<br>');
  }

  function boldWord(sentence, word) {
    const e = SL.esc(sentence);
    if (!word) return e.replace(/\n/g, '<br>');
    const w = SL.esc(word);
    const i = e.toLocaleLowerCase().indexOf(w.toLocaleLowerCase());
    const out = i < 0 ? e : e.slice(0, i) + '<b>' + e.slice(i, i + w.length) + '</b>' + e.slice(i + w.length);
    return out.replace(/\n/g, '<br>');
  }

  function cloze(sentence, word) {
    const e = SL.esc(sentence);
    if (!word) return '{{c1::' + e + '}}';
    const w = SL.esc(word);
    const i = e.toLocaleLowerCase().indexOf(w.toLocaleLowerCase());
    return (i < 0 ? e + ' {{c1::' + w + '}}' : e.slice(0, i) + '{{c1::' + e.slice(i, i + w.length) + '}}' + e.slice(i + w.length)).replace(/\n/g, '<br>');
  }

  const isMissingModel = (e) => /model (was )?not found|deck was not found/i.test(String((e && e.message) || e));

  /** Build a note and send it. payload comes from the content script (or a synced device). */
  async function addNote(payload, opts = {}) {
    try {
      return await addNoteOnce(payload, opts);
    } catch (e) {
      // The note type or deck was deleted in Anki since we last checked: check again once.
      if (!modelCache || !isMissingModel(e)) throw e;
      modelCache = null;
      return addNoteOnce(payload, opts);
    }
  }

  async function addNoteOnce(payload, opts) {
    const s = await SL.getSettings();
    const builtin = !s.ankiFieldMap || s.ankiModel === BUILTIN;
    const modelName = builtin ? BUILTIN : s.ankiModel;
    const deckName = String(payload.deck || '').trim() || deckForLang(s, payload.lang);
    const map = builtin ? Object.fromEntries(SL.ANKI_SOURCES) : s.ankiFieldMap;
    const used = new Set(Object.values(map));

    const modelFields = builtin ? await ensureModel(s) : null;
    await ensureDeck(s, deckName);

    const id = SL.hash([payload.word, payload.sentence, payload.url, Date.now()].join('|'));
    const media = {};
    if (payload.image && used.has('image')) {
      const filename = `subling_${id}.jpg`;
      await call('storeMediaFile', { filename, data: payload.image }, s);
      media.image = `<img src="${filename}">`;
    }
    if (payload.audio && payload.audio.data && used.has('sentenceAudio')) {
      const filename = `subling_${id}.${payload.audio.ext || 'webm'}`;
      await call('storeMediaFile', { filename, data: payload.audio.data }, s);
      media.sentenceAudio = `[sound:${filename}]`;
    }
    if (payload.word && s.ankiWordAudio && used.has('wordAudio')) {
      try {
        const data = await SL.dict.ttsAudio(payload.word, payload.lang);
        const filename = `subling_${id}_word.mp3`;
        await call('storeMediaFile', { filename, data }, s);
        media.wordAudio = `[sound:${filename}]`;
      } catch {}
    }

    const href = sourceUrl(payload.url, payload.time);
    const link = href ? `<a href="${SL.esc(href)}">${SL.esc(payload.title || payload.url)}</a>` : SL.esc(payload.title || '');
    const values = {
      word: SL.esc(payload.word || ''),
      lemma: SL.esc(payload.lemma || payload.word || ''),
      reading: SL.esc(payload.reading || ''),
      readingFurigana: SL.esc(furiganaReading(payload.word, payload.reading, payload.lang)),
      sentence: esc(payload.sentence || ''),
      sentenceHtml: boldWord(payload.sentence || '', payload.word),
      sentenceCloze: cloze(payload.sentence || '', payload.word),
      sentenceTranslation: esc(payload.sentenceTranslation || ''),
      definition: payload.definitionHtml ? safeHtml(payload.definitionHtml) : esc(payload.definition || ''),
      wordTranslation: esc(payload.wordTranslation || ''),
      wordAudio: media.wordAudio || '',
      sentenceAudio: media.sentenceAudio || '',
      image: media.image || '',
      source: link + (payload.time != null && isFinite(payload.time) ? ` · ${SL.fmtTime(payload.time)}` : ''),
      url: SL.esc(payload.url || ''),
      notes: esc(payload.notes || ''),
      wordCard: s.ankiWordCard && payload.word ? '1' : '',
    };
    const fields = {};
    for (const [field, src] of Object.entries(map)) {
      if (modelFields && !modelFields.includes(field)) continue;
      fields[field] = src ? values[src] || '' : '';
    }
    const first = Object.keys(fields)[0];
    if (first && !fields[first]) fields[first] = values.sentenceHtml || values.word || ' ';

    const tags = String(s.ankiTags || '')
      .split(/[\s,]+/)
      .filter(Boolean)
      .concat(payload.lang ? ['subling::' + SL.normLang(payload.lang)] : []);
    const note = {
      deckName,
      modelName,
      fields,
      tags,
      options: { allowDuplicate: !!s.ankiAllowDuplicates, duplicateScope: 'deck' },
    };
    const noteId = await call('addNote', { note }, s);
    if (opts.browse) call('guiBrowse', { query: 'nid:' + noteId }, s).catch(() => {});
    return { noteId, deck: deckName };
  }

  function deckForLang(s, lang) {
    if (SL.deckFor) return SL.deckFor(s, lang);
    return String(s.ankiDeck || '').trim() || 'Subling';
  }

  // ---------- offline queue ----------
  async function queue() {
    return (await api.storage.local.get('ankiQueue')).ankiQueue || [];
  }

  // Every queue change runs here one at a time, so adds, flushes and clears never overwrite each other.
  let qChain = Promise.resolve();
  function serial(fn) {
    const p = qChain.then(fn, fn);
    qChain = p.catch(() => {});
    return p;
  }

  const isDuplicate = (e) => /cannot create note because it is a duplicate/i.test(String((e && e.message) || e));

  // First card ever: Anki has to approve this browser once. Ask, then retry.
  async function addNoteWithPermission(payload) {
    try {
      return await addNote(payload);
    } catch (e) {
      if (!(e instanceof AnkiForbidden)) throw e;
      const p = await call('requestPermission');
      if (!p || p.permission !== 'granted') throw new Error('Anki did not allow Subling. Open Subling settings → Anki → Connect.');
      return addNote(payload);
    }
  }

  async function add(payload) {
    try {
      return await addNoteWithPermission(payload);
    } catch (e) {
      if (e instanceof AnkiOffline) {
        return serial(async () => {
          const q = await queue();
          q.push(Object.assign({ queuedAt: Date.now() }, payload));
          const next = q.slice(-300);
          await api.storage.local.set({ ankiQueue: next });
          return { queued: true, pending: next.length };
        });
      }
      throw e;
    }
  }

  // Never asks Anki for permission (it may run from an alarm with nobody watching).
  // Cards stay queued on any error except a definite duplicate.
  function flush() {
    return serial(async () => {
      const q = await queue();
      if (!q.length) return { sent: 0, failed: 0, errors: [], pending: 0 };
      let sent = 0;
      const keep = [];
      const errors = [];
      for (let i = 0; i < q.length; i++) {
        try {
          await addNote(q[i]);
          sent++;
        } catch (e) {
          if (e instanceof AnkiOffline || e instanceof AnkiForbidden) {
            if (e instanceof AnkiForbidden) errors.push(String(e.message || e));
            keep.push(...q.slice(i));
            break;
          }
          errors.push(String(e.message || e));
          if (!isDuplicate(e)) keep.push(q[i]);
        }
      }
      await api.storage.local.set({ ankiQueue: keep });
      return { sent, failed: errors.length, errors: errors.slice(0, 5), pending: keep.length };
    });
  }

  function clearQueue() {
    return serial(() => api.storage.local.set({ ankiQueue: [] }));
  }

  async function exportQueueTSV() {
    const q = await queue();
    const rows = q.map((p) =>
      [p.sentence, p.sentenceTranslation, p.word, p.reading, p.definition, p.title, p.url]
        .map((v) => String(v || '').replace(/[\t\n\r]+/g, ' '))
        .join('\t')
    );
    return '#separator:tab\n#html:false\n#columns:Sentence\tSentenceTranslation\tWord\tReading\tDefinition\tSource\tURL\n' + rows.join('\n');
  }

  /** Read words from an existing Anki deck to mark them known/learning. */
  async function importKnown({ query, field, lang }) {
    const s = await SL.getSettings();
    const q = query && query.trim() ? query.trim() : '*';
    const mature = new Set(await call('findNotes', { query: `(${q}) prop:ivl>=21` }, s));
    const all = await call('findNotes', { query: q }, s);
    const known = [];
    const learning = [];
    for (let i = 0; i < all.length; i += 500) {
      const infos = await call('notesInfo', { notes: all.slice(i, i + 500) }, s);
      for (const n of infos) {
        const f = n.fields && (n.fields[field] || Object.values(n.fields)[0]);
        if (!f) continue;
        const text = SL.net.stripHtml(f.value).replace(/\[sound:[^\]]*\]/g, '').trim();
        if (!text || text.length > 40) continue;
        const w = SL.normWord(text, lang);
        if (!w) continue;
        (mature.has(n.noteId) ? known : learning).push(w);
      }
    }
    return { known, learning, notes: all.length };
  }

  SL.anki = {
    call,
    connect,
    add,
    addNote,
    ensureModel,
    flush,
    clearQueue,
    queue,
    exportQueueTSV,
    importKnown,
    renderTemplate,
    renderCard,
    furiganaReading,
    sourceUrl,
    BUILTIN,
    AnkiOffline,
    TEMPLATE: { version: TPL_VERSION, css: CSS, templates: TEMPLATES, fields: BASE_FIELDS.concat(WORD_FIELD) },
    _resetCache: () => (modelCache = null),
  };
})(typeof globalThis !== 'undefined' ? globalThis : self);
