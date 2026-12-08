/* Subling — subtitle parsers. Pure functions, no DOM, so they run in tests too.
 * Every parser returns [{ start, end, text }] in seconds, sorted by start.
 */
(function (g) {
  const SL = (g.SL = g.SL || {});

  const ENTITIES = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ', lrm: '', rlm: '', '#39': "'" };
  function decodeEntities(s) {
    return s.replace(/&(#x[0-9a-f]+|#\d+|[a-z0-9]+);/gi, (m, e) => {
      const k = e.toLowerCase();
      if (k[0] === '#') {
        const n = k[1] === 'x' ? parseInt(k.slice(2), 16) : parseInt(k.slice(1), 10);
        return isFinite(n) && n <= 0x10ffff ? String.fromCodePoint(n) : m;
      }
      return k in ENTITIES ? ENTITIES[k] : m;
    });
  }

  function cleanText(s) {
    return decodeEntities(
      String(s)
        .replace(/\{\\[^}]*\}/g, '') // ASS override blocks
        .replace(/\\N/gi, '\n')
        .replace(/\\h/g, ' ')
        .replace(/<br\s*\/?>/gi, '\n')
        .replace(/<\/?[a-z][^>]*>/gi, '') // html-ish / vtt tags <i>, <c.x>, <v Bob>
        .replace(/<\d\d:\d\d[:.\d]*>/g, '') // vtt karaoke timestamps
    )
      .replace(/[\u200b\u200e\u200f\u202a-\u202e]/g, '')
      .split('\n')
      .map((l) => l.replace(/[ \t]+/g, ' ').trim())
      .filter(Boolean)
      .join('\n');
  }

  function parseClock(t) {
    // 01:02:03.456 | 02:03.456 | 01:02:03,456 | 1:02:03.45
    const m = String(t).trim().match(/^(?:(\d+):)?(\d{1,2}):(\d{1,2})(?:[.,](\d+))?$/);
    if (!m) return NaN;
    const frac = m[4] ? parseInt(m[4], 10) / Math.pow(10, m[4].length) : 0;
    return (parseInt(m[1] || '0', 10) * 3600) + parseInt(m[2], 10) * 60 + parseInt(m[3], 10) + frac;
  }

  function finish(cues) {
    const out = cues
      .filter((c) => c && c.text && isFinite(c.start) && isFinite(c.end) && c.end >= c.start)
      .sort((a, b) => a.start - b.start || a.end - b.end);
    // Merge exact duplicates (segmented HLS VTT repeats cues across segments).
    const merged = [];
    for (const c of out) {
      const prev = merged[merged.length - 1];
      if (prev && prev.text === c.text && Math.abs(prev.start - c.start) < 0.05) {
        prev.end = Math.max(prev.end, c.end);
        continue;
      }
      if (prev && prev.text === c.text && c.start - prev.end < 0.08) {
        prev.end = Math.max(prev.end, c.end); // continuation across a segment boundary
        continue;
      }
      merged.push({ start: c.start, end: c.end, text: c.text });
    }
    return merged;
  }

  function parseVTT(text) {
    const cues = [];
    const blocks = String(text).replace(/\r\n?/g, '\n').split(/\n{2,}/);
    for (const block of blocks) {
      const lines = block.split('\n');
      const i = lines.findIndex((l) => l.includes('-->'));
      if (i < 0) continue;
      const [a, b] = lines[i].split('-->');
      const start = parseClock(a);
      const end = parseClock(String(b).trim().split(/\s+/)[0]);
      const body = cleanText(lines.slice(i + 1).join('\n'));
      if (body) cues.push({ start, end, text: body });
    }
    return finish(cues);
  }

  const parseSRT = parseVTT; // same shape once the index lines are ignored

  // TTML / DFXP (Netflix, Prime Video, Hulu, many others).
  function parseTTML(xml) {
    xml = String(xml);
    const tickM = xml.match(/tickRate\s*=\s*"(\d+)"/i);
    const tickRate = tickM ? parseInt(tickM[1], 10) : 10000000;
    const frM = xml.match(/frameRate\s*=\s*"(\d+)"/i);
    const frameRate = frM ? parseInt(frM[1], 10) : 30;
    const multM = xml.match(/frameRateMultiplier\s*=\s*"(\d+)\s+(\d+)"/i);
    const fps = multM ? (frameRate * parseInt(multM[1], 10)) / parseInt(multM[2], 10) : frameRate;

    const time = (v) => {
      if (v == null) return NaN;
      v = String(v).trim();
      let m;
      if ((m = v.match(/^([\d.]+)(h|m|s|ms|f|t)$/))) {
        const n = parseFloat(m[1]);
        return { h: n * 3600, m: n * 60, s: n, ms: n / 1000, f: n / fps, t: n / tickRate }[m[2]];
      }
      if ((m = v.match(/^(\d+):(\d\d):(\d\d):(\d+(?:\.\d+)?)$/))) {
        return +m[1] * 3600 + +m[2] * 60 + +m[3] + parseFloat(m[4]) / fps;
      }
      return parseClock(v);
    };
    const attr = (tag, name) => {
      const m = tag.match(new RegExp('(?:^|\\s)(?:[\\w-]+:)?' + name + '\\s*=\\s*"([^"]*)"', 'i'));
      return m ? m[1] : null;
    };

    const cues = [];
    const re = /<(?:[\w-]+:)?p\b([^>]*)>([\s\S]*?)<\/(?:[\w-]+:)?p>/gi;
    let m;
    while ((m = re.exec(xml))) {
      const tag = m[1];
      const start = time(attr(tag, 'begin'));
      let end = time(attr(tag, 'end'));
      const dur = time(attr(tag, 'dur'));
      if (!isFinite(end) && isFinite(dur)) end = start + dur;
      const body = cleanText(m[2].replace(/<(?:[\w-]+:)?br\s*\/?>/gi, '\n'));
      if (body) cues.push({ start, end, text: body });
    }
    return finish(cues);
  }

  // Advanced SubStation Alpha (Crunchyroll and fansubs).
  function parseASS(text) {
    const lines = String(text).replace(/\r\n?/g, '\n').split('\n');
    let format = null;
    let inEvents = false;
    const cues = [];
    for (const raw of lines) {
      const line = raw.trim();
      if (/^\[events\]/i.test(line)) {
        inEvents = true;
        continue;
      }
      if (/^\[/.test(line)) {
        inEvents = false;
        continue;
      }
      if (!inEvents) continue;
      if (/^format:/i.test(line)) {
        format = line.slice(7).split(',').map((s) => s.trim().toLowerCase());
        continue;
      }
      if (!/^dialogue:/i.test(line)) continue;
      const fmt = format || ['layer', 'start', 'end', 'style', 'name', 'marginl', 'marginr', 'marginv', 'effect', 'text'];
      const parts = line.slice(9).split(',');
      const textIdx = fmt.indexOf('text');
      const head = parts.slice(0, textIdx);
      const body = parts.slice(textIdx).join(',');
      const get = (k) => (head[fmt.indexOf(k)] || '').trim();
      // Skip signs/karaoke drawings: \p1 vector drawings and pure positioning effects.
      if (/\\p[1-9]/.test(body)) continue;
      const style = get('style').toLowerCase().replace(/[_\-.]/g, ' ');
      if (/\b(signs?|songs?|op|ed|karaoke|kfx|titles?)\b/.test(style) && !/default|main|dialog/.test(style)) continue;
      const t = cleanText(body);
      if (t) cues.push({ start: parseClock(get('start')), end: parseClock(get('end')), text: t });
    }
    // Same text split over layers -> one cue.
    return finish(cues);
  }

  // YouTube timedtext json3.
  function parseJSON3(text) {
    const j = typeof text === 'string' ? JSON.parse(text) : text;
    const cues = [];
    for (const ev of j.events || []) {
      if (!ev.segs) continue;
      const t = cleanText(ev.segs.map((s) => s.utf8 || '').join(''));
      if (!t) continue;
      const start = (ev.tStartMs || 0) / 1000;
      const end = start + (ev.dDurationMs || 0) / 1000;
      cues.push({ start, end, text: t });
    }
    // Auto-generated captions overlap (rolling lines); clip each to the next start.
    cues.sort((a, b) => a.start - b.start);
    for (let i = 0; i < cues.length - 1; i++) {
      if (cues[i].end > cues[i + 1].start) cues[i].end = Math.max(cues[i].start + 0.2, cues[i + 1].start);
    }
    return finish(cues);
  }

  // YouTube srv1/srv3 XML: <text start="1.2" dur="3"> or <p t="1200" d="3000">
  function parseYTXML(xml) {
    const cues = [];
    let m;
    const re1 = /<text\b([^>]*)>([\s\S]*?)<\/text>/gi;
    while ((m = re1.exec(xml))) {
      const s = parseFloat((m[1].match(/start="([\d.]+)"/) || [])[1]);
      const d = parseFloat((m[1].match(/dur="([\d.]+)"/) || [])[1] || '2');
      const t = cleanText(decodeEntities(m[2]));
      if (t) cues.push({ start: s, end: s + d, text: t });
    }
    const re3 = /<p\b([^>]*\bt="\d+"[^>]*)>([\s\S]*?)<\/p>/gi;
    while ((m = re3.exec(xml))) {
      const s = parseInt((m[1].match(/\bt="(\d+)"/) || [])[1], 10) / 1000;
      const d = parseInt((m[1].match(/\bd="(\d+)"/) || [])[1] || '2000', 10) / 1000;
      const t = cleanText(m[2]);
      if (t) cues.push({ start: s, end: s + d, text: t });
    }
    return finish(cues);
  }

  function sniff(text) {
    const head = String(text).slice(0, 2000).replace(/^\uFEFF/, '').trimStart();
    if (/^WEBVTT/.test(head)) return 'vtt';
    if (/^\[Script Info\]/i.test(head) || /\n\[Events\]/i.test(text)) return 'ass';
    if (/^\{/.test(head) && /"events"\s*:/.test(text)) return 'json3';
    if (/<tt[\s>]|<tt:tt[\s>]/.test(head) || /xmlns(:\w+)?="http:\/\/www\.w3\.org\/ns\/ttml/.test(head)) return 'ttml';
    if (/<transcript>|<timedtext/.test(head)) return 'ytxml';
    if (/^\d+\s*\n\s*\d{1,2}:\d\d:\d\d[,.]\d+\s*-->/.test(head.replace(/\r/g, ''))) return 'srt';
    if (/\d{1,2}:\d\d[:.,\d]*\s*-->\s*\d/.test(head)) return 'vtt';
    return null;
  }

  // WebVTT also carries video thumbnails ("sprite.jpg#xywh=0,0,240,135" per cue) and other
  // non-text data: a file whose lines are mostly image or data references is not subtitles.
  const NOT_TEXT = /^\s*(?:\S+\.(?:jpe?g|png|webp|gif|avif|bmp)(?:[?#]\S*)?|\S+#xywh=[\d,]+|data:\S+|\{[\s\S]*\})\s*$/i;
  function notSubtitles(cues) {
    if (!cues.length) return false;
    const sample = cues.length > 60 ? cues.slice(0, 60) : cues;
    return sample.filter((c) => NOT_TEXT.test(c.text)).length >= sample.length / 2;
  }

  function parseAny(text, hint) {
    const cues = parseFormat(text, hint);
    return notSubtitles(cues) ? [] : cues;
  }

  function parseFormat(text, hint) {
    const fmt = hint || sniff(text);
    switch (fmt) {
      case 'vtt':
        return parseVTT(text);
      case 'srt':
        return parseSRT(text);
      case 'ttml':
      case 'dfxp':
      case 'xml':
        return parseTTML(text);
      case 'ass':
      case 'ssa':
        return parseASS(text);
      case 'json3':
        return parseJSON3(text);
      case 'ytxml':
        return parseYTXML(text);
      default:
        return [];
    }
  }

  function toSRT(cues) {
    const pad = (n, w = 2) => String(n).padStart(w, '0');
    const ts = (s) => {
      const ms = Math.round(s * 1000);
      return `${pad(Math.floor(ms / 3600000))}:${pad(Math.floor(ms / 60000) % 60)}:${pad(Math.floor(ms / 1000) % 60)},${pad(ms % 1000, 3)}`;
    };
    return cues.map((c, i) => `${i + 1}\n${ts(c.start)} --> ${ts(c.end)}\n${c.text}\n`).join('\n');
  }

  /**
   * Subtitle text without sound descriptions and speaker labels: [music], (laughs), （笑）, ♪ … ♪,
   * "JOHN:" / "- MARY:" at the start of a line. A line left with nothing readable becomes ''.
   */
  function stripBrackets(s) {
    let t = String(s || '');
    t = t.replace(/\[[^\]\n]*\]|\([^)\n]*\)|（[^）\n]*）|【[^】\n]*】|［[^］\n]*］/g, ' ');
    t = t.replace(/[♪♫♬][^♪♫♬\n]*[♪♫♬]/g, ' ').replace(/[♪♫♬]/g, ' ');
    t = t
      .split('\n')
      .map((l) =>
        l
          // Speaker labels: upper-case name (Latin, Greek, Cyrillic, with spaces/dots/digits) and a colon.
          .replace(/^(\s*[-–—]?\s*)(?:[A-ZÀ-ÞΑ-ΩА-Я][A-Z0-9À-ÞΑ-ΩА-Я .'’-]{1,24}):\s+/, '$1')
          .replace(/[ \t]{2,}/g, ' ')
          .trim()
      )
      .filter((l) => /[\p{L}\p{N}]/u.test(l))
      .map((l) => (/^[-–—]\s*$/.test(l) ? '' : l))
      .filter(Boolean)
      .join('\n');
    return t;
  }

  SL.parse = { parseVTT, parseSRT, parseTTML, parseASS, parseJSON3, parseYTXML, parseAny, sniff, cleanText, stripBrackets, parseClock, toSRT };
  if (typeof module !== 'undefined' && module.exports) module.exports = SL.parse;
})(typeof globalThis !== 'undefined' ? globalThis : self);
