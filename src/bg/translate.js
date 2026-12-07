/* Subling — machine translation. Google's free endpoint by default; DeepL, LibreTranslate
 * and MyMemory as user-selectable alternatives. Falls back to Google if the chosen one fails.
 */
(function (g) {
  const SL = (g.SL = g.SL || {});
  const { fetchT, getJSON, LRU } = SL.net;
  const cache = new LRU(4000);

  function gcode(code) {
    const c = SL.normLang(code);
    if (c === 'he') return 'iw';
    if (c === 'fil') return 'tl';
    if (c === 'jv') return 'jw';
    return c || 'auto';
  }

  async function google(text, sl, tl) {
    const url =
      'https://translate.googleapis.com/translate_a/single?client=gtx&dj=1&dt=t&dt=rm&ie=UTF-8&oe=UTF-8' +
      `&sl=${encodeURIComponent(sl ? gcode(sl) : 'auto')}&tl=${encodeURIComponent(gcode(tl))}&hl=${encodeURIComponent(gcode(tl))}`;
    const res = await fetchT(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded;charset=UTF-8' },
      body: 'q=' + encodeURIComponent(text),
    });
    if (!res.ok) throw new Error('Google Translate HTTP ' + res.status);
    const j = await res.json();
    const sentences = j.sentences || [];
    const out = sentences.filter((s) => s.trans != null).map((s) => s.trans).join('');
    const tr = sentences.find((s) => s.src_translit);
    return { text: out, translit: tr ? tr.src_translit : '', src: j.src || sl };
  }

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

  async function mymemory(text, sl, tl) {
    const url = `https://api.mymemory.translated.net/get?q=${encodeURIComponent(text)}&langpair=${encodeURIComponent(SL.normLang(sl) || 'auto')}|${encodeURIComponent(SL.normLang(tl))}`;
    const j = await getJSON(url);
    return (j.responseData && j.responseData.translatedText) || '';
  }

  /** Translate one string. Returns { text, translit }. */
  async function translate(text, sl, tl, opts = {}) {
    text = String(text || '').trim();
    if (!text) return { text: '', translit: '' };
    const s = opts.settings || (await SL.getSettings());
    const provider = opts.provider || s.translator;
    const ck = [provider, sl, tl, text].join('\u0001');
    const hit = cache.get(ck);
    if (hit) return hit;
    let res;
    try {
      if (provider === 'deepl' && s.deeplKey) res = { text: (await deepl([text], sl, tl, s.deeplKey))[0] || '' };
      else if (provider === 'libre' && s.libreUrl) res = { text: (await libre([text], sl, tl, s.libreUrl, s.libreKey))[0] || '' };
      else if (provider === 'mymemory') res = { text: await mymemory(text, sl, tl) };
      else res = await google(text, sl, tl);
    } catch (e) {
      if (provider === 'google') throw e;
      res = await google(text, sl, tl);
    }
    if (!res.translit && opts.translit) {
      try {
        res.translit = (await google(text, sl, tl)).translit;
      } catch {}
    }
    return cache.set(ck, res);
  }

  /** Translate many short lines (subtitle cues) in few requests. Returns string[] aligned to input. */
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

    const put = (item, text) => {
      out[item.i] = text;
      cache.set([provider, sl, tl, item.clean].join('\u0001'), { text, translit: '' });
    };

    if (provider === 'deepl' && s.deeplKey) {
      try {
        for (let k = 0; k < todo.length; k += 50) {
          const part = todo.slice(k, k + 50);
          const res = await deepl(part.map((p) => p.clean), sl, tl, s.deeplKey);
          part.forEach((p, j) => put(p, res[j] || ''));
        }
        return out;
      } catch {}
    }
    if (provider === 'libre' && s.libreUrl) {
      try {
        for (let k = 0; k < todo.length; k += 40) {
          const part = todo.slice(k, k + 40);
          const res = await libre(part.map((p) => p.clean), sl, tl, s.libreUrl, s.libreKey);
          part.forEach((p, j) => put(p, res[j] || ''));
        }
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

    const runChunk = async (chunk) => {
      try {
        const res = await google(chunk.map((c) => c.clean).join('\n'), sl, tl);
        const parts = res.text.split('\n');
        if (parts.length === chunk.length) {
          chunk.forEach((c, j) => put(c, parts[j].trim()));
          return;
        }
      } catch {}
      // Line count drifted: translate one by one (small concurrency).
      for (let j = 0; j < chunk.length; j += 4) {
        await Promise.all(
          chunk.slice(j, j + 4).map(async (c) => {
            try {
              put(c, (await google(c.clean, sl, tl)).text);
            } catch {
              out[c.i] = '';
            }
          })
        );
      }
    };
    for (let k = 0; k < chunks.length; k += 3) await Promise.all(chunks.slice(k, k + 3).map(runChunk));
    return out;
  }

  SL.translate = translate;
  SL.translateBatch = translateBatch;
  SL.gcode = gcode;
})(typeof globalThis !== 'undefined' ? globalThis : self);
