/* Subling — settings defaults, storage helpers and small utilities. */
(function (g) {
  const SL = (g.SL = g.SL || {});
  const api = g.chrome || g.browser;

  function guessNative() {
    try {
      const nav = g.navigator && (g.navigator.language || '');
      const n = SL.normLang ? SL.normLang(nav) : 'en';
      return n || 'en';
    } catch {
      return 'en';
    }
  }

  const DEFAULTS = {
    enabled: true,
    renderMode: 'full', // full | light (light: no word colouring on pages, no readings, no background translation prefetch)
    theme: 'auto', // auto | light | dark — popup, settings and library pages
    onboarded: false,
    targetLang: 'es',
    nativeLang: guessNative() === 'es' ? 'en' : guessNative(),

    // Subtitles on video sites
    subsEnabled: true,
    translationMode: 'show', // show | blur | hide
    translationSource: 'auto', // auto (official track first) | machine | track
    showRomanization: false,
    showReadings: true, // furigana / pinyin above words
    toolbar: 'auto', // auto (shows on pointer near the bottom of the video) | always | hidden
    subtitleScale: 1,
    subtitleBottom: 9, // % from the bottom of the video
    hideNativeSubs: true,
    autoPause: false,
    pauseOnHover: true,
    colorWords: true,
    highlightStyle: 'underline', // underline | text | background
    colorNew: '#4ea1ff',
    colorLearning: '#ffb02e',
    showComprehension: true,
    subtitleDelay: 0, // seconds, + means later
    hideSubsUntilHover: false,

    // Lookups
    lookupTrigger: 'click', // click | hover
    pauseOnLookup: true,
    dictGoogle: true,
    dictWiktionary: true,
    dictJisho: true,
    exTatoeba: true,
    exGoogle: true,
    exHistory: true,
    translator: 'google', // google | deepl | libre | mymemory
    deeplKey: '',
    libreUrl: '',
    libreKey: '',
    ttsOnLookup: false,
    ttsVoice: '',
    ttsRate: 1,
    externalLinks: true,

    // Any web page
    pageLookup: true, // Shift + hover / Alt + click on any page
    pageLookupKey: 'Shift',
    pageHighlight: false,

    // Anki (AnkiConnect)
    ankiUrl: 'http://127.0.0.1:8765',
    ankiKey: '',
    ankiDeck: 'Subling',
    ankiDeckByLang: {}, // { lang: deck } — deck chosen per learning language; falls back to ankiDeck
    ankiWordCard: false, // also make a word (vocabulary) card from each note
    ankiModel: 'Subling Sentence',
    ankiFieldMap: null, // null = built-in note type; otherwise { field: source }
    ankiTags: 'subling',
    ankiScreenshot: true,
    ankiAudio: true,
    ankiWordAudio: true,
    ankiAudioPad: 0.25,
    ankiAllowDuplicates: false,
    ankiImageWidth: 640,
    markLearningOnAdd: true,
    ankiTabAudio: true,

    // Shortcuts (single keys, ignored while typing)
    keyPrev: 'a',
    keyReplay: 's',
    keyNext: 'd',
    keyAutoPause: 'q',
    keyTranslation: 'x',
    keyTranscript: 'h',
    keyAddLine: 'e',
    keyKnownLine: 'w',
    keySubs: 'c',
    keyBookmark: 'b',

    disabledSites: [],
  };

  // Built-in Anki fields and where their contents come from.
  const ANKI_SOURCES = [
    ['Sentence', 'sentenceHtml'],
    ['SentenceTranslation', 'sentenceTranslation'],
    ['Word', 'word'],
    ['Reading', 'readingFurigana'],
    ['Definition', 'definition'],
    ['Image', 'image'],
    ['SentenceAudio', 'sentenceAudio'],
    ['WordAudio', 'wordAudio'],
    ['Source', 'source'],
    ['Notes', 'notes'],
    ['WordCard', 'wordCard'],
  ];

  const SOURCE_LABELS = {
    '': '(leave empty)',
    word: 'Word',
    lemma: 'Base form of the word',
    reading: 'Reading / romanization',
    readingFurigana: 'Reading in Anki furigana format (食[た]べる)',
    sentence: 'Sentence (plain)',
    sentenceHtml: 'Sentence (word in bold)',
    sentenceCloze: 'Sentence (cloze {{c1::word}})',
    sentenceTranslation: 'Sentence translation',
    definition: 'Definition',
    wordTranslation: 'Word translation (short)',
    wordAudio: 'Word audio',
    sentenceAudio: 'Sentence audio',
    image: 'Screenshot',
    source: 'Source (title + time + link)',
    url: 'Page link',
    notes: 'Notes',
    wordCard: '“1” when “Also make a word card” is on',
  };

  /** Anki deck for a learning language: its own deck if set, else the default deck. */
  /** Stable key for "the same video" across visits: YouTube video id, Netflix title id, else origin + path. */
  function videoKey(url) {
    try {
      const u = new URL(url);
      const h = u.hostname.replace(/^www\.|^m\./, '');
      if (h === 'youtu.be') return 'yt:' + u.pathname.slice(1);
      if (/youtube\.com$/.test(h)) {
        const v = u.searchParams.get('v') || (u.pathname.match(/^\/(?:shorts|embed|live)\/([\w-]{6,})/) || [])[1];
        if (v) return 'yt:' + v;
      }
      if (/netflix\.com$/.test(h)) {
        const m = u.pathname.match(/\/watch\/(\d+)/);
        if (m) return 'nf:' + m[1];
      }
      return u.origin + u.pathname.replace(/\/+$/, '');
    } catch {
      return String(url || '');
    }
  }

  function deckFor(s, lang) {
    s = s || DEFAULTS;
    const byLang = s.ankiDeckByLang || {};
    const l = SL.normLang ? SL.normLang(lang || s.targetLang) : lang || s.targetLang;
    return String(byLang[l] || '').trim() || String(s.ankiDeck || '').trim() || 'Subling';
  }

  async function getSettings() {
    const res = await api.storage.sync.get('settings');
    return Object.assign({}, DEFAULTS, res.settings || {});
  }

  // Serialized: overlapping calls merge in order instead of overwriting each other.
  let setChain = Promise.resolve();
  function setSettings(patch) {
    const p = setChain.then(() => writeSettings(patch));
    setChain = p.catch(() => {});
    return p;
  }

  async function writeSettings(patch) {
    const cur = await getSettings();
    const next = Object.assign({}, cur, patch);
    // Only store values that differ from defaults (keeps sync small).
    const store = {};
    for (const k of Object.keys(next)) {
      if (JSON.stringify(next[k]) !== JSON.stringify(DEFAULTS[k])) store[k] = next[k];
    }
    await api.storage.sync.set({ settings: store });
    return next;
  }

  function onSettings(cb) {
    api.storage.onChanged.addListener((changes, area) => {
      if (area === 'sync' && changes.settings) {
        cb(Object.assign({}, DEFAULTS, changes.settings.newValue || {}));
      }
    });
  }

  // ---------- utilities ----------
  const ESC = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ESC[c]);
  }

  function normWord(w, lang) {
    let s = String(w || '').normalize('NFC');
    s = s.replace(/^[\p{P}\p{S}\s]+|[\p{P}\p{S}\s]+$/gu, '');
    try {
      s = s.toLocaleLowerCase(lang || undefined);
    } catch {
      s = s.toLowerCase();
    }
    return s;
  }

  function fmtTime(sec) {
    if (!isFinite(sec)) return '0:00';
    sec = Math.max(0, sec);
    const h = Math.floor(sec / 3600);
    const m = Math.floor((sec % 3600) / 60);
    const s = Math.floor(sec % 60);
    const mm = h ? String(m).padStart(2, '0') : String(m);
    return (h ? h + ':' : '') + mm + ':' + String(s).padStart(2, '0');
  }

  function hash(str) {
    let h = 2166136261 >>> 0;
    for (let i = 0; i < str.length; i++) {
      h ^= str.charCodeAt(i);
      h = Math.imul(h, 16777619) >>> 0;
    }
    return h.toString(36);
  }

  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

  async function send(type, data) {
    try {
      const res = await api.runtime.sendMessage(Object.assign({ type }, data || {}));
      if (!res) throw new Error('No response from Subling background');
      if (!res.ok) throw new Error(res.error || 'Request failed');
      return res.data;
    } catch (e) {
      const msg = String((e && e.message) || e);
      if (/context invalidated|Receiving end does not exist/i.test(msg)) {
        throw new Error('Subling was updated. Reload this page.');
      }
      throw e;
    }
  }

  SL.DEFAULTS = DEFAULTS;
  SL.ANKI_SOURCES = ANKI_SOURCES;
  SL.SOURCE_LABELS = SOURCE_LABELS;
  SL.deckFor = deckFor;
  SL.videoKey = videoKey;
  SL.getSettings = getSettings;
  SL.setSettings = setSettings;
  SL.onSettings = onSettings;
  SL.esc = esc;
  SL.normWord = normWord;
  SL.fmtTime = fmtTime;
  SL.hash = hash;
  SL.sleep = sleep;
  SL.send = send;
  SL.api = api;
})(typeof globalThis !== 'undefined' ? globalThis : self);
