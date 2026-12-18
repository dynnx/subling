/* Subling — one-press setups for the video, and tone colours for Chinese.
 *
 * SL.Presets:
 *   MODE_GROUPS   the play modes as the video settings list them: Just watch, Pause for me, Test me
 *   PRESETS       Relax, Study, Listening test: play mode, translation and word meanings in one press
 *   LOOKS         Clean, Boxed, Cinema, Large: how the subtitles look
 *   presetOf(S)   the preset the settings match now, or ''
 *   lookOf(S)     the look the settings match now, or ''
 * SL.tones:
 *   split(reading, n)  pinyin for n characters cut into n syllables with their tones (1–5), or null
 *   on(S, lang)        whether to colour the tones (settings.toneColors; null means "in Chinese")
 */
(function (g) {
  const SL = (g.SL = g.SL || {});

  const MODE_GROUPS = [
    ['Just watch', ['default', 'showOnPause']],
    ['Pause for me', ['reading', 'hybrid', 'newWords', 'focus1t', 'custom']],
    ['Test me', ['listening', 'primed']],
  ];

  // Each sets the three things together. hideSecondary goes back off so "translation" means what it says.
  const PRESETS = [
    ['relax', 'Relax', 'Play on, translation shown, no word meanings', { playMode: 'default', translationMode: 'show', hideSecondary: false, wordGlosses: 'none', autoPause: false }],
    ['study', 'Study', 'Stop at new words, translation blurred, meanings under new words', { playMode: 'newWords', translationMode: 'blur', hideSecondary: false, wordGlosses: 'unknown', autoPause: false }],
    ['listen', 'Listening test', 'Hear each line first, then read it; no translation', { playMode: 'listening', translationMode: 'hide', hideSecondary: false, wordGlosses: 'none', autoPause: false }],
  ];

  const LOOKS = [
    ['clean', 'Clean', 'No box, a soft outline', { subShade: false, subtitleScale: 1, secondaryScale: 1 }],
    ['boxed', 'Boxed', 'A dark box behind the text', { subShade: true, subShadeOpacity: 0.74, subtitleScale: 1, secondaryScale: 1 }],
    ['cinema', 'Cinema', 'Bigger lines, a light box, a smaller translation', { subShade: true, subShadeOpacity: 0.36, subtitleScale: 1.15, secondaryScale: 0.85 }],
    ['large', 'Large', 'Large and easy to read', { subShade: true, subShadeOpacity: 0.86, subtitleScale: 1.45, secondaryScale: 1.15 }],
  ];

  // Defaults for the keys a preset or look sets, when the settings have none (only changes are stored).
  const BASE = { playMode: 'default', translationMode: 'show', hideSecondary: false, wordGlosses: 'none', autoPause: false, subShade: true, subShadeOpacity: 0.74, subtitleScale: 1, secondaryScale: 1 };
  const same = (a, b) => (typeof b === 'number' ? Math.abs((+a || 0) - b) < 0.011 : a === b);
  const matches = (S, set) => Object.keys(set).every((k) => same(S && S[k] != null ? S[k] : BASE[k], set[k]));
  const presetOf = (S) => (PRESETS.find((p) => matches(S, p[3])) || [''])[0];
  const lookOf = (S) => (LOOKS.find((l) => matches(S, l[3])) || [''])[0];

  SL.Presets = { MODE_GROUPS, PRESETS, LOOKS, presetOf, lookOf };

  // ---------------------------------------------------------------- tone colours
  const MARKS = { ā: 'a1', á: 'a2', ǎ: 'a3', à: 'a4', ē: 'e1', é: 'e2', ě: 'e3', è: 'e4', ī: 'i1', í: 'i2', ǐ: 'i3', ì: 'i4', ō: 'o1', ó: 'o2', ǒ: 'o3', ò: 'o4', ū: 'u1', ú: 'u2', ǔ: 'u3', ù: 'u4', ǖ: 'ü1', ǘ: 'ü2', ǚ: 'ü3', ǜ: 'ü4', ń: 'n2', ň: 'n3', ǹ: 'n4', ḿ: 'm2' };
  // A pinyin syllable without its tone: an initial (or none) and a final, or one of the lone sounds.
  const SYL = /^(?:(?:zh|ch|sh|[bpmfdtnlgkhjqxrzcsyw])?(?:iang|iong|uang|ueng|ang|eng|ing|ong|ian|iao|uai|uan|üan|ai|ei|ao|ou|an|en|in|un|ün|ia|ie|iu|ua|uo|ui|üe|ue|er|a|o|e|i|u|ü)|ng|n|m|hm|hng)$/;

  /** One syllable's letters and tone: 'wǒ' → { base: 'wo', tone: 3 }; no mark is the light tone, 5. */
  function syllable(s) {
    let tone = 5;
    let base = '';
    let marks = 0;
    for (const ch of s.normalize('NFC')) {
      const m = MARKS[ch];
      if (m) {
        base += m[0];
        tone = +m[1];
        marks++;
      } else base += ch;
    }
    return { base: base.replace(/v/g, 'ü'), tone, marks };
  }
  const LONE = /^(?:ng|n|m|hm|hng)$/; // 嗯, 呣: only as a whole word, never cut out of a longer one

  /**
   * The reading of a word of n characters, cut into n syllables: 'wǒjiā', 2 → [{ syl: 'wǒ', tone: 3 },
   * { syl: 'jiā', tone: 1 }]. Spaces and apostrophes (xī'ān) are cuts already. Null when it does not
   * cut into exactly n syllables, so nothing is coloured wrong.
   */
  function split(reading, n) {
    const text = String(reading || '').trim().toLowerCase();
    if (!text || !n || n > 12) return null;
    const parts = text.split(/[\s'’-]+/).filter(Boolean);
    const out = [];
    for (const part of parts) {
      const chars = [...part];
      // Fewest syllables first would join wrongly; the cut that ends with exactly n is wanted, so
      // try every cut (words are short) and keep the first that gives the count still needed.
      const memo = new Map();
      const cut = (i, left) => {
        if (i === chars.length) return left === 0 ? [] : null;
        if (left <= 0) return null;
        const key = i + ',' + left;
        if (memo.has(key)) return memo.get(key);
        let res = null;
        for (let j = Math.min(chars.length, i + 6); j > i && !res; j--) {
          const s = chars.slice(i, j).join('');
          const y = syllable(s);
          if (y.marks > 1 || !SYL.test(y.base) || (LONE.test(y.base) && chars.length > j - i)) continue;
          const rest = cut(j, left - 1);
          if (rest) res = [s].concat(rest);
        }
        memo.set(key, res);
        return res;
      };
      // How many syllables this part has: the parts after it need at least one each.
      let got = null;
      const need = n - out.length;
      const others = parts.length - parts.indexOf(part) - 1;
      for (let k = 1; k <= need - others && !got; k++) {
        if (parts.length === 1 && k !== need) continue;
        got = cut(0, k);
      }
      if (!got) return null;
      got.forEach((s) => out.push({ syl: s, tone: syllable(s).tone }));
    }
    return out.length === n ? out : null;
  }

  const isChinese = (lang) => /^(zh|yue)/i.test(String(lang || ''));
  /** settings.toneColors: null (the default) colours tones in Chinese; false never; true always (it only ever applies to Chinese). */
  const on = (S, lang) => isChinese(lang) && !!S && S.toneColors !== false;

  SL.tones = { split, syllable, on, isChinese };
})(globalThis);
