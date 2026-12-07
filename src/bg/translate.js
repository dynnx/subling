/* Subling — machine translation.
 * Google's free endpoint by default (three hosts, tried in turn); DeepL, LibreTranslate and
 * MyMemory as user-selectable alternatives. When Google starts refusing us (captcha page,
 * HTTP 429/403) we back off from it for a while (see SL.net.block) and fall back on our own:
 * the user's DeepL / LibreTranslate if configured, else MyMemory. Results carry `via` (the
 * provider that answered) and, after a fallback, a short `note` the UI can show quietly.
 */
(function (g) {
  const SL = (g.SL = g.SL || {});
  const { fetchT, getJSON, guardedJSON, LRU, decodeEntities, blocked, block, unblock, Blocked } = SL.net;
  const cache = new LRU(4000);

  const NAMES = { google: 'Google', deepl: 'DeepL', libre: 'LibreTranslate', mymemory: 'MyMemory' };

  function gcode(code) {
    const c = SL.normLang(code);
    if (c === 'he') return 'iw';
    if (c === 'fil') return 'tl';
    if (c === 'jv') return 'jw';
    return c || 'auto';
  }

  // ---------------------------------------------------------------- Google
  // The same free API on three hosts. They usually share one rate limit (per IP), but not
  // always, so each gets its own back-off and we only give up on Google when all refuse.
  const GOOGLE_HOSTS = [
    { name: 'google', base: 'https://translate.googleapis.com/translate_a/single?client=gtx&dj=1', post: true },
    { name: 'google.web', base: 'https://translate.google.com/translate_a/single?client=gtx&dj=1', post: true },
    { name: 'google.dict', base: 'https://clients5.google.com/translate_a/t?client=dict-chrome-ex', post: false, maxLen: 1500 },
  ];

  /** Normalise the answers of the three hosts to the gtx dj=1 shape: { sentences, dict, src, … }. */
  function gshape(j) {
    if (Array.isArray(j)) {
      // dict-chrome-ex: ["text"] or [["text","src"]] (one entry per q)
      const first = j[0];
      const text = typeof first === 'string' ? first : Array.isArray(first) ? first[0] : '';
      const src = Array.isArray(first) ? first[1] : '';
      return { sentences: [{ trans: String(text || '') }], src };
    }
    return j && typeof j === 'object' ? j : { sentences: [] };
  }

  const probing = {}; // host -> promise of the request finding out whether it answers
  const lastOk = {}; // host -> time of its last proper answer

  /** One Google request with host fallback. dt: data types (t, rm, bd, md, ex, ss).
   *  Throws Blocked('google') when every host is refusing us. */
  async function googleRequest(text, sl, tl, dt, opts = {}) {
    const lang = `&sl=${encodeURIComponent(sl ? gcode(sl) : 'auto')}&tl=${encodeURIComponent(gcode(tl))}&hl=${encodeURIComponent(gcode(tl))}`;
    const dts = dt.map((d) => '&dt=' + d).join('');
    // Short word lookups go as GET (cacheable); lines and batches as POST (no URL limit).
    const asGet = opts.get && text.length < 300;
    let firstErr = null;
    let tried = 0;
    for (const h of GOOGLE_HOSTS) {
      if (h.maxLen && text.length > h.maxLen) continue;
      // While a host's state is unknown (no answer lately), let one request find out first:
      // otherwise a card opening (word + sentence + readings) sends a burst to a host that
      // is about to tell us it is blocking.
      while (probing[h.name]) await probing[h.name];
      // claim the probe before any await, so concurrent callers see it
      let done = null;
      if (Date.now() - (lastOk[h.name] || 0) > 5 * 60 * 1000) probing[h.name] = new Promise((r) => (done = r));
      try {
        if (await blocked(h.name)) continue;
        tried++;
        const j =
          h.post && !asGet
            ? await guardedJSON(h.name, h.base + dts + '&ie=UTF-8&oe=UTF-8' + lang, {
                method: 'POST',
                headers: { 'Content-Type': 'application/x-www-form-urlencoded;charset=UTF-8' },
                body: 'q=' + encodeURIComponent(text),
              })
            : await guardedJSON(h.name, h.base + (h.post ? dts : '') + lang + '&q=' + encodeURIComponent(text));
        lastOk[h.name] = Date.now();
        await unblock(h.name);
        return Object.assign(gshape(j), { host: h.name });
      } catch (e) {
        delete lastOk[h.name];
        if (!firstErr || (firstErr.blocked && !e.blocked)) firstErr = e;
      } finally {
        if (done) {
          delete probing[h.name];
          done();
        }
      }
    }
    if (!tried || (firstErr && firstErr.blocked)) throw new Blocked('google', 'Google is limiting requests');
    throw firstErr;
  }

  async function google(text, sl, tl) {
    const j = await googleRequest(text, sl, tl, ['t', 'rm']);
    const sentences = j.sentences || [];
    const out = sentences.filter((s) => s.trans != null).map((s) => s.trans).join('');
    const tr = sentences.find((s) => s.src_translit);
    return { text: out, translit: tr ? tr.src_translit : '', src: j.src || sl, via: 'google' };
  }

  // ---------------------------------------------------------------- DeepL / Libre
  function deeplLang(code, target) {
    const c = SL.normLang(code);
    if (c === 'zh-CN') return target ? 'ZH-HANS' : 'ZH';
    if (c === 'zh-TW') return target ? 'ZH-HANT' : 'ZH';
    if (target && c === 'en') return 'EN-US';
    if (target && c === 'pt') return 'PT-BR';
    if (c === 'no') return 'NB';
    return c.split('-')[0].toUpperCase();
  }

  async function deepl(texts, sl, tl, key) {
    const host = /:fx$/.test(key) ? 'api-free.deepl.com' : 'api.deepl.com';
    const body = { text: texts, target_lang: deeplLang(tl, true) };
    if (sl) body.source_lang = deeplLang(sl, false);
    const j = await getJSON(`https://${host}/v2/translate`, {
      method: 'POST',
      headers: { Authorization: 'DeepL-Auth-Key ' + key, 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    });
    return (j.translations || []).map((t) => t.text);
  }

  async function libre(texts, sl, tl, base, key) {
    const url = base.replace(/\/+$/, '') + '/translate';
    const body = { q: texts, source: sl ? SL.normLang(sl).split('-')[0] : 'auto', target: SL.normLang(tl).split('-')[0], format: 'text' };
    if (key) body.api_key = key;
    const j = await getJSON(url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
    const t = j.translatedText;
    return Array.isArray(t) ? t : [t];
  }

  // ---------------------------------------------------------------- MyMemory
  // Free and anonymous: ~5000 characters a day per IP, 500 bytes per request.
  function mmCode(code) {
    const c = SL.normLang(code);
    if (!c || c === 'auto') return 'autodetect';
    if (c === 'fil') return 'tl';
    return c;
  }

  /** Split text into pieces of at most `max` characters, at sentence ends or spaces. */
  function pieces(text, max) {
    const out = [];
    let rest = text;
    while (rest.length > max) {
      const cut = rest.slice(0, max);
      let at = Math.max(cut.lastIndexOf('. '), cut.lastIndexOf('? '), cut.lastIndexOf('! '), cut.lastIndexOf('。'), cut.lastIndexOf('\n'));
      if (at < max / 3) at = cut.lastIndexOf(' ');
      if (at < max / 3) at = max - 1;
      out.push(rest.slice(0, at + 1).trim());
      rest = rest.slice(at + 1);
    }
    if (rest.trim()) out.push(rest.trim());
    return out;
  }

  // MyMemory's answer is its best translation-memory hit, which can be junk: "()" for casas,
  // "The bathroom?" for "¿Dónde está el baño?", "Thank you." for "Las casas son grandes."
  // (misaligned public corpora), "Walk up" for a whole Malay sentence. Its machine translation
  // ("MT!") only comes back when no memory matches exactly. So: take an exact-segment MT
  // answer if there is one, else a memory hit we can trust; for a sentence with only
  // doubtful hits, ask once more with the first letter's case flipped, which gets the MT.
  const LETTERS = /\p{L}/u;
  const words = (t) => t.split(/\s+/).filter(Boolean).length;
  function mmPick(q, j) {
    const want = q.trim().toLowerCase();
    const def = decodeEntities((j.responseData && j.responseData.translatedText) || '').trim();
    let best = null;
    let bestScore = -Infinity;
    const n = words(q);
    const misfits = (t) => n >= 4 && (words(t) / n < 0.5 || words(t) / n > 2.5); // "Walk up" for a five-word sentence
    (j.matches || []).forEach((m, i) => {
      const t = decodeEntities(m.translation || '').trim();
      if (!t || !LETTERS.test(t) || String(m.segment || '').trim().toLowerCase() !== want) return;
      const mt = m['created-by'] === 'MT!';
      if (!mt && Number(m.match) < 0.95) return;
      const quality = Number(m.quality) || 0;
      const misfit = misfits(t);
      const doubtful = !mt && (quality === 0 || /Public_Corpora/i.test(m['created-by'] || '') || misfit);
      const score = (mt ? 1000 : 0) + (doubtful ? -500 : 0) + Math.min(Number(m['usage-count']) || 0, 20) * 3 + quality / 25 + (t === def ? 1 : 0) - i * 0.01;
      if (score > bestScore) {
        bestScore = score;
        best = { text: t, mt, doubtful, misfit: !mt && misfit };
      }
    });
    if (best) return best;
    return def && LETTERS.test(def) && !/^MYMEMORY WARNING/i.test(def) ? { text: def, mt: false, doubtful: true, misfit: misfits(def) } : null;
  }

  async function mmFetch(text, sl, tl) {
    const url = `https://api.mymemory.translated.net/get?q=${encodeURIComponent(text)}&langpair=${encodeURIComponent(mmCode(sl))}|${encodeURIComponent(mmCode(tl))}`;
    // MyMemory answers errors (bad language pair, quota) as JSON with HTTP 403/429; only the
    // quota or a 429 means "back off".
    const res = await fetchT(url, { credentials: 'omit' }, 15000);
    if (res.status === 429) {
      await block('mymemory', 'too many requests (HTTP 429)', 3600 * 1000);
      throw new Blocked('mymemory', 'MyMemory is limiting requests');
    }
    let j;
    try {
      j = await res.json();
    } catch {
      throw new Error('MyMemory: HTTP ' + res.status);
    }
    const details = String(j.responseDetails || '');
    if (j.quotaFinished || /QUOTA|ALL AVAILABLE FREE/i.test(details) || Number(j.responseStatus) === 429) {
      await block('mymemory', 'daily free limit reached', 6 * 3600 * 1000);
      throw new Blocked('mymemory', 'MyMemory’s free daily limit is used up');
    }
    if (/TWO DISTINCT LANGUAGES/i.test(details)) return { same: true };
    if (Number(j.responseStatus) !== 200) throw new Error('MyMemory: ' + (details || 'HTTP ' + j.responseStatus).slice(0, 120));
    return j;
  }

  async function mymemoryOne(text, sl, tl) {
    const j = await mmFetch(text, sl, tl);
    if (j.same) return { text, matches: [] };
    let pick = mmPick(text, j);
    if ((!pick || pick.doubtful) && /\s/.test(text.trim())) {
      const first = text.trim().charAt(0);
      const flipped = first === first.toUpperCase() ? first.toLowerCase() : first.toUpperCase();
      if (flipped !== first) {
        try {
          const variant = flipped + text.trim().slice(1);
          const j2 = await mmFetch(variant, sl, tl);
          const p2 = j2.same ? null : mmPick(variant, j2);
          if (p2 && (p2.mt || !p2.doubtful)) pick = p2;
        } catch (e) {
          if (e.blocked) throw e;
        }
      }
    }
    // a misaligned public-corpus hit, or one far too short/long, is worse than no answer
    if (!pick || pick.misfit || (pick.doubtful && words(text) >= 3 && isCorpusJunk(text, j))) {
      throw new Error('MyMemory has no translation for this');
    }
    return { text: pick.text, matches: j.matches || [], src: j.responseData && j.responseData.detectedLanguage };
  }

  /** The only answer for a sentence is a quality-0 public-corpus entry (known misalignments). */
  function isCorpusJunk(text, j) {
    const want = text.trim().toLowerCase();
    const exact = (j.matches || []).filter((m) => String(m.segment || '').trim().toLowerCase() === want);
    return exact.length > 0 && exact.every((m) => !(Number(m.quality) > 0) && /Public_Corpora/i.test(m['created-by'] || ''));
  }

  async function mymemoryFull(text, sl, tl) {
    if (await blocked('mymemory')) throw new Blocked('mymemory', 'MyMemory’s free daily limit is used up');
    const parts = pieces(text, 450);
    const res = [];
    for (const p of parts) res.push(await mymemoryOne(p, sl, tl));
    return { text: res.map((r) => r.text).join(' '), matches: res.length === 1 ? res[0].matches : [], src: (res[0] && res[0].src) || sl };
  }

  async function mymemory(text, sl, tl) {
    return (await mymemoryFull(text, sl, tl)).text;
  }

  // ---------------------------------------------------------------- local romanization
  // Used when Google (which gives romanization with translations) is unavailable.
  // Scripts with a simple, standard letter-for-letter scheme only.
  const CYR = {
    а: 'a', б: 'b', в: 'v', г: 'g', д: 'd', е: 'e', ё: 'yo', ж: 'zh', з: 'z', и: 'i', й: 'y', к: 'k', л: 'l', м: 'm',
    н: 'n', о: 'o', п: 'p', р: 'r', с: 's', т: 't', у: 'u', ф: 'f', х: 'kh', ц: 'ts', ч: 'ch', ш: 'sh', щ: 'shch',
    ъ: '', ы: 'y', ь: '', э: 'e', ю: 'yu', я: 'ya',
    // Kazakh, Kyrgyz, Tatar, Tajik, Mongolian, Bashkir extras
    ә: 'ä', ғ: 'gh', қ: 'q', ң: 'ng', ө: 'ö', ұ: 'u', ү: 'ü', һ: 'h', і: 'i', ҳ: 'h', ҷ: 'j', ӣ: 'i', ӯ: 'u', ҙ: 'z', ҫ: 's', ҡ: 'q', җ: 'zh',
  };
  const CYR_LANG = {
    uk: { г: 'h', ґ: 'g', е: 'e', є: 'ye', и: 'y', і: 'i', ї: 'yi', й: 'y', х: 'kh', щ: 'shch', ь: '', "'": '', '’': '' },
    be: { г: 'h', і: 'i', ў: 'w', ы: 'y', э: 'e', х: 'kh', ь: '', "'": '', '’': '' },
    bg: { ъ: 'a', щ: 'sht', х: 'h', ц: 'ts', ь: 'y', ю: 'yu', я: 'ya' },
    sr: { ђ: 'đ', ж: 'ž', ј: 'j', љ: 'lj', њ: 'nj', ћ: 'ć', ч: 'č', џ: 'dž', ш: 'š', х: 'h', ц: 'c', и: 'i', е: 'e' },
    mk: { ѓ: 'gj', ќ: 'kj', ѕ: 'dz', ј: 'j', љ: 'lj', њ: 'nj', џ: 'dž', ж: 'zh', ч: 'ch', ш: 'sh', ц: 'c', х: 'h' },
  };
  CYR_LANG.bs = CYR_LANG.sr;

  const GREEK_DI = { ου: 'ou', αυ: 'av', ευ: 'ev', ηυ: 'iv', γγ: 'ng', γκ: 'gk', γξ: 'nx', γχ: 'nch', μπ: 'mp', ντ: 'nt', τσ: 'ts', τζ: 'tz' };
  const GREEK = {
    α: 'a', β: 'v', γ: 'g', δ: 'd', ε: 'e', ζ: 'z', η: 'i', θ: 'th', ι: 'i', κ: 'k', λ: 'l', μ: 'm', ν: 'n', ξ: 'x', ο: 'o',
    π: 'p', ρ: 'r', σ: 's', ς: 's', τ: 't', υ: 'y', φ: 'f', χ: 'ch', ψ: 'ps', ω: 'o',
  };
  const GEORGIAN = {
    ა: 'a', ბ: 'b', გ: 'g', დ: 'd', ე: 'e', ვ: 'v', ზ: 'z', თ: 't', ი: 'i', კ: 'k’', ლ: 'l', მ: 'm', ნ: 'n', ო: 'o', პ: 'p’',
    ჟ: 'zh', რ: 'r', ს: 's', ტ: 't’', უ: 'u', ფ: 'p', ქ: 'k', ღ: 'gh', ყ: 'q’', შ: 'sh', ჩ: 'ch', ც: 'ts', ძ: 'dz', წ: 'ts’',
    ჭ: 'ch’', ხ: 'kh', ჯ: 'j', ჰ: 'h',
  };
  const ARMENIAN = {
    ա: 'a', բ: 'b', գ: 'g', դ: 'd', ե: 'e', զ: 'z', է: 'e', ը: 'ə', թ: 't’', ժ: 'zh', ի: 'i', լ: 'l', խ: 'kh', ծ: 'ts', կ: 'k',
    հ: 'h', ձ: 'dz', ղ: 'gh', ճ: 'ch', մ: 'm', յ: 'y', ն: 'n', շ: 'sh', ո: 'o', չ: 'ch’', պ: 'p', ջ: 'j', ռ: 'r', ս: 's',
    վ: 'v', տ: 't', ր: 'r', ց: 'ts’', ւ: 'v', փ: 'p’', ք: 'k’', օ: 'o', ֆ: 'f', և: 'ev',
  };

  // Korean: Revised Romanization, syllable by syllable, with liaison of a final consonant
  // into a following ㅇ (한국어 → hangugeo). Sound changes beyond that are not modelled.
  const KO_I = ['g', 'kk', 'n', 'd', 'tt', 'r', 'm', 'b', 'pp', 's', 'ss', '', 'j', 'jj', 'ch', 'k', 't', 'p', 'h'];
  const KO_V = ['a', 'ae', 'ya', 'yae', 'eo', 'e', 'yeo', 'ye', 'o', 'wa', 'wae', 'oe', 'yo', 'u', 'wo', 'we', 'wi', 'yu', 'eu', 'ui', 'i'];
  const KO_F = ['', 'k', 'k', 'k', 'n', 'n', 'n', 't', 'l', 'k', 'm', 'l', 'l', 'l', 'p', 'l', 'm', 'p', 'p', 't', 't', 'ng', 't', 't', 'k', 't', 'p', 't'];
  // final consonant carried over to the next syllable before ㅇ: [stays, moves]
  const KO_LINK = {
    1: ['', 'g'], 2: ['', 'kk'], 3: ['k', 's'], 4: ['', 'n'], 5: ['n', 'j'], 6: ['n', ''], 7: ['', 'd'], 8: ['', 'r'], 9: ['l', 'g'],
    10: ['l', 'm'], 11: ['l', 'b'], 12: ['l', 's'], 13: ['l', 't'], 14: ['l', 'p'], 15: ['l', ''], 16: ['', 'm'], 17: ['', 'b'],
    18: ['p', 's'], 19: ['', 's'], 20: ['', 'ss'], 22: ['', 'j'], 23: ['', 'ch'], 24: ['', 'k'], 25: ['', 't'], 26: ['', 'p'], 27: ['', ''],
  };
  function romanizeKo(text) {
    const syl = [...text];
    let out = '';
    let carry = null;
    for (let i = 0; i < syl.length; i++) {
      const c = syl[i].codePointAt(0) - 0xac00;
      if (c < 0 || c > 11171) {
        carry = null;
        out += syl[i];
        continue;
      }
      const ini = Math.floor(c / 588);
      const med = Math.floor((c % 588) / 28);
      const fin = c % 28;
      out += carry !== null ? carry : KO_I[ini];
      carry = null;
      out += KO_V[med];
      const next = syl[i + 1] ? syl[i + 1].codePointAt(0) - 0xac00 : -1;
      const nextIni = next >= 0 && next <= 11171 ? Math.floor(next / 588) : -1;
      if (fin && nextIni === 11 && KO_LINK[fin]) {
        out += KO_LINK[fin][0];
        carry = KO_LINK[fin][1];
      } else if (fin === 8 && nextIni === 5) out += 'l'; // ㄹㄹ → ll
      else out += KO_F[fin];
    }
    return out;
  }

  // Devanagari (Hindi, Marathi, Nepali): letters → plain Latin, with the usual deletion of
  // the inherent "a" at word end and between consonants (सबसे → sabse, घर → ghar).
  const DV_C = {
    क: 'k', ख: 'kh', ग: 'g', घ: 'gh', ङ: 'ng', च: 'ch', छ: 'chh', ज: 'j', झ: 'jh', ञ: 'ny', ट: 't', ठ: 'th', ड: 'd', ढ: 'dh',
    ण: 'n', त: 't', थ: 'th', द: 'd', ध: 'dh', न: 'n', प: 'p', फ: 'ph', ब: 'b', भ: 'bh', म: 'm', य: 'y', र: 'r', ल: 'l', ळ: 'l',
    व: 'v', श: 'sh', ष: 'sh', स: 's', ह: 'h', क़: 'q', ख़: 'kh', ग़: 'gh', ज़: 'z', ड़: 'r', ढ़: 'rh', फ़: 'f',
  };
  const DV_NUKTA = { क: 'q', ख: 'kh', ग: 'gh', ज: 'z', ड: 'r', ढ: 'rh', फ: 'f', य: 'y' };
  const DV_V = { अ: 'a', आ: 'aa', इ: 'i', ई: 'ee', उ: 'u', ऊ: 'oo', ऋ: 'ri', ए: 'e', ऐ: 'ai', ओ: 'o', औ: 'au', ऑ: 'o' };
  const DV_M = { 'ा': 'aa', 'ि': 'i', 'ी': 'ee', 'ु': 'u', 'ू': 'oo', 'ृ': 'ri', 'े': 'e', 'ै': 'ai', 'ो': 'o', 'ौ': 'au', 'ॉ': 'o' };
  function romanizeDevaWord(w) {
    // syllables: { c: consonant latin, v: vowel latin, inherent: bool, tail: '' }
    const ch = [...w];
    const syl = [];
    for (let i = 0; i < ch.length; i++) {
      const c = ch[i];
      if (DV_C[c] !== undefined) {
        let lat = DV_C[c];
        if (ch[i + 1] === '़') {
          lat = DV_NUKTA[c] || lat;
          i++;
        }
        const s = { c: lat, v: 'a', inherent: true, tail: '' };
        const nx = ch[i + 1];
        if (nx === '्') {
          s.v = '';
          s.inherent = false;
          i++;
        } else if (DV_M[nx] !== undefined) {
          s.v = DV_M[nx];
          s.inherent = false;
          i++;
        }
        syl.push(s);
      } else if (DV_V[c] !== undefined) syl.push({ c: '', v: DV_V[c], inherent: false, tail: '' });
      else if (c === 'ं' || c === 'ँ') {
        if (syl.length) syl[syl.length - 1].tail += 'n';
      } else if (c === 'ः') {
        if (syl.length) syl[syl.length - 1].tail += 'h';
      } else syl.push({ c: '', v: c, inherent: false, tail: '' });
    }
    // schwa deletion: word-final, then V C a C V from the right
    const last = syl[syl.length - 1];
    if (syl.length > 1 && last && last.inherent && !last.tail) last.v = '';
    for (let i = syl.length - 2; i >= 1; i--) {
      const s = syl[i];
      if (!s.inherent || s.tail) continue;
      const prev = syl[i - 1];
      const next = syl[i + 1];
      if (prev.v && next.c && next.v && syl[i + 1].v !== '') {
        s.v = '';
        i--;
      }
    }
    return syl.map((s) => s.c + s.v + s.tail).join('');
  }

  /** Romanize text in scripts we can do locally. Returns '' when we can't. */
  function romanize(text, lang) {
    const t = String(text || '').normalize('NFC');
    const code = SL.normLang(lang);
    const base = code.split('-')[0];
    if (/[가-힣]/.test(t)) return romanizeKo(t);
    if (/[Ѐ-ӿ]/.test(t)) {
      const extra = CYR_LANG[base] || {};
      return t
        .normalize('NFD')
        .replace(/[̀́]/g, '')
        .normalize('NFC')
        .replace(/[Ѐ-ӿ'’]/g, (c) => {
          const lc = c.toLowerCase();
          const r = extra[lc] !== undefined ? extra[lc] : CYR[lc] !== undefined ? CYR[lc] : c;
          return c !== lc && r ? r.charAt(0).toUpperCase() + r.slice(1) : r;
        });
    }
    if (/[Ͱ-Ͽἀ-῿]/.test(t)) {
      const plain = t.normalize('NFD').replace(/[̀-ͯ]/g, '').normalize('NFC');
      let out = '';
      const chars = [...plain];
      for (let i = 0; i < chars.length; i++) {
        const c = chars[i];
        const lc = c.toLowerCase();
        const di = GREEK_DI[lc + (chars[i + 1] || '').toLowerCase()];
        let r;
        if (di) {
          r = di;
          i++;
        } else r = GREEK[lc] !== undefined ? GREEK[lc] : c;
        out += c !== lc && r ? r.charAt(0).toUpperCase() + r.slice(1) : r;
      }
      return out;
    }
    if (/[Ⴀ-ჿ]/.test(t)) return t.replace(/[Ⴀ-ჿ]/g, (c) => (GEORGIAN[c] !== undefined ? GEORGIAN[c] : c));
    if (/[԰-֏]/.test(t)) {
      return t
        .replace(/[՛-՞]/g, '')
        .replace(/(^|[^Ա-և])([Եե])/g, (_, a, e) => a + (e === 'Ե' ? 'Ye' : 'ye'))
        .replace(/(^|[^Ա-և])([Ոո])(?![ւՒ])/g, (_, a, o) => a + (o === 'Ո' ? 'Vo' : 'vo'))
        .replace(/[Ոո][ւՒ]/g, (m) => (m[0] === 'Ո' ? 'U' : 'u'))
        .replace(/[Ա-և]/g, (c) => {
          const lc = c.toLowerCase();
          const r = ARMENIAN[lc] !== undefined ? ARMENIAN[lc] : c;
          return c !== lc && r ? r.charAt(0).toUpperCase() + r.slice(1) : r;
        });
    }
    if (/[ऀ-ॿ]/.test(t)) return t.replace(/[ऀ-ॿ]+/g, romanizeDevaWord);
    return '';
  }

  // ---------------------------------------------------------------- choosing a provider
  function chainFor(s, provider) {
    const deeplOk = !!s.deeplKey;
    const libreOk = !!s.libreUrl;
    let chain;
    if (provider === 'deepl' && deeplOk) chain = ['deepl', 'google', 'libre', 'mymemory'];
    else if (provider === 'libre' && libreOk) chain = ['libre', 'google', 'deepl', 'mymemory'];
    else if (provider === 'mymemory') chain = ['mymemory', 'google', 'deepl', 'libre'];
    else chain = ['google', 'deepl', 'libre', 'mymemory'];
    return chain.filter((p) => (p === 'deepl' ? deeplOk : p === 'libre' ? libreOk : true));
  }

  async function runOne(p, text, sl, tl, s) {
    if (p === 'google') return google(text, sl, tl);
    if (p === 'deepl') return { text: (await deepl([text], sl, tl, s.deeplKey))[0] || '', translit: '', via: 'deepl' };
    if (p === 'libre') return { text: (await libre([text], sl, tl, s.libreUrl, s.libreKey))[0] || '', translit: '', via: 'libre' };
    const r = await mymemoryFull(text, sl, tl);
    return { text: r.text, translit: '', via: 'mymemory', src: r.src };
  }

  /** Short sentence for the UI after a fallback ("Google is limiting requests — using MyMemory"). */
  function noteFor(first, firstErr, used) {
    if (!firstErr || first === used) return '';
    const who = NAMES[first] || first;
    const why = firstErr.blocked ? `${who} is limiting requests` : `${who} isn’t answering`;
    return `${why} — using ${NAMES[used] || used}`;
  }

  /** Best error to show when every provider failed. */
  function finalError(errs) {
    const real = errs.find((e) => !e.blocked);
    if (errs.length && errs.every((e) => e.blocked)) {
      const err = new Error('Translation services are limiting requests. Try again in a few minutes.');
      err.blocked = true;
      return err;
    }
    return real || errs[0] || new Error('Translation unavailable');
  }

  /** Romanization without Google: local tables, or (single words) a dictionary reading. */
  async function fallbackTranslit(text, sl) {
    const local = romanize(text, sl);
    if (local) return local;
    const t = String(text || '').trim();
    if (SL.dict && SL.dict.reading && t.length <= 12 && !/\s/.test(t)) {
      try {
        return await SL.dict.reading(t, sl);
      } catch {}
    }
    return '';
  }

  /** Translate one string. Returns { text, translit, via, note? }. */
  async function translate(text, sl, tl, opts = {}) {
    text = String(text || '').trim();
    if (!text) return { text: '', translit: '' };
    const s = opts.settings || (await SL.getSettings());
    const provider = opts.provider || s.translator;

    // background "readings" asks Google for the romanization of single words. Don't spend
    // MyMemory quota on those: if Google refuses, answer from local tables / dictionaries.
    if (opts.translit && opts.provider === 'google') {
      const k2 = ['translit', sl, tl, text].join('\u0001');
      const hit2 = cache.get(k2);
      if (hit2) return hit2;
      let r = null;
      if (!(await googleAllBlocked())) {
        try {
          r = await google(text, sl, tl);
        } catch {}
      }
      if (!r) r = { text: '', translit: '', via: 'local' };
      if (!r.translit) r.translit = await fallbackTranslit(text, sl);
      return cache.set(k2, r);
    }

    const ck = [provider, sl, tl, text].join('\u0001');
    const hit = cache.get(ck);
    if (hit && (!opts.translit || hit.translit || hit.translitTried)) return hit;

    let res = null;
    const errs = [];
    const chain = chainFor(s, provider);
    for (const p of chain) {
      try {
        res = await runOne(p, text, sl, tl, s);
        if (errs.length) res.note = noteFor(chain[0], errs[0], p);
        break;
      } catch (e) {
        errs.push(e);
      }
    }
    if (!res) throw finalError(errs);

    if (!res.translit && opts.translit) {
      if (res.via !== 'google' && !(await googleAllBlocked())) {
        try {
          res.translit = (await google(text, sl, tl)).translit;
        } catch {}
      }
      if (!res.translit) res.translit = await fallbackTranslit(text, sl);
      res.translitTried = true;
    }
    return cache.set(ck, res);
  }

  async function googleAllBlocked() {
    for (const h of GOOGLE_HOSTS) if (!(await blocked(h.name))) return false;
    return true;
  }

  /** Translate many short lines (subtitle cues) in few requests. Returns string[] aligned to input.
   *  When Google refuses us and no DeepL/LibreTranslate is configured, small batches go line by
   *  line through MyMemory; large ones throw, so the player stops prefetching and translates
   *  each line when it is shown (MyMemory's free quota is too small for whole tracks). */
  async function translateBatch(lines, sl, tl) {
    const s = await SL.getSettings();
    const provider = s.translator;
    const out = new Array(lines.length);
    const todo = [];
    lines.forEach((l, i) => {
      const clean = String(l || '').replace(/\s*\n\s*/g, ' ').trim();
      const hit = cache.get([provider, sl, tl, clean].join('\u0001'));
      if (!clean) out[i] = '';
      else if (hit) out[i] = hit.text;
      else todo.push({ i, clean });
    });
    if (!todo.length) return out;

    const put = (item, text, via) => {
      out[item.i] = text;
      cache.set([provider, sl, tl, item.clean].join('\u0001'), { text, translit: '', via });
    };
    const viaDeepl = async (items) => {
      for (let k = 0; k < items.length; k += 50) {
        const part = items.slice(k, k + 50);
        const res = await deepl(part.map((p) => p.clean), sl, tl, s.deeplKey);
        part.forEach((p, j) => put(p, res[j] || '', 'deepl'));
      }
    };
    const viaLibre = async (items) => {
      for (let k = 0; k < items.length; k += 40) {
        const part = items.slice(k, k + 40);
        const res = await libre(part.map((p) => p.clean), sl, tl, s.libreUrl, s.libreKey);
        part.forEach((p, j) => put(p, res[j] || '', 'libre'));
      }
    };

    if (provider === 'deepl' && s.deeplKey) {
      try {
        await viaDeepl(todo);
        return out;
      } catch {}
    }
    if (provider === 'libre' && s.libreUrl) {
      try {
        await viaLibre(todo);
        return out;
      } catch {}
    }

    // Google: join lines with newlines, ~3500 chars per request, then split back.
    const chunks = [];
    let cur = [];
    let len = 0;
    for (const t of todo) {
      if (len + t.clean.length > 3500 && cur.length) {
        chunks.push(cur);
        cur = [];
        len = 0;
      }
      cur.push(t);
      len += t.clean.length + 1;
    }
    if (cur.length) chunks.push(cur);

    let refused = false;
    const runChunk = async (chunk) => {
      if (refused) return;
      try {
        const res = await google(chunk.map((c) => c.clean).join('\n'), sl, tl);
        const parts = res.text.split('\n');
        if (parts.length === chunk.length) {
          chunk.forEach((c, j) => put(c, parts[j].trim(), 'google'));
          return;
        }
      } catch (e) {
        if (e.blocked) {
          refused = true;
          return;
        }
      }
      // Line count drifted: translate one by one (small concurrency).
      for (let j = 0; j < chunk.length && !refused; j += 4) {
        await Promise.all(
          chunk.slice(j, j + 4).map(async (c) => {
            try {
              put(c, (await google(c.clean, sl, tl)).text, 'google');
            } catch (e) {
              if (e.blocked) refused = true;
            }
          })
        );
      }
    };
    if (!(await googleAllBlocked())) {
      for (let k = 0; k < chunks.length && !refused; k += 3) await Promise.all(chunks.slice(k, k + 3).map(runChunk));
    } else refused = true;

    const left = todo.filter((t) => out[t.i] === undefined);
    if (!left.length) return out;
    if (s.deeplKey) {
      try {
        await viaDeepl(left);
        return out;
      } catch {}
    }
    if (s.libreUrl) {
      try {
        await viaLibre(left);
        return out;
      } catch {}
    }
    if (left.length <= 8 && !(await blocked('mymemory'))) {
      // one at a time, one retry: MyMemory drops parallel or bursty requests now and then
      for (const c of left) {
        for (let attempt = 0; attempt < 2 && out[c.i] === undefined; attempt++) {
          try {
            put(c, await mymemory(c.clean, sl, tl), 'mymemory');
          } catch (e) {
            if (e.blocked) break;
            if (/no translation/i.test(e.message)) {
              out[c.i] = ''; // MyMemory only had junk for this line; not cached, Google may be back later
              break;
            }
          }
        }
      }
      const still = left.filter((t) => out[t.i] === undefined);
      if (!still.length) return out;
    }
    if (refused) {
      const err = new Error('Google is limiting requests — lines are translated as they are shown');
      err.blocked = true;
      throw err;
    }
    left.forEach((t) => {
      if (out[t.i] === undefined) out[t.i] = '';
    });
    return out;
  }

  /** Which free services are currently refusing us: [{ provider, until, reason }]. */
  async function status() {
    const list = await SL.net.blockList();
    return Object.entries(list).map(([provider, b]) => ({ provider, until: b.until, reason: b.reason }));
  }

  SL.translate = translate;
  SL.translateBatch = translateBatch;
  SL.translateStatus = status;
  SL.googleRequest = googleRequest;
  SL.googleAllBlocked = googleAllBlocked;
  SL.mymemory = mymemoryFull;
  SL.romanize = romanize;
  SL.gcode = gcode;
})(typeof globalThis !== 'undefined' ? globalThis : self);
