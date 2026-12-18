/* Subling — shared word lists and decks: one small JSON file, by link (a secret GitHub gist made
 * with the Sync sign-in) or as a file. It holds only the words or card text that were chosen:
 * never settings, keys, statuses, history, pictures or sound. Everything read is checked and cut
 * to size here before any of it is used. */
(function () {
  const SL = (globalThis.SL = globalThis.SL || {});

  const FORMAT = 'subling-share';
  const VERSION = 1;
  const FILE = 'subling-share.json';
  const MAX_WORDS = 20000;
  const MAX_CARDS = 2000;
  const LIM = { word: 100, title: 120, text: 1000, def: 2000, url: 2000 };
  const CARD_FIELDS = { word: LIM.word, reading: LIM.word, sentence: LIM.text, sentenceTranslation: LIM.text, wordTranslation: LIM.word * 2, definition: LIM.def, title: LIM.title * 2 };

  const str = (v, max) => (typeof v === 'string' ? v.replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, '').trim().slice(0, max) : '');
  const langOf = (v) => {
    const l = SL.normLang ? SL.normLang(str(v, 20)) : str(v, 20).toLowerCase();
    return /^[a-z]{2,3}(-[a-z0-9]{2,8})?$/i.test(l) ? l : '';
  };
  const time = (v) => (v == null || !Number.isFinite(+v) || +v < 0 ? null : Math.round(+v * 100) / 100);

  /** A card's text for sharing: no schedule, no pictures or sound, no notes of your own. */
  function cardForShare(c) {
    const out = {};
    for (const [k, max] of Object.entries(CARD_FIELDS)) {
      const v = str(c && c[k], max);
      if (v) out[k] = v;
    }
    const url = str(c && c.url, LIM.url);
    if (/^https:\/\//i.test(url)) {
      out.url = url;
      if (time(c.time) != null) out.time = time(c.time);
      if (time(c.end) != null) out.end = time(c.end);
    }
    return out.word || out.sentence ? out : null;
  }

  /** The file for a word list: just the words. */
  function makeWords(lang, words, title) {
    const l = langOf(lang);
    if (!l) throw new Error('Choose a language first.');
    const seen = new Set();
    const items = [];
    for (const w of words || []) {
      const v = str(w, LIM.word);
      if (!v || seen.has(v.toLocaleLowerCase())) continue;
      seen.add(v.toLocaleLowerCase());
      items.push(v);
      if (items.length >= MAX_WORDS) break;
    }
    if (!items.length) throw new Error('There are no words to share.');
    return { format: FORMAT, version: VERSION, kind: 'words', lang: l, title: str(title, LIM.title), made: new Date().toISOString().slice(0, 10), items };
  }

  /** The file for a deck: each card's text. */
  function makeDeck(lang, cards, title) {
    const l = langOf(lang);
    if (!l) throw new Error('Choose a language first.');
    const items = [];
    for (const c of cards || []) {
      if (c && c.lang && langOf(c.lang) !== l) continue;
      const s = cardForShare(c);
      if (s) items.push(s);
      if (items.length >= MAX_CARDS) break;
    }
    if (!items.length) throw new Error('There are no cards to share.');
    return { format: FORMAT, version: VERSION, kind: 'deck', lang: l, title: str(title, LIM.title), made: new Date().toISOString().slice(0, 10), items };
  }

  /** Reads a shared file (text or object). Throws with a plain message when it isn't one. */
  function parse(input) {
    let d = input;
    if (typeof d === 'string') {
      if (d.length > 8e6) throw new Error('That file is too big to be a shared list.');
      try {
        d = JSON.parse(d);
      } catch {
        throw new Error('That isn’t a Subling shared list.');
      }
    }
    if (!d || typeof d !== 'object' || d.format !== FORMAT) throw new Error('That isn’t a Subling shared list.');
    if (+d.version > VERSION) throw new Error('This list was shared from a newer Subling. Update Subling first.');
    const kind = d.kind === 'deck' ? 'deck' : d.kind === 'words' ? 'words' : '';
    const lang = langOf(d.lang);
    if (!kind || !lang || !Array.isArray(d.items)) throw new Error('That shared list is damaged.');
    const out = { kind, lang, title: str(d.title, LIM.title), made: /^\d{4}-\d\d-\d\d$/.test(d.made || '') ? d.made : '' };
    if (kind === 'words') out.items = makeWords(lang, d.items.filter((w) => typeof w === 'string')).items;
    else out.items = makeDeck(lang, d.items.filter((c) => c && typeof c === 'object' && !Array.isArray(c))).items;
    return out;
  }

  /** The gist id in a shared link (gist.github.com/<user>/<id>, the API address or the id). */
  function gistId(link) {
    const s = String(link || '').trim();
    if (/^[0-9a-f]{20,40}$/i.test(s)) return s.toLowerCase();
    let u;
    try {
      u = new URL(s);
    } catch {
      return '';
    }
    if (u.protocol !== 'https:') return '';
    const host = u.hostname.toLowerCase();
    const parts = u.pathname.split('/').filter(Boolean);
    let id = '';
    if (host === 'gist.github.com') id = parts[parts.length - 1] || '';
    else if (host === 'api.github.com' && parts[0] === 'gists') id = parts[1] || '';
    else if (host === 'gist.githubusercontent.com') id = parts[1] || '';
    id = id.replace(/\.git$/, '');
    return /^[0-9a-f]{20,40}$/i.test(id) ? id.toLowerCase() : '';
  }

  /** "Spanish · 120 words" */
  function describe(s) {
    const n = s.items.length;
    const what = s.kind === 'deck' ? (n === 1 ? 'card' : 'cards') : n === 1 ? 'word' : 'words';
    return `${SL.langName ? SL.langName(s.lang) : s.lang} · ${n.toLocaleString()} ${what}`;
  }

  function saveFile(doc) {
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([JSON.stringify(doc)], { type: 'application/json' }));
    a.download = `subling-${doc.kind === 'deck' ? 'deck' : 'words'}-${doc.lang}.json`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 2000);
  }

  /** On a Subling page: share a file made above. With Sync on, by a link (after asking);
   *  without it, as a file. toast(text, action) is the page's own. */
  async function offer(doc, toast) {
    let st = null;
    try {
      st = await SL.send('sync.status');
    } catch {}
    const n = doc.items.length.toLocaleString();
    const what = doc.kind === 'deck' ? 'cards' : 'words';
    if (!st || !st.connected) {
      saveFile(doc);
      toast(`Saved ${n} ${what} as a file to send. Turn on Sync and you can share a link instead.`);
      return { file: true };
    }
    const ok = confirm(
      `Make a link to these ${n} ${what}?\n\nAnyone you give the link to can see them. Only the ${what} go with it: no settings, keys, history or pictures. You can delete it on GitHub at any time.`
    );
    if (!ok) return null;
    toast('Making the link…');
    let r;
    try {
      r = await SL.send('share.create', { doc });
    } catch (e) {
      toast(String((e && e.message) || e));
      return null;
    }
    let copied = false;
    try {
      await navigator.clipboard.writeText(r.url);
      copied = true;
    } catch {}
    toast(`${copied ? 'Link copied.' : 'Link made.'} Whoever gets it opens it in Subling: Settings, Language, Shared lists.`, { label: 'Show', run: () => window.open(r.url, '_blank', 'noopener') });
    return r;
  }

  SL.share = { FORMAT, FILE, VERSION, MAX_WORDS, MAX_CARDS, makeWords, makeDeck, parse, gistId, describe, cardForShare, offer, saveFile };
})();
