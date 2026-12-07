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

  // Pronouns attached with a hyphen are separate dictionary words: dis-le-moi, dá-me,
  // disse-lhe, mi-a, dóna-m'ho. Other hyphenated words stay whole (peut-être, guarda-chuva).
  const set = (s) => new Set(s.split(' '));
  const CLITIC_AFTER = {
    fr: set('je tu il elle on nous vous ils elles le la les lui leur moi toi y en ce t'),
    pt: set('me te se lhe lhes nos vos o a os as lo la los las no na nas mo ma mos mas to ta tos tas lho lha lhos lhas'),
    ca: set("me te se nos vos lo la los les li hi ho ne en us m t s n l"),
    ro: set('a am ai au aş aș ar o i l le mi ţi ți ti ne vă va şi și s'),
  };
  const CLITIC_BEFORE = { ro: set('m mi ţi ți ti i l s n v ne le te într dintr printr nu să că de şi și se') };
  const KEEP_WHOLE = { fr: set('rendez-vous') };
  const bare = (t) => t.toLowerCase().replace(/['’]/g, '');

  function cliticSplit(prev, next, lang) {
    const after = CLITIC_AFTER[lang];
    if (!after) return false;
    const whole = (prev.t + '-' + next.t).toLowerCase();
    if (KEEP_WHOLE[lang] && KEEP_WHOLE[lang].has(whole)) return false;
    if (after.has(bare(next.t))) return true;
    const before = CLITIC_BEFORE[lang];
    if (before) {
      const last = prev.t.split('-').pop();
      if (before.has(bare(last))) return true;
    }
    return false;
  }

  // Turkish / Azerbaijani put an apostrophe between a proper noun and its suffix:
  // İstanbul'a → İstanbul + 'a (the suffix is not a word of its own).
  function splitApostropheSuffix(tokens, lang) {
    const out = [];
    for (const t of tokens) {
      const m = t.w && t.t.match(/^([\p{L}\p{M}]+)(['’][\p{L}\p{M}]+)$/u);
      if (!m) {
        out.push(t);
        continue;
      }
      out.push({ t: m[1], w: true, k: key(m[1], lang), i: t.i });
      out.push({ t: m[2], w: false, k: '', i: t.i + m[1].length });
    }
    return out;
  }

  // ---------- Korean: particles after nouns are words of their own (학교에 → 학교 + 에) ----------
  // Without a morphological dictionary we only split particles that can't be verb endings,
  // honour the batchim rule (이/을/은/과 after a final consonant, 가/를/는/와 after a vowel)
  // and leave alone syllables that end common verb stems (하는, 있는, 먹을 …).
  const KO_ANY = ['에게서', '에서', '에게', '한테', '께서', '까지', '부터', '처럼', '보다', '마다', '조차', '만큼', '에'];
  const KO_AFTER_C = ['이랑', '으로', '이나', '과', '을', '은', '이'];
  const KO_AFTER_V = ['랑', '를', '는', '와', '가', '로'];
  const KO_VERBISH = new Set('하 되 있 없 았 었 였 겠 시 던 받 먹 알 살 좋 싶 같 많 작 크 높 낮 길 짧 새 넓 좁 깊 굳 끗'.split(' '));
  // vowel-final verb stems whose present modifier (가는, 오는, 보는, 쓰는) looks like noun + 는
  const KO_VSTEM_N = new Set('가 오 보 쓰'.split(' '));
  const KO_NOUN_I = new Set(['아이', '고양이', '어린이', '놀이', '높이', '길이', '나이', '오이', '종이', '거북이', '원숭이', '어머니', '아버지', '누이', '사이', '자리', '머리']);
  const hasBatchim = (syl) => {
    const c = syl.codePointAt(0) - 0xac00;
    return c >= 0 && c <= 11171 && c % 28 !== 0;
  };
  const batchimL = (syl) => (syl.codePointAt(0) - 0xac00) % 28 === 8;

  function koParticle(word) {
    if (!/^[가-힣]{2,}$/.test(word)) return '';
    const tryList = (list, ok) => {
      for (const p of list) {
        if (word.length > p.length && word.endsWith(p)) {
          const stem = word.slice(0, -p.length);
          if (ok(stem, p)) return p;
        }
      }
      return '';
    };
    const lastOf = (stem) => stem[stem.length - 1];
    let p = tryList(KO_ANY, () => true);
    if (p) return p;
    p = tryList(KO_AFTER_C, (stem, q) => {
      const l = lastOf(stem);
      if (!hasBatchim(l)) return false;
      if ((q === '을' || q === '은') && KO_VERBISH.has(l)) return false;
      if (q === '이' && (KO_NOUN_I.has(word) || KO_VERBISH.has(l))) return false; // 같이, 많이, 없이 are adverbs
      if (q === '으로' && batchimL(l)) return false;
      return true;
    });
    if (p) return p;
    return tryList(KO_AFTER_V, (stem, q) => {
      const l = lastOf(stem);
      if (q === '로') return !hasBatchim(l) || batchimL(l);
      if (hasBatchim(l)) return false;
      if (q === '는' && (KO_VERBISH.has(l) || (stem.length === 1 && KO_VSTEM_N.has(l)))) return false;
      if (q === '가' && stem.length < 1) return false;
      return true;
    });
  }

  function splitKorean(tokens, lang) {
    const out = [];
    for (const t of tokens) {
      const p = t.w ? koParticle(t.t) : '';
      if (!p) {
        out.push(t);
        continue;
      }
      const stem = t.t.slice(0, -p.length);
      out.push({ t: stem, w: true, k: key(stem, lang), i: t.i });
      out.push({ t: p, w: true, k: key(p, lang), i: t.i + stem.length });
    }
    return out;
  }

  // ---------- Japanese: put conjugated verbs/adjectives back together ----------
  // ICU's dictionary splits what it doesn't know: 食|べ|ま|した, 行|か|ない, 勉強|し|てい|ます.
  // Glue kana fragments onto a lone-kanji stem (and onto each other) unless they are particles;
  // か/から glue only before a negative/passive ending (行かない, 分からない, 書かれる).
  const JA_PARTICLE = set('は が を に へ と で も の や か から まで より ね よ な わ ぞ さ です だ でした だった じゃ けど けれど けれども ので のに って など だけ しか ばかり ほど くらい ぐらい こそ でも ても さえ');
  const JA_NEG = set('ない なか なかっ なかった なく なくて なければ ず ずに れ れる れた れて れます せ せる せた せて せます なきゃ ねえ');
  const JA_AUX = set('ます ました ません ませんでした ましょう たい たく たかった たくない たくて ない なかった なくて て た ている ていた ています');
  const HIRA = /^[ぁ-ゟー]+$/;
  const LONE_KANJI = /^[㐀-鿿豈-﫿々]$/;
  const SURU_START = /^[しさせすでき]/;

  function mergeJapanese(tokens, lang) {
    const out = [];
    for (let i = 0; i < tokens.length; i++) {
      const t = tokens[i];
      const prev = out[out.length - 1];
      const next = tokens[i + 1];
      const adjacent = prev && prev.w && prev.i + prev.t.length === t.i;
      // 行き|たい, 食べ|ます: a stem ICU knows, followed by an auxiliary ending
      if (t.w && adjacent && !prev.open && JA_AUX.has(t.t) && /[\u3400-\u9fff々][\u3041-\u309f]+$/.test(prev.t)) {
        prev.t += t.t;
        prev.k = key(prev.t, lang);
        prev.open = true;
        continue;
      }
      if (t.w && HIRA.test(t.t) && adjacent && prev.open) {
        const stem = LONE_KANJI.test(prev.t);
        const glue = !JA_PARTICLE.has(t.t) || (stem && (t.t === 'って' || ((t.t === 'か' || t.t === 'から') && next && JA_NEG.has(next.t))));
        if (glue) {
          prev.t += t.t;
          prev.k = key(prev.t, lang);
          prev.open = true;
          continue;
        }
      }
      const c = Object.assign({}, t);
      if (t.w) {
        // a lone kanji is usually a verb/adjective stem ICU couldn't finish; a short kana
        // fragment that isn't a particle starts a chain (し|てい|ます → しています)
        if (LONE_KANJI.test(t.t)) c.open = true;
        else if (HIRA.test(t.t) && !JA_PARTICLE.has(t.t) && (t.t.length === 1 || SURU_START.test(t.t))) c.open = t.t.length <= 2;
      }
      out.push(c);
    }
    for (const c of out) delete c.open;
    return out;
  }

  // Keep "e-mail" / "re-enter" together where a segmenter split them.
  function mergeTokens(tokens, lang) {
    const base = String(lang || '').split('-')[0];
    if (base === 'ja') return mergeJapanese(tokens, lang);
    const spaced = !(SL.langInfo && SL.langInfo(lang).unspaced);
    if (!spaced) return tokens;
    tokens = splitElisions(tokens, lang);
    if (base === 'tr' || base === 'az') tokens = splitApostropheSuffix(tokens, lang);
    const out = [];
    for (let i = 0; i < tokens.length; i++) {
      const t = tokens[i];
      const prev = out[out.length - 1];
      const next = tokens[i + 1];
      if (prev && prev.w && next && next.w && (t.t === '-' || t.t === '‐') && prev.i + prev.t.length === t.i && t.i + t.t.length === next.i) {
        if (!cliticSplit(prev, next, base)) {
          prev.t += t.t + next.t;
          prev.k = key(prev.t, lang);
          i++;
          continue;
        }
      }
      out.push(Object.assign({}, t));
    }
    // French euphonic t (va-t-il) is not a word.
    if (base === 'fr') {
      for (let i = 1; i < out.length - 1; i++) {
        if (out[i].w && /^t$/i.test(out[i].t) && /^[-‐]$/.test(out[i - 1].t) && /^[-‐]$/.test(out[i + 1].t)) {
          out[i].w = false;
          out[i].k = '';
        }
      }
    }
    return base === 'ko' ? splitKorean(out, lang) : out;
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
