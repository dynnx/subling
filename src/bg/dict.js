/* Subling — dictionaries, example sentences and pronunciation audio.
 * Sources: Google Translate dictionary data, English Wiktionary, Jisho (Japanese), Tatoeba;
 * MyMemory + Wiktionary when Google is refusing us.
 */
(function (g) {
  const SL = (g.SL = g.SL || {});
  const { fetchT, getJSON, LRU, stripHtml, bufToB64, decodeEntities, blocked, block, Blocked } = SL.net;
  const cache = new LRU(800);
  const shortCache = new LRU(200, 5 * 60 * 1000);

  async function cached(key, fn) {
    const hit = cache.get(key);
    if (hit !== undefined) return hit;
    const v = await fn();
    return cache.set(key, v);
  }

  function parseGoogleWord(j, sl) {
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
    return { translation, translit: tr ? tr.src_translit : '', dict, defs, examples, synonyms, base, src: j.src || sl, via: 'google' };
  }

  // Wiktionary glosses like "plural of casa", "first-person singular present indicative of tener".
  const FORM_OF = /\b(form|inflection|plural|singular|participle|gerund|tense|person|imperative|infinitive|indicative|subjunctive|feminine|masculine|neuter|comparative|superlative|diminutive|conjugation|genitive|dative|accusative|nominative|instrumental|locative|vocative|alternative|spelling|romanization|contraction|clipping|abbreviation)\b/i;
  function baseFromWiki(w, word) {
    for (const p of (w && w.entries) || []) {
      for (const d of p.defs) {
        if (!FORM_OF.test(d.text)) continue;
        const m = d.text.match(/\bof\s+([\p{L}\p{M}'’-]+(?:\s[\p{L}\p{M}'’-]+)?)\s*(?:[:;,.(]|$)/u);
        if (m && m[1] && m[1].toLowerCase() !== String(word).toLowerCase()) return m[1].replace(/\s+$/, '');
      }
    }
    return '';
  }

  /** Short gloss from the first ordinary Wiktionary sense: "house, building". */
  function wikiGloss(w) {
    for (const p of (w && w.entries) || []) {
      for (const def of p.defs) {
        if (FORM_OF.test(def.text) && /\bof\b/.test(def.text)) continue;
        const t = def.text.replace(/\([^)]*\)/g, '').split(/[;:]/)[0].replace(/\s+/g, ' ').trim().replace(/[.,]$/, '');
        if (t && t.length <= 60) return t;
      }
    }
    return '';
  }

  /** Word lookup without Google: MyMemory translation (+ its alternatives), base form and,
   *  if MyMemory is out too, the first English Wiktionary sense as the gloss. */
  async function fallbackWord(word, sl, tl, googleErr) {
    const [mm, wiki] = await Promise.all([
      SL.mymemory(word, sl, tl).catch((e) => ({ err: e })),
      wiktionary(word, sl).catch(() => ({ entries: [] })),
    ]);
    const base = baseFromWiki(wiki, word);
    let translit = '';
    try {
      translit = SL.romanize(word, sl) || (await reading(word, sl));
    } catch {}
    const g0 = googleErr && googleErr.blocked ? 'Google is limiting requests' : 'Google isn’t answering';
    // For English, a dictionary sense beats a translation-memory hit for single words
    // (MyMemory answers дом with "Bul.", घर with "Homepage"). Inflected forms ("plural of
    // casa") keep MyMemory's wording.
    const gloss = SL.normLang(tl) === 'en' && !/\s/.test(String(word).trim()) ? wikiGloss(wiki) : '';
    if (!mm.err && mm.text) {
      const main = gloss || mm.text.trim();
      const seen = new Set([main.toLowerCase(), String(word).toLowerCase()]);
      const alts = [];
      const want = String(word).trim().toLowerCase();
      for (const m of mm.matches || []) {
        const t = decodeEntities(m.translation || '').trim();
        // only clean hits for exactly this word (translation memories are noisy)
        if (!t || t.length > 40 || !/\p{L}/u.test(t) || /[.!?”"»)]$/.test(t) || seen.has(t.toLowerCase())) continue;
        if (Number(m.quality || 0) < 50 || Number(m.match || 0) < 0.95 || (m.segment && String(m.segment).trim().toLowerCase() !== want)) continue;
        seen.add(t.toLowerCase());
        alts.push(t);
        if (alts.length >= 6) break;
      }
      if (gloss && !seen.has(mm.text.trim().toLowerCase()) && /\p{L}/u.test(mm.text)) alts.unshift(mm.text.trim());
      return {
        translation: main,
        translit,
        dict: alts.length ? [{ pos: '', terms: alts.slice(0, 6), base }] : [],
        defs: [],
        examples: [],
        synonyms: [],
        base,
        src: sl,
        via: gloss ? 'wiktionary' : 'mymemory',
        note: `${g0} — using ${gloss ? 'Wiktionary and MyMemory' : 'MyMemory'}`,
      };
    }
    const first = wiki.entries && wiki.entries[0] && wiki.entries[0].defs[0];
    if (first && SL.normLang(tl) === 'en') {
      return {
        translation: first.text.length > 90 ? first.text.slice(0, 88) + '…' : first.text,
        translit,
        dict: [],
        defs: [],
        examples: [],
        synonyms: [],
        base,
        src: sl,
        via: 'wiktionary',
        note: `${g0} — showing Wiktionary`,
      };
    }
    const errs = [googleErr, mm.err].filter(Boolean);
    if (errs.length && errs.every((e) => e.blocked)) {
      const e = new Error('Translation services are limiting requests. Try again in a few minutes.');
      e.blocked = true;
      throw e;
    }
    throw (mm.err && !mm.err.blocked ? mm.err : googleErr) || new Error('Translation unavailable');
  }

  /** Google: word translations by part of speech, base form, transliteration,
   *  monolingual definitions and example phrases. Falls back to MyMemory + Wiktionary
   *  (result has via/note) when Google refuses us. */
  async function googleWord(word, sl, tl) {
    const key = ['g', word, sl, tl].join('|');
    const hit = cache.get(key) || shortCache.get(key);
    if (hit !== undefined) return hit;
    let gErr = null;
    if (!(await SL.googleAllBlocked())) {
      try {
        const j = await SL.googleRequest(word, sl, tl, ['t', 'bd', 'rm', 'md', 'ex', 'ss'], { get: true });
        return cache.set(key, parseGoogleWord(j, sl));
      } catch (e) {
        gErr = e;
      }
    } else gErr = new Blocked('google', 'Google is limiting requests');
    // Fallback results are not cached for long: Google may be back in a few minutes.
    const fb = await fallbackWord(word, sl, tl, gErr);
    shortCache.set(key, fb);
    return fb;
  }

  function wikiParse(list) {
    return list
      .map((p) => ({
        pos: p.partOfSpeech || '',
        defs: (p.definitions || [])
          .map((d) => ({
            text: stripHtml(d.definition),
            examples: (d.parsedExamples || [])
              .slice(0, 2)
              .map((e) => ({ text: stripHtml(e.example), translation: stripHtml(e.translation || '') }))
              .concat(!(d.parsedExamples || []).length ? (d.examples || []).slice(0, 2).map((e) => ({ text: stripHtml(e), translation: '' })) : []),
          }))
          .filter((d) => d.text)
          .slice(0, 6),
      }))
      .filter((p) => p.defs.length);
  }

  /** Raw wikitext of an English Wiktionary page ('' when missing). */
  function wikitext(page) {
    return cached(['wt', page].join('|'), async () => {
      try {
        const j = await getJSON(
          `https://en.wiktionary.org/w/api.php?action=parse&page=${encodeURIComponent(page)}&prop=wikitext&format=json&formatversion=2&redirects=1&origin=*`,
          { headers: { Accept: 'application/json' } }
        );
        return (j.parse && j.parse.wikitext) || '';
      } catch {
        return '';
      }
    });
  }

  // Simplified Chinese pages are usually soft redirects to the traditional one: {{zh-see|學習}}.
  async function zhSee(word) {
    const m = (await wikitext(word)).match(/\{\{zh-see\|([^|}]+)/);
    return m ? m[1].trim() : '';
  }

  /** English Wiktionary definitions for the word in the given language. */
  function wiktionary(word, lang, depth = 0) {
    const key = SL.wiktionaryKey(lang);
    const names = SL.wiktionaryNames ? SL.wiktionaryNames(lang) : [SL.langName(lang)];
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
        // Smaller languages (and Norwegian) come grouped under "other" with their full name.
        if (!list && Array.isArray(j.other)) {
          const hits = j.other.filter((x) => names.includes(x.language));
          if (hits.length) list = hits;
        }
        if (!list) continue;
        const entries = wikiParse(list);
        if (entries.length) return { word: w, entries, url: `https://en.wiktionary.org/wiki/${encodeURIComponent(w)}#${encodeURIComponent((names[0] || '').replace(/ /g, '_'))}` };
      }
      if (key === 'zh' && !depth) {
        const see = await zhSee(word);
        if (see && see !== word) {
          const r = await wiktionary(see, lang, 1);
          if (r.entries.length) return r;
        }
      }
      return { word, entries: [] };
    });
  }

  // ---------- readings (furigana, pinyin, romanization) without Google ----------
  const KANJI = /[㐀-鿿豈-﫿々]/;
  const isKana = (c) => /[ぁ-ヿ]/.test(c);
  const toHira = (s) => s.replace(/[ァ-ヶ]/g, (c) => String.fromCharCode(c.charCodeAt(0) - 0x60));

  /** Reading of an inflected Japanese token from its dictionary entry:
   *  食べました + 食べる/たべる → たべました. '' if they don't line up. */
  function jaReadingFromDict(token, dictWord, dictReading) {
    if (!dictWord || !dictReading) return '';
    if (token === dictWord) return toHira(dictReading);
    // longest common prefix that ends where the dictionary form's okurigana begins
    const w = [...dictWord];
    const r = [...toHira(dictReading)];
    // strip the kana tail of the dictionary form from its reading
    let tailW = 0;
    while (tailW < w.length && isKana(w[w.length - 1 - tailW]) && toHira(w[w.length - 1 - tailW]) === r[r.length - 1 - tailW]) tailW++;
    const stemW = w.slice(0, w.length - tailW).join('');
    const stemR = r.slice(0, r.length - tailW).join('');
    if (!stemW || !token.startsWith(stemW)) return '';
    const rest = token.slice(stemW.length);
    if (KANJI.test(rest)) return '';
    return stemR + toHira(rest);
  }

  async function jaReading(word) {
    if (!KANJI.test(word)) return '';
    const res = await jisho(word);
    for (const d of res) {
      if (d.word === word && d.reading) return toHira(d.reading);
    }
    for (const d of res.slice(0, 2)) {
      const r = jaReadingFromDict(word, d.word, d.reading);
      if (r) return r;
    }
    return '';
  }

  async function zhReading(word, lang) {
    const field = SL.normLang(lang) === 'yue' ? 'c' : 'm';
    const re = new RegExp('\\|' + field + '=([^|\\n}]+)');
    let text = await wikitext(word);
    const see = text.match(/\{\{zh-see\|([^|}]+)/);
    if (see) text = await wikitext(see[1].trim());
    const m = text.match(re);
    return m ? m[1].split(/[,;]/)[0].trim() : '';
  }

  /** Reading / romanization of one word from free dictionaries and local tables:
   *  Japanese → hiragana (Jisho), Chinese → pinyin, Cantonese → Jyutping (Wiktionary),
   *  Korean, Cyrillic, Greek, Georgian, Armenian, Devanagari → Latin (local). */
  function reading(word, lang) {
    const code = SL.normLang(lang);
    word = String(word || '').trim();
    if (!word) return Promise.resolve('');
    return cached(['r', word, code].join('|'), async () => {
      if (code === 'ja') return jaReading(word);
      if (/^(zh-CN|zh-TW|yue)$/.test(code)) return zhReading(word, code);
      return SL.romanize ? SL.romanize(word, code) : '';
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
        const j = await getJSON(url, {}, 14000);
        const rows = (j.data || []).map((s) => {
          const tr = flat(s.translations).filter((t) => !to || t.lang === to);
          const best = tr.find((t) => t.is_direct) || tr[0];
          return { text: s.text, translation: best ? best.text : '', id: s.id };
        });
        if (rows.length) return rows.filter((r) => r.text.length < 160).slice(0, 8);
      } catch {}
      const url = `https://tatoeba.org/en/api_v0/search?from=${from}&query=${encodeURIComponent(word)}&orphans=no&unapproved=no&sort=relevance${to ? `&to=${to}` : ''}`;
      const j = await getJSON(url, {}, 14000);
      return (j.results || [])
        .map((s) => {
          const tr = flat(s.translations).filter((t) => !to || t.lang === to);
          return { text: s.text, translation: tr[0] ? tr[0].text : '', id: s.id };
        })
        .filter((r) => r.text.length < 160)
        .slice(0, 8);
    });
  }

  // Languages Google has no voice for (HTTP 400), remembered for this session.
  const noVoice = new Set();

  /** Text-to-speech MP3 from Google Translate's voice. Returns base64. Throws quickly when
   *  Google is refusing us or has no voice for the language (the page then uses the
   *  browser's own speech synthesis). */
  function ttsAudio(text, lang) {
    text = String(text || '').slice(0, 190);
    const tl = SL.gcode(lang);
    return cached(['a', text, lang].join('|'), async () => {
      if (noVoice.has(tl)) throw new Error('No Google voice for ' + SL.langName(lang));
      if (await blocked('google.tts')) throw new Blocked('google.tts', 'Google is limiting requests');
      const url = `https://translate.google.com/translate_tts?ie=UTF-8&client=tw-ob&tl=${encodeURIComponent(tl)}&q=${encodeURIComponent(text)}`;
      const res = await fetchT(url, { redirect: 'manual', credentials: 'omit' });
      const why = SL.net.refusal(res);
      if (why) {
        await block('google.tts', why);
        throw new Blocked('google.tts', 'Google is limiting requests');
      }
      if (res.status === 400 || res.status === 404) {
        noVoice.add(tl);
        throw new Error('No Google voice for ' + SL.langName(lang));
      }
      if (!res.ok) throw new Error('Pronunciation audio unavailable (HTTP ' + res.status + ')');
      const ct = res.headers.get('content-type') || '';
      if (/html/i.test(ct)) {
        await block('google.tts', 'answered with a web page');
        throw new Blocked('google.tts', 'Google is limiting requests');
      }
      return bufToB64(await res.arrayBuffer());
    });
  }

  SL.dict = { googleWord, wiktionary, wikitext, jisho, tatoeba, ttsAudio, reading, jaReadingFromDict, baseFromWiki };
})(typeof globalThis !== 'undefined' ? globalThis : self);
