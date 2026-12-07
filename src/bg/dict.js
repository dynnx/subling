/* Subling — dictionaries, example sentences and pronunciation audio.
 * Sources: Google Translate dictionary data, English Wiktionary, Jisho (Japanese), Tatoeba.
 */
(function (g) {
  const SL = (g.SL = g.SL || {});
  const { fetchT, getJSON, LRU, stripHtml, bufToB64 } = SL.net;
  const cache = new LRU(800);

  async function cached(key, fn) {
    const hit = cache.get(key);
    if (hit !== undefined) return hit;
    const v = await fn();
    return cache.set(key, v);
  }

  /** Google: word translations by part of speech, base form, transliteration,
   *  monolingual definitions and example phrases. */
  function googleWord(word, sl, tl) {
    return cached(['g', word, sl, tl].join('|'), async () => {
      const url =
        'https://translate.googleapis.com/translate_a/single?client=gtx&dj=1&dt=t&dt=bd&dt=rm&dt=md&dt=ex&dt=ss' +
        `&sl=${encodeURIComponent(SL.gcode(sl))}&tl=${encodeURIComponent(SL.gcode(tl))}&hl=${encodeURIComponent(SL.gcode(tl))}` +
        `&q=${encodeURIComponent(word)}`;
      const j = await getJSON(url);
      const sentences = j.sentences || [];
      const translation = sentences.filter((s) => s.trans != null).map((s) => s.trans).join('');
      const tr = sentences.find((s) => s.src_translit);
      const dict = (j.dict || []).map((d) => ({
        pos: d.pos || '',
        terms: (d.entry || [])
          .slice()
          .sort((a, b) => (b.score || 0) - (a.score || 0))
          .map((e) => e.word)
          .slice(0, 8),
        base: d.base_form || '',
      }));
      const defs = (j.definitions || []).map((d) => ({
        pos: d.pos || '',
        entries: (d.entry || []).slice(0, 4).map((e) => ({ gloss: e.gloss || '', example: e.example || '' })),
      }));
      const examples = ((j.examples && j.examples.example) || []).slice(0, 5).map((e) => stripHtml(e.text));
      const synonyms = (j.synsets || [])
        .flatMap((s) => (s.entry || []).flatMap((e) => e.synonym || []))
        .slice(0, 8);
      const base = (dict.find((d) => d.base) || {}).base || '';
      return { translation, translit: tr ? tr.src_translit : '', dict, defs, examples, synonyms, base, src: j.src || sl };
    });
  }

  /** English Wiktionary definitions for the word in the given language. */
  function wiktionary(word, lang) {
    const key = SL.wiktionaryKey(lang);
    return cached(['w', word, key].join('|'), async () => {
      const tries = [word];
      const lower = word.toLowerCase();
      if (lower !== word) tries.push(lower);
      const cap = lower.charAt(0).toUpperCase() + lower.slice(1);
      if (cap !== word && cap !== lower) tries.push(cap);
      for (const w of tries) {
        let j;
        try {
          j = await getJSON(`https://en.wiktionary.org/api/rest_v1/page/definition/${encodeURIComponent(w)}?redirect=true`, {
            headers: { Accept: 'application/json' },
          });
        } catch {
          continue;
        }
        let list = j[key];
        if (!list && key === 'zh') list = j['cmn'] || j['yue'];
        if (!list) continue;
        const entries = list
          .map((p) => ({
            pos: p.partOfSpeech || '',
            defs: (p.definitions || [])
              .map((d) => ({
                text: stripHtml(d.definition),
                examples: (d.parsedExamples || [])
                  .slice(0, 2)
                  .map((e) => ({ text: stripHtml(e.example), translation: stripHtml(e.translation || '') }))
                  .concat(
                    !(d.parsedExamples || []).length ? (d.examples || []).slice(0, 2).map((e) => ({ text: stripHtml(e), translation: '' })) : []
                  ),
              }))
              .filter((d) => d.text)
              .slice(0, 6),
          }))
          .filter((p) => p.defs.length);
        if (entries.length) return { word: w, entries, url: `https://en.wiktionary.org/wiki/${encodeURIComponent(w)}#${encodeURIComponent(SL.langName(lang).replace(/ \(.*\)/, ''))}` };
      }
      return { word, entries: [] };
    });
  }

  /** Jisho.org (Japanese): readings, meanings, JLPT level, common-word flag. */
  function jisho(word) {
    return cached(['j', word].join('|'), async () => {
      const j = await getJSON(`https://jisho.org/api/v1/search/words?keyword=${encodeURIComponent(word)}`);
      return (j.data || []).slice(0, 4).map((d) => ({
        word: (d.japanese[0] && (d.japanese[0].word || d.japanese[0].reading)) || word,
        reading: (d.japanese[0] && d.japanese[0].reading) || '',
        others: d.japanese.slice(1, 4).map((x) => [x.word, x.reading].filter(Boolean).join(' / ')),
        common: !!d.is_common,
        jlpt: (d.jlpt || []).map((x) => x.replace('jlpt-', '').toUpperCase()),
        senses: (d.senses || []).slice(0, 5).map((s) => ({ pos: (s.parts_of_speech || []).join(', '), defs: s.english_definitions || [] })),
      }));
    });
  }

  /** Tatoeba example sentences with translations into the native language. */
  function tatoeba(word, lang, native) {
    const from = SL.langInfo(lang).t3;
    const to = SL.langInfo(native).t3;
    if (!from) return Promise.resolve([]);
    return cached(['t', word, from, to].join('|'), async () => {
      const flat = (tr) => (Array.isArray(tr) ? tr.flat(3) : []).filter((x) => x && x.text);
      try {
        const url = `https://api.tatoeba.org/unstable/sentences?lang=${from}&q=${encodeURIComponent(word)}&sort=relevance&limit=10${to ? `&trans:lang=${to}` : ''}`;
        const j = await getJSON(url, {}, 9000);
        const rows = (j.data || []).map((s) => {
          const tr = flat(s.translations).filter((t) => !to || t.lang === to);
          const best = tr.find((t) => t.is_direct) || tr[0];
          return { text: s.text, translation: best ? best.text : '', id: s.id };
        });
        if (rows.length) return rows.filter((r) => r.text.length < 160).slice(0, 8);
      } catch {}
      const url = `https://tatoeba.org/en/api_v0/search?from=${from}&query=${encodeURIComponent(word)}&orphans=no&unapproved=no&sort=relevance${to ? `&to=${to}` : ''}`;
      const j = await getJSON(url, {}, 9000);
      return (j.results || [])
        .map((s) => {
          const tr = flat(s.translations).filter((t) => !to || t.lang === to);
          return { text: s.text, translation: tr[0] ? tr[0].text : '', id: s.id };
        })
        .filter((r) => r.text.length < 160)
        .slice(0, 8);
    });
  }

  /** Text-to-speech MP3 from Google Translate's voice. Returns base64. */
  function ttsAudio(text, lang) {
    text = String(text || '').slice(0, 190);
    return cached(['a', text, lang].join('|'), async () => {
      const url = `https://translate.google.com/translate_tts?ie=UTF-8&client=tw-ob&tl=${encodeURIComponent(SL.gcode(lang))}&q=${encodeURIComponent(text)}`;
      const res = await fetchT(url);
      if (!res.ok) throw new Error('Pronunciation audio unavailable (HTTP ' + res.status + ')');
      return bufToB64(await res.arrayBuffer());
    });
  }

  SL.dict = { googleWord, wiktionary, jisho, tatoeba, ttsAudio };
})(typeof globalThis !== 'undefined' ? globalThis : self);
