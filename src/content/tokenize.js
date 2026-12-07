/* Subling — split text into words for any language.
 * Uses Intl.Segmenter (dictionary-based for Japanese, Chinese, Thai, Lao, Khmer, Burmese),
 * with a Unicode regex fallback for browsers without it.
 */
(function (g) {
  const SL = (g.SL = g.SL || {});
  const cache = new Map();

  function segLocale(lang) {
    const l = String(lang || 'en');
    if (l === 'zh-CN') return 'zh-Hans';
    if (l === 'zh-TW') return 'zh-Hant';
    if (l === 'yue') return 'zh-Hant';
    if (l === 'fil') return 'tl';
    return l;
  }

  function segmenter(lang, granularity) {
    const key = lang + '|' + granularity;
    if (!cache.has(key)) {
      let s = null;
      try {
        if (typeof Intl !== 'undefined' && Intl.Segmenter) s = new Intl.Segmenter(segLocale(lang), { granularity });
      } catch {
        s = null;
      }
      cache.set(key, s);
    }
    return cache.get(key);
  }

  const LETTER = /[\p{L}\p{M}]/u;
  const ONLY_NUM = /^[\p{N}\p{P}\p{S}]+$/u;

  function key(word, lang) {
    return SL.normWord ? SL.normWord(word, lang) : String(word).toLowerCase();
  }

  /** @returns {{t:string, w:boolean, k:string, i:number}[]} */
  function tokenize(text, lang) {
    text = String(text || '');
    const out = [];
    const seg = segmenter(lang, 'word');
    if (seg) {
      for (const s of seg.segment(text)) {
        const isWord = !!s.isWordLike && LETTER.test(s.segment) && !ONLY_NUM.test(s.segment);
        out.push({ t: s.segment, w: isWord, k: isWord ? key(s.segment, lang) : '', i: s.index });
      }
    } else {
      const re = /([\p{L}\p{M}][\p{L}\p{M}\p{N}'’\-]*)|([^\p{L}\p{M}]+)/gu;
      let m;
      while ((m = re.exec(text))) {
        const isWord = !!m[1];
        out.push({ t: m[0], w: isWord, k: isWord ? key(m[0], lang) : '', i: m.index });
      }
    }
    return mergeTokens(out, lang);
  }

  // Elided articles/pronouns that dictionaries list separately: l'homme -> l' + homme.
  const ELISION = {
    fr: /^(l|d|j|m|n|s|t|c|ç|qu|jusqu|lorsqu|puisqu|quoiqu|presqu)['’](?=\p{L})/iu,
    it: /^(l|d|un|dell|all|dall|nell|sull|coll|quest|quell|c|s|m|t|v|n|nient|tutt)['’](?=\p{L})/iu,
    ca: /^(l|d|s|m|t|n)['’](?=\p{L})/iu,
  };

  function splitElisions(tokens, lang) {
    const re = ELISION[String(lang).split('-')[0]];
    if (!re) return tokens;
    const out = [];
    for (const t of tokens) {
      const m = t.w && t.t.match(re);
      if (!m) {
        out.push(t);
        continue;
      }
      const head = m[0];
      const rest = t.t.slice(head.length);
      out.push({ t: head, w: true, k: key(head, lang), i: t.i });
      out.push({ t: rest, w: true, k: key(rest, lang), i: t.i + head.length });
    }
    return out;
  }

  // Keep "e-mail" / "re-enter" together where a segmenter split them.
  function mergeTokens(tokens, lang) {
    const spaced = !(SL.langInfo && SL.langInfo(lang).unspaced);
    if (!spaced) return tokens;
    tokens = splitElisions(tokens, lang);
    const out = [];
    for (let i = 0; i < tokens.length; i++) {
      const t = tokens[i];
      const prev = out[out.length - 1];
      const next = tokens[i + 1];
      if (prev && prev.w && next && next.w && (t.t === '-' || t.t === '‐') && !/\s/.test(t.t)) {
        prev.t += t.t + next.t;
        prev.k = key(prev.t, lang);
        i++;
        continue;
      }
      out.push(Object.assign({}, t));
    }
    return out;
  }

  /** Words only (normalized), for counting. */
  function words(text, lang) {
    return tokenize(text, lang).filter((t) => t.w).map((t) => t.k);
  }

  /** Index of the word token covering character offset `pos` in text. */
  function wordAt(text, pos, lang) {
    const toks = tokenize(text, lang);
    for (let i = 0; i < toks.length; i++) {
      const t = toks[i];
      if (pos >= t.i && pos < t.i + t.t.length) return t.w ? { token: t, index: i, tokens: toks } : null;
    }
    return null;
  }

  /** The sentence of `text` that contains offset `pos`. */
  function sentenceAt(text, pos, lang) {
    const seg = segmenter(lang, 'sentence');
    if (seg) {
      for (const s of seg.segment(text)) {
        if (pos >= s.index && pos < s.index + s.segment.length) return { text: s.segment.trim(), index: s.index };
      }
    }
    const before = text.slice(0, pos).search(/[^.!?。！？\n]*$/);
    const afterRel = text.slice(pos).search(/[.!?。！？\n]/);
    const end = afterRel < 0 ? text.length : pos + afterRel + 1;
    return { text: text.slice(before, end).trim(), index: before };
  }

  SL.tokenize = tokenize;
  SL.words = words;
  SL.wordAt = wordAt;
  SL.sentenceAt = sentenceAt;
  if (typeof module !== 'undefined' && module.exports) module.exports = { tokenize, words, wordAt, sentenceAt };
})(typeof globalThis !== 'undefined' ? globalThis : self);
