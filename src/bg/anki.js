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

  const CSS = `.card{font-family:-apple-system,BlinkMacSystemFont,"Segoe UI","Hiragino Sans","Noto Sans",sans-serif;font-size:22px;line-height:1.5;text-align:center;color:#1d1d1f;background:#fff;padding:12px}
.nightMode.card,.night_mode .card{color:#f2f2f7;background:#1c1c1e}
.sl-sentence{font-size:28px;margin:12px auto;max-width:900px}
.sl-sentence b{color:#0a84ff;font-weight:600}
.sl-trans{color:#6e6e73;font-size:19px;margin:10px auto;max-width:900px}
.sl-word{font-size:26px;font-weight:600;margin-top:18px}
.sl-reading{font-weight:400;color:#6e6e73;font-size:18px;margin-left:6px}
.sl-def{font-size:18px;max-width:760px;margin:8px auto;text-align:left}
.sl-img img{max-width:min(640px,100%);border-radius:10px;margin-top:14px}
.sl-notes{font-size:16px;color:#6e6e73;margin-top:10px}
.sl-src{font-size:13px;color:#8e8e93;margin-top:16px}
.sl-src a{color:inherit}`;

  const FRONT = `<div class="sl-sentence">{{Sentence}}</div>`;
  const BACK = `{{FrontSide}}
<hr id="answer">
{{SentenceAudio}}
<div class="sl-trans">{{SentenceTranslation}}</div>
{{#Word}}<div class="sl-word">{{Word}}<span class="sl-reading">{{Reading}}</span> {{WordAudio}}</div>{{/Word}}
<div class="sl-def">{{Definition}}</div>
{{#Image}}<div class="sl-img">{{Image}}</div>{{/Image}}
{{#Notes}}<div class="sl-notes">{{Notes}}</div>{{/Notes}}
<div class="sl-src">{{Source}}</div>`;

  async function ensureModel(s) {
    const models = await call('modelNames', {}, s);
    if (models.includes(BUILTIN)) {
      const fields = await call('modelFieldNames', { modelName: BUILTIN }, s);
      for (const [f] of SL.ANKI_SOURCES) {
        if (!fields.includes(f)) await call('modelFieldAdd', { modelName: BUILTIN, fieldName: f, index: fields.length }, s).catch(() => {});
      }
      return;
    }
    await call(
      'createModel',
      {
        modelName: BUILTIN,
        inOrderFields: SL.ANKI_SOURCES.map(([f]) => f),
        css: CSS,
        isCloze: false,
        cardTemplates: [{ Name: 'Sentence', Front: FRONT, Back: BACK }],
      },
      s
    );
  }

  async function ensureDeck(s, deck) {
    const decks = await call('deckNames', {}, s);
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

  /** Build a note and send it. payload comes from the content script. */
  async function addNote(payload, opts = {}) {
    const s = await SL.getSettings();
    const builtin = !s.ankiFieldMap || s.ankiModel === BUILTIN;
    const modelName = builtin ? BUILTIN : s.ankiModel;
    const deckName = payload.deck || s.ankiDeck || 'Subling';
    const map = builtin ? Object.fromEntries(SL.ANKI_SOURCES) : s.ankiFieldMap;
    const used = new Set(Object.values(map));

    if (builtin) await ensureModel(s);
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

    const link = payload.url ? `<a href="${SL.esc(payload.url)}">${SL.esc(payload.title || payload.url)}</a>` : SL.esc(payload.title || '');
    const values = {
      word: SL.esc(payload.word || ''),
      lemma: SL.esc(payload.lemma || payload.word || ''),
      reading: SL.esc(payload.reading || ''),
      sentence: esc(payload.sentence || ''),
      sentenceHtml: boldWord(payload.sentence || '', payload.word),
      sentenceCloze: cloze(payload.sentence || '', payload.word),
      sentenceTranslation: esc(payload.sentenceTranslation || ''),
      definition: payload.definitionHtml || esc(payload.definition || ''),
      wordTranslation: esc(payload.wordTranslation || ''),
      wordAudio: media.wordAudio || '',
      sentenceAudio: media.sentenceAudio || '',
      image: media.image || '',
      source: link + (payload.time != null ? ` · ${SL.fmtTime(payload.time)}` : ''),
      url: SL.esc(payload.url || ''),
      notes: esc(payload.notes || ''),
    };
    const fields = {};
    for (const [field, src] of Object.entries(map)) fields[field] = src ? values[src] || '' : '';
    const first = Object.keys(map)[0];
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
    return { noteId };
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

  SL.anki = { call, connect, add, addNote, flush, clearQueue, queue, exportQueueTSV, importKnown, BUILTIN, AnkiOffline };
})(typeof globalThis !== 'undefined' ? globalThis : self);
