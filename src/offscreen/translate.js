/* Subling — Chrome's own translator (Chrome 138 and later), asked for by bg/translate.js, which can't
 * reach it itself: it only exists in pages. Everything stays on the computer. A language's pack has to
 * be downloaded first, from a click (ui/pack-setup.js, content/player.js); asked: it was.
 *   ← { target: 'translator', type: 'translate', texts, sl, tl, asked } → { texts } | { no: 'unavailable' | 'pack' | 'api' }
 */
(function () {
  const api = globalThis.chrome;
  const IDLE = 10 * 60 * 1000; // a translator not used for this long is let go
  const open = new Map(); // 'fr>en' -> { p: promise of the translator, timer }

  function get(sl, tl) {
    const key = sl + '>' + tl;
    let o = open.get(key);
    if (!o) {
      o = { p: globalThis.Translator.create({ sourceLanguage: sl, targetLanguage: tl }) };
      open.set(key, o);
      o.p.catch(() => open.get(key) === o && open.delete(key));
    }
    clearTimeout(o.timer);
    o.timer = setTimeout(() => {
      open.delete(key);
      o.p.then((t) => t.destroy()).catch(() => {});
    }, IDLE);
    return o;
  }

  async function translate({ texts, sl, tl, asked }) {
    if (!('Translator' in globalThis)) return { no: 'api' };
    // create() would download the pack without asking anybody. (A pack fetched on another site is
    // “downloadable” here too: Chrome doesn't tell one site what another one got. Hence asked.)
    if (!asked && !open.has(sl + '>' + tl)) {
      const a = await globalThis.Translator.availability({ sourceLanguage: sl, targetLanguage: tl }).catch(() => 'unavailable');
      if (a !== 'available') return { no: a === 'unavailable' ? a : 'pack' };
    }
    const o = get(sl, tl);
    let t;
    try {
      t = await o.p;
    } catch {
      clearTimeout(o.timer);
      const a = await globalThis.Translator.availability({ sourceLanguage: sl, targetLanguage: tl }).catch(() => 'unavailable');
      return { no: a === 'unavailable' ? a : 'pack' };
    }
    try {
      const out = [];
      for (const x of (texts || []).slice(0, 400)) out.push(x ? await t.translate(String(x)) : '');
      return { texts: out };
    } catch {
      open.delete(sl + '>' + tl); // a new one next time
      return { no: 'pack' };
    }
  }

  // Only the background asks (see offscreen.js).
  const fromBackground = (s) => !!s && !s.tab && typeof s.url === 'string' && s.url.startsWith(api.runtime.getURL(''));
  api.runtime.onMessage.addListener((msg, sender, sendResponse) => {
    if (!msg || msg.target !== 'translator' || !fromBackground(sender)) return false;
    translate(msg).then(sendResponse, () => sendResponse({ no: 'api' }));
    return true;
  });
})();
