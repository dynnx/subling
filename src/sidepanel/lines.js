/* Subling — "Subling beside the page" (Chrome's side panel): the small pure parts, kept apart so the
 * tests can load them. The page itself is sidepanel/panel.js. */
(function (g) {
  const SL = (g.SL = g.SL || {});

  /** Plain cues [{ start, end, text }] from what the page sent: bad rows left out, sorted by start. */
  function clean(rows) {
    const out = [];
    for (const r of Array.isArray(rows) ? rows : []) {
      if (!Array.isArray(r)) continue;
      const start = +r[0];
      const end = +r[1];
      const text = String(r[2] == null ? '' : r[2])
        .replace(/<[^>]*>/g, '')
        .replace(/\s*\n\s*/g, ' ')
        .trim();
      if (!isFinite(start) || start < 0 || !text) continue;
      out.push({ start, end: isFinite(end) && end > start ? end : start + 2, text });
    }
    return out.sort((a, b) => a.start - b.start);
  }

  /** The line being said at `t` seconds: the last one started by then (-1 before the first). */
  function activeIndex(cues, t) {
    let lo = 0;
    let hi = cues.length - 1;
    let ans = -1;
    while (lo <= hi) {
      const mid = (lo + hi) >> 1;
      if (cues[mid].start <= t + 0.25) {
        ans = mid;
        lo = mid + 1;
      } else hi = mid - 1;
    }
    return ans;
  }

  /**
   * The translation of each line from a second track: each of its lines goes to the line it overlaps
   * most, so two short lines under one long one (or the other way round) still meet. → [text]
   */
  function pair(cues, other) {
    const out = cues.map(() => []);
    if (!cues.length) return out.map(() => '');
    let j = 0;
    for (const s of other || []) {
      while (j > 0 && cues[j].start > s.start) j--;
      while (j < cues.length - 1 && cues[j].end <= s.start) j++;
      let best = -1;
      let most = 0;
      for (let k = j; k < cues.length && cues[k].start < s.end; k++) {
        const o = Math.min(cues[k].end, s.end) - Math.max(cues[k].start, s.start);
        if (o > most) {
          most = o;
          best = k;
        }
      }
      if (best >= 0) out[best].push(s.text);
    }
    return out.map((x) => x.join(' '));
  }

  /** Which lines match a search: their indexes, or null for no search. Ignores case and accents. */
  function search(cues, translations, q) {
    const fold = (s) =>
      String(s || '')
        .normalize('NFD')
        .replace(/\p{M}/gu, '')
        .toLowerCase();
    const want = fold(q).trim();
    if (!want) return null;
    const out = [];
    cues.forEach((c, i) => {
      if (fold(c.text).includes(want) || fold(translations && translations[i]).includes(want)) out.push(i);
    });
    return out;
  }

  /**
   * Runs inside the tab, in the extension's own world (scripting.executeScript, the same world as the
   * content scripts), so it can read the lines the player already has. Must stay self-contained.
   */
  function readFromPage(ids) {
    const S = globalThis.SL;
    if (!S || !S.Tracks || typeof S.Tracks.get !== 'function') return null;
    const out = {};
    for (const id of ids || []) {
      const t = S.Tracks.get(id);
      if (!t || !Array.isArray(t.cues)) continue;
      out[id] = { lang: t.lang || '', label: t.label || '', live: !!t.live, cues: t.cues.slice(0, 20000).map((c) => [c.start, c.end, String(c.text || '')]) };
    }
    return out;
  }

  SL.SideLines = { clean, activeIndex, pair, search, readFromPage };
})(typeof globalThis !== 'undefined' ? globalThis : self);
